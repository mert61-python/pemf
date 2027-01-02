# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""GECE KOŞUSU ATLAMA KARARI (Y470 · Y877): aynı uç GitHub'da bir kez koşar.

Zamanlanmış gece koşusu, dal ucu (`github.sha`) zaten yeşil TAM koşmuşsa hemen ve yeşil biter: «atlandı, zaten yeşil: <koşu no>».
  · `nightly.yml`: uçtaki itme, elle ve gece koşuları sayılır (`tests.yml` + `nightly.yml`).
  · `nightly-conditions.yml`: yalnız kendi zamanlanmış koşuları sayılır; olağan koşu başka tarihin, sıranın, saat diliminin yerine geçmez.
Yeşil koşu: başarıyla bitmiş ve TAM kip eseri (`ci_contract.json` → `tam_kip_isareti`) olan koşu. Hızlı koşu, atlanmış gece ve tam süit
koşturmayan deneme de yeşil biter, ama eseri yoktur: SAYILMAZ.
KOŞAR: uç yeni · uçta biten son koşu kırmızı / iptal / zaman aşımı (R4-E.2) · GitHub'a sorulamadı (emin değilsek test kaçmaz) ·
zamanlanmış olmayan her olay (elle tetikleme açık istektir, GitHub'a sorulmaz).

Kullanım: python3 tools/ci/ci_night_no.py --olay <event_name> --sha <sha> --depo <sahip/ad> [--dosya nightly.yml] [--cikti <yol>] [--ozet <yol>]
Çıktı: `kos=true|false` (`--cikti` = `$GITHUB_OUTPUT`) + gerekçe (TR + EN; `--ozet` = `$GITHUB_STEP_SUMMARY`). Çıkış her kararda 0.
Kapılar: tools/ci/tests/test_CT2c_nightly_skips_unchanged.py · tools/ci/tests/test_R4E2_night_skip_checks_last_finished_run.py
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import ci_state

#: gece iş akışı → (koşuları sayılan iş akışları, sayılan olaylar). `pull_request` koşusu ucu değil birleştirme commit'ini ölçer.
SAYILAN = {
    "nightly.yml": (("tests.yml", "nightly.yml"), frozenset({"push", "workflow_dispatch", "schedule"})),
    "nightly-conditions.yml": (("nightly-conditions.yml",), frozenset({"schedule"})),
}


def biten_kosular(depo: str, dosya: str, sha: str) -> list[dict]:
    """Uçta biten ve sayılan koşular, son biten önce."""
    dosyalar, olaylar = SAYILAN[dosya]
    kosular = []
    for d in dosyalar:
        yanit = ci_state._gh(
            ["api", f"repos/{depo}/actions/workflows/{d}/runs?head_sha={sha}&status=completed&per_page=100"]
        )
        kosular += [k for k in json.loads(yanit)["workflow_runs"] if k["head_sha"] == sha and k["event"] in olaylar]
    return sorted(kosular, key=lambda k: k["updated_at"], reverse=True)


def karar(olay: str, sha: str, depo: str, dosya: str) -> tuple[bool, str]:
    """→ (koş mu, gerekçe TR / EN)."""
    if olay != "schedule":
        return True, f"koşar: olay '{olay}', açık istek / runs: explicit request ({olay})"
    try:
        eser = ci_state.sozlesme_oku()["tam_kip_isareti"]["eser"]
        for k in biten_kosular(depo, dosya, sha.strip().lower()):
            if k["conclusion"] != "success":
                return True, (
                    f"koşar: uçta biten son koşu yeşil değil ({k['id']} {k['conclusion']}) / "
                    f"runs: latest completed run on this commit is not green ({k['id']})"
                )
            if eser in ci_state.kosu_eserleri(depo, str(k["id"])):
                return False, f"atlandı, zaten yeşil: {k['id']} / skipped, already green: {k['id']}"
    except (*ci_state.OKUMA_HATALARI, TypeError) as e:
        return True, f"koşar: GitHub'a sorulamadı ({str(e)[:200] or type(e).__name__}) / runs: could not ask GitHub"
    return True, f"koşar: {sha[:12]} ucunda yeşil tam koşu yok / runs: no green full run on this commit"


def main(argv: list[str] | None = None) -> int:
    ci_state._konsol_utf8()
    p = argparse.ArgumentParser(description="gece koşusu atlama kararı")
    p.add_argument("--olay", required=True)
    p.add_argument("--sha", required=True)
    p.add_argument("--depo", required=True)
    p.add_argument("--dosya", default="nightly.yml", choices=sorted(SAYILAN))
    p.add_argument("--cikti", type=Path)
    p.add_argument("--ozet", type=Path)
    a = p.parse_args(argv)
    kos, neden = karar(a.olay, a.sha, a.depo, a.dosya)
    satir = f"kos={'true' if kos else 'false'}"
    print(satir)
    print(neden)
    for yol, metin in ((a.cikti, satir), (a.ozet, neden)):
        if yol:
            with yol.open("a", encoding="utf-8", newline="\n") as f:
                f.write(metin + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
