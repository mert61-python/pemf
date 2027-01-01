# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""Koşullu gece koşusunun (`nightly-conditions.yml`) koşulunu yazar; koşulların anlamı: `pemf_testkit.run_conditions`.

    python tools/ci/ci_conditions.py "<koşul>" --github-env <dosya>                 koşulu sonraki adımların ortamına yazar
    python tools/ci/ci_conditions.py "<koşul | boş>" --tohum N --github-output <dosya>   `python=…` ve `arayuz=…` çıktıları; boşsa OLAGAN

Yalnız bilinen adlar geçer. Arayüz koşulunda saat dilimi node'un yazımına çevrilir. ÇIKIŞ: 0 tamam · 2 okunamayan koşul.
"""

from __future__ import annotations

import argparse
import re
import sys

#: Olağan gece: 366 gün sonrası (artık yılda da ertesi yıl) + karışık sıra + koşucununkinden (UTC) ve bizimkinden başka saat dilimi.
OLAGAN = "TESTKIT_CLOCK=+366d TESTKIT_SEED={tohum} TZ=NYC5EDT"
#: Arayüzde 22 test dosyası hâlâ yazıldığı sıraya bağlı: her gece kırmızı yanan koşuya kimse bakmaz, seneye kırılacak test de içinde kaybolur.
#: O dosyalar düzelince bu satır silinir, arayüz de karışık sırada koşar (elle istenen koşulda tohum zaten geçer).
OLAGAN_ARAYUZ = "TESTKIT_CLOCK=+366d TZ=NYC5EDT"
#: Windows'un C kitaplığı POSIX yazımını, node bölge adını okur.
DILIMLER = {"UTC0": "UTC", "NYC5EDT": "America/New_York", "KIR-14": "Pacific/Kiritimati", "TRT-3": "Europe/Istanbul"}
_KOSUL = re.compile(
    r"TESTKIT_CLOCK=[\d:.TdhmsT+-]+(@test)?|TESTKIT_(SEED|LOAD)=\d+|TESTKIT_TEMP=1|TZ=[\w/+-]+|LC_ALL=[\w.-]+|PYTEST_XDIST_AUTO_NUM_WORKERS=\d+"
)


def satirlar(kosul: str) -> list[str]:
    parcalar = kosul.split()
    if bozuk := [p for p in parcalar if not _KOSUL.fullmatch(p)]:
        raise ValueError(f"bilinmeyen koşul: {bozuk}")
    return parcalar


def arayuzde(kosul: str) -> str:
    """Aynı koşul, node'un saat dilimi adıyla."""
    return " ".join("TZ=" + DILIMLER[p[3:]] if p.startswith("TZ=") else p for p in satirlar(kosul))


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="koşullu gece koşusu")
    ap.add_argument("kosul")
    ap.add_argument("--tohum", default="1")
    ap.add_argument("--github-env")
    ap.add_argument("--github-output")
    a = ap.parse_args(argv)
    try:
        if a.github_env:
            cikti = satirlar(a.kosul)
        else:
            kosul = a.kosul.strip() or OLAGAN.format(tohum=a.tohum)
            cikti = [f"python={' '.join(satirlar(kosul))}", f"arayuz={arayuzde(a.kosul.strip() or OLAGAN_ARAYUZ)}"]
    except (ValueError, KeyError) as e:
        print(f"!!! koşul okunamadı: {e}", file=sys.stderr)
        return 2
    print("\n".join(cikti))
    with open(a.github_env or a.github_output, "a", encoding="utf-8", newline="\n") as f:
        f.write("".join(s + "\n" for s in cikti))
    return 0


if __name__ == "__main__":
    for akis in (sys.stdout, sys.stderr):
        akis.reconfigure(encoding="utf-8", errors="replace")  # GitHub konsolu cp1252
    sys.exit(main())
