# -*- coding: utf-8 -*-
"""`test_readme_link_and_count_not_stale` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import functools
import re
import subprocess
from pathlib import Path

#: Bayt bayt başka depodan alınan ağaç (hocanın Studio'su; `SHA256SUMS`): belgeleri kendi deposunun yollarını anar, burada düzeltilmez.
VERBATIM_UPSTREAM = "frontend/dema-simulator/upstream/"


@functools.lru_cache(maxsize=8)
def _izlenen(kok: str) -> tuple[frozenset[str], frozenset[str]]:
    """(izlenen dosyalar, izlenen dosyaların bütün üst dizinleri) — TEMİZ AĞAÇ, `git ls-files -z`.

    ⚠️ Kök çözülemezse (git yok / depo değil) SESSİZCE boş küme DÖNMEZ: boş küme her bağlantıyı
    kırık sayardı ama `_md_dosyalari` de boşalıp vakum kapısına düşerdi — hata burada verilir.
    """
    sonuc = subprocess.run(["git", "ls-files", "-z"], cwd=kok, capture_output=True, timeout=180)
    if sonuc.returncode != 0:
        raise AssertionError(f"git ls-files {kok} içinde çalışmadı (rc={sonuc.returncode}): {sonuc.stderr[:300]!r}")
    dosyalar = frozenset(x.decode("utf-8") for x in sonuc.stdout.split(b"\x00") if x)
    dizinler = {""}
    for yol in dosyalar:
        parca = yol.split("/")[:-1]
        for i in range(1, len(parca) + 1):
            dizinler.add("/".join(parca[:i]))
    return dosyalar, frozenset(dizinler)


def _cit_disi(metin: str) -> str:
    """Kod çiti (```) içindeki satırları BOŞLUĞA çevir — kod, belge bağlantısı değildir.

    ⚠️ Satır-içi kod (`...`) SİLİNMEZ: bağlantı etiketleri kod içerir
    (`[`icon_master/`](...)`) ve silinince etiket kaybolur.
    """
    out, cit, nl = [], False, chr(10)
    for satir in metin.splitlines(keepends=True):
        if satir.lstrip().startswith("```"):
            cit = not cit
            out.append(" " * (len(satir) - 1) + nl)
            continue
        out.append((" " * (len(satir) - 1) + nl) if cit else satir)
    return "".join(out)


def gitignore_disliyor_mu(kok: Path, yol: str) -> bool:
    """Yolu DEPONUN `.gitignore`'u mu dışlıyor (index'e bakmadan)?

    ⚠️ 4-A inc. 4A-2.10: `check-ignore --no-index -q` `.git/info/exclude` ve `core.excludesFile` (makineye özgü — CI'ın temiz
    klonunda YOK) kurallarını da sayar → kural yalnız oradaysa kapı yerelde YEŞİL, CI'da KIRMIZI. `-v` karar veren deseni ve
    kaynağını verir; yalnız depo içi bir `.gitignore` kaynağı sayılır. `-v` NEGASYON (`!`) eşleşmesinde de çıkış 0 verir (ölçüldü)."""
    r = subprocess.run(
        ["git", "check-ignore", "--no-index", "-v", yol],
        cwd=kok,
        capture_output=True,
        timeout=60,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    m = re.match(r"^(.*):(\d+):(.*)\t", r.stdout)
    if r.returncode != 0 or not m:
        return False
    kaynak, desen = m.group(1).strip('"').replace("\\", "/"), m.group(3)
    return (
        (kaynak == ".gitignore" or kaynak.endswith("/.gitignore"))
        and not kaynak.startswith((".git/", "/"))
        and (":" not in kaynak)
        and not desen.startswith("!")
    )


def _sahte_depo(kok: Path, izlenen: dict[str, str], izlenmeyen: dict[str, str], gitignore: bytes = b"") -> Path:
    """tmp_path'te gerçek bir git deposu: `izlenen` index'e eklenir, `izlenmeyen` yalnız diskte durur.

    `.gitignore` BAYT olarak yazılır (Windows checkout'u gibi CRLF + boş satır her işletim sisteminde aynı kalsın).
    """
    subprocess.run(["git", "init", "-q", str(kok)], check=True, timeout=60)
    for ad, icerik in {**izlenen, **izlenmeyen}.items():
        (kok / ad).parent.mkdir(parents=True, exist_ok=True)
        (kok / ad).write_text(icerik, encoding="utf-8")
    if gitignore:
        (kok / ".gitignore").write_bytes(gitignore)
        izlenen = {**izlenen, ".gitignore": ""}
    subprocess.run(["git", "-C", str(kok), "add", "--", *izlenen], check=True, timeout=60)
    _izlenen.cache_clear()
    return kok
