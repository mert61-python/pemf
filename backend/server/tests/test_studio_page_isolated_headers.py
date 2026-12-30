# Author: mertaygn, cglrgrkn
"""Y812 (2.4.5 · S) — Simülasyon sayfası (`/simulator/`, PEMF / DEMA Studio) yalıtılmış sunulur.

SÖZLEŞME:
  * her `/simulator/` yanıtı kendi içerik güvenlik politikasını taşır: kaynaklar yalnız `<köken>/simulator/`; `/api`, `/ws` ve başka siteler
    kapalı; satır içi betik yok; yalnız uygulamanın kendi kökeni çerçeveleyebilir;
  * `sandbox`: sayfa doğrudan adresinden açılsa bile uygulamanın kökenini (deposundaki kimlik anahtarını) paylaşmaz. `allow-same-origin` ve
    üst sayfayı gezdirme izni YOK. Telefonun kendi WebView'ı (`?yerel=1`) dışında her zaman var; öteki yasaklar telefonda da aynen;
  * `Access-Control-Allow-Origin: *` yalnız bu kökte (sayfanın kökeni "null", betik ve doku dosyalarını CORS kipinde ister), API'ye sızmaz;
  * `.webp` doğru türle gider (Python 3.11 bilmez; `nosniff` altında resim çizilmez).
"""

from __future__ import annotations

from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from starlette.routing import Mount


@pytest.fixture
def api():
    from pemf_backend.api import api_server

    return api_server


@pytest.fixture
def studio(api, tmp_path):
    (tmp_path / "app").mkdir()
    (tmp_path / "index.html").write_text("<!doctype html><title>PEMF / DEMA Studio</title>", encoding="utf-8")
    (tmp_path / "app" / "bridge.js").write_text("export {}", encoding="utf-8")
    (tmp_path / "cat-room.webp").write_bytes(b"RIFF0000WEBP")
    before = list(api.app.router.routes)
    page = api.YalitilmisStatik(directory=str(tmp_path), html=True)
    api.app.router.routes.insert(0, Mount("/simulator", app=page, name="simulator-test"))
    yield TestClient(api.app, client=("192.168.1.20", 51348))
    api.app.router.routes[:] = before


def _directives(policy: str) -> dict[str, list[str]]:
    return {name: values for name, *values in (part.split() for part in policy.split(";"))}


def test_page_reaches_only_its_own_files_and_never_the_app(studio):
    answer = studio.get("/simulator/index.html?dil=tr", headers={"Origin": "null"})
    policy = _directives(answer.headers["content-security-policy"])
    own = "http://testserver/simulator/"
    assert answer.status_code == 200 and answer.headers["access-control-allow-origin"] == "*"
    assert policy["default-src"] == ["'none'"]
    assert policy["connect-src"] == [own], "sayfa /api ya da /ws'e istek atabilir"
    assert policy["script-src"] == [own, "blob:"] and policy["worker-src"] == ["blob:"]
    assert policy["img-src"] == [own, "blob:", "data:"] and policy["font-src"] == [own, "data:"]
    assert policy["style-src"] == [own, "'unsafe-inline'"]
    assert policy["frame-ancestors"] == ["http://testserver"]
    assert policy["base-uri"] == policy["form-action"] == ["'none'"]
    assert policy["sandbox"] == ["allow-scripts", "allow-forms"], "sayfa uygulamanın deposunu paylaşır"
    assert answer.headers["cache-control"] == "no-store, must-revalidate"


@pytest.mark.parametrize("query", ["yerel=0", "yerel=", "yerel=11", "dil=en"])
def test_sandbox_drops_only_for_the_phones_own_webview(studio, query):
    phone = _directives(studio.get("/simulator/index.html?dil=tr&yerel=1").headers["content-security-policy"])
    other = _directives(studio.get(f"/simulator/index.html?{query}").headers["content-security-policy"])
    assert "sandbox" not in phone and "sandbox" in other
    assert phone == {name: values for name, values in other.items() if name != "sandbox"}


def test_tunnel_page_uses_the_outer_address(studio):
    answer = studio.get(
        "/simulator/app/bridge.js", headers={"host": "cihaz.ornek:8443", "x-forwarded-proto": "https, http"}
    )
    policy = _directives(answer.headers["content-security-policy"])
    assert policy["script-src"] == ["https://cihaz.ornek:8443/simulator/", "blob:"]
    assert policy["frame-ancestors"] == ["https://cihaz.ornek:8443"]
    assert answer.headers["access-control-allow-origin"] == "*" and answer.headers["cache-control"] == "no-cache"


def test_images_keep_their_type_and_other_routes_keep_their_policy(studio):
    picture = studio.get("/simulator/cat-room.webp")
    assert picture.headers["content-type"] == "image/webp" and picture.headers["x-content-type-options"] == "nosniff"
    health = studio.get("/api/health", headers={"Origin": "null"})
    assert "access-control-allow-origin" not in health.headers
    assert "/simulator/" not in health.headers.get("content-security-policy", "")


def test_no_host_means_no_source(api):
    request = SimpleNamespace(headers={}, url=SimpleNamespace(scheme=""), query_params={})
    policy = _directives(api._simulator_csp(request))
    assert policy["connect-src"] == policy["frame-ancestors"] == ["'none'"]
    assert policy["script-src"] == ["blob:"] and "http" not in api._simulator_csp(request)
