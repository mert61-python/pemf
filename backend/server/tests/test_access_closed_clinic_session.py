# Author: mertaygn, cglrgrkn
"""2.4.5 · Y839 — kapalı kliniğin girişli çalışanı, herkese açık modülde girişsiz kişiden az hakka sahip olmaz."""

from pemf_testkit.access_lock import NOBODY, lock, person
from pemf_testkit.shared.KT1b_two_starts_per_coil_time_Y402 import _govde, ortam  # noqa: F401


def test_closed_clinic_member_can_do_no_less_than_a_stranger(ortam, monkeypatch):  # noqa: F811
    lock(monkeypatch, NOBODY)
    assert ortam.c.post("/api/session/start", json=_govde([1, 2])).status_code == 200
    ortam.c.post("/api/session/stop", json={})
    lock(monkeypatch, person(clinic=False, permissions=()))
    assert ortam.c.post("/api/session/start", json=_govde([1, 2])).status_code == 200
