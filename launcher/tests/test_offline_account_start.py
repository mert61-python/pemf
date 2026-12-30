# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""2.4.5 #40 (deneme C18) — internet yokken «Çevrimdışı başlat» tanınan hesabı açar.

SAHA: «Beni hatırla» işaretlenmemişken internet kesilince program açılıyor ama internet isteyen giriş ekranında kalıyordu; cihaz
kullanılamıyordu. Hesabın eşleştirilmesi Rust'ta (`offline_account.rs`, `auth_offline_ile`), orada testli. Burada EKRANIN akışı ölçülür:
`index.html`'in GERÇEK işlevleri (`pemf_testkit.launcher_order_rig`).
"""

import json
import re

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import launcher_order_rig as d

_needs_node = pytest.mark.skipif((d.NODE is None) and not capraz.ZORUNLU, reason="node yok")

_EYE = r"""
El.prototype.focus = function () { OUT.focus = this.id; };
let ERR = null; fail = (m) => { ERR = typeof m === "string" ? m : null; }; clearErr = () => { ERR = null; };
let WEB = "", authEmail = "", persistAvailable = true; async function afterLogin() { show("s-ready"); }
const look = () => ({ screen: EKRAN, err: ERR, note: $("notice").hidden ? null : $("notice").textContent, authed, account: $("auth-box").hidden ? null : $("auth-email").textContent,
  pass: $("login-pass").value, offline: netOffline, locked: [$("btn-login").disabled, $("btn-offline-start").disabled, busy],
  asked: KAYIT.cagri.filter((c) => c === "auth_offline").length });
$("notice").hidden = true; $("auth-box").hidden = true; $("btn-offline-start").hidden = true; $("login-email").value = " vet@klinik.tr "; $("login-pass").value = "Gizli-1";
authed = false; EKRAN = "s-login"; const SENT = [];
CEVAP.auth_login = () => { throw { kod: "cevrimdisi", mesaj: "ag yok" }; };
const KNOWN = { logged_in: true, email: "vet@klinik.tr", source: "cached", offline: true, persist_available: true };
const UNKNOWN = { logged_in: false, email: "", source: "none", offline: true, persist_available: true };
const answer = (st) => { CEVAP.auth_offline = (a) => { SENT.push(a); return st; }; };
"""


def _run(scenario: str, tmp_path, lang: str = "tr") -> dict:
    h = d.ham()
    parts = [
        d.varsa_satir(h, s) for s in ("let agNotuGorunur = false;", "let prefetchTimer = null, prefetchSeen = false")
    ]
    parts += [
        d.varsa_islev(h, f"function {sig}")
        for sig in (
            "kutuyuDevral()",
            "notice(msg, onRetry)",
            "clearNotice()",
            "stopPrefetchPoll()",
            "agNotunuKaldir()",
            "agNotuYaz(msg, onRetry)",
            "duraklatilmisKartCizilebilir()",
            "setAuthUi(st)",
            "applyRememberLabel()",
            "fieldErrors(email, pass)",
            "pwGoster(ac)",
            "parolaUyarisi(pw)",
        )
    ]
    parts.append(d.fonksiyon(h, "async function doLogin()"))
    parts.append(d.atama(h, '$("btn-offline-start").onclick = async () => {'))
    return d.kos(_EYE + scenario, parts, tmp_path, dil=lang, ad="offline")


def _text(lang: str, key: str) -> str:
    js = d.KATALOG.read_text(encoding="utf-8")
    return json.loads(re.search(r"=\s*(\{.*\});?\s*$", js, re.S).group(1))[lang][key]


@_needs_node
def test_KRITIK_40_known_account_opens_and_password_leaves_the_page(tmp_path):
    out = _run(
        """
  answer(KNOWN); await doLogin(); OUT.failed = look(); OUT.shown = !$("btn-offline-start").hidden;
  await $("btn-offline-start").onclick(); OUT.open = look(); OUT.sent = SENT;
""",
        tmp_path,
    )
    assert out["shown"] is True and out["failed"]["pass"] == "Gizli-1", (
        f"C18: şifre çevrimdışı başlatmadan önce silindi: {out}"
    )
    assert out["sent"] == [{"email": "vet@klinik.tr", "password": "Gizli-1"}], out["sent"]
    seen = out["open"]
    assert seen["screen"] == "s-ready" and seen["authed"] is True and seen["account"] == "vet@klinik.tr", seen
    assert seen["pass"] == "" and seen["err"] is None and seen["offline"] is True, seen
    assert seen["note"] == _text("tr", "offlineReady") and seen["locked"] == [False, False, False], seen


@_needs_node
@pytest.mark.parametrize("lang", ["tr", "en"])
def test_KRITIK_40_unknown_account_stays_on_login_and_says_what_to_do(tmp_path, lang):
    out = _run(
        """
  answer(UNKNOWN); await $("btn-offline-start").onclick(); OUT.unknown = look();
  $("login-pass").value = ""; await $("btn-offline-start").onclick(); OUT.empty = look();
""",
        tmp_path,
        lang,
    )
    seen = out["unknown"]
    assert seen["screen"] == "s-login" and seen["authed"] is False, seen
    assert seen["err"] == _text(lang, "offlineUnknownAccount") and out["focus"] == "login-pass", seen
    assert seen["pass"] == "Gizli-1" and seen["locked"] == [False, False, False], seen
    # İletinin söylediği yol: şifre boşken hesapsız açılır (cihaz kilitlenmez), hesap sorulmaz.
    assert out["empty"]["screen"] == "s-ready" and out["empty"]["authed"] is False and out["empty"]["asked"] == 1, out


@_needs_node
def test_KRITIK_40_no_answer_does_not_lock_the_device_and_second_click_waits(tmp_path):
    out = _run(
        """
  CEVAP.auth_offline = "ertele"; const first = $("btn-offline-start").onclick(); await bekle(); OUT.waiting = look();
  await $("btn-offline-start").onclick(); await doLogin(); OUT.again = look(); OUT.logins = KAYIT.cagri.filter((c) => c === "auth_login").length;
  reddet("auth_offline", new Error("command not found")); await first; OUT.after = look();
  EKRAN = "s-login"; envCache = { already_installed: false }; await $("btn-offline-start").onclick(); OUT.notInstalled = look();
""",
        tmp_path,
    )
    assert out["waiting"]["locked"] == [True, True, True] and out["waiting"]["screen"] == "s-login", out["waiting"]
    assert out["again"]["asked"] == 1 and out["logins"] == 0, "yanıt beklenirken ikinci istek gitti"
    seen = out["after"]
    assert seen["screen"] == "s-ready" and seen["authed"] is False and seen["locked"] == [False, False, False], seen
    assert out["notInstalled"]["screen"] == "s-login" and out["notInstalled"]["asked"] == 1, out["notInstalled"]
