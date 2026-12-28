# -*- coding: utf-8 -*-
"""C6 (istem 91 · Y364-8 · PLAN-C §a) — `apps/ui` · `apps/web` · `dema-terapi-simülatörü/` → `frontend/{ui,web,dema-simulator}`; kök
`frontend/dist` aynası kalktı.

Eski ADLARIN çalışan kodda kalmaması `test_moved_dir_not_in_live_code.py`'de; derleme betiklerinin çıktı yeri
`test_installer_frontend_mirror.py`'de (gerçekten koşturur). Buradakiler taşımadan sonra SESSİZCE bozulabilenler:
  · paket içi yol (`_internal/frontend/dist`, `_internal/dema-terapi-simülatörü/dist`) SABİT, kaynaktaki yer değişti → kaynaktan koşan sunucu
    paket adını ararsa arayüzsüz açılır, eski ayna kalmışsa BAYAT arayüz sunar;
  · depo dışındaki TR tabanı eski yollarla mühürlü → taşınan dosyaların metinleri kıyastan düşer, kapı yeşil kalır;
  · eski sır arşivindeki kalem adı tanınmaz → imza yapılandırması geri yüklenmez;
  · ruff / mypy / `.gitignore` `frontend`i toptan dışlıyordu (üretilen aynaydı) → yeni kaynak ağacı denetimsiz kalırdı;
  · iş akışlarının yolu yalnız CI'da görülürdü (dal yerel).
"""

from __future__ import annotations

import importlib.util
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest
from pemf_backend.common import package_paths, path_utils

from pemf_testkit import kok

KOK = kok()
from tools.build import package_contract, secrets_backup  # noqa: E402
from tools.i18n import catalog as katalog
from tools.i18n import common as ortak
from tools.i18n import scope as kapsam  # noqa: E402

UYGULAMALAR = {"ui", "web", "dema-simulator"}


def _izlenen() -> list[str]:
    r = subprocess.run(["git", "-C", str(KOK), "ls-files", "-z"], capture_output=True, check=True, timeout=120)
    return [y.decode("utf-8") for y in r.stdout.split(b"\0") if y]


IZLENEN = _izlenen()
IZLENEN_KUME = set(IZLENEN)
IZLENEN_DIZIN = {"/".join(y.split("/")[:i]) for y in IZLENEN for i in range(1, y.count("/") + 1)}


# ---------------------------------------------------------------- ağaç
def test_frontend_ve_apps_agaci_BILINEN_alt_dizinler():
    assert {y.split("/")[1] for y in IZLENEN if y.startswith("frontend/")} == UYGULAMALAR | {"digital-twin"}, (
        "frontend/ kökünde kaynak durmaz (bayat ikinci arayüz: test_frontend_one_source)"
    )
    # C8: apps/ kalktı (backend → backend/server, ikiz belgeleri → frontend/digital-twin)
    assert not [y for y in IZLENEN if y.startswith("apps/")]


def test_npm_projesi_listeleri_AYNI_uc_agac():
    """Kurulum, çevrimdışı paket, CI denetimi, kilit özeti ve lisans envanteri aynı üç projeyi kendi listesinde tutar: biri eski yolda kalırsa
    o ağaç kurulmaz / denetlenmez."""
    beklenen = {f"frontend/{a}" for a in UYGULAMALAR}
    assert {p.rsplit("/", 1)[0] for p in IZLENEN if re.fullmatch(r"frontend/[^/]+/package-lock\.json", p)} == beklenen

    def yukle(rel: str):
        tanim = importlib.util.spec_from_file_location("_c6_" + Path(rel).stem, KOK / rel)
        modul = importlib.util.module_from_spec(tanim)
        tanim.loader.exec_module(modul)
        return modul

    kur = (KOK / "setup.ps1").read_text(encoding="utf-8-sig")
    denetim = (KOK / ".github/workflows/security.yml").read_text(encoding="utf-8")
    listeler = {
        "setup.ps1 npm": {y.replace("\\", "/") for y in re.findall(r"@\{ Yol = '([^']+)'; Ek", kur)},
        "setup.ps1 kilit": {
            y.replace("\\", "/") for y in re.findall(r"@\('npm-\w+', '([^']+)\\package-lock\.json'", kur)
        },
        "cevrimdisi_paket": {y for y, _ in yukle("tools/release/offline_package.py").NPM_PROJELERI},
        "kilit_hashle": {
            y.rsplit("/", 1)[0] for e, y, *_ in yukle("tools/python/lock_hash.py").EK_KILITLER if e.startswith("npm-")
        },
        "security.yml": set(re.search(r"for d in ([^;]+); do", denetim)[1].split()),
        "audit_borcu": set(json.loads((KOK / "tools/ci/audit_debt.json").read_text(encoding="utf-8"))["npm"]),
    }
    assert {ad: v for ad, v in listeler.items() if v != beklenen} == {}


# ---------------------------------------------------------------- kaynaktan koşu ↔ donmuş EXE
@pytest.mark.parametrize(
    ("paket_ici", "kaynakta"),
    [("frontend/dist", "frontend/ui/dist"), ("dema-terapi-simülatörü/dist", "frontend/dema-simulator/dist")],
)
def test_KRITIK_kaynaktan_kosan_sunucu_DERLEME_CIKTISINI_donmus_EXE_PAKET_yolunu_okur(
    monkeypatch, tmp_path, paket_ici, kaynakta
):
    ust, alt = paket_ici.split("/")
    monkeypatch.setattr(path_utils, "kaynak_kokunu_bul", lambda *_: tmp_path)
    (tmp_path / paket_ici).mkdir(parents=True)  # eski kök ayna diskte dursa da SUNULMAZ
    assert path_utils.packaged_resource_path(paket_ici) == tmp_path / kaynakta
    assert path_utils.packaged_resource_path(ust, alt) == tmp_path / kaynakta, "iki parçalı çağrı da çevrilmeli"
    assert path_utils.packaged_resource_path("VERSION") == tmp_path / "VERSION"
    assert (
        path_utils.packaged_resource_path("frontend", "digital-twin", "dist")
        == tmp_path / "frontend" / "digital-twin" / "dist"
    )

    monkeypatch.setattr(sys, "frozen", True, raising=False)
    monkeypatch.setattr(sys, "_MEIPASS", str(tmp_path / "_internal"), raising=False)
    assert path_utils.packaged_resource_path(paket_ici) == tmp_path / "_internal" / paket_ici, (
        "paket içi yol değişti → sahadaki başlatıcı `_internal/frontend/dist/index.html` arar; DEMA DEPS katmanında"
    )


def test_KRITIK_derleme_ve_kaynaktan_kosu_AYNI_tablodan():
    tablo = package_paths.KAYNAK_KARSILIGI
    assert tablo == {"frontend/dist": "frontend/ui/dist", "dema-terapi-simülatörü/dist": "frontend/dema-simulator/dist"}
    girdiler = dict(package_contract.URETILEN_GIRDILER)
    assert {h: k for k, h in girdiler.items() if h in tablo} == tablo
    for kaynak in tablo.values():
        assert kaynak.rsplit("/", 1)[0] + "/package.json" in IZLENEN_KUME, f"{kaynak}: bu çıktıyı üreten proje yok"


# ---------------------------------------------------------------- i18n: depo dışındaki TR tabanı eski yollarla mühürlü
def _taban(tmp_path: Path, *metinler: dict) -> Path:
    p = tmp_path / "taban.json"
    p.write_text(json.dumps({"metinler": list(metinler)}, ensure_ascii=False), encoding="utf-8")
    return p


@pytest.mark.parametrize(
    ("eski", "yeni", "yuzey"),
    [
        ("apps/ui/src/screens/AiHubScreen.tsx", "frontend/ui/src/screens/AiHubScreen.tsx", "arayuz"),
        ("apps/web/src/config.ts", "frontend/web/src/config.ts", "site"),
        ("dema-terapi-simülatörü/src/App.tsx", "frontend/dema-simulator/src/App.tsx", "dema"),
        ("frontend/ui/src/screens/AiHubScreen.tsx", "frontend/ui/src/screens/AiHubScreen.tsx", "arayuz"),
        ("apps/backend/servers/api_server.py", "backend/server/src/pemf_backend/api/api_server.py", "sunucu"),  # C8
        (
            "backend/server/src/pemf_backend/api/api_server.py",
            "backend/server/src/pemf_backend/api/api_server.py",
            "sunucu",
        ),
    ],
)
def test_KRITIK_tasinan_dosyanin_TR_metni_taban_kiyasinda_KALIR(tmp_path, eski, yeni, yuzey):
    """Göç öncesi metin katalogdan silinirse kıyas KIRMIZI vermeli; yol çevrilmezse metin "bu dosya listede yok" diye atlanır."""
    assert yeni in IZLENEN_KUME
    metin = "Hiçbir katalogda olmayan örnek ileti cümlesi"
    taban = _taban(tmp_path, {"dosya": eski, "yuzey": yuzey, "metin": metin, "ham": metin, "satir": 1, "tur": "x"})
    sorun = katalog.taban_karsilastir(KOK, [yeni], taban)
    assert len(sorun) == 1 and metin in sorun[0], sorun


def test_KRITIK_kapsam_defteri_metin_sayisi_tasinan_dosyada_SIFIRLANMAZ(tmp_path, monkeypatch):
    monkeypatch.setattr(kapsam, "defter_yaz", lambda *_: None)
    ortak_ = {"yuzey": "arayuz", "ham": "x", "metin": "x"}
    taban = _taban(tmp_path, *[{"dosya": "apps/ui/src/screens/AiHubScreen.tsx", **ortak_}] * 3)
    d = kapsam.uret(KOK, taban)["dosyalar"]
    assert d["frontend/ui/src/screens/AiHubScreen.tsx"]["metin"] == 3
    assert kapsam.uret(KOK, tmp_path / "yok.json")["dosyalar"], "taban yokken defter yine üretilir"


def test_tasinan_onekler_GERCEK_agaclara_gider():
    for eski, yeni in ortak.TASINAN_ONEKLER:
        assert yeni.rstrip("/") in IZLENEN_DIZIN | IZLENEN_KUME and eski.rstrip("/") not in IZLENEN_DIZIN, (eski, yeni)


# ---------------------------------------------------------------- sır arşivi
@pytest.mark.parametrize("eski_ad", ["apps/ui/android/keystore.properties", "pf/android/keystore.properties"])
def test_KRITIK_tasimadan_ONCEKI_sir_arsivi_imza_yapilandirmasini_GERI_YUKLER(tmp_path, monkeypatch, eski_ad):
    import base64
    from types import SimpleNamespace

    ad = "frontend/ui/android/keystore.properties"
    assert ad in {k[0] for k in secrets_backup._KALEMLER}
    monkeypatch.setattr(secrets_backup, "_KALEMLER", [(ad, tmp_path / ad, False)])
    monkeypatch.setattr(secrets_backup, "_git_sir_korumasi", lambda: None)
    arsiv = tmp_path / "eski.pemfsec"
    kalem = {"ad": eski_ad, "b64": base64.b64encode(b"ornek=1\n").decode("ascii"), "boyut": 8}
    arsiv.write_text(
        json.dumps({"_magic": secrets_backup._MAGIC, "sifreli": False, "kalemler": [kalem]}), encoding="utf-8"
    )
    assert secrets_backup.cmd_restore(SimpleNamespace(inp=str(arsiv), force=False)) == 0
    assert (tmp_path / ad).read_bytes() == b"ornek=1\n", "eski addaki kalem '[ATLA] tanimsiz kalem' diye düştü"


# ---------------------------------------------------------------- lint / tip / git yeni ağacı GÖRÜR
def test_KRITIK_ruff_frontend_altindaki_python_u_gorur(tmp_path):
    """C10'da `frontend/*/tests` pytest'leri gelir; toptan `"frontend"` dışlaması onları SESSİZCE denetim dışı bırakırdı."""
    shutil.copy2(KOK / "pyproject.toml", tmp_path / "pyproject.toml")
    gorunen, gizli = "frontend/ui/tests/test_ornek.py", "frontend/ui/node_modules/x/a.py"
    for rel in (gorunen, gizli, "frontend/dema-simulator/tests/test_ornek.py", "frontend/web/dist/a.py"):
        (tmp_path / rel).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / rel).write_text("x = 1\n", encoding="utf-8")
    r = subprocess.run(
        [sys.executable, "-m", "ruff", "check", "--show-files", "."],
        cwd=tmp_path, capture_output=True, text=True, encoding="utf-8", timeout=120,
    )  # fmt: skip
    assert r.returncode == 0, r.stderr[-500:]
    goren = {Path(s).resolve().relative_to(tmp_path.resolve()).as_posix() for s in r.stdout.splitlines() if s.strip()}
    assert {y for y in goren if y.endswith(".py")} == {gorunen, "frontend/dema-simulator/tests/test_ornek.py"}


def test_KRITIK_mypy_dislamasi_frontend_kaynagini_kapsamaz():
    m = re.search(r'(?ms)^\[tool\.mypy\].*?^exclude = "([^"]+)"', (KOK / "pyproject.toml").read_text(encoding="utf-8"))
    desen = re.compile(m.group(1))
    assert not desen.search("frontend/ui/tests/test_x.py") and not desen.search("frontend/dema-simulator/x.py")
    assert desen.search("frontend/ui/node_modules/x/a.py") and desen.search("frontend/web/dist/a.py")


@pytest.mark.parametrize(
    "yol", ["frontend/src/App.tsx", "frontend/package.json", "frontend/ui/src/Yeni.tsx", "frontend/dema-simulator/x.ts"]
)
def test_KRITIK_frontend_kokunde_beliren_IKINCI_KAYNAK_git_status_ta_GORUNUR(yol):
    r = subprocess.run(["git", "check-ignore", "-v", "--no-index", yol], cwd=KOK, capture_output=True, timeout=60)
    assert r.returncode == 1, f"yutuluyor: {r.stdout.decode('utf-8', 'replace')}"


# ---------------------------------------------------------------- iş akışları (dal YEREL: CI'da henüz koşmadı)
_CIKTI = re.compile(r"/(?:dist|node_modules|coverage)(?:/|$)")


def _akis_yollari(metin: str) -> set[str]:
    kod = "\n".join(s for s in metin.splitlines() if not s.lstrip().startswith("#"))
    return {m.rstrip("./") for m in re.findall(r"(?<![\w./-])(?:frontend|backend|apps)/[\w./-]*", kod)}


def test_KRITIK_is_akislari_ve_ci_sozlesmesi_VAR_olan_agaca_gider():
    yok, n = [], 0
    for y in IZLENEN:
        if not (y.startswith(".github/") and y.endswith((".yml", ".yaml"))) and y != "tools/ci/ci_contract.json":
            continue
        for yol in _akis_yollari((KOK / y).read_text(encoding="utf-8")):
            n += 1
            sade = _CIKTI.split(yol + "/")[0] if _CIKTI.search(yol) else yol
            if sade not in IZLENEN_KUME and sade not in IZLENEN_DIZIN:
                yok.append(f"{y} → {yol}")
    assert n >= 30, f"vakum: {n}"
    assert not yok, f"CI var olmayan yolu kullanıyor (yalnız CI'da görülürdü): {yok}"
    assert _akis_yollari("run: cd apps/ui && npm ci\n# apps/web") == {"apps/ui"}, "ölçücü kör"


def test_KRITIK_dependabot_dizinleri_VAR():
    metin = (KOK / ".github" / "dependabot.yml").read_text(encoding="utf-8")
    dizinler = [d.strip("/") for d in re.findall(r'(?m)^\s+directory:\s*"?([^"\s]+)"?', metin)]
    assert {f"frontend/{a}" for a in ("ui", "web")} <= set(dizinler), dizinler
    assert not [d for d in dizinler if d and d not in IZLENEN_DIZIN], dizinler


# ---------------------------------------------------------------- belgeler
#: O günün kaydı (taşımadan önceki adlarla anlatır) ya da baytı Y3'e dek donuk DEPS dosyası.
_TARIHI_BELGE = (
    "CHANGELOG.md",
    "docs/FAULT-LIST.md",
    "docs/REPO-AUDIT-2026-09-15.md",
    "docs/FOLDER-LAYOUT-PLAN.md",
    "docs/audit-findings.md",
    "templates/README.md",
    "web_static/README.md",
)


def test_KRITIK_yasayan_belge_ESKI_uygulama_yolunu_anmaz():
    """Eski yollar birleşme gününe dek `.gitignore`da → README kapıları (`gitignore'lu = yerel çıktı`) bayat anışı GÖRMEZ; burada ölçülür."""
    desen = re.compile(r"(?<![\w-])apps[/\\]+(?:ui|web)(?![\w-])|dema-terapi-simülatörü[/\\](?!dist)")
    belgeler = [y for y in IZLENEN if y.endswith(".md") and y not in _TARIHI_BELGE]
    assert len(belgeler) > 60 and set(_TARIHI_BELGE) <= IZLENEN_KUME, "vakum / bayat istisna"
    bulgu = [
        f"{y}:{no}: {s.strip()[:90]}"
        for y in belgeler
        for no, s in enumerate((KOK / y).read_text(encoding="utf-8", errors="replace").splitlines(), 1)
        if desen.search(s)
    ]
    assert not bulgu, bulgu
    assert desen.search("`apps\\ui\\app.json`") and desen.search("(../dema-terapi-simülatörü/README.md)")
