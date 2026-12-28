# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""C1 (istem 91 · Y364-6 · Y365 · PLAN-C §e) — geliştirici Python ortamının HASH'Lİ kilitleri.

Dört kilit (`tools/python/`), hepsi `ad==sürüm` + `--hash=sha256:…` (pip `--require-hashes`):
  requirements-lock.txt   ← `tools/build/myenv-requirements.txt` (kurtarma kilidi; birebir aynı küme — CI hâlâ onu okur)
  requirements-test.txt   ← kök `requirements-test.txt`'in kilit DIŞINDA kalan kapanışı (pytest eklentileri, PyMuPDF …)
  requirements-dev.txt    ← `pre-commit` (+ bağımlılıkları); ruff kilitte
  requirements-build.txt  ← `setuptools` + `wheel` + ürüne giren kilitsizler (S-C1.3). `Cython` (`tools/build/compile_pyd.py` kod koruması için ŞART)
                            YC1b'den beri kurtarma kilidinde → requirements-lock.txt'te (C1b, 26-12)
Hash'ler pip'in kendi indirdiği tekerleklerden (`pip download` → SHA-256 = `pip hash`); yeni bağımlılık yok.

Alt komutlar:
  uret --tekerlek-dizini <dizin>   (AĞ) dört kilidi üretir; tekerlekler dizinde kalır (çevrimdışı paket aynı dizini kullanır)
  denetle                          (ağsız) kilit kuralları — tools/ci/tests/test_C1_*.py ve setup.ps1 çağırır
  kilitsha8                        Python + npm + cargo kilitlerinin birleşik SHA-256'sının ilk 8 hanesi (çevrimdışı paket adı / sürüm eki etiketi)
  sapma --python <exe> [--kati]    kurulu ↔ kilit: eksik / sürüm farkı KIRMIZI; --kati: kilitsiz fazla paket de KIRMIZI
Çıkış: 0 temiz · 1 fark / hata (satır satır, EYLEM'li) · 2 kullanım.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

KOK = Path(__file__).resolve().parents[2]
TORCH_DIZINI = "https://download.pytorch.org/whl/cpu"
KILITLER = ("lock", "test", "dev", "build")
DEV_KOKLER = ("pre-commit", "mypy", "ruff")
BUILD_KOKLER = ("cython", "setuptools", "wheel")
#: S-C1.3 (temiz-oda provası, 04-12): bugünkü ÜRÜNE (base-deps) derleme makinesinde kurulu oldukları için giren, kurtarma kilidinde OLMAYAN
#: paketler — PyInstaller isteğe bağlı içe aktarmaları toplar: ultralytics → yt_dlp → curl_cffi · fsspec / sentry → aiohttp (+ frozenlist …)
#: · matplotlib / sentry → tornado. Kilitlenmezlerse temiz makinenin derlemesi FARKLI ürün çıkarır (paket yol tabanı 15 fark). Üründen
#: çıkarılmaları (spec `excludes`) ürün değişikliğidir → Y3 deps yayınına öneri; o gün buradan da düşer.
URUN_KOKLERI = ("yt-dlp", "aiohttp", "tornado")
ZORUNLU = {"lock": ("cython",), "build": ("setuptools", *URUN_KOKLERI), "dev": ("pre-commit",)}
#: Yorumlayıcı sürümü TEK KAYNAKTAN (python-version.json `python`): işaret değerlendirme, `pip download` etiketi ve offline_package.py bunu okur.
#: Eskiden sürüm ve ABI üç yerde elle yazılıydı; biri unutulsa kilit yanlış sürümün tekerleğini sessizce özetlerdi.
PY_TAM = str(json.loads((KOK / "tools" / "python" / "python-version.json").read_text(encoding="utf-8"))["python"])
PY_KISA = ".".join(PY_TAM.split(".")[:2])
PY_ABI = "cp" + PY_KISA.replace(".", "")
PIP_HEDEF = ["--platform", "win_amd64", "--python-version", PY_KISA, "--implementation", "cp",
             "--abi", PY_ABI, "--abi", "abi3", "--abi", "none"]  # fmt: skip
_PIN = re.compile(r"^([A-Za-z0-9][A-Za-z0-9_.\-]*)\s*==\s*([^\s;#\\]+)")
_HASH = re.compile(r"--hash=sha256:([0-9a-f]{64})\b")
_ORTAM = {
    "python_version": PY_KISA,
    "python_full_version": PY_TAM,
    "sys_platform": "win32",
    "platform_system": "Windows",
    "os_name": "nt",
    "implementation_name": "cpython",
    "platform_machine": "AMD64",
    "platform_python_implementation": "CPython",
}


class KilitHatasi(Exception):
    pass


def ad(x: str) -> str:
    return re.sub(r"[-_.]+", "-", x).lower()


def ayni(a: str, b: str) -> bool:
    from packaging.version import InvalidVersion, Version

    try:
        return Version(a) == Version(b)
    except InvalidVersion:
        return a == b


def yollar(kok: Path) -> dict[str, Path]:
    d = {k: kok / "tools" / "python" / f"requirements-{k}.txt" for k in KILITLER}
    d["surum"] = kok / "tools" / "python" / "python-version.json"
    d["myenv"] = kok / "tools" / "build" / "myenv-requirements.txt"
    d["kok_test"] = kok / "requirements-test.txt"
    d["kok_dev"] = kok / "requirements-dev.txt"
    d["uretim"] = kok / "requirements.txt"
    d["ci"] = kok / "tools" / "ci" / "ci_contract.json"
    return d


def duz_pinler(yol: Path) -> dict[str, tuple[str, str]]:
    """`ad==sürüm` satırları → {normal ad: (yazılan ad, sürüm)} (yorum / seçenek / aralık satırları atlanır)."""
    out: dict[str, tuple[str, str]] = {}
    for s in yol.read_text(encoding="utf-8").splitlines():
        m = _PIN.match(s.strip())
        if m:
            out[ad(m.group(1))] = (m.group(1), m.group(2))
    return out


def hashli_oku(yol: Path) -> dict[str, tuple[str, str, list[str]]]:
    """Hash'li kilit: {normal ad: (yazılan ad, sürüm, [sha256 …])}; devam satırları (`\\`) birleştirilir."""
    metin = yol.read_text(encoding="utf-8").replace("\\\r\n", " ").replace("\\\n", " ")
    out: dict[str, tuple[str, str, list[str]]] = {}
    for s in metin.splitlines():
        s = s.strip()
        if not s or s.startswith("#"):
            continue
        m = _PIN.match(s)
        if not m:
            raise KilitHatasi(f"{yol.name}: sabit olmayan satır: {s[:80]}")
        n = ad(m.group(1))
        if n in out:
            raise KilitHatasi(f"{yol.name}: {m.group(1)} iki kez")
        out[n] = (m.group(1), m.group(2), _HASH.findall(s))
    return out


def kapanis(kokler: list[str], kurulu: dict[str, tuple[str, list[str]]]) -> dict[str, str]:
    """Kurulu ortamın meta verisinden bağımlılık kapanışı (Windows / ürün CPython sürümü işaretleri, istenen ek'ler dahil) → {ad: sürüm}."""
    from packaging.requirements import Requirement

    gor: dict[str, set[str]] = {}
    yigin: list[tuple[str, set[str]]] = [(k, set()) for k in kokler]
    while yigin:
        k, ekler = yigin.pop()
        if k not in kurulu:
            raise KilitHatasi(
                f"{k} kurulu değil — kapanış eksik kalır. EYLEM: paketi kilitteki sürümüyle kurun ya da kök listeden çıkarın"
            )
        if k in gor and ekler <= gor[k]:
            continue
        gor[k] = gor.get(k, set()) | ekler
        for rs in kurulu[k][1]:
            r = Requirement(rs)
            if r.marker and not any(r.marker.evaluate({**_ORTAM, "extra": e}) for e in (gor[k] or {""})):
                continue
            yigin.append((ad(r.name), set(r.extras)))
    return {k: kurulu[k][0] for k in gor}


def kurulu_ortam() -> dict[str, tuple[str, list[str]]]:
    import importlib.metadata as md

    return {ad(d.metadata["Name"]): (d.version, list(d.requires or [])) for d in md.distributions()}


def gruplar(y: dict[str, Path], kurulu: dict[str, tuple[str, list[str]]]) -> dict[str, dict[str, tuple[str, str]]]:
    """Dört grubun {normal ad: (yazılan ad, sürüm)} kümesi; kilit = myenv birebir, diğerleri kurulu kapanışın kilit DIŞI kısmı."""
    lock = duz_pinler(y["myenv"])
    kok_test = duz_pinler(y["kok_test"])
    for n, (yazi, s) in kok_test.items():
        if n in kurulu and not ayni(kurulu[n][0], s):
            raise KilitHatasi(
                f"requirements-test.txt {yazi}=={s} ama kurulu {kurulu[n][0]}. EYLEM: ortamı ya da pini düzeltin"
            )
    alinan = set(lock)
    out = {"lock": lock}
    dev_kok = [k for k in DEV_KOKLER if k in kurulu]
    for grup, kokler in (("test", list(kok_test)), ("dev", dev_kok), ("build", [*BUILD_KOKLER, *URUN_KOKLERI])):
        k = kapanis(kokler, kurulu)
        out[grup] = {n: (n, v) for n, v in sorted(k.items()) if n not in alinan}
        alinan |= set(out[grup])
    return out


def tekerlek_esle(dizin: Path) -> dict[tuple[str, str], list[Path]]:
    """Dizindeki tekerlek + kaynak paketler → {(normal ad, sürüm): [dosya …]}."""
    from packaging.utils import InvalidSdistFilename, InvalidWheelFilename, parse_sdist_filename, parse_wheel_filename

    out: dict[tuple[str, str], list[Path]] = {}
    for p in sorted(dizin.iterdir()):
        try:
            if p.name.endswith(".whl"):
                n, v, _b, _t = parse_wheel_filename(p.name)
            elif p.name.endswith((".tar.gz", ".zip")):
                n, v = parse_sdist_filename(p.name)
            else:
                continue
        except (InvalidSdistFilename, InvalidWheelFilename):
            continue  # paket olmayan dosya (ör. aynı önbellekteki python-<sürüm>-embed-amd64.zip) — kilide girmez
        out.setdefault((ad(str(n)), str(v)), []).append(p)
    return out


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for blok in iter(lambda: f.read(1 << 20), b""):
            h.update(blok)
    return h.hexdigest()


def pip_indir(python: str, gereksinim: Path, dizin: Path, yerel: Path | None = None, kosucu=subprocess.run) -> None:
    """Tekerlek önce (`--prefer-binary`); tekerleği olmayan sürüm (bugün yalnız grad-cam) kaynak paket iner ve kurulumda build kilidindeki
    setuptools ile `--no-build-isolation` derlenir. `yerel` = PyPI'den KALKMIŞ sürümlerin doğrulanmış tekerlekleri (`--find-links`)."""
    komut = [python, "-m", "pip", "download", "--disable-pip-version-check", "--no-deps", "--prefer-binary",
             *PIP_HEDEF,
             "--extra-index-url", TORCH_DIZINI, "-d", str(dizin), "-r", str(gereksinim)]  # fmt: skip
    if yerel is not None:
        komut += ["--find-links", str(yerel)]
    r = kosucu(komut)
    if r.returncode != 0:
        raise KilitHatasi(f"pip download çıkış {r.returncode} ({gereksinim.name}). EYLEM: ağı denetleyin; sürüm PyPI'den kalkmışsa doğrulanmış "
                          "tekerleği --yerel-tekerlekler dizinine koyup python-version.json pypi_disi'ne yazın")  # fmt: skip


BASLIK = """# ÜRETİLDİ — elle düzenleme. Yeniden üret: python tools/python/lock_hash.py uret --tekerlek-dizini <dizin>
# Grup: {grup} · kaynak: {kaynak}
# Kurulum (setup.ps1 ile aynı): python -m pip install --no-deps --require-hashes -r tools/python/requirements-{grup}.txt
#   (çevrimiçi: --extra-index-url {torch} · çevrimdışı: --no-index --find-links <paket>\\tekerlekler)
"""
KAYNAK = {
    "lock": "tools/build/myenv-requirements.txt (birebir küme)",
    "test": "requirements-test.txt kapanışının kilit DIŞI kısmı",
    "dev": "requirements-dev.txt (kurulu olanlar) kapanışı",
    "build": "setuptools + wheel (kaynak paket derlemesi) + ürüne giren kilitsizler (S-C1.3)",
}


def yaz(grup: str, kume: dict[str, tuple[str, str]], esle: dict[tuple[str, str], list[Path]], hedef: Path) -> None:
    satirlar = [BASLIK.format(grup=grup, kaynak=KAYNAK[grup], torch=TORCH_DIZINI)]
    for n, (yazi, v) in kume.items():
        dosyalar = esle.get((n, v)) or next((ps for (en, ev), ps in esle.items() if en == n and ayni(ev, v)), None)
        if not dosyalar:
            raise KilitHatasi(f"{yazi}=={v}: tekerlek indirilmedi")
        hashler = sorted({sha256(p) for p in dosyalar})
        satirlar.append(f"{yazi}=={v} \\\n" + " \\\n".join(f"    --hash=sha256:{h}" for h in hashler) + "\n")
    hedef.write_text("".join(satirlar), encoding="utf-8", newline="\n")


def uret(kok: Path, tekerlek: Path, python: str, kurulu: dict[str, tuple[str, list[str]]], yerel: Path | None = None,
         kosucu=subprocess.run) -> dict[str, int]:  # fmt: skip
    y = yollar(kok)
    g = gruplar(y, kurulu)
    tekerlek.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="kilit") as tmp:
        for grup in KILITLER:
            duz = Path(tmp) / f"{grup}.txt"
            duz.write_text("".join(f"{yazi}=={v}\n" for yazi, v in g[grup].values()), encoding="utf-8")
            pip_indir(python, duz, tekerlek, yerel, kosucu)
    esle = tekerlek_esle(tekerlek)
    for grup in KILITLER:
        yaz(grup, g[grup], esle, y[grup])
    return {k: len(v) for k, v in g.items()}


def denetle(kok: Path) -> list[str]:
    y = yollar(kok)
    hatalar: list[str] = []
    kilit: dict[str, dict[str, tuple[str, str, list[str]]]] = {}
    for grup in KILITLER:
        try:
            kilit[grup] = hashli_oku(y[grup])
        except (OSError, KilitHatasi) as e:
            hatalar.append(f"{grup}: okunamadı ({e})")
            kilit[grup] = {}
            continue
        for n, (yazi, v, hs) in kilit[grup].items():
            if not hs:
                hatalar.append(f"{grup}: {yazi}=={v} hash'siz (--require-hashes kurulumu DURUR)")
    myenv = duz_pinler(y["myenv"])
    lock = kilit["lock"]
    for n, (yazi, v) in myenv.items():
        if n not in lock:
            hatalar.append(f"lock: {yazi}=={v} myenv kilidinde var, hash'li kilitte YOK")
        elif not ayni(lock[n][1], v):
            hatalar.append(f"lock: {yazi} myenv {v} ↔ hash'li {lock[n][1]}")
    for n in lock:
        if n not in myenv:
            hatalar.append(f"lock: {lock[n][0]} hash'li kilitte fazla (myenv'de yok)")
    birlesik: dict[str, tuple[str, str]] = {}
    for grup in KILITLER:
        for n, (yazi, v, _h) in kilit[grup].items():
            if n in birlesik:
                hatalar.append(f"{grup}: {yazi} hem {birlesik[n][0]} hem {grup} kilidinde")
            birlesik[n] = (grup, v)
    for kaynak, adi in (("kok_test", "requirements-test.txt"), ("uretim", "requirements.txt")):
        for n, (yazi, v) in duz_pinler(y[kaynak]).items():
            if n not in birlesik:
                hatalar.append(f"{adi}: {yazi}=={v} hiçbir hash'li kilitte yok")
            elif not ayni(birlesik[n][1], v):
                hatalar.append(f"{adi}: {yazi}=={v} ↔ {birlesik[n][0]} kilidinde {birlesik[n][1]}")
    for grup, zorunlu in ZORUNLU.items():
        for n in zorunlu:
            if n not in kilit[grup]:
                hatalar.append(
                    f"{grup}: {n} ZORUNLU (compile_pyd kod koruması / sır kapısı / ürüne giren paket S-C1.3) ama kilitte yok"
                )
    hatalar.extend(surum_denetle(y))
    hatalar.extend(pypi_disi_denetle(y, kilit))
    return hatalar


def pypi_disi_denetle(y: dict[str, Path], kilit: dict[str, dict[str, tuple[str, str, list[str]]]]) -> list[str]:
    """PyPI'den kalkmış her sürümün kayıtlı SHA-256'sı kilitteki hash'lerden biri olmalı (yoksa çevrimdışı paket o tekerleği taşımaz)."""
    try:
        kayit = json.loads(y["surum"].read_text(encoding="utf-8")).get("pypi_disi") or {}
    except (OSError, ValueError):
        return []  # surum_denetle zaten yazdı
    birlesik = {n: g for k in kilit.values() for n, g in k.items()}
    hatalar = []
    for n, o in kayit.items():
        if not isinstance(o, dict):
            continue
        g = birlesik.get(ad(n))
        if g is None or not ayni(g[1], str(o.get("surum"))):
            hatalar.append(f"pypi_disi {n}=={o.get('surum')} kilitte bu sürümle yok")
        elif o.get("sha256") not in g[2]:
            hatalar.append(f"pypi_disi {n}: kayıtlı tekerlek SHA-256'sı kilitteki hash'ler arasında yok")
    return hatalar


def surum_denetle(y: dict[str, Path]) -> list[str]:
    hatalar = []
    try:
        s = json.loads(y["surum"].read_text(encoding="utf-8"))
        ci = json.loads(y["ci"].read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        return [f"python-version.json / ci_contract.json okunamadı ({e})"]
    if s.get("python") != ci.get("urun_python"):
        hatalar.append(
            f"python-version.json python={s.get('python')} ↔ ci_contract urun_python={ci.get('urun_python')}"
        )
    for alan in ("gomulu_zip", "gelistirici_msi", "pip"):
        o = s.get(alan) or {}
        if not re.fullmatch(r"[0-9a-f]{64}", str(o.get("sha256", ""))):
            hatalar.append(f"python-version.json {alan}.sha256 64 hex değil")
        if not str(o.get("url", "")).startswith("https://") or not str(o.get("url", "")).endswith(
            "/" + str(o.get("ad", "?"))
        ):
            hatalar.append(f"python-version.json {alan}.url https:// ve ad ile bitmeli")
    if str(s.get("python")) not in str((s.get("gomulu_zip") or {}).get("ad", "")):
        hatalar.append("python-version.json gomulu_zip adı python sürümünü taşımıyor")
    return hatalar


#: K1 (C5, 26-12): çevrimdışı paket npm önbelleği + cargo vendor da taşır → bu kilitler de paket adına katılır; yoksa yalnız `package-lock.json` / `Cargo.lock`
#: değişince yayın kapısı BAYAT paketi geçirirdi. Özete dosyanın kendisi değil DIŞ paketlerin parmak izleri girer: kendi sürüm numaramız (Cargo.lock'taki
#: `pemf-*` crate'leri, her yayında artar) paketi bayatlatmaz. Etiket yol DEĞİLDİR: klasör taşınınca (C6) ad değişmez. setup.ps1 `KilitSha8` ile AYNI olmalı.
#: (etiket, kilit dosyası, parmak izi deseni, dış paket deseni — iki sayı eşit değilse parmak izsiz bağımlılık vardır → hata)
_NPM = (rb'"integrity": "([^"]+)"', rb'"resolved": "')
_CARGO = (rb'(?m)^checksum = "([0-9a-f]{64})"', rb"(?m)^source = ")
EK_KILITLER = (
    ("npm-ui", "frontend/ui/package-lock.json", *_NPM),
    ("npm-web", "frontend/web/package-lock.json", *_NPM),
    ("npm-dema", "frontend/dema-simulator/package-lock.json", *_NPM),
    ("cargo-launcher", "launcher/Cargo.lock", *_CARGO),
)


def ek_kilit_izleri(kok: Path) -> list[tuple[str, list[bytes]]]:
    """npm / cargo kilitlerindeki dış paketlerin parmak izleri, dosyadaki sırayla."""
    out = []
    for etiket, yol, iz, dis in EK_KILITLER:
        metin = (kok / yol).read_bytes()
        izler, adet = re.findall(iz, metin), len(re.findall(dis, metin))
        if not izler or len(izler) != adet:
            raise KilitHatasi(
                f"{yol}: {adet} dış paketin {len(izler)} parmak izi var — çevrimdışı paketin adı içeriğini temsil etmez. "
                "EYLEM: parmak izsiz (git / yerel yol) bağımlılığı kayıt defteri sürümüyle değiştirin"
            )
        out.append((etiket, izler))
    return out


def kilitsha8(kok: Path) -> str:
    y = yollar(kok)
    h = hashlib.sha256()
    for grup in KILITLER:
        h.update(f"requirements-{grup}.txt\n".encode())
        h.update(y[grup].read_bytes().replace(b"\r\n", b"\n"))
    for etiket, izler in ek_kilit_izleri(kok):
        h.update(etiket.encode() + b"\n" + b"\n".join(izler) + b"\n")
    return h.hexdigest()[:8]


_KURULU_BETIK = (
    "import importlib.metadata as m, json; "
    "print(json.dumps({d.metadata['Name']: d.version for d in m.distributions()}))"
)


def sapma(kok: Path, python: str, kati: bool, kosucu=subprocess.run) -> list[str]:
    y = yollar(kok)
    r = kosucu([python, "-I", "-c", _KURULU_BETIK], capture_output=True, text=True)
    if r.returncode != 0:
        return [
            f"{python} paket listesi alınamadı (çıkış {r.returncode}). EYLEM: Python kurulumunu denetleyin (setup.ps1)"
        ]
    kurulu = {ad(k): v for k, v in json.loads(r.stdout).items()}
    beklenen: dict[str, str] = {}
    for grup in KILITLER:
        beklenen.update({n: v for n, (_y, v, _h) in hashli_oku(y[grup]).items()})
    pip_surumu = json.loads(y["surum"].read_text(encoding="utf-8"))["pip"]["surum"]
    beklenen.setdefault("pip", pip_surumu)
    hatalar = [f"EKSİK {n}=={v}" for n, v in sorted(beklenen.items()) if n not in kurulu]
    hatalar += [
        f"SÜRÜM {n}: kilit {v} ↔ kurulu {kurulu[n]}"
        for n, v in sorted(beklenen.items())
        if n in kurulu and not ayni(kurulu[n], v)
    ]
    fazla = sorted(n for n in kurulu if n not in beklenen)
    if kati:
        hatalar += [f"FAZLA {n}=={kurulu[n]} (hiçbir kilitte yok)" for n in fazla]
    print(
        f"[sapma] kurulu {len(kurulu)} · kilit {len(beklenen)} · eksik/sürüm {len(hatalar) - (len(fazla) if kati else 0)} · kilitsiz fazla {len(fazla)}"
    )
    return hatalar


_EKSIK = re.compile(
    r"^([A-Za-z0-9][A-Za-z0-9_.\-]*) \S+ requires ([A-Za-z0-9][A-Za-z0-9_.\-]*), which is not installed"
)
_CATISMA = re.compile(r"^([A-Za-z0-9][A-Za-z0-9_.\-]*) \S+ has requirement ([A-Za-z0-9][A-Za-z0-9_.\-]*)")


def _istisna_mi(satir: str, istisna: set[str]) -> bool:
    if m := _EKSIK.match(
        satir
    ):  # "A x.y requires B, which is not installed": istisna "B" (kim isterse) ya da "A->B" (yalnız A için)
        return ad(m.group(2)) in istisna or f"{ad(m.group(1))}->{ad(m.group(2))}" in istisna
    return bool((m := _CATISMA.match(satir)) and f"{ad(m.group(1))}->{ad(m.group(2))}" in istisna)


def pip_check(kok: Path, python: str, kosucu=subprocess.run) -> list[str]:
    """`pip check` — python-version.json `pip_check_istisnasi`: "X" = BİLEREK kurulmayan X'in "requires X, which is not installed" satırı,
    "A->B" = A'nın B sürüm kısıtı çatışması (gerekçeli) sayılmaz; başka HER satır KIRMIZI."""
    istisna = {
        "->".join(ad(x) for x in k.split("->"))
        for k in (json.loads(yollar(kok)["surum"].read_text(encoding="utf-8")).get("pip_check_istisnasi") or {})
        if k != "aciklama"
    }
    r = kosucu([python, "-I", "-m", "pip", "check", "--disable-pip-version-check"], capture_output=True, text=True)
    satirlar = [x.strip() for x in (r.stdout or "").splitlines() if x.strip()]
    if r.returncode == 0:
        return []
    if not satirlar:
        return [f"pip check çıkış {r.returncode}: {(r.stderr or '').strip()[:200]}"]
    kalan = [x for x in satirlar if not _istisna_mi(x, istisna)]
    print(f"[pip-check] {len(satirlar)} satır · istisna {len(satirlar) - len(kalan)} · kalan {len(kalan)}")
    return kalan


def main(argv: list[str] | None = None) -> int:
    sys.stdout.reconfigure(errors="replace")  # cp1254 boruda '↔' / '→' çökme yapmasın (kod sayfası kapısı)
    p = argparse.ArgumentParser(prog="lock_hash.py", description=__doc__.split("\n")[0])
    p.add_argument("--kok", type=Path, default=KOK, help="depo kökü (testler sahte kök verir)")
    alt = p.add_subparsers(dest="komut", required=True)
    u = alt.add_parser("uret")
    u.add_argument("--tekerlek-dizini", type=Path, required=True)
    u.add_argument("--pip-python", default=sys.executable)
    u.add_argument(
        "--yerel-tekerlekler", type=Path, default=None, help="PyPI'den kalkmış sürümlerin doğrulanmış tekerlekleri"
    )
    alt.add_parser("denetle")
    alt.add_parser("kilitsha8")
    s = alt.add_parser("sapma")
    s.add_argument("--python", required=True)
    s.add_argument("--kati", action="store_true")
    c = alt.add_parser("pip-check")
    c.add_argument("--python", required=True)
    a = p.parse_args(argv)
    try:
        if a.komut == "uret":
            sayilar = uret(a.kok, a.tekerlek_dizini, a.pip_python, kurulu_ortam(), a.yerel_tekerlekler)
            print(
                "[OK] kilitler üretildi: "
                + " · ".join(f"{k} {v}" for k, v in sayilar.items())
                + f" · kilitsha8 {kilitsha8(a.kok)}"
            )
            return 0
        if a.komut == "kilitsha8":
            print(kilitsha8(a.kok))
            return 0
        if a.komut == "denetle":
            hatalar = denetle(a.kok)
        elif a.komut == "pip-check":
            hatalar = pip_check(a.kok, a.python)
        else:
            hatalar = sapma(a.kok, a.python, a.kati)
    except (
        KilitHatasi,
        OSError,
        ValueError,
        KeyError,
        ImportError,
    ) as e:  # ImportError: packaging yok (pip / kilit kurulmamış)
        print(f"[HATA] {e}")
        return 1
    for h in hatalar:
        print(f"[KIRMIZI] {h}")
    if hatalar:
        print(
            "EYLEM: kilitleri `python tools/python/lock_hash.py uret --tekerlek-dizini <dizin>` ile yeniden üretin ya da ortamı setup.ps1 ile kurun"
        )
        return 1
    print(f"[OK] {a.komut}: temiz")
    return 0


if __name__ == "__main__":
    sys.exit(main())
