# -*- coding: utf-8 -*-
"""DS-04 (2.4.4 · INC-D-84 / K-d28, K-d40 PLT-6, INC-D-74 MET-4, INC-D-83 PUI-5) — sunucunun durdurma / kilit uyarıları arayüzle
AYNI dili konuşur.

KUSUR: aynı olay için ekranda üç ayrı söz vardı. Arayüz "Cihaz şu bobinlerin durduğunu bildirmedi" / "ACİL DURDUR KİLİTLİ" derken
sunucunun zil ve telefon iletisi "donanım STOP'u DOĞRULANAMADI" / "ACİL DURDUR mandalı kuruldu" / "STM32 watchdog zaman aşımı"
(EN "could NOT be VERIFIED", "LATCHED", "watchdog timed out") diyordu. Bir de geri yükleme iletisi ekranda olmayan bir eylem
("yenileyin") istiyor, 2 dk haberi Türkçede seansın BAŞLAMASINA 2 dk varmış gibi okunuyordu.
SÖZLEŞME: söz arayüz kataloğundan okunur (arayüz değişirse bu kapı kırmızı olur). Anlam yumuşamaz: "HÂLÂ ÇALIŞIYOR olabilir" ve
"ACİL DURDUR'a basın" yerinde kalır.
"""

from __future__ import annotations

import json
import re

import pytest
from pemf_backend.common import translate as ceviri

import pemf_testkit

UI = pemf_testkit.kok() / "frontend" / "ui" / "src" / "i18n"
SERVER = pemf_testkit.kok() / "backend" / "server" / "src" / "pemf_backend" / "i18n"
LANGS = ("tr", "en")
LOCK_KEYS = (
    "bildirim.kapanisMandal",
    "bildirim.kapanisMandalTeyitsiz",
    "bildirim.kaynak.sifirHz",
    "bildirim.mandalStmKopma",
    "bildirim.mandalStmWatchdog",
    "estop.mandalMesaji",
    "estop.yazimYazilamadi",
)
UNCONFIRMED = {
    "bildirim.kapanisMandalTeyitsiz": {},
    "bildirim.stopDogrulanamadiEk": {},
    "bildirim.teyitsizStop": {"kaynak": "X", "bobinler": "2, 5"},
    "seans.hata.stopDogrulanamadi": {"neden": "X"},
    "seans.uyari.stopDogrulanamadi": {"bobinler": "2, 5"},
}


def _ui(lang: str, ns: str, key: str) -> str:
    node = json.loads((UI / lang / f"{ns}.json").read_text(encoding="utf-8"))
    for part in key.split("."):
        node = node[part]
    return node


def _raw(lang: str, key: str) -> str:
    node = json.loads((SERVER / f"{lang}.json").read_text(encoding="utf-8"))
    for part in key.split("."):
        node = node[part]
    return node


def _leaves(node, prefix=""):
    for k, v in node.items():
        yield from _leaves(v, f"{prefix}{k}.") if isinstance(v, dict) else [(prefix + k, v)]


@pytest.mark.parametrize("lang", LANGS)
def test_no_server_text_says_latch_for_the_emergency_stop(lang):
    """Bütün katalog: "mandal" / "latch" yok. Tek istisna ESP'nin DC-koruma latch'i (başka düzenek, ACİL DURDUR değil)."""
    catalogue = dict(_leaves(json.loads((SERVER / f"{lang}.json").read_text(encoding="utf-8"))))
    assert len(catalogue) > 500, "katalog okunmadı"
    word = re.compile(r"mandal|latch", re.I)
    assert [k for k, v in catalogue.items() if word.search(v)] == ["donanim.uyari.fazSenkron"]


@pytest.mark.parametrize("key", LOCK_KEYS)
def test_lock_texts_use_the_word_of_the_ui(key):
    assert re.search(r"kilit|kilid|KİLİT", _raw("tr", key)), _raw("tr", key)
    assert re.search(r"\block(ed)?\b", _raw("en", key), re.I), _raw("en", key)


@pytest.mark.parametrize("lang", LANGS)
def test_start_refusal_opens_with_the_headline_of_the_ui_banner(lang):
    headline = _ui(lang, "guvenlik", "mandal.baslik").split(" — ")[0]
    assert headline in ("ACİL DURDUR KİLİTLİ", "EMERGENCY STOP LOCKED")
    assert ceviri.t("estop.mandalMesaji", dil=lang).startswith(headline + " — ")
    assert f"'{_ui(lang, 'guvenlik', 'mandal.sifirla')}'" in ceviri.t("estop.mandalMesaji", dil=lang)


@pytest.mark.parametrize("lang", LANGS)
def test_session_stop_warning_is_the_same_sentence_as_in_the_ui(lang):
    ui = _ui(lang, "seans", "denetim.stopDogrulanamadi")
    assert "{{liste}}" in ui
    assert ceviri.t("seans.uyari.stopDogrulanamadi", dil=lang, bobinler="1, 2") == ui.replace("{{liste}}", "1, 2")


@pytest.mark.parametrize("key", sorted(UNCONFIRMED))
def test_unconfirmed_stop_is_plain_and_not_softened(key):
    tr, en = (ceviri.t(key, dil=d, **UNCONFIRMED[key]) for d in LANGS)
    assert "durduğunu bildirmedi" in tr and "HÂLÂ ÇALIŞIYOR olabilir" in tr, tr
    assert "did not report that" in en and "MAY STILL BE RUNNING" in en, en
    assert not re.search(r"DOĞRULANAMADI|doğrulanamadı|STOP'u|bobin\(ler\)", tr), tr
    assert not re.search(r"VERIFIED|verified|hardware STOP|coil\(s\)", en), en


@pytest.mark.parametrize(
    "key", ["bildirim.teyitsizStop", "seans.hata.stopDogrulanamadi", "seans.uyari.stopDogrulanamadi"]
)
def test_unconfirmed_stop_still_asks_for_the_emergency_stop(key):
    assert "ACİL DURDUR'a basın" in ceviri.t(key, dil="tr", **UNCONFIRMED[key])
    assert "Press EMERGENCY STOP" in ceviri.t(key, dil="en", **UNCONFIRMED[key])


@pytest.mark.parametrize(
    "key", ["bildirim.mandalStmWatchdog", "bildirim.stmWatchdogSeansDurdu", "bildirim.stmWatchdogSeanssiz"]
)
def test_board_watchdog_is_explained_like_in_the_ui_banner(key):
    for lang, phrase in (
        ("tr", "cihaz kartı bilgisayardan sinyal alamadı"),
        ("en", "the device board stopped getting a signal"),
    ):
        assert phrase in _ui(lang, "guvenlik", "mandal.neden.watchdog")
        text = ceviri.t(key, dil=lang)
        assert (
            phrase in text.replace("Cihaz", "cihaz").replace("The device", "the device") and "watchdog" not in text
        ), text


def test_board_watchdog_lock_names_the_sleep_setting():
    """Bant "uyku ayarını kontrol edin" diyor; aynı olayın zili de eylemi söyler (PLT-6)."""
    assert "uyku ayar" in ceviri.t("bildirim.mandalStmWatchdog", dil="tr")
    assert "sleep setting" in ceviri.t("bildirim.mandalStmWatchdog", dil="en")


def test_two_minute_notice_is_about_the_end_of_the_session():
    assert "Seansın bitmesine 2 dk kaldı" in ceviri.t("bildirim.seansIkiDakika", dil="tr")
    assert "2 min left" in ceviri.t("bildirim.seansIkiDakika", dil="en")


def test_restore_message_does_not_ask_for_a_button_that_does_not_exist():
    tr, en = (ceviri.t("yedek.hata.geriYuklemeSuruyor", dil=d) for d in LANGS)
    assert "yenile" not in tr and "yeniden açın" in tr, tr
    assert "refresh" not in en and "open History › Sessions again" in en, en


def test_unconfirmed_stop_notice_lists_the_coils_without_brackets(monkeypatch):
    from pemf_backend.api import api_server

    sent = []
    monkeypatch.setattr(
        api_server, "_bildir", lambda make, level, meta=None: sent.append((make("tr"), make("en"), level))
    )
    api_server._bildir_teyitsiz_stop([5, 2], "X")
    tr, en, level = sent[0]
    assert level == "error" and "bildirmedi: 2, 5 —" in tr and "stopped: 2, 5 —" in en, sent
