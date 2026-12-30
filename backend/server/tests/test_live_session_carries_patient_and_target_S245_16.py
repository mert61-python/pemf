# -*- coding: utf-8 -*-
"""2.4.5 #16 — canlı seans durumu hastanın adını, hedefi ve hangi Başlat'la açıldığını taşır; yetkisiz cihaz bunları GÖREMEZ.

ÖLÇÜLEN KUSUR: `activeTreatment` ad / hedef taşımıyordu; ad ayrı bir anlık görüntüyle SONRADAN geliyordu ve AI Pro seansında hiç yoktu →
bilgisayardan başlatılan seansta telefonun kartında hasta ve hedef satırı boştu.
SÖZLEŞME (`ZINCIR\\s245\\SOZLESME.md`): `hastaAdi`, `hedef`, `baslatmaTuru` seansın "sürüyor" iletisiyle AYNI iletide; seans bitince null.
AI Pro'da hedef mod adında kalır (null). Ad yalnız eşleşmiş / kimlikli istemciye giden kanallarda; sağlık, ölçüm, bildirim ve ikiz
gövdelerinde YOK.
GERÇEK: uç gövdeleri, canlı durum, donanım kontrolcüsü (kayıtçı kuyruk), eşleştirme kapısı. Sahte: DB yeri (tmp), lokalizasyon, doz.
"""

from __future__ import annotations

import json

import pytest

from pemf_testkit.kd_calibration_helper import odak_tahminci  # noqa: F401 — AI Pro önerisi sahte kanıtla
from pemf_testkit.shared.ai_pro_session_tied_to_patient_closed_E15_E07 import U1, _oner_onayla_baslat, o  # noqa: F401
from pemf_testkit.shared.LE1_LAN_only_paired_device_Y329 import KOD, LAN, YEREL

ALANLAR = ("hastaAdi", "hedef", "baslatmaTuru")
AD, HEDEF = "Boncuk-S24516", "Doku İyileşmesi"


@pytest.fixture
def yayin(monkeypatch):
    """`live_state`in yayınladığı `session_update` iletileri, sırasıyla."""
    from pemf_backend.device import live_state as ls

    giden: list = []
    monkeypatch.setattr(ls, "_ws_broadcast_sync", lambda m, alicilar=None: giden.append(json.loads(json.dumps(m))))
    return lambda: [m["data"] for m in giden if m["type"] == "session_update"]


def _alanlar(d: dict) -> tuple:
    return tuple(d.get(a, "YOK") for a in ALANLAR)


def _canli() -> dict:
    from pemf_backend.device import live_state as ls

    return ls._build_ws_snapshot()["activeTreatment"]


def _elle(o, **ek):
    govde = {
        "mode": "Manuel",
        "frequency": 100,
        "intensity": 1.5,
        "duty": 20,
        "phase": 0,
        "duration_minutes": 5,
        "coil_ids": [1],
    }
    r = o.c.post("/api/session/start", json={**govde, **ek})
    assert r.status_code == 200, r.text[:300]


def test_KRITIK_16_elle_seans_ad_hedef_ve_dugme_SEANSLA_AYNI_iletide(o, yayin):
    _elle(o, patient_name=AD, target_condition=HEDEF, baslatma_turu="toplu")
    ilk = next(d for d in yayin() if d["isActive"])
    assert _alanlar(ilk) == (AD, HEDEF, "toplu"), ilk
    assert _alanlar(_canli()) == (AD, HEDEF, "toplu")
    from pemf_backend.device import live_state as ls

    ls.update_measured_intensity(1.2, 6, 1.3)  # seans sürerken gelen ölçüm yayını adı düşürmez
    assert _alanlar(yayin()[-1]) == (AD, HEDEF, "toplu")
    assert o.c.post("/api/session/stop").status_code == 200
    assert _alanlar(yayin()[-1]) == (None, None, None), "biten seansın hastası kartta kaldı"
    assert _alanlar(_canli()) == (None, None, None)


def test_KRITIK_16_hasta_ve_hedef_SECILMEDIYSE_null_onceki_hayvan_KALMAZ(o, yayin):
    _elle(o, patient_name=AD, target_condition=HEDEF, baslatma_turu="toplu")
    o.c.post("/api/session/stop")
    _elle(o, patient_name="  ", target_condition="")
    assert _alanlar(_canli()) == (None, None, None)


def test_16_ad_yazilmadiysa_kayitli_hastanin_adi(o, yayin, monkeypatch):
    class _Hastalar:
        def get_patient(self, kimlik):
            return {"id": kimlik, "name": "Kayıtlı Ad", "species": "Kedi"}

        def touch_last_treatment(self, kimlik):
            return None

    monkeypatch.setattr(o.api, "get_patient_database", lambda: _Hastalar())
    _elle(o, patient_id=U1, baslatma_turu="bobin")
    assert _alanlar(next(d for d in yayin() if d["isActive"])) == ("Kayıtlı Ad", None, "bobin")


def test_KARSIT_16_beklenmedik_hasta_kaydi_baslatmayi_DUSURMEZ(o, yayin, monkeypatch):
    class _Bozuk:
        def get_patient(self, kimlik):
            return "bozuk kayıt"

        def touch_last_treatment(self, kimlik):
            return None

    monkeypatch.setattr(o.api, "get_patient_database", lambda: _Bozuk())
    _elle(o, patient_id=U1, patient_name=AD)
    assert _alanlar(_canli()) == (AD, None, None)


def test_KRITIK_16_AI_Pro_seansinda_hastanin_adi_HER_TURDA_var_durunca_YOK(o, yayin):
    from pemf_testkit import ai_pro_rig as ap

    _oner_onayla_baslat(o, {"patient_id": U1, "patient_name": AD})
    for _ in range(2):
        o.c.post("/api/ai/ai_pro/frame", data={"image_base64": "/9j/2Q==", "client_id": ""})
    assert ap.bekle(lambda: any(d["isActive"] for d in yayin()), 5), "aparat: AI Pro canlı duruma yazmadı"
    aktif = [d for d in yayin() if d["isActive"]]
    assert {_alanlar(d) for d in aktif} == {(AD, None, None)}, aktif[-1]
    assert o.c.get("/api/session/active").json()["patient_name"] == AD
    o.c.post("/api/ai/pro/stop")
    assert _alanlar(_canli()) == (None, None, None)


def test_16_AYNI_AI_seansinin_tekrarli_cagrisi_adi_KORUR(o):
    o.api.start_ai_session(0.0, 0.0, 20, [1], "AI (Auto)", hasta={"id": U1, "name": AD})
    o.api.start_ai_session(0.0, 0.0, 20, [1], "AI (Auto)")
    assert o.api._active_session["patient_name"] == AD
    assert o.c.post("/api/session/stop").status_code == 200


def test_KRITIK_16_ACIL_DURDUR_adi_da_temizler(o, yayin):
    _elle(o, patient_name=AD, target_condition=HEDEF, baslatma_turu="toplu")
    assert o.c.post("/api/hardware/emergency_stop").status_code == 200
    assert _alanlar(_canli()) == (None, None, None)


@pytest.fixture
def klinik(o, monkeypatch, tmp_path):
    """Seansı süren cihaz + GERÇEK eşleştirme kapısı (LAN anahtar ister)."""
    from fastapi.testclient import TestClient
    from pemf_backend.common import path_utils
    from pemf_backend.security import auth
    from pemf_backend.security import pairing as eslesme
    from pemf_backend.security import secrets_manager as sm

    _elle(o, patient_name=AD, target_condition=HEDEF, baslatma_turu="toplu")
    monkeypatch.setattr(o.api.state.core, "stm_is_connected", True, raising=False)  # sağlık ucu çekirdekten okur
    gercek = sm.get_secret
    monkeypatch.setattr(auth, "_require", True)
    monkeypatch.setattr(eslesme, "_dosya_yolu", tmp_path / eslesme.KAYIT_ADI)
    monkeypatch.setattr(sm, "get_secret", lambda k, *a, **kw: KOD if k == "pairing_code" else gercek(k, *a, **kw))
    monkeypatch.setattr(path_utils, "get_pairing_code", lambda: KOD)
    eslesme._sifirla_test_icin()
    yield lambda adres: TestClient(o.api.app, client=adres)
    monkeypatch.setattr(auth, "_require", False)
    eslesme._sifirla_test_icin()


def test_KRITIK_16_VERI_YALITIMI_eslesmemis_cihaz_adi_GORMEZ_eslesmis_gorur(klinik):
    from starlette.websockets import WebSocketDisconnect

    yabanci = klinik(LAN)
    with pytest.raises(WebSocketDisconnect) as e:
        with yabanci.websocket_connect("/ws") as ws:
            ws.receive_text()
    assert e.value.code == 1008
    for yol in ("/api/dashboard-snapshot", "/api/session/active"):
        r = yabanci.get(yol)
        assert r.status_code in (401, 403) and AD not in r.text, (yol, r.status_code)
    anahtar = yabanci.post("/api/auth/exchange", json={"code": KOD, "ad": "Telefon"}).json()["token"]
    with klinik(LAN).websocket_connect(f"/ws?token={anahtar}") as ws:
        assert _alanlar(json.loads(ws.receive_text())["data"]["activeTreatment"]) == (AD, HEDEF, "toplu")


def test_KRITIK_16_VERI_YALITIMI_kimliksiz_ve_yan_kanallarda_ad_YOK(o, klinik):
    from pemf_backend.device import live_state as ls

    for yol in ("/api/health", "/api/system/info"):
        for adres in (LAN, YEREL):
            assert AD not in klinik(adres).get(yol).text, (yol, adres)
    assert AD not in klinik(YEREL).get("/metrics").text
    assert AD not in json.dumps(ls._build_ws_snapshot()["notifications"], ensure_ascii=False)
    assert AD not in json.dumps(o.api._ikiz_hedef(), ensure_ascii=False, default=str), "dijital ikiz yayını adı taşıyor"
