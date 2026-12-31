# -*- coding: utf-8 -*-
"""LE1 ek · Y349 (sahip 2026-11-28 11:45, D2.72 / A-28 — önerilen) — kimliği doğrulanmış veteriner cihaz DIŞINDAN (telefon / LAN / tünel)
YALNIZ KENDİ hasta / seans kaydını siler (tekil ve toplu); BAŞKA hekimin kaydı VE SAHİPSİZ kayıt YALNIZ cihazın kendi ekranından
(loopback) silinir. Y329 (3) / S-LE.1 ile aynı kural, tekil silmeye de uygulanır. Rol modeli EKLENMEZ (A-28). ACİL DURDUR / STOP
etkilenmez.

ÖLÇÜLEN (`dde4aa10`): Y104 sahipsiz kaydın TEKİL silinmesine her yerden izin veriyordu; Y92 başkasının kaydını cihazın kendi ekranından
da 403 ile reddediyordu (kliniğin tamamını silmek dışında başkasının tek kaydını silmenin hiçbir yolu yoktu).
KURAL: cihaz dışı + (yabancı ya da sahipsiz kayıt) → 404 (2.4.5: 403 değil), HİÇBİR kayıt silinmez (atomik), ileti eylem söyler (TR + EN) · cihaz ekranı +
kimlikli hekim → tümü · kimliksiz 428 (her yerde) · Kural 2 (operatörsüz klinik) AYNEN.
GERÇEK: uçlar (TestClient — yerel / LAN / tünel), `operator_tokens`, `auth_db`, hasta + tedavi DB'leri (geçici), denetim izi.
"""

from __future__ import annotations

import pytest

from pemf_testkit.shared.delete_unowned_with_id_any_vet_anywhere_Y104 import (
    AYSE,
    MEHMET,
    ORTAK,
    TURLER,
    _b,
    _iki_hekim,
    o,
)

CIHAZ_DISI = pytest.mark.parametrize("yer", ["lan", "tunel"])


def _kimlik(o, monkeypatch, yer):
    from pemf_backend.security import auth

    j = _iki_hekim(o)
    if yer == "tunel":
        monkeypatch.setattr(auth, "_require", True)
    return j


def _eylem(r):
    d = r.json().get("detail", "")
    assert "yalnız kendi kayıtlarınızı" in d and "cihazın kendi ekranından" in d and "Hiçbir kayıt silinmedi" in d, d


@TURLER
@CIHAZ_DISI
def test_KRITIK_Y349_cihaz_DISINDAN_sahipsiz_kaydin_TEKIL_silinmesi_404(o, monkeypatch, t, yer):
    j = _kimlik(o, monkeypatch, yer)
    k1, k2 = t.tohum(o, "")[0], t.tohum(o, ORTAK)[0]
    for r in t.tekiller(o, getattr(o, yer), k1, k2, _b(j[AYSE], yer)):
        assert r.status_code == 404, (t.ad, yer, r.status_code, r.text[:160])
        _eylem(r)
    assert t.var_olan(o, [k1, k2]) == 2


@TURLER
@CIHAZ_DISI
def test_KRITIK_Y349_cihaz_DISINDAN_baskasinin_kaydi_ve_TOPLU_karisik_secim_404_atomik(o, monkeypatch, t, yer):
    j = _kimlik(o, monkeypatch, yer)
    mehmet, kendi, tek_sahipsiz = t.tohum(o, MEHMET), t.tohum(o, AYSE), t.tohum(o, "")
    r = t.toplu(o, getattr(o, yer), kendi + mehmet, _b(j[AYSE], yer))
    assert r.status_code == 404 and t.var_olan(o, kendi + mehmet) == 2, r.text[:200]
    _eylem(r)
    r = t.toplu(o, getattr(o, yer), tek_sahipsiz, _b(j[AYSE], yer))  # tek kayıtlık seçim de (tekil kural)
    assert r.status_code == 404 and t.var_olan(o, tek_sahipsiz) == 1, r.text[:200]


@TURLER
@CIHAZ_DISI
def test_KARSIT_Y349_cihaz_DISINDAN_KENDI_kayitlari_tekil_ve_toplu_SILINIR(o, monkeypatch, t, yer):
    j = _kimlik(o, monkeypatch, yer)
    k = t.tohum(o, AYSE, 4)
    assert [r.status_code for r in t.tekiller(o, getattr(o, yer), k[0], k[1], _b(j[AYSE], yer))] == [200, 200]
    r = t.toplu(o, getattr(o, yer), k[2:], _b(j[AYSE], yer))
    assert r.status_code == 200 and t.var_olan(o, k) == 0, r.text[:200]


@TURLER
def test_KRITIK_Y349_CIHAZ_EKRANINDAN_kimlikli_hekim_BASKASININ_ve_sahipsiz_kaydi_SILER(o, t):
    j = _iki_hekim(o)
    m1, m2 = t.tohum(o, MEHMET)[0], t.tohum(o, MEHMET)[0]
    assert [r.status_code for r in t.tekiller(o, o.yerel, m1, m2, _b(j[AYSE]))] == [200, 200], (
        "cihaz ekranında başkasının kaydı"
    )
    karisik = t.tohum(o, MEHMET) + t.tohum(o, "") + t.tohum(o, ORTAK) + t.tohum(o, AYSE)
    r = t.toplu(o, o.yerel, karisik, _b(j[AYSE]))
    assert r.status_code == 200 and t.var_olan(o, [m1, m2] + karisik) == 0, r.text[:200]


@TURLER
def test_KARSIT_Y349_KIMLIKSIZ_her_yerde_428_KURAL2_aynen(o, t):
    _iki_hekim(o)
    k = t.tohum(o, MEHMET)
    for istemci in (o.yerel, o.lan):
        assert t.toplu(o, istemci, k, {}).status_code == 428
    assert t.var_olan(o, k) == 1


def test_KARSIT_Y349_KURAL2_operatorsuz_klinik_LANdan_AYNEN(o):
    from pemf_testkit.shared.delete_unowned_with_id_any_vet_anywhere_Y104 import _Hasta

    k = _Hasta.tohum(o, "") + _Hasta.tohum(o, "tek@klinik.com")
    assert _Hasta.toplu(o, o.lan, k, {}).status_code == 200 and _Hasta.var_olan(o, k) == 0


def test_KRITIK_Y349_ileti_INGILIZCE_eylem_soyler(o):
    from pemf_testkit.shared.delete_unowned_with_id_any_vet_anywhere_Y104 import _Hasta

    j = _iki_hekim(o)
    k = _Hasta.tohum(o, MEHMET)
    r = _Hasta.toplu(o, o.lan, k, {**_b(j[AYSE]), "X-PEMF-Dil": "en"})
    d = r.json()["detail"]
    assert r.status_code == 404 and "only delete your own" in d and "device's own screen" in d, d


def test_KARSIT_Y349_ACIL_DURDUR_ve_STOP_kimlik_kapisindan_GECMEZ(o):
    _iki_hekim(o)
    assert o.lan.post("/api/session/stop", json={}).status_code == 200
    assert o.lan.post("/api/hardware/emergency_stop").status_code == 200
