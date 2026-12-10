# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""GECE KOŞUSU ATLAMA KARARI (S-CI0912b · Y470, istem 110 R0) — değişmemiş varsayılan dalda tam süit her gece YENİDEN koşmaz.

`gece.yml` (gece-tam-suit) her gece varsayılan dalın ucunda ~1 sa 20 dk tam süit koşuyordu; dal günlerce değişmese de. Karar:
  · olay `schedule` VE dal ucu (`--sha`, iş akışında `github.sha`) == son BAŞARILI gece koşusunun `head_sha`'sı → ATLA (`kos=false`;
    `tam` işi atlanır, koşu YEŞİL biter — scripts/ci_durum.py gece uyarısı da yeşil görür)
  · elle tetikleme (`workflow_dispatch`) ve diğer her olay → KOŞ (açık istek)
  · son başarılı koşu hiç yok / sorulamadı (gh yok, ağ, yetki) → KOŞ (fail-safe: emin değilsek test KAÇMAZ)
Son koşu KIRMIZIYSA o sha "başarılı" sayılmaz → aynı uçta ertesi gece yeniden koşar.
Çıktı: `kos=true|false` (`--cikti` = `$GITHUB_OUTPUT`'a eklenir) + gerekçe satırı (TR + EN). Çıkış kodu her kararda 0.
Kullanım: python3 scripts/ci_gece_atla.py --olay <event_name> --sha <sha> --depo <sahip/ad> [--dosya gece.yml] [--cikti <yol>]
Kapı: tests/test_CT2c_gece_degismemis_dalda_ATLAR.py
"""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path


def son_basarili_sha(depo: str, dosya: str) -> str | None:
    """İş akışının (varsayılan dal dahil bütün dallardaki) son BAŞARILI koşusunun head_sha'sı; hiç yok / sorulamadı → None."""
    gh = shutil.which("gh")
    if not gh:
        return None
    try:
        r = subprocess.run(
            [
                gh,
                "api",
                f"repos/{depo}/actions/workflows/{dosya}/runs?status=success&per_page=1",
                "--jq",
                '.workflow_runs[0].head_sha // ""',
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=120,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    sha = (r.stdout or "").strip()
    return sha if r.returncode == 0 and sha else None


def karar(olay: str, uc_sha: str, son_sha: str | None) -> tuple[bool, str]:
    """→ (koş mu, gerekçe). Yalnız zamanlanmış koşu ve uç == son başarılı sha ise atlar."""
    if olay != "schedule":
        return True, f"olay '{olay}' — açık istek, koşar / explicit run ({olay}) — runs"
    if not son_sha:
        return True, "son başarılı gece koşusu yok / sorulamadı — koşar / no known successful nightly run — runs"
    if son_sha.lower() == uc_sha.strip().lower():
        return False, (
            f"dal ucu {uc_sha[:12]} son başarılı gece koşusuyla AYNI — tam süit atlandı / "
            f"branch tip unchanged since the last successful nightly run — full suite skipped"
        )
    return True, (
        f"dal ucu {uc_sha[:12]} son başarılı koşudan ({son_sha[:12]}) farklı — koşar / branch tip changed since the last "
        "successful nightly run — runs"
    )


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="S-CI0912b gece koşusu atlama kararı")
    p.add_argument("--olay", required=True)
    p.add_argument("--sha", required=True)
    p.add_argument("--depo", required=True)
    p.add_argument("--dosya", default="gece.yml")
    p.add_argument("--cikti", default="")
    a = p.parse_args(argv)
    son = son_basarili_sha(a.depo, a.dosya) if a.olay == "schedule" else None
    kos, neden = karar(a.olay, a.sha, son)
    satir = f"kos={'true' if kos else 'false'}"
    if a.cikti:
        with Path(a.cikti).open("a", encoding="utf-8") as f:
            f.write(satir + "\n")
    print(satir)
    print(neden)
    return 0


if __name__ == "__main__":
    sys.exit(main())
