# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""CI KİPİ + HIZLI KÜME (istem 66 CT2 c · Y326 katman 6) — push'ta değişen alanlara göre hızlı küme, gece / yayın dalında tam süit.

KİP (`CI_KIP`, GITHUB_ENV'e yazılır):
  tam   — gece (cron) ya da çağıran iş akışı `kip: tam` · elle (`workflow_dispatch`) `kip=tam` · production-hardening / main / master
          push'u · birleşme tabanı bulunamadı · GENİŞ ETKİLİ dosya değişti (conftest, test yardımcıları, bağımlılık kilitleri, iş akışı,
          CI betikleri, defter / taban dosyaları, i18n katalogları) · değişen kaynak sayısı > SINIR
          (dalın KENDİSİNE itmede — ör. `duzeltme/dalga-2` — taban uçla aynıdır; o zaman itmeden önceki uç, `--onceki`, alınır)
  hizli — kalan push / PR: KÜME = değişen test dosyaları + değişen her dosyanın ADINI (Python modülünde kök adı) anan testler + sabit
          kapılar (CI / i18n) + ESLEME tablosu (addan kestirilemeyen bağımlılık; ör. README değişince / izlenen dosya silinince ya da
          adı değişince README yol kapısı — S-242.6). Paket toplamı (fail_under, kapsam tabanı) hızlı kipte ÖLÇÜLMEZ — alt küme
          toplamı anlamsızdır; dalın değiştirdiği satırların fark kapsamı (%100) ise HER kipte zorunludur. Tam süit + toplam:
          production-hardening push'u ve gece.
  hedefli — YALNIZ elle (`workflow_dispatch` kip=hedefli · istem 99 CH2 · Y438): KIRMIZI SONRASI HIZLI DOĞRULAMA. KÜME = `--testler`
          (boşlukla ayrılmış dosya / düğüm kimliği — kırmızı koşunun düşen testleri, tools/ci/ci_red_repeat.py üretir) ∪ `--taban`
          verildiyse o commit'ten bu yana değişen dosyaların hızlı kümesi (+ sabit kapılar). Paket toplamı ölçülmez; yayın kapısı TAM
          koşu ister (tools/ci/ci_state.py `ci-kip-tam` eseri) — hedefli yeşil yayın kapısını GEÇMEZ.
ALAN (`alan <ad>`): launcher / firmware işleri kendi alanı değişmediyse hızlı kipte ağır adımları atlar (iş yine koşar ve yeşil biter →
gerekli durum denetimi her push'ta durum yazar).
Kullanım:
  python tools/ci/ci_quick_set.py kip --olay <github.event_name> --dal <github.ref_name> [--istek <tam|hedefli|>] [--testler "…"]
         [--taban <commit>] [--onceki <github.event.before>] --github-env <dosya> [--github-output <dosya>]
  python tools/ci/ci_quick_set.py alan <launcher|firmware> [--istek ...] [--olay ...] [--dal ...] [--onceki ...] --github-env <dosya>
         [--github-output <dosya>]
Kapı: tools/ci/tests/test_CT2c_ci_quick_set_mode.py
"""

from __future__ import annotations

import argparse
import ast
import functools
import re
import subprocess
import sys
from pathlib import Path

KOK = Path(__file__).resolve().parents[2]
sys.path[:0] = [y for y in [str(KOK / "tools" / "testkit" / "src")] if y not in sys.path]
from pemf_testkit import (  # noqa: E402 — test kökleri (pyproject `testpaths`); yalnız standart kitaplık
    suit_testleri,
    suit_yollari,
)

#: C10: test dosyaları ölçtükleri kodun yanında, birden çok kökte (`backend/server/tests`, `tools/ci/tests` …)
_KOKLER = "(?:" + "|".join(re.escape(y) for y in suit_yollari(KOK)) + ")"
TAM_DALLAR = {"production-hardening", "main", "master"}
TABAN_ADAYLARI = ("origin/duzeltme/dalga-2", "origin/production-hardening")
SINIR = 80
#: Bu dosyalar değişince etkisi test adından kestirilemez → tam süit.
GENIS = [
    re.compile(p)
    for p in (
        r"^conftest\.py$",
        r"^tools/testkit/",  # C7: ortak eklenti (yalıtım, fikstürler), test yardımcıları / aparatlar, testlerin paylaştığı parçalar
        rf"^{_KOKLER}/(?!test_)[^/]+\.py$",  # test kökünde test OLMAYAN kod (conftest, yardımcı)
        r"^pyproject\.toml$",
        r"^tools/python/pins/[^/]+\.txt$",
        r"^tools/build/myenv-requirements\.txt$",
        r"^\.github/workflows/tests\.yml$",
        r"^tools/ci/(ci_[^/]+|diff_cov|cov_baseline_gate|firmware_cov)\.py$",
        # CI sözleşmesi, atlanan defteri, kapsam / mutasyon tabanları, temel çizgiler
        r"^tools/ci/(ci_[^/]+|cov_baseline|mutation_base|screen_scan_base|responsive_gate_baseline)\.json$",
        r"^tools/i18n/[^/]+\.json$",
        r"^backend/server/src/pemf_backend/[^/]+\.py$",  # üst düzey backend modülleri (backend_service, headless_core, event_bus — her yere girer)
    )
]
#: Her hızlı kümede koşan sabit kapılar (CI sözleşmesi, i18n K-kapıları, dosya adı ve ölü satır kapıları: eklenen HER dosyaya bakar).
SABIT = (
    "tools/ci/tests/test_C12_english_names_gate.py",
    "tools/ci/tests/test_dead_line_gate.py",
    "tools/ci/tests/test_robust_tests_gate.py",  # yeni yazılan HER testteki kırılgan kalıp (Y847)
    "tools/ci/tests/test_repo_root_stays_empty_Y840.py",  # kökte fazla dosya / eski kök yolu hangi dosyada olursa olsun (Y840)
    "tools/ci/tests/test_ci_*.py",
    "tools/ci/tests/test_CT1*.py",
    "tools/ci/tests/test_CT2*.py",
    "tools/i18n/tests/test_i18n_*.py",
)
#: CT EŞLEME TABLOSU — etkisi değişen dosyanın ADINDAN kestirilemeyen bağımlılık: (neden, değişen-yol deseni | None, izlenen dosya
#: SİLİNİNCE / ADI DEĞİŞİNCE de mi, koşacak test). Silinme = değişen yolun ağaçta olmaması (`degisenler` ad değişikliğinde eski yolu da verir).
ESLEME: tuple[tuple[str, re.Pattern[str] | None, bool, str], ...] = (
    # S-242.6 (istem 120 R0): README'lerde anılan yol bayatlamasın — README değişince ya da anılan dosya silinince / taşınınca
    (
        "README değişti",
        re.compile(r"(?:^|/)[^/]*readme[^/]*$", re.I),
        False,
        "tools/ci/tests/test_readme_all_paths_resolve_S242_6.py",
    ),
    ("izlenen dosya silindi / adı değişti", None, True, "tools/ci/tests/test_readme_all_paths_resolve_S242_6.py"),
    # R4-E.3 (istem 120 R2): Rust crate lisans envanteri — adı hiçbir testte geçmez (`tools/release/license_inventory.py` okur); tek başına
    # değişince envanter ↔ NOTICE ↔ Cargo.lock denetçisi koşmalı
    (
        "Rust crate lisans envanteri değişti",
        re.compile(r"^tools/release/rust_crate_licenses\.json$"),
        False,
        "tools/build/tests/test_TA_T6_rust_crate_and_LGPL_licenses.py",
    ),
)
ALANLAR = {
    "launcher": [
        r"^launcher/(?!tests/)",  # launcher/tests = pytest (backend işi); cargo testleri launcher/{core,app} içinde
        r"^tools/ci/diff_cov\.py$",
        r"^tools/ci/cov_baseline\.json$",
        r"^\.github/workflows/tests\.yml$",
    ],
    "firmware": [
        r"^firmware/",  # kart kodu + firmware/tests (koşum takımı kaynakları `host/` dahil)
        r"^tools/testkit/src/pemf_testkit/firmware_",
        r"^tools/ci/tests/test_(CT1g|CT2f)",
        r"^tools/(build/firmware_[^/]+|ci/(firmware_[^/]+|diff_cov))\.py$",
        r"^tools/ci/cov_baseline\.json$",
        r"^\.github/workflows/tests\.yml$",
    ],
}


def _git(*a: str) -> str:
    return subprocess.run(
        ["git", "-c", "core.quotepath=false", *a], cwd=KOK, capture_output=True, text=True, encoding="utf-8", check=True
    ).stdout


def _ortak_ata(ref: str) -> str | None:
    try:
        return _git("merge-base", "HEAD", ref).strip() or None
    except subprocess.CalledProcessError:  # ref yok (silinmiş uç, ilk itmenin sıfırlı `before`u)
        return None


def birlesme_tabani(onceki: str = "") -> str | None:
    """Değişikliğin ölçüleceği commit; bulunamazsa None (→ tam süit). Taban uçla AYNIYSA (dalın kendisine itme) hiçbir dosya değişmemiş
    görünür ve küme boş kalırdı: o zaman itmeden önceki uç `onceki` alınır."""
    taban = next((t for t in map(_ortak_ata, TABAN_ADAYLARI) if t), None)
    uc = _git("rev-parse", "HEAD").strip()
    if taban == uc:
        taban = _ortak_ata(onceki) if onceki else None
    return None if taban == uc else taban


def degisenler(taban: str) -> list[str]:
    # `--no-renames`: ad değişikliği eski yolun SİLİNMESİ + yeni yolun eklenmesi olarak gelir (ESLEME'nin silinme kolu eski yolu görür).
    return [s for s in _git("diff", "--name-only", "--no-renames", taban, "HEAD").splitlines() if s.strip()]


def zorunlu_tam(olay: str, dal: str, istek: str) -> str | None:
    """Tam kip nedeni (None = değişikliğe bakılır)."""
    if istek == "tam":
        return "istenen kip: tam"
    if olay == "schedule":
        return "gece (cron) koşusu"
    if olay == "push" and dal in TAM_DALLAR:
        return f"{dal} push'u (yayın dalı — tam süit + paket toplamı)"
    return None


def test_kokunde_mi(yol: str, kok: Path = KOK) -> bool:
    return yol.startswith(tuple(f"{y}/" for y in suit_yollari(kok)))


def genis_mi(yol: str) -> bool:
    return any(p.search(yol) for p in GENIS)


def anahtar(yol: str) -> str:
    p = Path(yol)
    if p.suffix == ".py":
        return p.parent.name if p.stem == "__init__" else p.stem
    return p.name


_TESTKIT = "tools/testkit/src/pemf_testkit"


@functools.lru_cache(maxsize=None)
def testkit_modulleri(yol: Path) -> tuple[str, ...]:
    """Dosyanın içe aktardığı `pemf_testkit` modülleri (`capraz`, `shared.<konu>` …)."""
    adlar: set[str] = set()
    for d in ast.walk(ast.parse(yol.read_text(encoding="utf-8", errors="replace"))):
        if isinstance(d, ast.ImportFrom) and d.module and d.module.split(".")[0] == "pemf_testkit":
            on = d.module.partition(".")[2]
            adlar |= {on} if on and on != "shared" else {f"{on}.{a.name}".lstrip(".") for a in d.names}
    return tuple(sorted(adlar))


def ortak_parcalar(yol: Path, kok: Path = KOK) -> list[Path]:
    """Testin (geçişli) kullandığı paylaşılan parçalar `pemf_testkit/shared/*.py`: gövdesi oraya taşınan test, taşınan metinle seçilir."""
    bulunan: list[Path] = []
    yigin = [yol]
    while yigin:
        for ad in testkit_modulleri(yigin.pop()):
            p = kok / _TESTKIT / (ad.replace(".", "/") + ".py")
            if ad.startswith("shared.") and p not in bulunan and p.is_file():
                bulunan.append(p)
                yigin.append(p)
    return bulunan


def test_metni(yol: Path, kok: Path = KOK) -> str:
    return "\n".join(p.read_text(encoding="utf-8", errors="replace") for p in (yol, *ortak_parcalar(yol, kok)))


def kume(degisen: list[str], kok: Path = KOK) -> list[str]:
    testler = [p.relative_to(kok).as_posix() for p in suit_testleri(kok)]
    secilen: set[str] = {d for d in degisen if d in testler}
    anahtarlar = {anahtar(d) for d in degisen if not (Path(d).name.startswith("test_") and test_kokunde_mi(d, kok))}
    anahtarlar = {a for a in anahtarlar if len(a) >= 3}
    if anahtarlar:
        desen = re.compile("|".join(re.escape(a) for a in sorted(anahtarlar, key=len, reverse=True)))
        for t in testler:
            if t in secilen:
                continue
            if desen.search(test_metni(kok / t, kok)):
                secilen.add(t)
    silinen = any(not (kok / d).exists() for d in degisen)
    for _, yol_deseni, silinmede, test in ESLEME:
        if (silinmede and silinen) or (yol_deseni is not None and any(yol_deseni.search(d) for d in degisen)):
            secilen.add(test)
    for d in SABIT:
        secilen.update(str(p.relative_to(kok)).replace("\\", "/") for p in kok.glob(d))
    return sorted(s for s in secilen if (kok / s).is_file())


#: hedefli kip hedefi: bir test kökündeki `…/x.py` dosyası, isteğe bağlı `::düğüm` (boşluksuz — girdi boşlukla bölünür)
_HEDEF = re.compile(r"^[^\s:]+\.py(::\S+)?$")


def hedefli_kume(testler: str, taban: str, kok: Path = KOK) -> tuple[str, list[str], list[str]]:
    """→ (neden, değişen dosyalar, küme). Geçersiz / bulunamayan hedef → ValueError (iş açık iletiyle düşer)."""
    hedefler = list(dict.fromkeys(testler.split()))
    kotu = [
        h
        for h in hedefler
        if not (_HEDEF.match(h) and test_kokunde_mi(h, kok) and (kok / h.split("::", 1)[0]).is_file())
    ]
    if kotu:
        raise ValueError(f"hedefli kip: geçersiz / bulunamayan test hedefi: {', '.join(kotu[:10])}")
    degisen = degisenler(taban) if taban else []
    if not hedefler and not degisen:
        raise ValueError("hedefli kip: --testler ya da --taban gerekli (ikisi de boş / değişiklik yok)")
    secilen = sorted(set(hedefler) | set(kume(degisen, kok)))
    return f"{len(hedefler)} hedef + {len(degisen)} değişen dosya (taban {taban[:12] or 'yok'})", degisen, secilen


def kip_belirle(
    olay: str, dal: str, istek: str, testler: str = "", taban: str = "", onceki: str = ""
) -> tuple[str, str, list[str], list[str]]:
    """→ (kip, neden, değişen dosyalar, küme)."""
    if istek == "hedefli":
        neden, degisen, secilen = hedefli_kume(testler, taban)
        return "hedefli", neden, degisen, secilen
    neden = zorunlu_tam(olay, dal, istek)
    if neden:
        return "tam", neden, [], []
    taban = birlesme_tabani(onceki)
    if taban is None:
        return (
            "tam",
            "birleşme tabanı yok (origin/duzeltme/dalga-2 · origin/production-hardening · itmeden önceki uç)",
            [],
            [],
        )
    degisen = degisenler(taban)
    genis = [d for d in degisen if genis_mi(d)]
    if genis:
        return "tam", f"geniş etkili dosya değişti: {', '.join(genis[:5])}", degisen, []
    kaynak = [d for d in degisen if not test_kokunde_mi(d)]
    if len(kaynak) > SINIR:
        return "tam", f"{len(kaynak)} kaynak dosya değişti (> {SINIR})", degisen, []
    return "hizli", f"taban {taban[:12]} · {len(degisen)} değişen dosya", degisen, kume(degisen)


#: koşum takımı aparatlarını kullanan test dosyaları (firmware işi; CT1g sahte .gcda yazdığı için backend işinde kalır)
APARATLAR = ("firmware_host_rig", "firmware_loop_rig")
APARAT_DISI = {"tools/ci/tests/test_CT1g_firmware_cov.py"}


def firmware_testleri(kok: Path = KOK) -> list[str]:
    """Yalnız aparatı İÇE AKTARAN testler, paylaşılan parça üzerinden de (adını metin olarak anan kapı testleri — ör. CT2f sahte .gcda
    yazar — kümeye girmez)."""
    sonuc = []
    for t in suit_testleri(kok):
        rel = t.relative_to(kok).as_posix()
        moduller = {m for p in (t, *ortak_parcalar(t, kok)) for m in testkit_modulleri(p)}
        if rel not in APARAT_DISI and moduller & set(APARATLAR):
            sonuc.append(rel)
    return sonuc


def alan_degisti(ad: str, degisen: list[str]) -> bool:
    return any(re.search(p, d) for p in ALANLAR[ad] for d in degisen)


def _yaz(dosya: Path | None, satirlar: dict[str, str]) -> None:
    """GITHUB_ENV / GITHUB_OUTPUT dosyasına ekler (dosya verilmediyse yalnız konsola)."""
    for k, v in satirlar.items():
        print(f"{k}={v}")
    if dosya is not None:
        with dosya.open("a", encoding="utf-8") as f:
            f.writelines(f"{k}={v}\n" for k, v in satirlar.items())


def _konsol_utf8() -> None:
    for akis in (sys.stdout, sys.stderr):
        if hasattr(akis, "reconfigure"):
            akis.reconfigure(encoding="utf-8", errors="replace")


def main(argv: list[str] | None = None) -> int:
    _konsol_utf8()
    ap = argparse.ArgumentParser(description="CI kipi + hızlı küme")
    ap.add_argument("komut", choices=["kip", "alan", "firmware-testleri"])
    ap.add_argument("alan_adi", nargs="?", choices=sorted(ALANLAR))
    ap.add_argument("--olay", default="")
    ap.add_argument("--dal", default="")
    ap.add_argument("--istek", default="")
    ap.add_argument("--github-env", type=Path)
    ap.add_argument(
        "--github-output",
        type=Path,
        help="adım çıktısı: kip=<kip> ve hızlı kipte taban=<commit> (birleştirme işi okur) · alan=<0|1> (CI özeti okur)",
    )
    ap.add_argument("--testler", default="", help="hedefli kip: boşlukla ayrılmış test dosyası / düğüm kimliği")
    ap.add_argument(
        "--taban", default="", help="hedefli kip: bu commit'ten bu yana değişenlerin hızlı kümesi de eklenir"
    )
    ap.add_argument(
        "--onceki", default="", help="github.event.before: itmeden önceki uç (dalın kendisine itmede taban)"
    )
    ap.add_argument("--kume-dosyasi", type=Path, default=KOK / "ci_kume.txt")
    a = ap.parse_args(argv)
    if a.komut == "firmware-testleri":
        liste = firmware_testleri()
        a.kume_dosyasi.write_text("".join(f"{s}\n" for s in liste), encoding="utf-8")
        print(f"kart yazılımı koşum takımı testleri: {len(liste)} dosya → {a.kume_dosyasi.name}")
        return 0 if liste else 2
    try:
        kip, neden, degisen, secilen = kip_belirle(a.olay, a.dal, a.istek, a.testler, a.taban, a.onceki)
    except (ValueError, subprocess.CalledProcessError) as e:
        print(f"!!! {e}")
        return 2
    if a.komut == "alan":
        if not a.alan_adi:
            ap.error("alan adı gerekli")
        acik = kip == "tam" or alan_degisti(a.alan_adi, degisen)
        print(f"alan {a.alan_adi}: {'KOŞAR' if acik else 'değişmedi — ağır adımlar atlanır'} ({kip}: {neden})")
        _yaz(a.github_env, {"CI_KIP": kip, "CI_ALAN": "1" if acik else "0"})
        _yaz(a.github_output, {"alan": "1" if acik else "0"})
        return 0
    print(f"CI kipi: {kip} — {neden}")
    if kip != "tam":
        a.kume_dosyasi.write_text("".join(f"{s}\n" for s in secilen), encoding="utf-8")
        print(f"{'hızlı' if kip == 'hizli' else 'hedefli'} küme: {len(secilen)} test hedefi → {a.kume_dosyasi.name}")
    _yaz(a.github_env, {"CI_KIP": kip})
    # hızlı kipte fark kapsamı da AYNI tabandan ölçülür: küme yalnız o farkın testlerini koşar
    _yaz(a.github_output, {"kip": kip} | ({"taban": birlesme_tabani(a.onceki) or ""} if kip == "hizli" else {}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
