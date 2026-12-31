# Author: mertaygn, cglrgrkn
"""2.4.5 · Y839 — erişim uçları: `/api/access/me`, `/refresh`, `/file`; kilit kapalıyken hiçbiri bir şey okumaz."""

import pytest
from fastapi.testclient import TestClient
from pemf_backend.api import api_server
from pemf_backend.device import live_state
from pemf_backend.security import access_store
from pemf_backend.security import module_gate as mg

from pemf_testkit.access_lock import NOBODY, lock, person


@pytest.fixture
def client():
    return TestClient(api_server.app, client=("127.0.0.1", 5000), raise_server_exceptions=False)


@pytest.fixture
def refreshed(monkeypatch):
    seen = []
    monkeypatch.setattr(access_store, "refresh", seen.append)
    return seen


def test_nothing_is_read_while_the_lock_is_off(client, monkeypatch, refreshed):
    asked = lock(monkeypatch, person({"yara": "none"}), mode="kapali")
    head = {"Authorization": "Bearer x"}
    answers = [client.get("/api/access/me", headers=head), client.post("/api/access/refresh", headers=head)]
    assert [r.status_code for r in answers] == [200, 200] and answers[0].json() == answers[1].json() == mg.summary(None)
    assert answers[0].json()["lock"] == "off" and asked == [] and refreshed == []


def test_me_changes_as_soon_as_the_right_changes(client, monkeypatch):
    lock(monkeypatch, person())
    first = client.get("/api/access/me")
    assert first.headers["Cache-Control"] == "private, no-cache" and "Authorization" in first.headers["Vary"]
    assert first.json()["locks"] == {}
    lock(monkeypatch, person({"yara": "none"}))
    assert set(client.get("/api/access/me").json()["locks"]) == {"yara"}


def test_refresh_reads_first_and_answers_like_me(client, monkeypatch, refreshed):
    lock(monkeypatch, person({"yara": "none"}))
    r = client.post("/api/access/refresh", headers={"Authorization": "Bearer kisi"})
    assert refreshed == ["kisi"] and r.json() == client.get("/api/access/me").json() and "yara" in r.json()["locks"]
    assert client.post("/api/access/refresh").status_code == 200 and refreshed == [
        "kisi"
    ]  # belirteç yok: okunacak kimse yok


def test_unreadable_right_shows_no_lock(client, monkeypatch, caplog):
    """Kapı aynı durumda isteği geçirir; ekran da kilit göstermez."""

    def _boom(request):
        raise OSError("mühür açılmadı")

    lock(monkeypatch, NOBODY)
    monkeypatch.setattr(access_store, "snapshot", _boom)
    r = client.get("/api/access/me")
    assert (r.status_code, r.json()["lock"]) == (200, "off") and "mühür açılmadı" in caplog.text


@pytest.mark.parametrize(("mode", "word"), [("kapali", "off"), ("yalniz_kaydet", "log"), ("uygula", "on")])
def test_screen_learns_the_lock_without_an_extra_request(client, monkeypatch, mode, word):
    lock(monkeypatch, NOBODY, mode=mode)
    assert live_state._build_ws_snapshot()["moduleLock"] == word
    assert client.get("/api/dashboard-snapshot").json()["moduleLock"] == word


def test_file_only_from_this_computer(monkeypatch):
    lock(monkeypatch, NOBODY)
    phone = TestClient(api_server.app, client=("192.168.1.9", 5000), raise_server_exceptions=False)
    monkeypatch.setattr(access_store, "accept_file", lambda raw: pytest.fail("telefon dosya yükledi"))
    assert phone.post("/api/access/file", content=b"{}").status_code in (401, 403)


def test_file_answers(client, monkeypatch):
    code = access_store.machine_code()

    def send(raw, kind="application/json"):
        return client.post("/api/access/file", content=raw, headers={"Content-Type": kind} if kind else {})

    r = send(b"{}")
    detail = r.json()["detail"]
    assert r.status_code == 422 and (detail["code"], detail["reason"]) == ("file_not_accepted", "lock_off")
    assert detail["machine"] == code and code in detail["message"]
    lock(monkeypatch, NOBODY)
    assert send(b"{}").json()["detail"]["reason"] == "no_key"  # üründe açık anahtar yok
    got = []
    monkeypatch.setattr(access_store, "accept_file", lambda raw: got.append(raw) or {"moved": False, "limit": None})
    for simple in (None, "text/plain", "multipart/form-data"):  # başka bir sayfanın ön-uçuşsuz gönderebildikleri
        r = send(b"dosya", simple)
        assert (r.status_code, r.json()["detail"]["reason"], got) == (415, "broken", []), simple
    r = send(b"dosya", "application/json; charset=utf-8")
    assert r.json() == {"ok": True, "moved": False, "limit": None, "machine": code} and got == [b"dosya"]
