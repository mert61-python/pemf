# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""C1 (istem 91 · Y365 · Y366-4 · PLAN-C §e "kilit değişince yeniden üretme") — ÇEVRİMDIŞI PAKET BAYAT KAPISI.

Paket adı Python + npm + cargo kilitlerinin birleşik SHA'sının ilk 8 hanesini taşır (`tools/python/kilit_hashle.py kilitsha8`). Kilit değişip paket
yeniden üretilmezse internetsiz kurulum ESKİ paketle `kur.ps1`'de "BAYAT" diye durur — bunu yayından ÖNCE yakala. Güncel kilitsha8'in
paketi şu yerlerden birinde olmalı:
  (a) yerel: `<dizin>\\<kilitsha8>\\paket.json` ya da `<dizin>\\pemf-cevrimdisi-<kilitsha8>-p*.zip` (SSD `E:\\PEMF-cevrimdisi`, PEMF_CEVRIMDISI_KAYNAK)
  (b) özel depo sürüm eki: `mert61-python/pemf-ci-modelleri` etiketi `cevrimdisi-<kilitsha8>`, en az bir `pemf-cevrimdisi-<kilitsha8>-p*.zip`
Kipler: `--kip uyari` yoksa UYARI (çıkış 0) · `--kip yayin` yoksa KIRMIZI (çıkış 1; katmanli_yayin_hazirla.ps1 adım 0e).
Üret: `tools\\release\\cevrimdisi_paket.ps1 -Cikti <dizin> -Parcala` → yükle: `gh release create cevrimdisi-<kilitsha8> -R <depo> <parçalar>`.
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

KOK = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(KOK / "tools" / "python"))
import kilit_hashle  # noqa: E402

DEPO = "mert61-python/pemf-ci-modelleri"
SSD = Path("E:/PEMF-cevrimdisi")


def etiket(sha8: str) -> str:
    return f"cevrimdisi-{sha8}"


def yerel_bul(dizinler: list[Path], sha8: str) -> Path | None:
    for d in dizinler:
        if (d / sha8 / "paket.json").is_file():
            return d / sha8
        if d.is_dir() and any(d.glob(f"pemf-cevrimdisi-{sha8}-p*.zip")):
            return d
    return None


def surum_eki(sha8: str, kosucu=subprocess.run) -> bool | None:
    """True: etikette parça eki var · False: etiket / ek yok · None: gh yok ya da erişilemedi (bilinmiyor)."""
    try:
        r = kosucu(
            ["gh", "release", "view", etiket(sha8), "-R", DEPO, "--json", "assets"],
            capture_output=True,
            text=True,
            timeout=60,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    if r.returncode != 0:
        return False if "not found" in (r.stderr or "").lower() else None
    adlar = [a.get("name", "") for a in json.loads(r.stdout or "{}").get("assets", [])]
    return any(a.startswith(f"pemf-cevrimdisi-{sha8}-p") and a.endswith(".zip") for a in adlar)


def main(argv: list[str] | None = None, kosucu=subprocess.run) -> int:
    sys.stdout.reconfigure(errors="replace")  # cp1254 boruda '↔' / '→' çökme yapmasın (kod sayfası kapısı)
    p = argparse.ArgumentParser(prog="cevrimdisi_paket_kapisi.py", description=__doc__.split("\n")[0])
    p.add_argument("--kip", choices=["uyari", "yayin"], default="uyari")
    p.add_argument(
        "--yerel", type=Path, action="append", default=None, help="yerel paket dizini (birden çok verilebilir)"
    )
    p.add_argument("--surum-bakma", action="store_true", help="özel depo sürümüne bakma (ağsız)")
    p.add_argument("--kok", type=Path, default=KOK)
    a = p.parse_args(argv)
    sha8 = kilit_hashle.kilitsha8(a.kok)
    dizinler = list(a.yerel or [SSD]) + (
        [Path(os.environ["PEMF_CEVRIMDISI_KAYNAK"])] if os.environ.get("PEMF_CEVRIMDISI_KAYNAK") else []
    )
    yerel = yerel_bul(dizinler, sha8)
    surum = None if a.surum_bakma else surum_eki(sha8, kosucu)
    print(f"[çevrimdışı paket] kilitsha8 {sha8} · yerel {yerel or 'YOK'} · {DEPO} {etiket(sha8)}: "
          + {True: "VAR", False: "YOK", None: "bilinmiyor"}[surum])  # fmt: skip
    if yerel or surum:
        print("[OK] güncel kilidin çevrimdışı paketi var")
        return 0
    ileti = (f"çevrimdışı paket BAYAT — kilitsha8 {sha8} için paket yok. EYLEM: tools\\release\\cevrimdisi_paket.ps1 -Cikti <dizin> -Parcala; "
             f"sonra gh release create {etiket(sha8)} -R {DEPO} <parçalar> (+ SSD kopyası)")  # fmt: skip
    if a.kip == "yayin":
        print(f"[KIRMIZI] {ileti}")
        return 1
    print(f"[UYARI] {ileti}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
