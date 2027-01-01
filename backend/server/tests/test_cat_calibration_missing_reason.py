# -*- coding: utf-8 -*-
"""2.4.5 #42: kabin kalibrasyonu hiç yapılmamışken kedide AI Pro önerisi gelmez; ekran bunun nedenini DOĞRU söyler.

🔴 Kalibrasyonsuz güven tavanı 0,25, eşik 0,3 → hedef hiçbir karede bulunamıyor; panel "kamerayı biraz çevirin", `/propose` "konumlandırma
kendiliğinden tamamlanır" diyordu. ÖLÇÜT: durum + canlı kare + `/propose` aynı kodu (`kalibrasyon_yok`) ve aynı metni taşır; eşikler,
kalibrasyonlu davranış ve petri / fantom yolu DEĞİŞMEZ. Deneme B10 "ara sıra öneri çıkıyor" sanılmıştı → aynı kare her seferinde aynı sonuç."""

from __future__ import annotations

import numpy as np
import pytest
from fastapi import HTTPException

from pemf_testkit import ai_pro_rig as ap
from pemf_testkit import cross as capraz

TEXT_TR = "Kabin kalibrasyonu yapılmamış — kurulumu yapan kişi yapmalı."
FRAME = np.zeros((8, 8, 3), np.uint8)


def organ(reliability: float, calibrated: bool) -> dict:
    """Hattın organ sözlüğü: kalibrasyonsuzken güven 0,25'i geçemez (`guven_dokumu_hesapla`)."""
    return {
        "coord_3d_cm": [1.0, 2.0, 3.0],
        "reliability": reliability if calibrated else min(reliability, 0.25),
        "calibrated": calibrated,
        "reliability_components": {"calibration_cap": None if calibrated else 0.25},
    }


class Predictor:
    """`cat_organ` öngörücüsünün yerine: sıradaki sonucu döner."""

    def __init__(self):
        self.organs: dict = {2: organ(0.9, False)}
        self.plane: dict = {}

    def predict(self, path, **kw):
        return {"organs": self.organs, "kabin_duzlemi": self.plane, "_overlay_bgr": None}


@pytest.fixture
def o(monkeypatch, tmp_path):
    from pemf_backend.api import ai_router as air

    real = air._localize_organ
    ns = ap.kur(monkeypatch, tmp_path)
    monkeypatch.setattr(air, "_localize_organ", real)
    monkeypatch.setattr(air, "ai_service_enabled", lambda: False)
    monkeypatch.setattr(air.ai_pro_hedef, "duzlem_durumu", lambda: ns.plane_file)
    ns.plane_file = (None, None)
    ns.predictor = Predictor()
    monkeypatch.setattr(air, "_get_or_load_catorgan", lambda: ns.predictor)
    cat = air.ai_pro_hedef.SAGLAYICILAR["kedi"]
    for name, value in (("_duzlem_engeli", None), ("_isaretten_kalibre", False), ("_kabin_disi", False)):
        monkeypatch.setattr(cat, name, value, raising=False)
    monkeypatch.setattr(air, "_ai_hedef_modeli", "kedi")
    monkeypatch.setattr(air, "_ai_organ_id", 2)
    ns.cat = cat
    try:
        yield ns
    finally:
        ns.geri()


def measure(o, quality=None, frame=FRAME) -> bool:
    """Hazırlık döngüsünün bir ölçümü: lokalize et → önbelleğe yaz."""
    import time

    air = o.air
    found, x, y, z, rel, _ov, seen, *_ = air._localize_organ_kalite_kapili(frame, 2, quality)
    with air._ai_cache_lock:
        air._ai_organ_cache.update(
            {
                "x_mm": x, "y_mm": y, "z_mm": z, "reliability": rel, "localized": found, "kedi_var": seen,
                "at": time.time(), "organ_id": 2, "model": "kedi",
                **air._saglayici_cache_alanlari(),
                **air._kalite_alanlari(quality),
            }
        )  # fmt: skip
    return found


def propose(o):
    return o.c.post("/api/ai/pro/propose", json={"organ_id": 2, "duration_minutes": 5}, headers={"X-PEMF-Dil": "tr"})


def test_CRITICAL_no_calibration_gives_the_real_reason_everywhere(o):
    assert measure(o) is False
    st = o.c.get("/api/ai/pro/status", headers={"X-PEMF-Dil": "tr"}).json()
    assert (st["kapiEylemKodu"], st["kapiEylem"]) == ("kalibrasyon_yok", TEXT_TR)
    assert st["catDetected"] is True and st["localized"] is False
    r = propose(o)
    assert (r.status_code, r.headers.get("X-PEMF-Neden"), r.json()["detail"]) == (409, "kalibrasyon_yok", TEXT_TR)


def test_CRITICAL_uncalibrated_result_is_the_same_on_every_measurement(o):
    """B10: kalibrasyonsuzken hiçbir ölçümde öneri çıkmaz, neden de değişmez — hayvan görünsün, görünmesin, güven ne olursa olsun."""
    for organs in (
        {2: organ(0.99, False)},
        {},
        {2: organ(0.31, False)},
        {5: organ(0.9, False)},
        {2: organ(0.99, False)},
    ):
        o.predictor.organs = organs
        assert measure(o) is False
        r = propose(o)
        assert (r.status_code, r.headers.get("X-PEMF-Neden")) == (409, "kalibrasyon_yok"), organs


def test_live_frame_reply_carries_the_code(o):
    o.air._ai_relocalize = True
    j = ap.kare(o).json()
    assert (j["kapiEylemKodu"], j["detected"]) == ("kalibrasyon_yok", False), j


def test_dark_frame_does_not_hide_the_missing_calibration(o):
    measure(o, quality="karanlik")
    c = o.air._ai_organ_cache
    assert (c["kapi_eylem_kodu"], c["kapi_uyari"]) == ("kalibrasyon_yok", "")


def test_COUNTER_calibrated_dark_frame_still_blames_the_light(o):
    o.plane_file = ({"kamera": {}}, None)
    measure(o, quality="karanlik")
    c = o.air._ai_organ_cache
    assert c["kapi_eylem_kodu"] == "" and c["kapi_uyari"] == o.air.ai_pro_hedef.kalite_metni("karanlik")


def test_COUNTER_with_calibration_file_the_reason_is_not_calibration(o):
    o.plane_file = ({"kamera": {}}, None)
    o.predictor.organs = {5: organ(0.9, True)}  # hayvan var, seçilen organ görünmüyor
    assert measure(o) is False
    assert o.air._ai_organ_cache["kapi_eylem_kodu"] == ""
    r = propose(o)
    assert (
        r.status_code == 409 and "X-PEMF-Neden" not in r.headers and "duruşunu biraz değiştirin" in r.json()["detail"]
    )


def frame_with_marker(dictionary="DICT_5X5_50") -> np.ndarray:
    """Boş kabin karesi: zemin + basılı kabin işareti (ArUco), hayvan yok."""
    cv2 = capraz.paket_yoksa_atla("cv2")
    marker = cv2.aruco.generateImageMarker(cv2.aruco.getPredefinedDictionary(getattr(cv2.aruco, dictionary)), 0, 120)
    frame = np.full((480, 640, 3), 170, np.uint8)
    frame[300:460, 80:240] = 255
    frame[320:440, 100:220] = marker[..., None]
    return frame


def test_CRITICAL_marker_in_view_before_any_animal_is_not_called_uncalibrated(o):
    """2.4.5 (INC-Y): konumu yalnız işaretten bulan kabinde program yeni açıldı, hayvan daha konmadı: eksik olan hayvandır, kalibrasyon değil."""
    o.predictor.organs = {}
    assert measure(o, frame=frame_with_marker()) is False
    c = o.air._ai_organ_cache
    assert (c["kapi_eylem_kodu"], c["kapi_eylem"]) == ("", "")
    assert "kalibrasyon" not in o.cat.ipucu(False, "Mide").lower()
    r = propose(o)
    assert r.status_code == 409 and "X-PEMF-Neden" not in r.headers and r.json()["detail"] != TEXT_TR
    measure(o)  # işaret bir an görünmedi
    assert o.air._ai_organ_cache["kapi_eylem_kodu"] == ""


def test_CRITICAL_measurement_of_the_animal_still_decides(o):
    """İşaret görünse de hayvanlı ölçüm konumu ondan çıkaramadıysa neden yine kalibrasyondur."""
    o.predictor.organs = {}
    measure(o, frame=frame_with_marker())
    o.predictor.organs = {2: organ(0.9, False)}
    measure(o, frame=frame_with_marker())
    assert o.air._ai_organ_cache["kapi_eylem_kodu"] == "kalibrasyon_yok"


@pytest.mark.parametrize(
    "case", ["other_print", "no_camera_data", "no_config_file", "broken_config", "unreadable_frame"]
)
def test_COUNTER_marker_that_cannot_give_a_position_does_not_hide_the_reason(o, monkeypatch, case):
    from pemf_ai.inference_cat_organ.lib import cabin_config as cc

    frame = frame_with_marker("DICT_7X7_50" if case == "other_print" else "DICT_5X5_50")
    if case == "no_camera_data":
        monkeypatch.setattr(cc, "has_perspective_data", lambda cfg: False)
    elif case == "no_config_file":
        monkeypatch.setattr(cc, "varsayilan_kabin_yaml", lambda: None)
        monkeypatch.setattr(cc, "has_perspective_data", lambda cfg: True)
    elif case == "broken_config":

        def broken(path):
            raise ValueError("bozuk")

        monkeypatch.setattr(cc, "load_cabin_config", broken)
    elif case == "unreadable_frame":
        frame = np.zeros((0, 0, 3), np.uint8)
        monkeypatch.setattr(o.air, "_gecici_gorsel_yaz", lambda path, img: None)
    o.predictor.organs = {}
    assert measure(o, frame=frame) is False
    assert o.air._ai_organ_cache["kapi_eylem_kodu"] == "kalibrasyon_yok"


def test_marker_is_searched_only_while_it_can_change_the_answer(o, monkeypatch):
    """Arama ~0,25 sn: kalibrasyon dosyası varken, işaret bir kez görüldükten sonra ve hayvanlı ölçümde yapılmaz."""
    from pemf_ai.inference_cat_organ.lib import marker_view

    searched = []
    monkeypatch.setattr(marker_view, "cabin_marker_visible", lambda img: bool(searched.append(1)) or len(searched) > 1)
    measure(o)  # hayvanlı
    o.predictor.organs = {}
    o.plane_file = ({"kamera": {}}, None)
    measure(o)
    assert searched == []
    o.plane_file = (None, None)
    for _ in range(4):
        measure(o)
    assert searched == [1, 1]


def test_COUNTER_cabin_measured_from_the_marker_is_not_called_uncalibrated(o):
    """Dosya yok ama kabin işareti (ArUco) bu ölçümde konumu verdi: hedef bugünkü gibi bulunur; işaret bir an kaybolup hayvan da görünmezse
    son bilgi geçerlidir. İşaretsiz ölçüm gelince neden yine kalibrasyon."""
    o.predictor.organs = {2: organ(0.8, True)}
    assert measure(o) is True and o.air._ai_organ_cache["kapi_eylem_kodu"] == ""
    o.predictor.organs = {}
    assert measure(o) is False and o.air._ai_organ_cache["kapi_eylem_kodu"] == ""
    o.predictor.organs = {2: organ(0.8, False)}
    assert measure(o) is False and o.air._ai_organ_cache["kapi_eylem_kodu"] == "kalibrasyon_yok"


@pytest.mark.parametrize(
    "block,code,word",
    [
        ("kalibrasyon_bozuk", "kalibrasyon_bozuk", "kurulumu yapan kişi"),
        ("kamera_oynamis", "kalibrasyon_kamera_oynamis", "kurulumu yapan kişi"),
        ("kalibrasyon_kamera_farkli", "kalibrasyon_kamera_farkli", "kabin kamerasını seçin"),
        ("bilinmeyen_kod", "", ""),
    ],
)
def test_other_calibration_blocks_reach_the_cat_panel_too(o, block, code, word):
    o.plane_file = ({"kamera": {}}, None)
    o.predictor.plane = {"engeller": [block]}
    measure(o)
    c = o.air._ai_organ_cache
    assert c["kapi_eylem_kodu"] == code and word in c["kapi_eylem"]


def test_hint_for_an_absent_animal_is_kept_when_only_the_camera_moved(o):
    o.plane_file = ({"kamera": {}}, None)
    o.predictor.plane = {"engeller": ["kamera_oynamis"]}
    measure(o)
    assert "kurulumu yapan" in o.cat.ipucu(True, "Mide") and "kurulumu yapan" not in o.cat.ipucu(False, "Mide")


def test_english_text_and_research_gate_carry_the_code(o, monkeypatch):
    measure(o)
    r = o.c.post("/api/ai/pro/propose", json={"organ_id": 2}, headers={"X-PEMF-Dil": "en"})
    assert r.json()["detail"] == "The cabin has not been calibrated. The person who installed it should do this."
    monkeypatch.setattr(o.air.ai_pro_hedef, "duzlem_surus_engeli", lambda s: "kalibrasyon_yok")
    with pytest.raises(HTTPException) as e:
        o.air._duzlem_kalibrasyonu_kapisi(o.air.ai_pro_hedef.SAGLAYICILAR["petri"])
    assert e.value.headers == {"X-PEMF-Neden": "kalibrasyon_yok"} and e.value.status_code == 409
