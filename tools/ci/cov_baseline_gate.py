# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""KAPSAM TABANI KAPISI (CT1 f-2 / g · istem 66 · Y311 / Y325 / Y326 · Y439) — Python paketlerinin toplamı tabanın ALTINA inemez.

Taban `tools/ci/cov_baseline.json`'da (makinece okunur; insan okur tablo `DENETIM\\KAPSAM-TABANI.md`). Bu betik pytest-cov'un bıraktığı
birleşik `.coverage` verisinden iki Python paketini ölçer:
  sunucu — `pyproject.toml [tool.coverage]` raporu AYNEN (pemf_ai `report.omit` ile toplam DIŞINDA)
  pemf_ai — Y326: ürün yolu ÖLÇÜLÜR (`run.source`'ta), kendi tabanı var; dışarıdakiler `run.omit`te gerekçeli (JSON `pemf_ai.disarida`)
ve fark kapsamı kapısının (`tools/ci/diff_cov.py --covjson`) okuyacağı birleşik JSON raporunu (sunucu + pemf_ai; yollar depo
köküne göre TEK anlamlı — Cobertura XML paket köküne göre yazar, `__init__.py` adları çakışır) yazar.

Y439 (sahip 05-12: "Değişende %100, toplamda tolerans"): pytest adımı kapsam yüzünden DÜŞMEZ (CI'da `--cov-fail-under=0`); paket
toplamını YALNIZ bu kapı karşılaştırır. Taban yüzdesi bu toplamda en çok `izin_verilen()` kapsanmayan satıra izin verir; ölçülen
kapsanmayan satır bunu en çok `python_tolerans.kapsanmayan_satir` (10) kadar AŞARSA → GEÇER + UYARI (GitHub `::warning` + iş özetinde
kapsanmayan satırlar — sıraya / ortama bağlı ölçüm gürültüsü görünür kalır, düzeltilir); daha fazlası → KIRMIZI. Taban DÜŞÜRÜLMEZ
(Y311): tolerans gürültü payıdır, tabanı indirmez. Değişen satırlar (fark kapsamı) %100 AYNEN — toleranssız.
Jest / vitest eşikleri kendi yapılandırmalarında JSON'dan okunur; cargo eşiği iş akışında (`--fail-under-lines`) — tutarlılık:
tools/ci/tests/test_CT1f_cov_baseline_lock.py · tools/ci/tests/test_YC1c_Y439_cov_tolerance.py.
Kullanım: python tools/ci/cov_baseline_gate.py [--veri .coverage] [--json coverage.json] [--taban <json>] [--yalniz-json]
ÇIKIŞ: 0 = her paket tabanda ya da tolerans içinde (uyarıyla) · 1 = tolerans üstü · 2 = veri / taban / tolerans okunamadı (kör kapı).
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys
import tempfile
from pathlib import Path
from typing import NamedTuple

KOK = Path(__file__).resolve().parents[2]
TABAN = KOK / "tools" / "ci" / "cov_baseline.json"
AI_DESENI = "*/pemf_ai/*"
#: C9: `pemf_ai.recommendation` (eski `ai` paketi) SUNUCU toplamında ölçülür (%100 taban) — AI tabanına karışırsa sunucu tabanı sessizce daralırdı.
AI_DISI = "*/pemf_ai/recommendation/*"
TOLERANS_ANAHTARI = "python_tolerans"
#: İş özetinde paket başına en çok bu kadar kapsanmayan satır listelenir (pemf_ai binlerce açık satır taşır — tamamı kapsam eserinde).
OZET_LISTE_EN_COK = 60


class Olcum(NamedTuple):
    yuzde: float
    toplam: int  # ölçülen satır (deyim)
    eksik: int  # kapsanmayan satır
    satirlar: tuple[str, ...] = ()  # "yol:satır" (depo köküne göre)


def taban_oku(yol: Path = TABAN) -> dict:
    return json.loads(yol.read_text(encoding="utf-8"))["paketler"]


def tolerans_oku(yol: Path = TABAN) -> int:
    deger = int(json.loads(yol.read_text(encoding="utf-8"))[TOLERANS_ANAHTARI]["kapsanmayan_satir"])
    if deger < 0:
        raise ValueError(f"{TOLERANS_ANAHTARI}.kapsanmayan_satir negatif: {deger}")
    return deger


def _rapor(cov, cikti: Path, **secenek) -> Olcum:
    yuzde = cov.json_report(outfile=str(cikti), **secenek)
    veri = json.loads(cikti.read_text(encoding="utf-8"))
    satirlar = tuple(
        f"{Path(ad).as_posix()}:{n}" for ad, d in sorted(veri["files"].items()) for n in d.get("missing_lines", [])
    )
    t = veri["totals"]
    return Olcum(float(yuzde), int(t["num_statements"]), int(t["missing_lines"]), satirlar)


def olc(veri: Path, birlesik: Path | None, ayar: Path = KOK / "pyproject.toml") -> dict[str, Olcum]:
    """`.coverage` → {"sunucu": Olcum, "pemf_ai": Olcum}; `birlesik` verilirse sunucu + pemf_ai birleşik JSON raporunu yazar."""
    import coverage

    cov = coverage.Coverage(data_file=str(veri), config_file=str(ayar))
    cov.load()
    with tempfile.TemporaryDirectory() as g:
        sunucu = _rapor(cov, Path(g) / "s.json")
        # omit verilince yapılandırmanın report.omit'i (pemf_ai) YERİNE geçer → yalnız pemf_ai raporlanır
        pemf_ai = _rapor(cov, Path(g) / "a.json", include=[AI_DESENI], omit=["*/__pycache__/*", AI_DISI])
    if birlesik is not None:
        cov.json_report(outfile=str(birlesik), omit=["*/__pycache__/*", "*/tests/*"])
    return {"sunucu": sunucu, "pemf_ai": pemf_ai}


def izin_verilen(toplam: int, taban_yuzde: float) -> int:
    """Taban yüzdesinin `toplam` satırda izin verdiği en çok kapsanmayan satır (aşağı; %100 tabanda 0)."""
    return int(math.floor(round(toplam * (100.0 - taban_yuzde) / 100.0, 6)))


def karsilastir(olcum: dict[str, Olcum], taban: dict, tolerans: int) -> tuple[list[str], list[str]]:
    """(kırmızı, uyarı) iletileri — ikisi de boş = paketler tabanda. Artış ≤ tolerans → uyarı (geçer), fazlası → kırmızı."""
    kirmizi: list[str] = []
    uyari: list[str] = []
    for ad, o in olcum.items():
        t = float(taban[ad]["satir"])
        izin = izin_verilen(o.toplam, t)
        artis = o.eksik - izin
        if artis <= 0:
            continue
        ileti = (
            f"{ad}: ölçülen %{o.yuzde:.2f} — kapsanmayan {o.eksik} / {o.toplam} satır; taban %{t:.2f} en çok {izin} kapsanmayan "
            f"satıra izin verir → +{artis}"
        )
        if artis <= tolerans:
            uyari.append(
                f"{ileti} ≤ {tolerans} (Y439 ölçüm gürültüsü payı) — GEÇER; satırları kapatın, taban DÜŞÜRÜLMEZ"
            )
        else:
            kirmizi.append(f"{ileti} > {tolerans} — test ekleyerek kapatın (eşik DÜŞÜRÜLMEZ, Y311 / Y439)")
    return kirmizi, uyari


def ozet_yaz(
    yol: Path, olcum: dict[str, Olcum], taban: dict, tolerans: int, kirmizi: list[str], uyari: list[str]
) -> None:
    """GitHub iş özetine (markdown, EKLEME kipinde) tablo + kapsanmayan satırlar."""
    durum = "KIRMIZI" if kirmizi else ("UYARI (geçer)" if uyari else "tamam")
    s = [
        f"### Kapsam kilidi — Python paketleri: {durum} (Y439 tolerans {tolerans} satır)",
        "",
        "| paket | ölçülen | kapsanmayan / ölçülen satır | taban | tabanın izni | artış |",
        "|---|---|---|---|---|---|",
    ]
    for ad, o in olcum.items():
        t = float(taban[ad]["satir"])
        izin = izin_verilen(o.toplam, t)
        s.append(f"| {ad} | %{o.yuzde:.2f} | {o.eksik} / {o.toplam} | %{t:.2f} | {izin} | {o.eksik - izin:+d} |")
    s += [""] + [f"- **{x}**" for x in kirmizi + uyari]
    for ad, o in olcum.items():
        if o.eksik - izin_verilen(o.toplam, float(taban[ad]["satir"])) <= 0 or not o.satirlar:
            continue
        if len(o.satirlar) > OZET_LISTE_EN_COK:
            s.append(
                f"\n{ad}: {len(o.satirlar)} kapsanmayan satır — liste uzun, tamamı kapsam eserinde (coverage.json)"
            )
        else:
            s.append(f"\n{ad} kapsanmayan satırlar: " + ", ".join(f"`{x}`" for x in o.satirlar))
    with yol.open("a", encoding="utf-8") as f:
        f.write("\n".join(s) + "\n")


def _konsol_utf8(akislar=None) -> None:
    for akis in akislar or (sys.stdout, sys.stderr):
        if hasattr(akis, "reconfigure"):
            akis.reconfigure(encoding="utf-8", errors="replace")


def main(argv: list[str] | None = None) -> int:
    _konsol_utf8()
    ap = argparse.ArgumentParser(description="Kapsam tabanı kapısı (Python paketleri)")
    ap.add_argument("--veri", type=Path, default=Path(".coverage"))
    ap.add_argument("--json", type=Path, dest="birlesik")
    ap.add_argument("--taban", type=Path, default=TABAN)
    # CT2 c (Y326 katman 6): hızlı küme kipinde paket toplamı anlamsız (alt küme) → yalnız birleşik JSON (fark kapsamı girdisi) yazılır,
    # toplam BİLGİ olarak basılır, tabanla KARŞILAŞTIRILMAZ. Tam kip (production-hardening push + gece) karşılaştırır.
    ap.add_argument(
        "--yalniz-json", action="store_true", help="hızlı kip: tabanla karşılaştırma YOK, yalnız --json yazılır"
    )
    a = ap.parse_args(argv)
    if not a.veri.is_file():
        print(f"!!! kapsam verisi yok: {a.veri} — pytest --cov koştu mu? (kapı kör)")
        return 2
    try:
        taban = taban_oku(a.taban)
        tolerans = tolerans_oku(a.taban)
        olcum = olc(a.veri, a.birlesik)
    except Exception as e:  # noqa: BLE001 — okunamayan veri / taban / tolerans = kör kapı, ayrıntıyla
        print(f"!!! kapsam verisi / taban okunamadı: {type(e).__name__}: {e}")
        return 2
    for ad, o in olcum.items():
        print(
            f"{ad}: %{o.yuzde:.2f} (taban %{float(taban[ad]['satir']):.2f}) · kapsanmayan {o.eksik} / {o.toplam} satır"
        )
    if a.yalniz_json:
        print(
            "hızlı kip: paket toplamı ölçülmez (alt küme) — tabanla karşılaştırma tam kipte (production-hardening push / gece)"
        )
        return 0
    kirmizi, uyari = karsilastir(olcum, taban, tolerans)
    for ad, o in olcum.items():
        if 0 < len(o.satirlar) <= OZET_LISTE_EN_COK and o.eksik > izin_verilen(o.toplam, float(taban[ad]["satir"])):
            print(f"{ad} kapsanmayan satırlar: " + " ".join(o.satirlar))
    ozet = os.environ.get("GITHUB_STEP_SUMMARY")
    if ozet:
        ozet_yaz(Path(ozet), olcum, taban, tolerans, kirmizi, uyari)
    if kirmizi:
        print("!!! KAPSAM TABANI KAPISI KIRMIZI:\n  " + "\n  ".join(kirmizi + uyari))
        return 1
    for u in uyari:
        print(f"::warning title=Kapsam kilidi (Y439)::{u}")
    if uyari:
        print(f"kapsam tabanı kapısı: GEÇTİ — UYARI ile (tolerans {tolerans} satır içinde)")
    else:
        print("kapsam tabanı kapısı: tamam (her Python paketi ≥ taban)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
