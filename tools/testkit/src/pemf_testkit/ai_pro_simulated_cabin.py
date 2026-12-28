# -*- coding: utf-8 -*-
"""TEST YARDIMCISI — AI Pro seans döngüsü BENZETİM SAATİYLE (BG76 · BG60). ⚠️ pytest TOPLAMAZ.

GERÇEK `_ai_pro_loop` + GERÇEK `HardwareController` (kayıtçı kart); sahte olan yalnız kamera, konum ölçümü, doz planı ve SAAT. Kamera
okuması, ölçüm ve tur uykusu saati ilerletir → 20 dakikalık seans saniyenin altında koşar ve ölçülen süreler belirlenimcidir. Konum
bekçisinin turu 0,1 benzetim saniyesinde bir çağrılır (ürünün iş parçacığı yerine).
"""

from __future__ import annotations

import threading
import time
import types

import numpy as np
from pemf_backend.ai import ai_pro_measurement_time

from pemf_testkit import ai_pro_rig as ap

PLAN = [0.30] * 7
#: (model, hedef) — kedide 0 "Tüm Vücut"tur.
MODELS = [("petri", 1), ("fantom", 1), ("kedi", 2)]


class SimulatedCabin:
    """Kabin + kamera + saat. `lost_s` / `back_s`: ilk sürüşten sonra hedefin kaybolduğu / döndüğü an; `events`: `(ilk sürüşten sonra sn,
    işlev)` listesi. Kare, çekildiği andaki görüntüyü taşır. `short_s`: KISA ölçümün süresi (Y782); None = kısa ölçüm de `measure_s` sürer."""

    def __init__(self, ns, *, measure_s: float, end_s: float, lost_s=None, back_s=None, events=(), short_s=None):
        self.ns, self.measure_s, self.end_s = ns, measure_s, end_s
        self.short_s = short_s
        self.short_measurements = 0
        self.lost_s, self.back_s = lost_s, back_s
        self.events = sorted(events, key=lambda e: e[0])
        self.t0 = self.t = time.monotonic()
        self.first_drive = self.first_stop = self.frame_at = None
        self.driven_s = 0.0
        self.measured_at: list[float] = []

    def visible(self, at: float) -> bool:
        if self.lost_s is None or self.first_drive is None:
            return True
        since = at - self.first_drive
        return since < self.lost_s or (self.back_s is not None and since >= self.back_s)

    def advance(self, seconds: float) -> None:
        target = self.t + max(0.0, float(seconds))
        while self.t < target - 1e-9:
            step = min(0.1, target - self.t)
            if ap.calisan(self.ns):
                self.driven_s += step
            self.t += step
            guard = getattr(self.ns.air, "_dogrulama_bekcisi_turu", None)
            if guard is not None:
                guard(lambda: self.ns.air._ai_loop_active)
            self._observe()
        if self.t - self.t0 > self.end_s:
            self.ns.air._ai_loop_active = False

    def _observe(self) -> None:
        running = bool(ap.calisan(self.ns))
        if running and self.first_drive is None:
            self.first_drive = self.t
        if self.first_drive is None:
            return
        if not running and self.first_stop is None:
            self.first_stop = self.t
        while self.events and self.t - self.first_drive >= self.events[0][0]:
            self.events.pop(0)[1]()

    # — kamera —
    def isOpened(self):  # noqa: N802
        return True

    def set(self, *a):
        return True

    def get(self, *a):
        return 0.0

    def read(self):
        self.advance(0.05)
        self.frame_at = self.t
        return True, np.zeros((48, 64, 3), np.uint8)

    def release(self):
        pass

    # — ölçüm + plan —
    def localize(self, frame, organ):
        seen = self.visible(self.frame_at)
        self.measured_at.append(self.t)
        short = ai_pro_measurement_time.short_now()
        self.short_measurements += short
        self.advance(self.short_s if short and self.short_s is not None else self.measure_s)
        return (seen, 10.0, 20.0, 30.0, 0.9 if seen else 0.0, None, True, None)

    def plan(self, x, y, z, organ):
        return list(PLAN), [0.0] * 7, 0.5


def install(
    ns, monkeypatch, cabin: SimulatedCabin, model: str, organ: int, *, minutes: int = 20, db_session_id=None
) -> dict:
    """Onaylı seansı + döngü globallerini yazar, saati bağlar; döngü mührünü döner."""
    from pemf_backend.ai import ai_pro_drive_accounting
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef
    from pemf_backend.device import estop_latch

    ap.muhurlu_seans_yaz(ns.api, model=model, onay_hedefi=organ, sure_dk=minutes, db_session_id=db_session_id)
    for provider in ai_pro_hedef.SAGLAYICILAR.values():
        # `setattr` geri alınırken sınıf yöntemini NESNEYE yazıp bırakır; sonraki testin sınıf yaması etkisiz kalır → sözlükten yamalanır.
        monkeypatch.setitem(vars(provider), "yukle", lambda: None)
        monkeypatch.setitem(vars(provider), "son_odak_engel", None)
    monkeypatch.setattr(ns.air, "_arastirma_aipro_kapisi", lambda s: None)
    monkeypatch.setattr(ns.air, "_kedi_aipro_surus_acik", lambda: True)
    monkeypatch.setattr(ns.air, "_localize_organ", cabin.localize)
    monkeypatch.setattr(ns.air, "_predict_and_drive", cabin.plan)
    monkeypatch.setattr(ns.air, "_dogrulama_bekcisi_baslat", lambda *a, **k: threading.Event(), raising=False)
    monkeypatch.setattr(ns.air.cv2, "VideoCapture", lambda *a, **k: cabin)
    clock = types.SimpleNamespace(time=lambda: 1.7e9 + cabin.t, monotonic=lambda: cabin.t, sleep=cabin.advance)
    monkeypatch.setattr(ns.air, "time", clock)
    monkeypatch.setattr(ai_pro_drive_accounting, "time", clock)
    monkeypatch.setattr(ai_pro_measurement_time, "time", clock)
    ai_pro_measurement_time.forget()
    monkeypatch.setattr(
        ns.air, "_ai_organ_cache", {**ns.air._ai_organ_cache, "localized": False, "organ_id": organ, "at": 0.0}
    )
    for name, value in {
        "_ai_organ_id": organ,
        "_ai_relocalize": True,
        "_ai_hedef_modeli": model,
        "_ai_duration_min": minutes,
        "_ai_started_at": cabin.t,
        "_ai_dongu_no": 76,
        "_ai_loop_active": True,
    }.items():
        monkeypatch.setattr(ns.air, name, value)
    return {"nesil": estop_latch.nesil(), "onay": "test-onay", "dongu": 76, "hedef": organ}


def run(
    ns, monkeypatch, model: str, organ: int, *, minutes: int = 20, db_session_id=None, prepare: int = 0, **k
) -> SimulatedCabin:
    """Seansı baştan sona koşar; kabini (ölçümleriyle) döner. `prepare`: seanstan önce bu kadar HAZIRLIK ölçümü yapılır (Y782)."""
    cabin = SimulatedCabin(ns, **k)
    seal = install(ns, monkeypatch, cabin, model, organ, minutes=minutes, db_session_id=db_session_id)
    for _ in range(prepare):
        ns.air._olculu_lokalize(cabin.read()[1], organ, surus=False)
    monkeypatch.setattr(ns.air, "_ai_started_at", cabin.t)
    ns.air._ai_pro_loop(seal)
    assert cabin.first_drive is not None, "aparat: bobin hiç sürülmedi"
    return cabin
