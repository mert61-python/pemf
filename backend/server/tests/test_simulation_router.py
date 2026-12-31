# Author: mertaygn, cglrgrkn
"""Y812 (2.4.5): `/api/simulation/…` uçları — kimlik, durum kodları, iki dilde ileti, kapanış (`simulation/router.py`).

İndirme ve çözücü sahte (`ElmerPackage` / `CatRuns` kendi testlerinde gerçek); uygulama, kimlik katmanı ve yönlendirme gerçek `api_server`.
"""

from __future__ import annotations

import json
import sys
import types

import pytest
from fastapi.testclient import TestClient
from pemf_backend.simulation import router as sim
from pemf_backend.simulation.cat_runs import QueueFull
from pemf_backend.simulation.elmer_package import PackageError

KEY = "test-" + "k" * 40  # yalnız bu testin kimliği
TUNNEL = {"cf-connecting-ip": "203.0.113.48"}
RUN = "0123456789abcdef0123456789abcdef"
BODY = {"length": 350, "height": 150, "width": 120, "coil": "ring-200"}
ENDPOINTS = (
    ("get", "/api/simulation/elmer"),
    ("post", "/api/simulation/elmer/download"),
    ("delete", "/api/simulation/elmer/download"),
    ("delete", "/api/simulation/elmer"),
    ("post", "/api/simulation/cat-runs"),
    ("post", "/api/simulation/own-cat-runs"),
    ("get", f"/api/simulation/cat-runs/{RUN}"),
    ("get", f"/api/simulation/cat-runs/{RUN}/result"),
    ("delete", f"/api/simulation/cat-runs/{RUN}"),
)


class _Package:
    def __init__(self):
        self.state, self.reason, self.failure, self.calls = "yok", "", None, []

    def installed(self):
        return self.state == "hazir"

    def status(self):
        return {
            "durum": self.state,
            "surum": "26.1",
            "boyut": 10,
            "kurulu_boyut": 20,
            "inen": 0,
            "yuzde": 0,
            "yarim": 0,
            "neden": self.reason,
        }

    def start(self):
        self.calls.append("start")
        if self.failure:
            raise self.failure
        if self.state == "hazir":
            return False
        self.state = "iniyor"
        return True

    def cancel(self):
        self.calls.append("cancel")
        self.state = "yok"

    def remove(self):
        self.calls.append("remove")
        if self.failure:
            raise self.failure
        self.state = "yok"


class _Runs:
    def __init__(self):
        self.state, self.is_busy, self.full, self.settings, self.closed = {}, False, False, None, 0

    def start(self, settings):
        if self.full:
            raise QueueFull
        self.settings = settings
        self.state[RUN] = {"id": RUN, "durum": "sirada", "onunde": 1, "neden": ""}
        return RUN

    def start_own(self, shape):
        return self.start(shape)

    def status(self, run_id):
        return self.state.get(run_id)

    def result(self, run_id):
        return {"model": "cat-reference-ring"}

    def cancel(self, run_id):
        if run_id in self.state:
            self.state[run_id]["durum"] = "vazgecildi"

    def busy(self):
        return self.is_busy

    def close(self):
        self.closed += 1


@pytest.fixture
def kit(monkeypatch):
    from pemf_backend.api import api_server

    package, runs, session = _Package(), _Runs(), types.SimpleNamespace(active=False)
    monkeypatch.setattr(sim, "package", package)
    monkeypatch.setattr(sim, "runs", runs)
    monkeypatch.setattr(sim, "_ai_pro_active", lambda: session.active)
    client = TestClient(api_server.app, client=("127.0.0.1", 51812))
    return types.SimpleNamespace(api=api_server, package=package, runs=runs, session=session, client=client)


def _refused(response, status, reason, *words):
    assert response.status_code == status and response.headers["X-PEMF-Neden"] == reason, response.text
    assert all(word in response.json()["detail"] for word in words), response.json()


def test_KRITIK_every_endpoint_needs_identity_and_fails_closed(kit, monkeypatch):
    import pemf_backend.security.auth as auth

    monkeypatch.setattr(auth, "_require", True)
    monkeypatch.setattr(auth, "_token", KEY)
    kit.api._rl_hits.clear()
    remote = TestClient(kit.api.app, client=("127.0.0.1", 51447), raise_server_exceptions=False)
    lan = TestClient(kit.api.app, client=("192.168.1.20", 51448), raise_server_exceptions=False)
    for method, path in ENDPOINTS:
        assert getattr(remote, method)(path, headers=TUNNEL).status_code == 401, path
        assert getattr(lan, method)(path).status_code == 401, path
    assert kit.package.calls == [] and kit.runs.state == {}
    assert remote.get(ENDPOINTS[0][1], headers={**TUNNEL, "X-API-Key": KEY}).status_code == 200
    monkeypatch.setattr(kit.api, "_RL_REMOTE_MAX", 0)
    monkeypatch.setitem(sys.modules, "pemf_backend.security.auth", None)  # kimlik katmanı yüklenemiyor
    for method, path in ENDPOINTS:
        assert getattr(lan, method)(path).status_code == 503, path
    kit.api._rl_hits.clear()


def test_state_carries_the_contract_fields_and_the_session(kit):
    state = kit.client.get("/api/simulation/elmer").json()
    assert state == {**kit.package.status(), "ileti": "", "hesap": "", "hesap_ileti": ""}
    kit.package.state, kit.package.reason, kit.session.active = "hata", "internet_yok", True
    state = kit.client.get("/api/simulation/elmer", params={"dil": "tr"}).json()
    assert "internete" in state["ileti"] and state["hesap"] == "seans" and "Seans" in state["hesap_ileti"]
    state = kit.client.get("/api/simulation/elmer", params={"dil": "en"}).json()
    assert "internet" in state["ileti"] and "session" in state["hesap_ileti"]


def test_download_needs_json_starts_once_and_says_when_ready(kit):
    for options in ({}, {"content": "a=1", "headers": {"content-type": "text/plain"}}, {"data": {"a": "1"}}):
        assert kit.client.post("/api/simulation/elmer/download", **options).status_code == 415
    assert kit.package.calls == []
    answer = kit.client.post("/api/simulation/elmer/download", json={})
    assert (answer.status_code, answer.json()["durum"]) == (202, "iniyor")
    kit.package.state = "hazir"
    answer = kit.client.post("/api/simulation/elmer/download", json={})
    assert (answer.status_code, answer.json()["durum"]) == (200, "hazir")


@pytest.mark.parametrize(
    "failure, reason, word",
    [
        (PackageError("disk_yeri"), "disk_yeri", "300 MB"),
        (PermissionError("x"), "acilamadi", "Virüs"),
        (PackageError("desteklenmiyor"), "desteklenmiyor", "Windows"),
    ],
)
def test_download_that_cannot_start_says_what_to_do(kit, failure, reason, word):
    kit.package.failure = failure
    _refused(kit.client.post("/api/simulation/elmer/download", json={}), 409, reason, word)


def test_cancel_and_remove(kit):
    kit.package.state = "iniyor"
    assert kit.client.delete("/api/simulation/elmer/download").json()["durum"] == "yok"
    kit.package.state = "hazir"
    kit.runs.is_busy = True
    _refused(kit.client.delete("/api/simulation/elmer"), 409, "hesap_suruyor")
    assert kit.package.calls == ["cancel"]
    kit.runs.is_busy = False
    kit.package.failure = PermissionError("kilitli")
    _refused(kit.client.delete("/api/simulation/elmer"), 409, "silinemedi")
    kit.package.failure = None
    assert kit.client.delete("/api/simulation/elmer").json()["durum"] == "yok"


def test_calculation_from_start_to_result(kit):
    kit.package.state = "hazir"
    answer = kit.client.post("/api/simulation/cat-runs", json=BODY)
    assert answer.status_code == 202 and answer.json() == {
        "id": RUN,
        "durum": "sirada",
        "onunde": 1,
        "neden": "",
        "ileti": "",
    }
    assert kit.runs.settings == BODY
    path = f"/api/simulation/cat-runs/{RUN}"
    _refused(kit.client.get(path + "/result"), 409, "bitmedi")
    kit.runs.state[RUN].update(durum="hata", neden="zaman_asimi")
    assert "iki dakikada" in kit.client.get(path).json()["ileti"]
    kit.runs.state[RUN].update(durum="bitti", neden="")
    assert kit.client.get(path + "/result").json() == {"model": "cat-reference-ring"}
    assert kit.client.delete(path).json()["durum"] == "vazgecildi"


def test_calculation_refusals(kit):
    path = "/api/simulation/cat-runs"
    for body in ({**BODY, "length": 700}, {**BODY, "coil": "x"}, {}):
        _refused(kit.client.post(path, json=body), 422, "olcu", "150–600", "60–300", "50–300")
    for options in (
        {},
        {"json": [1]},
        {"content": json.dumps(BODY), "headers": {"content-type": "text/plain"}},
        {"data": {"length": "300"}},
    ):
        assert (
            kit.client.post(path, **options).status_code == 422
        )  # başka sayfadan ön-uçuşsuz gelen istek hesap başlatamaz
    _refused(kit.client.post(path, json=BODY), 409, "elmer_yok")
    kit.package.state, kit.session.active = "hazir", True
    _refused(kit.client.post(path, json=BODY), 409, "seans")
    kit.session.active, kit.runs.full = False, True
    _refused(kit.client.post(path, json=BODY), 409, "sira_dolu")
    for method, suffix in (("get", ""), ("get", "/result"), ("delete", "")):
        _refused(getattr(kit.client, method)(f"{path}/{RUN}{suffix}"), 404, "hesap_yok")
    assert (
        kit.client.get(f"{path}/..%2f..").status_code in (404, 422) and kit.client.get(f"{path}/ABC").status_code == 422
    )


def test_KRITIK_server_shutdown_closes_the_queue(kit, monkeypatch):
    from pemf_backend.network import auto_discovery

    for name in (
        "_register_event_bus_handlers",
        "_start_mqtt_for_api",
        "_start_mdns_service",
        "_start_background_threads",
        "_torch_isit",
    ):
        monkeypatch.setattr(kit.api, name, lambda: None)
    monkeypatch.setattr(auto_discovery, "stop_mdns", lambda: None)
    with TestClient(kit.api.app):
        assert kit.runs.closed == 0
    assert kit.runs.closed == 1


def test_real_queue_uses_the_verified_solver_and_the_ai_pro_check():
    assert sim.runs._solver == sim.package.verified_solver and sim.runs._blocked is sim._ai_pro_active


@pytest.mark.parametrize("name", ["_ai_loop_active", "_ai_hazirlik_active", "seal"])
def test_KRITIK_only_ai_pro_blocks_the_calculation(monkeypatch, name):
    from pemf_backend.api import ai_router, api_server

    # Olağan seans: kart ve ACİL DURDUR gecikmediği ölçüldü, hesap serbest.
    monkeypatch.setitem(api_server._active_session, "is_active", True)
    monkeypatch.setitem(api_server._active_session, "tur", "manuel")
    assert sim._ai_pro_active() is False
    if name == "seal":  # telefon kareli AI Pro seansı döngü bayrağını kurmaz, yalnız mührü vardır
        monkeypatch.setattr(ai_router, "_ai_pro_surus_muhru", lambda: {"kalan_s": 60})
    else:
        monkeypatch.setattr(ai_router, name, True)
    assert sim._ai_pro_active() is True


SHAPE = {"scale": [1.1, 1.2, 1.2], "shift": [16, 0]}


def test_measured_cat_starts_without_elmer_and_refuses_with_a_reason(kit, monkeypatch, tmp_path):
    """Y848: ölçüsü yazılan kedinin elektrik alanı Elmer istemez; aynı sırayı, aynı izni ve aynı izleme uçlarını kullanır."""
    path = "/api/simulation/own-cat-runs"
    monkeypatch.setattr(sim, "cat_mesh", lambda: tmp_path)
    answer = kit.client.post(path, json=SHAPE, params={"dil": "tr"})
    assert answer.status_code == 202 and answer.json()["durum"] == "sirada" and answer.json()["id"] == RUN
    assert kit.runs.settings == SHAPE and not kit.package.installed()
    assert kit.client.get(f"/api/simulation/cat-runs/{RUN}").json()["durum"] == "sirada"
    for body in ({}, {**SHAPE, "scale": [3, 1, 1]}, {**SHAPE, "shift": ["0", 0]}):
        _refused(kit.client.post(path, json=body, params={"dil": "tr"}), 422, "bicim", "sınırların dışında")
    assert kit.client.post(path, content="a=1", headers={"content-type": "text/plain"}).status_code == 422
    kit.runs.full = True
    _refused(kit.client.post(path, json=SHAPE, params={"dil": "en"}), 409, "sira_dolu", "waiting")
    kit.session.active = True
    _refused(kit.client.post(path, json=SHAPE, params={"dil": "tr"}), 409, "seans", "AI Pro")
    monkeypatch.setattr(sim, "cat_mesh", lambda: None)
    _refused(kit.client.post(path, json=SHAPE, params={"dil": "tr"}), 409, "ag_yok", "güncelleyin")


def test_mesh_is_read_from_the_shipped_page(monkeypatch, tmp_path):
    monkeypatch.setattr(sim, "packaged_resource_path", lambda *parts: tmp_path.joinpath(*parts))
    assert sim.cat_mesh() is None
    mesh = tmp_path / "dema-simulator" / "dist" / "unit-fields" / "cat-mesh.npz"
    mesh.parent.mkdir(parents=True)
    mesh.write_bytes(b"x")
    assert sim.cat_mesh() == mesh
