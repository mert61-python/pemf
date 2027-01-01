# -*- coding: utf-8 -*-
"""Y809 (2.4.5) — kart yazılımı uyum kuralı ve önerilen imaj PAKETE girer: internetsiz klinikte de kart denetlenir ve güncellenir.

SÖZLEŞME:
  * `assets/release/firmware-images/` klasöründe YALNIZ `firmware_uyum.json`'un önerdiği ikili ile geri dönüş ikilisi (`previousStable`, Y843)
    durur; adları adresin son parçası, özet ve boyları kuraldakiyle aynıdır, açılış satırı kuraldaki sürümü söyler (kural başka ikiliye geçerse dosya AYNI commit'te değişir).
  * İkisi `_internal/board_firmware` altına gömülür ve APP katmanındadır (DEPS'te kalsaydı her kural değişikliği ~1,4 GB indirtirdi).
    Ürünün okuduğu yer ile derlemenin yazdığı yer AYNI tablodandır.
  * Lisans listesi imaja derlenen üçüncü taraf kodu üreteçle bayt bayt aynı taşır.
Paket sözleşmesinin girdi tablosu: tools/ci/tests/test_C0_package_contract_one_table.py · çalışma anı:
backend/server/tests/test_board_check_offline_and_every_connection_Y809.py"""

from __future__ import annotations

import hashlib
import importlib.util
import json
import re

from pemf_testkit import kok

KOK = kok()
YAYIN = KOK / "assets" / "release"
KOK_YOLU = "PEMF_Backend/_internal/board_firmware"


def _yukle(ad: str, yol: str):
    tanim = importlib.util.spec_from_file_location(ad, KOK / yol)
    m = importlib.util.module_from_spec(tanim)
    tanim.loader.exec_module(m)
    return m


def test_KRITIK_Y809_paketteki_imaj_KURALIN_onerdigi_ikilidir():
    kural = json.loads((YAYIN / "firmware_uyum.json").read_text(encoding="utf-8"))
    yeni, geri = kural["firmware"]["stm32"], kural["firmware"]["stm32"]["previousStable"]
    assert (kural["onerilen"], geri["version"]) == (yeni["version"], "2.6")
    dosyalar = sorted(p.name for p in (YAYIN / "firmware-images").iterdir())
    assert dosyalar == sorted(g["url"].rsplit("/", 1)[-1] for g in (yeni, geri)), (
        f"kuralın önermediği dosya pakete giriyor / imaj yok: {dosyalar}"
    )
    for girdi in (yeni, geri):
        imaj = (YAYIN / "firmware-images" / girdi["url"].rsplit("/", 1)[-1]).read_bytes()
        assert hashlib.sha256(imaj).hexdigest() == girdi["sha256"].lower() and len(imaj) == girdi["size"]
        assert f"DDS v{girdi['version']} ".encode("ascii") in imaj, "imajın açılış satırı kuraldaki sürümü söylemiyor"


def test_KRITIK_Y809_urunun_KENDI_okuyucusu_kaynaktaki_kurali_ve_imaji_BULUR(monkeypatch):
    from pemf_backend.update import firmware_manager as fm

    monkeypatch.delenv(fm.PAKET_ANAHTARI, raising=False)
    kural = fm.paket_kurali()
    assert kural == json.loads((YAYIN / "firmware_uyum.json").read_text(encoding="utf-8"))
    yeni = kural["firmware"]["stm32"]
    for girdi in (yeni, yeni["previousStable"]):
        kopya = fm._paketten_al(girdi["sha256"])
        try:
            assert kopya is not None and kopya.stat().st_size == girdi["size"], girdi["version"]
        finally:
            fm._gecici_sil(kopya)


def test_KRITIK_Y809_kural_ve_imaj_APP_KATMANINDA_ve_spec_IKISINI_de_gomer():
    # İki listenin birbirine ve üretilen paketin köklerine eşitliği: test_app_root_rust_python_and_model_parts_loss_D429.py · …_4B26.py
    for yol, satir in (
        ("tools/build/make_base_zip.py", f"    '{KOK_YOLU}',"),
        ("launcher/core/tests/upgrade_drill.rs", f'    "{KOK_YOLU}",'),
    ):
        satirlar = [s.strip().replace("'", '"') for s in (KOK / yol).read_text(encoding="utf-8").splitlines()]
        assert satir.strip().replace("'", '"') in satirlar, yol
    spec = (KOK / "tools/build/PEMF_Backend_onedir.spec").read_text(encoding="utf-8")
    kod = "\n".join(s.split("#", 1)[0] for s in spec.splitlines())
    gomulen = re.findall(r"datas\.append\(\(os\.path\.join\(kart_dizini, '([^']+)'\), (.+)\)\)", kod)
    assert gomulen == [
        ("firmware_uyum.json", "_ps.PY.KART_YAZILIMI"),
        ("firmware-images", "_ps.hedef(_ps.PY.KART_YAZILIMI + '/firmware-images')"),
    ], gomulen


def test_KRITIK_Y809_lisans_listesi_imajdaki_ucuncu_taraf_kodu_URETECLE_ayni_atfeder(monkeypatch, tmp_path):
    u = _yukle("_y809_license_inventory", "tools/release/license_inventory.py")
    bolum = u._kart_yazilimi_bolumu()
    assert bolum in (KOK / "docs/licenses/THIRD_PARTY_LICENSES.md").read_text(encoding="utf-8").replace("\r\n", "\n"), (
        "lisans listesi üreteçten farklı"
    )
    assert "Copyright (c) 2017 STMicroelectronics" in bolum and "GCC Runtime Library Exception" in bolum
    # HAL sürümü elle yazılmaz: sürücü kaynağından okunur
    sahte = tmp_path / "hal.c"
    sahte.write_text(
        "\n".join(
            f"#define __STM32F4xx_HAL_VERSION_{a}   (0x{d}U)"
            for a, d in (("MAIN", "02"), ("SUB1", "0A"), ("SUB2", "03"))
        ),
        encoding="utf-8",
    )
    monkeypatch.setattr(u, "_HAL_KAYNAGI", sahte)
    assert "| STM32F4xx HAL sürücüsü (STMicroelectronics) | 2.10.3 | BSD-3-Clause |" in u._kart_yazilimi_bolumu()
