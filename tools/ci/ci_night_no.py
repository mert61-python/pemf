# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""GECE KOŞUSU ATLAMA KARARI (S-CI0912b · Y470, istem 110 R0) — değişmemiş varsayılan dalda tam süit her gece YENİDEN koşmaz.

`nightly.yml` (gece-tam-suit) her gece varsayılan dalın ucunda ~1 sa 20 dk tam süit koşuyordu; dal günlerce değişmese de. Karar:
  · olay `schedule` VE dal ucu (`--sha`, iş akışında `github.sha`) == son BAŞARILI gece koşusunun `head_sha`'sı → ATLA (`kos=false`;
    `tam` işi atlanır, koşu YEŞİL biter — tools/ci/ci_state.py gece uyarısı da yeşil görür)
  · elle tetikleme (`workflow_dispatch`) ve diğer her olay → KOŞ (açık istek)
  · son başarılı koşu hiç yok / sorulamadı (gh yok, ağ, yetki) → KOŞ (fail-safe: emin değilsek test KAÇMAZ)
Son koşu KIRMIZIYSA o sha "başarılı" sayılmaz → aynı uçta ertesi gece yeniden koşar: R4-E.2 (istem 120 R2) — atlamadan önce iş akışının
SON TAMAMLANAN koşusu da sorulur; yeşil değilse (aynı sha'da sonradan kırmızı elle koşu, iptal, zaman aşımı) ya da sorulamazsa KOŞAR
(eskiden yalnız son BAŞARILI sha'ya bakılıyor, sonraki kırmızı atlamanın yeşili altında kayboluyordu).
Çıktı: `kos=true|false` (`--cikti` = `$GITHUB_OUTPUT`'a eklenir) + gerekçe satırı (TR + EN). Çıkış kodu her kararda 0.
Kullanım: python3 tools/ci/ci_night_no.py --olay <event_name> --sha <sha> --depo <sahip/ad> [--dosya nightly.yml] [--cikti <yol>]
Kapı: tools/ci/tests/test_CT2c_nightly_skips_unchanged.py
"""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path


def _gh_jq(yol: str, jq: str) -> str | None:
    """`gh api <yol> --jq <jq>` çıktısı (kırpılmış); gh yok / hata / boş → None."""
    gh = shutil.which("gh")
    if not gh:
        return None
    try:
        r = subprocess.run(
            [gh, "api", yol, "--jq", jq],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=120,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    cikti = (r.stdout or "").strip()
    return cikti if r.returncode == 0 and cikti else None


def son_basarili_sha(depo: str, dosya: str) -> str | None:
    """İş akışının (varsayılan dal dahil bütün dallardaki) son BAŞARILI koşusunun head_sha'sı; hiç yok / sorulamadı → None."""
    return _gh_jq(
        f"repos/{depo}/actions/workflows/{dosya}/runs?status=success&per_page=1", '.workflow_runs[0].head_sha // ""'
    )


def son_tamamlanan(depo: str, dosya: str) -> tuple[str, str] | None:
    """R4-E.2: iş akışının SON TAMAMLANAN koşusu (head_sha, conclusion); hiç yok / sorulamadı / eksik yanıt → None."""
    cikti = _gh_jq(
        f"repos/{depo}/actions/workflows/{dosya}/runs?status=completed&per_page=1",
        '.workflow_runs[0] | "\\(.head_sha // "") \\(.conclusion // "")"',
    )
    parca = (cikti or "").split()
    return (parca[0], parca[1]) if len(parca) == 2 else None


def karar(olay: str, uc_sha: str, son_sha: str | None, son_kosu: tuple[str, str] | None) -> tuple[bool, str]:
    """→ (koş mu, gerekçe). Yalnız zamanlanmış koşu, uç == son başarılı sha VE son tamamlanan koşu yeşilse (R4-E.2) atlar."""
    if olay != "schedule":
        return True, f"olay '{olay}' — açık istek, koşar / explicit run ({olay}) — runs"
    if not son_sha:
        return True, "son başarılı gece koşusu yok / sorulamadı — koşar / no known successful nightly run — runs"
    if son_sha.lower() == uc_sha.strip().lower():
        if son_kosu is None or son_kosu[1] != "success":
            durum = "bilinmiyor / unknown" if son_kosu is None else f"{son_kosu[0][:12]} {son_kosu[1]}"
            return True, (
                f"son tamamlanan gece koşusu yeşil değil ({durum}) — aynı uçta yeniden koşar / "
                "latest completed nightly run not green — runs again"
            )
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
    p.add_argument("--dosya", default="nightly.yml")
    p.add_argument("--cikti", default="")
    a = p.parse_args(argv)
    son = son_basarili_sha(a.depo, a.dosya) if a.olay == "schedule" else None
    # R4-E.2: son tamamlanan koşu yalnız atlama söz konusuyken sorulur (uç farklıysa zaten koşar)
    ayni = bool(son) and son.lower() == a.sha.strip().lower()
    son_kosu = son_tamamlanan(a.depo, a.dosya) if ayni else None
    kos, neden = karar(a.olay, a.sha, son, son_kosu)
    satir = f"kos={'true' if kos else 'false'}"
    if a.cikti:
        with Path(a.cikti).open("a", encoding="utf-8") as f:
            f.write(satir + "\n")
    print(satir)
    print(neden)
    return 0


if __name__ == "__main__":
    sys.exit(main())
