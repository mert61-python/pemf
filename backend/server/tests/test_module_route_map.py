# Author: mertaygn, cglrgrkn
"""2.4.5 · Y821 / Y823 / Y839 — her uç ya kapılıdır ya da gerekçeli açıktır; canlı uç listesi = `data/module_routes.tsv` = uca TAKILI kapı.

`module`: kısa ad · `ai-pro` = modül ve parça seçilen hedef modelinden çıkar · `part`: paketin içindeki analiz · `permission`: işlem izni ·
`-` = sorulmaz."""

import csv
import re

import pytest
from pemf_backend.security.access_catalog import MODULES, PARTS, PERMISSIONS
from pemf_backend.security.module_gate import AI_PRO, AccessGate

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
#: Yalnız izin sorulan uçlar: hasta kaydı yazma ve kayıt silme. Okuma, dışa / içe aktarma ve yedek hiçbir izne bağlanmaz.
_RECORD_GATES = {
    ("/api/patients", "POST"): "patient.write",
    ("/api/patients/{patient_id}", "DELETE"): "record.delete",
    ("/api/patients/{patient_id}/delete", "POST"): "record.delete",
    ("/api/patients/delete_bulk", "POST"): "record.delete",
    ("/api/patients/delete_all", "POST"): "record.delete",
    ("/api/history/delete", "POST"): "record.delete",
    ("/api/history/delete_bulk", "POST"): "record.delete",
    ("/api/history/{session_id}", "DELETE"): "record.delete",
    ("/api/ai/log/delete", "POST"): "record.delete",
    ("/api/ai/log/delete_bulk", "POST"): "record.delete",
    ("/api/ai/log/delete_all", "POST"): "record.delete",
    ("/api/settings/retention", "POST"): "record.delete",
}


def _rows() -> list[dict]:
    with (kok() / "backend/server/tests/data/module_routes.tsv").open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f, delimiter="\t"))


def _gates(dependant) -> list[AccessGate]:
    own = [dependant.call] if isinstance(dependant.call, AccessGate) else []
    return own + [g for d in dependant.dependencies for g in _gates(d)]


def _live() -> dict[tuple[str, str], list[AccessGate]]:
    """Canlı uçlar ve her birine gerçekten takılmış kapılar."""
    from pemf_backend.api.api_server import app

    return {
        (r.path, ",".join(sorted(getattr(r, "methods", None) or ()))): _gates(r.dependant)
        if hasattr(r, "dependant")
        else []
        for r in app.routes
        if getattr(r, "path", None) and r.path not in _FASTAPI_INTERNAL
    }


def _axes(row: dict) -> tuple:
    return tuple(None if row[k] == "-" else row[k] for k in ("module", "part", "permission"))


def _violations(rows: list[dict], live: dict[tuple[str, str], list[AccessGate]]) -> list[str]:
    keyed = [((r["path"], r["methods"]), r) for r in rows]
    keys = [k for k, _ in keyed]
    out = [f"iki kez: {k}" for k in set(keys) if keys.count(k) > 1]
    out += [f"eşlemede yok: {k}" for k in sorted(live.keys() - set(keys))]
    out += [f"uç yok: {k}" for k in keys if k not in live.keys() | _CONDITIONAL]
    out += [f"gerekçe boş: {k}" for k, r in keyed if not (r["reason"] or "").strip()]
    for k, r in keyed:
        axes = _axes(r)
        module, part, permission = axes
        attached = [(g.module, g.part, g.permission) for g in live.get(k, [])]
        if attached != ([axes] if any(axes) else []):
            out.append(f"takılı kapı farklı: {k} tablo={axes} uç={attached}")
        if (
            module not in {*MODULES, AI_PRO, None}
            or permission not in {*PERMISSIONS, None}
            or (part and PARTS.get(part) != module)
        ):
            out.append(f"tanımsız ad: {k}")
        if module and (k[1] != "POST" or _NEVER_LOCKED.search(k[0]) or not _STARTS_WORK.search(r["reason"] or "")):
            out.append(f"kapılanamaz: {k}")
        if (permission if not module else None) != _RECORD_GATES.get(k):
            out.append(f"kayıt izni farklı: {k}")
    return out


def test_live_routes_table_and_attached_gates_are_the_same():
    assert _violations(_rows(), _live()) == []


def test_every_module_part_and_permission_gates_something():
    rows = [_axes(r) for r in _rows()]
    assert {m for m, _, _ in rows} - {None, AI_PRO} | {"ai-pro-kedi"} == set(MODULES)
    assert {p for _, p, _ in rows} - {None} | {"aipro_petri", "aipro_fantom"} == set(PARTS)
    # Ekip işlemi yerel sunucudan geçmez: arayüz doğrudan veri tabanına gider, izni orada sorulur.
    assert {p for _, _, p in rows} - {None} | {"team.manage"} == set(PERMISSIONS)
    assert (sum(m is not None for m, _, _ in rows), sum(any(r) for r in rows)) == (24, 36)


def test_coil_and_ai_pro_routes_decide_inside_the_endpoint():
    """Bobin süren uçta karar durdurma ayrımından, AI Pro'da hedef seçiminden sonradır: kapı karar vermez, uca bırakılır."""
    deferred = {k[0] for k, gates in _live().items() if any(g.deferred for g in gates)}
    assert deferred == {
        "/api/ai/pro/propose",
        "/api/ai/pro/start",
        "/api/ai/pro/hazirlik/baslat",
        "/api/hardware/command",
        "/api/coil/{coil_id}/control",
        "/api/coil/batch",
        "/api/session/start",
        "/api/settings/retention",
    }


@pytest.mark.parametrize(
    ("break_it", "expected"),
    [
        (lambda rows: rows[1:], "eşlemede yok"),
        (lambda rows: [*rows, {**rows[0], "path": "/api/yeni"}], "uç yok"),
        (lambda rows: [*rows, rows[0]], "iki kez"),
        (lambda rows: [{**rows[0], "reason": " "}, *rows[1:]], "gerekçe boş"),
        (lambda rows: [{**rows[0], "module": "yaraa"}, *rows[1:]], "tanımsız ad"),
        (lambda rows: [{**rows[0], "permission": "analysis.rum"}, *rows[1:]], "tanımsız ad"),
        (lambda rows: [{**rows[0], "part": "cell_scratch"}, *rows[1:]], "tanımsız ad"),
        (lambda rows: [{**r, "part": "-"} if r["part"] == "disease" else r for r in rows], "takılı kapı farklı"),
        (lambda rows: [{**r, "module": "-"} if r["module"] == "yara" else r for r in rows], "takılı kapı farklı"),
        (
            lambda rows: [{**r, "permission": "record.delete"} if r["path"] == "/api/data/export" else r for r in rows],
            "kayıt izni farklı",
        ),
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
