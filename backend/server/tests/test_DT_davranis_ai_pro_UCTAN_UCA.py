# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""DT (istem 100 · Y440) — akış 5: AI Pro UÇTAN UCA — hekimin ONAYLADIĞI plan → KARTA giden BAYTLAR.

DT1 boşluğu: AI Pro kapılarında doz modeli (`_predict_and_drive`) üst katta taklitti (`ai_pro_aparati.D_AI = 0.30`) ve paket
yalnız donanım KUYRUĞUNDA görülüyordu → "onaylanan plan (ekranda gösterilen bobin başına duty / faz / frekans) → karta giden" hiç
sınanmıyordu. Burada sahte EN ALT katta: ODAK modeli (fizikle tutan, `test_ODK_ai_pro_odak_entegrasyon` aparatı; alan tablosu +
kalibrasyon + ODAK planlayıcı + `_predict_and_drive` zarfı GERÇEK) ve kart (`tools/testkit/src/pemf_testkit/sanal_kart.py`: pyserial katı; uç → HC →
HWSender → seri taşıma → firmware aynası GERÇEK). Kamera görüntüsü / lokalizasyon sabit hedef (donanım sınırı).

ORTAK SÖZLEŞME `frontend/ui/src/screens/__tests__/__fixtures__/davranis/aiPro.json`: arayüzün gönderdiği öneri / onay / başlat gövdeleri
(jest yarısı `DT-AiPro-davranis-sozlesmesi.test.tsx`) bu dosyada GERÇEK uçlara gider. Beklenen (kullanıcı gözüyle, sahip kararları):
karta giden = ONAYLANAN planın bobin başına duty / faz'ı ve seçilen frekans; duty ≤ %50 (plan kuralı, CLAUDE.md); fantom sürülür
(Y422). Kedi sürüşü KAPALI (Y142) bu aparatta sınanamaz (kedi gövde yönü çıkarımı yok) — EN ALT kattaki mevcut kapı
`test_ai_pro_KEDI_surus_KAPALI_varsayilan_Y142.py` korur.
"""

from __future__ import annotations

import math
import time

import pytest

from pemf_testkit import ai_pro_aparati as ap
from pemf_testkit.ortak.ODK_ai_pro_odak_entegrasyon import M2, P2, _Hat, _hazirlik, _Sonuc, o  # noqa: F401 — aparat
from pemf_testkit.sanal_kart import bekle, bilinmeyen_alanlar, paket_alanlari, sanal_kartli_sistem, sozlesme

BAYRAKLAR = ("PEMF_ARASTIRMA_AIPRO", "PEMF_ARASTIRMA_AIPRO_FANTOM", "PEMF_KEDI_AIPRO_SURUS")


@pytest.fixture
def k(o, monkeypatch, tmp_path):  # noqa: F811 — aparat fikstürü
    """ODK aparatı + ürün varsayılanı bayraklar (araştırma / kedi bayrağı YOK) + HC yerine SANAL KARTLI gerçek zincir."""
    for ad in BAYRAKLAR:
        monkeypatch.delenv(ad, raising=False)
    eski_hc = o.api.state.hardware
    with sanal_kartli_sistem(monkeypatch, tmp_path / "kart") as (kart, core, hc, _bus):
        o.kart, o.hc_kart = kart, hc
        try:
            yield o
        finally:
            o.c.post("/api/ai/pro/stop")
            hc.stop_all_coils()
            monkeypatch.setattr(o.api.state, "hardware", eski_hc)


def _oner_onayla_baslat(k, s: dict) -> dict:
    from pemf_backend.api import ai_router as air

    for adim, model in (("oneri", air.AiProProposePayload), ("baslat", air.AiProStartPayload)):
        bilincli = set(s[adim].get("yok_sayilan_alanlar", {}))
        assert bilinmeyen_alanlar(model, s[adim]["govde"]) == sorted(bilincli), (
            f"{adim}: arayüzün gönderdiği alan sunucu modelinde YOK → SESSİZCE yok sayılır (sözleşmede gerekçeli değilse KT1 sınıfı)"
        )
    _hazirlik(k)
    r = k.c.post("/api" + s["oneri"]["yol"], json=s["oneri"]["govde"])
    assert r.status_code == 200, r.text[:300]
    plan = r.json()
    pid = plan["proposalId"]
    a = k.c.post("/api" + s["onay"]["yol"], json={**s["onay"]["govde"], "proposal_id": pid})
    assert a.status_code == 200, a.text[:300]
    b = k.c.post("/api" + s["baslat"]["yol"], json={**s["baslat"]["govde"], "proposal_id": pid})
    assert b.status_code == s["baslat"]["durum"], b.text[:300]
    return plan


def test_DT_akis5_fantom_ONAYLANAN_plan_KARTA_aynen_gider_duty_TAVAN_ve_frekans(k):
    s = sozlesme("aiPro")["fantom"]
    plan = _oner_onayla_baslat(k, s)
    sp = plan["specs"]
    assert len(sp["D"]) == 7 and len(sp["P"]) == 7, sp
    beklenen_sp = s["oneri"]["yanit"]["specs"]
    for a in s["oneri"]["karsilastirilan_specs"]:
        assert sp.get(a) == beklenen_sp[a], (
            f"öneri '{a}' sözleşmeden farklı (onay penceresi bunu gösterir): {sp.get(a)!r}"
        )
    assert plan.get("surusAcik") is s["oneri"]["yanit"]["surusAcik"] is True, "fantom öneride sürüş AÇIK olmalı (Y422)"
    assert max(sp["D"]) <= s["kart"]["duty_tavan_orani"] and any(d > 0 for d in sp["D"]), (
        f"onay ekranındaki plan duty tavanını aşıyor ya da hiç sürmüyor: {sp['D']}"
    )
    t0 = time.monotonic()
    _Hat.sonuc = _Sonuc([(P2, M2, 300)])
    j = ap.kare(
        k, istemci=s["baslat"]["govde"]["client_id"]
    ).json()  # kare seansı BAŞLATAN istemciden (sahibin kamerası)
    assert j.get("driven") is True, {a: v for a, v in j.items() if a != "image_base64"}
    plan_kart = [
        (float(s["kart"]["frekans_hz"]), sp["D"][i] * 100.0, sp["P"][i] % 360.0) if sp["D"][i] > 0 else None
        for i in range(7)
    ]
    tol = s["kart"]["tolerans"]

    def _bobin_plani_mi(g, i) -> bool:
        f, d, ph, _t = g[i + 1]
        if plan_kart[i] is None:
            return d == 0
        plan_f, plan_d, plan_ph = plan_kart[i]
        return (
            math.isclose(f, plan_f, abs_tol=tol["frekans_hz"])
            and math.isclose(d, plan_d, abs_tol=tol["duty_yuzde"])
            and math.isclose(ph, plan_ph, abs_tol=tol["faz_derece"])
        )

    def _plan_mi(p) -> bool:
        g = paket_alanlari(p)
        return all(_bobin_plani_mi(g, i) for i in range(7)) and g["kip"] == s["kart"]["kip_istegi"]

    assert bekle(lambda: any(_plan_mi(p) for p in k.kart.cozulmus(t0)), s["kart"]["gecis_sn"]), (
        f"{s['kart']['gecis_sn']} sn içinde karta ONAYLANAN planın tamamı gitmedi — son paket: "
        f"{paket_alanlari(k.kart.cozulmus(t0)[-1]) if k.kart.cozulmus(t0) else 'yok'} · plan {plan_kart}"
    )
    time.sleep(0.6)  # keep-alive tazelemeleri de planı taşır
    paketler = k.kart.cozulmus(t0)
    n = next(i for i, p in enumerate(paketler) if _plan_mi(p))
    assert all(_plan_mi(p) for p in paketler[n:]), "plan karta gittikten sonra bozuldu / geri döndü"
    # Geçişte (bobinler kart paketlerine sırayla girer — D1.83 bobin başına `update_coil`) her bobin ya KAPALI ya PLAN değerinde:
    # karta planda olmayan bir değer (ör. eski seans / toplu satır / kırpılmamış duty) HİÇ gitmez.
    for p in paketler[:n]:
        g = paket_alanlari(p)
        for i in range(7):
            assert g[i + 1][1] == 0 or _bobin_plani_mi(g, i), (
                f"bobin {i + 1} geçişte planda olmayan değerle sürüldü: {g[i + 1]}"
            )
    assert k.kart.yanitlar("-> STM_NACK", t0) == [], k.kart.yanitlar("-> STM_NACK", t0)
