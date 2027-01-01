# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""KIRMIZI SONRASI HIZLI DOĞRULAMA (istem 99 CH2 · Y438) — kırmızı CI koşusunun düşen testlerini birkaç dakikada yeniden koşturur.

Kaynak: koşunun EN YENİ birleşik junit eseri (`pytest-junit-windows-latest`, `gh api`; yeniden koşturmada denemeler) ya da yerel bir junit (`--junit`). Kırmızı / hatalı
her testcase pytest düğüm kimliğine çevrilir (`<test kökü>/<dosya>.py::[Sınıf::]ad`; xdist `@grup` soneki atılır; toplama hatası → dosya;
boşluk taşıyan parametre kimliği → dosya). Sonra:
  --liste  düğümleri basar (varsayılan)
  --yerel  düğümleri `ci_kirmizi.txt`ye yazar ve BU depoda `python -m pytest @ci_kirmizi.txt -n auto --dist loadgroup -rfEs` koşar
           (CI eşi ortamında koşturun — DENETIM\\araclar\\ci-esi; çıkış = pytest çıkışı)
  --ci     `gh workflow run tests.yml --ref <dal> -f kip=hedefli -f testler="…" -f taban=<koşunun commit'i>` — CI hedefli kipte düşen
           testler + o commit'ten bu yana değişen dosyaların testleri (tools/ci/ci_quick_set.py hedefli). Hedefli yeşil yayın kapısını
           GEÇMEZ (tools/ci/ci_state.py `ci-kip-tam`); kapı için tam tur yine ŞART.
Kullanım: python tools/ci/ci_red_repeat.py (--kosu <run id> | --junit <dosya>) [--liste | --yerel | --ci [--ref <dal>]] [--depo o/r]
ÇIKIŞ: 0 tamam (kırmızı yoksa da 0 — "kırmızı yok") · 2 girdi okunamadı / gh yok · 3 dosyaya EŞLENEMEYEN kırmızı var (R4-E.1: koşudan
sonra yeniden adlandırılmış / silinmiş test — adıyla listelenir, eşlenenler yine koşar; yeşil SAYILMAZ) · --yerel'de pytest'in çıkışı
(pytest yeşilse ve eşlenemeyen varsa 3).
Kapı: tools/ci/tests/test_ci_red_repeat_CH2.py
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

KOK = Path(__file__).resolve().parents[2]
ESER = "pytest-junit-windows-latest"
#: GitHub elle tetikleme girdisi sınırı (65 535) altında güvenli pay — aşılırsa düğüm yerine DOSYA listesi gönderilir
AZAMI_GIRDI = 8000


def _dosya(sinif: str, kok: Path) -> tuple[str | None, list[str]]:
    """junit classname → (depo yolu, sınıf zinciri). `tools.ci.tests.test_x.Sinif` → ('tools/ci/tests/test_x.py', ['Sinif'])."""
    parca = [p for p in sinif.split(".") if p]
    for n in range(len(parca), 0, -1):
        aday = "/".join(parca[:n]) + ".py"
        if (kok / aday).is_file():
            return aday, parca[n:]
    return None, []


def _grupsuz(ad: str) -> str:
    i = ad.rfind("@")
    return ad[:i] if i > ad.rfind("]") else ad


def kirmizilar(junit: Path, kok: Path = KOK, eslenemeyen: list[str] | None = None) -> list[str]:
    """Kırmızı / hatalı testlerin pytest hedefleri (sıralı, tekrarsız). R4-E.1: dosyaya eşlenemeyen kırmızı `eslenemeyen` listesine
    (`<classname>::<ad>`) eklenir — sessiz DÜŞMEZ."""
    hedefler: dict[str, None] = {}
    for tc in ET.parse(junit).getroot().iter("testcase"):
        if not any(c.tag in ("failure", "error") for c in tc):
            continue
        sinif, ad = tc.get("classname") or "", _grupsuz(tc.get("name") or "")
        if not sinif:  # toplama hatası: classname yok, ad = modül yolu (noktalı)
            dosya, _ = _dosya(ad, kok)
            if dosya:
                hedefler[dosya] = None
            continue
        dosya, siniflar = _dosya(sinif, kok)
        if dosya is None:
            if eslenemeyen is not None:
                eslenemeyen.append(f"{sinif}::{ad}")
            continue
        dugum = "::".join([dosya, *siniflar, ad])
        hedefler[dosya if any(c.isspace() for c in dugum) else dugum] = None
    return list(hedefler)


def ci_girdisi(hedefler: list[str]) -> str:
    metin = " ".join(hedefler)
    if len(metin) <= AZAMI_GIRDI:
        return metin
    return " ".join(dict.fromkeys(h.split("::", 1)[0] for h in hedefler))


def _gh(args: list[str], ikili: bool = False):
    """gh çıktısı: metin (UTF-8) ya da `ikili=True` ile bayt (eser zip'i)."""
    gh = shutil.which("gh")
    if not gh:
        raise RuntimeError("gh (GitHub CLI) bulunamadı — kurun ve `gh auth login` ile giriş yapın")
    metin = {} if ikili else {"text": True, "encoding": "utf-8", "errors": "replace"}
    r = subprocess.run([gh, *args], capture_output=True, timeout=600, **metin)
    if r.returncode != 0:
        hata = r.stderr or r.stdout
        if isinstance(hata, bytes):
            hata = hata.decode("utf-8", "replace")
        raise RuntimeError(f"gh düştü (çıkış {r.returncode}): {hata.strip()[:300]}")
    return r.stdout


def kosu_bilgisi(kosu: str, depo: str | None) -> dict:
    d = ["--repo", depo] if depo else []
    return json.loads(_gh(["run", "view", kosu, *d, "--json", "headSha,headBranch,conclusion"]))


def junit_indir(kosu: str, depo: str | None, hedef: Path) -> Path:
    return eser_indir(kosu, depo, hedef, ESER, "pytest-junit.xml")


def eser_indir(kosu: str, depo: str | None, hedef: Path, eser: str, dosya: str) -> Path:
    """Koşunun adı verilen EN YENİ eserindeki dosya. Yalnız düşen işler yeniden koşturulunca (`gh run rerun --failed`)
    her deneme aynı adla AYRI eser bırakır; `gh run download -n` ESKİSİNİ indirebiliyor (ölçüldü 47570052269: yeşile dönen
    koşuda 1. denemenin kırmızısı listelendi) ve eser kimliği zamanla artmıyor → `created_at`'i en yeni, süresi dolmamış eser."""
    r = f"repos/{depo or '{owner}/{repo}'}/actions"
    eserler = json.loads(_gh(["api", f"{r}/runs/{kosu}/artifacts?name={eser}&per_page=100"])).get("artifacts") or []
    canli = [e for e in eserler if not e.get("expired")]
    if not canli:
        raise RuntimeError(f"koşuda {eser} eseri yok (ya da süresi dolmuş)")
    son = max(canli, key=lambda e: e.get("created_at") or "")
    zip_yol = hedef / f"{eser}.zip"
    zip_yol.write_bytes(_gh(["api", f"{r}/artifacts/{son['id']}/zip"], ikili=True))
    with zipfile.ZipFile(zip_yol) as z:
        if dosya not in z.namelist():
            raise RuntimeError(f"eser {eser} içinde {dosya} yok")
        z.extract(dosya, hedef)
    return hedef / dosya


def _konsol_utf8() -> None:
    for akis in (sys.stdout, sys.stderr):
        if hasattr(akis, "reconfigure"):
            akis.reconfigure(encoding="utf-8", errors="replace")


def main(argv: list[str] | None = None) -> int:
    _konsol_utf8()
    ap = argparse.ArgumentParser(
        description="Kırmızı CI koşusunun düşen testlerini yeniden koştur (yerel / CI hedefli kip)"
    )
    kaynak = ap.add_mutually_exclusive_group(required=True)
    kaynak.add_argument("--kosu", help="GitHub Actions run id")
    kaynak.add_argument("--junit", type=Path, help="yerel birleşik junit")
    kip = ap.add_mutually_exclusive_group()
    kip.add_argument("--liste", action="store_true")
    kip.add_argument("--yerel", action="store_true")
    kip.add_argument("--ci", action="store_true")
    ap.add_argument("--ref", help="--ci: dal (varsayılan: koşunun dalı)")
    ap.add_argument("--taban", help="--ci: değişen dosyaların tabanı (varsayılan: koşunun commit'i)")
    ap.add_argument("--depo")
    a = ap.parse_args(argv)
    bilgi: dict = {}
    eslenemeyen: list[str] = []
    try:
        if a.kosu:
            bilgi = kosu_bilgisi(a.kosu, a.depo)
            with tempfile.TemporaryDirectory() as g:
                hedefler = kirmizilar(junit_indir(a.kosu, a.depo, Path(g)), eslenemeyen=eslenemeyen)
        else:
            hedefler = kirmizilar(a.junit, eslenemeyen=eslenemeyen)
    except (RuntimeError, OSError, ValueError, ET.ParseError, zipfile.BadZipFile, subprocess.TimeoutExpired) as e:
        print(f"!!! kırmızı listesi okunamadı: {e}")
        return 2
    # R4-E.1: eşlenemeyen kırmızı yeşil SAYILMAZ (yalnız onlar kırmızıyken "kırmızı yok" + 0 yanlış yeşildi)
    son = 3 if eslenemeyen else 0
    if eslenemeyen:
        print(
            f"!!! {len(eslenemeyen)} kırmızı testcase dosyaya EŞLENEMEDİ (koşudan sonra yeniden adlandırılmış / silinmiş?) — yeniden koşturulamaz, elle bakın:"
        )
        for e in eslenemeyen:
            print(f"  {e}")
    if not hedefler:
        if not eslenemeyen:
            print("kırmızı yok — yeniden koşturulacak test yok")
        return son
    print(f"{len(hedefler)} kırmızı hedef" + (f" · koşu {a.kosu} @ {bilgi.get('headSha', '')[:12]}" if a.kosu else ""))
    for h in hedefler:
        print(f"  {h}")
    if a.yerel:
        liste = KOK / "ci_kirmizi.txt"
        liste.write_text("".join(f"{h}\n" for h in hedefler), encoding="utf-8")
        komut = [
            sys.executable,
            "-m",
            "pytest",
            f"@{liste.name}",
            "-n",
            "auto",
            "--dist",
            "loadgroup",
            "-rfEs",
            "-p",
            "no:cacheprovider",
        ]
        print("yerel:", " ".join(komut))
        return subprocess.call(komut, cwd=KOK) or son
    if a.ci:
        ref = a.ref or bilgi.get("headBranch")
        taban = a.taban if a.taban is not None else bilgi.get("headSha", "")
        if not ref:
            print("!!! --ci: dal bilinmiyor (--ref verin)")
            return 2
        d = ["--repo", a.depo] if a.depo else []
        args = [
            "workflow",
            "run",
            "tests.yml",
            *d,
            "--ref",
            ref,
            "-f",
            "kip=hedefli",
            "-f",
            f"testler={ci_girdisi(hedefler)}",
        ]
        if taban:
            args += ["-f", f"taban={taban}"]
        try:
            _gh(args)
        except (RuntimeError, subprocess.TimeoutExpired) as e:
            print(f"!!! CI hedefli koşu başlatılamadı: {e}")
            return 2
        print(
            f"CI hedefli koşu istendi: {ref} (taban {taban[:12] or 'yok'}) — `gh run list --workflow tests.yml --branch {ref}`"
        )
        print("NOT: hedefli yeşil yayın kapısını GEÇMEZ — kapı için tam tur (kip=tam) şart.")
    return son


if __name__ == "__main__":
    sys.exit(main())
