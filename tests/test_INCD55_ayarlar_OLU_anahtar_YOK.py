# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""INC-D-55 (Y677; E:G5b-5 K-e40) — Ayarlar yeniden kurulunca (SHP-7 / SHP-8) `ayarlar.json`'da hiçbir ekranın okumadığı anahtarlar kaldı:
eski "Bağlantıyı sına" sonuçları (`baglanti.bagli`, `bagliBuSayfa`, `ulasilamadi`), "Ayarları Kaydet" (`kaydetDugme`, `kaydedildi`) ve kalkan
bakım kartı (`bakim.baslik`, `bakim.aciklama`). Ölü değer çeviri / terim / yol kapılarını boşuna besler, metni üründe yaşıyor gösterir
(INC-A-29 / INC-A-40 ile aynı sınıf).

KAPI: `ayarlar.json` (TR + EN) her yaprak anahtarı arayüz kodunda (test dışı) TIRNAK içinde `ayarlar.<yol>` olarak geçer (çoğul ekleri tabana
indirgenir); dinamik `ayarlar.${…}` okuma yok (kapı kör kalmasın). Kullanılmayan anahtar SİLİNİR.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

UI = Path(__file__).resolve().parents[1] / "frontend" / "ui"
SILINEN = {
    "baglanti.bagli",
    "baglanti.bagliBuSayfa",
    "baglanti.ulasilamadi",
    "bakim.aciklama",
    "bakim.baslik",
    "kaydedildi",
    "kaydetDugme",
}
COGUL = re.compile(r"_(zero|one|two|few|many|other)$")
#: yorumdaki anahtar adı "kullanım" sayılmaz: yalnız tırnak içi tam dizgi, yorumlar ÖNCE ayıklanır (INC-D-77 (9) TD-5: bu depoda
#: yorumlar anahtar adını ters tırnakla / `t("…")` ile yazar)
YORUM = re.compile(r"/\*.*?\*/|(?<![:\w\"'`])//[^\n]*", re.S)
OKUMA = re.compile(r"""(["'`])ayarlar\.([A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*)\1""")


def _kod() -> str:
    dosyalar = [f for kok in ("src", "app") for f in sorted((UI / kok).rglob("*.ts*")) if "__tests__" not in f.parts]
    assert len(dosyalar) > 200, "arayüz kaynağı bulunamadı"
    return "\n".join(f.read_text(encoding="utf-8") for f in dosyalar)


def _katalog(dil: str) -> dict:
    return json.loads((UI / "src" / "i18n" / dil / "ayarlar.json").read_text(encoding="utf-8"))


def _yapraklar(d: dict, on: str = "") -> set[str]:
    out: set[str] = set()
    for k, v in d.items():
        out |= _yapraklar(v, f"{on}{k}.") if isinstance(v, dict) else {COGUL.sub("", f"{on}{k}")}
    return out


def olu_anahtarlar(katalog: dict, kod: str) -> list[str]:
    return sorted(_yapraklar(katalog) - {m[1] for m in OKUMA.findall(YORUM.sub("", kod))})


def test_KRITIK_ayarlar_anahtarlarinin_HEPSI_kodda_okunur():
    kod = _kod()
    for dil in ("tr", "en"):
        olu = olu_anahtarlar(_katalog(dil), kod)
        assert not olu, f"{dil}/ayarlar.json ÖLÜ anahtar (hiçbir ekran okumuyor — silin): {olu}"


def test_KRITIK_dinamik_ayarlar_okumasi_YOK_kapi_kor_kalmaz():
    assert not re.search(r"[\"'`]ayarlar\.[\w.]*\$\{", _kod()), (
        "dinamik `ayarlar.${…}` okuması kapıyı kör eder — açık anahtar yazın"
    )


def test_KARSIT_silinen_anahtar_geri_gelirse_ve_yalniz_YORUMDA_gecerse_YAKALAR():
    k = _katalog("tr")
    sahte = {**k, "kaydedildi": "x", "kaydetDugme": "x", "sayi_one": "x", "sayi_other": "y"}
    sahte["baglanti"] = {**k["baglanti"], "bagli": "x", "bagliBuSayfa": "x", "ulasilamadi": "x"}
    sahte["bakim"] = {**k["bakim"], "aciklama": "x", "baslik": "x"}
    kod = _kod()
    assert olu_anahtarlar(sahte, kod + "\n// ayarlar.kaydedildi ve ayarlar.bakim.baslik eskiden buradaydı") == sorted(
        SILINEN | {"sayi"}
    )
    assert olu_anahtarlar(sahte, kod + '\nt("ayarlar.sayi", { count: 2 })') == sorted(SILINEN)


@pytest.mark.parametrize(
    "yorum",
    [
        "// eskiden `ayarlar.kaydedildi` buradaydı",
        '/* t("ayarlar.kaydedildi") */',
        '/**\n * düğme:\n * t("ayarlar.kaydedildi")\n */',
        '{/* "ayarlar.kaydedildi" */}',
        'x = 1; // t("ayarlar.kaydedildi")',
    ],
)
def test_KRITIK_INCD77_TIRNAKLI_yorum_kullanim_SAYILMAZ(yorum):
    assert olu_anahtarlar({"kaydedildi": "x"}, yorum) == ["kaydedildi"]


@pytest.mark.parametrize(
    "kod", ['t("ayarlar.kaydedildi")', 'u = "https://x.y"; t("ayarlar.kaydedildi")', "// not\nt('ayarlar.kaydedildi')"]
)
def test_KARSIT_INCD77_yorum_ayiklama_gercek_okumayi_YUTMAZ(kod):
    assert olu_anahtarlar({"kaydedildi": "x"}, kod) == []
