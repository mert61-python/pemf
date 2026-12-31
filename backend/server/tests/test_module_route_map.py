# Author: mertaygn, cglrgrkn
"""2.4.5 · Y821 / Y823 — her uç ya bir modüle kapılıdır ya da gerekçeli açıktır (`data/module_routes.tsv`).

`module`: kısa ad · `ai-pro` = modül seçilen hedef modelinden çıkar (`module_gate.ai_pro_modulu`) · `-` = açık. `pending` dolu satır: 2.4.5'in
öteki dallarında eklenen uç; bu ağaçta yoksa eksik sayılmaz, birleşince canlı listeyle eşleşir.
Eşleme, kapının uca BAĞLANDIĞINI söylemez: bağlama birleşmeden sonra yapılır."""

import csv
import re

import pytest
from pemf_backend.security.module_gate import AI_PRO_MODULU, MODULLER

from pemf_testkit import kok

_FASTAPI_INTERNAL = {"/docs", "/openapi.json", "/redoc", "/docs/oauth2-redirect"}
#: Derleme çıktısı yoksa bağlanmayan durağan sayfalar (`test_route_contract._KOSULLU_ROTALAR`).
_CONDITIONAL = {("/simulator", ""), ("/ikiz", "")}
#: §8: bunlardan birine uyan yol hiçbir modülün arkasına giremez. Son satır: bobinleri durduran ve süren seansa ait uçlar, gerekçesi
#: değiştirilse de.
_NEVER_LOCKED = re.compile(
    r"durdur|(?<![a-z])e?stop(?![a-z])|/history|/log|pdf|csv|export|import|patients|recovery|sensor|telemetry|notes|interrupted|health|settings|auth|operators|update"
    r"|reset_pwm|/ai_pro/frame|/pro/(approve|calibrate|organ|reject|surdur)|parametre_guncelle"
)
#: Modül yalnız YENİ iş başlatan uca konur; satırın gerekçesi bunu söyler.
_STARTS_WORK = re.compile(r"başlatır|yeni AI Pro önerisi")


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
        if r["module"] != "-"
        and (r["methods"] != "POST" or _NEVER_LOCKED.search(r["path"]) or not _STARTS_WORK.search(r["reason"] or ""))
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


def test_no_open_route_can_be_gated_without_a_new_reason():
    """2.4.5 İNC M-1: bugün açık olan bir uca modül yazmak yetmez; gerekçesi yeni iş başlattığını söylemeli."""
    rows, live = _rows(), _live()
    silent = [
        r["path"]
        for i, r in enumerate(rows)
        if r["module"] == "-"
        and not any(v.startswith("kapılanamaz") for v in _violations([{**r, "module": "yara"}], live))
    ]
    assert silent == [] and sum(r["module"] == "-" for r in rows) > 100


@pytest.mark.parametrize(
    "path",
    [
        "/api/hardware/reset_pwm",
        "/api/ai/pro/surdur",
        "/api/ai/pro/approve",
        "/api/ai/pro/reject",
        "/api/ai/pro/calibrate",
        "/api/ai/pro/organ",
        "/api/ai/ai_pro/frame",
        "/api/session/parametre_guncelle",
    ],
)
def test_stop_and_running_session_routes_stay_open_even_with_a_new_reason(path):
    (row,) = [r for r in _rows() if r["path"] == path]
    broken = [{**row, "module": "yara", "reason": "yeni iş başlatır"}]
    assert any(v.startswith("kapılanamaz") for v in _violations(broken, _live()))


def test_pending_route_is_accepted_before_and_after_the_merge():
    pending = {(r["path"], r["methods"]) for r in _rows() if r["pending"]}
    assert len(pending) == 9 and _violations(_rows(), _live() | pending) == []


#: Ekrandaki analiz kimliği → onu başlatan uç.
_ANALYSIS_ROUTE = {
    "landmark": "/api/ai/vision/landmark",
    "disease": "/api/ai/disease",
    "cat_sound": "/api/ai/sound/cat",
    "thermal": "/api/ai/vision/thermal",
    "reticulocytes": "/api/ai/vision/reticulocytes",
    "cat_organ": "/api/ai/vision/cat_organ",
    "segmentation": "/api/ai/vision/segmentation",
    "em_petri": "/api/ai/vision/em_petri",
    "em_fantom": "/api/ai/vision/em_fantom",
    "kidney_ct": "/api/ai/vision/kidney_ct",
    "histopath": "/api/ai/vision/histopath",
    "kidney_rna": "/api/ai/rna/kidney",
    "kidney_disease": "/api/ai/disease/kidney",
    "cell_scratch": "/api/ai/vision/scratch",
}


def test_screen_and_server_put_each_analysis_in_the_same_module():
    """Ayrışırsa ekranda açık görünen analiz sunucudan ret alır (ya da tersi)."""
    ts = (kok() / "frontend/ui/src/config/moduleCatalog.ts").read_text(encoding="utf-8")
    block = re.search(r"MODULE_OF_ANALYSIS[^{]*\{(.*?)\};", ts, re.S)[1]
    server = {r["path"]: r["module"] for r in _rows()}
    assert dict(re.findall(r'(\w+): "([\w-]+)"', block)) == {k: server[v] for k, v in _ANALYSIS_ROUTE.items()}
    ai_pro = re.search(r"MODULE_OF_AI_PRO[^{]*\{(.*?)\};", ts)[1]
    assert dict(re.findall(r'(\w+): "([\w-]+)"', ai_pro)) == AI_PRO_MODULU
