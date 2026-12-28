# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""ODK (istem 45) — AI Pro araştırma sürüşü ODAK'a bağlı: `/propose` faz / duty'yi ODAK planından alır (doz kullanıcıdan, fizik denetimi
engellerse eylem söyleyen 409), mühüre `odak` yazılır, `/start` döngüye mühürdeki doz / kip / hedefi verir, döngünün `predict`i aynı
dozla yeniden hesaplar (engel → SIFIR), durdurma ayarı temizler. Hoca modeli SÜRÜŞ KAYNAĞI DEĞİL.
EN ALT sahte: ODAK modeli (`pemf_ai.focus.recommend.model_al` → fizikle TAM tutan sahte); alan tablosu + kalibrasyon GERÇEK (örnek dosya,
geçici veri kökünde). Bu dosya `kd_calibration_helper`'yı KULLANMAZ (ODAK sahtesi yok) — düzlem kapısı burada elle "geçti" yapılır.
"""

from __future__ import annotations

import json
import os

import numpy as np
import pytest

from pemf_testkit import ai_pro_rig as ap
from pemf_testkit import kok
from pemf_testkit.shared.ODK_ai_pro_integration import (
    M2,
    P2,
    _DogruModel,
    _Hat,
    _hazirlik,
    _kok_kur,
    _oner,
    _Sonuc,
    o,
)

KOK = str(kok())


def test_KRITIK_ODAK_oneri_faz_duty_ODAK_planindan_ve_MUHURE_yazilir(o):
    _hazirlik(o)
    r = _oner(o, doz_mT=0.5)
    assert r.status_code == 200, r.text[:300]
    sp, me = r.json()["specs"], r.json()["meta"]
    od = sp["odak"]
    assert (
        od["kip"] == "FANTOM"
        and od["doz_mT"] == pytest.approx(0.5)
        and od["beklenen_mT"] == pytest.approx(0.5, rel=0.02)
    )
    assert (
        od["tavan_mT"] > 0.5
        and od["cevre_mT"] > 0
        and od["oran"] > 0
        and "pay_yuzde" in od
        and od["kalibrasyon"] == o.A.kimlik
    )
    assert max(sp["D"]) <= 0.5 and any(d > 0 for d in sp["D"]) and sp["e_field"] == 0.0
    assert o.hoca.cagri == 0, "hocanın EM modeli öneri yolunda çağrıldı"
    assert "xaiSensitivity" not in me, "ODAK önerisinde hoca XAI'si gösterildi"


def test_KRITIK_ODAK_doz_VERILMEZSE_tavanin_yuzde_80i(o):
    _hazirlik(o)
    r = _oner(o)
    assert r.status_code == 200, r.text[:300]
    od = r.json()["specs"]["odak"]
    assert od["doz_mT"] == pytest.approx(round(0.8 * od["tavan_mT"], 2), abs=0.011)


@pytest.mark.parametrize("dil,parca", [("tr", "en çok"), ("en", "At most")])
def test_KRITIK_ODAK_doz_TAVAN_USTU_409_eylem_soyler_IKI_DILDE(o, dil, parca):
    _hazirlik(o)
    r = o.c.post(
        "/api/ai/pro/propose",
        json={"organ_id": 0, "duration_minutes": 5, "model": "fantom", "doz_mT": 99.0},
        headers={"X-PEMF-Dil": dil},
    )
    assert r.status_code == 409 and parca in r.json()["detail"], r.text[:300]


def test_KRITIK_ODAK_kalibrasyon_YOKSA_oneri_409(o):
    _hazirlik(o)
    os.remove(os.path.join(o.kok, "kabin_kalibrasyonu", "alan_kalibrasyonu.json"))
    r = _oner(o, doz_mT=0.5)
    assert r.status_code == 409 and "kalibrasyonu yok" in r.json()["detail"], r.text[:300]


def test_KRITIK_ODAK_MUHUR_doz_kip_DONGUYE_gecer_SURER_durdurma_TEMIZLER(o):
    from pemf_backend.ai import ai_approval

    _hazirlik(o)
    pid = _oner(o, doz_mT=0.4).json()["proposalId"]
    ai_approval.approve(pid, "arastirmaci@test.local")
    s = o.c.post("/api/ai/pro/start", json={"proposal_id": pid})
    assert s.status_code == 200, s.text[:300]
    # TY2: mühürdeki sürüş kipi maskesi de ayarda (çift yönlü 0x60) · Y386: sürüş amacı (varsayılan odaklı)
    assert o.tekil.odak_ayari == {
        "doz_mT": 0.4,
        "kip": "FANTOM",
        "hedef_etiket": "Tümör 1",
        "frek_hz": 100.0,
        "kip_maskesi": 0x60,
        "amac": "odakli",
    }
    once = o.model.cagri
    _Hat.sonuc = _Sonuc([(P2, M2, 300)])
    j = ap.kare(o).json()
    assert j.get("driven") is True and o.model.cagri > once, j
    assert o.hoca.cagri == 0
    o.c.post("/api/ai/pro/stop")
    assert o.tekil.odak_ayari is None


def test_KRITIK_ODAK_seansta_kalibrasyon_KAYBOLURSA_predict_SIFIR(o):
    o.tekil.odak_ayari = {"doz_mT": 0.4, "kip": "FANTOM", "hedef_etiket": ""}
    D, P, e = o.tekil.predict(*M2, 1)
    assert any(d > 0 for d in D) and e == 0.0
    assert o.tekil.son_odak_engel is None  # ODD B-1 (Y300): başarılı planda engel belleği BOŞ
    os.remove(os.path.join(o.kok, "kabin_kalibrasyonu", "alan_kalibrasyonu.json"))
    assert o.tekil.predict(*M2, 1) == ([0.0] * 7, [0.0] * 7, 0.0)
    # ODD B-1 (Y300): döngü sabit numunede tolerans STOP'unun NEDENİNİ bu bellekten söyler (kod + ek)
    assert o.tekil.son_odak_engel == {"engel": "kalibrasyonYok", "engel_ek": {}}, o.tekil.son_odak_engel


# ── birim: kip / etiket / metin / ayar / petri ızgarası ───────────────────────────────────────────────────
def test_KRITIK_odak_kipi_ve_etiket_eki():
    import pemf_backend.ai.ai_pro_target as hedef

    P = type("P", (), {"ad": "petri", "hedef_etiketi": "Kuyu"})()
    assert hedef.odak_kipi(P, 3) == "KUYUCUK" and hedef.odak_kipi(P, 0, "tum_petri") == "TUM_PETRI"
    assert hedef.odak_kipi(type("F", (), {"ad": "fantom"})(), 1) == "FANTOM"
    kedi = type("K", (), {"ad": "kedi"})()
    assert hedef.odak_kipi(kedi, 0) == "KEDI_TV" and hedef.odak_kipi(kedi, 2) == "KEDI_ORGAN"
    with pytest.raises(ValueError):
        hedef.odak_kipi(type("X", (), {"ad": "yok"})(), 0)
    assert (
        hedef._etiket_eki(P, "Kuyu B4") == "B4"
        and hedef._etiket_eki(P, "B4") == "B4"
        and hedef._etiket_eki(P, None) == ""
    )
    assert hedef.odak_destekli(P) and hedef.odak_destekli(kedi)  # ODK5: kedi önerisi de ODAK'tan (sürüşü Y142 kapalı)


def test_KRITIK_odak_engel_metni_SAYI_bicimi():
    import pemf_backend.ai.ai_pro_target as hedef

    m = hedef.odak_engel_metni({"engel": "dozTavanUstu", "engel_ek": {"tavan": 1.23456}}, dil="tr")
    assert "1,23" in m and "{{" not in m  # Y306: TR ondalık virgül
    assert "1.23" in hedef.odak_engel_metni({"engel": "dozTavanUstu", "engel_ek": {"tavan": 1.23456}}, dil="en")


def test_KRITIK_odak_ayarla_KEDIDE_yok_sayilir_ve_dozsuz_TEMIZLER():
    import pemf_backend.ai.ai_pro_target as hedef

    kedi = type("K", (), {})()
    hedef.odak_ayarla(kedi, {"doz_mT": 1.0})
    assert not hasattr(kedi, "odak_ayari")
    f = hedef.FantomSaglayici()
    hedef.odak_ayarla(f, {"doz_mT": 0.7, "kip": "FANTOM"}, "Tümör 3")
    assert f.odak_ayari == {
        "doz_mT": 0.7,
        "kip": "FANTOM",
        "hedef_etiket": "Tümör 3",
        "frek_hz": 100.0,
        "kip_maskesi": 0x60,
        "amac": "odakli",
    }
    hedef.odak_ayarla(f, {"kip": "FANTOM"})
    assert f.odak_ayari is None
    hedef.odak_ayarla(f, {"doz_mT": 0.7})
    hedef.odak_ayarla(f, None)
    assert f.odak_ayari is None


def test_KRITIK_odak_plani_PETRI_izgarasi_META_dan_ve_tavan_ENGELI(monkeypatch, tmp_path):
    import pemf_backend.ai.ai_pro_target as hedef
    from pemf_ai.focus import recommend as oneri
    from pemf_ai.focus.field import olcum_to_backend

    kok = _kok_kur(str(tmp_path))
    monkeypatch.setattr(hedef, "duzlem_veri_koku", lambda: kok)
    A = oneri.alan_modeli(kok)
    kuyular = []
    for r in range(4):
        for c in range(6):
            P = olcum_to_backend(np.array([(c - 2.5) * 19.3, -165.0, (r - 1.5) * 19.3]))
            kuyular.append({"etiket": f"{'ABCD'[r]}{c + 1}", "P": P.tolist(), "px": [c * 40, r * 40]})

    class _Petri:
        ad, hedef_etiketi = "petri", "Kuyu"

        def __init__(self, k):
            self.k = k

        def son_lokalizasyon_meta(self):
            return {"odak_adaylar": self.k}

    hedefP = next(k["P"] for k in kuyular if k["etiket"] == "C2")
    monkeypatch.setattr(oneri, "model_al", lambda kip, **_k: _DogruModel(A, [hedefP]))
    plan = hedef.odak_plani(_Petri(kuyular), {"target_label": "Kuyu C2"}, 5, None, "KUYUCUK")
    assert plan["engel"] is None and plan["kip"] == "KUYUCUK" and len(plan["kuyular"]) == 24, plan
    # ızgara eksik + doz yok → tavan hesabı engeller (doz None kalır)
    p2 = hedef.odak_plani(_Petri(kuyular[:5]), {"target_label": "Kuyu C2"}, 5, None, "TUM_PETRI")
    assert p2["engel"] == "plakaYok" and p2["doz_mT"] is None and p2["duty"] == [0.0] * 7
    assert json.loads(json.dumps(plan))  # mühüre yazılabilir (JSON)


def test_KRITIK_ODK6_kare_SURUSUNDEN_SONRA_canli_E_ODAK_CST_ve_durdurmada_TEMIZ(o):
    """ODK6: GERÇEK `/frame` + GERÇEK `_drive_coils_ai_pro` → sürülen ODAK planının CST E'si canlı E çubuğuna yazılır; durdurma siler."""
    from pemf_backend.ai import ai_approval
    from pemf_backend.field import efield_live as ef

    ef.odak_guncelle(None)
    _hazirlik(o)
    pid = _oner(o, doz_mT=0.4).json()["proposalId"]
    ai_approval.approve(pid, "arastirmaci@test.local")
    assert o.c.post("/api/ai/pro/start", json={"proposal_id": pid}).status_code == 200
    _Hat.sonuc = _Sonuc([(P2, M2, 300)])
    j = ap.kare(o).json()
    assert j.get("driven") is True, j
    od = ef.odak_degeri()
    assert od is not None and od["cancer"] > 0 and od["healthy"] > 0, od
    o.c.post("/api/ai/pro/stop")
    assert ef.odak_degeri() is None, "durdurmadan sonra ODAK E'si kaldı"
