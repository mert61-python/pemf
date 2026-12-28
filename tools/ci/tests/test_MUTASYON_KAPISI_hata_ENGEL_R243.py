# Author: mertaygn, cglrgrkn
"""ARAC-MUTASYON-KAPISI (R243 D:G2a; SURUM-243 "Mutasyon kapısı (R3)") — sonuçtaki HATA sayısı > 0 yayını DURDURUR.

ÖLÇÜLEN KUSUR: `tools/ci/mutasyon_kapisi.py` satır başına yalnız `skor`, `uc`, `bekleyen` okuyordu. Koşucu (cosmic-ray / mutmut /
cargo-mutants / C) bir mutantı koşamadığında (içe aktarma / derleme / araç hatası) onu `hata` sayar ve skora KATMAZ → ölçülmemiş
mutantla skor %100 görünüp kapı "geçti" diyordu. Gerçek sonuç kökünde Rust satırlarında `hata > 0` var (22-12 ölçüsü). Kural:
`hata > 0` engel ("hatanın nedenini gider, modülü yeniden koş"); alan yok / 0 → bugünkü gibi. Aparat `test_MT2c_yayin_mutasyon_kapisi`.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from pemf_testkit.ortak.MT2c_yayin_mutasyon_kapisi import _degerlendir, _taban, depo, mk  # noqa: F401


def _kosu_hatali(kok: Path, ad: str, zaman: str, satirlar: list[dict], dosya: str = "sonuc-rs.json") -> None:
    d = kok / ad
    d.mkdir(parents=True, exist_ok=True)
    (d / dosya).write_text(json.dumps({"zaman": zaman, "tablo": satirlar, "hayatta": []}), encoding="utf-8")


def _satir(modul, uc, hata, **ek):
    s = {"modul": modul, "skor": 100.0, "uc": uc, "bekleyen": 0, "hata": hata}
    s.update(ek)
    return s


def test_KRITIK_hata_sayisi_SIFIRDAN_buyukse_skor_100_olsa_da_DURUR(depo, tmp_path, capsys):  # noqa: F811
    d, _, u2 = depo
    taban_yolu = tmp_path / "taban.json"
    taban_yolu.write_text(json.dumps(_taban(X=(100.0, ["a.py"]), Y=(95.0, ["b.py"]))), encoding="utf-8")
    kok = tmp_path / "s"
    _kosu_hatali(kok, "k1", "2026-12-01 10:00:00", [_satir("X", u2, 3), _satir("Y", u2, 0)])
    arg = [
        "--sonuc",
        str(kok),
        "--taban",
        str(taban_yolu),
        "--depo",
        str(d),
        "--hedef",
        u2,
        "--simdi",
        "2026-12-02 12:00:00",
    ]
    assert mk.main(arg) == 1
    cikti = capsys.readouterr().out
    assert "YAYIN DURUR (1 engel" in cikti, cikti
    assert "X: 3 mutant HATA ile bitti" in cikti and "Y:" not in cikti, cikti


@pytest.mark.parametrize("hata", [0, None])
def test_KARSIT_hata_0_ya_da_alan_YOK_bugunku_gibi_gecer(depo, tmp_path, hata):  # noqa: F811
    d, _, u2 = depo
    kok = tmp_path / "s"
    satir = _satir("X", u2, hata)
    if hata is None:
        satir.pop("hata")
    _kosu_hatali(kok, "k1", "2026-12-01 10:00:00", [satir])
    assert _degerlendir(_taban(X=(100.0, ["a.py"])), kok, d, u2) == []


def test_KRITIK_en_yeni_sonuc_belirler_eski_hatali_kosu_yeni_temiz_kosuyla_kalkar(depo, tmp_path):  # noqa: F811
    d, _, u2 = depo
    kok = tmp_path / "s"
    _kosu_hatali(kok, "k1", "2026-12-01 10:00:00", [_satir("X", u2, 2)])
    assert any("HATA ile bitti" in e for e in _degerlendir(_taban(X=(100.0, ["a.py"])), kok, d, u2))
    _kosu_hatali(kok, "k2", "2026-12-01 11:00:00", [_satir("X", u2, 0)])
    assert _degerlendir(_taban(X=(100.0, ["a.py"])), kok, d, u2) == []


def test_hata_engeli_skor_ve_bekleyen_engelinden_SONRA_tek_satir(depo, tmp_path):  # noqa: F811
    """Bekleyen mutant varken (koşu yarım) ilk engel o kalır; hata satırı ayrıca eklenmez (modül başına tek neden)."""
    d, _, u2 = depo
    kok = tmp_path / "s"
    _kosu_hatali(kok, "k1", "2026-12-01 10:00:00", [_satir("X", u2, 2, bekleyen=4)])
    engel = _degerlendir(_taban(X=(100.0, ["a.py"])), kok, d, u2)
    assert len(engel) == 1 and "koşu YARIM" in engel[0]


def test_hata_engeli_modul_basina_TEK_neden_kaynak_degisimi_ayrica_yazilmaz(depo, tmp_path):  # noqa: F811
    d, u1, u2 = depo
    kok = tmp_path / "s"
    _kosu_hatali(kok, "k1", "2026-12-01 10:00:00", [_satir("X", u1, 1)])  # b.py u1 → u2 değişti
    engel = _degerlendir(_taban(X=(100.0, ["b.py"])), kok, d, u2)
    assert len(engel) == 1 and "HATA ile bitti" in engel[0], engel
