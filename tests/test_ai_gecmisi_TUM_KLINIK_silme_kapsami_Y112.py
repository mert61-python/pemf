# -*- coding: utf-8 -*-
"""Y112 (S-B2.4 · S-A1.1, 2-B incelemesi) — AI Geçmişi "Tüm Klinik" silmesi Y92 / A-03 ile hizalanır.

ÖLÇÜLEN KUSUR (2-B incelemesi A1): `/api/ai/log/delete_all` `all_operators` ile JETONLU herhangi bir hekim için — cihazdan,
LAN'dan cihaz token'ıyla, tünelden — BAŞKA hekimlerin AI kayıtlarını da siliyordu (deleted 6). Hasta/seans için Y92 "yalnız kendi"
ve A-03 "kliniğin tamamı yalnız cihazın kendi ekranından" kuralları vardı; AI geçmişi ikisinin de dışındaydı.
SAHİP KARARI Y112: her yerden "Tüm Klinik" = yalnız KENDİ + SAHİPSİZ kayıtlar; başkalarınınki dahil TAMAMI yalnız cihazın
kendi ekranından (loopback) ve kimlikli hekimle. "Sahipsiz" Y104 ile aynı: sahibi boş/NULL ya da cihazda KAYITLI OLMAYAN
e-posta (operatörler kurulmadan önceki ortak giriş). Kimliksiz 428 (A-10). Operatörsüz klinik (Kural 2) kilitlenmez.

GERÇEK: uç (TestClient — cihaz 127.0.0.1 / LAN 192.168.1.92 + geçerli cihaz token'ı / tünel başlıkları + saha kimlik kipi),
`operator_tokens`, `auth_db`, tedavi DB'si (geçici). Ölçüt ham `SELECT COUNT(*)` ve iz satırı.
"""

from __future__ import annotations

import pytest

from pemf_testkit.ortak.ai_gecmisi_TUM_KLINIK_silme_kapsami_Y112 import (
    AYSE,
    ORTAK,
    TOKEN,
    TUM,
    TUNEL,
    _dagilim,
    _iki_hekim,
    _iz,
    _tohum,
    o,
)

TEK = "tek@klinik.com"


@pytest.mark.parametrize("yer", ["lan", "tunel"])
def test_KRITIK_cihaz_DISINDAN_tum_klinik_YALNIZ_kendi_ve_sahipsiz_baska_hekiminki_KALIR(o, monkeypatch, yer):
    from pemf_backend.security import auth

    j = _iki_hekim(o)
    _tohum(o)
    if yer == "tunel":
        monkeypatch.setattr(auth, "_require", True)
    r = getattr(o, yer).post(
        "/api/ai/log/delete_all", json=TUM, headers={"X-PEMF-Operator": j[AYSE], **(TUNEL if yer == "tunel" else TOKEN)}
    )
    # ⚠️ LE1 S-LE.1 (sahip 28-11): cihaz dışından yalnız KENDİ kayıtları (sahipsizler de cihaz ekranına kaldı) — eskiden 5 (kendi + sahipsiz).
    assert r.status_code == 200 and r.json()["deleted"] == 2, r.text[:200]
    assert _dagilim(o) == {"A": 0, "M": 2, "S": 2, "O": 1}, (
        f"{yer}: Mehmet'in / sahipsiz AI kayıtları cihaz dışından silindi"
    )
    assert _iz(o) == [(AYSE, "ok", 2, AYSE, "kendi")], _iz(o)  # iz "kendi" kapsamı: scope = hekim


def test_KARSIT_CIHAZIN_KENDISINDEN_kimlikli_hekimle_TAMAMI_silinir(o):
    j = _iki_hekim(o)
    _tohum(o)
    r = o.cihaz.post("/api/ai/log/delete_all", json=TUM, headers={"X-PEMF-Operator": j[AYSE]})
    assert r.status_code == 200 and r.json()["deleted"] == 7, r.text[:200]
    assert _dagilim(o) == {"A": 0, "M": 0, "S": 0, "O": 0}
    assert _iz(o) == [(AYSE, "ok", 7, "TUM_KLINIK", "tum_klinik")], _iz(o)


@pytest.mark.parametrize("yer", ["cihaz", "lan"])
def test_KARSIT_KIMLIKSIZ_tum_klinik_428_hicbir_sey_silinmez(o, yer):
    _iki_hekim(o)
    _tohum(o)
    r = getattr(o, yer).post("/api/ai/log/delete_all", json=TUM, headers=TOKEN if yer == "lan" else {})
    assert r.status_code == 428 and sum(_dagilim(o).values()) == 7, r.text[:200]


def test_KARSIT_A10_KENDI_kapsami_degismez_sahipsize_dokunmaz(o):
    j = _iki_hekim(o)
    _tohum(o)
    r = o.lan.post(
        "/api/ai/log/delete_all", json={"confirm": "DELETE_ALL"}, headers={"X-PEMF-Operator": j[AYSE], **TOKEN}
    )
    assert r.status_code == 200 and _dagilim(o) == {"A": 0, "M": 2, "S": 2, "O": 1}, (r.text[:200], _dagilim(o))


def test_KARSIT_KURAL2_operatorsuz_klinik_LAN_dan_tum_klinik_kilitlenmez(o):
    for sahip in (TEK, "", ORTAK):
        o.tdb.add_ai_analysis(
            module_id="m", patient_name=f"P-{sahip}", result_summary=f"x-{sahip}", operator_email=sahip
        )
    r = o.lan.post("/api/ai/log/delete_all", json=TUM, headers=TOKEN)
    assert r.status_code == 200 and r.json()["deleted"] == 3, r.text[:200]


def test_KARSIT_ACIL_DURDUR_ve_STOP_kimlik_kapisindan_GECMEZ(o):
    _iki_hekim(o)
    assert o.lan.post("/api/session/stop", json={}).status_code == 200
    assert o.lan.post("/api/hardware/emergency_stop").status_code == 200


def test_KARSIT_kimlik_DB_OKUNAMAZKEN_cihaz_disindan_tum_klinik_yalniz_KENDI_ve_BOS_sahipli(o, monkeypatch, tmp_path):
    """Fail-closed: kimin kayıtlı olduğu bilinmiyorken dolu e-postalı başkasının (ve ortak girişin) kaydı silinmez."""
    from pemf_backend.security.auth_db import get_auth_db

    j = _iki_hekim(o)
    _tohum(o)
    with monkeypatch.context() as m:
        m.setattr(get_auth_db(), "db_path", tmp_path / "yok_dizin" / "auth_users.db")
        r = o.lan.post("/api/ai/log/delete_all", json=TUM, headers={"X-PEMF-Operator": j[AYSE], **TOKEN})
    # LE1 S-LE.1: cihaz dışından yalnız KENDİ — kimlik DB okunamasa da sahipsiz / başkasının kaydı kalır.
    assert r.status_code == 200 and r.json()["deleted"] == 2, r.text[:200]
    assert _dagilim(o) == {"A": 0, "M": 2, "S": 2, "O": 1}, _dagilim(o)
