# Author: mertaygn, cglrgrkn
"""2.4.5 · Y821–Y823 — modül kilidinin sunucu kapısı (`security/module_gate.py`): üç hâl, dört neden, kararsız durumlar."""

import builtins
import json
import logging
import re
import socket

import pytest
from fastapi import Depends, FastAPI, HTTPException, UploadFile
from fastapi.testclient import TestClient
from pemf_backend.security import module_gate as mg
from pemf_backend.security.module_gate import Hak

from pemf_testkit import kok

_KATALOG = kok() / "backend" / "server" / "src" / "pemf_backend" / "i18n"


@pytest.fixture
def tak(monkeypatch):
    """Kipi ve sahte kaynağı takar; test bitince ikisi de eski hâline döner."""

    def _tak(kip, kaynak):
        monkeypatch.setattr(mg, "KIP", kip)
        monkeypatch.setattr(mg, "_kaynak", None)  # kaynak_tak'ın yazdığını test sonunda geri alır
        mg.kaynak_tak(kaynak)

    return _tak


@pytest.fixture
def uygulama():
    """Kapının iki biçimi: bağımlılık (dosya alan uç) ve işlev içi çağrı (durdurma ayrımı olan uç)."""
    app = FastAPI()
    app.state.is_yapildi = 0

    @app.post("/yara", dependencies=[Depends(mg.modul_kapisi("yara"))])
    async def yara(image: UploadFile):
        app.state.is_yapildi += 1
        return {"ok": True}

    return app


def _yolla(uygulama, dil="tr"):
    return TestClient(uygulama, raise_server_exceptions=False).post(
        "/yara", files={"image": b"x"}, headers={"X-PEMF-Dil": dil}
    )


# ── üç hâl ──
def test_ships_off_and_first_line_returns(monkeypatch, tak, uygulama, caplog):
    """2.4.5'in hâli: kaynak takılı olsa bile okunmaz; ağ isteği 0, dosya 0, günlük 0."""
    assert mg.KIP == "kapali" and mg._kaynak is None
    okundu, dokunulan = [], []
    tak("kapali", lambda istek: okundu.append(istek) or {"yara": Hak("none")})
    monkeypatch.setattr(builtins, "open", lambda *a, **k: dokunulan.append(("dosya", a)))
    monkeypatch.setattr(socket.socket, "connect", lambda *a, **k: dokunulan.append(("ağ", a)))
    with caplog.at_level(logging.DEBUG, logger=mg.__name__):
        kararlar = [mg.modul_engeli(m, None) for m in mg.MODULLER]
    monkeypatch.undo()
    assert kararlar == [None] * len(mg.MODULLER) and okundu == [] and dokunulan == [] and caplog.records == []
    assert _yolla(uygulama).status_code == 200


def test_environment_cannot_switch_it_on(monkeypatch):
    """Kip kod sabitidir: ortamdaki hiçbir ad modülün kaynağında geçmez."""
    metin = (kok() / "backend/server/src/pemf_backend/security/module_gate.py").read_text(encoding="utf-8")
    assert "environ" not in metin and "getenv" not in metin and 'KIP = "kapali"\n' in metin


def test_record_only_logs_and_lets_through(tak, uygulama, caplog):
    tak("yalniz_kaydet", lambda istek: {"yara": Hak("expired", "2026-01-01")})
    with caplog.at_level(logging.INFO, logger=mg.__name__):
        assert _yolla(uygulama).status_code == 200
    assert [r.getMessage() for r in caplog.records] == [
        "Modül kilidi (yalnız kayıt): yara reddedilirdi, neden suresi_bitti"
    ]


# ── dört neden ──
@pytest.mark.parametrize(
    ("hak", "kod", "neden", "bitis"),
    [
        (Hak("none"), 402, "satin_alinmadi", None),
        (Hak("closed", "2026-12-01"), 402, "satin_alinmadi", "2026-12-01"),
        (Hak("expired", "2026-10-01"), 402, "suresi_bitti", "2026-10-01"),
        (Hak("not_given", "2027-10-01"), 403, "size_verilmedi", "2027-10-01"),
        (Hak("yeni-bir-durum"), 402, "okunamadi", None),
    ],
)
def test_locked_answer(tak, uygulama, hak, kod, neden, bitis):
    tak("uygula", lambda istek: {"yara": hak, "seans": Hak("open")})
    y = _yolla(uygulama)
    bas, son = neden.split("_") if "_" in neden else (neden, "")
    metinler = json.loads((_KATALOG / "tr.json").read_text(encoding="utf-8"))["modulKilidi"]
    assert y.json()["detail"]["message"] == metinler[bas + son.capitalize()]
    assert (y.status_code, y.headers["X-PEMF-Neden"]) == (kod, neden)
    assert (
        y.json()["detail"].items()
        >= {"code": "modul_kilitli", "reason": neden, "module": "yara", "until": bitis}.items()
    )
    assert uygulama.state.is_yapildi == 0  # dosya işlenmedi


@pytest.mark.parametrize("haklar", [None, {}, {"seans": Hak("open")}], ids=["bilgi yok", "boş", "modül eksik"])
def test_unknown_is_not_called_unpaid(tak, uygulama, haklar):
    tak("uygula", lambda istek: haklar)
    assert _yolla(uygulama).json()["detail"]["reason"] == "okunamadi"
    assert mg.modul_engeli("seans", None) is None  # herkese açık olan bilgi yokken de açık


def test_no_source_plugged_in(tak, uygulama):
    tak("uygula", None)
    assert _yolla(uygulama).json()["detail"]["reason"] == "okunamadi"


def test_open_right_passes_and_source_sees_the_request(tak, uygulama):
    gorulen = []
    tak("uygula", lambda istek: gorulen.append(istek.url.path) or {"yara": Hak("open", "2027-01-01")})
    assert _yolla(uygulama).status_code == 200 and gorulen == ["/yara"] and uygulama.state.is_yapildi == 1


def test_broken_source_leaves_it_open_and_says_so(tak, uygulama, caplog):
    def bozuk(istek):
        raise OSError("mühür açılmadı")

    tak("uygula", bozuk)
    assert _yolla(uygulama).status_code == 200
    kayit = [r for r in caplog.records if r.name == mg.__name__]
    assert [r.levelname for r in kayit] == ["ERROR"] and "mühür açılmadı" in str(kayit[0].exc_info[1])


# ── AI Pro ve yanlış ad ──
@pytest.mark.parametrize(
    ("model", "modul"),
    [
        ("kedi", "ai-pro-kedi"),
        ("", "ai-pro-kedi"),
        (None, "ai-pro-kedi"),
        (" Petri ", "petri-fantom"),
        ("fantom", "petri-fantom"),
        ("köpek", None),
    ],
)
def test_ai_pro_module_follows_the_target_model(tak, model, modul):
    tak("uygula", lambda istek: {})
    assert mg.ai_pro_modulu(model) == modul
    engel = mg.modul_engeli(mg.ai_pro_modulu(model), None)
    assert (engel is None) if modul is None else (isinstance(engel, HTTPException) and engel.detail["module"] == modul)


def test_ai_pro_table_covers_every_real_target_model():
    from pemf_backend.ai.ai_pro_target import SAGLAYICILAR, VARSAYILAN_MODEL

    assert set(mg.AI_PRO_MODULU) == set(SAGLAYICILAR) and mg.AI_PRO_MODULU[VARSAYILAN_MODEL] == mg.ai_pro_modulu("")
    assert set(mg.AI_PRO_MODULU.values()) | mg.HERKESE_ACIK <= set(mg.MODULLER)


def test_wrong_short_name_fails_at_startup():
    with pytest.raises(ValueError, match="yaraa"):
        mg.modul_kapisi("yaraa")


# ── metinler ──
def test_four_texts_differ_and_never_sell():
    """`okunamadi` "almadınız" demez; hiçbir metin satın alma sözü taşımaz (telefonda da aynı metin çıkar)."""
    for dil, yasak in (
        ("tr", ("satın", "öde", "fiyat", "abonelik", "paket")),
        ("en", ("buy", "purchase", "pay", "price", "subscri", "package")),
    ):
        m = json.loads((_KATALOG / f"{dil}.json").read_text(encoding="utf-8"))["modulKilidi"]
        assert set(m) == {"satinAlinmadi", "suresiBitti", "okunamadi", "sizeVerilmedi"} and len(set(m.values())) == 4
        assert [(k, y) for k, v in m.items() for y in yasak if y in v.lower()] == []


def test_text_follows_the_request_language(tak):
    from pemf_backend.common import translate as ceviri

    tak("uygula", lambda istek: {})
    jeton = ceviri.istek_dili_var.set("en")
    try:
        ileti = mg.modul_engeli("yara", None).detail["message"]
    finally:
        ceviri.istek_dili_var.reset(jeton)
    assert ileti == json.loads((_KATALOG / "en.json").read_text(encoding="utf-8"))["modulKilidi"]["okunamadi"]


# ── aynı kısa adlar dört yerde ──
def test_short_names_are_the_same_in_database_and_screen():
    """Biri değişip öteki kalırsa satın alınmış modül sessizce `okunamadi` olur."""
    sql = (kok() / "infra/supabase/module_rights.sql").read_text(encoding="utf-8")
    blok = sql[sql.index("insert into public.modules (") : sql.index("on conflict (code) do nothing")]
    satir = re.findall(r"^  \('([\w-]+)',\s+'([^']+)',\s+'([^']+)',\s+(\d), (true|false)\)", blok, re.M)
    assert tuple(s[0] for s in satir) == mg.MODULLER and {s[0] for s in satir if s[4] == "true"} == mg.HERKESE_ACIK
    ts = (kok() / "frontend/ui/src/config/moduleCatalog.ts").read_text(encoding="utf-8")
    assert tuple(re.findall(r'"([\w-]+)"', re.search(r"MODULE_IDS = \[(.*?)\]", ts)[1])) == mg.MODULLER
    ekran = {
        dil: json.loads((kok() / f"frontend/ui/src/i18n/{dil}/module.json").read_text(encoding="utf-8"))["name"]
        for dil in ("tr", "en")
    }
    anahtar = dict(re.findall(r'"?([\w-]+)"?: t\("module\.name\.(\w+)"\)', ts))
    assert [(ekran["tr"][anahtar[s[0]]], ekran["en"][anahtar[s[0]]]) for s in satir] == [(s[1], s[2]) for s in satir]


def test_lock_reasons_are_the_same_on_screen():
    ts = (kok() / "frontend/ui/src/hooks/useModule.ts").read_text(encoding="utf-8")
    ekran = set(re.findall(r'"(\w+)"', re.search(r"LockReason = (.*?);", ts)[1]))
    assert ekran == {n for n, _k in mg._NEDENLER.values()} | {mg._OKUNAMADI[0]}
