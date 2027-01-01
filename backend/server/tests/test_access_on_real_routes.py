# Author: mertaygn, cglrgrkn
"""2.4.5 · Y839 — gerçek uygulamada kilit AÇIKKEN hangi uç neyi sorar; kilit KAPALIYKEN hiçbir uçta hiçbir şey değişmez."""

import csv

import pytest
from fastapi import Request
from fastapi.testclient import TestClient
from pemf_backend.api import ai_router, api_server
from pemf_backend.security import access_store, audit_log, module_gate
from pemf_backend.security.access_catalog import OPEN_TO_ALL, PERMISSIONS

from pemf_testkit import kok
from pemf_testkit.access_lock import ALL, NOBODY, lock, person

_UPLOAD = {"files": {"file": ("a.png", b"icerik", "image/png")}, "data": {"image_base64": "eA=="}}


def _rows(**wanted) -> list[dict]:
    with (kok() / "backend/server/tests/data/module_routes.tsv").open(encoding="utf-8", newline="") as f:
        rows = csv.DictReader(f, delimiter="\t")
        return [r for r in rows if all((r[k] != "-") is v for k, v in wanted.items())]


@pytest.fixture
def client(temp_app_data, monkeypatch):
    monkeypatch.setattr(api_server, "_RL_REMOTE_MAX", 0)
    monkeypatch.setattr(
        ai_router.cabin_camera, "secili_kamera", lambda: None
    )  # AI Pro hazırlığı başlamaz, kamera açılmaz
    before = dict(api_server._active_session)
    c = TestClient(api_server.app, client=("127.0.0.1", 5000), raise_server_exceptions=False)
    yield c
    # Kapıdan geçen uçlar gerçekten çalışır (seans, bobin): sonraki test dosyası "sürülüyor" hâlini devralmasın.
    c.post("/api/session/stop", json={})
    with api_server._session_lock:
        api_server._active_session.clear()
        api_server._active_session.update(before)
    with api_server._live_state_lock:
        for coil in api_server._live_state["coils"].values():
            coil["running"] = False
    assert not ai_router._donanim_suruluyor()


def _call(client, row, **kw):
    path = row["path"].replace("{patient_id}", "yok").replace("{session_id}", "987654")
    return client.request(row["methods"], path, **kw)


@pytest.fixture
def no_model(monkeypatch):
    """Analiz başlasaydı buradan geçerdi: görüntü çözümü, geçici dosya ve model yükleme."""
    started = []
    for name in ("_decode_image", "_get_or_load_model", "_gecici_gorsel_yaz"):
        monkeypatch.setattr(ai_router, name, lambda *a, _n=name, **k: started.append(_n) or pytest.fail(_n))
    return started


_ANALYSES = _rows(part=True)


@pytest.mark.parametrize("row", _ANALYSES, ids=lambda r: r["path"])
def test_locked_analysis_does_not_start_and_reading_stays_open(client, monkeypatch, no_model, row):
    """Üç ret ayrı ayrı: paket yok, parça yok, izin yok. Dosya yüklenir ama hiçbir iş başlamaz; analiz geçmişi okunmaya devam eder."""
    module, part = row["module"], row["part"]
    body = {"json": {}} if "disease" in row["path"] or row["path"].endswith("isit") else _UPLOAD
    for who, status, code, read_only in (
        (person({module: "none"}), 402, "module_not_licensed", None),
        (person(parts={module: []}), 402, "part_not_licensed", True),
        (person(permissions=[p for p in ALL if p != "analysis.run"]), 403, "forbidden", None),
        (NOBODY, 401, "sign_in_required", None),
    ):
        lock(monkeypatch, who)
        r = _call(client, row, **body)
        detail = r.json()["detail"]
        assert (r.status_code, detail["code"], detail["read_only"]) == (status, code, read_only), r.text
        assert (detail["module"], detail["part"]) == (module, part) and no_model == []
        assert client.get("/api/ai/log").status_code == 200 and client.get("/api/history/").status_code == 200


def test_refused_analysis_is_not_charged(client, monkeypatch, no_model):
    """Jeton (Y194) analiz DÖNÜNCE düşer; ret gelen analiz hiç dönmez, ayrılan jeton bırakılır."""
    from pemf_backend.security import token

    released, spent = [], []
    spend = lambda: spent.append(1)  # noqa: E731

    async def _reserve(request: Request):
        setattr(request.state, token._BEKLEYEN_TUKETIM, spend)

    monkeypatch.setattr(token, "_tuketmeden_birak", released.append)
    monkeypatch.setitem(api_server.app.dependency_overrides, token.jeton_gate, _reserve)
    lock(monkeypatch, person({"klinik-goruntu": "none"}))
    assert client.post("/api/ai/vision/thermal", **_UPLOAD).status_code == 402
    assert released == [spend] and spent == []


_RECORD_ROUTES = [r for r in _rows(module=False, permission=True) if "retention" not in r["path"]]


@pytest.mark.parametrize("row", _RECORD_ROUTES, ids=lambda r: f"{r['methods']} {r['path']}")
def test_writing_and_deleting_records_need_their_own_permission(client, monkeypatch, row):
    permission = row["permission"]
    lock(monkeypatch, person(permissions=[p for p in ALL if p != permission]))
    r = _call(client, row, json={})
    assert (r.status_code, r.headers["X-PEMF-Neden"]) == (403, "forbidden") and r.json()["detail"][
        "permission"
    ] == permission
    # Aynı istek yalnız o izinle (ve kliniği olmayan ev sahibinde izinsiz) kapıdan geçer.
    for who in (person(permissions=[permission]), person(permissions=(), clinic=None)):
        lock(monkeypatch, who)
        assert "X-PEMF-Neden" not in _call(client, row, json={}).headers


def test_reading_exporting_and_backing_up_never_ask(client, monkeypatch):
    asked = lock(monkeypatch, person({"seans": "none"}, permissions=(), clinic=False))
    paths = (
        "/api/patients",
        "/api/history/",
        "/api/ai/log",
        "/api/settings/retention",
        "/api/health",
        "/api/simulation/elmer",
    )
    assert {p: client.get(p).status_code for p in paths} == dict.fromkeys(paths, 200)
    assert client.post("/api/data/export", json={}).status_code not in (401, 402, 403) and asked == []


def test_retention_asks_only_for_the_irreversible_part(client, monkeypatch):
    url, days = "/api/settings/retention", {"acknowledge_days": 1825}
    lock(monkeypatch, person(permissions=[p for p in ALL if p != "record.delete"]))
    for body in ({"acknowledge": True, **days}, {"anonymize_acknowledge": True}):
        r = client.post(url, json=body)
        assert (r.status_code, r.headers.get("X-PEMF-Neden")) == (403, "forbidden"), body
    asked = lock(monkeypatch, person(permissions=()))
    for body in ({"anonymize_revoke": True}, {"clock_confirm": True}):
        assert client.post(url, json=body).status_code == 200, body
    assert asked == []
    lock(monkeypatch, person())
    assert client.post(url, json={"anonymize_acknowledge": True}).status_code == 200


@pytest.mark.parametrize(
    "path", ["/api/ikiz/kamera/baslat", "/api/simulation/cat-runs", "/api/simulation/own-cat-runs"]
)
def test_simulation_routes(client, monkeypatch, path):
    lock(monkeypatch, person({"simulasyon": "none"}))
    assert client.post(path, json={}).json()["detail"]["module"] == "simulasyon"
    lock(monkeypatch, person(permissions=[p for p in ALL if p != "simulation.run"]))
    refused = client.post(path, json={}).headers.get("X-PEMF-Neden")
    assert refused == (None if "kamera" in path else "forbidden")  # canlı harita hesap değildir, yalnız paketi ister


@pytest.mark.parametrize("path", ["/api/ai/pro/propose", "/api/ai/pro/hazirlik/baslat"])
@pytest.mark.parametrize(
    ("model", "module", "part"), [("kedi", "ai-pro-kedi", None), ("petri", "petri-fantom", "aipro_petri")]
)
def test_ai_pro_asks_for_the_chosen_target(client, monkeypatch, path, model, module, part):
    lock(monkeypatch, person({"ai-pro-kedi": "none"}, parts={"petri-fantom": ["em_petri"]}))
    detail = client.post(path, json={"model": model}).json()["detail"]
    assert (detail["module"], detail["part"], detail["permission"]) == (module, part, "aipro.start")
    lock(monkeypatch, NOBODY)
    assert client.post(path, json={"model": "köpek"}).status_code == 422  # tanınmayan hedefi uç söyler


def test_every_denial_is_in_the_audit_log(client, monkeypatch):
    """Belge testi 14: ret yerel denetim kaydında; hasta adı ve e-posta yok."""
    lock(monkeypatch, person(permissions=[p for p in ALL if p != "patient.write"]))
    for _ in range(3):
        assert (
            client.post("/api/patients", json={"name": "Pamuk", "owner_email": "sahip@ornek.test"}).status_code == 403
        )
    rows = audit_log._db().denetim_oku(event_type="authz.denied")
    assert len(rows) == 1 and "Pamuk" not in str(rows) and "sahip@" not in str(rows)
    assert "forbidden" in str(rows[0]) and "/api/patients" in str(rows[0])


# ── kilit kapalıyken (2.4.5'in hâli) ──
def test_off_means_exactly_like_before(client, monkeypatch, no_model):
    """Hiçbir uç hakkı okumaz, ağa çıkmaz, reddetmez; `access` klasörü bile oluşmaz."""
    assert module_gate.KIP == "kapali"
    import requests

    calls = []
    monkeypatch.setattr(requests, "post", lambda *a, **k: calls.append(a))
    for name in ("snapshot", "refresh", "refresh_soon", "recheck"):
        monkeypatch.setattr(access_store, name, lambda *a, _n=name, **k: calls.append(_n))
    head = {"Authorization": "Bearer x"}
    codes = {"sign_in_required", "clinic_inactive", "forbidden"}
    for row in _rows(permission=True):
        if row["part"] == "-":
            r = _call(client, row, json={}, headers=head)
            assert r.status_code not in (401, 402, 403) and r.headers.get("X-PEMF-Neden") not in codes, row
    assert client.get("/api/access/me", headers=head).json()["lock"] == "off"
    assert calls == [] and not list(kok().glob("access")) and not (access_store._folder()).exists()


def test_table_has_no_permission_without_a_real_meaning():
    assert OPEN_TO_ALL == {"seans"} and {r["permission"] for r in _rows(permission=True)} < set(PERMISSIONS)
