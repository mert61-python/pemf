"""C1 (istem 91 · Y365 · Y366-3) — ÇEVRİMDIŞI KURULUM PAKETİ üreticisi `tools/release/cevrimdisi_paket.py` (ağsız; sahte pip / npm / cargo).

NEDEN: internetsiz yeni makine kurulumu tek pakete dayanır — SHA'sı tutmayan dosya pakete GİREMEZ, kilitte olmayan tekerlek GİREMEZ, SHA
listesi her dosyayı kapsar (eksik / bozuk / fazla dosya KIRMIZI), parçalar dosya sınırında ≤ 1,9 GiB ve birlikte açılınca paket birebir
geri gelir, aynı kilidin TAMAMLANMIŞ paketi üstüne yazılmaz. Gerçek üretim + temiz-oda provası rapor `PROJE-YAPISI-C-UYGULAMA.md` C1.
"""

from __future__ import annotations

import argparse
import hashlib
import importlib.util
import io
import json
import shutil
import zipfile
from pathlib import Path
from types import SimpleNamespace

import pytest

KOK = Path(__file__).resolve().parents[1]
ARAC = KOK / "tools" / "release" / "cevrimdisi_paket.py"


@pytest.fixture(scope="module")
def cp():
    tanim = importlib.util.spec_from_file_location("_c1_cevrimdisi_paket", ARAC)
    m = importlib.util.module_from_spec(tanim)
    tanim.loader.exec_module(m)
    return m


def _h(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def _kucuk_kok(tmp_path: Path) -> Path:
    """Kendi küçük kilitleri olan sahte depo: a-1.0 (tekerlek) + b-2.0 (kaynak paket)."""
    k = tmp_path / "depo"
    (k / "tools" / "python").mkdir(parents=True)
    (k / "tools/python/requirements-lock.txt").write_text(f"a==1.0 --hash=sha256:{_h(b'A10')}\n", encoding="utf-8")
    (k / "tools/python/requirements-test.txt").write_text(f"b==2.0 --hash=sha256:{_h(b'B20')}\n", encoding="utf-8")
    (k / "tools/python/requirements-dev.txt").write_text("", encoding="utf-8")
    (k / "tools/python/requirements-build.txt").write_text("", encoding="utf-8")
    s = {"python": "3.10.2"}
    for alan, ad, icerik in (
        ("gomulu_zip", "python-3.10.2-embed-amd64.zip", b"ZIP"),
        ("gelistirici_msi", "dev.msi", b"MSI"),
        ("pip", "pip-1-py3-none-any.whl", b"PIP"),
    ):
        s[alan] = {"ad": ad, "url": f"https://ornek.invalid/{ad}", "sha256": _h(icerik)}
    (k / "tools/python/python-surumu.json").write_text(json.dumps(s), encoding="utf-8")
    return k


def _acici(icerikler: dict[str, bytes]):
    cagri = []

    def ac(url):
        cagri.append(url)
        return io.BytesIO(icerikler[url.rsplit("/", 1)[-1]])

    ac.cagri = cagri
    return ac


# ---------------------------------------------------------------- python dosyaları
def test_python_dosyalari_onbellek_ag_ve_SHA_tutmazsa_siler(cp, tmp_path):
    k = _kucuk_kok(tmp_path)
    onb = tmp_path / "onb"
    onb.mkdir()
    (onb / "dev.msi").write_bytes(b"MSI")
    (onb / "pip-1-py3-none-any.whl").write_bytes(b"BOZUK-ONBELLEK")  # SHA tutmayan önbellek → ağdan iner
    ac = _acici({"python-3.10.2-embed-amd64.zip": b"ZIP", "pip-1-py3-none-any.whl": b"PIP"})
    kaynak = cp.python_dosyalari(k, tmp_path / "p", onb, ac)
    assert kaynak == {"python-3.10.2-embed-amd64.zip": "ağ", "dev.msi": "önbellek", "pip-1-py3-none-any.whl": "ağ"}
    assert (tmp_path / "p/python/dev.msi").read_bytes() == b"MSI"
    with pytest.raises(cp.PaketHatasi, match="SHA-256 tutmadı"):
        cp.indir("https://x.invalid/dev.msi", tmp_path / "q/dev.msi", _h(b"MSI"), None, _acici({"dev.msi": b"SAHTE"}))
    assert not (tmp_path / "q/dev.msi").exists(), "SHA'sı tutmayan dosya diskte KALMAMALI"


# ---------------------------------------------------------------- tekerlekler
def test_tekerlekler_onbellekten_kilitli_olanlar_pip_kalan(cp, tmp_path):
    k = _kucuk_kok(tmp_path)
    onb = tmp_path / "onb"
    onb.mkdir()
    (onb / "a-1.0-py3-none-any.whl").write_bytes(b"A10")
    (onb / "z-9.0-py3-none-any.whl").write_bytes(b"KILITSIZ")
    (onb / "not.txt").write_text("x", encoding="utf-8")
    komutlar = []

    def pip(komut):
        komutlar.append(komut)
        (Path(komut[komut.index("-d") + 1]) / "b-2.0.tar.gz").write_bytes(b"B20")
        return SimpleNamespace(returncode=0)

    hedef = tmp_path / "h"
    assert cp.tekerlekler(k, hedef, "py", tmp_path / "yerel", onb, pip) == 2
    assert sorted(p.name for p in (hedef / "tekerlekler").iterdir()) == ["a-1.0-py3-none-any.whl", "b-2.0.tar.gz"]
    c = komutlar[0]
    assert "--require-hashes" in c and "--no-deps" in c and c.count("-r") == 4 and "--find-links" in c


def test_tekerlekler_hatalari(cp, tmp_path):
    k = _kucuk_kok(tmp_path)
    with pytest.raises(cp.PaketHatasi, match="pip download --require-hashes çıkış 3"):
        cp.tekerlekler(k, tmp_path / "h1", "py", None, None, lambda c: SimpleNamespace(returncode=3))

    def fazla(komut):
        (Path(komut[komut.index("-d") + 1]) / "kotu-1.0-py3-none-any.whl").write_bytes(b"KILITTE-YOK")
        return SimpleNamespace(returncode=0)

    with pytest.raises(cp.PaketHatasi, match="kilitte olmayan dosya"):
        cp.tekerlekler(k, tmp_path / "h2", "py", None, tmp_path / "olmayan-onbellek", fazla)


# ---------------------------------------------------------------- npm / cargo
def test_npm_onbellek_yalniz_kilit_dosyalari_ve_hatalar(cp, tmp_path):
    k = tmp_path / "depo"
    for proje, _ in cp.NPM_PROJELERI:
        (k / proje).mkdir(parents=True)
        (k / proje / "package.json").write_text("{}", encoding="utf-8")
        (k / proje / "package-lock.json").write_text("{}", encoding="utf-8")
    cagri = []

    def npm(komut, cwd, shell):
        cagri.append((komut, sorted(p.name for p in Path(cwd).iterdir())))
        onb = Path(komut[komut.index("--cache") + 1])
        (onb / "_logs").mkdir(parents=True, exist_ok=True)
        return SimpleNamespace(returncode=0)

    hedef = tmp_path / "h"
    assert cp.npm_onbellek(k, hedef, npm) == [p for p, _ in cp.NPM_PROJELERI]
    assert all(dosyalar == ["package-lock.json", "package.json"] for _, dosyalar in cagri), "kaynak ağaç kopyalanmamalı"
    assert "--legacy-peer-deps" in cagri[0][0] and "--ignore-scripts" in cagri[0][0]
    assert not (hedef / "npm-onbellek" / "_logs").exists()
    with pytest.raises(cp.PaketHatasi, match="npm ci .* çıkış 7"):
        cp.npm_onbellek(k, tmp_path / "h2", lambda c, cwd, shell: SimpleNamespace(returncode=7))
    (k / "frontend/web/package-lock.json").unlink()
    with pytest.raises(cp.PaketHatasi, match="frontend/web/package-lock.json yok"):
        cp.npm_onbellek(k, tmp_path / "h3", npm)


def test_cargo_vendor_toml_ve_hata(cp, tmp_path):
    def cargo(komut, capture_output, text):
        v = Path(komut[-1])
        (v / "serde-1.0").mkdir(parents=True)
        (v / "libc-0.2").mkdir()
        return SimpleNamespace(returncode=0, stderr="")

    assert cp.cargo_vendor(tmp_path / "depo", tmp_path / "h", cargo) == "2 crate"
    toml = (tmp_path / "h/cargo-vendor.toml").read_text(encoding="utf-8")
    assert 'replace-with = "vendored-sources"' in toml and "{VENDOR}" in toml
    with pytest.raises(cp.PaketHatasi, match="cargo vendor çıkış 101"):
        cp.cargo_vendor(
            tmp_path / "depo", tmp_path / "h2", lambda *a, **k: SimpleNamespace(returncode=101, stderr="ağ yok")
        )


# ---------------------------------------------------------------- SHA listesi / doğrulama / parçalar
def _paket(tmp_path: Path) -> Path:
    h = tmp_path / "paket"
    for yol, icerik in (
        ("python/a.zip", b"1" * 300),
        ("tekerlekler/b.whl", b"2" * 300),
        ("npm-onbellek/c/d", b"3" * 300),
        ("paket.json", b'{"kilitsha8": "abcd1234"}'),
    ):
        (h / yol).parent.mkdir(parents=True, exist_ok=True)
        (h / yol).write_bytes(icerik)
    return h


def test_sha_listesi_ve_dogrula_EKSIK_BOZUK_FAZLA(cp, tmp_path):
    h = _paket(tmp_path)
    assert cp.dogrula(h) == [f"{cp.SHA_LISTESI} yok — paket eksik ya da parçalar açılmamış"]
    assert cp.sha_listesi_yaz(h) == 4
    assert cp.dogrula(h) == []
    (h / "python/a.zip").write_bytes(b"degisti")
    (h / "tekerlekler/b.whl").unlink()
    (h / "fazla.txt").write_text("x", encoding="utf-8")
    assert sorted(cp.dogrula(h)) == ["BOZUK python/a.zip", "EKSİK tekerlekler/b.whl", "LİSTEDE YOK fazla.txt"]


def test_parcala_dosya_sinirinda_ve_birlikte_acilinca_birebir(cp, tmp_path):
    h = _paket(tmp_path)
    cp.sha_listesi_yaz(h)
    parcalar = cp.parcala(h, tmp_path / "cikti", "pemf-cevrimdisi-abcd1234", sinir=700)
    assert [p.name for p in parcalar] == [f"pemf-cevrimdisi-abcd1234-p{i}.zip" for i in (1, 2)]
    acik = tmp_path / "acik"
    for p in parcalar:
        with zipfile.ZipFile(p) as z:
            assert sum(i.file_size for i in z.infolist()) <= 700
            z.extractall(acik)
    assert cp.dogrula(acik) == []
    with pytest.raises(cp.PaketHatasi, match="tek başına parça sınırını"):
        cp.parcala(h, tmp_path / "c2", "x", sinir=100)


def test_parcala_1980_oncesi_zaman_damgasi(cp, tmp_path):
    import os

    h = _paket(tmp_path)
    os.utime(h / "python/a.zip", (0, 0))  # crates.io arşivlerindeki gibi 1970
    cp.sha_listesi_yaz(h)
    (z,) = cp.parcala(h, tmp_path / "c", "p")
    with zipfile.ZipFile(z) as zf:
        assert zf.getinfo("python/a.zip").date_time[0] == 1980


def test_git_ucu(cp, tmp_path):
    assert len(cp.git_ucu(KOK)) == 40
    assert cp.git_ucu(tmp_path) == "bilinmiyor"


# ---------------------------------------------------------------- uret (uçtan uca, sahtelerle)
@pytest.fixture
def gercek_kilitli_kok(tmp_path: Path) -> Path:
    k = tmp_path / "gk"
    for g in ("tools/python/requirements-lock.txt", "tools/python/requirements-test.txt", "tools/python/requirements-dev.txt",
              "tools/python/requirements-build.txt", "tools/python/python-surumu.json", "tools/build/myenv-requirements.txt",
              "requirements-test.txt", "requirements-dev.txt", "requirements.txt", "tools/ci/ci_sozlesmesi.json",
              "frontend/ui/package-lock.json", "frontend/web/package-lock.json", "frontend/dema-simulator/package-lock.json", "launcher/Cargo.lock"):  # fmt: skip
        (k / g).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(KOK / g, k / g)
    return k


def _arg(kok: Path, cikti: Path, **ek) -> argparse.Namespace:
    a = dict(kok=kok, cikti=cikti, onbellek=None, yerel_tekerlekler=None, pip_python="py", npm_atla=False, cargo_atla=False,
             parcala=True, parca_siniri=cp_PARCA)  # fmt: skip
    a.update(ek)
    return argparse.Namespace(**a)


cp_PARCA = int(1.9 * 1024**3)


def test_uret_uctan_uca_ve_tamam_paket_ustune_yazilmaz(cp, gercek_kilitli_kok, tmp_path, monkeypatch):
    def py_dosya(kok, hedef, onbellek, acici):
        (hedef / "python").mkdir(parents=True)
        (hedef / "python/x.zip").write_bytes(b"x")
        return {"x.zip": "ağ"}

    def teker(kok, hedef, python, yerel, onbellek, kosucu):
        (hedef / "tekerlekler").mkdir()
        (hedef / "tekerlekler/a.whl").write_bytes(b"a")
        return 1

    monkeypatch.setattr(cp, "python_dosyalari", py_dosya)
    monkeypatch.setattr(cp, "tekerlekler", teker)
    monkeypatch.setattr(cp, "npm_onbellek", lambda kok, hedef, kosucu: ["frontend/ui"])
    monkeypatch.setattr(cp, "cargo_vendor", lambda kok, hedef, kosucu: "3 crate")
    paket = cp.uret(_arg(gercek_kilitli_kok, tmp_path / "c"))
    sha8 = paket["kilitsha8"]
    hedef = tmp_path / "c" / sha8
    pj = json.loads((hedef / "paket.json").read_text(encoding="utf-8"))
    assert pj["kilitsha8"] == sha8 and pj["pypi_disi"] == ["mediapipe"] and pj["yalniz_kaynak_paket"] == ["grad-cam"]
    assert pj["icerik"] == {"python": {"x.zip": "ağ"}, "tekerlek": 1, "npm": ["frontend/ui"], "cargo": "3 crate"}
    assert set(pj["kilitler"]) == {
        "requirements-lock.txt",
        "requirements-test.txt",
        "requirements-dev.txt",
        "requirements-build.txt",
        "npm-ui",
        "npm-web",
        "npm-dema",
        "cargo-launcher",
    }
    assert (
        cp.dogrula(hedef) == [] and paket["dosya"] == 3 and paket["parcalar"][0][0] == f"pemf-cevrimdisi-{sha8}-p1.zip"
    )
    with pytest.raises(cp.PaketHatasi, match="tamam .paket.json var."):
        cp.uret(_arg(gercek_kilitli_kok, tmp_path / "c"))
    a2 = _arg(gercek_kilitli_kok, tmp_path / "c2", npm_atla=True, cargo_atla=True, parcala=False)
    p2 = cp.uret(a2)
    assert p2["icerik"]["npm"] == [] and p2["icerik"]["cargo"] == "atlandı" and "parcalar" not in p2


def test_uret_kilit_kurala_uymazsa_DURUR(cp, gercek_kilitli_kok, tmp_path):
    y = gercek_kilitli_kok / "tools/python/requirements-build.txt"
    s = y.read_text(encoding="utf-8")
    assert s.count("\nsetuptools==") == 1, "mutant uygulanamadı"
    y.write_text(s.replace("\nsetuptools==", "\nsetuptoolsx=="), encoding="utf-8")
    with pytest.raises(cp.PaketHatasi, match="kilitler kurala uymuyor"):
        cp.uret(_arg(gercek_kilitli_kok, tmp_path / "c"))
    assert not any((tmp_path / "c").glob("*/paket.json"))


def test_main_uret_dogrula_parcala_hata(cp, tmp_path, monkeypatch, capsys):
    h = _paket(tmp_path)
    cp.sha_listesi_yaz(h)
    assert cp.main(["dogrula", str(h)]) == 0
    assert cp.main(["parcala", str(h), "--cikti", str(tmp_path / "pc")]) == 0
    assert "[PARÇA] pemf-cevrimdisi-abcd1234-p1.zip" in capsys.readouterr().out
    (h / "python/a.zip").write_bytes(b"bozuk")
    assert cp.main(["dogrula", str(h)]) == 1
    assert cp.main(["parcala", str(h)]) == 1, "SHA'sı tutmayan paket parçalanmamalı"
    assert "BOZUK python/a.zip" in capsys.readouterr().out
    monkeypatch.setattr(
        cp,
        "uret",
        lambda a: {
            "kilitsha8": "abcd1234",
            "dosya": 1,
            "bayt": 10,
            "icerik": {},
            "parcalar": [("p1.zip", 5, "e" * 64)],
        },
    )
    assert cp.main(["uret", "--cikti", str(tmp_path / "u")]) == 0
    assert "[PARÇA] p1.zip 5" in capsys.readouterr().out
    monkeypatch.setattr(cp, "uret", lambda a: (_ for _ in ()).throw(cp.PaketHatasi("ağ yok")))
    assert cp.main(["uret", "--cikti", str(tmp_path / "u")]) == 1
    assert "[HATA] ağ yok" in capsys.readouterr().out


def test_dogrudan_calistirma_main_bloku(cp, tmp_path, monkeypatch):
    import runpy
    import sys

    h = _paket(tmp_path)
    cp.sha_listesi_yaz(h)
    monkeypatch.setattr(sys, "argv", [str(ARAC), "dogrula", str(h)])
    with pytest.raises(SystemExit) as e:
        runpy.run_path(str(ARAC), run_name="__main__")
    assert e.value.code == 0
