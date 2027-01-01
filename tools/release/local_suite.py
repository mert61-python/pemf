# -*- coding: utf-8 -*-
"""Y877 — yayın makinesinde koşan test kümesi: yalnız BU bilgisayarın koşabildikleri.

Tam Python süiti GitHub'da koşar (manifest onun yeşilini ister: make_manifest.py). Yerelde kalan:
  · `local_suite.json` → `gruplar`: paket, kurucu (NSIS / Inno derleyicisi), güvenlik duvarı ve kimlik kasası dosyaları,
  · GitHub'ın atladıkları: `tools/ci/ci_skipped_ledger.json`'daki Y kayıtları (kurucu EXE, APK, base-deps.zip, sevk ağacı …) ve bu
    makinede koşabilen P kayıtları (`ortamda_kosabilir`). Defterden TÜRETİLİR: deftere giren yeni kayıt kendiliğinden kümeye girer.
Geriye kalan P kayıtları ne GitHub'da ne burada koşar; gerekçeleri defterdedir (`kosmayanlar`). Hiçbir test iki yerde birden SESSİZCE düşmez.

KULLANIM: python tools/release/local_suite.py   → pytest hedefleri (satır başına bir; ASCII)
Çıkış 0 = küme yazıldı; eksik dosya / boş küme / okunamayan defter → 2 (prerelease_suite.ps1 DURUR).
Kapı: tools/build/tests/test_Y877_local_suite.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

KOK = Path(__file__).resolve().parents[2]
TABLO = "tools/release/local_suite.json"
DEFTER = "tools/ci/ci_skipped_ledger.json"

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "ci"))
import ci_red_repeat  # noqa: E402


def _oku(kok: Path, yol: str) -> dict:
    return json.loads((kok / yol).read_text(encoding="utf-8"))


def burada_kosar(kayit: dict) -> bool:
    """Defter kaydı bu bilgisayarda koşabilir mi: Y (yayın eseri burada üretilir) ya da ortamı uygun P."""
    return kayit["sinif"] == "Y" or kayit.get("ortamda_kosabilir") is True


def kosmayanlar(kok: Path = KOK) -> list[dict]:
    """GitHub'ın atladığı ve burada da koşmayan kayıtlar (hepsi gerekçeli P)."""
    return [k for k in _oku(kok, DEFTER)["kayitlar"] if not burada_kosar(k)]


def _dugum(kimlik: str, kok: Path) -> str:
    """junit kimliği (`a.b.test_x::test_ad`) → pytest hedefi. Komut satırında bozulacak ad (boşluk, ASCII dışı) → dosyanın tamamı."""
    sinif, _, ad = kimlik.partition("::")
    dosya, siniflar = ci_red_repeat._dosya(sinif, kok)
    if dosya is None:
        raise ValueError(f"defterdeki test dosyası yok: {kimlik}")
    dugum = "::".join([dosya, *siniflar, *([ad] if ad else [])])
    return dugum if dugum.isascii() and not any(c.isspace() for c in dugum) else dosya


def hedefler(kok: Path = KOK) -> list[str]:
    """Kümenin pytest hedefleri: önce gruplar, sonra (dosyası bir grupta olmayan) defter kayıtları; tekrarsız."""
    dosyalar = [d for grup in _oku(kok, TABLO)["gruplar"].values() for d in grup]
    eksik = [d for d in dosyalar if not (kok / d).is_file()]
    if eksik:
        raise ValueError(f"{TABLO}: dosya yok: {', '.join(eksik)}")
    defter = [_dugum(k["test"], kok) for k in _oku(kok, DEFTER)["kayitlar"] if burada_kosar(k)]
    tam = {*dosyalar, *(d for d in defter if "::" not in d)}
    sonuc = list(dict.fromkeys([*dosyalar, *(d for d in defter if d in tam or d.split("::")[0] not in tam)]))
    if not sonuc:
        raise ValueError("yerel küme BOŞ")
    return sonuc


def main() -> int:
    try:
        liste = hedefler()
    except (OSError, ValueError, KeyError) as e:
        print(f"[YEREL-KUME] kume kurulamadi: {e!a}", file=sys.stderr)
        return 2
    print("\n".join(liste))
    return 0


if __name__ == "__main__":
    sys.exit(main())
