# -*- coding: utf-8 -*-
"""DS-08 (2.4.4 · INC-D-67, K-d43, K-d48) — tek "Klasörü aç" ucu ve seçili yapay zekâ kayıtlarını TEK istekle silme.

KUSUR 1: "Raporlar" ve "Seans CSV" için iki ayrı düğme vardı; ikisinin üst klasörünü (`~/PEMF Vet`) açan uç yoktu.
KUSUR 2: Yapay zekâ geçmişinde "Seç" kipi seçilen her kayıt için ayrı istek gönderiyordu: bağlantı yarıda koparsa hangi kaydın silindiği
bilinmiyordu.
SÖZLEŞME: toplu silme tekil silmeyle AYNI kimlik kuralına bağlıdır (jeton; operatörsüz cihazda beyan; başkasının ve sahipsizin kaydı silinmez),
tek işlemdir (veritabanı hatasında HİÇBİRİ silinmez) ve silinemeyenleri kimliğiyle döner; denetim izi tek satırdır.
"""

from __future__ import annotations

import os
import sqlite3

import pytest
from fastapi.testclient import TestClient

ECE, ALI = "dr.ece@klinik.com", "dr.ali@klinik.com"
FOLDER = "/api/history/pemf_vet_klasoru/ac"
BULK = "/api/ai/log/delete_bulk"


# ── 1) Klasör ───────────────────────────────────────────────────────────────────────────────────────────────────────────


@pytest.fixture
def folder(monkeypatch, tmp_path):
    import pemf_backend.session.session_field_log as sak
    from pemf_backend.api import api_server as api

    opened = []
    target = tmp_path / "PEMF Vet"
    target.mkdir()
    monkeypatch.setattr(sak, "pemf_vet_dizini", lambda: (target, "test"))
    monkeypatch.setattr(os, "startfile", lambda p: opened.append(p), raising=False)  # GERÇEK Gezgin AÇILMAZ
    return type("F", (), {"app": api.app, "opened": opened, "target": target})


def test_device_screen_opens_the_parent_folder(folder):
    r = TestClient(folder.app, client=("127.0.0.1", 53331)).post(FOLDER, json={})
    assert (r.status_code, r.json()) == (200, {"status": "success", "yol": str(folder.target)})
    assert folder.opened == [str(folder.target)]


def test_phone_only_gets_the_path_and_a_plain_post_is_refused(folder):
    r = TestClient(folder.app, client=("192.168.137.22", 53332)).post(FOLDER, json={})
    assert (r.status_code, r.json()) == (200, {"status": "uzak", "yol": str(folder.target)})
    r = TestClient(folder.app, client=("127.0.0.1", 53333)).post(
        FOLDER, content=b"", headers={"Content-Type": "text/plain"}
    )
    assert r.status_code == 415 and folder.opened == []


@pytest.mark.parametrize(
    "lang,part", [("tr", "PEMF Vet klasörü açılamadı"), ("en", "Could not open the PEMF Vet folder")]
)
def test_failure_says_what_to_do(folder, monkeypatch, lang, part):
    def _broken(p):
        raise OSError("gezgin yok")

    monkeypatch.setattr(os, "startfile", _broken, raising=False)
    r = TestClient(folder.app, client=("127.0.0.1", 53334)).post(FOLDER, json={}, headers={"X-PEMF-Dil": lang})
    assert r.status_code == 500 and part in r.json()["detail"] and str(folder.target) in r.json()["detail"], r.text


def test_parent_folder_holds_both_report_folders(monkeypatch, tmp_path):
    import pemf_backend.session.session_field_log as sak

    for k in ("USERPROFILE", "HOME"):
        monkeypatch.setenv(k, str(tmp_path))
    for k in ("OneDrive", "OneDriveConsumer", "OneDriveCommercial"):
        monkeypatch.delenv(k, raising=False)
    parent = sak._orijinal_pemf_vet_dizini()[0]
    assert parent == tmp_path / "PEMF Vet" and parent.is_dir()
    assert sak._orijinal_raporlar_dizini()[0].parent == parent == sak._orijinal_seans_csv_dizini()[0].parent


# ── 2) Toplu silme ──────────────────────────────────────────────────────────────────────────────────────────────────────


@pytest.fixture
def h(tmp_path, monkeypatch):
    from pemf_backend.api import api_server as api
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB
    from pemf_backend.security import operator_tokens

    db = TreatmentHistoryDB(tmp_path / "gecmis")
    monkeypatch.setattr(api, "_get_treatment_db", lambda: db)
    c = TestClient(api.app, client=("127.0.0.1", 53335))

    def _forget():
        operator_tokens.temizle_hepsi()
        for op in c.get("/api/operators").json().get("data", []):
            c.post("/api/operators/remove", json={"email": op["email"]})

    _forget()
    ids = {}
    for key, owner in (("ece", ECE), ("ece2", ECE), ("ali", ALI), ("none", "")):
        ids[key] = db.add_ai_analysis(module_id="m", patient_name="P", result_summary=key, operator_email=owner)
    try:
        yield type("H", (), {"db": db, "c": c, "ids": ids, "app": api.app})
    finally:
        _forget()
        db.close_connections()


def _left(h) -> set:
    with h.db._get_connection() as c:
        have = {r[0] for r in c.execute("SELECT id FROM ai_analyses")}
    return {k for k, v in h.ids.items() if v in have}


def _token(h, email):
    for e in (ECE, ALI):
        body = {"email": e, "display_name": e, "pin": "123456"}
        assert h.c.post("/api/operators/enroll", json=body).status_code == 200
    return h.c.post("/api/operators/verify", json={"email": email, "pin": "123456"}).json()["operator_token"]


def _bulk(h, keys, token="", client=None, **body):
    body = {"ids": [h.ids.get(k, k) for k in keys], "confirm": "DELETE_SELECTED", **body}
    return (client or h.c).post(BULK, json=body, headers={"X-PEMF-Operator": token} if token else {})


def _trail(h):
    return h.db.denetim_oku(20, "ai_log.delete_bulk")


def test_only_the_vets_own_selected_records_go_and_the_rest_are_named(h):
    token = _token(h, ECE)
    r = _bulk(h, ["ece", "ali", "none", 999999, "ece"], token, operator_email=ALI)
    assert r.status_code == 200, r.text
    assert r.json() == {
        "status": "success",
        "istenen": 4,
        "silinen": [h.ids["ece"]],
        "silinemeyen": sorted([h.ids["ali"], h.ids["none"], 999999]),
    }
    assert _left(h) == {"ece2", "ali", "none"}
    trail = _trail(h)
    assert len(trail) == 1 and trail[0]["outcome"] == "ok" and trail[0]["item_count"] == 1, trail
    assert trail[0]["operator_email"] == ECE


def test_nothing_deletable_is_reported_like_the_single_delete(h):
    r = _bulk(h, ["ali", "none"], _token(h, ECE))
    assert r.status_code == 404 and _left(h) == set(h.ids)
    assert [t["outcome"] for t in _trail(h)] == ["reddedildi"]


def test_without_identity_nothing_is_deleted(h):
    r = _bulk(h, ["ece"], operator_email=ECE)
    assert r.status_code == 200, "operatörsüz cihazda (Kural 2) beyan kapsamdır"
    _token(h, ECE)
    r = _bulk(h, ["ece2"], operator_email=ECE)
    assert r.status_code == 428 and "ece2" in _left(h)
    assert _trail(h)[0]["outcome"] == "reddedildi"


def test_device_without_operators_still_needs_an_owner(h):
    assert _bulk(h, ["none"]).status_code == 400 and _left(h) == set(h.ids)


@pytest.mark.parametrize("body,code", [({"confirm": "evet"}, 400), ({"ids": []}, 400), ({"ids": [1] * 1001}, 422)])
def test_missing_confirmation_or_selection_is_refused(h, body, code):
    assert _bulk(h, ["ece"], operator_email=ECE, **body).status_code == code and _left(h) == set(h.ids)


def test_lan_without_device_key_is_refused(h):
    r = _bulk(h, ["ece"], client=TestClient(h.app, client=("192.168.1.90", 53336)), operator_email=ECE)
    assert r.status_code == 403 and _left(h) == set(h.ids)


def test_database_failure_deletes_nothing_and_says_so(h):
    """Tek işlem: ikinci kayıt silinirken tetikleyici düşürür → ilk silme de geri alınır."""
    with h.db._get_connection() as c:
        c.execute(
            f"CREATE TRIGGER t_ai BEFORE DELETE ON ai_analyses WHEN OLD.id = {int(h.ids['ece2'])} "
            "BEGIN SELECT RAISE(ABORT, 'disk'); END"
        )
        c.commit()
    r = _bulk(h, ["ece", "ece2"], operator_email=ECE)
    assert r.status_code == 500 and _left(h) == set(h.ids), r.text
    assert _trail(h)[0]["outcome"] == "hata"
    with pytest.raises(sqlite3.Error):
        h.db.delete_ai_analyses_bulk([h.ids["ece2"]], ECE)


def test_database_not_ready(h, monkeypatch):
    from pemf_backend.api import api_server as api

    monkeypatch.setattr(api, "_get_treatment_db", lambda: None)
    assert _bulk(h, ["ece"], operator_email=ECE).status_code == 500


def test_the_database_layer_deletes_nothing_without_an_identity(h):
    """Sahipsiz kayıtlar da silinmez: boş kimlik, boş sahiple EŞLEŞMEZ."""
    assert h.db.delete_ai_analyses_bulk(list(h.ids.values()), "  ") == [] and _left(h) == set(h.ids)
