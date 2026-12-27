# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""INC-E-21 (R4 artımlı R4a-4 T1 · Y634 · R243 E:G5-H) — operatör PIN uçları PBKDF2'yi olay döngüsü İŞ PARÇACIĞINDA koşturmaz (DAVRANIŞ).

ÖLÇÜLEN: DENETİM P1 kapısı iki parçalıydı (AST + çalışma zamanı). SEC-1 (E:G4b) `register` / `login` / `reset`'i silerken çalışma zamanı yarısı
(`test_pbkdf2_gercekten_baska_THREADDE_calisiyor`) onlarla birlikte gitti; `test_auth.test_auth_endpoints_do_not_block_event_loop` yalnız AST
(`to_thread` / `run_in_executor` adı geçiyor mu) — adı geçip yine döngüde koşan bir yeniden yazımı yakalamaz. Bu kapı GERÇEK uçları çağırır:
auth DB'nin PIN yöntemleri, çağrıldıkları iş parçacığında koşan bir olay döngüsü OLMADIĞINI kaydeder (döngüde çağrılırsa
`asyncio.get_running_loop()` başarılı olur → KIRMIZI).
"""

from __future__ import annotations

import asyncio

import pytest
from fastapi.testclient import TestClient

LOOPBACK = ("127.0.0.1", 51990)


def _dongude_mi() -> bool:
    try:
        asyncio.get_running_loop()
        return True
    except RuntimeError:
        return False


class _SahteAuthDb:
    """PBKDF2 yapan yöntemlerin yerine — yalnız ÇAĞRILDIKLARI iş parçacığını kaydeder."""

    def __init__(self):
        self.cagri: dict[str, bool] = {}

    def enroll_operator(self, *a, **k):
        self.cagri["enroll_operator"] = _dongude_mi()
        return True, ""

    def verify_pin(self, *a, **k):
        self.cagri["verify_pin"] = _dongude_mi()
        return {"email": "dr.t1@klinik.test", "display_name": "T1"}

    def remove_operator(self, *a, **k):
        self.cagri["remove_operator"] = _dongude_mi()
        return True

    def list_operators(self, *a, **k):
        self.cagri["list_operators"] = _dongude_mi()
        return []

    def __getattr__(self, ad):  # uçların dokunduğu öteki yardımcılar (zararsız varsayılan)
        return lambda *a, **k: None


@pytest.fixture
def o(monkeypatch):
    import pemf_backend.security.auth_db as adb
    from pemf_backend.api import api_server

    sahte = _SahteAuthDb()
    monkeypatch.setattr(adb, "get_auth_db", lambda: sahte)
    return type("O", (), {"c": TestClient(api_server.app, client=LOOPBACK, raise_server_exceptions=False), "db": sahte})


@pytest.mark.parametrize(
    ("yontem", "yol", "govde", "islev"),
    [
        ("POST", "/api/operators/verify", {"email": "dr.t1@klinik.test", "pin": "246810"}, "verify_pin"),
        (
            "POST",
            "/api/operators/enroll",
            {"email": "dr.t1@klinik.test", "display_name": "T1", "pin": "246810"},
            "enroll_operator",
        ),
        ("POST", "/api/operators/remove", {"email": "dr.t1@klinik.test"}, "remove_operator"),
        ("GET", "/api/operators", None, "list_operators"),
    ],
    ids=["verify", "enroll", "remove", "list"],
)
def test_KRITIK_INCE21_PIN_ucu_auth_DB_yi_olay_dongusu_DISINDA_cagirir(o, yontem, yol, govde, islev):
    o.c.request(yontem, yol, json=govde)
    assert islev in o.db.cagri, f"{yol} {islev}'i hiç çağırmadı (aparat)"
    assert o.db.cagri[islev] is False, f"{yol}: {islev} OLAY DÖNGÜSÜNDE koştu (PBKDF2 tüm API'yi kilitler)"
