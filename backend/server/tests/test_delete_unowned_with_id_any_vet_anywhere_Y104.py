# -*- coding: utf-8 -*-
"""Y104 (S-B.1 · D2.72 sonucu — sahip kararı ÖNERİLENDEN FARKLI) — kayıtlı operatörlü klinikte SAHİPSİZ hasta ve seans kayıtları
KİMLİKLİ her hekim tarafından HER YERDEN (cihaz, telefon/LAN, tünel) tekil ve toplu silinebilir; iz o hekimin adına.

ÖLÇÜLEN DURUM (2-B §3.16 sonucu): Y92 "yalnız KENDİ kayıtları" harfiyen uygulanınca kayıtlı operatörlü klinikte SAHİPSİZ kayıtlar
ve operatörler kurulmadan ÖNCE ortak giriş e-postasıyla yazılmış kayıtlar hiçbir hekim tarafından silinemiyordu (403); tek yol
cihaz ekranından "Tümünü Sil" (tüm defter) idi.
SAHİP KARARI Y104: sahipsiz = sahibi boş/NULL YA DA cihazda KAYITLI OLMAYAN bir e-posta (paylaşılan giriş, kayıt dışı adres) —
kimlikli (JETONLU; gövde beyanı sayılmaz — Y109) her hekim her yerden siler, iz onun adına. Başka (kayıtlı) hekimin kaydı 404
KALIR (Y92, atomik). Kimliksiz 428. ⚠️ Risk kaydı (sahip): geri dönüşsüz silme yüzeyi geniş.
Kimlik DB'si okunamazken (arıza öncesi jetonla) yalnız sahibi BOŞ kayıt silinir; sahibinin kayıtlı olup olmadığı BİLİNEMEYEN
kayıt 404 (2.4.5; eskiden 403 — fail-closed).

⚠️⚠️ Y349 (sahip 2026-11-28 — LE1 ek) "HER YERDEN" kolunu KAPATTI: cihaz DIŞINDAN (telefon / LAN / tünel) kimlikli hekim YALNIZ
kendi kaydını siler; sahipsiz ve başkasının kaydı yalnız cihazın KENDİ ekranından (orada tümü). Buradaki kollar cihaz ekranına
indirildi ya da ters döndü; cihaz dışı kapı: backend/server/tests/test_LE1_Y349_others_and_unowned_records_only_device_screen.py

GERÇEK: uçlar (TestClient — yerel / LAN 192.168.1.91 / tünel `cf-ray`+`cf-connecting-ip`, saha kimlik kipi + geçerli cihaz
token'ı), `operator_tokens`, `auth_db`, hasta + tedavi DB'leri (geçici). Ölçüt ham `SELECT COUNT(*)` ve iz satırı.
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
    _iz,
    o,
)

YERLER = pytest.mark.parametrize("yer", ["yerel", "lan", "tunel"])


@TURLER
@pytest.mark.parametrize("yer", ["yerel"])
def test_KRITIK_SAHIPSIZ_ve_ORTAK_GIRIS_kayitlari_KIMLIKLI_hekim_HER_YERDEN_toplu_siler_iz_ONUN(o, monkeypatch, t, yer):
    """⚠️ LE1 c3 (Y329 (3)): Y104'ün TOPLU kolu artık YALNIZ cihaz ekranından (telefon / tünel kolu ters döndü →
    backend/server/tests/test_LE1_c3_bulk_unowned_delete_only_device_Y329.py). Tekil kol (aşağıda) her yerden AYNEN."""
    from pemf_backend.security import auth

    j = _iki_hekim(o)
    if yer == "tunel":
        monkeypatch.setattr(auth, "_require", True)  # saha kimlik kipi: tünel isteği cihaz token'ı ister
    hedef = t.tohum(o, "", 2) + t.tohum(o, ORTAK, 2) + t.tohum(o, AYSE)
    r = t.toplu(o, getattr(o, yer), hedef, _b(j[AYSE], yer))
    assert r.status_code == 200 and r.json().get("silinen") == 5, f"{t.ad}/{yer}: {r.status_code} {r.text[:200]}"
    assert t.var_olan(o, hedef) == 0
    assert _iz(o, t.iz_toplu) == [(AYSE, "ok", 5)], _iz(o, t.iz_toplu)


@TURLER
@pytest.mark.parametrize("yer", ["yerel"])
def test_KRITIK_SAHIPSIZ_ve_ORTAK_GIRIS_kaydi_TEKIL_iki_uctan_silinir_iz_ONUN(o, monkeypatch, t, yer):
    """⚠️ Y349: tekil kol da YALNIZ cihaz ekranından (telefon / tünel kolu ters döndü → test_LE1_Y349_...)."""
    from pemf_backend.security import auth

    j = _iki_hekim(o)
    if yer == "tunel":
        monkeypatch.setattr(auth, "_require", True)
    k1, k2 = t.tohum(o, "")[0], t.tohum(o, ORTAK)[0]
    kodlar = [r.status_code for r in t.tekiller(o, getattr(o, yer), k1, k2, _b(j[MEHMET], yer))]
    assert kodlar == [200, 200] and t.var_olan(o, [k1, k2]) == 0, f"{t.ad}/{yer}: {kodlar}"
    assert {s[0] for s in _iz(o, t.iz_tekil)} == {MEHMET}, _iz(o, t.iz_tekil)


@TURLER
def test_KARSIT_Y92_KAYITLI_baska_hekimin_kaydi_404_KALIR_karisik_secim_ATOMIK(o, t):
    j = _iki_hekim(o)
    sahipsiz, mehmet = t.tohum(o, ""), t.tohum(o, MEHMET)
    r = t.toplu(o, o.lan, sahipsiz + mehmet, _b(j[AYSE]))
    assert r.status_code == 404 and (t.var_olan(o, sahipsiz), t.var_olan(o, mehmet)) == (1, 1), r.text[:200]
    d = r.json().get("detail", "")
    assert "seçimdeki 2 kayıt başka bir hekime ait ya da sahipsiz" in d, d  # Y349: cihaz dışından sahipsiz de sayılır
    kodlar = [x.status_code for x in t.tekiller(o, o.lan, mehmet[0], mehmet[0], _b(j[AYSE]))]
    assert kodlar == [404, 404] and t.var_olan(o, mehmet) == 1, kodlar


@TURLER
def test_KARSIT_KIMLIKSIZ_sahipsiz_silme_428_beyan_SAYILMAZ(o, t):
    _iki_hekim(o)
    sahipsiz = t.tohum(o, "") + t.tohum(o, ORTAK)
    for istemci in (o.lan, o.yerel):
        r = t.toplu(o, istemci, sahipsiz, {})
        assert r.status_code == 428 and t.var_olan(o, sahipsiz) == 2, r.text[:200]


@TURLER
def test_KARSIT_kimlik_DB_OKUNAMAZKEN_jetonla_yalniz_BOS_sahipli_silinir_bilinemeyen_404(o, monkeypatch, t):
    """Fail-closed: kimlik DB'si okunamazken (arıza öncesi jetonla) cihaz DIŞINDAN sahipsiz de bilinemeyen de silinmez (Y349);
    jetonun sahibinin KENDİ kaydı silinir (Kural 2'ye düşülmez)."""
    from pemf_backend.security.auth_db import get_auth_db

    j = _iki_hekim(o)
    bos, ortak, kendi = t.tohum(o, ""), t.tohum(o, ORTAK), t.tohum(o, AYSE)
    with monkeypatch.context() as m:
        m.setattr(get_auth_db(), "db_path", o.tmp / "yok_dizin" / "auth_users.db")
        r_bos = t.toplu(o, o.lan, bos, _b(j[AYSE]))
        r_ortak = t.toplu(o, o.lan, ortak, _b(j[AYSE]))
        r_kendi = t.toplu(o, o.lan, kendi, _b(j[AYSE]))
    assert (r_bos.status_code, t.var_olan(o, bos)) == (404, 1), r_bos.text[:200]
    assert (r_ortak.status_code, t.var_olan(o, ortak)) == (404, 1), r_ortak.text[:200]
    assert (r_kendi.status_code, t.var_olan(o, kendi)) == (200, 0), r_kendi.text[:200]


@TURLER
def test_KARSIT_KURAL2_operatorsuz_klinik_kilitlenmez(o, t):
    kayitlar = t.tohum(o, "") + t.tohum(o, ORTAK) + t.tohum(o, "tek@klinik.com")
    r = t.toplu(o, o.lan, kayitlar, {})
    assert r.status_code == 200 and t.var_olan(o, kayitlar) == 0, r.text[:200]


def test_KARSIT_ACIL_DURDUR_ve_STOP_kimlik_kapisindan_GECMEZ(o):
    _iki_hekim(o)
    assert o.lan.post("/api/session/stop", json={}).status_code == 200
    assert o.lan.post("/api/hardware/emergency_stop").status_code == 200
