# -*- coding: utf-8 -*-
"""2.4.4: ekrana çıkan sunucu iletisi yalnız gerçek bilgiyi ve gerçekten var olan düğmeyi söyler; kısa süreli kilit / yavaş disk "yok" sayılmaz.

BG69 ölçü bilinmiyorsa "? × ? mm" yazılmaz · BG29 örnek modülün hata KODU yerine neden · BG46 bilinmeyen sayfa adresi uygulamaya döner ·
DS-13 kabin hazırlanmamışken ekranda olmayan "İşaretleri denetle" anılmaz, yara modeli ısıtması ücretli analiz sayılmaz · DS-14 bir anlık kilitte
şablonlar 503 vermez, yavaş diskte eşleştirme kodu kaybolmaz (yenilenen kodun ESKİSİ gösterilmez)."""

from __future__ import annotations

import asyncio
import threading
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pemf_backend.common import translate as ceviri

LANGS = ["tr", "en"]


# ── BG69 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
@pytest.mark.parametrize("lang", LANGS)
@pytest.mark.parametrize("size", [None, {}, {"uzun_mm": 90.0}, {"kisa_mm": 50.0, "uzun_mm": None}])
def test_unknown_plate_size_is_not_written_as_question_marks(size, lang):
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef

    plan = ai_pro_hedef.plaka_engel_plani({"hata": "plate_geometry", "plaka_geometri": size})
    assert plan["engel"] == "plakaUyumsuz"
    text = ai_pro_hedef.odak_engel_metni(plan, dil=lang)
    assert text == ceviri.t("ai.pemf.canliUyari.plakaGeometriOlcusuz", dil=lang)
    assert "?" not in text and "mm" not in text


def test_known_plate_size_is_still_written():
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef

    plan = ai_pro_hedef.plaka_engel_plani(
        {"hata": "plate_geometry", "plaka_geometri": {"uzun_mm": 90.4, "kisa_mm": 50.0}}
    )
    assert "90 × 50 mm" in ai_pro_hedef.odak_engel_metni(plan, dil="tr")


# ── BG29 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
KNOWN = "bagliDegil baglantiKoptu kartBulunamadi kartYanitsiz yanitYok kartSinirDisi ayarYok yuklenemedi:ImportError".split()


@pytest.mark.parametrize("lang", LANGS)
@pytest.mark.parametrize("kind", ["baglanamadi", "surucuHatasi"])
def test_module_board_errors_are_words_not_codes(kind, lang):
    from pemf_backend.api import module_router as modul_router
    from pemf_backend.modules.module_registry import ModulHatasi

    token = ceviri.istek_dili_var.set(lang)
    try:
        said = {c: modul_router._hata(ModulHatasi(kind, c)).detail for c in KNOWN}
        own = modul_router._hata(ModulHatasi(kind, "benimKodum")).detail["alan"]
        empty = modul_router._hata(ModulHatasi(kind, "")).detail["alan"]
        limit = modul_router._hata(ModulHatasi("ayarSinirDisi", "duty")).detail
    finally:
        ceviri.istek_dili_var.reset(token)
    for code, detail in said.items():
        assert detail["kod"] == kind and code not in detail["alan"] and " " in detail["alan"], (code, detail)
    assert len({d["alan"] for d in said.values()}) == len(KNOWN) - 1, "yanitYok ile kartYanitsiz dışında her neden ayrı"
    assert own == ceviri.t("modulHatasi.surucuNedeni.diger", dil=lang, kod="benimKodum") and "benimKodum" in own
    assert empty.endswith("?")
    assert limit == {"kod": "ayarSinirDisi", "alan": "duty"}, "alan ADI taşıyan hata çevrilmez"


def test_every_code_of_the_sample_module_has_words():
    """Örnek modül yeni bir kod kazanırsa burada görülür (geliştirici onu örnek alır)."""
    import re

    from pemf_backend.api import module_router as modul_router

    from pemf_testkit import kok

    folder = kok() / "backend" / "server" / "modules" / "ornek"
    text = (folder / "surucu.py").read_text(encoding="utf-8") + (folder / "fake_board.py").read_text(encoding="utf-8")
    codes = set(re.findall(r'SurucuHatasi\("(\w+)"\)|"hata": "(\w+)"', text))
    codes = {a or b for a, b in codes} - {"bilinmeyen"}
    assert len(codes) >= 6
    other = ceviri.t("modulHatasi.surucuNedeni.diger", kod="")
    assert not [c for c in codes if modul_router.surucu_nedeni(c).startswith(other)]


# ── BG46 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
@pytest.fixture
def site(tmp_path):
    from pemf_backend.api.api_server import UygulamaKoku

    (tmp_path / "index.html").write_text("<html>uygulama</html>", encoding="utf-8")
    app = FastAPI()
    app.get("/api/var")(lambda: {"ok": 1})
    app.mount("/", UygulamaKoku(directory=str(tmp_path), html=True))
    return TestClient(app, follow_redirects=False)


PAGE = {"Accept": "text/html,application/xhtml+xml,*/*;q=0.8"}


@pytest.mark.parametrize("path", ["/control", "/sensors", "/kpi", "/simulator", "/a/b/c"])
def test_typing_an_unknown_page_address_returns_to_the_app(site, path):
    r = site.get(path, headers=PAGE)
    assert (r.status_code, r.headers["location"], r.headers["cache-control"]) == (302, "/", "no-store")
    assert "uygulama" in site.get("/", headers=PAGE).text


@pytest.mark.parametrize(
    "path,headers",
    [("/control", {"Accept": "application/json"}), ("/control", {"Accept": "*/*"})]
    + [(p, PAGE) for p in ("/api/yok", "/api", "/ws/yok", "/_expo/yok.js", "/favicon.ico")],
)
def test_programs_and_missing_files_still_get_not_found(site, path, headers):
    assert site.get(path, headers=headers).status_code == 404


def test_other_static_errors_are_not_turned_into_a_redirect(site):
    assert site.post("/control", headers=PAGE).status_code == 405


def test_the_app_root_uses_it():
    from pemf_backend.api import api_server

    from pemf_testkit import cross as capraz

    capraz.atla_yoksa("frontend/ui/dist/index.html")
    root = next(r for r in api_server.app.routes if getattr(r, "name", "") == "frontend")
    assert type(root.app) is api_server.UygulamaKoku


# ── DS-13 ────────────────────────────────────────────────────────────────────────────────────────────────────────────
@pytest.mark.parametrize("lang,button", [("tr", "İşaretleri denetle"), ("en", "Check markers")])
@pytest.mark.parametrize("reason", ["yetersiz", "kamera_yeri", "isaret_yok", "aday", None])
def test_without_a_cabin_setup_no_missing_button_is_named(monkeypatch, reason, lang, button):
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef
    from pemf_backend.cabin import cabin_calibration as kk
    from pemf_backend.cabin import cabin_marker_pos as kik

    monkeypatch.setattr(kik, "_son", {"neden": reason} if reason else {})
    monkeypatch.setattr(kk._sd(), "yukle", lambda kok: (None, None))
    token = ceviri.istek_dili_var.set(lang)
    try:
        lock = ai_pro_hedef.kapi_metni("kalibrasyon_yok")
        card = kk.durum_ozeti()["hataMetni"]
    finally:
        ceviri.istek_dili_var.reset(token)
    assert lock == card, "kilit ile kart ayrı şey söylüyor"
    assert lock.startswith(ceviri.t("ai.pemf.kapi.kalibrasyonYok", dil=lang)) and button not in lock
    more = {"isaret_yok": "neden.isaretYok", "aday": "neden.aday", "yetersiz": "neden.yetersizHazirlikta"}.get(reason)
    assert lock.endswith(ceviri.t(f"ai.kalibrasyon.isaret.{more}", dil=lang)) if more else lock.count("'") == 2


def test_the_button_is_still_named_once_the_cabin_is_set_up():
    from pemf_backend.cabin import cabin_marker_pos as kik

    assert "'İşaretleri denetle'" in kik.eylem_metni("yetersiz")


def test_warming_the_wound_model_is_not_a_paid_analysis():
    from pemf_backend.security import token as jeton

    assert jeton._islem_turu("/api/ai/vision/scratch/isit") is None
    assert jeton._islem_turu("/api/ai/vision/scratch") is not None


# ── DS-14 ────────────────────────────────────────────────────────────────────────────────────────────────────────────
def test_a_moments_lock_on_the_presets_file_is_retried(tmp_path, monkeypatch):
    from pemf_backend.api import session_plan_router as m

    file = tmp_path / m.DOSYA_ADI
    file.write_text('{"surum": 1, "sablonlar": []}', encoding="utf-8")
    monkeypatch.setattr(m, "_dosya", lambda: file)
    real, tries, waits = Path.read_bytes, [], []

    def locked_twice(self):
        tries.append(1)
        if len(tries) <= 2:
            raise PermissionError(13, "paylaşım ihlali")
        return real(self)

    monkeypatch.setattr(Path, "read_bytes", locked_twice)
    monkeypatch.setattr(m.time, "sleep", waits.append)
    assert m._oku() == [] and len(tries) == 3 and waits.count(m._OKU_BEKLE_SN) == 2


def test_the_retry_gives_up_quickly():
    from pemf_backend.api import session_plan_router as m

    assert 0.2 <= (m._OKU_DENEME - 1) * m._OKU_BEKLE_SN <= 0.5


@pytest.fixture
def code(monkeypatch, tmp_path):
    from pemf_backend.api import system_router
    from pemf_backend.common import path_utils

    monkeypatch.setattr(path_utils, "get_app_data_directory", lambda: tmp_path)
    monkeypatch.setattr(system_router, "_eslesme_ucusta", None)
    monkeypatch.setattr(system_router, "_eslesme_son", (-1, None))
    slow = threading.Event()
    real = path_utils.get_pairing_code

    def read():
        if slow.is_set():
            hold.wait(10)
        return real()

    hold = threading.Event()
    monkeypatch.setattr(path_utils, "get_pairing_code", read)

    def ask(limit=5.0):
        return asyncio.run(system_router._eslesme_kodu_dongu_disi(limit))

    yield ask, slow, hold, path_utils
    hold.set()
    flying = system_router._eslesme_ucusta
    if flying is not None:
        flying.result(timeout=10)


def test_a_slow_disk_keeps_the_last_code_on_screen(code):
    ask, slow, _hold, _paths = code
    first = ask()
    assert first and len(first) == 8
    slow.set()
    assert ask(0.05) == first and ask(0.05) == first


def test_a_replaced_code_is_never_shown_from_memory(code):
    ask, slow, hold, paths = code
    assert ask()
    slow.set()
    assert ask(0.05)
    paths.eslestirme_kodunu_yaz("ABCD2345")
    assert ask(0.05) is None, "harcanmış kod gösterildi"
    hold.set()
    assert ask() == "ABCD2345"
    slow.clear()
    assert ask() == "ABCD2345"


def test_without_a_first_reading_no_code_is_invented(code):
    ask, slow, _hold, _paths = code
    slow.set()
    assert ask(0.05) is None
