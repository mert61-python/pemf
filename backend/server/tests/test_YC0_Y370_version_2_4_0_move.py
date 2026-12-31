# -*- coding: utf-8 -*-
"""YC0 3b (istem 77 · Y370, sahip 01-12) — 1.9.x / 2.3.x → 2.4.0 GEÇİŞİ: sahadaki sürümlerin KARŞILAŞTIRMALARI 2.4.0'ı YENİ görür,
kart uyum kuralları 2.4.0 istemcisini DIŞARIDA bırakmaz.

TARAMA (YC0, `yayin/1.9.54` @ 201edcc7): sürüm karşılaştıran her yer SAYISAL — başlatıcı `manifest::is_newer` (öz-güncelleme +
geri çağırma eşiği), arka uç `update_manager._vtuple`, kart uyumu `version_compat.surum_demeti` / `uyumlu_mu`, yayın kart kapısı
`board_consistency_gate._surum`, telefon `mobileUpdate.guncellemeVarMi` (`versionCode` 45 > 43; YC0b: 45 > LE2 test derlemesi 44). "1." ön-eki ya da metin
karşılaştırması varsayan ürün kodu YOK. Bu dosya o semantiği 2.4.0 sınırında KİLİTLER: biri metin karşılaştırmasına dönerse
("1.9.55" > "1.10.0" leksik doğru, sayısal yanlış) ya da "1.9" ön-ekine bağlarsa sahadaki 1.9.55 başlatıcı / 1.9.53 uygulama 2.4.0'a
geçmez. (Rust tarafı: `launcher/core/src/manifest.rs::surum_karsilastirma_dogru` — `is_newer("2.4.0", "1.9.55")`.)
GERÇEK: modüllerin kendisi + depodaki canlı / taslak kart uyum dosyaları. Sahte yok.
"""

from __future__ import annotations

import importlib.util
import json

import pytest

from pemf_testkit import kok

KOK = kok()
YENI = "2.4.0"
#: sahadaki (ve sahada görülebilecek) eski sürümler — app 1.9.53 · başlatıcı 1.9.55 · hiç yayınlanmamış 1.9.54 / 1.9.56 adayları ·
#: leksik tuzak 1.10.0 / 1.9.9 · telefon 2.3.36 / 2.3.37 adayı
ESKILER = ["1.9.53", "1.9.54", "1.9.55", "1.9.56", "1.9.9", "1.10.0", "2.3.36", "2.3.37", "v1.9.55", "2.3.99"]


@pytest.mark.parametrize("eski", ESKILER)
def test_KRITIK_update_manager_2_4_0_ESKIDEN_yeni(eski):
    from pemf_backend.update.update_manager import _vtuple

    assert _vtuple(YENI) > _vtuple(eski), eski


@pytest.mark.parametrize("eski", ESKILER)
def test_KRITIK_surum_uyumu_demeti_2_4_0_ESKIDEN_buyuk(eski):
    from pemf_backend.update import version_compat as su

    assert su._karsilastir(su.surum_demeti(YENI), su.surum_demeti(eski)) == 1, eski


@pytest.mark.parametrize(("dosya", "kart"), [("firmware_uyum.json", "2.7"), ("fw_rollback_v2.6.json", "2.6")])
def test_KRITIK_kart_uyum_kurali_2_4_0_istemciyi_KAPSAR(dosya, kart):
    from pemf_backend.update import version_compat as su

    kurallar = json.loads((KOK / "assets" / "release" / dosya).read_text(encoding="utf-8"))["uyumluluk"]
    uyumlu, neden = su.uyumlu_mu(YENI, kart, kurallar)
    assert uyumlu is True, (dosya, neden)
    eski_uyumlu, _ = su.uyumlu_mu("1.9.53", kart, kurallar)
    assert eski_uyumlu is True, "aynı kural sahadaki 1.9.53'ü de kapsamalı (karşıt kanıt)"


def test_KARSIT_metin_karsilastirmasi_TUZAK_kanit():
    # Leksik karşılaştırma bu geçişte YANLIŞ sonuç verirdi — yukarıdaki sayısal kilitlerin neden gerektiğinin kanıtı.
    assert "1.9.55" > "1.10.0" and "10.0.0" < "2.4.0"


def test_KRITIK_yayin_kart_kapisi_surum_ayristirma_2_4_0():
    spec = importlib.util.spec_from_file_location(
        "kart_tutarlilik_kapisi", KOK / "tools" / "release" / "board_consistency_gate.py"
    )
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    assert mod._surum(YENI) == (2, 4) and mod._surum(YENI) > mod._surum("1.9.55") > mod._surum("1.9.9")
