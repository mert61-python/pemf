"""C1 (istem 91 · Y364-6 · Y365 · PLAN-C §e) — HASH'Lİ KİLİTLER: `tools/python/requirements-{lock,test,dev,build}.txt` + `lock_hash.py`.

NEDEN: gömülü Python + site-packages depoya GİRMEZ (Y365); yeni makine yalnız kilitten kurulur. 04-12 ölçümü: kurulu 296 paket = kurtarma
kilidi 236 + kilitsiz 60 — `Cython` (compile_pyd kod koruması) HİÇBİR kilitte yoktu; `mediapipe 0.10.9` (base-deps'e girer) PyPI'den
KALKMIŞ (404; 3.11 geçişinde kilitten çıktı). Kapı: dört kilit `--require-hashes` kurulabilir biçimde, kurtarma kilidiyle BİREBİR küme, kök requirements pinleri
kapsanır, Cython kilitte (YC1b'den beri kurtarma kilidinde, C1b 26-12), PyPI dışı tekerleğin SHA'sı kilitte; bugünkü ortamla eksik /
sürüm farkı 0.
"""

from __future__ import annotations

import ast
import importlib.util
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

from pemf_testkit import kok

KOK = kok()
ARAC = KOK / "tools" / "python" / "lock_hash.py"
H1 = "a" * 64
H2 = "b" * 64


@pytest.fixture(scope="module")
def kh():
    tanim = importlib.util.spec_from_file_location("_c1_kilit_hashle", ARAC)
    m = importlib.util.module_from_spec(tanim)
    tanim.loader.exec_module(m)
    return m


@pytest.fixture
def sahte_kok(tmp_path: Path) -> Path:
    """Gerçek dosyaların kopyası (kilitler + kaynaklar + sürüm + CI sözleşmesi) — mutantlar bunun üstünde."""
    for g in ("tools/python/requirements-lock.txt", "tools/python/requirements-test.txt", "tools/python/requirements-dev.txt",
              "tools/python/requirements-build.txt", "tools/python/python-version.json", "tools/build/myenv-requirements.txt",
              "tools/python/pins/requirements-test.txt", "tools/python/pins/requirements-dev.txt", "tools/python/pins/requirements.txt", "tools/ci/ci_contract.json",
              "frontend/ui/package-lock.json", "frontend/web/package-lock.json", "frontend/dema-simulator/package-lock.json", "launcher/Cargo.lock"):  # fmt: skip
        (tmp_path / g).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(KOK / g, tmp_path / g)
    return tmp_path


def _degistir(yol: Path, eski: str, yeni: str) -> None:
    s = yol.read_text(encoding="utf-8")
    assert eski in s, f"mutant uygulanamadı: {eski[:60]}"
    yol.write_text(s.replace(eski, yeni, 1), encoding="utf-8")


# ---------------------------------------------------------------- gerçek depo
def test_GERCEK_kilitler_kurala_uyar(kh):
    assert kh.denetle(KOK) == []


def test_GERCEK_kilit_kumeleri_olculen_sayilarla(kh):
    y = kh.yollar(KOK)
    sayilar = {g: len(kh.hashli_oku(y[g])) for g in kh.KILITLER}
    assert (
        sayilar["lock"] == len(kh.duz_pinler(y["myenv"])) == 231
    )  # 3.11: async-timeout + exceptiongroup · mediapipe + sounddevice + absl-py · curl_cffi düştü (kimse istemiyor)
    assert "cython" in kh.hashli_oku(y["lock"]), "Cython kilitte değil — compile_pyd temiz makinede derleyemez"
    assert "pymupdf" in kh.hashli_oku(y["test"])
    assert "pre-commit" in kh.hashli_oku(y["dev"])
    assert all(hs for g in kh.KILITLER for (_a, _v, hs) in kh.hashli_oku(y[g]).values())


def test_GERCEK_pypi_disi_BOS_mediapipe_KILITTE_YOK(kh):
    """3.11 geçişi: PyPI'den kalkan tek paket mediapipe'tı, ürün onu içe aktarmaz → kilitten çıktı; elle taşınan tekerlek kalmadı."""
    s = json.loads((KOK / "tools/python/python-version.json").read_text(encoding="utf-8"))
    assert [k for k, v in s["pypi_disi"].items() if isinstance(v, dict)] == []
    assert "mediapipe" not in kh.hashli_oku(kh.yollar(KOK)["lock"])


def test_pip_hedefi_ve_isaretler_python_surumu_jsondan(kh):
    s = json.loads((KOK / "tools/python/python-version.json").read_text(encoding="utf-8"))["python"]
    kisa = ".".join(s.split(".")[:2])
    assert (kh._ORTAM["python_version"], kh._ORTAM["python_full_version"]) == (kisa, s)
    hedef = kh.PIP_HEDEF[kh.PIP_HEDEF.index("--python-version") + 1]
    assert hedef == s, (
        f"pip {hedef} için indirir: yama sürümü verilmezse 3.X.0 sayılır, `>=3.X.5` isteyen tekerlek reddedilir"
    )
    assert "cp" + kisa.replace(".", "") in kh.PIP_HEDEF
    for arac in ("tools/python/lock_hash.py", "tools/release/offline_package.py"):
        assert not re.search(r'"(?:3\.\d+|cp3\d+)"', (KOK / arac).read_text(encoding="utf-8")), (
            f"{arac}: elle yazılmış Python sürümü"
        )


def test_kilitsha8_satir_sonundan_bagimsiz_icerige_duyarli(kh, sahte_kok):
    y = sahte_kok / "tools/python/requirements-dev.txt"
    lf = y.read_bytes().replace(
        b"\r\n", b"\n"
    )  # başlangıç satır sonu depo ayarına bağlı olmasın (autocrlf klonu zaten CRLF)
    y.write_bytes(lf)
    a = kh.kilitsha8(sahte_kok)
    y.write_bytes(lf.replace(b"\n", b"\r\n"))
    assert kh.kilitsha8(sahte_kok) == a
    _degistir(y, "pre-commit==", "pre-commit===")
    assert kh.kilitsha8(sahte_kok) != a
    assert len(a) == 8 and int(a, 16) >= 0


# ---------------------------------------------------------------- K1 (C5): npm + cargo kilitleri de paket adında
def _iz_degistir(yol: Path, desen: str) -> None:
    """İlk parmak izinin bir hanesini değiştirir (dış paket sürümü değişmiş gibi)."""
    s = yol.read_text(encoding="utf-8")
    m = re.search(desen, s)
    i = m.end() - 5
    yol.write_text(s[:i] + ("a" if s[i] != "a" else "b") + s[i + 1 :], encoding="utf-8")


@pytest.mark.parametrize(
    ("yol", "desen"),
    [
        ("frontend/ui/package-lock.json", r'"integrity": "[^"]+"'),
        ("frontend/web/package-lock.json", r'"integrity": "[^"]+"'),
        ("frontend/dema-simulator/package-lock.json", r'"integrity": "[^"]+"'),
        ("launcher/Cargo.lock", r'(?m)^checksum = "[0-9a-f]{64}"'),
    ],
)
def test_KRITIK_K1_npm_ya_da_cargo_kilidi_degisince_paket_ADI_degisir(kh, sahte_kok, yol, desen):
    """Yalnız npm / cargo kilidi değişse de yayın kapısı eski çevrimdışı paketi BAYAT saymalı (C1b'de geçiriyordu)."""
    a = kh.kilitsha8(sahte_kok)
    _iz_degistir(sahte_kok / yol, desen)
    assert kh.kilitsha8(sahte_kok) != a


def test_K1_kendi_surumumuz_artinca_paket_BAYATLAMAZ(kh, sahte_kok):
    """Her yayında artan `pemf-*` crate sürümü dış paketleri değiştirmez → 1 GB'lık paket boş yere yeniden üretilmesin."""
    a = kh.kilitsha8(sahte_kok)
    y = sahte_kok / "launcher/Cargo.lock"
    s = y.read_text(encoding="utf-8")
    yeni = re.sub(r'(name = "pemf-launcher-core"\nversion = ")[^"]+', r"\g<1>99.0.0", s)
    assert yeni != s, "mutant uygulanamadı"
    y.write_text(yeni, encoding="utf-8")
    assert kh.kilitsha8(sahte_kok) == a


def test_K1_paketin_BUTUN_npm_projeleri_ozette(kh):
    """`offline_package.NPM_PROJELERI`'ne proje eklenip özete eklenmezse o projenin kilidi yine görünmez olurdu."""
    tanim = importlib.util.spec_from_file_location("_c5_cp", KOK / "tools" / "release" / "offline_package.py")
    cp = importlib.util.module_from_spec(tanim)
    tanim.loader.exec_module(cp)
    npm = [yol.rsplit("/", 1)[0] for _e, yol, *_ in kh.EK_KILITLER if yol.endswith("package-lock.json")]
    assert npm == [p for p, _ek in cp.NPM_PROJELERI] and len(npm) == 3
    # Y812 (2.4.5): DEMA kilidinden React + babel ağacı çıktı (parmak izi ~180 → ~60)
    assert [len(izler) > 50 for _e, izler in kh.ek_kilit_izleri(KOK)] == [True] * 4, "vakum: parmak izi bulunamadı"


def test_K1_parmak_izsiz_bagimlilik_HATA(kh, sahte_kok):
    y = sahte_kok / "frontend/web/package-lock.json"
    _degistir(y, '"integrity": "', '"integrityYok": "')
    with pytest.raises(kh.KilitHatasi, match="frontend/web/package-lock.json.*EYLEM"):
        kh.kilitsha8(sahte_kok)


# ---------------------------------------------------------------- mutantlar (denetle KIRMIZI)
@pytest.mark.parametrize(
    ("dosya", "eski", "yeni", "beklenen"),
    [
        ("tools/python/requirements-lock.txt", "Cython==", "Cythonx==", "cython ZORUNLU"),
        ("tools/python/requirements-build.txt", "setuptools==", "setuptoolsx==", "setuptools ZORUNLU"),
        ("tools/python/requirements-dev.txt", "pre-commit==", "precommitx==", "pre-commit ZORUNLU"),
        ("tools/python/requirements-lock.txt", "numpy==1.26.4", "numpy==1.26.5", "numpy myenv 1.26.4"),
        (
            "tools/build/myenv-requirements.txt",
            "numpy==1.26.4",
            "numpy==1.26.4\nyeni-paket==1.0",
            "yeni-paket==1.0 myenv kilidinde var",
        ),
        (
            "tools/python/pins/requirements-test.txt",
            "pytest==",
            "pytest-yok-paket==1.0\npytest==",
            "hiçbir hash'li kilitte yok",
        ),
        ("tools/python/pins/requirements.txt", "numpy==1.26.4", "numpy==1.26.3", "numpy==1.26.3 ↔ lock"),
        ("tools/python/python-version.json", '"python": "3.11.9"', '"python": "3.11.8"', "urun_python"),
        ("tools/python/python-version.json", '"sha256": "009d6bf7', '"sha256": "X09d6bf7', "gomulu_zip.sha256"),
        (
            "tools/python/python-version.json",
            '"url": "https://www.python.org/ftp/python/3.11.9/amd64/dev.msi"',
            '"url": "http://x/dev.msi"',
            "gelistirici_msi.url",
        ),
        (
            "tools/python/python-version.json",
            '"ad": "python-3.11.9-embed-amd64.zip"',
            '"ad": "python-embed.zip"',
            "python sürümünü taşımıyor",
        ),
        (
            "tools/python/python-version.json",
            '"pypi_disi": {',
            '"pypi_disi": {"numpy": {"surum": "1.26.4", "sha256": "00"},',
            "kayıtlı tekerlek SHA-256",
        ),
        (
            "tools/python/python-version.json",
            '"pypi_disi": {',
            '"pypi_disi": {"numpy": {"surum": "1.26.5"},',
            "kilitte bu sürümle yok",
        ),
    ],
)
def test_MUTANT_denetle_KIRMIZI(kh, sahte_kok, dosya, eski, yeni, beklenen):
    _degistir(sahte_kok / dosya, eski, yeni)
    hatalar = kh.denetle(sahte_kok)
    assert any(beklenen in h for h in hatalar), hatalar[:5]


def test_MUTANT_hashsiz_ve_cift_satir_KIRMIZI(kh, sahte_kok):
    y = sahte_kok / "tools/python/requirements-test.txt"
    s = y.read_text(encoding="utf-8")
    y.write_text(s + "ekstra-paket==1.0\n", encoding="utf-8")
    assert any("ekstra-paket==1.0 hash'siz" in h for h in kh.denetle(sahte_kok))
    b = sahte_kok / "tools/python/requirements-build.txt"
    b.write_text(b.read_text(encoding="utf-8") + f"pymupdf==1.28.0 --hash=sha256:{H1}\n", encoding="utf-8")
    assert any("pymupdf hem test hem build" in h for h in kh.denetle(sahte_kok))


def test_MUTANT_aralikli_satir_ve_iki_kez_okunamaz(kh, sahte_kok):
    y = sahte_kok / "tools/python/requirements-dev.txt"
    y.write_text("pre-commit>=4.0\n", encoding="utf-8")
    assert any("dev: okunamadı" in h and "sabit olmayan" in h for h in kh.denetle(sahte_kok))
    y.write_text(f"pre-commit==4.6.1 --hash=sha256:{H1}\npre-commit==4.6.1 --hash=sha256:{H1}\n", encoding="utf-8")
    assert any("iki kez" in h for h in kh.denetle(sahte_kok))


def test_MUTANT_hashli_kilitte_fazla_ve_eksik_kilit_dosyasi(kh, sahte_kok):
    y = sahte_kok / "tools/python/requirements-lock.txt"
    y.write_text(y.read_text(encoding="utf-8") + f"fazla-paket==1.0 --hash=sha256:{H1}\n", encoding="utf-8")
    assert any("fazla-paket hash'li kilitte fazla" in h for h in kh.denetle(sahte_kok))
    (sahte_kok / "tools/python/requirements-build.txt").unlink()
    assert any(h.startswith("build: okunamadı") for h in kh.denetle(sahte_kok))


def test_surum_dosyasi_bozuk_KIRMIZI_ve_pypi_disi_yok_sayilir(kh, sahte_kok):
    (sahte_kok / "tools/python/python-version.json").write_text("{bozuk", encoding="utf-8")
    hatalar = kh.denetle(sahte_kok)
    assert any("okunamadı" in h for h in hatalar)
    s = json.loads((KOK / "tools/python/python-version.json").read_text(encoding="utf-8"))
    s["pypi_disi"]["not_sozluk"] = "metin girdi yok sayılır"
    (sahte_kok / "tools/python/python-version.json").write_text(json.dumps(s), encoding="utf-8")
    assert kh.denetle(sahte_kok) == []


# ---------------------------------------------------------------- üretim (ağsız, sahte pip)
def _kurulu() -> dict:
    return {
        "a": ("1.0", []),
        "pytest": (
            "9.0",
            [
                "iniconfig",
                "colorama ; sys_platform == 'win32'",
                "tomli ; python_version < '3.12'",
                "eski-python ; python_version < '3.11'",
                "yalniz-linux ; sys_platform == 'linux'",
            ],
        ),
        "iniconfig": ("2.0", []),
        "colorama": ("0.4", ["iniconfig"]),  # elmas: iniconfig iki yoldan (ikinci ziyaret atlanır)
        "tomli": ("2.0", []),
        "pre-commit": ("4.6.1", ["virtualenv[ekstra]"]),
        "virtualenv": ("21.0", ["filelock", "ekbag ; extra == 'ekstra'"]),
        "filelock": ("3.0", []),
        "ekbag": ("1.0", []),
        "cython": ("3.2.4", []),
        "setuptools": ("83.0.0", []),
        "wheel": ("0.47.0", ["a"]),
    }


def _uretim_kok(tmp_path: Path) -> Path:
    k = tmp_path / "depo"
    (k / "tools" / "python" / "pins").mkdir(parents=True)
    (k / "tools" / "build").mkdir(parents=True)
    (k / "tools" / "build" / "myenv-requirements.txt").write_text("# kilit\nA==1.0  # not\n", encoding="utf-8")
    (k / "tools/python/pins/requirements-test.txt").write_text("pytest==9.0\na==1.0\n", encoding="utf-8")
    (k / "tools/python/pins/requirements-dev.txt").write_text("pre-commit>=4\nmypy>=1\n", encoding="utf-8")
    return k


def test_uret_sahte_pip_ile_dort_kilit(kh, tmp_path):
    k = _uretim_kok(tmp_path)
    tek = tmp_path / "tek"
    cagrilar = []

    def sahte_pip(komut):
        cagrilar.append(komut)
        hedef = Path(komut[komut.index("-d") + 1])
        for s in Path(komut[komut.index("-r") + 1]).read_text(encoding="utf-8").splitlines():
            ad, v = s.split("==")
            n = ad.replace("-", "_")
            (hedef / (f"{n}-{v}.tar.gz" if n == "ekbag" else f"{n}-{v}-py3-none-any.whl")).write_bytes(
                f"{ad}{v}".encode()
            )
        (hedef / "notlar.txt").write_text("yok sayılır", encoding="utf-8")
        return SimpleNamespace(returncode=0)

    sayilar = kh.uret(k, tek, "py", _kurulu(), tmp_path / "yerel", kosucu=sahte_pip)
    assert sayilar == {"lock": 1, "test": 4, "dev": 4, "build": 3}
    assert all("--find-links" in c and "--prefer-binary" in c and "--only-binary=:all:" not in c for c in cagrilar)
    test = kh.hashli_oku(k / "tools/python/requirements-test.txt")
    assert set(test) == {"pytest", "iniconfig", "colorama", "tomli"}, (
        "işaretler (win32 / 3.11) değerlendirilmeli, linux ve 3.11 öncesi dalı atlanmalı"
    )
    dev = kh.hashli_oku(k / "tools/python/requirements-dev.txt")
    assert "ekbag" in dev and "mypy" not in dev, (
        "ek (extra) bağımlılığı alınmalı; kurulu olmayan mypy dev kökünden düşmeli"
    )
    assert set(kh.hashli_oku(k / "tools/python/requirements-build.txt")) == {
        "cython",
        "setuptools",
        "wheel",
    }
    satir = (k / "tools/python/requirements-lock.txt").read_text(encoding="utf-8")
    assert "A==1.0 \\\n    --hash=sha256:" in satir and satir.startswith("# ÜRETİLDİ")


def test_uret_hatalari(kh, tmp_path):
    k = _uretim_kok(tmp_path)
    with pytest.raises(kh.KilitHatasi, match="pip download çıkış 1"):
        kh.uret(k, tmp_path / "t1", "py", _kurulu(), kosucu=lambda c: SimpleNamespace(returncode=1))
    with pytest.raises(kh.KilitHatasi, match="tekerlek indirilmedi"):
        kh.uret(k, tmp_path / "t2", "py", _kurulu(), kosucu=lambda c: SimpleNamespace(returncode=0))
    eksik = _kurulu()
    del eksik["iniconfig"]
    with pytest.raises(kh.KilitHatasi, match="iniconfig kurulu değil"):
        kh.uret(k, tmp_path / "t3", "py", eksik, kosucu=lambda c: SimpleNamespace(returncode=0))
    farkli = _kurulu()
    farkli["pytest"] = ("8.0", farkli["pytest"][1])
    with pytest.raises(kh.KilitHatasi, match="pytest==9.0 ama kurulu 8.0"):
        kh.uret(k, tmp_path / "t4", "py", farkli, kosucu=lambda c: SimpleNamespace(returncode=0))


def test_yaz_surum_esdegerini_bulur_ve_ayni_gecersiz_surum(kh, tmp_path):
    w = tmp_path / "torch-2.1.2+cpu-cp310-cp310-win_amd64.whl"
    w.write_bytes(b"x")
    esle = {("torch", "2.1.2+cpu"): [w], ("zz", "01.0"): [w]}
    hedef = tmp_path / "k.txt"
    kh.yaz("lock", {"zz": ("zz", "1.0")}, esle, hedef)
    assert "zz==1.0" in hedef.read_text(encoding="utf-8")
    assert kh.ayni("bozuk!", "bozuk!") and not kh.ayni("bozuk!", "1.0")


def test_kurulu_ortam_bu_yorumlayicinin_meta_verisi(kh):
    k = kh.kurulu_ortam()
    assert "pytest" in k and isinstance(k["pytest"][1], list)


# ---------------------------------------------------------------- sapma / pip-check (sahte koşucu)
def _cevap(cikti: str, rc: int = 0, hata: str = ""):
    return lambda komut, **_: SimpleNamespace(returncode=rc, stdout=cikti, stderr=hata)


def test_sapma_eksik_surum_fazla(kh, sahte_kok, capsys):
    y = kh.yollar(sahte_kok)
    tum = {n: v for g in kh.KILITLER for n, (_a, v, _h) in kh.hashli_oku(y[g]).items()}
    tum["pip"] = "26.1.2"
    assert kh.sapma(sahte_kok, "py", kati=True, kosucu=_cevap(json.dumps(tum))) == []
    bozuk = dict(tum)
    del bozuk["numpy"]
    bozuk["torch"] = "2.2.0"
    bozuk["Fazla_Paket"] = "1.0"
    h = kh.sapma(sahte_kok, "py", kati=False, kosucu=_cevap(json.dumps(bozuk)))
    assert (
        "EKSİK numpy==1.26.4" in h and any(x.startswith("SÜRÜM torch") for x in h) and not any("FAZLA" in x for x in h)
    )
    h = kh.sapma(sahte_kok, "py", kati=True, kosucu=_cevap(json.dumps(bozuk)))
    assert "FAZLA fazla-paket==1.0 (hiçbir kilitte yok)" in h
    assert "paket listesi alınamadı" in kh.sapma(sahte_kok, "py", False, kosucu=_cevap("", rc=9))[0]
    assert "kilitsiz fazla 1" in capsys.readouterr().out


def test_pip_check_istisnalar_ve_kalan(kh, sahte_kok):
    istisnali = (
        "albucore 0.0.24 requires opencv-python-headless, which is not installed.\n"
        "tslearn 0.6.4 has requirement scikit-learn<1.7,>=1.3.2, but you have scikit-learn 1.7.2.\n"
    )
    assert kh.pip_check(sahte_kok, "py", kosucu=_cevap(istisnali, rc=1)) == []
    kalan = kh.pip_check(
        sahte_kok, "py", kosucu=_cevap(istisnali + "x 1.0 requires yok-paket, which is not installed.\n", rc=1)
    )
    assert kalan == ["x 1.0 requires yok-paket, which is not installed."]
    kalan = kh.pip_check(
        sahte_kok,
        "py",
        kosucu=_cevap("tensorboard 2.21.0 has requirement protobuf<8, but you have protobuf 3.20.3.\n", rc=1),
    )
    assert len(kalan) == 1, "istisna listesinde olmayan sürüm çatışması KIRMIZI kalmalı"
    assert kh.pip_check(sahte_kok, "py", kosucu=_cevap("No broken requirements found.\n")) == []
    assert "pip check çıkış 2" in kh.pip_check(sahte_kok, "py", kosucu=_cevap("", rc=2, hata="patladı"))[0]


# ---------------------------------------------------------------- komut satırı
def test_main_alt_komutlar(kh, sahte_kok, monkeypatch, capsys, tmp_path):
    assert kh.main(["--kok", str(sahte_kok), "denetle"]) == 0
    assert kh.main(["--kok", str(sahte_kok), "kilitsha8"]) == 0
    assert capsys.readouterr().out.strip().endswith(kh.kilitsha8(sahte_kok))
    monkeypatch.setattr(kh, "sapma", lambda kok, py, kati: ["EKSİK x==1"])
    assert kh.main(["--kok", str(sahte_kok), "sapma", "--python", "py", "--kati"]) == 1
    assert "[KIRMIZI] EKSİK x==1" in capsys.readouterr().out
    monkeypatch.setattr(kh, "pip_check", lambda kok, py: [])
    assert kh.main(["--kok", str(sahte_kok), "pip-check", "--python", "py"]) == 0
    monkeypatch.setattr(kh, "uret", lambda *a: {"lock": 1})
    monkeypatch.setattr(kh, "kurulu_ortam", dict)
    assert kh.main(["--kok", str(sahte_kok), "uret", "--tekerlek-dizini", str(tmp_path)]) == 0
    assert "kilitler üretildi: lock 1" in capsys.readouterr().out
    monkeypatch.setattr(kh, "uret", lambda *a: (_ for _ in ()).throw(kh.KilitHatasi("ağ yok")))
    assert kh.main(["--kok", str(sahte_kok), "uret", "--tekerlek-dizini", str(tmp_path)]) == 1


def test_komut_satiri_gercek_surec(sahte_kok):
    r = subprocess.run(
        [sys.executable, "-I", str(ARAC), "--kok", str(sahte_kok), "denetle"],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    assert r.returncode == 0 and "denetle: temiz" in r.stdout


def test_dogrudan_calistirma_main_bloku(kh, sahte_kok, monkeypatch):
    import runpy

    monkeypatch.setattr(sys, "argv", [str(ARAC), "--kok", str(sahte_kok), "kilitsha8"])
    with pytest.raises(SystemExit) as e:
        runpy.run_path(str(ARAC), run_name="__main__")
    assert e.value.code == 0


def test_main_packaging_yokken_iz_degil_EYLEMli_hata(kh, sahte_kok, monkeypatch, capsys):
    """Temiz-oda provasında pip kurulamayınca `denetle` packaging'siz koştu ve iz (traceback) bastı → tek satır [HATA]."""

    def yok(_kok):
        raise ImportError("No module named 'packaging'")

    monkeypatch.setattr(kh, "denetle", yok)
    assert kh.main(["--kok", str(sahte_kok), "denetle"]) == 1
    assert "[HATA] No module named 'packaging'" in capsys.readouterr().out


def test_KRITIK_GERCEK_urunun_KULLANMADIGI_paketler_kilitte_YOK_ve_derleme_DISLAR(kh):
    """Biri kilide dönerse kitaplıkların isteğe bağlı içe aktarması onu yeniden pakete sokar."""
    s = json.loads((KOK / "tools/python/python-version.json").read_text(encoding="utf-8"))
    disarida = {x for v in s["bilerek_disarida"].values() if isinstance(v, list) for x in v}
    ag = {"yt-dlp", "curl-cffi", "aiohttp", "tornado", "frozenlist", "aiosignal", "aiohappyeyeballs", "mediapipe"}
    assert ag <= disarida
    for grup in kh.KILITLER:
        assert not disarida & set(kh.hashli_oku(kh.yollar(KOK)[grup])), f"{grup}: 'bilerek dışarıda' paket kilitte"
    spec = (KOK / "tools/build/PEMF_Backend_onedir.spec").read_text(encoding="utf-8")
    dislanan = {ast.literal_eval(x) for x in _spec_excludes(spec)}
    assert {a.replace("-", "_") for a in ag} <= dislanan


def _spec_excludes(kaynak: str) -> list[ast.expr]:
    return next(
        k.value.elts
        for d in ast.walk(ast.parse(kaynak))
        if isinstance(d, ast.Call)
        for k in d.keywords
        if k.arg == "excludes"
    )


def test_tekerlek_esle_paket_olmayan_dosyayi_ATLAR(kh, tmp_path):
    """Önbellek dizininde gömülü Python zip'i de durur (offline_package --onbellek ortak) — kaynak paket sanılıp üretim düşmemeli."""
    for ad in ("python-3.10.2-embed-amd64.zip", "a-1.0-py3-none-any.whl", "b-2.0.tar.gz", "bozuk.whl", "dev.msi"):
        (tmp_path / ad).write_bytes(b"x")
    assert set(kh.tekerlek_esle(tmp_path)) == {("a", "1.0"), ("b", "2.0")}


def test_pip_check_EKSIK_bicimde_A_B_istisnasi_yalniz_o_paket_icin(kh, sahte_kok):
    """Temiz-oda provası: "celldetection 0.4.9 requires tensorboard, which is not installed." — "A->B" istisnası EKSİK biçiminde de
    geçerli olmalı (ilk sürüm yalnız sürüm çatışması biçimini tanıyordu); başka bir paketin aynı eksiği KIRMIZI kalır."""
    satirlar = (
        "celldetection 0.4.9 requires tensorboard, which is not installed.\n"
        "albumentations 2.0.8 requires opencv-python-headless, which is not installed.\n"
    )
    assert kh.pip_check(sahte_kok, "py", kosucu=_cevap(satirlar, rc=1)) == []
    baska = "baska-paket 1.0 requires tensorboard, which is not installed.\n"
    assert kh.pip_check(sahte_kok, "py", kosucu=_cevap(satirlar + baska, rc=1)) == [baska.strip()]
