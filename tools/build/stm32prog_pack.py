# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""OF1 b (istem 64) · Y321 — KART YAZILIMI YAKICISI (STM32CubeProgrammer CLI) KURULUM PAKETİNDE.

Sahip 25-11: "müşteri bilgisayarı latte panda olcak zaten. kurulum paketimize ekleyelim [yakıcıyı]". LattePanda'da CubeIDE YG2'de
kaldırıldı; yakıcı yalnız PATH / `C:\\ST` / `C:\\Program Files\\STMicroelectronics` altında aranıyordu → müşteri makinesinde YOKTU.

LİSANS (OF1 a, rapor `DENETIM\\OTO-FIRMWARE.md`): SLA0048 Rev4 ikili yeniden dağıtıma izin verir — koşullar: telif bildirimi + koşullar +
feragat dağıtımla birlikte (`doc/` → `tools/stm32prog/doc/`), ST adı tanıtımda kullanılmaz, yalnız ST mikrodenetleyicisiyle kullanılır,
açık kaynak koşullarına SOKULMAZ → ST ikilileri DEPOYA (git) KONMAZ: paketleme anında depo DIŞI kaynaktan (`assets/release/stm32prog/`,
`.gitignore`'da) alınır. Üçüncü taraf bileşenler `docs/licenses/THIRD_PARTY_LICENSES.md` (üreteç `tools/release/license_inventory.py`).

SABİT SÜRÜM: `tools/build/stm32prog_dosyalari.json` (sürüm + her dosyanın sha256 / boyutu). Kaynak listeyle BİREBİR değilse paket
ÜRETİLMEZ (yarım ya da başka sürüm yakıcı sahaya gitmez). Liste pakete de girer (`tools/stm32prog/stm32prog_dosyalari.json`): ürün
(`pemf_backend.update.stm_flash.paketteki_yakici`) exe'yi onunla doğrular.

KATMAN: base-deps (yalnız yakıcı / bağımlılık değişince iner; app katmanında olsaydı HER yayın ~55 MB fazla indirirdi). Mevcut kurulumun
güncellemesinde deps sha'sı değişir → bir kez iner; geri alımda (`runtime.old`) eski deps'le birlikte gider (eski istemci paketteki
yakıcıyı zaten aramaz — bugünkü sıraya düşer). Disk kapısı manifestteki paket boyutundan türetilir (`launcher/core/src/flow.rs::disk_kapisi`).

KULLANIM:
  python tools/build/stm32prog_pack.py hazirla <CubeProgrammer tools dizini> --sla <SLA0048 about.html> [--hedef <dizin>]
  python tools/build/stm32prog_pack.py denetle <base-deps.zip>        # yayın kapısı da bunu kullanır
  python tools/build/stm32prog_pack.py liste-uret <hazır dizin>        # sürüm değişince listeyi yeniden üret
Kaynak yoksa make_base_zip UYARIR (geliştirici derlemesi); yayın kapısı (`tools/release/board_consistency_gate.py`) deps'te yakıcı yoksa DURDURUR.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import sys
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
GUII = HERE.parents[1]
LISTE = HERE / "stm32prog_dosyalari.json"
#: Paket içi yer (`PEMF_Backend` kökü altında) — `pemf_backend.update.stm_flash.PAKET_YAKICI_DIZINI` ile AYNI (kapı ikisini eşler).
ARC_ONEKI = "PEMF_Backend/tools/stm32prog/"
LISTE_ADI = "stm32prog_dosyalari.json"
#: SLA0048 metni CubeProgrammer eklentisinin `tools/` ağacında değil, feature `about.html`'inde — `hazirla --sla` ile bu ada kopyalanır.
SLA_REL = "doc/SLA0048_STM32CubeProgrammer.html"
EXE_REL = "bin/STM32_Programmer_CLI.exe"


#: S-OF.7 (sahip 28-11 "önerdiğinle devam"): YENİDEN DAĞITIM İZNİ. CLI'nin STATİK içe aktardığı SEGGER `JLink_x64.dll` SEGGER lisansıyla
#: (CubeIDE J-Link eklentisi `Doc/LicenseIncGUI.txt` §2: "Any (re)distribution or shipment of the SOFTWARE requires the prior written
#: authorization from SEGGER in each instance" · §3(b)) yazılı izin olmadan dağıtılamaz. Sabit listede `yeniden_dagitim.izin` JSON `true`
#: DEĞİLSE yakıcı YAYIN paketine GİRMEZ (müşteri makinesine bağımsız STM32CubeProgrammer kurulur — ürün `C:\Program Files\STMicroelectronics`
#: altında bulur). İç test derlemesi (OF2 tatbikat kiti) yalnız açık `PEMF_STM32PROG_IC_TEST=1` ile koyar ve "YAYINLANAMAZ" damgalanır;
#: yayın kapısı (`tools/release/board_consistency_gate.py`) izinsiz yakıcı taşıyan deps katmanını DURDURUR.
IC_TEST_ANAHTARI = "PEMF_STM32PROG_IC_TEST"


def dagitim_izni(liste: dict) -> bool:
    """Yeniden dağıtım izni kayıtlı mı (yalnız JSON `true`; alan yok / başka değer = izin YOK — fail-closed)."""
    d = liste.get("yeniden_dagitim")
    return isinstance(d, dict) and d.get("izin") is True


def izin_nedeni(liste: dict) -> str:
    d = liste.get("yeniden_dagitim")
    return str(d.get("neden", "")) if isinstance(d, dict) else "yeniden_dagitim alanı yok"


class YakiciKaynakHatasi(Exception):
    """Kaynak sabit listeyle birebir değil — paket üretilmez."""


def _sha(yol: Path) -> str:
    h = hashlib.sha256()
    with open(yol, "rb") as f:
        for parca in iter(lambda: f.read(1 << 20), b""):
            h.update(parca)
    return h.hexdigest()


def liste_oku(yol: Path | None = None) -> dict:
    """Sabit listeyi okur ve biçimini doğrular (`surum`, `dosyalar` {rel: {sha256, boyut}}, exe + SLA metni listede)."""
    yol = Path(yol or os.environ.get("PEMF_STM32PROG_LISTE") or LISTE)
    veri = json.loads(yol.read_text(encoding="utf-8"))
    if (
        not isinstance(veri, dict)
        or not isinstance(veri.get("surum"), str)
        or not isinstance(veri.get("dosyalar"), dict)
    ):
        raise ValueError(f"{yol}: biçim bozuk (surum / dosyalar)")
    for rel, bilgi in veri["dosyalar"].items():
        if (
            not isinstance(bilgi, dict)
            or len(str(bilgi.get("sha256", ""))) != 64
            or not isinstance(bilgi.get("boyut"), int)
        ):
            raise ValueError(f"{yol}: {rel} girdisi bozuk (sha256 / boyut)")
        if rel.startswith("/") or ".." in rel.split("/") or "\\" in rel:
            raise ValueError(f"{yol}: {rel} göreli ve ileri bölülü olmalı")
    for gerekli in (EXE_REL, SLA_REL):
        if gerekli not in veri["dosyalar"]:
            raise ValueError(f"{yol}: {gerekli} listede yok")
    return veri


def kaynak_hatalari(kaynak: Path, liste: dict) -> list[str]:
    """Kaynak dizindeki her listelenen dosya VAR, boyutu ve sha256'sı AYNI mı — farkların listesi (boş = birebir)."""
    hatalar = []
    for rel, bilgi in sorted(liste["dosyalar"].items()):
        p = Path(kaynak) / rel
        if not p.is_file():
            hatalar.append(f"eksik: {rel}")
        elif p.stat().st_size != bilgi["boyut"]:
            hatalar.append(f"boyut farklı: {rel} ({p.stat().st_size} ≠ {bilgi['boyut']})")
        elif _sha(p) != bilgi["sha256"]:
            hatalar.append(f"sha256 farklı: {rel}")
    return hatalar


def paket_ogeleri(kaynak: Path | None = None, liste_yolu: Path | None = None) -> tuple[list[tuple[str, str]], str]:
    """make_base_zip için (tam yol, arcname) çiftleri + durum metni. Kaynak dizini YOKSA boş liste (UYARI — geliştirici derlemesi; yayın
    kapısı durdurur). Kaynak VAR ama listeyle birebir değilse `YakiciKaynakHatasi` (yarım / başka sürüm paketlenmez)."""
    liste_yolu = Path(liste_yolu or os.environ.get("PEMF_STM32PROG_LISTE") or LISTE)
    kaynak = Path(kaynak or os.environ.get("PEMF_STM32PROG_KAYNAK") or (GUII / "assets" / "release" / "stm32prog"))
    liste = liste_oku(liste_yolu)
    izin = dagitim_izni(liste)
    if not izin and os.environ.get(IC_TEST_ANAHTARI, "").strip() != "1":
        return [], (
            f"İZİNSİZ: yeniden dağıtım izni kayıtlı değil ({izin_nedeni(liste)[:120]}) — yakıcı yayın paketine KONMADI "
            f"(iç test derlemesi: {IC_TEST_ANAHTARI}=1)"
        )
    if not kaynak.is_dir():
        return [], f"YOK: {kaynak} (yakıcısız paket — YAYINLANAMAZ; `stm32prog_pack.py hazirla`)"
    hatalar = kaynak_hatalari(kaynak, liste)
    if hatalar:
        raise YakiciKaynakHatasi(
            f"{kaynak} sabit listeyle ({liste_yolu.name}, sürüm {liste['surum']}) birebir DEĞİL: {hatalar[:8]}"
        )
    ogeler = [(str(kaynak / rel), ARC_ONEKI + rel) for rel in sorted(liste["dosyalar"])]
    ogeler.append((str(liste_yolu), ARC_ONEKI + LISTE_ADI))
    damga = "" if izin else " · İÇ TEST — YAYINLANAMAZ (yeniden dağıtım izni yok)"
    return ogeler, f"VAR: STM32CubeProgrammer {liste['surum']} · {len(liste['dosyalar'])} dosya · {kaynak}{damga}"


def zip_yakici_var(deps_zip: Path, onek: str = ARC_ONEKI) -> bool:
    """Deps katmanı `onek` (varsayılan `ARC_ONEKI`; OF1c st-flash: `stlink_pack.ARC_ONEKI`) altında herhangi bir dosya taşıyor mu."""
    with zipfile.ZipFile(deps_zip) as z:
        return any(a.startswith(onek) for a in z.namelist())


def zip_hatalari(deps_zip: Path, liste: dict, onek: str = ARC_ONEKI, liste_adi: str = LISTE_ADI) -> list[str]:
    """Yayın kapısı: deps katmanı listedeki her dosyayı `onek` altında AYNI sha256 ile + listenin kendisini taşıyor mu (OF1c: st-flash da)."""
    hatalar = []
    try:
        z = zipfile.ZipFile(deps_zip)
    except (OSError, zipfile.BadZipFile) as e:
        return [f"deps katmanı açılamadı: {deps_zip} ({type(e).__name__})"]
    with z:
        adlar = set(z.namelist())
        if onek + liste_adi not in adlar:
            hatalar.append(f"eksik: {onek}{liste_adi}")
        else:
            paketteki = json.loads(z.read(onek + liste_adi).decode("utf-8"))
            if paketteki.get("dosyalar") != liste["dosyalar"]:
                hatalar.append(f"paketteki {liste_adi} depodaki sabit listeyle AYNI değil")
        for rel, bilgi in sorted(liste["dosyalar"].items()):
            ad = onek + rel
            if ad not in adlar:
                hatalar.append(f"eksik: {ad}")
            elif hashlib.sha256(z.read(ad)).hexdigest() != bilgi["sha256"]:
                hatalar.append(f"sha256 farklı: {ad}")
    return hatalar


def hazirla(tools: Path, sla: Path, hedef: Path, liste: dict) -> list[str]:
    """CubeProgrammer `tools/` dizininden listedeki dosyaları `hedef`e kopyalar (SLA metni `sla`dan) ve birebirliği doğrular."""
    hedef = Path(hedef)
    if hedef.exists():
        shutil.rmtree(hedef)
    for rel in sorted(liste["dosyalar"]):
        kaynak = Path(sla) if rel == SLA_REL else Path(tools) / rel
        if not kaynak.is_file():
            continue
        (hedef / rel).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(kaynak, hedef / rel)
    return kaynak_hatalari(hedef, liste)


def liste_uret(dizin: Path, surum: str, onceki: dict) -> dict:
    """Hazır dizinden yeni sabit liste (sürüm değişince) — açıklama ve kaynak bilgisi önceki listeden taşınır."""
    dosyalar = {
        p.relative_to(dizin).as_posix(): {"sha256": _sha(p), "boyut": p.stat().st_size}
        for p in sorted(Path(dizin).rglob("*"))
        if p.is_file()
    }
    return {**{k: v for k, v in onceki.items() if k != "dosyalar"}, "surum": surum, "dosyalar": dosyalar}


def main(argv: list[str] | None = None) -> int:
    for akis in (sys.stdout, sys.stderr):
        try:
            akis.reconfigure(encoding="utf-8", errors="replace")
        except Exception:  # noqa: BLE001 — konsol yeniden yapılandırılamazsa varsayılanla sürer
            pass
    ap = argparse.ArgumentParser(
        description="Kart yazılımı yakıcısı (STM32CubeProgrammer CLI) — paket hazırlığı / denetimi"
    )
    alt = ap.add_subparsers(dest="komut", required=True)
    h = alt.add_parser("hazirla")
    h.add_argument("tools")
    h.add_argument("--sla", required=True)
    h.add_argument("--hedef", default=str(GUII / "assets" / "release" / "stm32prog"))
    d = alt.add_parser("denetle")
    d.add_argument("deps_zip")
    u = alt.add_parser("liste-uret")
    u.add_argument("dizin")
    u.add_argument("--surum", required=True)
    a = ap.parse_args(argv)
    liste = liste_oku()
    if a.komut == "hazirla":
        hatalar = hazirla(Path(a.tools), Path(a.sla), Path(a.hedef), liste)
        hedef_adi = "HAZIR" if not hatalar else "EKSİK / FARKLI"
        print(f"STM32CubeProgrammer {liste['surum']} → {a.hedef}: {hedef_adi} ({len(liste['dosyalar'])} dosya)")
    elif a.komut == "denetle":
        hatalar = zip_hatalari(Path(a.deps_zip), liste)
        print(
            f"deps katmanında yakıcı (STM32CubeProgrammer {liste['surum']}): {'TAMAM' if not hatalar else 'EKSİK / FARKLI'}"
        )
    else:
        yeni = liste_uret(Path(a.dizin), a.surum, liste)
        hedef_liste = Path(os.environ.get("PEMF_STM32PROG_LISTE") or LISTE)
        hedef_liste.write_text(json.dumps(yeni, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print(f"{hedef_liste.name}: {len(yeni['dosyalar'])} dosya · sürüm {a.surum}")
        hatalar = []
    for x in hatalar[:20]:
        print("  !!", x)
    return 1 if hatalar else 0


if __name__ == "__main__":
    sys.exit(main())
