# -*- coding: utf-8 -*-
"""R4b-2 (2.4.2 R4b, istem 136 G2) — fantom boy / en kutuları BOŞ kaydedilince ölçü YOK (eski ya da varsayılan ölçü korunmaz).

ÖLÇÜLEN (`kabin_kalibrasyonu.kalibrasyon_fantom`): boy / en boş gelince sunucu kayıtlı ölçüyü (yoksa VARSAYILAN boyu) yeniden yazıyordu →
kullanıcı "ölçü yok" diyemiyordu; R4-B.2'den beri kart Kaydet sonrası SUNUCUDA KAYITLI değeri gösterdiği için silinen sayılar geri
geliyordu. SÖZLEŞME: boy / en isteğe bağlı (katalog `ai.kalibrasyon.fantom.aciklama`) — boş → `boy_mm` YAZILMAZ, durum `boyCm: null`
(kart boş); fantom hattı boş kabin denetiminde varsayılan boyu kullanır (`phantom_cv_v3.pipeline` — `test_FK1_…`). Dolu çift AYNEN
(büyük / küçük sıralı); tek kutu dolu → 422 AYNEN; kalınlık / derinlik AYNEN. GERÇEK uç + gerçek kalibrasyon dosyası (KD düzeneği).
INC-B-3 (G5b-3a): kayıtlı ölçünün silinmesi artık AÇIK istekle (`olcuSil: true` — 2.4.3 kartı iki kutu da boşken gönderir); null-null
tek başına kayıtlı ölçüyü KORUR (2.4.2 istemcisi — `test_INCB3_…`).
"""

from __future__ import annotations

from pemf_testkit.ortak.KD_kalibrasyon_uclari_ve_surus_kapisi import _kalibre, env  # noqa: F401


def _fantom_dosyada(env):
    from pemf_backend.cabin import kabin_kalibrasyonu as kk

    from ai_hub.cv_ortak import sabit_duzlem as sd

    kal, hata = sd.yukle(kk._veri_koku())
    assert hata is None, hata
    return kal.get("fantom")


def test_KRITIK_kayitli_boy_en_BOS_kaydedilince_SILINIR_kart_bos(env):
    _kalibre(env)
    c = env["client"]
    r = c.post(
        "/api/ai/pro/kalibrasyon/fantom", json={"kalinlikCm": 3.0, "tumorDerinligiCm": 0.5, "boyCm": 6.5, "enCm": 10.4}
    )
    assert r.status_code == 200 and r.json()["durum"]["fantom"]["boyCm"] == [10.4, 6.5], r.text
    r = c.post(
        "/api/ai/pro/kalibrasyon/fantom",
        json={"kalinlikCm": 3.0, "tumorDerinligiCm": 0.5, "boyCm": None, "enCm": None, "olcuSil": True},
    )
    assert r.status_code == 200, r.text
    assert r.json()["durum"]["fantom"] == {"kalinlikCm": 3.0, "tumorDerinligiCm": 0.5, "boyCm": None}, (
        "boş boy / en kaydında ESKİ ölçü korundu — kullanıcı 'ölçü yok' diyemiyor"
    )
    assert _fantom_dosyada(env) == {"kalinlik_mm": 30.0, "tumor_derinligi_mm": 5.0}


def test_KRITIK_ilk_kayitta_boy_en_girilmezse_VARSAYILAN_YAZILMAZ(env):
    _kalibre(env)
    r = env["client"].post("/api/ai/pro/kalibrasyon/fantom", json={"kalinlikCm": 2.5})
    assert r.status_code == 200 and r.json()["durum"]["fantom"]["boyCm"] is None, r.text
    assert "boy_mm" not in _fantom_dosyada(env)
