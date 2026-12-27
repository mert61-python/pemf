# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""CY2 c2 (Y353-7, sahip 30-11: "testlere yalıtım anahtarı ekle") — firmware uyum varlığının AĞ okuması için yalıtım anahtarı.

ARIZA (CY1 a2, `test_exe_kapisi_kara_kutu_yalitimi_IG948` kararsızlığı): STM `DONANIM_KARAR_YEDEK_S` (20 sn) içinde
bağlanmazsa yedek ölçüm `firmware_manager.manifest_oku()` ile GitHub'dan (`UYUM_URL`) firmware uyum varlığını okur — sahada
TASARIM GEREĞİ, DEĞİŞMEZ. Ama `UYUM_URL` sabitti: build / senaryo betiklerinin açtığı ürünü ve test süitini bu yoldan
yalıtacak anahtar YOKTU → kara kutu kapısı (İG-9.48) yavaş koşucuda `dns github.com` görüp kırmızı oluyordu (yerelde 20 sn
sayacı gözlem penceresine düşmediği için yeşil).

ANAHTAR: `PEMF_FW_MANIFEST_AG=0` → ağ okuması YAPILMAZ (kaynak pini ve açıcı hiç çağrılmaz); dönüş `None` = "okunamadı" →
karar BEKLE (internetsiz sahayla AYNI dal). Depoda paketlenmiş / yerel bir uyum varlığı YOK; "yerel manifest" = kural okunamadı.
ÜRÜN VARSAYILANI DEĞİŞMEZ: değişken tanımsız (ya da '0' dışında her değer) = bugünkü davranış (ağdan okur).
Süit: `tools/testkit/src/pemf_testkit/plugin.py` autouse `_fw_manifest_agi_kapali` TÜM testlerde '0' verir; ağ kolunu ölçen kapılar değişkeni
KENDİLERİ siler (testin `monkeypatch`i). Betikler: build AI kapısı (`tools/build/build_backend_exe.ps1`) ve
`tools/dev/urun_senaryolari.py` EXE'ye '0' verir (İG-9.48: yalıtım betikten gelir) — kara kutu kapısı yedek ölçümü 1 sn'ye
çekip bu yolu HER koşuda gözler (karşıt kolda `github.com` GÖRÜLÜR, yalıtılmış kollarda görülmez).

MUTASYON (≥ 2): anahtar denetimi yok · '0' yerine "tanımlı mı" · conftest fikstürü yok · betiklerden birinde satır yok → KIRMIZI.
"""

from __future__ import annotations

import contextlib
import io
import os

import pytest

from pemf_testkit import capraz
from pemf_testkit.exe_kapisi_surucusu import PWSH, build_makinesi_ortami, kapi_blogunu_kostur, kostur_ortami

ANAHTAR = "PEMF_FW_MANIFEST_AG"


def _ag_kaydedici(monkeypatch):
    """`manifest_oku`nun ağ zinciri (kaynak pini + pinli açıcı) KAYDEDİCİYLE değişir — gerçek ağa ÇIKILMAZ."""
    from pemf_backend.update import firmware_manager as fm
    from pemf_backend.update import update_manager as um

    cagrilar: list[str] = []

    def _pin(url):
        cagrilar.append(f"pin {url}")
        return True, ""

    @contextlib.contextmanager
    def _ac(url, timeout=None, headers=None):
        cagrilar.append(f"ac {url}")
        yield io.BytesIO(b'{"uyumluluk": []}')

    monkeypatch.setattr(um, "_validate_installer_url", _pin)
    monkeypatch.setattr(um, "_pinli_ac", _ac)
    return fm, cagrilar


def test_KRITIK_anahtar_0_iken_manifest_oku_AGA_CIKMAZ_ve_okunamadi_doner(monkeypatch):
    fm, cagrilar = _ag_kaydedici(monkeypatch)
    monkeypatch.setenv(ANAHTAR, "0")
    assert fm.manifest_oku() is None, "anahtar kapalıyken manifest 'okunamadı' (None → BEKLE) dönmeli"
    assert cagrilar == [], f"PEMF_FW_MANIFEST_AG=0 iken firmware uyum varlığı için AĞA ÇIKILDI: {cagrilar}"


def test_KRITIK_anahtar_bosluklu_0_da_kapatir(monkeypatch):
    fm, cagrilar = _ag_kaydedici(monkeypatch)
    monkeypatch.setenv(ANAHTAR, " 0 ")
    assert fm.manifest_oku() is None
    assert cagrilar == []


@pytest.mark.parametrize("deger", [None, "", "1", "false", "hayir", "00"])
def test_KRITIK_urun_varsayilani_DEGISMEZ_anahtar_tanimsiz_ya_da_0_disinda_AGDAN_okur(monkeypatch, deger):
    fm, cagrilar = _ag_kaydedici(monkeypatch)
    if deger is None:
        monkeypatch.delenv(ANAHTAR, raising=False)
    else:
        monkeypatch.setenv(ANAHTAR, deger)
    assert fm.manifest_oku() == {"uyumluluk": []}, f"{ANAHTAR}={deger!r}: ürün bugünkü gibi uyum varlığını OKUMALI"
    assert cagrilar == [f"pin {fm.UYUM_URL}", f"ac {fm.UYUM_URL}"], cagrilar


def test_KRITIK_anahtar_0_iken_acilis_yedek_olcumu_BEKLE_ve_ag_YOK(monkeypatch):
    """Yedek ölçüm zinciri (STM bağlanmadı) anahtar kapalıyken ağa çıkmadan BEKLE yazar — "atlandı" ile "uyumlu" ayrı kalır."""
    fm, cagrilar = _ag_kaydedici(monkeypatch)
    monkeypatch.setenv(ANAHTAR, "0")
    monkeypatch.setattr(fm, "_yarim_yakmayi_ele_al", lambda *a, **k: None)
    d = fm.acilis_denetimi(firmware_surum="2.6", stm_bagli=False, uygula=False, yedek_olcum=True)
    assert cagrilar == [], cagrilar
    assert d["eylem"] == fm.su.BEKLE and d["kontrol_edildi"] is True and d["yedekOlcum"] is True, d
    assert "manifest okunamadı" in d["gerekce"], d["gerekce"]


def test_KRITIK_suit_varsayilani_conftest_anahtari_KAPALI_verir():
    """conftest autouse `_fw_manifest_agi_kapali`: hiçbir test (kendisi silmedikçe) GitHub'dan uyum varlığı okuyamaz."""
    assert os.environ.get(ANAHTAR) == "0", (
        f"süit {ANAHTAR}=0 ile koşmuyor ({os.environ.get(ANAHTAR)!r}) — tools/testkit/src/pemf_testkit/plugin.py `_fw_manifest_agi_kapali` eksik"
    )


@pytest.mark.skipif(
    (PWSH is None) and not capraz.ZORUNLU, reason="pwsh (PowerShell 7) yok — build betiği pwsh ile koşar"
)
def test_KRITIK_build_AI_kapisi_EXE_ye_manifest_AG_anahtarini_KAPALI_verir(tmp_path):
    veri = kapi_blogunu_kostur(tmp_path, build_makinesi_ortami(tmp_path))
    assert veri.get("yakalanan"), f"kapı bloğu EXE'yi başlatmadı (Start-Process çağrılmadı): {veri.get('hata')}"
    env = veri["yakalanan"]["Env"]
    assert env.get(ANAHTAR) == "0", (
        f"build AI kapısı EXE'yi {ANAHTAR}={env.get(ANAHTAR)!r} ile başlatıyor — STM 20 sn bağlanmazsa ürün GitHub'a "
        "çıkar (İG-9.48 / Y353-7)"
    )


def test_KRITIK_urun_senaryolari_EXE_ye_manifest_AG_anahtarini_KAPALI_verir(tmp_path, monkeypatch):
    env = kostur_ortami(tmp_path, monkeypatch)
    assert env.get(ANAHTAR) == "0", (
        f"urun_senaryolari EXE'yi {ANAHTAR}={env.get(ANAHTAR)!r} ile başlatıyor — STM 20 sn bağlanmazsa ürün GitHub'a "
        "çıkar (İG-9.48 / Y353-7)"
    )
