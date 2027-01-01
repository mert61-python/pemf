# Author: mertaygn, cglrgrkn
"""Sır taraması (`tests.yml` `sir-taramasi`): gitleaks'i deponun ayarı ve yoksayma listesiyle koşar (2.4.5 Y840).

gitleaks ikisini de kendiliğinden yalnız depo KÖKÜNDE arar; ayar orada değilse sessizce varsayılan kurallarla tarar ve bizim özel
kurallarımız (kart yazılımındaki düşük entropili parolalar) hiç çalışmaz. Bu yüzden ikisi de açık yolla verilir, biri yoksa iş DÜŞER.

Kapsam: itmede yeni commit'ler, çekme isteğinde isteğin commit'leri; elle ve gece koşusunda, yeni dalda ve geçmişi yeniden yazan itmede
bütün geçmiş (bütün dallar). Ortam: GitHub'ın verdiği `GITHUB_EVENT_NAME` + `GITHUB_EVENT_PATH`; ikisi yoksa (yerel koşu) bütün geçmiş.

    python tools/ci/secret_scan.py --gitleaks <ikili>
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

KOK = Path(__file__).resolve().parents[2]
AYAR = "tools/ci/gitleaks/.gitleaks.toml"
YOKSAY = "tools/ci/gitleaks/.gitleaksignore"


def aralik_basi(olay_adi: str, olay: dict, kok: Path) -> str | None:
    """Taranacak commit aralığının başı; None = bütün geçmiş."""
    if olay_adi == "pull_request":
        sha = olay["pull_request"]["base"]["sha"]
    elif olay_adi == "push":
        sha = olay.get("before") or ""
    else:
        return None
    if not sha.strip("0"):
        return None  # yeni dal: önceki uç yok
    var = subprocess.run(["git", "cat-file", "-e", f"{sha}^{{commit}}"], cwd=kok, capture_output=True, timeout=60)
    return sha if var.returncode == 0 else None


def komut(gitleaks: str, bas: str | None) -> list[str]:
    k = [gitleaks, "git", "--no-banner", "--redact", "--verbose", "--config", AYAR, "--gitleaks-ignore-path", YOKSAY]
    return [*k, f"--log-opts={bas}..HEAD"] if bas else k


def main(argv: list[str] | None = None, kok: Path = KOK) -> int:
    a = argparse.ArgumentParser(description="gitleaks'i deponun ayarıyla koşar")
    a.add_argument("--gitleaks", default="gitleaks", help="gitleaks ikilisi (varsayılan: PATH)")
    gitleaks = a.parse_args(argv).gitleaks
    eksik = [y for y in (AYAR, YOKSAY) if not (kok / y).is_file()]
    if eksik:
        print(f"!!! sır taramasının ayarı yok: {eksik}. Ayarsız tarama özel kuralları koşmaz; dosyayı yerine koyun.")
        return 2
    olay_yolu = os.environ.get("GITHUB_EVENT_PATH")
    olay = json.loads(Path(olay_yolu).read_text(encoding="utf-8")) if olay_yolu else {}
    bas = aralik_basi(os.environ.get("GITHUB_EVENT_NAME", ""), olay, kok)
    print(f"sır taraması: {bas[:12] + '..HEAD' if bas else 'bütün geçmiş'}", flush=True)
    return subprocess.run(komut(gitleaks, bas), cwd=kok).returncode


if __name__ == "__main__":
    sys.exit(main())
