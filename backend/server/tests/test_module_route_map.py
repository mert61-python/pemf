# Author: mertaygn, cglrgrkn
"""2.4.5 · Y821 / Y823 — her uç ya bir modüle kapılıdır ya da gerekçeli açıktır (`data/module_routes.tsv`).

`module`: kısa ad · `ai-pro` = modül seçilen hedef modelinden çıkar (`module_gate.ai_pro_modulu`) · `-` = açık. `pending` dolu satır: 2.4.5'in
öteki dallarında eklenen uç; bu ağaçta yoksa eksik sayılmaz, birleşince canlı listeyle eşleşir.
Eşleme, kapının uca BAĞLANDIĞINI söylemez: bağlama birleşmeden sonra yapılır."""

import csv
import re

import pytest
from pemf_backend.security.module_gate import MODULLER

from pemf_testkit import kok

_FASTAPI_INTERNAL = {"/docs", "/openapi.json", "/redoc", "/docs/oauth2-redirect"}
#: Derleme çıktısı yoksa bağlanmayan durağan sayfalar (`test_route_contract._KOSULLU_ROTALAR`).
_CONDITIONAL = {("/simulator", ""), ("/ikiz", "")}
#: §8: bunlardan birine uyan yol hiçbir modülün arkasına giremez.
_NEVER_LOCKED = re.compile(
    r"durdur|(?<![a-z])e?stop(?![a-z])|/history|/log|pdf|csv|export|import|patients|recovery|sensor|telemetry|notes|interrupted|health|settings|auth|operators|update"
)


def _rows() -> list[dict]:
    with (kok() / "backend/server/tests/data/module_routes.tsv").open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f, delimiter="\t"))


def _live() -> set[tuple[str, str]]:
    from pemf_backend.api.api_server import app

    routes = ((getattr(r, "path", None), getattr(r, "methods", None) or ()) for r in app.routes)
    return {(p, ",".join(sorted(m))) for p, m in routes if p and p not in _FASTAPI_INTERNAL}


def _violations(rows: list[dict], live: set[tuple[str, str]]) -> list[str]:
    keys = [(r["path"], r["methods"]) for r in rows]
    out = [f"iki kez: {k}" for k in set(keys) if keys.count(k) > 1]
    out += [f"eşlemede yok: {k}" for k in sorted(live - set(keys))]
    out += [f"uç yok: {k}" for k, r in zip(keys, rows) if k not in live | _CONDITIONAL and not r["pending"]]
    out += [f"gerekçe boş: {k}" for k, r in zip(keys, rows) if not (r["reason"] or "").strip()]
    out += [f"tanımsız modül: {k}" for k, r in zip(keys, rows) if r["module"] not in {*MODULLER, "ai-pro", "-"}]
    out += [
        f"kapılanamaz: {k}"
        for k, r in zip(keys, rows)
        if r["module"] != "-" and (r["methods"] != "POST" or _NEVER_LOCKED.search(r["path"]))
    ]
    return out


def test_every_live_route_is_mapped():
    assert _violations(_rows(), _live()) == []


def test_every_module_that_can_be_sold_gates_something():
    used = {r["module"] for r in _rows()} - {"-"}
    assert used - {"ai-pro"} | {"ai-pro-kedi"} == set(MODULLER) and "ai-pro" in used
    assert sum(r["module"] != "-" for r in _rows() if not r["pending"]) == 23


@pytest.mark.parametrize(
    ("break_it", "expected"),
    [
        (lambda rows: rows[1:], "eşlemede yok"),
        (lambda rows: [*rows, {**rows[0], "path": "/api/yeni"}], "uç yok"),
        (lambda rows: [*rows, rows[0]], "iki kez"),
        (lambda rows: [{**rows[0], "reason": " "}, *rows[1:]], "gerekçe boş"),
        (lambda rows: [{**rows[0], "module": "yaraa"}, *rows[1:]], "tanımsız modül"),
        (
            lambda rows: [{**r, "module": "seans"} if r["path"] == "/api/hardware/emergency_stop" else r for r in rows],
            "kapılanamaz",
        ),
        (
            lambda rows: [
                {**r, "module": "yara"} if (r["path"], r["methods"]) == ("/api/ai/log", "GET") else r for r in rows
            ],
            "kapılanamaz",
        ),
    ],
)
def test_meter_sees_a_broken_map(break_it, expected):
    assert any(v.startswith(expected) for v in _violations(break_it(_rows()), _live()))


def test_pending_route_is_accepted_before_and_after_the_merge():
    pending = {(r["path"], r["methods"]) for r in _rows() if r["pending"]}
    assert len(pending) == 9 and _violations(_rows(), _live() | pending) == []
