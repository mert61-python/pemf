# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""K7 (2.4.2 incelemesi, "Araç / süreç": başlatıcı kartının uygulama notu) — manifest kökü `notes` / `notes_en` 2.4.2'de ELLE (betikle) yazıldı;
tam `app.<sürüm>` notu KULLANILAMAZ: 880 × 600 başlatıcı penceresinde onay kartının "Güncelle" / "Şimdi değil" düğmelerini alt çubuğun arkasına
itti (`DENETIM\\ZINCIR\\R242\\kayit\\r4\\not\\` · `C_sonda` ölçümü: kısa not → düğme alt kenarı 545 px, tam not EN → 576 px > alt çubuk).

SÖZLEŞME: `docs/surum_notlari.json` `app.<sürüm>.kart` / `kart_en` = kartın KISA notu (TEK KAYNAK); `scripts/surum_notlari.py uygulama <manifest>`
manifest kökünü YALNIZ ondan yazar — kısa not yoksa ya da karta sığmazsa HİÇBİR ŞEY yazmaz (tam nota DÜŞMEZ). Sığma kapısı: aynı sürümün
başlatıcı notu + uygulama kısa notu (kartta alt alta) karakter bütçesi — 2.4.2'nin ÖLÇÜLEN sığan notlarıyla ayarlı; kesin ölçüm başsız tarayıcıda
(R3, GERÇEK EKRAN).
"""

from __future__ import annotations

import importlib
import json
import sys
from pathlib import Path

import pytest

KOK = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(KOK / "scripts"))
sn = importlib.import_module("surum_notlari")


def _surumler() -> dict[str, str]:
    v = json.loads((KOK / "versions.json").read_text(encoding="utf-8"))
    return {"app": v["backend"], "launcher": v["launcher"]}


def _defter(tmp_path: Path, app: dict, launcher: dict | None = None) -> Path:
    yol = tmp_path / "surum_notlari.json"
    yol.write_text(
        json.dumps(
            {"app": {"9.9.9": app}, "launcher": {"9.9.9": launcher or {"notes": "b", "notes_en": "l"}}, "mobile": {}}
        ),
        encoding="utf-8",
    )
    return yol


def _manifest(tmp_path: Path) -> Path:
    m = tmp_path / "manifest.json"
    m.write_text(
        json.dumps({"version": "9.9.9", "launcher": {"version": "9.9.9"}, "notes": "ESKİ"}, ensure_ascii=False),
        encoding="utf-8",
    )
    return m


_TAM = {"notes": "T" * 958, "notes_en": "E" * 1107}


def test_KRITIK_K7_uygulama_komutu_KOKU_KISA_nottan_yazar_TAM_notu_KULLANMAZ(tmp_path):
    defter = _defter(tmp_path, dict(_TAM, kart="kısa tr", kart_en="short en"))
    m = _manifest(tmp_path)
    assert sn.uygulama_notlarini_yaz(m, defter) == "9.9.9"
    yaz = json.loads(m.read_text(encoding="utf-8"))
    assert (yaz["notes"], yaz["notes_en"]) == ("kısa tr", "short en"), yaz
    assert yaz["launcher"] == {"version": "9.9.9"}, "başlatıcı bloğuna dokunuldu"
    assert m.read_text(encoding="utf-8").endswith("}\n") and "kısa tr" in m.read_text(encoding="utf-8"), (
        "make_manifest biçimi"
    )


@pytest.mark.parametrize(("eksik", "bos"), [("kart", None), ("kart_en", None), ("kart", "  "), ("kart_en", "")])
def test_KRITIK_K7_kisa_not_YOKSA_tam_nota_DUSMEZ_manifest_DEGISMEZ(tmp_path, eksik, bos):
    kayit = dict(_TAM, kart="kısa tr", kart_en="short en")
    if bos is None:
        del kayit[eksik]  # alan hiç yok (en sık hâl: yeni sürüme kısa not yazılmamış)
    else:
        kayit[eksik] = bos
    defter = _defter(tmp_path, kayit)
    m = _manifest(tmp_path)
    once = m.read_bytes()
    with pytest.raises(sn.NotYok, match=f"kısa kart notu eksik: {eksik}"):
        sn.uygulama_notlarini_yaz(m, defter)
    assert m.read_bytes() == once
    with pytest.raises(sn.NotYok, match="tam not karta SIĞMAZ"):
        sn.kart_notlari_oku("9.9.9", defter)  # tam `notes` dolu olsa da kısa not yerine GEÇMEZ


def test_KRITIK_K7_karta_SIGMAYAN_kisa_not_YAZILMAZ(tmp_path):
    """Kısa not tek başına ya da başlatıcı notuyla birlikte bütçeyi aşarsa yazılmaz (onay düğmeleri alt çubuğun arkasına itilirdi)."""
    uzun = dict(_TAM, kart="k" * (sn.KART_AZAMI + 1), kart_en="short")
    m = _manifest(tmp_path)
    once = m.read_bytes()
    with pytest.raises(sn.NotYok, match="sığmaz"):
        sn.uygulama_notlarini_yaz(m, _defter(tmp_path, uzun))
    toplam = dict(_TAM, kart="k" * 200, kart_en="s")
    bas = {"notes": "b" * (sn.KART_TOPLAM_AZAMI - 199), "notes_en": "l"}
    with pytest.raises(sn.NotYok, match="sığmaz"):
        sn.uygulama_notlarini_yaz(m, _defter(tmp_path, toplam, bas))
    assert m.read_bytes() == once


def test_K7_sigma_butcesi_2_4_2_OLCUMUYLE_ayarli():
    """2.4.2'de kartta ÖLÇÜLEN (880 × 600, başsız Edge) sığan kısa notlar bütçeye girer; sığmadığı ölçülen TAM not girmez."""
    for dil, (bas, kok) in {"tr": (105, 286), "en": (163, 279)}.items():
        assert bas + kok <= sn.KART_TOPLAM_AZAMI and kok <= sn.KART_AZAMI, dil
    assert 958 > sn.KART_AZAMI and 1107 > sn.KART_AZAMI
    # Ölçülen sığan en uzun toplam EN 442 (düğme alt kenarı 545 px; alt çubuğa ~12 px — bir satırdan AZ): bütçe onun ancak yarım satır üstü.
    assert 442 <= sn.KART_TOPLAM_AZAMI <= 442 + 40, sn.KART_TOPLAM_AZAMI


def test_KRITIK_K7_GUNCEL_uygulama_surumunun_kart_notu_var_ve_SIGAR():
    """`versions.json`'daki uygulama sürümünün kısa notu (TR + EN) var ve aynı sürümün başlatıcı notuyla karta sığar (R3 yeni sürümde unutamaz)."""
    s = _surumler()
    assert s["app"] == s["launcher"], "bu kapı aynı sürümlü yayını varsayar"
    notlar = sn.kart_notlari_oku(s["app"])
    assert notlar["notes"] and notlar["notes_en"], notlar
    assert sn.kart_sigmazliklari(s["app"]) == []


def test_K7_2_4_2_kisa_notu_YAYINDAKI_manifest_kokuyle_BIREBIR():
    """2.4.2 kök notu elle (betikle) yazılmıştı; defterdeki kısa not onunla bayt bayt aynı (taşınan metin)."""
    m = json.loads((KOK / "pemf-app-packages" / "manifest.json").read_text(encoding="utf-8"))
    if m.get("version") != "2.4.2":
        pytest.skip("yayın manifesti 2.4.2 değil (R3 yeni manifesti `uygulama` komutuyla yazar)")
    assert sn.kart_notlari_oku("2.4.2") == {"notes": m["notes"], "notes_en": m["notes_en"]}


def test_K7_komut_satiri_uygulama(tmp_path, capsys):
    """Gerçek defterle: 2.4.2 manifestine kısa not yazılır (çıkış 0); notu olmayan sürümde çıkış 1 + neden, manifest değişmez."""
    m = tmp_path / "manifest.json"
    m.write_text(json.dumps({"version": "2.4.2", "launcher": {"version": "2.4.2"}}), encoding="utf-8")
    assert sn.main(["uygulama", str(m)]) == 0
    assert "uygulama 2.4.2" in capsys.readouterr().out
    assert json.loads(m.read_text(encoding="utf-8"))["notes"] == sn.kart_notlari_oku("2.4.2")["notes"]
    m.write_text(json.dumps({"version": "0.0.1"}), encoding="utf-8")
    once = m.read_bytes()
    assert sn.main(["uygulama", str(m)]) == 1
    assert "0.0.1" in capsys.readouterr().err and m.read_bytes() == once
    m.write_text(json.dumps({"launcher": {}}), encoding="utf-8")
    assert sn.main(["uygulama", str(m)]) == 1
    assert "version yok" in capsys.readouterr().err


def test_K7_kart_notu_olmayan_surum_ve_bilinmeyen_surum(tmp_path):
    defter = _defter(tmp_path, dict(_TAM, kart="a", kart_en="b"))
    with pytest.raises(sn.NotYok):
        sn.kart_notlari_oku("1.0.0", defter)
    assert sn.kart_sigmazliklari("9.9.9", defter) == []
    yalniz_app = tmp_path / "yalniz.json"
    yalniz_app.write_text(json.dumps({"app": {"9.9.9": dict(_TAM, kart="a", kart_en="b")}}), encoding="utf-8")
    assert sn.kart_sigmazliklari("9.9.9", yalniz_app) == [], "başlatıcı notu olmayan sürümde yalnız kısa not ölçülür"
