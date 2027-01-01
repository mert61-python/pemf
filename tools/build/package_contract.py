# -*- coding: utf-8 -*-
"""PAKET SÖZLEŞMESİ — derleme tarafı (C0 · Y364 · PLAN-C §b C0-2 / C0-3).

Paket içi yolların TEK tablosu `backend/server/src/pemf_backend/common/package_paths.py`'dir (çalışma anı okuyucusu da onu kullanır); bu modül onu dosya
yolundan yükler (ürün paketlerinin `__init__`'ini koşturmadan) ve derleme tarafının bilmesi gerekenleri ekler:
  * KAYNAK → HEDEF eşlemesi (bugünkü kaynak düzeni; C aşamaları yalnız KAYNAK sütununu değiştirir, hedef sabit kalır),
  * hangi girdinin ZORUNLU (git'te izlenen — yoksa derleme DURUR) hangisinin ÜRETİLEN (git dışı; kaynak-yalnız worktree'de ve CI'da yok,
    yayın paketinde yokluğu `tools/ci/package_path_base.py` ile KIRMIZI) olduğu,
  * `KORUMALI_PAKET` (kod koruması) — eskiden adı 7 yerde literal yazılıydı: biri değişip öbürü unutulursa spec `a.pure` filtresi HİÇBİR
    ŞEYİ çıkarmaz, korunan modüller PYZ'de okunur bytecode kalır ve eski adı arayan kapılar YEŞİL yanardı (PLAN-C §b spec notu).
    Kapılar artık bu sabiti okur ve BOŞ HEDEFTE KIRMIZI yanar (`koruma_denetle`).

Komut satırı (build_backend_exe.ps1 kullanır):
    python tools/build/package_contract.py korumali-paket            # sabitin değerini yazar
    python tools/build/package_contract.py koruma-denetle <dist>     # <dist> = …/PEMF_Backend ; 0 = korumalı + dolu
Kapı: tools/ci/tests/test_C0_package_contract_one_table.py
"""

from __future__ import annotations

import importlib.util
import os
import sys
from pathlib import Path
from types import ModuleType


def _depo_koku(bas: Path) -> Path:
    """Depo kökü işaretle bulunur (sabit derinlik C taşımasında sessizce kayar)."""
    for aday in (bas, *bas.parents):
        if (aday / "pyproject.toml").is_file() and (
            aday / "backend" / "server" / "src" / "pemf_backend" / "common" / "package_paths.py"
        ).is_file():
            return aday
    raise RuntimeError(
        f"depo kökü bulunamadı ({bas}): pyproject.toml + backend/server/src/pemf_backend/common/package_paths.py işareti yok"
    )


KOK = _depo_koku(Path(__file__).resolve())


def _yollari_yukle(kok: Path) -> ModuleType:
    yol = kok / "backend" / "server" / "src" / "pemf_backend" / "common" / "package_paths.py"
    # Ad, dosyanın GERÇEK modül adı: coverage bir dosyayı ölçüp ölçmeyeceğine ilk yürütmede karar verir. Takma adla yürütülünce aynı süreçte sonra
    # koşan testlerin bu dosyadaki satırları "koşmadı" sayılıyordu (C12). `sys.modules`a konmaz: derleme sunucu paketini yüklemez.
    tanim = importlib.util.spec_from_file_location("pemf_backend.common.package_paths", yol)
    modul = importlib.util.module_from_spec(tanim)
    tanim.loader.exec_module(modul)
    return modul


PY = _yollari_yukle(KOK)
KORUMALI_PAKET: str = PY.KORUMALI_PAKET
ESKI_KORUMALI_PAKET: str = PY.ESKI_KORUMALI_PAKET

# Kaynak ağacında korumalı paketin dizini (depo köküne göre; C9: eski adı `ai_hub`, kökteydi). Paket hedefi bu değerden
# TÜRETİLMEZ (eskiden `os.path.relpath(root, project_path)` idi → kaynak taşınınca `_internal` yolu sessizce değişirdi).
KORUMALI_KAYNAK = "backend/ai/src/pemf_ai"
# Model DÜZENİ ad alanı (`assets/models/ai_models/ai_hub/<modül>/…`, profil zipleri, `ai_models_sha256.json` anahtarları, D4.27 / Y369
# tabloları). Kod paketinin adı değil VERİ ad alanıdır: C9'da `KORUMALI_PAKET` `pemf_ai` oldu, bu DEĞİŞMEDİ (PLAN-C §b tablo #6).
MODEL_DUZENI_ONEKI: str = PY.MODEL_AD_ALANI
# Korumalı paketin dizininde durup SEVK EDİLMEYEN kaynak klasörleri (git dışı test girdileri — PLAN-C §b K3).
KORUMALI_SEVK_DISI = ("PEMF_AI_Test_Girdileri",)

# Git'te İZLENEN girdiler: kaynak (depo köküne göre) → paket hedefi (`_internal`'a göre; '.' = `_internal` kökü). Yoksa derleme DURUR.
ZORUNLU_GIRDILER: tuple[tuple[str, str], ...] = (
    ("backend/server/config", PY.CONFIG),
    ("infra/deploy", PY.DEPLOY),
    ("backend/server/bin/mosquitto", PY.MOSQUITTO),
    ("backend/server/bin/nssm", PY.NSSM),
    (KORUMALI_KAYNAK, KORUMALI_PAKET),
    *((kaynak_rel, ".") for kaynak_rel in PY.KAYNAK_DOSYASI.values()),  # sürüm dosyaları: `_internal/` kökü (Y840)
    ("assets/release/firmware_uyum.json", PY.KART_YAZILIMI),
    ("assets/release/firmware-images", PY.KART_YAZILIMI + "/firmware-images"),
)
# EXE simgesinin kaynağı (git'te izlenir; pakete DOSYA olarak girmez, EXE'nin içine gömülür). Yoksa PyInstaller öntanımlı simgeyle
# SESSİZCE derlerdi (`icon=None`) → zorunlu girdiler gibi derlemeyi durdurur (C4, istem 91).
EXE_SIMGESI = "assets/brand/icons/pemf_heart_emf_icon.ico"
# ÜRETİLEN / dış girdiler (git DIŞI: web dışa aktarımı, DEMA derlemesi, elle eklenen cloudflared). Kaynak-yalnız worktree'de ve CI'da
# yoktur → spec DURDURMAZ, adını basar; yayın paketinde yoklukları paket yol tabanında KIRMIZI (app / deps yol listesi birebir değil).
URETILEN_GIRDILER: tuple[tuple[str, str], ...] = (
    *(
        (kaynak_rel, hedef_rel) for hedef_rel, kaynak_rel in PY.KAYNAK_KARSILIGI.items()
    ),  # web arayüzü + DEMA (C6: tek tablo)
    ("backend/server/bin/cloudflared", PY.CLOUDFLARED),
)

# Korumalı paketin sevk ağacında KORUMALI sayılan biçimleri (Windows `.pyd`, şifreli `.pyenc`, Linux / macOS `.so`).
KORUMALI_UZANTILAR = (".pyd", ".pyenc", ".so")


def kaynak(kok: str | os.PathLike, rel: str) -> str:
    return os.path.join(os.fspath(kok), *rel.split("/"))


def zorunlu_eksikler(kok: str | os.PathLike) -> list[str]:
    """İzlenen zorunlu girdilerden kaynakta OLMAYANLAR (boş liste = tamam)."""
    girdiler = [rel for rel, _hedef in ZORUNLU_GIRDILER] + [EXE_SIMGESI]
    return [rel for rel in girdiler if not os.path.exists(kaynak(kok, rel))]


def uretilen_eksikler(kok: str | os.PathLike) -> list[str]:
    """Üretilen / dış girdilerden kaynakta OLMAYANLAR (bilgi; yayın paketinde paket yol tabanı yakalar)."""
    return [rel for rel, _hedef in URETILEN_GIRDILER if not os.path.exists(kaynak(kok, rel))]


def hedef(rel_hedef: str) -> str:
    """Paket hedefini spec'in `datas` biçimine çevir ('/' → os.sep; '.' aynen)."""
    return rel_hedef.replace("/", os.sep)


def korumali_hedef(dist: str | os.PathLike) -> Path:
    """Sevk ağacında korumalı paketin dizini (`<dist>/_internal/<KORUMALI_PAKET>`)."""
    return Path(dist) / "_internal" / KORUMALI_PAKET


def koruma_denetle(dist: str | os.PathLike) -> list[str]:
    """Sevk ağacında kod korumasının GERÇEKTEN uygulandığını denetle; sorun listesi döner (boş = tamam).

    BOŞ HEDEF KIRMIZIDIR: dizin yoksa ya da içinde korumalı (.pyd / .pyenc / .so) modül yoksa koruma kapıları eskiden "düz .py yok"
    diyerek YEŞİL yanıyordu (yanlış ad / taşınmış hedef / paketlenmemiş kaynak hep aynı yeşili verirdi)."""
    taban = korumali_hedef(dist)
    if not taban.is_dir():
        return [
            f"korumalı paket hedefi YOK: {taban} (KORUMALI_PAKET={KORUMALI_PAKET!r} — yanlış ad ya da spec paketlemedi)"
        ]
    korumali, duz = 0, []
    for p in taban.rglob("*"):
        if not p.is_file():
            continue
        if p.name.endswith(KORUMALI_UZANTILAR):
            korumali += 1
        elif p.suffix == ".py" and p.name != "__init__.py":
            duz.append(p.relative_to(taban).as_posix())
    sorunlar = []
    if korumali == 0:
        sorunlar.append(
            f"korumalı paket hedefi BOŞ: {taban} içinde .pyd / .pyenc / .so modül 0 — koruma ölçülemez, kapı yeşil sayılmaz"
        )
    if duz:
        sorunlar.append(f"korumasız düz .py {len(duz)} (ilk 5: {duz[:5]})")
    return sorunlar


def main(argv: list[str]) -> int:
    if argv[:1] == ["korumali-paket"]:
        print(KORUMALI_PAKET)
        return 0
    if len(argv) == 2 and argv[0] == "koruma-denetle":
        sorunlar = koruma_denetle(argv[1])
        for s in sorunlar:
            print(f"[paket-sozlesmesi] KIRMIZI: {s}")
        if not sorunlar:
            print(f"[paket-sozlesmesi] koruma tamam: _internal/{KORUMALI_PAKET} dolu, düz .py yok")
        return 1 if sorunlar else 0
    print("kullanım: package_contract.py korumali-paket | koruma-denetle <dist>")
    return 2


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
