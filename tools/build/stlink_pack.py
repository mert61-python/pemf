# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""OF1c (istem 64) · Y347 — AÇIK LİSANSLI KART YAZILIMI YAKICISI (stlink-org stlink `st-flash`, BSD-3-Clause) KURULUM PAKETİNDE.

Sahip 28-11 (Y347): STM32CubeProgrammer CLI SEGGER `JLink_x64.dll`'ini statik içe aktarıyor, SEGGER lisansı yazılı izinsiz dağıtımı
yasaklıyor → yayın paketine GİREMEZ (S-OF.7, `stm32prog_pack.py`). Kalıcı çözüm açık lisanslı yakıcı: `st-flash` + `st-info` (ST-Link'leri
seri numarasıyla listeler, T-b) — "tezgâhta (OF2) doğrulanırsa pakete o girer".

LİSANS (rapor `DENETIM\\OTO-FIRMWARE.md` OF1c a): stlink BSD-3-Clause — ikili yeniden dağıtımda telif bildirimi + koşullar + feragat
belgede (`doc/LICENSE-stlink.md` = depodaki `tools/build/stlink_LICENSE.md`; ayrıca `docs/licenses/THIRD_PARTY_LICENSES.md`). Windows ikilileri libusb
1.0.30'u (LGPL-2.1-or-later) STATİK taşır → st-flash'ın ve libusb'nin tam kaynağı + yazılı kaynak teklifi `docs/licenses/THIRD_PARTY_LICENSES.md` LGPL
bölümünde (kullanıcı değiştirilmiş libusb ile yeniden derleyebilir, LGPL-2.1 §6). İkililer DEPOYA KONMAZ (depo dışı `assets/release/stlink/`).

SABİT SÜRÜM: `tools/build/stlink_dosyalari.json` — resmî zip'in (`kaynak`) sha256 + boyutu ve pakete giren her dosyanın sha256 / boyutu.
Zip listeyle aynı değilse HİÇBİR dosya açılmaz; açılan küme listeyle birebir değilse paket ÜRETİLMEZ. Liste pakete de girer
(`tools/stlink/stlink_dosyalari.json`): ürün (`pemf_backend.update.stm_flash.paketteki_stflash`) HER dosyayı onunla doğrular.

TEZGÂH DOĞRULAMASI (Y347): listede `tezgah_dogrulamasi.dogrulandi` JSON `true` DEĞİLSE make_base_zip st-flash'ı YALNIZ iç test derlemesine
(`PEMF_STLINK_IC_TEST=1`, OF2 tatbikat kiti) koyar ve "YAYINLANAMAZ" damgalar; kart tutarlılık kapısı (`tools/release/board_consistency_gate.py`)
o deps katmanını DURDURUR. Doğrulanınca (OF2 3 / 6. adımlar) bayrak `true` olur → st-flash yayın paketinin yakıcısıdır.

KATMAN: base-deps (`stm32prog_pack` ile aynı gerekçe: yakıcı değişmedikçe yeniden inmez; ~2,6 MB).

KULLANIM:
  python tools/build/stlink_pack.py hazirla <resmî stlink-1.9.0-x86_64-w64-mingw32.zip> [--hedef <dizin>]
  python tools/build/stlink_pack.py denetle <base-deps.zip>
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import sys
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
GUII = HERE.parents[1]
sys.path.insert(0, str(HERE))
from stm32prog_pack import YakiciKaynakHatasi, _sha, kaynak_hatalari  # noqa: E402
from stm32prog_pack import zip_hatalari as _zip_hatalari

LISTE = HERE / "stlink_dosyalari.json"
#: Paket içi yer (`PEMF_Backend` kökü altında) — `pemf_backend.update.stm_flash.PAKET_STLINK_DIZINI` ile AYNI (kapı ikisini eşler).
ARC_ONEKI = "PEMF_Backend/tools/stlink/"
LISTE_ADI = "stlink_dosyalari.json"
EXE_REL = "bin/st-flash.exe"
INFO_REL = "bin/st-info.exe"
#: BSD-3 metni resmî zip'te YOK → depodaki birebir kopyadan (stlink v1.9.0 `LICENSE.md`); satır sonu LF'ye normalleşir (checkout'tan bağımsız sha).
LISANS_REL = "doc/LICENSE-stlink.md"
LISANS_KAYNAK = HERE / "stlink_LICENSE.md"
IC_TEST_ANAHTARI = "PEMF_STLINK_IC_TEST"
_HEX64 = re.compile(r"[0-9a-f]{64}")


def dagitim_izni(liste: dict) -> bool:
    """Yeniden dağıtım izni kayıtlı mı (yalnız JSON `true`; alan yok / başka değer = izin YOK — fail-closed)."""
    d = liste.get("yeniden_dagitim")
    return isinstance(d, dict) and d.get("izin") is True


def tezgah_dogrulandi(liste: dict) -> bool:
    """Y347: st-flash tezgâhta (OF2) doğrulandı mı (yalnız JSON `true`; yoksa doğrulanmamış — yayın paketine girmez)."""
    d = liste.get("tezgah_dogrulamasi")
    return isinstance(d, dict) and d.get("dogrulandi") is True


def liste_oku(yol: Path | None = None) -> dict:
    """Sabit listeyi okur ve biçimini doğrular (`surum`, `kaynak` {url, sha256, boyut, ust_dizin}, `dosyalar` {rel: {sha256, boyut}})."""
    yol = Path(yol or os.environ.get("PEMF_STLINK_LISTE") or LISTE)
    veri = json.loads(yol.read_text(encoding="utf-8"))
    if (
        not isinstance(veri, dict)
        or not isinstance(veri.get("surum"), str)
        or not isinstance(veri.get("dosyalar"), dict)
    ):
        raise ValueError(f"{yol}: biçim bozuk (surum / dosyalar)")
    k = veri.get("kaynak")
    if (
        not isinstance(k, dict)
        or not all(isinstance(k.get(a), str) for a in ("url", "ust_dizin"))
        or not _HEX64.fullmatch(str(k.get("sha256", "")))
        or not isinstance(k.get("boyut"), int)
    ):
        raise ValueError(f"{yol}: kaynak (resmî zip: url / sha256 / boyut / ust_dizin) bozuk")
    for rel, bilgi in veri["dosyalar"].items():
        if (
            not isinstance(bilgi, dict)
            or not _HEX64.fullmatch(str(bilgi.get("sha256", "")))
            or not isinstance(bilgi.get("boyut"), int)
        ):
            raise ValueError(f"{yol}: {rel} girdisi bozuk (sha256 / boyut)")
        if rel.startswith("/") or ".." in rel.split("/") or "\\" in rel:
            raise ValueError(f"{yol}: {rel} göreli ve ileri bölülü olmalı")
    for gerekli in (EXE_REL, INFO_REL, LISANS_REL):
        if gerekli not in veri["dosyalar"]:
            raise ValueError(f"{yol}: {gerekli} listede yok")
    return veri


def hazirla(resmi_zip: Path, hedef: Path, liste: dict) -> list[str]:
    """Resmî zip'in sha256 + boyutu listeyle AYNIYSA listedeki dosyaları (yalnız onları) `hedef`e açar, lisansı depodan koyar ve birebirliği
    doğrular (fark listesi; boş = birebir). Zip tutmazsa `YakiciKaynakHatasi` — HİÇBİR dosya açılmaz."""
    resmi_zip, hedef = Path(resmi_zip), Path(hedef)
    k = liste["kaynak"]
    bulunan = _sha(resmi_zip)
    if bulunan != k["sha256"] or resmi_zip.stat().st_size != k["boyut"]:
        raise YakiciKaynakHatasi(
            f"{resmi_zip.name}: resmî sürüm eseri DEĞİL (sha256 {bulunan[:16]}… / {resmi_zip.stat().st_size} B ≠ listedeki "
            f"{k['sha256'][:16]}… / {k['boyut']} B) — {k['url']}"
        )
    if hedef.exists():
        shutil.rmtree(hedef)
    with zipfile.ZipFile(resmi_zip) as z:
        adlar = set(z.namelist())
        for rel in sorted(liste["dosyalar"]):
            if rel == LISANS_REL:
                govde = LISANS_KAYNAK.read_bytes().replace(b"\r\n", b"\n")
            elif k["ust_dizin"] + rel in adlar:
                govde = z.read(k["ust_dizin"] + rel)
            else:
                continue
            (hedef / rel).parent.mkdir(parents=True, exist_ok=True)
            (hedef / rel).write_bytes(govde)
    return kaynak_hatalari(hedef, liste)


def paket_ogeleri(kaynak: Path | None = None, liste_yolu: Path | None = None) -> tuple[list[tuple[str, str]], str]:
    """make_base_zip için (tam yol, arcname) çiftleri + durum metni. İzin yoksa / tezgâhta doğrulanmamışsa (iç test anahtarı yoksa) / kaynak
    dizini yoksa boş liste. Kaynak VAR ama listeyle birebir değilse `YakiciKaynakHatasi` (yarım / başka sürüm paketlenmez)."""
    liste_yolu = Path(liste_yolu or os.environ.get("PEMF_STLINK_LISTE") or LISTE)
    kaynak = Path(kaynak or os.environ.get("PEMF_STLINK_KAYNAK") or (GUII / "assets" / "release" / "stlink"))
    liste = liste_oku(liste_yolu)
    if not dagitim_izni(liste):
        return [], "İZİNSİZ: yeniden dağıtım izni kayıtlı değil — st-flash pakete KONMADI"
    dogrulandi = tezgah_dogrulandi(liste)
    if not dogrulandi and os.environ.get(IC_TEST_ANAHTARI, "").strip() != "1":
        return [], (
            f"TEZGÂHTA DOĞRULANMADI (Y347 — istem 64 OF2) — st-flash {liste['surum']} yayın paketine KONMADI "
            f"(iç test derlemesi: {IC_TEST_ANAHTARI}=1)"
        )
    if not kaynak.is_dir():
        return [], f"YOK: {kaynak} (`python tools/build/stlink_pack.py hazirla <resmî zip>`)"
    hatalar = kaynak_hatalari(kaynak, liste)
    if hatalar:
        raise YakiciKaynakHatasi(
            f"{kaynak} sabit listeyle ({liste_yolu.name}, sürüm {liste['surum']}) birebir DEĞİL: {hatalar[:8]}"
        )
    ogeler = [(str(kaynak / rel), ARC_ONEKI + rel) for rel in sorted(liste["dosyalar"])]
    ogeler.append((str(liste_yolu), ARC_ONEKI + LISTE_ADI))
    damga = "" if dogrulandi else " · İÇ TEST — YAYINLANAMAZ (tezgâhta doğrulanmadı — Y347)"
    return ogeler, f"VAR: st-flash {liste['surum']} · {len(liste['dosyalar'])} dosya · {kaynak}{damga}"


def zip_yakici_var(deps_zip: Path) -> bool:
    """Deps katmanı `tools/stlink/` altında herhangi bir dosya taşıyor mu."""
    with zipfile.ZipFile(deps_zip) as z:
        return any(a.startswith(ARC_ONEKI) for a in z.namelist())


def zip_hatalari(deps_zip: Path, liste: dict) -> list[str]:
    """Yayın kapısı: deps katmanı listedeki her dosyayı `tools/stlink/` altında AYNI sha256 ile + listenin kendisini taşıyor mu."""
    return _zip_hatalari(deps_zip, liste, ARC_ONEKI, LISTE_ADI)


def main(argv: list[str] | None = None) -> int:
    for akis in (sys.stdout, sys.stderr):
        try:
            akis.reconfigure(encoding="utf-8", errors="replace")
        except Exception:  # noqa: BLE001 — konsol yeniden yapılandırılamazsa varsayılanla sürer
            pass
    ap = argparse.ArgumentParser(
        description="Açık lisanslı kart yazılımı yakıcısı (stlink st-flash) — paket hazırlığı / denetimi"
    )
    alt = ap.add_subparsers(dest="komut", required=True)
    h = alt.add_parser("hazirla")
    h.add_argument("resmi_zip")
    h.add_argument("--hedef", default=str(GUII / "assets" / "release" / "stlink"))
    d = alt.add_parser("denetle")
    d.add_argument("deps_zip")
    a = ap.parse_args(argv)
    liste = liste_oku()
    if a.komut == "hazirla":
        hatalar = hazirla(Path(a.resmi_zip), Path(a.hedef), liste)
        print(
            f"st-flash {liste['surum']} → {a.hedef}: {'HAZIR' if not hatalar else 'EKSİK / FARKLI'} ({len(liste['dosyalar'])} dosya)"
        )
    else:
        hatalar = zip_hatalari(Path(a.deps_zip), liste)
        print(f"deps katmanında st-flash {liste['surum']}: {'TAMAM' if not hatalar else 'EKSİK / FARKLI'}")
    for x in hatalar[:20]:
        print("  !!", x)
    return 1 if hatalar else 0


if __name__ == "__main__":
    sys.exit(main())
