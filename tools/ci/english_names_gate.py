# Author: mertaygn, cglrgrkn
"""Dosya ve klasör adı kapısı (C12, Y773): depodaki adlar İngilizcedir; Türkçe adlı yol KIRMIZI.

    python tools/ci/english_names_gate.py      çıkış 0 temiz · 1 Türkçe ad ya da ölü istisna · 2 ölçülemedi

Ad, `_ - .` ve büyük harf geçişinden sözcüklere bölünür. Türkçe sayılan: Türkçe harf taşıyan yol, `english_names_gate.json`
içindeki `kokler`den biriyle başlayan ya da `sozcukler`de olan sözcük. Bulgu kimlikleri (Y128, D224, INC-A-3 …) serbesttir.
Dosyanın İÇİ denetlenmez: işlev / değişken adları, yorumlar ve ekran metinleri Türkçe kalır.
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

KOK = Path(__file__).resolve().parents[2]
KURAL = Path(__file__).with_suffix(".json")
#: Depoda ~4 600 dosya var. Çok daha azı görülüyorsa liste eksiktir; boş küme "temiz" sayılmaz.
EN_AZ_DOSYA = 4000

_GECIS = re.compile(r"(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])")
_TURKCE_HARF = re.compile("[çğıöşüÇĞİÖŞÜ]")


def sozcukler(yol: str) -> list[str]:
    return [s.lower() for s in re.findall(r"[A-Za-z]+", _GECIS.sub(" ", yol))]


def turkce_parcalar(yol: str, kural: dict) -> list[str]:
    """Yoldaki Türkçe parçalar (boş liste: ad temiz)."""
    if _TURKCE_HARF.search(yol):
        return sorted(set(_TURKCE_HARF.findall(yol)))
    kokler, tam = tuple(kural["kokler"]), set(kural["sozcukler"])
    return [s for s in sozcukler(yol) if s in tam or s.startswith(kokler)]


def bulgular(yollar: list[str], kural: dict) -> list[str]:
    istisnalar = {i["desen"]: re.compile(i["desen"]) for i in kural["istisnalar"]}
    kullanilan: set[str] = set()
    cikti = []
    for yol in yollar:
        parcalar = turkce_parcalar(yol, kural)
        if not parcalar:
            continue
        muaf = [d for d, r in istisnalar.items() if r.fullmatch(yol)]
        kullanilan.update(muaf)
        if not muaf:
            cikti.append(f"{yol}  ← Türkçe: {', '.join(parcalar)}")
    cikti += [f"ölü istisna (karşılığı kalmadı, satırı silin): {d}" for d in istisnalar if d not in kullanilan]
    return cikti


def dosyalar(kok: Path) -> list[str]:
    """İzlenen + henüz eklenmemiş (yok sayılmayan) yollar."""
    r = subprocess.run(
        ["git", "ls-files", "-z", "-co", "--exclude-standard"], cwd=kok, capture_output=True, timeout=180
    )
    if r.returncode != 0:
        raise RuntimeError(r.stderr.decode("utf-8", "replace")[-300:])
    return sorted({y for y in r.stdout.decode("utf-8").split("\0") if y and (kok / y).exists()})


def main(kok: Path = KOK, kural_yolu: Path = KURAL, en_az: int = EN_AZ_DOSYA) -> int:
    for akis in (sys.stdout, sys.stderr):
        if hasattr(akis, "reconfigure"):
            akis.reconfigure(encoding="utf-8", errors="replace")
    try:
        yollar = dosyalar(kok)
    except (OSError, RuntimeError, subprocess.SubprocessError) as e:
        print(f"[HATA] dosya listesi alınamadı: {e}")
        return 2
    if len(yollar) < en_az:
        print(f"[HATA] yalnız {len(yollar)} dosya görüldü (en az {en_az} beklenir): liste eksik, ad denetlenmedi")
        return 2
    bulgu = bulgular(yollar, json.loads(kural_yolu.read_text(encoding="utf-8")))
    for b in bulgu:
        print(f"[KIRMIZI] {b}")
    if bulgu:
        print("Dosyaya İngilizce ad verin (kural: docs/FOLDER-LAYOUT-PLAN.md «Yeni dosya nereye»).")
        return 1
    print(f"[OK] {len(yollar)} dosya: adlar İngilizce")
    return 0


if __name__ == "__main__":
    sys.exit(main())
