# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""2.4.5 yayın öncesi deneme (YT-9) · HASTA GÜVENLİĞİ: kabin kamerası okunuyor ama görüntü DONMUŞ (hep aynı kare) → kamera kaybıyla aynı.

Ölçülen: kamera kopunca 2,3 sn'de duraklayan sürüş donmuş görüntüde 20 sn sürdü, uyarı yoktu; hayvan kalksa bile son görülen yere doz verilirdi.
Kural: görüntü `FROZEN_AFTER_SN` boyunca hiç değişmezse okuma başarısız sayılır; sonrası GB-B1'in yolu (STOP, seans sürer, Sürdür ister). Gerçek
algılayıcıda gürültü yüzünden iki kare aynı olmaz. Düzeneğin geri kalanı `test_GI3_GBB1_ai_pro_stops_on_camera_loss.py` ile aynı."""

from __future__ import annotations

import time

import numpy as np
import pytest

from pemf_testkit import ai_pro_rig as ap


def noise(seed: int) -> np.ndarray:
    return np.random.default_rng(seed).integers(0, 255, (64, 64, 3), dtype=np.uint8)


class Camera:
    """`freeze_at`: bu okumadan sonra hep aynı kare; `thaw_after`: donmanın kaçıncı saniyesinde görüntü döner."""

    freeze_at = None
    thaw_after = None
    shared: dict = {}

    def __init__(self, *a, **k):
        pass

    def isOpened(self):  # noqa: N802
        return True

    def read(self):
        s = type(self).shared
        s["n"] = s.get("n", 0) + 1
        if self.freeze_at is None or s["n"] <= self.freeze_at:
            return True, noise(s["n"])
        s.setdefault("since", time.monotonic())
        if self.thaw_after is not None and time.monotonic() - s["since"] >= self.thaw_after:
            return True, noise(s["n"])
        return True, noise(self.freeze_at)

    def release(self):
        pass


def camera(**kw):
    return type("K", (Camera,), {"shared": {}, **kw})


@pytest.fixture
def d(monkeypatch, tmp_path):
    from pemf_backend.ai import ai_pro_target
    from pemf_backend.cabin import cabin_camera

    from pemf_testkit.recorder_hardware import gercek_hc

    monkeypatch.setattr(cabin_camera, "FROZEN_AFTER_SN", 0.6)
    monkeypatch.setattr(ai_pro_target.KediSaglayici, "yukle", lambda self: None)
    ns = ap.kur(monkeypatch, tmp_path, dongu_noop=False)
    try:
        with gercek_hc() as hc:
            monkeypatch.setattr(ns.api.state, "hardware", hc)
            ns.hc = hc
            yield ns
    finally:
        ns.air._ai_loop_active = False
        ap.dongu_bitir(ns.air)
        ns.geri()


def start(d, monkeypatch, **kw):
    monkeypatch.setattr(d.air.cv2, "VideoCapture", camera(**kw))
    _pid, r = ap.onayli_baslat(d, sure_dk=5)
    assert r.status_code == 200, r.text[:300]
    assert ap.bekle(lambda: bool(ap.calisan(d)), 8), "aparat: döngü bobini sürmedi"


def active(d) -> bool:
    with d.api._session_lock:
        return bool(d.api._active_session.get("is_active"))


def test_CRITICAL_frozen_picture_stops_the_coils_and_keeps_the_session(d, monkeypatch):
    start(d, monkeypatch, freeze_at=6)
    assert ap.bekle(lambda: not ap.calisan(d), 10), "görüntü donmuşken bobinler sürülüyor"
    assert ap.bekle(lambda: d.c.get("/api/ai/pro/status").json()["kameraKoptu"] is True, 10), "panel nedeni öğrenmedi"
    pause = d.air._duraklatma_yuku()
    assert (pause["aktif"], pause["neden"]) == (True, "kamera")
    ap.bekle(lambda: False, 1.0)
    assert active(d) and not ap.calisan(d)


def test_CRITICAL_when_the_picture_moves_again_only_the_operator_resumes(d, monkeypatch):
    start(d, monkeypatch, freeze_at=6, thaw_after=4.0)
    cache = d.air._ai_organ_cache
    assert ap.bekle(lambda: cache.get("kamera_koptu") is True, 10), "aparat: donma fark edilmedi"
    assert ap.bekle(lambda: cache.get("kamera_koptu") is False and cache.get("localized") is True, 10), (
        "görüntü döndü ama konum yeniden ölçülmedi"
    )
    ap.bekle(lambda: False, 1.0)
    assert not ap.calisan(d), "görüntü dönünce sürüş onaysız başladı"
    assert d.c.post("/api/ai/pro/surdur", json={"onay": True}).status_code == 200
    assert ap.bekle(lambda: bool(ap.calisan(d)), 4)


def test_COUNTER_a_still_cabin_with_sensor_noise_is_not_frozen(d, monkeypatch):
    start(d, monkeypatch)
    ap.bekle(lambda: False, 3.0)
    assert sorted(ap.calisan(d)) == list(range(1, 8)) and not d.air._duraklatma_yuku()["aktif"]


def test_prep_with_a_frozen_picture_gives_no_position(d, monkeypatch):
    monkeypatch.setattr(d.air.cv2, "VideoCapture", camera(freeze_at=6))
    assert d.c.post("/api/ai/pro/hazirlik/baslat", json={}).status_code == 200
    try:
        assert ap.bekle(lambda: d.air._ai_organ_cache.get("kamera_koptu") is True, 10), (
            "hazırlık donmuş görüntüyü fark etmedi"
        )
        assert d.air._ai_organ_cache.get("localized") is False
    finally:
        d.c.post("/api/ai/pro/hazirlik/durdur")


class Clock:
    now = 100.0

    def __call__(self):
        return self.now


@pytest.fixture
def guard(monkeypatch):
    from pemf_backend.cabin import cabin_camera

    clock = Clock()
    g = cabin_camera.FrozenPictureGuard(clock=clock)

    def read(frame, after=0.0, ok=True):
        clock.now += after
        return g.read(type("Cap", (), {"read": staticmethod(lambda: (ok, frame))}))[0]

    return read


def test_guard_waits_for_the_limit_and_forgets_on_change(guard):
    from pemf_backend.cabin.cabin_camera import FROZEN_AFTER_SN as limit

    a, b = noise(1), noise(2)
    assert [guard(a), guard(a, limit - 0.01), guard(a, 0.02), guard(b), guard(b, limit - 0.01), guard(b, 0.02)] == [
        True, True, False, True, True, False,
    ]  # fmt: skip


def test_guard_counts_time_across_failed_reads_and_drawing_on_the_frame(guard):
    from pemf_backend.cabin.cabin_camera import FROZEN_AFTER_SN as limit

    frame = noise(1)
    assert guard(frame)
    frame[:] = 0  # çağıran karenin üstüne çizdi: karşılaştırma kendi kopyasıyla
    assert guard(None, limit, ok=False) is False
    assert guard(noise(1), 0.1) is False, "kopan ve aynı kareyle dönen kamera donmuştur"


@pytest.mark.parametrize("value", [0, 255])
def test_COUNTER_a_uniform_picture_is_left_to_the_light_check(guard, value):
    """Tümü siyah / beyaz kare gerçekten birebir aynı olabilir; onu karanlık / parlaklık denetimi zaten durdurur ve doğru nedeni söyler."""
    flat = np.full((64, 64, 3), value, np.uint8)
    assert all(guard(flat, 5.0) for _ in range(4))
