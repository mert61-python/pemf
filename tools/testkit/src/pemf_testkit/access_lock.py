"""Erişim kilidinin AÇIK hâli yalnız testte kurulur (2.4.5 · Y839): ürün kodunda kilidi açan bir yol yoktur."""

from __future__ import annotations

from datetime import date

from pemf_backend.security import access_store, module_gate
from pemf_backend.security.access_catalog import MODULES, PERMISSIONS

TODAY = date(2027, 1, 15)
ALL = tuple(PERMISSIONS)


def access(
    states: dict | None = None, *, permissions=ALL, parts: dict | None = None, clinic: bool | None = True, **extra
) -> dict:
    """`my_access()` biçimi. `states`: modül → durum ya da (durum, bitiş); yazılmayan modül açık. `clinic`: None = kliniği yok, False = kapalı."""
    states = states or {}
    parts = parts or {}
    rows = []
    for code in MODULES:
        state = states.get(code, "open")
        state, until = state if isinstance(state, tuple) else (state, None)
        rows.append({"code": code, "state": state, "until": until, "parts": parts.get(code)})
    return {
        "v": 1,
        "lock": True,
        "user_id": "u-1",
        "clinic": None if clinic is None else {"id": "c-1", "name": "Mavi Klinik", "active": clinic},
        "role": None if clinic is None else "veterinarian",
        "permissions": list(permissions),
        "clinic_modules": [r["code"] for r in rows if r["state"] != "none"],
        "user_modules": None,
        "clinic_parts": {},
        "user_parts": None,
        "modules": rows,
        **extra,
    }


def person(states: dict | None = None, **kw) -> module_gate.Snapshot:
    return module_gate.Snapshot(
        signed_in=True, access=access(states, **kw), source="online", as_of=str(TODAY), today=TODAY, person="kisi-1"
    )


NOBODY = module_gate.Snapshot(today=TODAY)


def lock(monkeypatch, who: module_gate.Snapshot, mode: str = "uygula") -> list:
    """Kilidi açar ve isteği yapanı `who` sayar; dönen liste kapının kaç kez sorulduğunu tutar."""
    asked: list = []
    monkeypatch.setattr(module_gate, "KIP", mode)
    monkeypatch.setattr(module_gate, "_recorded", {})
    monkeypatch.setattr(access_store, "snapshot", lambda request: asked.append(request) or who)
    return asked
