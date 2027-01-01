# Author: mertaygn, cglrgrkn
"""KARARSIZ TEST LİSTESİ (Y847): koşullu gece koşularının (`nightly-conditions.yml`) son gecelerinde bir düşüp bir kalkan testler, adıyla.

    python3 tools/ci/ci_flaky.py --depo <sahip/ad> [--bu <süren koşu no>] [--gece 8] [--ozet "$GITHUB_STEP_SUMMARY"]

Kararsız: sonucu son gecelerde en az İKİ kez değişen test (yeşil, kırmızı, yeşil). Bir kez değişen kararsız sayılmaz: bozulmuş ya da düzelmiştir.
Tohum koşunun sırasıdır; listedeki numarayla yinelenir (`TESTKIT_SEED=<no>`). Sonucu okunamayan gece adıyla yazılır, yeşil sayılmaz.
Ucu zaten yeşil olduğu için atlanan gece (`ci_night_no.py`) süit koşturmaz, gece sayılmaz.
ÇIKIŞ: 0 liste yazıldı (kararsız olsa da: bu iş kapı değildir) · 2 hiçbir gece okunamadı. Kapı: `tools/ci/tests/test_ci_flaky.py`.
"""

from __future__ import annotations

import argparse
import json
import sys
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

from ci_red_repeat import _gh, _grupsuz, _konsol_utf8, eser_indir, junit_indir

DOSYA = "nightly-conditions.yml"
ARAYUZ_ESERI, ARAYUZ_DOSYASI = "istemci-jest-sonuc", "jest-sonuc.json"
GECE = 8
KOSUL_ISI = "koşul"  # atlanan gecede bu iş «skipped» biter (kapı: test_nightly_conditions.py)
_ISARET = {True: "🟢", False: "🔴", None: "·"}


def python_sonuclari(junit: Path) -> dict[str, bool]:
    """test → yeşil mi; atlanan test sonuç sayılmaz."""
    sonuc = {}
    for tc in ET.parse(junit).getroot().iter("testcase"):
        etiketler = {c.tag for c in tc}
        if "skipped" not in etiketler:
            ad = f"{tc.get('classname') or ''}::{_grupsuz(tc.get('name') or '')}"
            sonuc[ad] = sonuc.get(ad, True) and not etiketler & {"failure", "error"}
    return sonuc


def arayuz_sonuclari(dosya: Path) -> dict[str, bool]:
    sonuc = {}
    for s in json.loads(dosya.read_text(encoding="utf-8"))["testResults"]:
        yol = s["name"].replace("\\", "/").rpartition("frontend/ui/")[2]
        for t in s["assertionResults"]:
            if t["status"] in ("passed", "failed"):
                ad = f"{yol}::{t['fullName']}"
                sonuc[ad] = sonuc.get(ad, True) and t["status"] == "passed"
    return sonuc


def kararsizlar(geceler: list[dict[str, bool]]) -> dict[str, list[bool | None]]:
    """Eskiden yeniye geceler → {test: sonuç dizisi}; sonucu en az iki kez değişenler. O gece koşmayan test diziyi bölmez."""
    cikti = {}
    for ad in sorted({a for g in geceler for a in g}):
        dizi = [g.get(ad) for g in geceler]
        kosan = [s for s in dizi if s is not None]
        if sum(a != b for a, b in zip(kosan, kosan[1:])) >= 2:
            cikti[ad] = dizi
    return cikti


def atlandi(depo: str, kosu: str) -> bool:
    """Ucu zaten yeşil olduğu için süiti koşturmadan yeşil biten gece mi."""
    isler = json.loads(_gh(["api", f"repos/{depo}/actions/runs/{kosu}/jobs?per_page=100"]))["jobs"]
    return any(i["name"] == KOSUL_ISI and i["conclusion"] == "skipped" for i in isler)


def geceleri_bul(depo: str, kac: int, bu: str | None) -> list[dict]:
    """Eskiden yeniye: süiti koşturmuş son zamanlanmış koşular + süren koşu."""
    yanit = _gh(["api", f"repos/{depo}/actions/workflows/{DOSYA}/runs?status=completed&event=schedule&per_page=100"])
    kosular = []
    for k in json.loads(yanit)["workflow_runs"]:
        if len(kosular) == kac:
            break
        if k["conclusion"] != "success" or not atlandi(depo, str(k["id"])):
            kosular.append({"id": str(k["id"]), "no": k["run_number"]})
    if bu and bu not in {k["id"] for k in kosular}:
        kosular.append({"id": bu, "no": json.loads(_gh(["api", f"repos/{depo}/actions/runs/{bu}"]))["run_number"]})
    return sorted(kosular, key=lambda k: k["no"])[-kac:]


def gece_oku(depo: str, kosu: str) -> tuple[dict[str, bool], list[str]]:
    """(sonuçlar, okunamayan sütunlar)."""
    sonuc, eksik = {}, []
    sutunlar = {
        "Python": lambda g: python_sonuclari(junit_indir(kosu, depo, g)),
        "arayüz": lambda g: arayuz_sonuclari(eser_indir(kosu, depo, g, ARAYUZ_ESERI, ARAYUZ_DOSYASI)),
    }
    for ad, oku in sutunlar.items():
        try:
            with tempfile.TemporaryDirectory() as g:
                sonuc |= oku(Path(g))
        except (RuntimeError, OSError, ValueError, KeyError, ET.ParseError, zipfile.BadZipFile) as e:
            eksik.append(f"{ad}: {str(e)[:120]}")
    return sonuc, eksik


def ozet(kosular: list[dict], sonuclar: list[dict[str, bool]], eksikler: list[list[str]]) -> str:
    satir = [f"## Kararsız testler · son {len(kosular)} gece", ""]
    bulunan = kararsizlar(sonuclar)
    if bulunan:
        satir += ["| Test | Geceler (eskiden yeniye) | Düştüğü tohumlar |", "|---|---|---|"]
        for ad, dizi in bulunan.items():
            tohumlar = ", ".join(str(k["no"]) for k, s in zip(kosular, dizi) if s is False)
            satir.append(f"| `{ad.replace('|', chr(92) + '|')}` | {''.join(_ISARET[s] for s in dizi)} | {tohumlar} |")
        satir += ["", "Yinelemek için düştüğü gecenin koşulu ve `TESTKIT_SEED=<tohum>`: `tools/testkit/README.md`."]
    else:
        satir.append("Yok: sonucu iki kez değişen test görülmedi.")
    satir += [f"- Okunamadı, gece {k['no']}: {e}" for k, liste in zip(kosular, eksikler) for e in liste]
    return "\n".join(satir) + "\n"


def main(argv: list[str] | None = None) -> int:
    _konsol_utf8()
    ap = argparse.ArgumentParser(description="son gecelerde bir düşüp bir kalkan testler")
    ap.add_argument("--depo", required=True)
    ap.add_argument("--bu", help="süren koşunun numarası (henüz tamamlanmadı)")
    ap.add_argument("--gece", type=int, default=GECE)
    ap.add_argument("--ozet", type=Path)
    a = ap.parse_args(argv)
    try:
        kosular = geceleri_bul(a.depo, a.gece, a.bu)
    except (RuntimeError, OSError, ValueError, KeyError) as e:
        print(f"!!! gece koşuları okunamadı: {e}")
        return 2
    okunan = [gece_oku(a.depo, k["id"]) for k in kosular]
    metin = ozet(kosular, [s for s, _ in okunan], [e for _, e in okunan])
    print(metin)
    if a.ozet:
        with a.ozet.open("a", encoding="utf-8", newline="\n") as f:
            f.write(metin)
    return 0 if any(s for s, _ in okunan) else 2


if __name__ == "__main__":
    sys.exit(main())
