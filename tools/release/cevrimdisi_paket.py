# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""C1 (istem 91 · Y365 · Y366-3) — ÇEVRİMDIŞI KURULUM PAKETİ üreticisi (`tools/release/cevrimdisi_paket.ps1` bunu çağırır).

Paket = internetsiz geliştirici kurulumu için her şey (ürün DEĞİL — sahadaki PyInstaller runtime Python'u zaten taşır):
  python\\        gömülü Python zip'i + dev.msi (C başlıkları + python310.lib) + pip tekerleği  — SHA-256 = tools/python/python-surumu.json
  tekerlekler\\   dört hash'li kilidin bütün tekerlekleri (`pip download --require-hashes`; PyPI'den kalkmışlar --yerel-tekerlekler'den)
  npm-onbellek\\  frontend/ui · frontend/web · dema · launcher/app `npm ci` önbelleği (çevrimdışı: `npm ci --offline --cache …`)
  cargo-vendor\\  `cargo vendor --locked` (launcher çalışma alanı) + `cargo-vendor.toml` (kur.ps1 KÖK\\.cargo\\config.toml'a yazar)
  paket.json · SHA256SUMS.txt (her dosya)
Ad: `<kilitsha8>` = Python + npm + cargo kilitlerinin birleşik SHA'sının ilk 8 hanesi → kilit değişince paket adı değişir (bayat paket kapısı).
Parçalar (`--parcala`): `pemf-cevrimdisi-<kilitsha8>-pN.zip`, dosya SINIRINDA ≤ 1,9 GiB (GitHub sürüm eki < 2 GiB), her parça kendi
başına açılır; hepsi aynı klasöre açılınca paket dizini birebir geri gelir.

Alt komutlar:
  uret --cikti <dizin> [--onbellek <dizin>] [--yerel-tekerlekler <dizin>] [--npm-atla] [--cargo-atla] [--parcala] [--parca-siniri <bayt>]
  dogrula <paket dizini>   SHA256SUMS.txt'teki her dosya var ve SHA-256'sı aynı; listede olmayan dosya yok
Çıkış: 0 tamam · 1 hata (EYLEM'li) · 2 kullanım.
"""

from __future__ import annotations

import argparse
import datetime as _dt
import json
import os
import shutil
import subprocess
import sys
import tempfile
import urllib.request
import zipfile
from pathlib import Path

KOK = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(KOK / "tools" / "python"))
import kilit_hashle  # noqa: E402

PARCA_SINIRI = int(1.9 * 1024**3)
NPM_PROJELERI = (
    ("frontend/ui", ["--legacy-peer-deps"]),
    ("frontend/web", []),
    ("frontend/dema-simulator", []),
)  # launcher/app'te yalnız artık bir package-lock.json var (package.json YOK) — npm projesi değil
SHA_LISTESI = "SHA256SUMS.txt"


class PaketHatasi(Exception):
    pass


def sha256(p: Path) -> str:
    return kilit_hashle.sha256(p)


def indir(url: str, hedef: Path, beklenen: str, onbellek: Path | None, acici=urllib.request.urlopen) -> str:
    """Önce önbellek dizinindeki aynı adlı dosya (SHA tutarsa), yoksa URL; SHA-256 tutmazsa dosya SİLİNİR ve DURULUR. Kaynak adını döndürür."""
    hedef.parent.mkdir(parents=True, exist_ok=True)
    aday = onbellek / hedef.name if onbellek else None
    if aday is not None and aday.is_file() and sha256(aday) == beklenen:
        shutil.copyfile(aday, hedef)
        return "önbellek"
    with acici(url) as yanit, hedef.open("wb") as f:
        shutil.copyfileobj(yanit, f)
    if sha256(hedef) != beklenen:
        hedef.unlink()
        raise PaketHatasi(f"{hedef.name} SHA-256 tutmadı ({url}). EYLEM: indirmeyi yineleyin; yine tutmazsa python-surumu.json'u DEĞİŞTİRMEYİN — "
                          "kaynak değişmiş olabilir, koordinatöre bildirin")  # fmt: skip
    return "ağ"


def python_dosyalari(kok: Path, hedef: Path, onbellek: Path | None, acici=urllib.request.urlopen) -> dict[str, str]:
    s = json.loads((kok / "tools" / "python" / "python-surumu.json").read_text(encoding="utf-8"))
    return {
        s[a]["ad"]: indir(s[a]["url"], hedef / "python" / s[a]["ad"], s[a]["sha256"], onbellek, acici)
        for a in ("gomulu_zip", "gelistirici_msi", "pip")
    }


def kilit_yollari(kok: Path) -> list[Path]:
    return [kok / "tools" / "python" / f"requirements-{g}.txt" for g in kilit_hashle.KILITLER]


def tekerlekler(
    kok: Path, hedef: Path, python: str, yerel: Path | None, onbellek: Path | None, kosucu=subprocess.run
) -> int:
    """Kilitteki hash'lerden biriyle eşleşen önbellek dosyaları kopyalanır (pip yeniden indirmez), kalanı `pip download --require-hashes`."""
    d = hedef / "tekerlekler"
    d.mkdir(parents=True, exist_ok=True)
    gecerli = {h for y in kilit_yollari(kok) for (_a, _v, hs) in kilit_hashle.hashli_oku(y).values() for h in hs}
    if onbellek is not None and onbellek.is_dir():
        for p in sorted(onbellek.iterdir()):
            if p.is_file() and p.name.endswith((".whl", ".tar.gz", ".zip")) and sha256(p) in gecerli:
                shutil.copyfile(p, d / p.name)
    komut = [python, "-m", "pip", "download", "--disable-pip-version-check", "--no-deps", "--prefer-binary", "--require-hashes",
             "--platform", "win_amd64", "--python-version", "3.10", "--implementation", "cp",
             "--abi", "cp310", "--abi", "abi3", "--abi", "none",
             "--extra-index-url", kilit_hashle.TORCH_DIZINI, "-d", str(d)]  # fmt: skip
    if yerel is not None:
        komut += ["--find-links", str(yerel)]
    for y in kilit_yollari(kok):
        komut += ["-r", str(y)]
    r = kosucu(komut)
    if r.returncode != 0:
        raise PaketHatasi(f"pip download --require-hashes çıkış {r.returncode}. EYLEM: ağı denetleyin; PyPI'den kalkmış sürüm (python-surumu.json "
                          "pypi_disi) için --yerel-tekerlekler verin")  # fmt: skip
    fazla = [p.name for p in d.iterdir() if sha256(p) not in gecerli]
    if fazla:
        raise PaketHatasi(f"tekerlekler\\ kilitte olmayan dosya taşıyor: {fazla[:5]}")
    return sum(1 for _ in d.iterdir())


def npm_onbellek(kok: Path, hedef: Path, kosucu=subprocess.run) -> list[str]:
    """Her projenin YALNIZ package.json + package-lock.json'u geçici dizine kopyalanır, `npm ci --ignore-scripts` paketin önbelleğini doldurur."""
    onb = hedef / "npm-onbellek"
    onb.mkdir(parents=True, exist_ok=True)
    yapilan = []
    for proje, ek in NPM_PROJELERI:
        kaynak = kok / proje
        if not (kaynak / "package-lock.json").is_file():
            raise PaketHatasi(f"{proje}/package-lock.json yok — npm önbelleği eksik kalır")
        with tempfile.TemporaryDirectory(prefix="cvpnpm") as tmp:
            for ad in ("package.json", "package-lock.json"):
                shutil.copyfile(kaynak / ad, Path(tmp) / ad)
            r = kosucu(["npm", "ci", "--cache", str(onb), "--prefer-offline=false", "--prefer-online", "--ignore-scripts", "--no-audit",
                        "--no-fund", *ek], cwd=tmp, shell=os.name == "nt")  # fmt: skip
            if r.returncode != 0:
                raise PaketHatasi(
                    f"npm ci ({proje}) çıkış {r.returncode}. EYLEM: npm kayıt defterine erişimi denetleyin"
                )
        yapilan.append(proje)
    shutil.rmtree(onb / "_logs", ignore_errors=True)
    return yapilan


def cargo_vendor(kok: Path, hedef: Path, kosucu=subprocess.run) -> str:
    v = hedef / "cargo-vendor"
    r = kosucu(
        ["cargo", "vendor", "--locked", "--manifest-path", str(kok / "launcher" / "Cargo.toml"), str(v)],
        capture_output=True,
        text=True,
    )
    if r.returncode != 0:
        raise PaketHatasi(
            f"cargo vendor çıkış {r.returncode}: {(r.stderr or '')[-300:]}. EYLEM: crates.io erişimini denetleyin"
        )
    (hedef / "cargo-vendor.toml").write_text(
        '[source.crates-io]\nreplace-with = "vendored-sources"\n\n[source.vendored-sources]\ndirectory = "{VENDOR}"\n',
        encoding="utf-8",
    )
    return f"{sum(1 for p in v.iterdir() if p.is_dir())} crate"


def dosyalar(hedef: Path) -> list[Path]:
    return sorted(
        (p for p in hedef.rglob("*") if p.is_file() and p.name != SHA_LISTESI),
        key=lambda p: p.relative_to(hedef).as_posix(),
    )


def sha_listesi_yaz(hedef: Path) -> int:
    satirlar = [f"{sha256(p)}  {p.relative_to(hedef).as_posix()}\n" for p in dosyalar(hedef)]
    (hedef / SHA_LISTESI).write_text("".join(satirlar), encoding="utf-8", newline="\n")
    return len(satirlar)


def dogrula(hedef: Path) -> list[str]:
    liste = hedef / SHA_LISTESI
    if not liste.is_file():
        return [f"{SHA_LISTESI} yok — paket eksik ya da parçalar açılmamış"]
    beklenen = {}
    for s in liste.read_text(encoding="utf-8").splitlines():
        h, _, yol = s.partition("  ")
        beklenen[yol] = h
    hatalar = []
    for yol, h in beklenen.items():
        p = hedef / yol
        if not p.is_file():
            hatalar.append(f"EKSİK {yol}")
        elif sha256(p) != h:
            hatalar.append(f"BOZUK {yol}")
    for p in dosyalar(hedef):
        if p.relative_to(hedef).as_posix() not in beklenen:
            hatalar.append(f"LİSTEDE YOK {p.relative_to(hedef).as_posix()}")
    return hatalar


def parcala(hedef: Path, cikti: Path, onek: str, sinir: int = PARCA_SINIRI) -> list[Path]:
    """Dosya sınırında açgözlü bölme (sıkıştırılmamış boyutla — üst sınır); tek dosya sınırı aşarsa DUR."""
    gruplar: list[list[Path]] = [[]]
    boy = 0
    for p in dosyalar(hedef) + [hedef / SHA_LISTESI]:
        b = p.stat().st_size
        if b > sinir:
            raise PaketHatasi(f"{p.name} tek başına parça sınırını ({sinir} B) aşıyor")
        if gruplar[-1] and boy + b > sinir:
            gruplar.append([])
            boy = 0
        gruplar[-1].append(p)
        boy += b
    cikti.mkdir(parents=True, exist_ok=True)
    out = []
    for i, grup in enumerate(gruplar, 1):
        z = cikti / f"{onek}-p{i}.zip"
        # cargo vendor crate dosyalarının bir kısmı 1980 öncesi zaman damgası taşır (crates.io arşivleri) → zip bunu 1980'e sabitler.
        with zipfile.ZipFile(z, "w", zipfile.ZIP_DEFLATED, allowZip64=True, strict_timestamps=False) as zf:
            for p in grup:
                zf.write(p, p.relative_to(hedef).as_posix())
        out.append(z)
    return out


def git_ucu(kok: Path) -> str:
    r = subprocess.run(["git", "-C", str(kok), "rev-parse", "HEAD"], capture_output=True, text=True)
    return r.stdout.strip() if r.returncode == 0 else "bilinmiyor"


def uret(a: argparse.Namespace, kosucu=subprocess.run, acici=urllib.request.urlopen) -> dict:
    kok = a.kok
    sha8 = kilit_hashle.kilitsha8(kok)
    hedef = a.cikti / sha8
    if (hedef / "paket.json").exists():
        raise PaketHatasi(
            f"{hedef} tamam (paket.json var) — aynı kilidin paketi zaten üretilmiş. EYLEM: `dogrula` ile denetleyin ya da başka --cikti verin"
        )
    # paket.json yoksa yarım üretim SÜRDÜRÜLÜR: python dosyaları yeniden doğrulanır, pip var olan tekerleği hash'le yeniden kullanır,
    # npm önbelleği yeniden kullanılır, cargo vendor dizini yeniden yazar.
    hata = kilit_hashle.denetle(kok)
    if hata:
        raise PaketHatasi("kilitler kurala uymuyor: " + "; ".join(hata[:3]))
    hedef.mkdir(parents=True, exist_ok=True)
    ozet: dict = {"python": python_dosyalari(kok, hedef, a.onbellek, acici)}
    ozet["tekerlek"] = tekerlekler(kok, hedef, a.pip_python, a.yerel_tekerlekler, a.onbellek, kosucu)
    ozet["npm"] = [] if a.npm_atla else npm_onbellek(kok, hedef, kosucu)
    ozet["cargo"] = "atlandı" if a.cargo_atla else cargo_vendor(kok, hedef, kosucu)
    surum = json.loads((kok / "tools" / "python" / "python-surumu.json").read_text(encoding="utf-8"))
    paket = {
        "aciklama": "PEMF Vet geliştirici ortamı çevrimdışı kurulum paketi (Y365 · Y366-3) — kur.ps1 -Kaynak <bu dizin> -Cevrimdisi",
        "kilitsha8": sha8,
        "python": surum["python"],
        "git_commit": git_ucu(kok),
        "uretim": _dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "kilitler": {y.name: sha256(y) for y in kilit_yollari(kok)}
        | {etiket: sha256(kok / yol) for etiket, yol, *_ in kilit_hashle.EK_KILITLER},
        "icerik": ozet,
        "pypi_disi": sorted((surum.get("pypi_disi") or {}).keys() - {"aciklama"}),
        "yalniz_kaynak_paket": sorted((surum.get("yalniz_kaynak_paket") or {}).keys()),
    }
    (hedef / "paket.json").write_text(json.dumps(paket, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    paket["dosya"] = sha_listesi_yaz(hedef)
    paket["bayt"] = sum(p.stat().st_size for p in dosyalar(hedef))
    if a.parcala:
        paket["parcalar"] = [
            (p.name, p.stat().st_size, sha256(p))
            for p in parcala(hedef, a.cikti, f"pemf-cevrimdisi-{sha8}", a.parca_siniri)
        ]
    return paket


def main(argv: list[str] | None = None) -> int:
    sys.stdout.reconfigure(errors="replace")  # cp1254 boruda '↔' / '→' çökme yapmasın (kod sayfası kapısı)
    p = argparse.ArgumentParser(prog="cevrimdisi_paket.py", description=__doc__.split("\n")[0])
    p.add_argument("--kok", type=Path, default=KOK)
    alt = p.add_subparsers(dest="komut", required=True)
    u = alt.add_parser("uret")
    u.add_argument("--cikti", type=Path, required=True)
    u.add_argument(
        "--onbellek", type=Path, default=None, help="daha önce indirilmiş dosyalar (SHA tutarsa ağdan inmez)"
    )
    u.add_argument("--yerel-tekerlekler", type=Path, default=None)
    u.add_argument("--pip-python", default=sys.executable)
    u.add_argument("--npm-atla", action="store_true")
    u.add_argument("--cargo-atla", action="store_true")
    u.add_argument("--parcala", action="store_true")
    u.add_argument("--parca-siniri", type=int, default=PARCA_SINIRI)
    d = alt.add_parser("dogrula")
    d.add_argument("dizin", type=Path)
    pr = alt.add_parser("parcala", help="tamamlanmış paket dizinini (SHA256SUMS tutarlı) sürüm eki parçalarına böler")
    pr.add_argument("dizin", type=Path)
    pr.add_argument("--cikti", type=Path, default=None, help="varsayılan: paket dizininin üstü")
    pr.add_argument("--parca-siniri", type=int, default=PARCA_SINIRI)
    a = p.parse_args(argv)
    try:
        if a.komut == "uret":
            paket = uret(a)
            print(
                json.dumps(
                    {k: paket[k] for k in ("kilitsha8", "dosya", "bayt", "icerik") if k in paket}, ensure_ascii=False
                )
            )
            for ad, boy, h in paket.get("parcalar", []):
                print(f"[PARÇA] {ad} {boy} {h}")
            print(
                f"[OK] paket {a.cikti / paket['kilitsha8']} · {paket['dosya']} dosya · {paket['bayt'] / 1024**3:.2f} GiB"
            )
            return 0
        hatalar = dogrula(a.dizin)
        if a.komut == "parcala" and not hatalar:
            sha8 = json.loads((a.dizin / "paket.json").read_text(encoding="utf-8"))["kilitsha8"]
            for z in parcala(a.dizin, a.cikti or a.dizin.parent, f"pemf-cevrimdisi-{sha8}", a.parca_siniri):
                print(f"[PARÇA] {z.name} {z.stat().st_size} {sha256(z)}")
    except (PaketHatasi, kilit_hashle.KilitHatasi, OSError) as e:
        print(f"[HATA] {e}")
        return 1
    for h in hatalar[:50]:
        print(f"[KIRMIZI] {h}")
    if hatalar:
        print(f"[KIRMIZI] {len(hatalar)} sorun. EYLEM: paketi yeniden kopyalayın / parçaları aynı klasöre yeniden açın")
        return 1
    print(f"[OK] {a.dizin}: SHA256SUMS tutarlı")
    return 0


if __name__ == "__main__":
    sys.exit(main())
