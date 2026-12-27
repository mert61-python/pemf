# -*- coding: utf-8 -*-
"""`test_bakim_TEK_silici_sensor_sozlesmesi_D244` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import threading
import time

_ENV = (
    "PEMF_RETAIN_SENSOR_DAYS",
    "PEMF_SENSOR_RETAIN_DAYS",
    "PEMF_RETAIN_EVENT_DAYS",
    "PEMF_RETAIN_DOSE_DAYS",
    "PEMF_RETAIN_OUTBOX_DAYS",
    "PEMF_RETAIN_PII_DAYS",
)


class _TurBitti(BaseException):
    """Döngünün ikinci `sleep`i → bir tur tamam. BaseException: döngünün `except Exception`'ı yutmasın."""


def _gunluk_bakim_tek_tur(api):
    orj_sleep = time.sleep
    durum = {"ident": None, "uyku": 0}
    hatalar: list = []

    def _sleep(s):
        if threading.get_ident() == durum["ident"]:
            durum["uyku"] += 1
            if durum["uyku"] >= 2:
                raise _TurBitti()
            return None
        return orj_sleep(s)

    def _kos():
        durum["ident"] = threading.get_ident()
        try:
            api._daily_maintenance_loop()
        except _TurBitti:
            pass
        except BaseException as e:  # noqa: BLE001
            hatalar.append(e)

    time.sleep = _sleep
    try:
        th = threading.Thread(target=_kos, daemon=True, name="bakim-d244")
        th.start()
        th.join(30)
    finally:
        time.sleep = orj_sleep
    assert not th.is_alive() and not hatalar and durum["uyku"] == 2, (
        f"ölçüm aracı: döngü tek tur koşmadı (canlı={th.is_alive()}, uyku={durum['uyku']}, hata={hatalar})"
    )


def _headless_tur(db):
    from pemf_backend.maintenance.headless_db_maintenance import HeadlessDBMaintenance

    bakim = HeadlessDBMaintenance.__new__(HeadlessDBMaintenance)
    bakim.db = db
    bakim._run_maintenance()
