# -*- coding: utf-8 -*-
"""R4-E.2 (R242 R4 bulgusu; R243 D:G2a) — CI model parça ADRESLERİ depodaki listede (`paket.parcalar[].url`), dal ile birlikte sürümlenir.

ÖLÇÜLEN KUSUR: parça listesi (ad / SHA-256 / bayt) depoda, adresler ise depo DEĞİŞKENİNDE (`vars.PEMF_CI_MODEL_KAYNAGI`, boşlukla
ayrılmış). Paket 3. parçaya büyüyüp değişken 3 adrese güncellenince 2 parçalı listeyi taşıyan ESKİ dalların CI'ı "kaynakta 3 adres var,
paket 2 parça bekler" ile KIRMIZI olur (düzeltme dalları / yayın dalları geriye dönük kırılır). İSTENEN: adresler listeye taşınsın.
KURAL: listedeki her parçada `url` varsa ONLAR kullanılır (ortam değişkeni yok sayılır); hiçbirinde yoksa eski yol (değişken / `kaynak.url`);
kısmen varsa liste hatası (çıkış 1). `adres-yaz` alt komutu adresleri listeye yazar (sahip / koordinatör, varlıklar yüklendikten sonra).
Aparat `test_CT1b_ci_modelleri_COK_PARCALI` (gerçek paketle + sahte indirme açıcısı; ağ YOK).
"""

from __future__ import annotations

import json

from pemf_testkit.ortak.CT1b_ci_modelleri_COK_PARCALI import _acici, _ortam_temiz, _paketle, cm  # noqa: F401


def _adresleri_yaz(liste, adresler):
    veri = json.loads(liste.read_text(encoding="utf-8"))
    for p, a in zip(veri["paket"]["parcalar"], adresler):
        p["url"] = a
    liste.write_text(json.dumps(veri, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def test_KRITIK_listede_adres_varsa_DEGISKEN_yok_sayilir_eski_dal_3_adresli_degiskenle_KIRILMAZ(tmp_path, monkeypatch):
    (tmp_path / "out").mkdir()
    liste, parcalar = _paketle(tmp_path)
    kayit: list = []
    kaynak, ac = _acici(parcalar, kayit)
    _adresleri_yaz(liste, kaynak.split())
    monkeypatch.setenv("PEMF_CI_MODEL_KAYNAGI", kaynak + " https://ornek.invalid/ucuncu-parca")  # yeni paketin 3 adresi
    assert cm.indir(tmp_path / "m", tmp_path / "d", None, None, ac=ac, liste_yolu=liste) == 0
    assert [i.full_url for i in kayit] == kaynak.split()


def test_KRITIK_listede_adres_KISMEN_varsa_CIKIS_1_indirme_yok(tmp_path, monkeypatch, capsys):
    (tmp_path / "out").mkdir()
    liste, parcalar = _paketle(tmp_path)
    kayit: list = []
    kaynak, ac = _acici(parcalar, kayit)
    _adresleri_yaz(liste, kaynak.split()[:1])
    monkeypatch.setenv("PEMF_CI_MODEL_KAYNAGI", kaynak)
    assert cm.indir(tmp_path / "m", tmp_path / "d", None, None, ac=ac, liste_yolu=liste) == 1
    assert "parça adresi eksik" in capsys.readouterr().out and not kayit


def test_KARSIT_listede_adres_YOKSA_degisken_bugunku_gibi(tmp_path, monkeypatch):
    (tmp_path / "out").mkdir()
    liste, parcalar = _paketle(tmp_path)
    kayit: list = []
    kaynak, ac = _acici(parcalar, kayit)
    monkeypatch.setenv("PEMF_CI_MODEL_KAYNAGI", kaynak)
    assert cm.indir(tmp_path / "m", tmp_path / "d", None, None, ac=ac, liste_yolu=liste) == 0
    assert len(kayit) == 2


def test_KRITIK_adres_yaz_alt_komutu_listeye_yazar_indirme_onlari_kullanir(tmp_path, monkeypatch, capsys):
    (tmp_path / "out").mkdir()
    liste, parcalar = _paketle(tmp_path)
    kayit: list = []
    kaynak, ac = _acici(parcalar, kayit)
    monkeypatch.setattr(cm, "LISTE", liste)
    assert cm.main(["adres-yaz", *kaynak.split()]) == 0
    assert "2 parça adresi yazıldı" in capsys.readouterr().out
    veri = json.loads(liste.read_text(encoding="utf-8"))
    assert [p.get("url") for p in veri["paket"]["parcalar"]] == kaynak.split()
    assert liste.read_text(encoding="utf-8").endswith("}\n")
    assert cm.indir(tmp_path / "m", tmp_path / "d", None, None, ac=ac, liste_yolu=liste) == 0


def test_adres_yaz_SAYI_tutmazsa_ya_da_https_degilse_2_liste_DEGISMEZ(tmp_path, monkeypatch, capsys):
    (tmp_path / "out").mkdir()
    liste, parcalar = _paketle(tmp_path)
    once = liste.read_text(encoding="utf-8")
    monkeypatch.setattr(cm, "LISTE", liste)
    assert cm.main(["adres-yaz", "https://ornek.invalid/0"]) == 2
    assert cm.main(["adres-yaz", "https://ornek.invalid/0", "http://ornek.invalid/1"]) == 2
    cikti = capsys.readouterr().out
    assert "2 parça" in cikti and "https" in cikti
    assert liste.read_text(encoding="utf-8") == once


def test_adres_yaz_paketsiz_listede_2(tmp_path, monkeypatch, capsys):
    liste = tmp_path / "liste.json"
    liste.write_text(json.dumps({"kaynak": {"url": ""}, "dosyalar": []}), encoding="utf-8")
    monkeypatch.setattr(cm, "LISTE", liste)
    assert cm.main(["adres-yaz", "https://ornek.invalid/0"]) == 2
    assert "0 parça" in capsys.readouterr().out
