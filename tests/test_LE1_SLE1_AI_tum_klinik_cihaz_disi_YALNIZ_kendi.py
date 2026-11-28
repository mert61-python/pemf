# -*- coding: utf-8 -*-
"""LE1 S-LE.1 (istem 68 · sahip 28-11 "karar bekleyenlerde önerilenleri kullan" — Y329 (3) ile hizalama) — AI Geçmişi "Tüm Klinik"
silmesi cihaz DIŞINDAN (telefon / LAN / tünel) YALNIZ hekimin KENDİ kayıtlarını siler; SAHİPSİZ kayıtlar da (başkalarınınki gibi)
yalnız cihazın kendi ekranından gider.

ÖLÇÜLEN (`c82a8892`): Y112 cihaz dışından "Tüm Klinik"i KENDİ + SAHİPSİZ kapsamına daraltıyordu (deleted 5: Ayşe 2 + sahipsiz 3);
c3 (Y329 (3)) hasta / seans toplu silmesinde sahipsizleri cihaz ekranına almıştı — AI geçmişi tutarsız kalmıştı.
AYNEN: cihazın kendisinden kimlikli hekimle TAMAMI (Y112) · kimliksiz 428 · "Kendi" kapsamı · operatörsüz klinik (Kural 2 / Y105).
GERÇEK: uç (TestClient — cihaz / LAN + geçerli cihaz anahtarı / tünel), `operator_tokens`, `auth_db`, tedavi DB'si (geçici), denetim izi.
"""

from __future__ import annotations

import pytest
from test_ai_gecmisi_TUM_KLINIK_silme_kapsami_Y112 import (  # noqa: F401 — aparat + yardımcılar (aynı düzenek)
    AYSE,
    TOKEN,
    TUM,
    TUNEL,
    _dagilim,
    _iki_hekim,
    _iz,
    _tohum,
    o,
)


@pytest.mark.parametrize("yer", ["lan", "tunel"])
def test_KRITIK_SLE1_cihaz_DISINDAN_tum_klinik_YALNIZ_kendi_sahipsiz_ve_baskasininki_KALIR(o, monkeypatch, yer):
    from servers import auth

    j = _iki_hekim(o)
    _tohum(o)
    if yer == "tunel":
        monkeypatch.setattr(auth, "_require", True)
    r = getattr(o, yer).post(
        "/api/ai/log/delete_all", json=TUM, headers={"X-PEMF-Operator": j[AYSE], **(TUNEL if yer == "tunel" else TOKEN)}
    )
    assert r.status_code == 200 and r.json()["deleted"] == 2, r.text[:200]
    assert _dagilim(o) == {"A": 0, "M": 2, "S": 2, "O": 1}, f"{yer}: sahipsiz AI kayıtları cihaz dışından silindi"
    assert _iz(o) == [(AYSE, "ok", 2, AYSE, "kendi")], _iz(o)  # iz "kendi" kapsamı: scope = hekim


def test_KARSIT_SLE1_cihaz_ekranindan_tum_klinik_TAMAMI_AYNEN(o):
    j = _iki_hekim(o)
    _tohum(o)
    r = o.cihaz.post("/api/ai/log/delete_all", json=TUM, headers={"X-PEMF-Operator": j[AYSE]})
    assert r.status_code == 200 and r.json()["deleted"] == 7, r.text[:200]
    assert _dagilim(o) == {"A": 0, "M": 0, "S": 0, "O": 0}
