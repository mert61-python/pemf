# -*- coding: utf-8 -*-
"""INC-B-3 (erken inceleme B:G2b, B-G2b-R4b2-1 — istem 136B G5b-3a) — kayıtlı fantom boy / en YALNIZ AÇIK istekle silinir.

ÖLÇÜLEN (`kabin_kalibrasyonu.kalibrasyon_fantom`, R4b-2 sonrası): boy ve en ikisi de null → kayıtlı ölçü SİLİNİYORDU. 2.4.2 istemcisi
(güncelleme zorunlu değil — `SurumFarkiBanner`: sürüm farkında bağlantı reddedilmez) yarım çifti (yalnız biri dolu) ve sayı olmayan
metni null-null gönderir → 2.4.3 sunucusu ölçüyü sessizce silip 200 dönüyordu. SÖZLEŞME: null-null tek başına "değişiklik yok"
(kayıtlı ölçü KALIR); silme yalnız `olcuSil: true` ile (2.4.3 kartı iki kutu da BOŞ iken gönderir); `olcuSil` + dolu boy / en → 422
(çelişkili istek), kayıtlı ölçü korunur. Dolu çift, yarım çift 422, kalınlık / derinlik AYNEN (`test_R4b2_…`). Gerçek uç + gerçek
kalibrasyon dosyası (KD düzeneği).
"""

from __future__ import annotations

from pemf_testkit.ortak.KD_kalibrasyon_uclari_ve_surus_kapisi import _kalibre, env  # noqa: F401

UC = "/api/ai/pro/kalibrasyon/fantom"


def _fantom_dosyada():
    from pemf_backend.cabin import kabin_kalibrasyonu as kk

    from ai_hub.cv_ortak import sabit_duzlem as sd

    kal, hata = sd.yukle(kk._veri_koku())
    assert hata is None, hata
    return kal.get("fantom")


def _olculu(env):
    _kalibre(env)
    r = env["client"].post(UC, json={"kalinlikCm": 3.0, "tumorDerinligiCm": 0.5, "boyCm": 6.5, "enCm": 10.4})
    assert r.status_code == 200 and r.json()["durum"]["fantom"]["boyCm"] == [10.4, 6.5], r.text
    return env["client"]


def test_KRITIK_eski_istemci_null_null_gonderince_kayitli_olcu_KORUNUR(env):
    """2.4.2 kartı: boy kutusu silinip en'e 7 yazıldı (yarım çift) → `{boyCm: null, enCm: null}` — ölçü silinmemeli."""
    c = _olculu(env)
    r = c.post(UC, json={"kalinlikCm": 3.2, "tumorDerinligiCm": 0.5, "boyCm": None, "enCm": None})
    assert r.status_code == 200, r.text
    assert r.json()["durum"]["fantom"] == {"kalinlikCm": 3.2, "tumorDerinligiCm": 0.5, "boyCm": [10.4, 6.5]}, (
        "olcuSil OLMADAN null-null kayıtlı fantom ölçüsünü sildi — 2.4.2 istemcisi sessizce siler"
    )
    assert _fantom_dosyada() == {"kalinlik_mm": 32.0, "tumor_derinligi_mm": 5.0, "boy_mm": [104.0, 65.0]}


def test_KRITIK_eski_istemci_govdesinde_boy_en_HIC_yoksa_olcu_KORUNUR(env):
    c = _olculu(env)
    r = c.post(UC, json={"kalinlikCm": 2.0})
    assert r.status_code == 200, r.text
    assert r.json()["durum"]["fantom"]["boyCm"] == [10.4, 6.5]


def test_KRITIK_olcuSil_ACIK_istekle_kayitli_olcu_SILINIR(env):
    c = _olculu(env)
    r = c.post(UC, json={"kalinlikCm": 3.0, "tumorDerinligiCm": 0.5, "boyCm": None, "enCm": None, "olcuSil": True})
    assert r.status_code == 200, r.text
    assert r.json()["durum"]["fantom"] == {"kalinlikCm": 3.0, "tumorDerinligiCm": 0.5, "boyCm": None}
    assert _fantom_dosyada() == {"kalinlik_mm": 30.0, "tumor_derinligi_mm": 5.0}


def test_KARSIT_olcuSil_ile_DOLU_boy_en_celiskili_422_olcu_KORUNUR(env):
    c = _olculu(env)
    for govde in ({"boyCm": 7.0, "enCm": 5.0}, {"boyCm": 7.0, "enCm": None}, {"boyCm": None, "enCm": 5.0}):
        r = c.post(UC, json={"kalinlikCm": 3.0, "olcuSil": True, **govde})
        assert r.status_code == 422, (govde, r.text)
    assert _fantom_dosyada()["boy_mm"] == [104.0, 65.0]


def test_KARSIT_dolu_cift_olcuSil_olmadan_YENI_olcuyu_yazar(env):
    c = _olculu(env)
    r = c.post(UC, json={"kalinlikCm": 3.0, "boyCm": 8.0, "enCm": 12.0})
    assert r.status_code == 200 and r.json()["durum"]["fantom"]["boyCm"] == [12.0, 8.0], r.text


def test_KARSIT_kayitli_olcu_YOKKEN_null_null_olcu_UYDURMAZ(env):
    _kalibre(env)
    r = env["client"].post(UC, json={"kalinlikCm": 2.5, "boyCm": None, "enCm": None})
    assert r.status_code == 200 and r.json()["durum"]["fantom"]["boyCm"] is None, r.text
    assert "boy_mm" not in _fantom_dosyada()
