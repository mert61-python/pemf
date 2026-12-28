# Author: mertaygn, cglrgrkn
"""Ölü satır kapısı: `raise` / `return` / `continue` / `break` ALTINDA kalan, hiç çalışmayan satır KIRMIZI.

    python tools/ci/dead_line_gate.py      çıkış 0 temiz · 1 ölü satır ya da karşılığı kalmamış istisna · 2 ölçülemedi

Kapsam aracı bu satırları SAYMAZ (coverage 7.15 ile ölçüldü), "değişen satır %100" kapısı görmez. AI Pro'nun süre sayacını açan
satır böyle bir `raise`in altına düşmüştü: bütün süit yeşilken sayaç hiç açılmıyordu (H4-1.1).
"""

from __future__ import annotations

import ast
import subprocess
import sys
from pathlib import Path

KOK = Path(__file__).resolve().parents[2]
#: Depoda ~2 300 Python dosyası var. Çok daha azı görülüyorsa liste eksiktir; boş küme "temiz" sayılmaz.
EN_AZ_DOSYA = 1500
#: "yol: satır metni" → gerekçe. Satır düzelince istisna KIRMIZI olur ve silinir.
ISTISNALAR = {
    "backend/server/src/pemf_backend/api/ai_router.py: _surus_muhasebesi.basla(_muhasebe_sid())  "
    "# BG60 · Y776: süre ilk sürüşle işlemeye başlar": "H4-1.1: düzeltmesi ve testleri d24/sunucu dalında (DS4)",
}
_CIKIS = (ast.Raise, ast.Return, ast.Continue, ast.Break)


def olu_satirlar(kaynak: str) -> list[tuple[int, str]]:
    """(satır no, satır metni) — bloktan çıkan deyimin ardından gelen ilk deyim."""
    satirlar, cikti = kaynak.splitlines(), []
    for dugum in ast.walk(ast.parse(kaynak)):
        for alan in ("body", "orelse", "finalbody"):
            govde = getattr(dugum, alan, None)
            if not isinstance(govde, list):  # lambda ve koşullu ifadenin gövdesi liste değildir
                continue
            for once, sonra in zip(govde, govde[1:]):
                uretec = isinstance(sonra, ast.Expr) and isinstance(sonra.value, (ast.Yield, ast.YieldFrom))
                if isinstance(once, _CIKIS) and not uretec:  # `return; yield` = bilinçli boş üreteç
                    cikti.append((sonra.lineno, satirlar[sonra.lineno - 1].strip()))
    return sorted(cikti)


def bulgular(kok: Path, yollar: list[str], istisnalar: dict[str, str]) -> list[str]:
    cikti, kullanilan = [], set()
    for yol in yollar:
        for no, metin in olu_satirlar((kok / yol).read_text(encoding="utf-8-sig")):
            anahtar = f"{yol}: {metin}"
            if anahtar in istisnalar:
                kullanilan.add(anahtar)
            else:
                cikti.append(f"{yol}:{no}  hiç çalışmaz: {metin[:110]}")
    return cikti + [f"ölü istisna (satır düzeldi, istisnayı silin): {a}" for a in istisnalar if a not in kullanilan]


def dosyalar(kok: Path) -> list[str]:
    """İzlenen + henüz eklenmemiş (yok sayılmayan) Python dosyaları."""
    r = subprocess.run(
        ["git", "ls-files", "-z", "-co", "--exclude-standard", "--", "*.py"], cwd=kok, capture_output=True, timeout=180
    )
    if r.returncode != 0:
        raise RuntimeError(r.stderr.decode("utf-8", "replace")[-300:])
    return sorted({y for y in r.stdout.decode("utf-8").split("\0") if y and (kok / y).exists()})


def main(kok: Path = KOK, istisnalar: dict[str, str] | None = None, en_az: int = EN_AZ_DOSYA) -> int:
    for akis in (sys.stdout, sys.stderr):
        if hasattr(akis, "reconfigure"):
            akis.reconfigure(encoding="utf-8", errors="replace")
    try:
        yollar = dosyalar(kok)
        if len(yollar) < en_az:
            raise RuntimeError(f"yalnız {len(yollar)} Python dosyası görüldü (en az {en_az} beklenir): liste eksik")
        bulgu = bulgular(kok, yollar, ISTISNALAR if istisnalar is None else istisnalar)
    except (OSError, RuntimeError, SyntaxError, UnicodeDecodeError, subprocess.SubprocessError) as e:
        print(f"[HATA] ölçülemedi: {e}")
        return 2
    for b in bulgu:
        print(f"[KIRMIZI] {b}")
    if bulgu:
        return 1
    print(f"[OK] {len(yollar)} Python dosyası: hiç çalışmayan satır yok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
