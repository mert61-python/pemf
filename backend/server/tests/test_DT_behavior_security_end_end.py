# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""DT (istem 100 · Y440) — GÜVENLİK akışları UÇTAN UCA: ACİL DURDUR (akış 4) · kart reddi / NACK (akış 9).

Ortak sözleşme `frontend/ui/src/screens/__tests__/__fixtures__/behavior/{estop,boardNack}.json` — jest yarısı ekranın gönderdiği
istekleri ve sunucu yanıtına göre gösterdiğini sınar; bu dosya AYNI istekleri GERÇEK uçlara gönderip karta giden baytları, mandalı ve
yanıtları sınar. Beklenen değerler sahip kararlarından (Ö.4-Y8 · A-63 · BI-B1 · Y4 · Y74 · Y20 / Y221), koddan DEĞİL.

SAHTE EN ALT KATTA (`tools/testkit/src/pemf_testkit/sim_board.py`): pyserial `Serial` + port listesi + ESP UDP soketi + 1883 sondası + HC saati. Kartın
NACK'i simülatörün KENDİ çözücüsünden gelir ve GERÇEK okuyucu → olay veriyolu → api_server işleyicisi yolundan geri döner.
"""

from __future__ import annotations

import time

import pytest
from pemf_backend.common import translate as ceviri

from pemf_testkit.sim_board import (
    acik_kosular,
    bekle,
    bilinmeyen_alanlar,
    calisan_bobinler,
    dt_ortami,
    gecis_dogru,
    gonder,
    ilk_calisan,
    paket_alanlari,
    paket_farki,
    sozlesme,
    yanit_uyar,
)


@pytest.fixture
def ortam(monkeypatch, tmp_path):
    with dt_ortami(monkeypatch, tmp_path) as o:
        yield o


def _istek(o, i: dict):
    """Sözleşme isteği: gövdesi `null` olan (köprü — ham fetch, gövdesiz) gövdesiz gider."""
    if i["govde"] is None:
        return o.c.post("/api" + i["yol"])
    return o.c.post("/api" + i["yol"], json=i["govde"])


def _calisan_yok_sonra(o, t: float, sure: float = 0.8) -> list:
    """`t`den sonra `sure` boyunca karta giden çalıştırma paketleri (boş olmalı)."""
    time.sleep(sure)
    return [calisan_bobinler(p) for p in o.kart.cozulmus(t) if calisan_bobinler(p)]


# ── Akış 4 · 🚨 ACİL DURDUR (Ö.4-Y8 · A-63 · BI-B1 · Y4) ──────────────────────────────────────────────────────────────────


def test_DT_akis4_ortak_sozlesmedeki_ret_metni_sunucununkiyle_AYNI():
    assert sozlesme("estop")["mandal"]["baslat_reddi"]["detail"] == ceviri.t("estop.mandalMesaji")


def test_DT_akis4_acil_durdur_KARTA_STOP_mandal_KURULU_baslat_REDDI_sifirla_BASLATMAZ_sonra_yeni_baslat(ortam):
    o = ortam
    on = sozlesme("startWithCoilSettings")
    s = sozlesme("estop")
    t_bas, r = gonder(o, on)
    assert r.status_code == 200, r.text[:300]
    ilk_calisan(o, t_bas)
    aktif = o.c.get("/api/session/active").json()
    assert {k: aktif.get(k) for k in s["aktif_seans"]} == s["aktif_seans"], aktif

    t0 = time.monotonic()
    for i in s["istekler"]:
        yanit_uyar(_istek(o, i), i["yanit"], i["yol"])
    gecis_dogru(o, t0, on["kart"], s["kart"], sure=0.5)  # ≤ 0,5 sn hepsi durur; durmuş bobin bir daha sürülmez

    mandal = o.c.get("/api/dashboard-snapshot").json().get("estopMandali") or {}
    assert {k: mandal.get(k) for k in s["mandal"]["anlik"]} == s["mandal"]["anlik"], mandal

    # Mandallıyken Başlat: 409 + eylem (Sıfırla); karta HİÇBİR çalıştırma paketi gitmez.
    t1 = time.monotonic()
    r = o.c.post("/api" + on["istek"]["yol"], json=on["istek"]["govde"])
    red = s["mandal"]["baslat_reddi"]
    assert r.status_code == red["durum"], (r.status_code, r.text[:300])
    assert "Kilidi aç" in r.json().get("detail", ""), "mandal reddi operatöre EYLEMİ (Kilidi aç) söylemeli"
    assert r.json().get("detail") == ceviri.t("estop.mandalMesaji"), (
        f"ekranda görünecek ret metni katalogdan farklı: {r.json().get('detail')!r}"
    )
    tekil = o.c.post("/api/coil/3/control", json={"freq": 107, "duty": 30, "phase": 90, "duration": 480, "start": True})
    assert tekil.status_code == 409, (
        "mandallıyken bobin kartı Başlat'ı da reddedilmeli",
        tekil.status_code,
        tekil.text[:200],
    )
    assert _calisan_yok_sonra(o, t1) == [], "mandallıyken karta çalıştırma paketi GİTTİ"

    # Sıfırla hiçbir şeyi başlatmaz (Y4).
    sf = s["mandal"]["sifirla"]
    t2 = time.monotonic()
    yanit_uyar(o.c.post("/api" + sf["istek"]["yol"], json=sf["istek"]["govde"]), sf["yanit"], sf["istek"]["yol"])
    assert _calisan_yok_sonra(o, t2) == [], "Sıfırla bobinleri YENİDEN SÜRDÜ (Y4: Sıfırla hiçbir şeyi başlatmaz)"

    # Sonra yeni Başlat çalışır — ve kartlara yazılan değerlerle.
    t3, r = gonder(o, on)
    assert r.status_code == 200 and r.json().get("status") == "success", r.text[:300]
    assert paket_farki(ilk_calisan(o, t3), on["kart"]) == [], "Sıfırla'dan sonraki Başlat kart değerleriyle sürmedi"


def test_DT_akis4_yavas_kabloda_STOP_bekleyen_RUNdan_SONRA_gitmez_karta_son_giden_STOP(ortam):
    """BI-B1: port yazımı yavaşken (kuyrukta RUN / keep-alive birikirken) ACİL DURDUR basılır → karta son giden STOP olmalı ve ilk
    STOP'tan sonra hiçbir çalıştırma paketi yazılmamalı (bobinler acil durdurmadan SONRA yeniden enerjilenmez)."""
    o = ortam
    on = sozlesme("startWithCoilSettings")
    o.kart.yazim_gecikmesi = 0.12
    t0, r = gonder(o, on)
    assert r.status_code == 200, r.text[:300]
    o.c.post("/api/hardware/emergency_stop", json={})
    o.kart.yazim_gecikmesi = 0.0
    assert bekle(lambda: any(not calisan_bobinler(p) for p in o.kart.cozulmus(t0)), 3.0), "karta STOP hiç yazılmadı"
    time.sleep(1.2)  # biriken kuyruk boşalsın + keep-alive turları
    paketler = o.kart.cozulmus(t0)
    r = next((i for i, p in enumerate(paketler) if calisan_bobinler(p)), None)
    if r is None:  # ACİL DURDUR bekleyen RUN'ı porta hiç çıkmadan geçersiz kıldı — en güvenli sonuç
        assert all(not calisan_bobinler(p) for p in paketler)
        return
    k = next(i for i in range(r, len(paketler)) if not calisan_bobinler(paketler[i]))  # RUN'dan sonraki ilk STOP
    sonra = [calisan_bobinler(p) for p in paketler[k:] if calisan_bobinler(p)]
    assert sonra == [], (
        f"ACİL DURDUR'un STOP'undan SONRA karta çalıştırma paketi yazıldı (yeniden enerjileme): {sonra[:3]}"
    )
    assert not calisan_bobinler(paketler[-1]), "karta son giden paket STOP değil"


# ── Akış 9 · KART REDDİ (Y74 · Y20 · Y4) ─────────────────────────────────────────────────────────────────────────────────


def _bildirimler(o, sonra_id: int) -> list[str]:
    return [m for m, _tekrar in _bildirim_satirlari(o, sonra_id)]


def _bildirim_satirlari(o, sonra_id: int) -> list[tuple[str, int]]:
    """INC-D-50 (2) (Y665, R4a8-T-1): (metin, tekrar) — UX-113 aynı metnin çift üretimini satırın `tekrar` sayacına katlar; satır saymak
    tek başına "TEK bildirim"i ölçmez (ikinci üretim ikinci satır açmaz). `tekrar` yoksa 1."""
    return [
        (n.get("message", ""), int(n.get("tekrar", 1) or 1))
        for n in o.c.get("/api/dashboard-snapshot").json().get("notifications", [])
        if int(n.get("id", 0)) > sonra_id
    ]


def _son_bildirim_id(o) -> int:
    return max(
        (int(n.get("id", 0)) for n in o.c.get("/api/dashboard-snapshot").json().get("notifications", [])), default=0
    )


def test_DT_akis9_seansta_kart_REDDI_bobinler_DURUR_mandal_KURULU_bildirim_ve_bant_EYLEMI_soyler(ortam):
    from pemf_backend.api import api_server as api

    o = ortam
    on = sozlesme("startWithCoilSettings")
    s = sozlesme("boardNack")
    ss = s["seansta"]
    assert s["on_kosul"] == "startWithCoilSettings"
    assert bilinmeyen_alanlar(api.BatchCoilPayload, ss["istek"]["govde"]) == []
    t_bas, r = gonder(o, on)
    assert r.status_code == 200, r.text[:300]
    ilk_calisan(o, t_bas)
    aktif = o.c.get("/api/session/active").json()
    assert {k: aktif.get(k) for k in s["aktif_seans"]} == s["aktif_seans"], aktif
    n0 = _son_bildirim_id(o)

    t0 = time.monotonic()
    r = o.c.post("/api" + ss["istek"]["yol"], json=ss["istek"]["govde"])
    beklenen_yanit = {k: v for k, v in ss["yanit"].items() if not k.startswith("_")}
    assert r.status_code == 200 and r.json() == beklenen_yanit, (
        f"/coil/batch GERÇEK yanıtı sözleşmeden farklı (arayüz uyarısını bu yanıttan kurar): {r.status_code} {r.text[:600]}"
    )
    # Kart paketi GERÇEKTEN reddetti (firmware aynası) — sebep: o bobinin duty alanı.
    assert bekle(lambda: o.kart.yanitlar("-> STM_NACK", t0), 3.0), "kart %60 duty paketini reddetmedi (NACK yok)"
    beklenen_sebep = f"coil={ss['kart']['reddedilen_bobin']} field={ss['kart']['red_alani']}"
    assert any(beklenen_sebep in x for x in o.kart.reddedilenler(t0)), o.kart.reddedilenler(t0)
    # Kartın UYGULADIĞI paketlerde bobin 3 hiç %60 olmadı; ret sonrası bütün bobinler durur, bir daha sürülmez.
    assert bekle(lambda: any(not calisan_bobinler(p) for p in o.kart.cozulmus(t0, reddedileni_atla=True)), 2.0), (
        "kart reddinden sonra karta STOP gitmedi — bobinler kartın son KABUL ettiği değerle sürmeye devam ediyor"
    )
    time.sleep(0.8)  # en az bir keep-alive turu daha
    uygulanan = o.kart.cozulmus(t0, reddedileni_atla=True)
    k = next(i for i, p in enumerate(uygulanan) if not calisan_bobinler(p))
    assert [calisan_bobinler(p) for p in uygulanan[k:] if calisan_bobinler(p)] == [], "STOP'tan sonra yeniden sürüldü"
    assert paket_farki(uygulanan[-1], ss["kart"]["sonra"]) == []
    for p in uygulanan:
        assert p[0][ss["kart"]["reddedilen_bobin"] - 1] <= 0.5, "reddedilmesi gereken duty kartça UYGULANDI"
    # Mandal: kurulu, neden kart reddi, eylem Sıfırla'yı söylüyor (bant ikinci kez söylemez).
    assert bekle(
        lambda: (o.c.get("/api/dashboard-snapshot").json().get("estopMandali") or {}).get("aktif") is True, 3.0
    )
    mandal = o.c.get("/api/dashboard-snapshot").json()["estopMandali"]
    beklenen_mandal = {k: v for k, v in ss["mandal"].items() if k != "eylem_icerir"}
    assert {k: mandal.get(k) for k in beklenen_mandal} == beklenen_mandal, (
        f"bandın okuduğu mandal durumu sözleşmeden farklı (arayüz yarısı bandı bununla çizer): {mandal}"
    )
    for parca in ss["mandal"]["eylem_icerir"]:
        assert parca in mandal.get("eylem", ""), f"bant eylemi {parca!r} demiyor: {mandal.get('eylem')!r}"
    # Bildirim: neyin reddedildiğini ve EYLEMİ söyler (Y74).
    assert bekle(lambda: any("Kilidi aç" in m for m in _bildirimler(o, n0)), 2.0), _bildirimler(o, n0)
    m = [(x, t) for x, t in _bildirim_satirlari(o, n0) if "kabul edilmedi" in x]
    assert len(m) == 1 and m[0][1] == 1, f"tek red için {m} red bildirimi (satır, tekrar): {_bildirim_satirlari(o, n0)}"
    m = [m[0][0]]
    for parca in ss["bildirim_icerir"]:
        assert parca in m[0], f"bildirim {parca!r} demiyor: {m[0]!r}"
    # Seans kapandı, koşu kayıtları kapandı (tıbbi kayıt sürülmeyen dozu göstermez).
    assert bool(o.c.get("/api/session/active").json().get("is_active")) is ss["seans_aktif"]
    assert len(acik_kosular(o.db)) == ss["acik_kosu"], acik_kosular(o.db)
    # Mandallıyken Başlat reddedilir (Y4) — karta çalıştırma gitmez.
    t1 = time.monotonic()
    assert o.c.post("/api" + on["istek"]["yol"], json=on["istek"]["govde"]).status_code == 409
    assert _calisan_yok_sonra(o, t1) == []


def test_DT_akis9_seanssiz_kart_REDDI_mandal_KURMAZ_bildirim_SIFIRLA_demez_bobin_SURULMEZ(ortam):
    from pemf_backend.api import api_server as api

    o = ortam
    s = sozlesme("boardNack")["seanssiz"]
    assert bilinmeyen_alanlar(api.CoilControlPayload, s["istek"]["govde"]) == []
    n0 = _son_bildirim_id(o)
    t0 = time.monotonic()
    yanit_uyar(o.c.post("/api" + s["istek"]["yol"], json=s["istek"]["govde"]), s["yanit"], s["istek"]["yol"])
    assert bekle(lambda: o.kart.yanitlar("-> STM_NACK", t0), 3.0), "kart %60 duty paketini reddetmedi (NACK yok)"
    assert bekle(lambda: any("kabul edilmedi" in m for m in _bildirimler(o, n0)), 3.0), _bildirimler(o, n0)
    bekle(
        lambda: (o.c.get("/api/dashboard-snapshot").json().get("estopMandali") or {}).get("aktif") is s["mandal_aktif"]
    )
    time.sleep(0.8)
    assert (o.c.get("/api/dashboard-snapshot").json().get("estopMandali") or {}).get("aktif") is s["mandal_aktif"], (
        "seanssız kart reddi mandal KURDU (Y74 kapsamı dışı)"
    )
    m = [(x, t) for x, t in _bildirim_satirlari(o, n0) if "kabul edilmedi" in x]
    assert len(m) == 1 and m[0][1] == 1, f"tek red için {m} red bildirimi (satır, tekrar): {_bildirim_satirlari(o, n0)}"
    m = [m[0][0]]
    for parca in s["bildirim_icerir"]:
        assert parca in m[0], f"bildirim {parca!r} demiyor: {m[0]!r}"
    for parca in s["bildirim_icermez"]:
        assert parca not in m[0], f"mandal kurulmadığı hâlde bildirim {parca!r} diyor (yanlış eylem): {m[0]!r}"
    assert [calisan_bobinler(p) for p in o.kart.cozulmus(t0, reddedileni_atla=True) if calisan_bobinler(p)] == [], (
        "reddedilen bobin kartça sürüldü"
    )


def test_DT_akis9_seanssiz_UYGULA_kart_REDDI_mandal_KURMAZ_yanit_NEDENI_tasir_reddedilen_deger_KARTA_ULASMAZ(ortam):
    """DT-K1'in seanssız kolu (DT3): bobin kartından başlatılmış bobin (seans YOK) %60'a çekilip "Parametreleri Uygula" → kart
    reddeder; mandal KURULMAZ (Y74), sunucu yanıtı reddedilen satırda kartın nedenini + eylemini taşır (ekran onu gösterir) ve
    reddedilen değer karta HİÇ uygulanmaz — bobin ya ESKİ değerinde sürer ya durur ("ESKİ parametrelerle sürülmeye devam ediyor
    olabilir" uyarısı doğru)."""
    from pemf_backend.api import api_server as api

    o = ortam
    s = sozlesme("boardNack")["seanssiz_uygula"]
    on = sozlesme(s["on_kosul"])["baslat"]
    assert bilinmeyen_alanlar(api.BatchCoilPayload, s["istek"]["govde"]) == []
    t_bas = time.monotonic()
    yanit_uyar(o.c.post("/api" + on["istek"]["yol"], json=on["istek"]["govde"]), on["yanit"], on["istek"]["yol"])
    ilk_calisan(o, t_bas)
    assert not o.c.get("/api/session/active").json().get("is_active"), "ön koşul: seans YOK"
    t0 = time.monotonic()
    r = o.c.post("/api" + s["istek"]["yol"], json=s["istek"]["govde"])
    beklenen_yanit = {k: v for k, v in s["yanit"].items() if not k.startswith("_")}
    assert r.status_code == 200 and r.json() == beklenen_yanit, (
        f"/coil/batch GERÇEK yanıtı sözleşmeden farklı (arayüz uyarısını bu yanıttan kurar): {r.status_code} {r.text[:600]}"
    )
    assert bekle(lambda: o.kart.yanitlar("-> STM_NACK", t0), 3.0), "kart %60 duty paketini reddetmedi (NACK yok)"
    bekle(
        lambda: (o.c.get("/api/dashboard-snapshot").json().get("estopMandali") or {}).get("aktif") is s["mandal_aktif"]
    )
    time.sleep(0.8)  # en az bir keep-alive turu daha
    assert (o.c.get("/api/dashboard-snapshot").json().get("estopMandali") or {}).get("aktif") is s["mandal_aktif"], (
        "seanssız kart reddi mandal KURDU (Y74 kapsamı dışı)"
    )
    b = s["kart"]["reddedilen_bobin"]
    eski = tuple(float(x) for x in s["kart"]["eski"])
    for p in o.kart.cozulmus(t0, reddedileni_atla=True):
        f, d, ph, _t = paket_alanlari(p)[b]
        assert d == 0 or (f, d, ph) == eski, f"bobin {b} kartta ne ESKİ değerinde ne durmuş: {(f, d, ph)} (eski {eski})"
