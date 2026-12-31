# Author: mertaygn, cglrgrkn
"""2.4.5 · Y821–Y823, Y839 — erişim kapısı (`security/module_gate.py`): tek karar işlevi, sırası, ret gövdesi, üç hâl, kararsız durumlar."""

import asyncio
import builtins
import json
import logging
import socket
from dataclasses import replace
from datetime import timedelta
from types import SimpleNamespace

import pytest
from fastapi import Depends, FastAPI, Request, UploadFile
from fastapi.testclient import TestClient
from pemf_backend.security import access_store, audit_log
from pemf_backend.security import module_gate as mg
from pemf_backend.security.access_catalog import (
    AI_PRO_TARGETS,
    MODULES,
    OPEN_TO_ALL,
    PARTS,
    PERMISSIONS,
    ai_pro_target,
)

from pemf_testkit import kok
from pemf_testkit.access_lock import ALL, NOBODY, TODAY, access, lock, person

_CATALOG = kok() / "backend" / "server" / "src" / "pemf_backend" / "i18n"
_WOUND = {"module": "yara", "part": "cell_scratch", "permission": "analysis.run"}


def _answer(who, **asked):
    denial = mg.decide(who, **asked)
    return denial and (denial.status, denial.code, denial.reason)


@pytest.fixture
def app():
    """Kapının iki biçimi: bağımlılık (dosya alan uç) ve işlev içi çağrı (hedefi içeride belli olan uç)."""
    app = FastAPI()
    app.state.work = 0

    @app.post("/yara", dependencies=[Depends(mg.access_required(**_WOUND))])
    async def wound(image: UploadFile):
        app.state.work += 1
        return {"ok": True}

    ai_pro = mg.access_required(module=mg.AI_PRO, permission="aipro.start", deferred=True)

    @app.post("/pro", dependencies=[Depends(ai_pro)])
    def pro(request: Request, model: str = "kedi"):
        mg.check(request, model)
        app.state.work += 1
        return {"ok": True}

    @app.post(
        "/seans", dependencies=[Depends(mg.access_required(module="seans", permission="session.start", deferred=True))]
    )
    async def session(request: Request):
        await mg.check_async(request)
        app.state.work += 1
        return {"ok": True}

    return app


def _send(app, path="/yara", lang="tr", **kw):
    if path == "/yara":
        kw["files"] = {"image": b"x"}
    return TestClient(app, raise_server_exceptions=False).post(path, headers={"X-PEMF-Dil": lang}, **kw)


# ── karar: sıra ──
def test_order_of_the_questions():
    """Birden çok neden varken ilk soru konuşur: kimsin → kliniğin → iznin → modül → parça."""
    locked = {"yara": "none"}
    blocked = person(locked, permissions=(), clinic=False)
    assert _answer(replace(NOBODY, access=blocked.access), **_WOUND) == (401, "sign_in_required", None)
    assert _answer(blocked, **_WOUND) == (403, "clinic_inactive", None)
    assert _answer(person(locked, permissions=()), **_WOUND) == (403, "forbidden", None)
    assert _answer(person(locked, parts={"yara": []}), **_WOUND) == (402, "module_not_licensed", "clinic_not_licensed")
    assert _answer(person(parts={"yara": []}), **_WOUND) == (402, "part_not_licensed", "user_not_granted")
    assert _answer(person(), **_WOUND) is None


@pytest.mark.parametrize(
    ("state", "reason", "until"),
    [
        ("none", "clinic_not_licensed", None),
        (("closed", "2026-12-01"), "clinic_not_licensed", "2026-12-01"),
        (("expired", "2026-10-01"), "expired", "2026-10-01"),
        (("not_given", "2027-10-01"), "user_not_granted", "2027-10-01"),
        ("yeni-bir-durum", "unknown", None),
    ],
)
def test_module_reasons(state, reason, until):
    denial = mg.decide(person({"yara": state}), **_WOUND)
    assert (denial.status, denial.code, denial.reason, denial.until, denial.read_only) == (
        402, "module_not_licensed", reason, until, None,
    )  # fmt: skip


def test_missing_module_row_is_unknown_not_unpaid():
    who = person()
    who.access["modules"] = []
    assert _answer(who, module="yara") == (402, "module_not_licensed", "unknown")


@pytest.mark.parametrize(
    ("own", "clinic", "expected"),
    [
        (None, {}, None),  # listesi yok = paketin tamamı
        (["thermal"], {}, None),
        (["reticulocytes"], {}, "user_not_granted"),  # klinik paketin tamamını almış, kişiye verilmemiş
        ([], {}, "user_not_granted"),  # boş liste = hiçbiri
        (["reticulocytes"], {"klinik-goruntu": ["reticulocytes"]}, "clinic_not_licensed"),
        (["reticulocytes"], {"klinik-goruntu": ["reticulocytes", "thermal"]}, "user_not_granted"),
    ],
)
def test_part_reasons_and_read_only(own, clinic, expected):
    who = person(parts={"klinik-goruntu": own}, clinic_parts=clinic)
    denial = mg.decide(who, module="klinik-goruntu", part="thermal", permission="analysis.run")
    assert (denial and denial.reason) == expected
    if denial:
        assert (denial.status, denial.code, denial.read_only) == (402, "part_not_licensed", True)
    assert mg.decide(who, module="klinik-goruntu") is None  # paketin kendisi açık


def test_permission_only_routes():
    assert _answer(person(permissions=()), permission="patient.write") == (403, "forbidden", None)
    assert _answer(person(permissions=("patient.write",)), permission="patient.write") is None
    assert _answer(person(permissions=("patient.write",)), permission="record.delete") == (403, "forbidden", None)
    assert _answer(NOBODY, permission="record.delete") == (401, "sign_in_required", None)


def test_open_module_never_asks_who_you_are():
    """Seans herkese açıktır: giriş yapmamış, hakkı okunamamış, satırı olmayan kişi de başlatır; yalnız izinsiz rol başlatamaz. Kapalı
    kliniğin çalışanı girişsiz kişiden az hakka sahip olmaz (İNC SN-1): klinik kapalıyken rol de sorulmaz."""
    ask = {"module": "seans", "permission": "session.start"}
    assert OPEN_TO_ALL == {"seans"}
    unread = replace(person(), access=None)
    assert [_answer(w, **ask) for w in (NOBODY, unread, person({"seans": "none"}))] == [None] * 3
    assert _answer(person(permissions=()), **ask) == (403, "forbidden", None)
    closed = [person(clinic=False, permissions=p) for p in (ALL, ())]
    assert [_answer(w, **ask) for w in closed] == [None, None]
    assert [_answer(closed[0], **a) for a in (_WOUND, {"permission": "patient.write"}, {"module": "simulasyon"})] == [
        (403, "clinic_inactive", None)
    ] * 3


def test_summary_of_a_closed_clinic_says_what_the_gate_does(monkeypatch):
    """Arayüz kilitleri kendisi hesaplamaz: seans açık görünür, ötekiler «klinik kapalı»."""
    monkeypatch.setattr(mg, "KIP", "uygula")
    out = mg.summary(person(clinic=False, permissions=()))
    assert "seans" not in out["locks"] and "session.start" not in out["denied"]
    assert {k["code"] for k in out["locks"].values()} == {"clinic_inactive"} and len(out["locks"]) == len(MODULES) - 1
    assert "patient.write" in out["denied"]


def test_right_that_could_not_be_read_is_unknown_and_never_forbidden():
    unread = replace(person(), access=None)
    assert _answer(unread, **_WOUND) == (402, "module_not_licensed", "unknown")
    assert [_answer(unread, permission=p) for p in ("patient.write", "record.delete")] == [None, None]


def test_person_without_a_clinic_has_no_role_to_ask():
    """Ev sahibi: rolü yok, izin sorulmaz; satın alınmamış modülde yalnız modül konuşur."""
    owner = person({m: "none" for m in MODULES if m != "seans"}, permissions=(), clinic=None)
    assert [_answer(owner, permission=p) for p in ("patient.write", "record.delete")] == [None, None]
    assert _answer(owner, module="seans", permission="session.start") is None
    assert _answer(owner, **_WOUND) == (402, "module_not_licensed", "clinic_not_licensed")


def test_only_a_clinic_that_is_said_to_be_closed_is_closed():
    """Yanıtta `active` yoksa klinik kapalı sayılmaz (yanlış kilitlemek yanlış açmaktan kötü)."""
    who = person()
    clinic = {"id": "c-1", "name": "Mavi Klinik"}
    assert _answer(replace(who, access={**who.access, "clinic": clinic}), **_WOUND) is None


def test_general_switch_in_the_database_opens_everything_for_everyone():
    assert _answer(replace(person({"yara": "none"}, permissions=(), clinic=False), lock_off=True), **_WOUND) is None
    assert _answer(replace(NOBODY, lock_off=True), permission="record.delete") is None


@pytest.mark.parametrize(
    ("days_after", "grace", "is_open"),
    [
        (0, None, True),
        (30, None, True),
        (31, None, False),
        (5, 5, True),
        (6, 5, False),
        (31, "otuz", False),
        (30, "otuz", True),
    ],
)
def test_expiry_is_recomputed_every_day(days_after, grace, is_open):
    """Bilgi günler önce "açık" diye okunmuş olabilir; ek süre veri tabanından gelir, gelmezse 30 gündür."""
    until = str(TODAY - timedelta(days=days_after))
    who = person({"yara": ("open", until)}, **({} if grace is None else {"grace_days": grace}))
    assert _answer(who, module="yara") == (None if is_open else (402, "module_not_licensed", "expired"))
    if not is_open:
        assert mg.decide(who, module="yara").until == until


def test_unreadable_date_does_not_close():
    assert _answer(person({"yara": ("open", "yakında")}), module="yara") is None


# ── ret gövdesi ve metin ──
def test_denied_answer_and_no_work_done(app, monkeypatch):
    lock(monkeypatch, person({"yara": ("expired", "2026-10-01")}))
    r = _send(app)
    text = json.loads((_CATALOG / "tr.json").read_text(encoding="utf-8"))["modulKilidi"]["suresiBitti"]
    assert (r.status_code, r.headers["X-PEMF-Neden"]) == (402, "module_not_licensed:expired")
    assert r.json() == {
        "detail": {
            "code": "module_not_licensed",
            "reason": "expired",
            "module": "yara",
            "part": "cell_scratch",
            "permission": "analysis.run",
            "until": "2026-10-01",
            "read_only": None,
            "message": text,
        }
    }
    assert app.state.work == 0  # dosya işlenmedi
    lock(monkeypatch, NOBODY)
    r = _send(app)
    assert (r.status_code, r.headers["X-PEMF-Neden"]) == (401, "sign_in_required")


def test_every_denial_has_its_own_text_and_never_sells():
    """`unknown` "almadınız" demez; hiçbir metin satın alma sözü taşımaz (telefonda da aynı metin çıkar)."""
    answers = [
        ("sign_in_required", None),
        ("clinic_inactive", None),
        ("forbidden", None),
        *(("module_not_licensed", r) for r in ("clinic_not_licensed", "user_not_granted", "expired", "unknown")),
        *(("part_not_licensed", r) for r in ("clinic_not_licensed", "user_not_granted")),
    ]
    assert len({mg._message(*a) for a in answers}) == len(answers) == 9
    for lang, banned in (
        ("tr", ("satın", "öde", "fiyat", "abonelik")),
        ("en", ("buy", "purchase", "pay", "price", "subscri")),
    ):
        texts = json.loads((_CATALOG / f"{lang}.json").read_text(encoding="utf-8"))["modulKilidi"]
        assert len(texts) == len(set(texts.values())) == 10
        assert [(k, b) for k, v in texts.items() for b in banned if b in v.lower()] == []


def test_text_follows_the_request_language(app, monkeypatch):
    lock(monkeypatch, NOBODY)
    english = json.loads((_CATALOG / "en.json").read_text(encoding="utf-8"))["modulKilidi"]["girisGerekli"]
    from pemf_backend.common import translate as ceviri

    token = ceviri.istek_dili_var.set("en")
    try:
        assert mg.decide(NOBODY, module="yara").body()["message"] == english
    finally:
        ceviri.istek_dili_var.reset(token)


# ── üç hâl ──
def test_ships_off_and_first_line_returns(monkeypatch, app, caplog):
    """2.4.5'in hâli: hak okunmaz; ağ isteği 0, dosya 0, günlük 0, ret 0."""
    assert mg.KIP == "kapali" and mg.lock_state() == "off"
    asked = lock(monkeypatch, NOBODY, mode="kapali")
    touched = []
    request = object()  # okunsaydı `state` özniteliği yok diye düşerdi
    monkeypatch.setattr(builtins, "open", lambda *a, **k: touched.append(("dosya", a)))
    monkeypatch.setattr(socket.socket, "connect", lambda *a, **k: touched.append(("ağ", a)))
    gates = [mg.access_required(module=m) for m in MODULES] + [mg.access_required(permission=p) for p in PERMISSIONS]
    with caplog.at_level(logging.DEBUG, logger=mg.__name__):
        for gate in gates:
            for step in (gate(request), mg.check_async(request)):
                with pytest.raises(StopIteration):  # hiçbir şey beklemeden döndü
                    step.send(None)
        mg.check(request, "kedi")
    monkeypatch.undo()
    assert (asked, touched, caplog.records) == ([], [], [])
    assert [_send(app, p).status_code for p in ("/yara", "/pro", "/seans")] == [200] * 3


def test_environment_cannot_switch_it_on():
    """Kip kod sabitidir: ortamdaki hiçbir ad modülün kaynağında geçmez."""
    text = (kok() / "backend/server/src/pemf_backend/security/module_gate.py").read_text(encoding="utf-8")
    assert "environ" not in text and "getenv" not in text and 'KIP = "kapali"\n' in text


def test_record_only_logs_and_lets_through(app, monkeypatch, caplog):
    lock(monkeypatch, person({"yara": "expired"}), mode="yalniz_kaydet")
    written = []
    monkeypatch.setattr(audit_log, "kimlikli_yaz", lambda *a, **k: written.append(a))
    with caplog.at_level(logging.INFO, logger=mg.__name__):
        assert _send(app).status_code == 200
    assert [r.getMessage() for r in caplog.records] == [
        "Erişim kapısı (yalnız kayıt): /yara reddedilirdi, module_not_licensed expired"
    ]
    assert app.state.work == 1 and written == [] and mg.lock_state() == "log"


# ── uca bağlama ──
@pytest.mark.parametrize(
    "wrong",
    [
        {"module": "yaraa"},
        {"module": "yara", "part": "thermal"},
        {"part": "thermal"},
        {"permission": "patient.wirte"},
        {"module": "yara", "permission": "yok"},
        {"module": mg.AI_PRO},  # hedefi bilmeden karar veremez: yalnız `deferred`
        {},
    ],
)
def test_wrong_name_fails_at_startup(wrong):
    with pytest.raises(ValueError, match="erişim kapısı"):
        mg.access_required(**wrong)


@pytest.mark.parametrize(
    ("model", "module", "part"),
    [
        ("kedi", "ai-pro-kedi", None),
        ("", "ai-pro-kedi", None),
        (None, "ai-pro-kedi", None),
        (" Petri ", "petri-fantom", "aipro_petri"),
        ("fantom", "petri-fantom", "aipro_fantom"),
        ("köpek", None, None),
    ],
)
def test_ai_pro_module_and_part_follow_the_target(app, monkeypatch, model, module, part):
    assert ai_pro_target(model) == (module, part)
    if model is None:
        return
    lock(monkeypatch, person({"ai-pro-kedi": "none"}, parts={"petri-fantom": []}))
    r = _send(app, "/pro", params={"model": model})
    if module is None:  # tanınmayan hedefi uç kendisi reddeder, kapı karışmaz
        assert r.status_code == 200
        return
    detail = r.json()["detail"]
    assert r.status_code == 402 and (detail["module"], detail["part"]) == (module, part) and app.state.work == 0


def test_ai_pro_table_covers_every_real_target_model():
    from pemf_backend.ai.ai_pro_target import SAGLAYICILAR, VARSAYILAN_MODEL

    assert set(AI_PRO_TARGETS) == set(SAGLAYICILAR) and AI_PRO_TARGETS[VARSAYILAN_MODEL] == ai_pro_target("")
    assert all(part is None or PARTS[part] == module for module, part in AI_PRO_TARGETS.values())


def test_async_endpoint_decides_outside_the_event_loop(app, monkeypatch):
    """Karar dosya okuyabilir ve imza doğrular; olay döngüsünde koşarsa ACİL DURDUR bekler."""
    where = []

    def _snapshot(request):
        try:
            asyncio.get_running_loop()
            where.append("döngü")
        except RuntimeError:
            where.append("iş parçacığı")
        return person(permissions=())

    lock(monkeypatch, NOBODY)
    monkeypatch.setattr(access_store, "snapshot", _snapshot)
    codes = [_send(app, p).status_code for p in ("/seans", "/yara")]
    assert codes == [403, 403] and where == ["iş parçacığı"] * 2


def test_denied_person_is_read_again_and_allowed_one_is_not(app, monkeypatch):
    again = []
    monkeypatch.setattr(access_store, "recheck", again.append)
    lock(monkeypatch, person())
    assert _send(app).status_code == 200 and again == []
    lock(monkeypatch, person({"yara": "none"}))
    assert _send(app).status_code == 402 and len(again) == 1


# ── kararsız durumlar: yanlış kilitlemek yanlış açmaktan kötü ──
@pytest.mark.parametrize("broken", ["snapshot", "recheck"])
def test_broken_source_leaves_it_open_and_says_so(app, monkeypatch, caplog, broken):
    lock(monkeypatch, person({"yara": "none"}))

    def boom(request):
        raise OSError("mühür açılmadı")

    monkeypatch.setattr(access_store, broken, boom)
    assert _send(app).status_code == 200
    (record,) = [r for r in caplog.records if r.name == mg.__name__]
    assert record.levelname == "ERROR" and "mühür açılmadı" in str(record.exc_info[1])


@pytest.mark.parametrize("request_", [None, Request({"type": "http", "path": "/x", "headers": [], "server": ("a", 1)})])
def test_endpoint_without_its_gate_stays_open_and_says_so(monkeypatch, caplog, request_):
    asked = lock(monkeypatch, NOBODY)
    mg.check(request_)
    assert asked == [] and [r.levelname for r in caplog.records if r.name == mg.__name__] == ["ERROR"]


# ── ret kaydı ──
def test_each_denial_is_recorded_once_a_minute(app, monkeypatch):
    written, clock = [], [1000.0]
    monkeypatch.setattr(audit_log, "kimlikli_yaz", lambda request, action, **k: written.append((action, k)))
    monkeypatch.setattr(mg, "time", SimpleNamespace(monotonic=lambda: clock[0]))
    lock(monkeypatch, person({"yara": "none"}, permissions=[p for p in ALL if p != "aipro.start"]))
    for _ in range(3):
        assert _send(app).status_code == 402
    assert written == [
        (
            "authz.denied",
            {
                "scope": "/yara",
                "outcome": "denied",
                "detail": {
                    "code": "module_not_licensed",
                    "reason": "clinic_not_licensed",
                    "module": "yara",
                    "part": "cell_scratch",
                    "permission": "analysis.run",
                    "person": "kisi-1",
                },
            },
        )
    ]
    _send(app, "/pro")  # başka ret ayrı kaydedilir
    clock[0] += 59.9
    _send(app)
    assert [k["scope"] for _, k in written] == ["/yara", "/pro"]
    clock[0] += 0.1
    _send(app)
    assert [k["scope"] for _, k in written] == ["/yara", "/pro", "/yara"]


# ── arayüzün okuduğu özet ──
def test_summary_says_nothing_is_locked_while_off(monkeypatch):
    empty = mg.summary(None)
    assert empty["lock"] == "off" and (empty["locks"], empty["part_locks"], empty["denied"], empty["modules"]) == (
        {},
        {},
        [],
        [],
    )
    assert mg.summary(person({"yara": "none"})) == empty
    lock(monkeypatch, NOBODY)
    assert mg.summary(None) == empty == mg.summary(replace(person({"yara": "none"}), lock_off=True))


def test_summary_uses_the_same_decision_as_the_gate(monkeypatch):
    who = person(
        {"yara": "none", "simulasyon": ("open", "2020-01-01")},
        parts={"klinik-goruntu": ["thermal"]},
        permissions=[p for p in ALL if p not in ("record.delete", "aipro.start")],
    )
    lock(monkeypatch, who)
    out = mg.summary(who)
    assert (out["lock"], out["signed_in"], out["source"], out["as_of"]) == ("on", True, "online", str(TODAY))
    assert {m: v["reason"] for m, v in out["locks"].items()} == {"yara": "clinic_not_licensed", "simulasyon": "expired"}
    assert {p: v["code"] for p, v in out["part_locks"].items()} == {
        "reticulocytes": "part_not_licensed",
        "cat_organ": "part_not_licensed",
        "segmentation": "part_not_licensed",
        "cell_scratch": "module_not_licensed",
    }
    assert out["denied"] == ["record.delete", "aipro.start"]
    assert out["enabled_modules"] == [m for m in MODULES if m not in ("yara", "simulasyon")]
    # Günler önce "açık" okunmuş satır ekrana da bugünkü hâliyle gider.
    assert {r["code"]: r["state"] for r in out["modules"]}["simulasyon"] == "expired"


def test_summary_for_someone_not_signed_in(monkeypatch):
    lock(monkeypatch, NOBODY)
    out = mg.summary(NOBODY)
    assert set(out["locks"]) == set(MODULES) - OPEN_TO_ALL and "seans" not in out["locks"]
    assert {v["code"] for v in (*out["locks"].values(), *out["part_locks"].values())} == {"sign_in_required"}
    assert out["denied"] == [p for p in PERMISSIONS if p != "session.start"]
    assert (out["modules"], out["enabled_modules"], out["signed_in"]) == ([], [], False)


def test_summary_keeps_database_fields_as_they_are(monkeypatch):
    who = person(catalog={"modules": []}, role_name={"tr": "Veteriner", "en": "Veterinarian"})
    lock(monkeypatch, who)
    out = mg.summary(who)
    assert {k: out[k] for k in ("catalog", "role_name", "clinic", "user_id")} == {
        k: who.access[k] for k in ("catalog", "role_name", "clinic", "user_id")
    }
    assert "lock" in access() and out["lock"] == "on"  # veri tabanının düğmesi ekranın alanını ezmez
