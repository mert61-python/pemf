# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""KT1c (istem 89 · Y411) — geçmiş LİSTESİ satırında başlatma türü.

SAHİP (04-12 12:2x, Y410'a): "eklensin" — S-KT1b.2 ("geçmiş listesi başlatma türünü göstermez; yalnız seans detayı + PDF")
GEÇERSİZ. ÖLÇÜLEN (995bf7c9): `/api/history/` (`get_session_history` SQL'i) KT1b'nin seans kaydına yazdığı `baslatma_turu` /
`bobin_ayarlari` satırlarını OKUMUYORDU → liste öğesinde alan yoktu, arayüz rozet çizemezdi.

SÖZLEŞME (liste öğesi):
* ``baslatma_turu`` ∈ {``toplu``, ``bobin``, ``otomatik``, ``ai_pro``} ya da ``None``. Kontrol'ün iki Başlat'ı kayıttaki satırdan;
  Otomatik / AI Pro seansın mod adından (o yollar kayda tür YAZMAZ — KT1 [SAHİBE] 3: dokunulmaz). Eski Manuel (KT1b öncesi), eski
  "AI" ve tanınmayan değer → ``None``: rozet YOK, hata değil.
* ``bobin_ayar_araligi``: YALNIZ bobin ayarlı seansta, detay / PDF ile AYNI kaynak (`utils.bobin_ayarlari`); bozuk kayıtta ``None``
  (aralık uydurulmaz). Ham ``bobin_ayarlari`` JSON'u listede taşınmaz (detay ucu verir).

Kapı: uçtan uca GERÇEK `/api/session/start` (KT1b ortamı: gerçek HardwareController + tmp tedavi DB'si) → GERÇEK `/api/history/`;
mod / eski kayıt kolları gerçek DB yazıcılarıyla (`start_session` + `set_session_parameter`) kurulur.
"""

from __future__ import annotations

import json
import time

import pytest
from test_KT1b_iki_baslat_bobin_basina_sure_Y402 import _BOBINLER, _govde, _satirlar, ortam  # noqa: F401 (fikstür)
from utils import bobin_ayarlari as ba

_ARALIK = {"frequency": [76.0, 107.0], "duty": [20.0, 30.0], "phase": [0.0, 90.0], "duration_minutes": [1.0, 3.0]}


def _yeni_seans(o, onceki, bekle_s: float = 3.0) -> int:
    t_son = time.monotonic() + bekle_s
    while time.monotonic() < t_son:
        sid = o.api._active_session.get("db_session_id")
        if sid and sid != onceki:
            return sid
        time.sleep(0.02)
    raise AssertionError("seans DB satırı açılmadı")


def _liste(o, **sorgu) -> dict:
    r = o.c.get("/api/history/", params={"limit": 50, **sorgu})
    assert r.status_code == 200, r.text[:300]
    return {s["id"]: s for s in r.json()}


def _kayit(db, mod: str, **parametreler) -> int:
    sid = db.start_session(treatment_mode=mod, patient_name="Pamuk")
    for ad, deger in parametreler.items():
        assert db.set_session_parameter(sid, ad, deger, "")
    return sid


# ── KRİTİK: Kontrol'ün iki Başlat'ı listede ayrı görünür (KT1b'nin yazdığı alan) ─────────────────────────────────────────


def test_KRITIK_liste_bobin_ayarli_ve_toplu_seans_TUR_ve_bobin_ARALIGI_uctan_uca(ortam):  # noqa: F811
    o = ortam
    b1, b2, b3 = _BOBINLER[:3]
    r = o.c.post(
        "/api/session/start", json=_govde([b1, b2, b3], _satirlar({b1: 1, b2: 2, b3: 3}), baslatma_turu="bobin")
    )
    assert r.status_code == 200, r.text[:300]
    sid_bobin = _yeni_seans(o, None)
    assert o.c.post("/api/session/stop").status_code == 200
    r = o.c.post("/api/session/start", json=_govde([b1, b2], None, duration_minutes=4, baslatma_turu="toplu"))
    assert r.status_code == 200, r.text[:300]
    sid_toplu = _yeni_seans(o, sid_bobin)
    assert o.c.post("/api/session/stop").status_code == 200

    liste = _liste(o)
    bobin, toplu = liste[sid_bobin], liste[sid_toplu]
    assert bobin["baslatma_turu"] == "bobin"
    assert bobin["bobin_ayar_araligi"] == _ARALIK
    assert toplu["baslatma_turu"] == "toplu"
    assert toplu["bobin_ayar_araligi"] is None, "toplu seansta değer aralığı ipucu YOK (tek değer zaten satırda)"
    assert "bobin_ayarlari" not in bobin and "bobin_ayarlari" not in toplu, "ham JSON listede taşınmaz"
    # Detay ucu ile AYNI aralık (tek kaynak).
    d = o.c.get(f"/api/history/{sid_bobin}/details").json()["session"]
    assert d["bobin_ayar_araligi"] == bobin["bobin_ayar_araligi"]


def test_KRITIK_Otomatik_ve_AI_Pro_mod_adindan_ESKI_kayitta_rozet_YOK(ortam):  # noqa: F811
    o = ortam
    oto = _kayit(o.db, "Otomatik")
    ai_pro = _kayit(o.db, "AI Pro · Gemini · Böbrek")
    eski_manuel = _kayit(o.db, "Manuel")
    eski_ai = _kayit(o.db, "AI")
    tanimsiz = _kayit(o.db, "Manuel", baslatma_turu="hepsi")
    liste = _liste(o)
    assert liste[oto]["baslatma_turu"] == "otomatik"
    assert liste[ai_pro]["baslatma_turu"] == "ai_pro"
    for sid in (eski_manuel, eski_ai, tanimsiz):
        assert liste[sid]["baslatma_turu"] is None, (
            f"eski / tanınmayan kayıtta rozet uydurulmaz ({liste[sid]['treatment_mode']})"
        )
    for sid in (oto, ai_pro, eski_manuel, eski_ai, tanimsiz):
        assert liste[sid]["bobin_ayar_araligi"] is None
        assert "bobin_ayarlari" not in liste[sid]


def test_KARSIT_bozuk_bobin_kaydi_TUR_kalir_ARALIK_uydurulmaz(ortam):  # noqa: F811
    o = ortam
    sid = _kayit(o.db, "Manuel", baslatma_turu="bobin", bobin_ayarlari="{bozuk")
    oge = _liste(o)[sid]
    assert (oge["baslatma_turu"], oge["bobin_ayar_araligi"]) == ("bobin", None)


def test_KARSIT_toplu_kayittaki_tur_mod_adini_EZER_bobin_ayari_toplu_seansta_aralik_vermez(ortam):  # noqa: F811
    o = ortam
    satirlar = [
        {"coil_id": 1, "frequency": 63.0, "duty": 20.0, "phase": 0.0, "duration_minutes": 1},
        {"coil_id": 2, "frequency": 147.0, "duty": 50.0, "phase": 300.0, "duration_minutes": 5},
    ]
    sid = _kayit(o.db, "Manuel", baslatma_turu="toplu", bobin_ayarlari=ba.json_yaz(satirlar))
    oge = _liste(o)[sid]
    assert (oge["baslatma_turu"], oge["bobin_ayar_araligi"]) == ("toplu", None)


def test_yeni_JOIN_satir_cogaltmaz_sayfalama_BOZULMAZ(ortam):  # noqa: F811
    o = ortam
    satir = ba.json_yaz([{"coil_id": 1, "frequency": 63.0, "duty": 20.0, "phase": 0.0, "duration_minutes": 1}])
    kimlikler = [
        _kayit(o.db, "Manuel", baslatma_turu="bobin", bobin_ayarlari=satir),
        _kayit(o.db, "Otomatik"),
        _kayit(o.db, "Manuel", baslatma_turu="toplu", bobin_ayarlari=satir),
    ]
    ilk = o.c.get("/api/history/", params={"limit": 2}).json()
    assert [s["id"] for s in ilk] == kimlikler[:0:-1]
    sonraki = o.c.get("/api/history/", params={"limit": 2, "cursor": ilk[-1]["id"]}).json()
    assert [s["id"] for s in sonraki] == [kimlikler[0]]
    assert sonraki[0]["bobin_ayar_araligi"] == {
        "frequency": [63.0, 63.0], "duty": [20.0, 20.0], "phase": [0.0, 0.0], "duration_minutes": [1.0, 1.0],
    }  # fmt: skip


# ── Birim: utils.bobin_ayarlari liste yardımcıları ─────────────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("kayit_turu", "mod", "beklenen"),
    [
        ("toplu", "Manuel", "toplu"),
        ("bobin", "Manuel", "bobin"),
        (None, "Otomatik", "otomatik"),
        ("", "Otomatik", "otomatik"),
        (None, "AI Pro · Gemini · Böbrek", "ai_pro"),
        (None, "Manuel", None),
        (None, "AI", None),
        (None, "otomatik", None),
        (None, None, None),
        ("hepsi", "Manuel", None),
        ("toplu", "Otomatik", "toplu"),
    ],
)
def test_liste_turu(kayit_turu, mod, beklenen):
    assert ba.liste_turu(kayit_turu, mod) == beklenen


def test_liste_satiri_yerinde_ve_ham_JSON_dusurulur():
    satirlar = [{"coil_id": 3, "frequency": 76.5, "duty": 25.0, "phase": 90.0, "duration_minutes": 2}]
    s = {"id": 7, "treatment_mode": "Manuel", "baslatma_turu": "bobin", "bobin_ayarlari": ba.json_yaz(satirlar)}
    assert ba.liste_satiri(s) is s
    assert s == {
        "id": 7, "treatment_mode": "Manuel", "baslatma_turu": "bobin",
        "bobin_ayar_araligi": {"frequency": [76.5, 76.5], "duty": [25.0, 25.0], "phase": [90.0, 90.0],
                               "duration_minutes": [2.0, 2.0]},
    }  # fmt: skip
    eski = {"id": 1, "treatment_mode": "Manuel"}
    assert ba.liste_satiri(eski) == {
        "id": 1,
        "treatment_mode": "Manuel",
        "baslatma_turu": None,
        "bobin_ayar_araligi": None,
    }


@pytest.mark.parametrize("ham", [None, "", "{bozuk", "[]", "7", json.dumps({"coil_id": 1}), "[null]", '"metin"'])
def test_KARSIT_oku_ham_bozuk_None(ham):
    assert ba.oku_ham(ham) is None
