# -*- coding: utf-8 -*-
# Author: mertaygn
"""`make_manifest` TEK-PARÇA TAZELİK kapısı — doğru şeyi ölçtüğünü kanıtlar.

===============================================================================
KAPININ KORUDUĞU ARIZA (2026-08-09 denetimi)
===============================================================================
Katmanlar (`layers`) bu yayında YENİ üretilmiş ama tek-parça `runtimes` ÖNCEKİ
manifest'ten TAŞINMIŞSA ikisi FARKLI build'lerdendir. Sahada ölçüldü: 53 dosya
farklıydı, `PEMF_Backend.exe` dahil. Yani client ≤1.9.12 `base.zip`ten ESKİ backend'i,
≥1.9.13 `layers`tan YENİ backend'i kuruyordu — **aynı sürüm numarası altında iki farklı
yazılım**. Tıbbi cihazda bir arızanın hangi kodda olduğu bilinemez hale gelir.

===============================================================================
⚠️ KAPININ KENDİSİ 2026-09-11'DE ARIZALANDI — AYNI KÖR NOKTA **DÖRDÜNCÜ** YERDE
===============================================================================
Kapı, "yerelde `base.zip` yok" ile "önceki manifest'ten BAYAT bir base TAŞINIYOR"u aynı
şey sanıyordu. Monolit 1.9.48'de KALICI olarak yayından çıkarıldı → `base.zip` bir daha
asla üretilmiyor → kapı **her yayını bloke etmeye başladı** (1.9.49 yayını burada durdu).
Taşınacak bir tek-parça YOKSA ayrışacak iki yazılım da yoktur.

Aynı kök daha önce ÜÇ yerde bulunmuştu (hepsi 1.9.48'de):
  · launcher `platform_supported`  · bu dosyadaki "hiçbir base paketi yok" kapısı
  · `test_manifest_consistency` paket sayacı
Ortak hata: **tek-parça kopyayı kurulabilirliğin/tazeliğin TEK ölçütü saymak.**

Bu dosya ikisini birden kilitler: kapı BAYAT taşımada hâlâ KIRMIZI, monolitsiz dünyada
ise YEŞİL. Biri olmadan öteki bir regresyon.

⚠️ D4.32 (B-9.5): Windows tek-parçası (`base.zip`) `make_manifest` ASSETS tablosundan çıktı (1.9.48'den beri yayınlanmaz;
önceki manifestteki win-x64 tek-parçası artık TAŞINMAZ). Kapı linux/mac tek-parçaları için AYNEN çalışır → bu dosyanın
senaryoları linux-x64 paketleriyle kurulur.
"""

from __future__ import annotations

import json
import subprocess
import sys
import zipfile
from pathlib import Path

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok

KOK = kok()
BETIK = KOK / "tools" / "release" / "make_manifest.py"


@pytest.fixture(autouse=True)
def _izlenen_kaynak():
    """D5-F (K5-F P3): `tools/release/make_manifest.py` İZLENEN kaynaktır — yoksa atla, `PEMF_CAPRAZ_KAYNAK_ZORUNLU=1`de DÜŞ.

    Eskiden modül düzeyi düz `skipif(not ….exists())` idi: zorunlu kipte de sessizce ATLIYORDU. Dosyadaki HER test okur.
    """
    capraz.atla_yoksa("tools/release/make_manifest.py", izlenen=True)


def _manifest_yaz(dizin: Path, runtimes: dict | None) -> None:
    """Önceki manifest'i kurar. `runtimes` None → monolitsiz dünya (1.9.48 sonrası)."""
    m = {
        "version": "1.9.40",
        "tag": "client-app-v1.9.40",
        "runtimes": runtimes or {},
        "models": {
            "vet": {
                "url": "https://x/vet.zip",
                "sha256": "a" * 64,
                "size": 10,
            }
        },
        "profiles": {
            "vet": {
                "url": "https://x/vet.zip",
                "sha256": "a" * 64,
                "size": 10,
            }
        },
        "layers": {
            "win-x64": {
                "app": {"url": "https://x/base-app.zip", "sha256": "b" * 64, "size": 10},
                "deps": {"url": "https://x/base-deps.zip", "sha256": "c" * 64, "size": 10},
            }
        },
        "launcher": {"version": "1.9.51"},
        "mobile": {"android": {"version": "2.3.34"}},
    }
    for plat, v1 in (("win-x64", "base"), ("linux-x64", "base_linux")):
        if runtimes and plat in runtimes:
            m[v1] = runtimes[plat]
    (dizin / "manifest.json").write_text(json.dumps(m), encoding="utf-8")


def _kos(dizin: Path) -> subprocess.CompletedProcess:
    return subprocess.run(
        [
            sys.executable,
            str(BETIK),
            "--dir",
            str(dizin),
            "--version",
            "1.9.99",
            "--tag",
            "client-app-v1.9.99",
            "--repo",
            "mert61-python/pemf-update",
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        cwd=str(KOK),
    )


def _app_zip(yol: Path, isaret: bytes) -> None:
    """D4.31 (B-9.4): make_manifest app katmanının KURULABİLİR olmasını ister (`PEMF_Backend.exe` + `_app_roots.json`, sağlam zip)
    — eskiden zip OLMAYAN baytlar mühürleniyordu. Gerçek küçük zip; `isaret` EXE içeriğini (dolayısıyla sha'yı) belirler,
    sabit tarih → aynı işaret aynı sha."""
    with zipfile.ZipFile(yol, "w", zipfile.ZIP_STORED) as z:
        for ad, veri in (("PEMF_Backend/PEMF_Backend.exe", isaret), ("PEMF_Backend/_app_roots.json", b'{"roots": []}')):
            z.writestr(zipfile.ZipInfo(ad, date_time=(1980, 1, 1, 0, 0, 0)), veri)


def _paketleri_koy(dizin: Path, monolit: bool) -> None:
    """linux-x64 katman çifti (+ isteğe bağlı tek-parça). Uygulama ikilisi linux'ta uzantısız `PEMF_Backend` (D4.31)."""
    with zipfile.ZipFile(dizin / "base-linux-app.zip", "w", zipfile.ZIP_STORED) as z:
        for ad, veri in (("PEMF_Backend/PEMF_Backend", b"APP"), ("PEMF_Backend/_app_roots.json", b'{"roots": []}')):
            z.writestr(zipfile.ZipInfo(ad, date_time=(1980, 1, 1, 0, 0, 0)), veri)
    with zipfile.ZipFile(dizin / "base-linux-deps.zip", "w", zipfile.ZIP_STORED) as z:  # 4B-2.2: açılabilir deps
        z.writestr(zipfile.ZipInfo("PEMF_Backend/_internal/deps.bin", date_time=(1980, 1, 1, 0, 0, 0)), b"DEPS")
    (dizin / "vet.zip").write_bytes(b"VET")
    if monolit:
        (dizin / "base-linux.zip").write_bytes(b"MONO")


def test_KRITIK_monolit_YOKKEN_manifest_URETILIR(tmp_path):
    """1.9.48 sonrası dünya: tek-parça yayından çıktı, önceki manifest'te de YOK.

    ⚠️ Bu, kapının 2026-09-11'de ürettiği REGRESYONUN kapısıdır: kapı burada kırmızıysa
    **hiçbir yayın yapılamaz** — ve hata mesajı "base.zip üretin" diyerek operatörü
    kaldırılmış bir paketi geri getirmeye yönlendirir.

    MUTASYON: `if not ((prev.get("runtimes") or {}).get(plat)): continue` satırını sil
    → KIRMIZI.
    """
    _manifest_yaz(tmp_path, runtimes=None)
    _paketleri_koy(tmp_path, monolit=False)
    r = _kos(tmp_path)
    assert r.returncode == 0, "monolitsiz dunyada manifest URETILEMEDI -> HICBIR YAYIN YAPILAMAZ.\n" + r.stderr[-1500:]
    m = json.loads((tmp_path / "manifest.json").read_text(encoding="utf-8"))
    assert m["version"] == "1.9.99"
    assert m["layers"]["linux-x64"]["app"]["url"].endswith("client-app-v1.9.99/base-linux-app.zip"), (
        "app katmani TAZELENMEDI"
    )


def test_KRITIK_BAYAT_monolit_tasinirken_kapi_HALA_KIRMIZI(tmp_path):
    """Karşıt kanıt: kapı gevşetildi ama KORUDUĞU şeyi hâlâ koruyor mu?

    Önceki manifest tek-parça TAŞIYOR ama yerelde `base.zip` YOK → taze katmanlar bayat
    bir monolitle aynı sürüm altında yayınlanırdı. Kapı DURMALI.

    ⚠️ Bu iddia olmadan 1. testi geçirmenin en kolay yolu kapıyı tamamen silmek olurdu —
    ve o, 53 dosyalık ayrışmayı geri getirirdi.
    """
    _manifest_yaz(
        tmp_path,
        runtimes={"linux-x64": {"url": "https://x/base-linux.zip", "sha256": "d" * 64, "size": 10}},
    )
    _paketleri_koy(tmp_path, monolit=False)
    r = _kos(tmp_path)
    assert r.returncode != 0, "BAYAT monolit tasinirken manifest YAZILDI -> iki farkli yazilim"
    assert "İKİ FARKLI" in r.stderr or "IKI FARKLI" in r.stderr, f"beklenen gerekce yok:\n{r.stderr[-800:]}"


def test_KRITIK_monolit_de_TAZEYKEN_uretilir(tmp_path):
    """Üçü de yerelde taze → sorun yok, manifest yazılır (eski dünya hâlâ çalışır)."""
    _manifest_yaz(
        tmp_path,
        runtimes={"linux-x64": {"url": "https://x/base-linux.zip", "sha256": "d" * 64, "size": 10}},
    )
    _paketleri_koy(tmp_path, monolit=True)
    r = _kos(tmp_path)
    assert r.returncode == 0, "uc paket de tazeyken manifest uretilemedi:\n" + r.stderr[-1500:]
