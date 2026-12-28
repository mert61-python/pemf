# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""HU-242.2 (d) (Y538 · LE2-2): yanlış eşleştirme kodunda sunucu iletisi LE öncesinden kalmaydı — `"Eslestirme kodu hatali"` (Türkçe harfsiz,
eylem söylemiyor). SÖZLEŞME: TR doğru Türkçe karakterle + EYLEM ("cihaz ekranındaki güncel kodu girin"), EN eşi aynı anlam; 403 ve
kaba kuvvet sayacı AYNEN (LE1 / Y329 güvenlik davranışı değişmez). GERÇEK: uygulama (TestClient), LE1 düzeneği."""

from __future__ import annotations

import pytest

from pemf_testkit.ortak.LE1_LAN_YALNIZ_eslestirilmis_cihaz_Y329 import LAN, o  # noqa: F401  LE1 düzeneği


@pytest.mark.parametrize(
    "dil, beklenen",
    [
        ("tr", "Eşleştirme kodu hatalı — cihaz ekranındaki güncel kodu girin."),
        ("en", "The pairing code is wrong — enter the current code shown on the device screen."),
    ],
)
def test_KRITIK_HU242_2d_yanlis_kod_iletisi_dogru_TURKCE_ve_EYLEM_soyler(o, dil, beklenen):  # noqa: F811
    r = o.c(LAN).post("/api/auth/exchange", json={"code": "YANLIS1"}, headers={"X-PEMF-Dil": dil})
    assert r.status_code == 403, r.text[:200]
    assert r.json().get("detail") == beklenen, r.json()
    assert "token" not in r.json()
