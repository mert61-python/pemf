# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""OF1 d (istem 64) · Y321 (sahip 25-11, Y1 DEĞİŞTİ) — otomatik kart (STM) yazımı KURULU ÜRÜNDE varsayılan AÇIK.

Karar (sahip): "otomatik kart güncellemesini geri getirmemiz lazım … bu ikisini yapalım [varsayılanı aç + kart yazılımı yayında]".
Kurulu ürün = donmuş (PyInstaller) EXE **ve** launcher çocuğu (`PEMF_LAUNCHER_VERSION` dolu — launcher backend'i HER ZAMAN bu değişkenle
başlatır, `launcher/core/src/install.rs::ENV_LAUNCHER_VERSION`). Orada `PEMF_FW_AUTO_UPDATE` TANIMSIZSA = 1. Kaynaktan koşu / klon / test /
tezgâh betikleri (Y2) = 0 kalır (ikisinden biri eksik). AÇIK değer her yerde kazanır: yalnız '1' (boşluk kırpılır) açar; '0' kill-switch
AYNEN, başka HER açık değer ('', 'false', 'true', 'yes' …) de KAPATIR (Y1'in "yalnız açık '1'" kuralı açık değerler için korunur).

ÖLÇÜLEN (önce, `ad04164c`): `backend_service._donanim_guncellemesi_safe` `os.environ.get("PEMF_FW_AUTO_UPDATE", "0") == "1"` okuyordu —
kurulu üründe de değişken yoksa YALNIZ ÖLÇÜLÜYORDU (kart hiç yazılmıyordu).

KAPI (davranış — kaynak metni DEĞİL): GERÇEK `_donanim_guncellemesi_safe` → GERÇEK `acilis_denetimi`; yakmayı GEREKTİREN manifest kuralı;
EN ALT kat sahte: `sys.frozen` + ortam (kurulu ürün işaretleri) ve `_firmware_uygula` KAYITÇI (indirme / yakıcı YOK — bekçi `altsurec.log`
"programmer" 0). `/api/health` → `firmwareGuncelleme.otomatikYakma` neden açık / kapalı olduğunu söyler; gerekçe yeni varsayılanla tutarlı.
"""

from __future__ import annotations

import importlib
import os
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest
from utils import surum_uyumu as su

BAYRAK = "PEMF_FW_AUTO_UPDATE"
LAUNCHER = "PEMF_LAUNCHER_VERSION"


@pytest.fixture()
def fm(monkeypatch, tmp_path):
    m = importlib.import_module("servers.firmware_manager")
    importlib.reload(m)
    monkeypatch.setattr(m.um, "get_current_version", lambda: "1.9.53")
    # GI3 GI2-A.2: yakıcı aramasının EN ALT katı (dosya sistemi) sahte — sonuç makinedeki gerçek `C:\ST` (CubeIDE) / PATH'e bağlı
    # kalmasın (kurulu üründe `C:\ST` artık aranmıyor). Yakıcı ÇALIŞTIRILMAZ (`_firmware_uygula` kayıtçı).
    # YC1b (CI tam kip 3e4ae26d): yama yokken yakıcı GELİŞTİRİCİ makinesindeki CubeProgrammer'dan (C:\ST) bulunuyordu — koşucuda 5
    # kırmızı. YC1c birleşimi: GI3 tarafı (sahte EN ALT katta — yakıcı her ortamda sahte kökte VAR) bunu da kapsar.
    from utils import stm_yakma as sy

    cli = tmp_path / "STMicroelectronics" / "STM32CubeProgrammer" / "bin" / "STM32_Programmer_CLI.exe"
    cli.parent.mkdir(parents=True)
    cli.write_bytes(b"MZ-sahte-kurulu-CubeProgrammer")
    monkeypatch.setattr(sy, "CLI_ARAMA", (tmp_path / "STMicroelectronics",))
    gercek_which = sy.shutil.which
    monkeypatch.setattr(
        sy.shutil, "which", lambda ad, *a, **k: None if ad == "STM32_Programmer_CLI" else gercek_which(ad, *a, **k)
    )
    return m


def _ortam(monkeypatch, *, donmus: bool, launcher: bool, deger):
    if donmus:
        monkeypatch.setattr(sys, "frozen", True, raising=False)
    else:
        monkeypatch.delattr(sys, "frozen", raising=False)
    if launcher:
        monkeypatch.setenv(LAUNCHER, "1.9.56")
    else:
        monkeypatch.delenv(LAUNCHER, raising=False)
    if deger is None:
        monkeypatch.delenv(BAYRAK, raising=False)
    else:
        monkeypatch.setenv(BAYRAK, deger)


class _Gunluk:
    def __getattr__(self, ad):
        return lambda *a, **k: None


def _acilis(fm, monkeypatch) -> tuple[list[str], dict]:
    """GERÇEK `backend_service._donanim_guncellemesi_safe` → GERÇEK `acilis_denetimi`; yakmayı gerektiren kural (kart 2.4 < 2.5)."""
    import backend_service as bs
    from utils.stm32_kimlik import banner_ayristir

    kimlik = banner_ayristir("-> STM_READY: DDS v2.4 (7-ch KARMA uni=0x60 + HW_SYNC@PB1) Waiting for commands...")
    assert kimlik is not None, "aparat: banner ayrıştırılamadı (kapı kör)"
    monkeypatch.setattr(
        fm,
        "manifest_oku",
        lambda **_k: {
            "firmware": {"stm32": {"version": "2.6", "url": "https://example/fw.bin", "sha256": "ab" * 32}},
            "uyumluluk": [{"clientMin": "1.9.51", "clientMax": "", "firmwareMin": "2.5", "firmwareMax": ""}],
        },
    )
    yakilan: list[str] = []
    monkeypatch.setattr(
        fm, "_firmware_uygula", lambda girdi, plan, *a, **k: yakilan.append(plan.hedef_surum) or fm.durum()
    )
    bs._donanim_guncellemesi_safe(SimpleNamespace(stm_kimlik=kimlik, stm_is_connected=True), _Gunluk())
    d = fm.durum()
    assert d["eylem"] == su.FIRMWARE_GUNCELLE, f"aparat: plan yakmayı GEREKTİRMEDİ — kapı kör olurdu: {d}"
    return yakilan, d


#: (donmuş, launcher çocuğu, PEMF_FW_AUTO_UPDATE, yakar mı, otomatikYakma)
_TABLO = [
    # KURULU ÜRÜN (donmuş + launcher çocuğu)
    (True, True, None, True, "varsayilan_acik"),  # Y321: tanımsız = 1
    (True, True, "1", True, "acik"),
    (True, True, " 1 ", True, "acik"),
    (True, True, "0", False, "kapali"),  # kill-switch AYNEN
    (True, True, "", False, "kapali"),
    (True, True, "false", False, "kapali"),
    (True, True, "true", False, "kapali"),
    (True, True, "yes", False, "kapali"),
    # KAYNAK / KLON / TEST / TEZGÂH (Y2) — işaretlerden biri eksik
    (False, False, None, False, "varsayilan_kapali"),
    (False, True, None, False, "varsayilan_kapali"),  # kaynaktan koşu launcher değişkeni taşısa da
    (True, False, None, False, "varsayilan_kapali"),  # donmuş EXE elle (tezgâh) — launcher çocuğu değil
    (False, False, "1", True, "acik"),  # açık '1' her yerde açar (tezgâh tatbikatı)
    (False, False, "0", False, "kapali"),
]


@pytest.mark.parametrize("donmus,launcher,deger,yakar,neden", _TABLO)
def test_KRITIK_OF1d_varsayilan_KURULU_URUNDE_acik_KAYNAKTA_kapali_kill_switch_AYNEN(
    fm, monkeypatch, donmus, launcher, deger, yakar, neden
):
    _ortam(monkeypatch, donmus=donmus, launcher=launcher, deger=deger)
    yakilan, d = _acilis(fm, monkeypatch)
    if yakar:
        assert yakilan == ["2.6"], (
            f"donmuş={donmus} launcher={launcher} {BAYRAK}={deger!r}: kart uyumsuz (2.4 < 2.5) ve otomatik yazım AÇIK olmalıydı — "
            f"plan UYGULANMADI ({d['gerekce']!r})"
        )
    else:
        assert yakilan == [], (
            f"donmuş={donmus} launcher={launcher} {BAYRAK}={deger!r}: otomatik YAZIM uygulandı — kaynak / klon / test / tezgâh (Y2) "
            "ya da açık kapalı değer (kill-switch) yalnız ÖLÇER"
        )
        assert d["uygulandi"] is False, d
    assert d.get("otomatikYakma") == neden, f"/api/health otomatikYakma {d.get('otomatikYakma')!r} ≠ {neden!r}"


def test_KRITIK_OF1d_kapaliyken_gerekce_NEDENI_yeni_varsayilanla_soyler(fm, monkeypatch):
    """H-1.2 + Y321: kapalıyken gerekçe NEDEN kapalı olduğunu söyler — kill-switch ile kaynak varsayılanı AYRI; ikisi de nasıl
    açılacağını (yalnız '1' / kurulu üründe tanımsız) söyler. "Y1: yalnız açık '1' yakar" demez (bayat — kurulu ürün varsayılanı açık)."""
    _ortam(monkeypatch, donmus=True, launcher=True, deger="0")
    _y, d = _acilis(fm, monkeypatch)
    g0 = d["gerekce"]
    assert "otomatik yakma KAPALI" in g0 and "kill-switch" in g0 and "PEMF_FW_AUTO_UPDATE=1" in g0, g0
    _ortam(monkeypatch, donmus=False, launcher=False, deger=None)
    _y, d = _acilis(fm, monkeypatch)
    g1 = d["gerekce"]
    assert "otomatik yakma KAPALI" in g1 and "kurulu üründe" in g1 and "kill-switch" not in g1, g1
    for g in (g0, g1):
        assert "Y1: yalnız açık" not in g, f"bayat gerekçe (Y1 → Y321 değişti): {g!r}"


def test_KARSIT_OF1d_acikken_gerekce_KAPALI_demez(fm, monkeypatch):
    _ortam(monkeypatch, donmus=True, launcher=True, deger=None)
    yakilan, d = _acilis(fm, monkeypatch)
    assert yakilan == ["2.6"] and "otomatik yakma KAPALI" not in d["gerekce"], d


def test_KRITIK_OF1d_yarim_yakma_kaydi_KAPALI_nedeni_yeni_varsayilanla(fm, monkeypatch, tmp_path):
    """Y82 yarım yakma kaydı + otomatik yazım kapalı → karta dokunulmaz, ayrıntı kapalı olma NEDENİNİ söyler (eski: "KAPALI (Y1)")."""
    import json

    monkeypatch.setattr(fm, "_yedek_dizini", lambda: tmp_path)
    (tmp_path / fm.YARIM_YAKMA_DOSYASI).write_text(
        json.dumps({"sha256": "ab" * 32, "hedef": "2.6", "yedek": str(tmp_path / "y.bin"), "zaman": "t"}),
        encoding="utf-8",
    )
    _ortam(monkeypatch, donmus=False, launcher=False, deger=None)
    sonuc = fm._yarim_yakmayi_ele_al("2.4", True, False, None)
    assert sonuc["sonuc"] == "elle" and "kurulu üründe" in sonuc["ayrinti"], sonuc
    assert "KAPALI (Y1)" not in sonuc["ayrinti"], sonuc


@pytest.mark.parametrize("dis_deger", [None, "1"])
def test_KRITIK_OF1d_conftest_suit_ORTAMI_kapali_ceker(tmp_path, dis_deger):
    """Süit (kaynak) her testte `PEMF_FW_AUTO_UPDATE=0` görür (conftest autouse, `monkeypatch` İSTEMEZ — hafıza): kurulu ürün işaretini
    taklit eden bir test bayrağı açıkça vermeden karta YAZMA yoluna giremez. Dış ortamdan bağımsız ölçülür: koşucular (klonda.sh) zaten
    0 verdiği için kapı ÇOCUK pytest'te değişken YOKKEN ve dışarıdan '1' gelirken koşar (gömülü Python PYTHONPATH'i yok saydığı için
    conftest `-p conftest` ile, yol `sys.path`'e elle)."""
    import subprocess
    from pathlib import Path

    testler = Path(__file__).resolve().parent
    backend = testler.parent / "apps" / "backend"
    (tmp_path / "test_cocuk_bayrak.py").write_text(
        "import os\n\ndef test_bayrak():\n    assert os.environ.get('PEMF_FW_AUTO_UPDATE') == '0', os.environ.get('PEMF_FW_AUTO_UPDATE')\n",
        encoding="utf-8",
    )
    ortam = {k: v for k, v in os.environ.items() if k != BAYRAK and not k.startswith("PYTEST_")}
    if dis_deger is not None:
        ortam[BAYRAK] = dis_deger
    betik = (
        "import sys; sys.path[:0] = [sys.argv[1], sys.argv[2]]; import pytest; "
        "sys.exit(pytest.main(['-q', '-p', 'no:cacheprovider', '-p', 'conftest', '--rootdir', sys.argv[3], '-o', 'addopts=', sys.argv[4]]))"
    )
    r = subprocess.run(
        [
            sys.executable,
            "-c",
            betik,
            str(testler),
            str(backend),
            str(tmp_path),
            str(tmp_path / "test_cocuk_bayrak.py"),
        ],
        cwd=str(tmp_path),
        env=ortam,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=300,
    )
    assert r.returncode == 0 and "1 passed" in r.stdout, (
        f"conftest autouse {BAYRAK}=0 çekmiyor (dış değer {dis_deger!r}): rc={r.returncode}\n{r.stdout[-1500:]}\n{r.stderr[-800:]}"
    )


def test_KRITIK_OF1d_saglik_ucu_otomatikYakma_alanini_TASIR(fm, monkeypatch):
    """Yalnız-ek alan: denetimden ÖNCE None, sonra dört değerden biri; `durum()` (sağlık ucu `firmwareGuncelleme`) taşır."""
    assert "otomatikYakma" in fm.durum() and fm.durum()["otomatikYakma"] is None, fm.durum()
    monkeypatch.setattr(fm, "manifest_oku", lambda **_k: None)
    _ortam(monkeypatch, donmus=True, launcher=True, deger=None)
    d = fm.acilis_denetimi(firmware_surum="2.4", stm_bagli=True, uygula=True)
    assert d["eylem"] == su.BEKLE and d["otomatikYakma"] == "varsayilan_acik", d
