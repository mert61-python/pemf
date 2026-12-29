# -*- coding: utf-8 -*-
"""TY2 (istem 85) · AI Pro sürüş hattı ↔ sürüş kipi: Kontrol sekmesinin ⚡ Sürüş Kipi isteği (donanım denetleyicisi, TEK kaynak) ODAK planının
kipini belirler; AI Pro ve Kontrol AYNI maskeyi gönderir.

  - hepsi çift yönlü → çift yönlü modeller (eski davranış) · hepsi tek yönlü → tek yönlü modeller · karışık → `surusKipiKarma` (SÜRMEZ)
  - plan / mühür `kip_maskesi` taşır; `/start` onaydan sonra kip değiştiyse 409 (onay TÜKETİLMEZ); döngü her adımda mühürdeki kiple eşler —
    farklıysa duty 0 (`surusKipiDegisti`).
Gerçek donanım denetleyicisi (`gercek_hc`) + gerçek alan modeli; EN ALT sahte yalnız ODAK modeli (test_ODK_ai_pro_integration aparatı).
"""

from __future__ import annotations

import json
import os
import types
from unittest import mock

import pytest

from pemf_testkit import ai_pro_rig as ap
from pemf_testkit import kok
from pemf_testkit.shared.ODK_ai_pro_integration import M2, P2, _DogruModel, _Hat, _hazirlik, _oner, _Sonuc, o

KOK = str(kok())


def _tek_kalibrasyon(kok):
    yol = os.path.join(kok, "kabin_kalibrasyonu", "alan_kalibrasyonu.json")
    with open(yol, encoding="utf-8") as fh:
        K = json.load(fh)
    with open(
        os.path.join(KOK, "backend", "server", "tests", "data", "focus_calib_one_add.json"), encoding="utf-8"
    ) as fh:
        K["duty_egrisi_olcum_tek"] = json.load(fh)["duty_egrisi_olcum_tek"]
    with open(yol, "w", encoding="utf-8") as fh:
        json.dump(K, fh)


def _tek_kur(o, monkeypatch):
    """Kalibrasyona tek yönlü eğri + Kontrol'den 'Hepsi Unipolar' + tek yönlü sahte model (çift yönlü çağrı aparatın modeline gider)."""
    from pemf_ai.focus import recommend as oneri

    _tek_kalibrasyon(o.kok)
    At = oneri.alan_modeli(o.kok, tek=True)
    tek = _DogruModel(At, [M2])
    tek.kip_maskesi = 0x7F
    monkeypatch.setattr(oneri, "model_al", lambda kip, **k: tek if k.get("tek") else o.model)
    o.hc.surus_kipi_ayarla(0x1F)
    return At, tek


def test_KRITIK_TY2_surus_kipi_maskesi_DONANIM_istegi_ve_YETENEK(monkeypatch):
    import pemf_backend.ai.ai_pro_target as hedef
    from pemf_backend.api import api_server

    def hw(v):
        monkeypatch.setattr(api_server.state, "hardware", v)
        return hedef.surus_kipi_maskesi()

    assert hw(types.SimpleNamespace(surus_kipi_istegi=lambda: 0x1F)) == 0x7F
    assert hw(types.SimpleNamespace(surus_kipi_istegi=lambda: 0x01)) == 0x61
    assert hw(types.SimpleNamespace(surus_kipi_istegi=lambda: 0x9F)) == 0x7F  # 8. bit (bobin yok) maskeye girmez
    assert hw(types.SimpleNamespace(surus_kipi_istegi=lambda: 0)) == 0x60
    assert hw(types.SimpleNamespace(surus_kipi_istegi=lambda: True)) == 0x60  # bool tamsayı sayılmaz
    assert hw(mock.MagicMock()) == 0x60  # test sahtesinin dönüşü tamsayı değil → varsayılan çift yönlü
    assert hw(types.SimpleNamespace()) == 0x60
    assert hw(None) == 0x60


def test_KRITIK_TY2_donanim_SURUS_KIPI_ISTEGI_ayarlanani_doner():
    from pemf_testkit.recorder_hardware import gercek_hc

    with gercek_hc() as hc:
        assert hc.surus_kipi_istegi() == 0
        hc.surus_kipi_ayarla(0x1F)
        assert hc.surus_kipi_istegi() == 0x1F
        hc.surus_kipi_ayarla(0)


@pytest.mark.parametrize("dil, parca", [("tr", "onaydan sonra değişti"), ("en", "changed after approval")])
def test_KRITIK_TY2_surus_kipi_engeli_MUHUR_ile_simdiki(monkeypatch, dil, parca):
    import pemf_backend.ai.ai_pro_target as hedef

    monkeypatch.setattr(hedef, "surus_kipi_maskesi", lambda: 0x60)
    assert hedef.surus_kipi_engeli(None) is None
    assert hedef.surus_kipi_engeli({"doz_mT": 0.4}) is None  # eski mühür = çift yönlü
    assert hedef.surus_kipi_engeli({"kip_maskesi": 0x60}) is None
    assert parca in hedef.surus_kipi_engeli({"kip_maskesi": 0x7F}, dil=dil)


def test_KRITIK_TY2_TEK_YONLU_oneri_MUHUR_baslat_SURER_kip_degisince_SIFIR(o, monkeypatch):
    from pemf_backend.ai import ai_approval

    At, tek = _tek_kur(o, monkeypatch)
    _hazirlik(o)
    r = _oner(o, doz_mT=0.4)
    assert r.status_code == 200, r.text[:300]
    od, sp = r.json()["specs"]["odak"], r.json()["specs"]
    assert (
        od["surus"] == "tek"
        and od["kip_maskesi"] == 0x7F
        and od["doz_tanimi"] == "tepe"
        and od["kalibrasyon"] == At.kimlik
    )
    assert od["ac_mT"] < od["tepe_mT"] and max(sp["D"]) <= 0.5
    pid = r.json()["proposalId"]
    ai_approval.approve(pid, "arastirmaci@test.local")
    s = o.c.post("/api/ai/pro/start", json={"proposal_id": pid})
    assert s.status_code == 200, s.text[:300]
    assert o.tekil.odak_ayari["kip_maskesi"] == 0x7F
    _Hat.sonuc = _Sonuc([(P2, M2, 300)])
    j = ap.kare(o).json()
    assert j.get("driven") is True, j
    assert o.tekil.son_odak_engel is None
    # Kontrol'den 'Hepsi Bipolar' (seans sürerken): döngü mühürdeki tek yönlü kiple eşleyemez → SÜRMEZ
    o.hc.surus_kipi_ayarla(0)
    assert o.tekil.predict(*M2, 1) == ([0.0] * 7, [0.0] * 7, 0.0)
    assert o.tekil.son_odak_engel == {"engel": "surusKipiDegisti", "engel_ek": {}}
    # karışık maskeye geçilirse de neden "kip değişti" (plan denenmeden — `surusKipiKarma` DEĞİL)
    o.hc.surus_kipi_ayarla(0x01)
    assert o.tekil.predict(*M2, 1) == ([0.0] * 7, [0.0] * 7, 0.0)
    assert o.tekil.son_odak_engel["engel"] == "surusKipiDegisti"


def test_KRITIK_TY2_KARISIK_kip_ve_TEK_YONLU_egrisiz_kalibrasyon_ve_CIFT_model_409(o, monkeypatch):
    from pemf_ai.focus import recommend as oneri

    _hazirlik(o)
    o.hc.surus_kipi_ayarla(0x01)  # yalnız bobin 1 tek yönlü
    r = _oner(o, doz_mT=0.4)
    assert r.status_code == 409 and "karışık" in r.json()["detail"], r.text[:300]
    o.hc.surus_kipi_ayarla(0x1F)
    r = _oner(o, doz_mT=0.4)  # kalibrasyonda tek yönlü eğri YOK
    assert r.status_code == 409 and "tek yönlü duty eğrisi yok" in r.json()["detail"], r.text[:300]
    _tek_kalibrasyon(o.kok)
    monkeypatch.setattr(oneri, "model_al", lambda kip, **k: o.model)  # çift yönlü model (üst veride kip yok)
    r = _oner(o, doz_mT=0.4)
    assert r.status_code == 409 and "sürüş kipi için eğitilmemiş" in r.json()["detail"], r.text[:300]
    o.hc.surus_kipi_ayarla(0)


def test_KRITIK_TY2_onaydan_sonra_KIP_DEGISIRSE_baslat_409_onay_TUKETILMEZ(o):
    from pemf_backend.ai import ai_approval

    _hazirlik(o)
    r = _oner(o, doz_mT=0.4)
    assert r.status_code == 200 and r.json()["specs"]["odak"]["kip_maskesi"] == 0x60, r.text[:300]
    pid = r.json()["proposalId"]
    ai_approval.approve(pid, "arastirmaci@test.local")
    o.hc.surus_kipi_ayarla(0x1F)
    s = o.c.post("/api/ai/pro/start", json={"proposal_id": pid})
    assert s.status_code == 409 and "onaydan sonra değişti" in s.json()["detail"], s.text[:300]
    o.hc.surus_kipi_ayarla(0)
    s = o.c.post("/api/ai/pro/start", json={"proposal_id": pid})
    assert s.status_code == 200, s.text[:300]  # onay tüketilmemişti


def test_KRITIK_TY2_dongu_PLANIN_maskesi_muhurden_FARKLIYSA_sifir(o, monkeypatch):
    """İki okuma arasında kip değişirse (plan başka kiple yapıldı) döngü yine SÜRMEZ."""
    import pemf_backend.ai.ai_pro_target as hedef

    o.tekil.odak_ayari = {"doz_mT": 0.4, "kip": "FANTOM", "hedef_etiket": "", "frek_hz": 100.0, "kip_maskesi": 0x60}
    D, _, _ = o.tekil.predict(*M2, 1)
    assert any(d > 0 for d in D)
    monkeypatch.setattr(hedef, "odak_plani", lambda *a, **k: {"duty": [0.2] * 7, "faz": [0.0] * 7, "kip_maskesi": 0x7F})
    assert o.tekil.predict(*M2, 1) == ([0.0] * 7, [0.0] * 7, 0.0)
    assert o.tekil.son_odak_engel["engel"] == "surusKipiDegisti"
    o.tekil.odak_ayari = None


def test_KRITIK_TY2_odak_ayarla_MUHURDEKI_kip_maskesi_ESKI_muhur_CIFT_YONLU():
    import pemf_backend.ai.ai_pro_target as hedef

    sag = types.SimpleNamespace(ad="fantom", odak_ayari=None)
    hedef.odak_ayarla(sag, {"doz_mT": 0.4, "kip": "FANTOM"}, "T1")
    assert sag.odak_ayari["kip_maskesi"] == 0x60
    hedef.odak_ayarla(sag, {"doz_mT": 0.4, "kip": "FANTOM", "kip_maskesi": 0x7F}, "T1")
    assert sag.odak_ayari["kip_maskesi"] == 0x7F


@pytest.mark.parametrize("istek, tek", [(0x1F, True), (0, False)])
def test_KRITIK_TY2_petri_TAVANLARI_secili_kiple(monkeypatch, istek, tek):
    import pemf_backend.ai.ai_pro_target as hedef
    from pemf_ai.focus import recommend as oneri

    cagri = []
    monkeypatch.setattr(hedef, "surus_kipi_maskesi", lambda: 0x60 | istek)
    monkeypatch.setattr(hedef, "duzlem_veri_koku", lambda: "kok")
    monkeypatch.setattr(oneri, "alan_modeli", lambda kok, f=None, **k: cagri.append(k) or "A")
    monkeypatch.setattr(oneri, "petri_tavanlari", lambda A, kuyular: {"A": A})
    sag = types.SimpleNamespace(ad="petri", son_lokalizasyon_meta=lambda: {})
    assert hedef.odak_tavanlari(sag, 100.0) == {"A": "A"}
    assert cagri == ([{"tek": True}] if tek else [{}])
