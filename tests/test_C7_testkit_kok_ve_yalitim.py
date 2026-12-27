# Author: mertaygn, cglrgrkn
"""C7 (istem 91) — testler birden çok köke dağıtılabilsin diye dört sessiz tuzak KAPALI kalır:

· T1 depo kökü dosya DERİNLİĞİNDEN hesaplanmaz (`parents[1]`, `.parent.parent`): dosya taşınınca kök yanlış dizine düşer ve kaynak okuyan
  kapı "dosya yok → boş liste" ile SESSİZCE yeşil kalırdı → `pemf_testkit.kok()` (işaret dosyalı, bulamazsa DÜŞER)
· T2 test dosyası başka test dosyasını içe aktarmaz (farklı klasöre düşen çift kırılır) → `pemf_testkit/ortak/`
· T3 test kodu `sys.path`'e dokunmaz (sıraya bağlı gölgeleme) → pyproject `pythonpath`; kalan istisnalar gerekçeli
· T4 `--import-mode=importlib`; iki test dosyası aynı adı taşımaz, import kökleri birbirini / standart kitaplığı gölgelemez
· yalıtım eklentisi HER test kökünde etkin (bir kökte yüklenmezse süit gerçek ProgramData'ya / kasaya yazar)
· `tools/ci/test_yerlesimi.json` her test dosyasına TEK hedef klasör verir (dağıtım aşamasının girdisi)
"""

from __future__ import annotations

import ast
import json
import re
import subprocess
import sys
from collections import Counter
from pathlib import Path

import pytest

import pemf_testkit
from pemf_testkit import (
    PLUGIN_YOLU,
    TESTKIT_YOLU,
    kok,
    kok_bul,
    plugin,
    suit_agaci,
    suit_dosyasi,
    suit_kokleri,
    suit_modulu,
)

KOK = kok()
YERLESIM = KOK / "tools" / "ci" / "test_yerlesimi.json"
YARDIMCILAR = {p.stem for p in (TESTKIT_YOLU / "pemf_testkit").glob("*.py")} - {"__init__"}
#: `sys.path`'e dokunan test kodu: dosya → gerekçe (test, yolun KENDİSİNİ ölçüyor ya da depo dışı bir dizini geçici ekliyor).
YOL_IZNI = {
    "tests/golden/olc_altin_degerler.py": "bağımsız betik (pytest dışında elle koşar) — kendi yollarını kendisi kurar",
    "tests/test_GA_B4_ornek_modul_KABUL.py": "örnek modülün sahte kartı ürün / test yolunda DEĞİL; yükleme süresince eklenip geri alınır",
    "tools/testkit/src/pemf_testkit/exe_kara_kutu_cocugu.py": "betik olarak doğrudan koşan çocuk süreç — pytest'in `pythonpath`i orada yok",
    "tools/testkit/src/pemf_testkit/onsoz_kosucu.py": "ölçtüğü şey betiğin KENDİ yol kurulumu — daraltılmış yolla koşup eski değeri geri koyar",
}
#: Kendi klasörünün dışına derinlikle çıkabilen dosyalar: çıktıkları dizin kendileriyle BİRLİKTE taşınır.
DERINLIK_IZNI = {
    "tests/golden/olc_altin_degerler.py": "bağımsız betik: `golden` paketinin kendi üst klasörü (paketle birlikte taşınır)",
    "tools/testkit/src/pemf_testkit/__init__.py": "TESTKIT_YOLU: paketin kendi `src` klasörü (paketle birlikte taşınır)",
    "tools/testkit/src/pemf_testkit/exe_kara_kutu_cocugu.py": "aynı `src` klasörü: çocuk süreç paketi içe aktarmadan ÖNCE yola koyar",
}


def _agac(kaynak: str) -> ast.Module:
    return ast.parse(kaynak)


def _cagri(d: ast.AST) -> str:
    return ast.unparse(d.func) if isinstance(d, ast.Call) else ""


def derinlik(d: ast.AST, adlar: dict[str, int]) -> int | None:
    """`__file__`tan türeyen ifade kaç dizin yukarı çıkıyor (dosyanın kendisi 0, klasörü 1); türemiyorsa None."""
    if isinstance(d, ast.Name):
        return 0 if d.id == "__file__" else adlar.get(d.id)
    if isinstance(d, ast.Attribute):
        ic = derinlik(d.value, adlar)
        return None if ic is None else ic + (d.attr == "parent")
    if isinstance(d, ast.Subscript) and isinstance(d.value, ast.Attribute) and d.value.attr == "parents":
        ic = derinlik(d.value.value, adlar)
        if ic is None:
            return None
        return ic + 1 + (d.slice.value if isinstance(d.slice, ast.Constant) and isinstance(d.slice.value, int) else 9)
    if isinstance(d, ast.Call):
        ad = _cagri(d)
        if isinstance(d.func, ast.Attribute) and d.func.attr in ("resolve", "absolute"):
            return derinlik(d.func.value, adlar)
        if d.args and ad.rsplit(".", 1)[-1] in ("Path", "abspath", "realpath", "str", "normpath", "dirname", "join"):
            ic = derinlik(d.args[0], adlar)
            if ic is None:
                return None
            ust = sum(isinstance(a, ast.Constant) and str(a.value).startswith("..") for a in d.args[1:])
            return ic + ad.endswith("dirname") + ust
    if isinstance(d, ast.BinOp) and isinstance(d.op, ast.Div) and isinstance(d.right, ast.Constant):
        ic = derinlik(d.left, adlar)
        return None if ic is None else (ic + 1 if d.right.value == ".." else None)
    return None


def derinlikten_kok(kaynak: str) -> list[int]:
    """Dosyanın KENDİ klasörünün dışına derinlik sayarak çıkan ifadelerin satırları."""
    agac = _agac(kaynak)
    adlar: dict[str, int] = {}
    for d in ast.walk(agac):
        if isinstance(d, ast.Assign) and len(d.targets) == 1 and isinstance(d.targets[0], ast.Name):
            n = derinlik(d.value, adlar)
            if n is not None:
                adlar[d.targets[0].id] = n
    return sorted({d.lineno for d in ast.walk(agac) if isinstance(d, ast.expr) and (derinlik(d, adlar) or 0) >= 2})


def yabanci_import(kaynak: str) -> list[str]:
    """Başka test dosyasını ya da yardımcıyı ÇIPLAK adıyla (paketsiz) içe aktaran satırlar — dinamik biçimler dahil."""
    kotu = []
    for d in ast.walk(_agac(kaynak)):
        adlar: list[str] = []
        if isinstance(d, ast.Import):
            adlar = [a.name for a in d.names]
        elif isinstance(d, ast.ImportFrom) and not d.level:
            adlar = [d.module or ""] + ([f"tests.{a.name}" for a in d.names] if d.module == "tests" else [])
        elif _cagri(d).rsplit(".", 1)[-1] in ("import_module", "__import__") and d.args:
            adlar = [str(d.args[0].value)] if isinstance(d.args[0], ast.Constant) else []
        for ad in adlar:
            ilk = ad.split(".")[0]
            if re.match(r"(tests\.)?test_", ad) or ilk in YARDIMCILAR or ilk == "conftest":
                kotu.append(f"{d.lineno}: {ad}")
    return kotu


def yol_yazimlari(kaynak: str) -> list[int]:
    """`sys.path`'i DEĞİŞTİREN satırlar (insert / append / extend / remove, atama, dilim ataması, `+=`)."""
    satirlar = []
    for d in ast.walk(_agac(kaynak)):
        if isinstance(d, ast.Call) and re.fullmatch(r"\w*sys\.path\.(insert|append|extend|remove)", _cagri(d)):
            satirlar.append(d.lineno)
        hedefler = d.targets if isinstance(d, ast.Assign) else [d.target] if isinstance(d, ast.AugAssign) else []
        if any(re.match(r"\w*sys\.path(\[|$)", ast.unparse(h)) for h in hedefler):
            satirlar.append(d.lineno)
    return sorted(satirlar)


def _tara(olcut) -> dict[str, list]:
    sonuc = {p.relative_to(KOK).as_posix(): olcut(p.read_text(encoding="utf-8")) for p in suit_agaci()}
    return {k: v for k, v in sonuc.items() if v}


# ── kök ────────────────────────────────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_kok_ISARETLERDEN_bulunur_ve_pytest_kokuyle_AYNI(request, tmp_path):
    assert kok() == request.config.rootpath.resolve()
    for isaret in pemf_testkit.ISARETLER:
        (tmp_path / isaret).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / isaret).write_text("", encoding="utf-8")
    derin = tmp_path / "a" / "b" / "c"
    derin.mkdir(parents=True)
    assert kok_bul(derin) == tmp_path and kok_bul(tmp_path) == tmp_path


@pytest.mark.parametrize("eksik", pemf_testkit.ISARETLER)
def test_KRITIK_isaretlerden_BIRI_yoksa_kok_DUSER_tahmin_ETMEZ(tmp_path, eksik):
    for isaret in set(pemf_testkit.ISARETLER) - {eksik}:
        (tmp_path / isaret).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / isaret).write_text("", encoding="utf-8")
    with pytest.raises(RuntimeError, match="depo kökü bulunamadı"):
        kok_bul(tmp_path / "tools")


# ── T1 / T2 / T3 ───────────────────────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_T1_depo_koku_DERINLIKTEN_hesaplanmaz():
    ihlal = _tara(derinlikten_kok)
    assert set(DERINLIK_IZNI) <= set(ihlal), "tarayıcı KÖR ya da izin BAYAT: bilinen iki yer görülmedi"
    fazla = {k: v for k, v in ihlal.items() if k not in DERINLIK_IZNI}
    assert not fazla, f"`from pemf_testkit import kok` kullanın: {fazla}"


@pytest.mark.parametrize(
    "kaynak",
    [
        "K = Path(__file__).resolve().parents[1]",
        "K = Path(__file__).parent.parent / 'x'",
        "K = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))",
        "K = os.path.join(os.path.dirname(__file__), '..', 'apps')",
        "B = Path(__file__).resolve().parent\nK = B.parent",
        "B = Path(__file__)\nn = 3\nK = B.parents[n]",
        "K = Path(__file__).parent / '..'",
    ],
)
def test_ARAC_T1_tarayicisi_her_bicimi_GORUR(kaynak):
    assert derinlikten_kok(kaynak)


@pytest.mark.parametrize(
    "kaynak",
    [
        "K = Path(__file__).resolve().parent / 'veri'",
        "A = Path(__file__).name",
        "K = Path(m.__file__).parent",
        "K = yol.parent.parent",
        "K = os.path.join('a', '..')",
    ],
)
def test_ARAC_T1_tarayicisi_kendi_klasorunu_SUCLAMAZ(kaynak):
    assert derinlikten_kok(kaynak) == []


def test_KRITIK_T2_test_dosyasi_baska_test_dosyasini_ICE_AKTARMAZ():
    ihlal = _tara(yabanci_import)
    assert not ihlal, f"ortak parça `pemf_testkit/ortak/`a, yardımcı `from pemf_testkit import …` ile: {ihlal}"


def test_ARAC_T2_tarayicisi_KOR_DEGIL():
    for kaynak in (
        "import test_a",
        "from test_a import x",
        "from tests.test_a import x",
        "from tests import test_a",
        "import capraz",
        "from capraz import atla",
        "import conftest",
        "importlib.import_module('test_a')",
        "__import__('kayitci_donanim')",
    ):
        assert yabanci_import(kaynak), kaynak
    for kaynak in (
        "from pemf_testkit import capraz",
        "from pemf_testkit.ortak import a",
        "import testing",
        "import golden.olc",
        "importlib.import_module(ad)",
        "from . import test_a",
    ):
        assert yabanci_import(kaynak) == [], kaynak


def test_KRITIK_T3_test_kodu_sys_path_DEGISTIRMEZ():
    ihlal = _tara(yol_yazimlari)
    fazla = {k: v for k, v in ihlal.items() if k not in YOL_IZNI}
    assert not fazla, f"yol pyproject `pythonpath`inden gelir (ya da YOL_IZNI'ne gerekçe yazın): {fazla}"
    assert set(YOL_IZNI) <= set(ihlal), f"BAYAT izin (artık yazım yok): {set(YOL_IZNI) - set(ihlal)}"
    assert all(len(g) >= 30 for g in YOL_IZNI.values())


def test_ARAC_T3_tarayicisi_KOR_DEGIL():
    for kaynak in (
        "sys.path.insert(0, x)",
        "sys.path.append(x)",
        "sys.path[:0] = [x]",
        "sys.path = [x]",
        "sys.path += [x]",
        "_sys.path.extend(x)",
    ):
        assert yol_yazimlari(kaynak) == [1], kaynak
    for kaynak in ("print(sys.path)", "x = sys.path[0]", "os.path.join(a)", "s = 'sys.path.insert(0, x)'"):
        assert yol_yazimlari(kaynak) == [], kaynak


# ── T4: kip, kökler, ad çakışması ──────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_T4_importlib_kipi_ve_yollar_ETKIN(request):
    assert request.config.getoption("importmode") == "importlib"
    assert "--import-mode=importlib" in request.config.getini("addopts")
    yollar = {Path(p).resolve() for p in request.config.getini("pythonpath")}
    assert {KOK, KOK / "backend" / "server" / "src", TESTKIT_YOLU} <= yollar and yollar <= {
        Path(p or ".").resolve() for p in sys.path
    }
    assert all(p.is_dir() for p in yollar), "pythonpath'te olmayan dizin (taşımadan sonra sessizce boşalır)"
    assert [str(p.relative_to(KOK).as_posix()) for p in suit_kokleri()] == list(request.config.getini("testpaths"))
    assert all(p.is_dir() for p in suit_kokleri())


def _cakisan(dosyalar: list[Path]) -> list[str]:
    return sorted(ad for ad, n in Counter(p.name.casefold() for p in dosyalar).items() if n > 1)


def test_KRITIK_T4_iki_test_dosyasi_AYNI_ADI_tasimaz():
    dosyalar = [p for k in suit_kokleri() for p in k.rglob("test_*.py") if "__pycache__" not in p.parts]
    assert len(dosyalar) >= 1500, f"KÖR TARAMA: {len(dosyalar)} test dosyası"
    assert _cakisan(dosyalar) == [] and _cakisan([Path("a/test_x.py"), Path("b/test_X.py")]) == ["test_x.py"]


def test_KRITIK_T4_import_kokleri_birbirini_GOLGELEMEZ(request):
    """`pythonpath` dizinlerinin üst düzey modül adları birbirinden ve standart kitaplıktan ayrıktır (sıra sonucu değiştiremez)."""
    adlar: Counter[str] = Counter()
    for d in {Path(p).resolve() for p in request.config.getini("pythonpath")}:
        adlar.update(
            {
                p.stem if p.is_file() else p.name
                for p in d.iterdir()
                if p.suffix == ".py" or (p.is_dir() and (p / "__init__.py").is_file())
            }
            - {"__init__", "__main__", "setup"}
        )
    assert len(adlar) > 40, f"KÖR TARAMA: {len(adlar)} ad"
    assert {a for a, n in adlar.items() if n > 1} == set()
    assert set(adlar) & set(sys.stdlib_module_names) == set()


# ── yalıtım her kökte ──────────────────────────────────────────────────────────────────────────────────────────────
def _otomatik_fiksturler() -> set[str]:
    """plugin.py'de `autouse=True` tanımlı fikstür adları (kaynaktan)."""
    adlar = set()
    for d in ast.walk(_agac(PLUGIN_YOLU.read_text(encoding="utf-8"))):
        if isinstance(d, ast.FunctionDef) and any("autouse=True" in ast.unparse(x) for x in d.decorator_list):
            adlar.add(d.name)
    return adlar


def test_KRITIK_yalitim_fiksturleri_HER_test_kokunde_ETKIN():
    """Ayrı süreç, her kökten bir test dosyası, `--setup-plan` (test KOŞMAZ): otomatik fikstürlerin HEPSİ kurulum planında."""
    beklenen = _otomatik_fiksturler()
    assert {"_gercek_kurulumu_koru"} < beklenen and len(beklenen) >= 10, beklenen
    for kokdizin in suit_kokleri():
        ornek = min(kokdizin.rglob("test_*.py"), key=lambda p: (p.stat().st_size, p.name))
        r = subprocess.run(
            [sys.executable, "-m", "pytest", str(ornek), "--setup-plan", "-q", "-p", "no:cacheprovider"],
            cwd=KOK,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=180,
        )
        planda = set(re.findall(r"SETUP\s+\S\s+(\w+)", r.stdout))
        assert r.returncode == 0 and beklenen <= planda, (
            f"{ornek}: yalıtım EKSİK {sorted(beklenen - planda)}\n{r.stdout[-1500:]}{r.stderr[-500:]}"
        )


def test_KRITIK_hicbir_conftest_yalitimi_GOLGELEMEZ(request):
    """Alt conftest aynı adla fikstür tanımlarsa o kökte yalıtım sessizce değişirdi; eklenti tek kopya yüklü."""
    assert request.config.pluginmanager.get_plugin("pemf_testkit.plugin") is plugin
    conftestler = [p for p in suit_agaci() if p.name == "conftest.py"]
    assert KOK / "conftest.py" in conftestler
    for p in conftestler:
        tanimlar = {d.name for d in ast.walk(_agac(p.read_text(encoding="utf-8"))) if isinstance(d, ast.FunctionDef)}
        assert not tanimlar & _otomatik_fiksturler(), p


def test_suit_dosyasi_ve_modulu_ADIYLA_bulunur_yoksa_DUSER():
    assert suit_dosyasi(Path(__file__).name) == Path(__file__).resolve()
    with pytest.raises(RuntimeError, match="TEK değil"):
        suit_dosyasi("test_olmayan_dosya_c7.py")
    m = suit_modulu(Path(__file__).stem)
    assert m.YERLESIM == YERLESIM and m.__name__ not in sys.modules


# ── testkit test kodudur: ürün ve paketleme onu içe AKTARMAZ (yoksa sahada olmayan pakete bağlanır) ────────────────────
_URUN = (
    "apps/",
    "ai_hub/",
    "pemf_gui/",
    "moduller/",
    "backend/",
    "tools/build/",
    "tools/release/",
    "backend/server/src/pemf_backend/kurtarma.py",
    "backend/server/src/pemf_backend/destek_paketi.py",
)


def test_KRITIK_urun_ve_paketleme_testkiti_ANMAZ():
    adlar = subprocess.run(["git", "ls-files", "-z"], cwd=KOK, capture_output=True, timeout=120).stdout.decode("utf-8")
    urun = [a for a in adlar.split("\0") if a.startswith(_URUN) and a.endswith((".py", ".spec", ".ps1", ".iss"))]
    assert len(urun) > 250 and "backend/server/src/pemf_backend/api/api_server.py" in urun, f"vakum: {len(urun)}"
    anan = [a for a in urun if re.search(r"(?:import|from)\s+pemf_testkit", (KOK / a).read_text(encoding="utf-8-sig"))]
    assert not anan, anan
    metin = (KOK / "pyproject.toml").read_text(encoding="utf-8")
    omitler = re.findall(r"^omit = \[(.*)\]$", metin, re.M)
    assert len(omitler) == 2 and all('"tools/testkit/*"' in o for o in omitler), "kapsam ölçümü test kodunu ürün sayar"


# ── yerleşim tablosu ───────────────────────────────────────────────────────────────────────────────────────────────
def _yinelenen_anahtarsiz(ciftler: list) -> dict:
    """JSON aynı anahtarı ikinci kez görünce SESSİZCE sonuncuyu alır (dal birleştirmesinde iki hedef yazılabilir) → düşer."""
    yinelenen = [k for k, n in Counter(k for k, _ in ciftler).items() if n > 1]
    assert not yinelenen, f"iki hedefe yazılmış dosya: {yinelenen}"
    return dict(ciftler)


def test_KRITIK_yerlesim_her_test_dosyasina_TEK_hedef_verir():
    y = json.loads(YERLESIM.read_text(encoding="utf-8"), object_pairs_hook=_yinelenen_anahtarsiz)
    hedefi, klasorler = y["testler"], y["klasorler"]
    dosyalar = {p.name for k in suit_kokleri() for p in k.glob("test_*.py")}
    assert dosyalar - set(hedefi) == set(), (
        f"hedefi YOK — tools/ci/test_yerlesimi.json `testler`e ekleyin ({', '.join(klasorler)})"
    )
    assert set(hedefi) - dosyalar == set(), "olmayan dosya (silindi / adı değişti)"
    assert set(hedefi.values()) == set(klasorler), "tanımsız ya da kullanılmayan hedef adı"
    assert len(set(klasorler.values())) == len(klasorler) and all(k.endswith("/tests") for k in klasorler.values())
    diger = {
        p.name
        for k in suit_kokleri()
        for p in k.iterdir()
        if p.name != "__pycache__" and not p.name.startswith("test_")
    }
    assert diger == set(y["diger"]), f"test dışı girdinin hedefi eksik / fazla: {diger ^ set(y['diger'])}"
