# -*- coding: utf-8 -*-
"""C9 (istem 91 · Y366-1) — yapay zekâ kodu TEK ad alanında: `backend/ai/src/{pemf_ai, pemf_ai_service}`; eski kök `ai/` → `pemf_ai.recommendation`.

Eskiden `ai_hub` iki şeyin adıydı: kod paketi ve model VERİ ad alanı (`ai_hub/<modül>/<ağırlık>` — model zipleri, bütünlük manifesti, sahadaki
`ai_models/ai_hub/`). Yalnız kodunki değişti. Buradakiler ayrımdan sonra SESSİZCE bozulabilenler:
  · model adını yol sanan kod olmayan bir yere bakar ve "model yok" deyip sürer (hazırlık ucu, yedek yol, test atlaması);
  · model adı da çevrilirse sahadaki ~2,5 GB ağırlık yeniden iner;
  · `pemf_ai.recommendation` lint / tip / sunucu kapsamından (%100) düşer, ya da yeni bir AI klasörü o toplama girer;
  · eski ad app sınırından silinirse sahada `_internal/ai_hub` kalır (→ test_C0_app_roots_next_root_Y1).
"""

from __future__ import annotations

import ast
import fnmatch
import importlib
import json
import os
import re
import subprocess
import sys
from pathlib import Path, PurePosixPath
from types import SimpleNamespace

import pytest

from pemf_testkit import kok, suit_yolu_mu

try:  # tomllib yalnız 3.11+
    import tomllib as _toml
except ModuleNotFoundError:  # pragma: no cover
    import tomli as _toml

KOK = kok()
from tools.build import package_contract as ps  # noqa: E402
from tools.ci import ci_models, cov_baseline_gate  # noqa: E402

AI = "backend/ai/src/pemf_ai"
MANIFEST = KOK / "assets" / "models" / "ai_models_sha256.json"
#: Eski üst düzey AI paketleri (kod). `ai_hub` yalnız model VERİ adında yaşar.
ESKI_PAKETLER = {"ai_hub", "ai", "ai_service"}


def _izlenen(*yol: str) -> list[str]:
    r = subprocess.run(["git", "-C", str(KOK), "ls-files", "-z", "--", *yol], capture_output=True, timeout=120)
    assert r.returncode == 0, r.stderr
    return [y.decode("utf-8") for y in r.stdout.split(b"\0") if y]


def _agaclar(*yol: str):
    for y in _izlenen(*yol):
        if y.endswith((".py", ".spec")):
            yield y, ast.parse((KOK / y).read_text(encoding="utf-8-sig"))


def eski_paket_importlari(agac: ast.AST) -> list[str]:
    """Eski paket adıyla içe aktarma: deyim + dizge ile kurulan (`import_module("ai_hub.x")`, `f"ai_hub.{ad}"`)."""
    bulgu = set()
    for d in ast.walk(agac):
        adlar = []
        if isinstance(d, ast.Import):
            adlar = [a.name for a in d.names]
        elif isinstance(d, ast.ImportFrom) and not d.level:
            adlar = [d.module or ""]
        elif isinstance(d, ast.Call) and d.args and isinstance(d.args[0], ast.Constant):
            ad = d.func.attr if isinstance(d.func, ast.Attribute) else getattr(d.func, "id", "")
            if ad in ("import_module", "__import__", "find_spec", "importorskip") and isinstance(d.args[0].value, str):
                adlar = [d.args[0].value]
        elif (
            isinstance(d, ast.Constant)
            and isinstance(d.value, str)
            and re.match(r"(?:ai_hub|ai_service)\.[\w.]*(?::\w+)?$", d.value)
        ):
            adlar = [d.value]
        bulgu |= {f"{d.lineno}: {a}" for a in adlar if a.split(".")[0] in ESKI_PAKETLER}
    return sorted(bulgu)


def test_KRITIK_agac_TEK_yerde_ve_eski_paket_adiyla_import_YOK():
    assert not _izlenen("ai_hub", "ai", "ai_service"), "AI dosyaları eski kök klasörlerde"
    assert (KOK / AI / "recommendation" / "hybrid_recommender.py").is_file()
    assert (KOK / "backend/ai/src/pemf_ai_service/app.py").is_file()
    kotu, taranan = [], 0
    for y, agac in _agaclar("backend", "tools", "conftest.py", "firmware", "launcher", "frontend"):
        taranan += 1
        kotu += [f"{y}:{b}" for b in eski_paket_importlari(agac)]
    assert taranan > 900, f"vakum: {taranan} dosya"
    ornek = 'import ai_hub.x\nfrom ai import y\nimportlib.import_module("ai_service.app")\nad = f"ai_hub.{m}"\nfrom pemf_ai import z\n'
    assert len(eski_paket_importlari(ast.parse(ornek))) == 4, "tarayıcı kör"
    assert kotu == [], "eski AI paket adı:\n" + "\n".join(kotu)


# ── model VERİ adı değişmedi ─────────────────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_model_VERI_adlari_ai_hub_KALIR():
    """Ad değişseydi başlatıcı var olan ağırlıkları tanımaz, ~2,5 GB yeniden iner; CI model paketi de geçersiz kalırdı."""
    import make_model_zip as mmz  # TEK ad kuralı (test_make_model_zip_atomic): `tools.build.` önekiyle alınsa süreçte ikinci kopyası doğar
    from pemf_backend.common import package_paths as py

    assert py.MODEL_AD_ALANI == "ai_hub" == ps.MODEL_DUZENI_ONEKI and py.KORUMALI_PAKET == "pemf_ai"
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))["dosyalar"]
    zipler = [r for t in (mmz.PROFILLER, mmz.PARCALAR) for liste in t.values() for r in liste]
    assert len(manifest) > 40 and len(zipler) > 30, f"vakum: {len(manifest)} · {len(zipler)}"
    assert not [a for a in (*manifest, *zipler) if not a.startswith("ai_hub/")]
    ci = [d["yol"] for d in json.loads(ci_models.LISTE.read_text(encoding="utf-8"))["dosyalar"]]
    assert ci and not [y for y in ci if not y.startswith(("modeller/ai_hub/", "depo/ai_hub/"))]


#: Model düzenindeki KLASÖR adları (dosya adı çağıran tarafta eklenir); model kökü altında aranır, kod yolu değildir.
MODEL_KLASORLERI = {"ai_hub/odak/veri", "ai_hub/inference_cat_organ/", "ai_hub/inference_cat_organ/models"}


def _model_adi_mi(ad: str) -> bool:
    """`ai_hub/<modül>/…/<dosya>`: kod ya da test girdisi klasörü değil, dosya adı uzantılı (biçimlenen ad da olabilir)."""
    if ad in MODEL_KLASORLERI:
        return True
    p = PurePosixPath(ad)
    return len(p.parts) >= 3 and p.suffix not in ("", ".py", ".md", ".yaml") and p.parts[1] != "PEMF_AI_Test_Girdileri"


def test_KRITIK_urun_kodunda_ai_hub_ile_baslayan_HER_dizge_model_ADIDIR():
    """Kod / klasör yolu olarak kalan `ai_hub/…` dizgesi hata vermez: dosya "yok" sayılır, yol sessizce atlanır."""
    kotu, say = [], 0
    for y, agac in _agaclar("backend", "tools/dev", "tools/release"):
        if suit_yolu_mu(y):
            continue  # testler eski yolu / bozuk adı örnek olarak taşır
        belge = {
            id(n.body[0].value)
            for n in ast.walk(agac)
            if isinstance(n, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef))
            and n.body
            and isinstance(n.body[0], ast.Expr)
        }
        parcali = {id(v) for n in ast.walk(agac) if isinstance(n, ast.JoinedStr) for v in n.values}
        for n in ast.walk(agac):
            if isinstance(n, ast.JoinedStr):
                metin = "".join(v.value if isinstance(v, ast.Constant) else "x.x" for v in n.values)
            elif isinstance(n, ast.Constant) and isinstance(n.value, str) and id(n) not in belge | parcali:
                metin = n.value
            else:
                continue
            if metin.startswith("ai_hub/"):
                say += 1
                if not _model_adi_mi(metin):
                    kotu.append(f"{y}:{n.lineno}: {metin}")
            elif re.match(r"(?:backend/ai/src/)?pemf_ai/\S*\.(?:onnx|pt|pth|pkl|npz|npy|joblib|safetensors)$", metin):
                kotu.append(f"{y}:{n.lineno}: model adı paket adına çevrilmiş: {metin}")
    assert say > 40, f"vakum: {say} model adı"
    assert not _model_adi_mi("ai_hub/cv_ortak/") and not _model_adi_mi("ai_hub/odak/alan.py")
    assert kotu == [], "model adı ↔ paket yolu karışmış:\n" + "\n".join(kotu)


def test_KRITIK_model_adi_modulun_YANINDAKI_dosyaya_cevrilir(monkeypatch, tmp_path):
    from pemf_backend.ai.model_downloader import modul_yani_yolu

    assert Path(modul_yani_yolu("ai_hub/cat_landmark/thresholds_calibrated.json")) == KOK / AI / "cat_landmark" / (
        "thresholds_calibrated.json"
    )
    assert Path(modul_yani_yolu("ai_hub/cat_landmark/thresholds_calibrated.json")).is_file()
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    monkeypatch.setattr(sys, "_MEIPASS", str(tmp_path), raising=False)
    assert Path(modul_yani_yolu("ai_hub\\x\\y.onnx")) == tmp_path / "pemf_ai" / "x" / "y.onnx"
    for bozuk in ("pemf_ai/x/y.onnx", "ai_hub/", "ai_hub", "", "backend/ai/src/pemf_ai/x/y.onnx"):
        with pytest.raises(ValueError, match="ai_hub/<modül>/<dosya>"):
            modul_yani_yolu(bozuk)


def test_KRITIK_AI_paketinin_koku_kaynakta_backend_ai_src_donmusta_MEIPASS(monkeypatch, tmp_path):
    from pemf_backend.common.path_utils import ai_paket_koku

    assert Path(ai_paket_koku()) == KOK / "backend" / "ai" / "src"
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    monkeypatch.setattr(sys, "_MEIPASS", str(tmp_path), raising=False)
    assert Path(ai_paket_koku()) == tmp_path, "donmuş EXE'de paket DIŞINA çıkıldı — düz kaynak korumalı modülü gölgeler"


def test_KRITIK_sunucu_AI_paketini_KENDISI_bulur(tmp_path):
    """Kurulu geliştirme servisi yalnız sunucu paketini yola koyar; AI kökünü giriş dosyası eklemezse AI uçları ölür, sunucu açılır."""
    kod = (
        "import sys\n"
        f"sys.path.insert(0, {str(KOK / 'backend' / 'server' / 'src')!r})\n"
        "import pemf_backend.backend_service\n"
        "import pemf_ai, pemf_ai.recommendation.hybrid_recommender as h\n"
        "print('SONUC', pemf_ai.__file__, callable(h.get_literature_recommendation))\n"
    )
    ortam = {k: v for k, v in os.environ.items() if k != "PYTHONPATH"}
    ortam.update(PEMF_DATA_DIR=str(tmp_path), PEMF_SIMULATE="1", PYTHONIOENCODING="utf-8", PYTHONDONTWRITEBYTECODE="1")
    r = subprocess.run(
        [sys.executable, "-X", "utf8", "-c", kod],
        cwd=tmp_path,
        env=ortam,
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=180,
    )
    assert r.returncode == 0, r.stderr[-1500:]
    sonuc = next(s for s in r.stdout.splitlines() if s.startswith("SONUC "))
    assert sonuc.endswith("True") and Path(sonuc[6:-5]) == KOK / AI / "__init__.py"


# ── `pemf_ai.recommendation` eski `ai`nin denetimlerini KORUR; yeni AI klasörü sessizce o kümeye girmez ───────────────────────────────
def _alt_klasorler() -> set[str]:
    return {y[len(AI) + 1 :].split("/")[0] for y in _izlenen(AI) if y.endswith(".py") and "/" in y[len(AI) + 1 :]}


def test_KRITIK_oneri_lint_tip_ve_SUNUCU_kapsaminda_digerleri_ACIKCA_disarida():
    t = _toml.loads((KOK / "pyproject.toml").read_text(encoding="utf-8"))["tool"]
    moduller = _alt_klasorler() - {"recommendation"}
    assert len(moduller) >= 15 and "recommendation" in _alt_klasorler(), f"vakum: {sorted(moduller)}"
    lint_disi = {d for d in t["ruff"]["exclude"] if d.startswith(AI)}
    assert lint_disi == {f"{AI}/{m}" for m in moduller} | {f"{AI}/__init__.py"}, "ruff listesi ↔ AI klasörleri ayrıştı"
    rapor = {d for d in t["coverage"]["report"]["omit"] if "pemf_ai" in d}
    tek_dosyalar = {
        f"*/pemf_ai/{p.name}" for p in (KOK / AI).glob("*.py")
    }  # `__init__.py`, `loading_gc.py` (DS2), `model_thread.py` (YT-16): AI tabanında
    assert "*/pemf_ai/__init__.py" in tek_dosyalar
    assert rapor == {f"*/pemf_ai/{m}/*" for m in moduller} | tek_dosyalar, "kapsam listesi ↔ AI klasörleri ayrıştı"
    tip_disi = re.compile(t["mypy"]["exclude"])
    assert not tip_disi.search(f"{AI}/recommendation/config.py")
    assert not [m for m in moduller if not tip_disi.search(f"{AI}/{m}/x.py")]


def test_KRITIK_kapsam_kapisi_oneriyi_AI_tabanina_SAYMAZ():
    ornek = (KOK / AI / "recommendation" / "config.py").as_posix(), (KOK / AI / "focus" / "field.py").as_posix()
    assert [fnmatch.fnmatch(y, cov_baseline_gate.AI_DESENI) for y in ornek] == [True, True]
    assert [fnmatch.fnmatch(y, cov_baseline_gate.AI_DISI) for y in ornek] == [True, False]


# ── paket ve CI yerleşimi ─────────────────────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_CI_model_paketi_eski_ADLA_acilir_bugunku_YERE_konur(tmp_path):
    yeri = lambda kok_, y: ci_models._yeri(kok_, PurePosixPath(y), tmp_path / "m", tmp_path / "d")  # noqa: E731
    assert (
        yeri("depo", "ai_hub/PEMF_AI_Test_Girdileri/x.jpg") == tmp_path / "d" / AI / "PEMF_AI_Test_Girdileri" / "x.jpg"
    )
    assert yeri("modeller", "ai_hub/odak/veri/a.npz") == tmp_path / "m" / "ai_hub" / "odak" / "veri" / "a.npz"
    assert yeri("depo", "backend/server/tests/data/a.bin") == tmp_path / "d" / "backend/server/tests/data/a.bin"


def test_KRITIK_test_girdileri_klasoru_SEVK_EDILMEZ_git_ve_paket_ikisi_de_gormez(tmp_path):
    """Derleme makinesinde duran git dışı test girdilerinin metin dosyası ürün paketine giriyordu (PLAN-C §b K3)."""
    from pemf_testkit.package_contract_mirror import sozlesme_aynasi
    from pemf_testkit.shared import each_model_weight_in_one_package_D427 as d427

    girdi = f"{AI}/PEMF_AI_Test_Girdileri/00_README_OKU.txt"
    r = subprocess.run(["git", "-C", str(KOK), "check-ignore", "-q", "--no-index", girdi], timeout=60)
    assert r.returncode == 0, "test girdileri klasörü git'e girebilir"
    if sys.platform != "win32":
        pytest.skip("spec yalnız Windows derlemesinde koşar")
    ayna = tmp_path / "ayna"
    for rel in ("tools/build/__init__.py", "tools/build/make_model_zip.py", "tools/build/PEMF_Backend_onedir.spec"):
        (ayna / rel).parent.mkdir(parents=True, exist_ok=True)
        (ayna / rel).write_bytes((KOK / rel).read_bytes())
    for rel, icerik in ((girdi, "beni oku"), (f"{AI}/ornek/not.txt", "kalir")):
        (ayna / rel).parent.mkdir(parents=True, exist_ok=True)
        (ayna / rel).write_text(icerik, encoding="utf-8")
    katalog = "backend/server/src/pemf_backend/i18n/tr.json"
    for rel in (katalog, katalog.replace("tr.json", "en.json"), "assets/models/ai_models_sha256.json"):
        (ayna / rel).parent.mkdir(parents=True, exist_ok=True)
        (ayna / rel).write_bytes((KOK / rel).read_bytes())
    sozlesme_aynasi(ayna)
    (tmp_path / "surucu.py").write_text(d427._SURUCU, encoding="utf-8")
    cikti = tmp_path / "c.json"
    p = subprocess.run(
        [sys.executable, str(tmp_path / "surucu.py"), str(ayna / "tools/build/PEMF_Backend_onedir.spec"), str(cikti)],
        cwd=ayna,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=300,
        env={**os.environ, "PEMF_EMBED_MODELS": "0"},
    )
    assert p.returncode == 0, (p.stdout + p.stderr)[-1500:]
    adlar = {Path(s).name: d.replace("\\", "/") for s, d in json.loads(cikti.read_text(encoding="utf-8"))["datas"]}
    assert adlar.get("not.txt") == "pemf_ai/ornek", "aparat: korumalı paketin metin dosyası toplanmadı"
    assert "00_README_OKU.txt" not in adlar, "git dışı test girdisi ürün paketine giriyor"


#: GPU mikroservisi (`pemf_ai_service`, ayrı süreç): kayıt adı → sınıfın geldiği modül + sınıf. YOLO'lar yalnız ağırlık adı ister.
_SERVIS_SINIFLARI = {
    "histopath": ("pemf_ai.inference_renal_histopath_kmc", "RenalHistopathClassifier"),
    "sound": ("pemf_ai.inference_cat_sound", "CatSoundClassifier"),
    "kidney_ct": ("pemf_ai.inference_human_kidney_ct", "KidneyCTDetector"),
    "thermal": ("pemf_ai.cat_thermal.inference_cat_thermal", "CatThermalPredictor"),
    "cat_organ": ("pemf_ai.inference_cat_organ.catorgan_predictor", "CatOrganPredictor"),
    "disease": ("pemf_ai.cat_disease.inference_cat_disease", "CatDiseasePredictor"),
    "kidney_rna": ("pemf_ai.inference_human_kidney_rna", "KidneyRnaPredictor"),
    "em_fantom": ("pemf_ai.inference_em_phantom.phantom_cv_v3", "PhantomCvPipeline"),
    "em_petri": ("pemf_ai.inference_petri_dish.petri_cv_v2", "PetriCvPipeline"),
}
_SERVIS_YOLOLARI = {"segmentation", "landmark", "reticulocytes"}


def test_KRITIK_mikroservis_yukleyicileri_kodu_YENI_pakette_agirligi_MODEL_adiyla_bulur(monkeypatch):
    """Yükleyiciler geç içe aktarır ve hatayı uç 500'e çevirir: yanlış paket adı ya da çevrilmiş model adı yalnız GPU sunucusunda görünürdü.
    Sınıflar sahte (ağırlık yüklenmez), modüller ve yapılandırma dosyaları gerçek."""
    from pemf_ai_service import predictors as p

    assert set(p.REGISTRY) == set(_SERVIS_SINIFLARI) | _SERVIS_YOLOLARI, "yeni servis modeli bu teste de yazılmalı"
    istenen = []

    def sahte(*a, **k):
        istenen.extend(str(v) for v in (*a, *k.values()) if "ai_hub" in str(v))
        return SimpleNamespace(yolo="yolo")

    monkeypatch.setattr(p, "MODELS_DIR", "KOK")
    monkeypatch.setattr(p, "_yolo", lambda rel, task: sahte(p._mp(rel)))
    for modul, sinif in _SERVIS_SINIFLARI.values():
        assert isinstance(getattr(importlib.import_module(modul), sinif), type)
        monkeypatch.setattr(importlib.import_module(modul), sinif, sahte)
    for ad, girdi in p.REGISTRY.items():
        sonuc = girdi["loader"]()
        assert sonuc is not None, ad
        if ad.startswith("em_"):
            assert sonuc["cls"] is sahte and sonuc["cfg"], ad
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))["dosyalar"]
    adlar = {i.replace("\\", "/").removeprefix("KOK/") for i in istenen}
    assert len(adlar) == 9 and not [a for a in adlar if a not in manifest and a not in MODEL_KLASORLERI], adlar


@pytest.mark.parametrize("cell_var", [True, False], ids=["cell_var", "cell_yok"])
def test_mikroservis_scratch_isitmasi_YALNIZ_cell_teslim_edildiyse(monkeypatch, cell_var):
    """Ön koşul modülü adıyla aranır (`find_spec`): eski adla aransaydı ısıtma hiçbir zaman başlamaz, ilk istek 15–30 sn beklerdi."""
    import importlib.util as iu
    import threading

    from pemf_ai.inference_scratch_assay import inference_scratch_assay as ipd
    from pemf_ai_service import app as svc

    aranan, baslayan = [], []
    monkeypatch.delenv("PEMF_SCRATCH_WARMUP", raising=False)
    monkeypatch.setattr(iu, "find_spec", lambda ad, *a: aranan.append(ad) or (object() if cell_var else None))
    monkeypatch.setattr(
        threading, "Thread", lambda target, **k: SimpleNamespace(start=lambda: baslayan.append((target, k["name"])))
    )
    svc._scratch_warmup()
    assert aranan == ["pemf_ai.inference_scratch_assay.cell.cpn"]
    assert (KOK / "backend/ai/src" / Path(*aranan[0].split("."))).with_suffix(".py").is_file()
    assert baslayan == ([(ipd.isit, "scratch-warmup")] if cell_var else [])


def test_KRITIK_kedi_organ_yukleyicisi_ve_eksik_cell_iletisi_BUGUNKU_yeri_soyler(monkeypatch):
    from pemf_ai.inference_cat_organ import catorgan_predictor
    from pemf_ai.inference_scratch_assay import inference_scratch_assay as ipd
    from pemf_backend.api import ai_router

    monkeypatch.setattr(ai_router, "_models", {})
    monkeypatch.setattr(catorgan_predictor, "CatOrganPredictor", lambda **k: ("sahte", k))
    assert ai_router._get_or_load_catorgan() == ("sahte", {"device": "cpu"})
    assert ai_router._get_or_load_catorgan() is ai_router._models["cat_organ"]

    monkeypatch.setitem(sys.modules, "pemf_ai.inference_scratch_assay.cell.cpn", None)
    with pytest.raises(ipd.ModelKurulumEksik) as hata:
        ipd._cell_import()
    yer = re.search(r"(backend/\S+/cell/) olarak ekleyin", str(hata.value))
    assert yer and (KOK / yer.group(1)).is_dir(), f"ileti olmayan bir klasörü gösteriyor: {hata.value}"
