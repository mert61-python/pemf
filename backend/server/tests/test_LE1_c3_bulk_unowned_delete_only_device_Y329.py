# -*- coding: utf-8 -*-
"""LE1 c3 (istem 68 · sahip Y329 (3)) — SAHİPSİZ kayıtların TOPLU silinmesi YALNIZ cihazın kendi ekranından.

ÖLÇÜLEN (`7aec3d0f`): Y104 kayıtlı operatörlü klinikte sahipsiz hasta / seans kayıtlarının kimlikli her hekim tarafından HER YERDEN
(cihaz, telefon / LAN, tünel) TOPLU silinmesine izin veriyordu (`patients/delete_bulk`, `history/delete_bulk` → 200, 5 kayıt).
KURAL (Y329 (3), A-03 / Y111 / Y112 deseni): toplu istek (birden çok kayıt) SAHİPSİZ kayıt içeriyorsa yalnız loopback (cihaz ekranı);
telefondan / tünelden 404 (2.4.5; eskiden 403), HİÇBİR kayıt silinmez (atomik), ileti eylem söyler. AYNEN kalan: tekil silme (Y104 — tek kayıtlık seçim
de tekildir), kendi kayıtlarının toplu silinmesi (Y92), başkasının kaydı 404 (Y92), kimliksiz 428, operatörsüz klinik (Kural 2).
⚠️ Y349 (sahip 2026-11-28 — LE1 ek): TEKİL kol da kapandı — cihaz dışından sahipsiz kayıt tekil de silinmez (aşağıdaki kol ters
döndü); başkasının kaydı cihazın KENDİ ekranından silinir. Ayrıntılı kapı: backend/server/tests/test_LE1_Y349_others_and_unowned_records_only_device_screen.py
GERÇEK: uçlar (TestClient — yerel / LAN / tünel), `operator_tokens`, `auth_db`, hasta + tedavi DB'leri (geçici), denetim izi.
"""

from __future__ import annotations

import pytest

from pemf_testkit.shared.delete_unowned_with_id_any_vet_anywhere_Y104 import (
    AYSE,
    ORTAK,
    TURLER,
    _b,
    _iki_hekim,
    _iz,
    o,
)


@TURLER
@pytest.mark.parametrize("yer", ["lan", "tunel"])
def test_KRITIK_c3_sahipsiz_TOPLU_silme_telefondan_ve_tunelden_404_hicbiri_silinmez(o, monkeypatch, t, yer):
    from pemf_backend.security import auth

    j = _iki_hekim(o)
    if yer == "tunel":
        monkeypatch.setattr(auth, "_require", True)
    hedef = t.tohum(o, "", 2) + t.tohum(o, ORTAK) + t.tohum(o, AYSE)
    r = t.toplu(o, getattr(o, yer), hedef, _b(j[AYSE], yer))
    assert r.status_code == 404 and t.var_olan(o, hedef) == 4, f"{t.ad}/{yer}: {r.status_code} {r.text[:200]}"
    d = r.json().get("detail", "")
    assert "yalnız kendi kayıtlarınızı" in d and "cihazın kendi ekranından" in d and "Hiçbir kayıt silinmedi" in d, d
    assert _iz(o, t.iz_toplu) == [(AYSE, "reddedildi", 0)], _iz(o, t.iz_toplu)


@TURLER
def test_KARSIT_c3_cihaz_ekranindan_sahipsiz_TOPLU_silme_CALISIR(o, t):
    j = _iki_hekim(o)
    hedef = t.tohum(o, "", 2) + t.tohum(o, ORTAK) + t.tohum(o, AYSE)
    r = t.toplu(o, o.yerel, hedef, _b(j[AYSE]))
    assert r.status_code == 200 and t.var_olan(o, hedef) == 0, r.text[:200]
    assert _iz(o, t.iz_toplu) == [(AYSE, "ok", 4)]


@TURLER
def test_KARSIT_c3_KENDI_kayitlarini_telefondan_toplu_siler_Y92(o, t):
    j = _iki_hekim(o)
    kendi = t.tohum(o, AYSE, 3)
    r = t.toplu(o, o.lan, kendi, _b(j[AYSE]))
    assert r.status_code == 200 and t.var_olan(o, kendi) == 0, r.text[:200]


@TURLER
def test_KRITIK_c3_Y349_TEKIL_sahipsiz_silme_telefondan_da_404(o, t):
    j = _iki_hekim(o)
    k1, k2 = t.tohum(o, "")[0], t.tohum(o, ORTAK)[0]
    kodlar = [r.status_code for r in t.tekiller(o, o.lan, k1, k2, _b(j[AYSE]))]
    assert kodlar == [404, 404] and t.var_olan(o, [k1, k2]) == 2, kodlar
    tek = t.tohum(o, "")
    r = t.toplu(o, o.lan, tek, _b(j[AYSE]))  # tek kayıtlık seçim de
    assert r.status_code == 404 and t.var_olan(o, tek) == 1, r.text[:200]


@TURLER
def test_KARSIT_c3_KURAL2_operatorsuz_klinik_AYNEN(o, t):
    kayitlar = t.tohum(o, "", 2) + t.tohum(o, ORTAK)
    r = t.toplu(o, o.lan, kayitlar, {})
    assert r.status_code == 200 and t.var_olan(o, kayitlar) == 0, r.text[:200]


def test_KRITIK_c3_ileti_INGILIZCE_eylem_soyler(o):
    from pemf_testkit.shared.delete_unowned_with_id_any_vet_anywhere_Y104 import _Hasta

    j = _iki_hekim(o)
    hedef = _Hasta.tohum(o, "", 2)
    r = _Hasta.toplu(o, o.lan, hedef, {**_b(j[AYSE]), "X-PEMF-Dil": "en"})
    assert r.status_code == 404
    d = r.json()["detail"]
    assert "only delete your own records" in d and "device's own screen" in d and "Nothing was deleted" in d, d
