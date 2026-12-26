# -*- coding: utf-8 -*-
"""C4 (istem 91 · Y364 · PLAN-C §a) — `assets/` düzeni: SESSİZ düşebilecek yol tüketicileri.

`git mv` sonrası çoğu eski yol gürültüyle kırılır; üçü SESSİZDİR:
  · EXE simgesi: spec `icon=_icon if os.path.exists(_icon) else None` yazıyordu → yol bayatlasa EXE öntanımlı simgeyle derlenirdi.
    Artık `paket_sozlesmesi.EXE_SIMGESI` zorunlu girdidir (yoksa derleme durur).
  · Inno kurucusu (`.iss`, çalışan betik taramasının uzantıları dışında): bayat `Source:` / `SetupIconFile` yalnız yayın günü görülür.
  · Sunucunun `/favicon.ico` ucu ikonu bulamazsa 204 döner — testi `test_KP_system_router_hata_kollari.py`.
"""

from __future__ import annotations

import ast
import importlib.util
import re
import subprocess
import sys
from pathlib import Path

import pytest
from test_tasinmis_dizin_calisan_kodda_YOK import TASINMIS_ASSETS

KOK = Path(__file__).resolve().parents[1]
ISS = KOK / "tools" / "build" / "PEMF_Backend_Setup.iss"
SPEC = KOK / "tools" / "build" / "PEMF_Backend_onedir.spec"

_tanim = importlib.util.spec_from_file_location("_c4_paket_sozlesmesi", KOK / "tools" / "build" / "paket_sozlesmesi.py")
ps = importlib.util.module_from_spec(_tanim)
_tanim.loader.exec_module(ps)


def _izlenen() -> set[str]:
    r = subprocess.run(["git", "-C", str(KOK), "ls-files", "-z"], capture_output=True, check=True, timeout=120)
    return {y.decode("utf-8") for y in r.stdout.split(b"\0") if y}


def _iss_depo_yollari(metin: str) -> list[str]:
    """`.iss` içindeki `{#ProjectRoot}\\…` yolları, '/' ayraçlı; `;` yorum satırları hariç, sondaki joker atılmış."""
    yollar = []
    for satir in metin.splitlines():
        if satir.lstrip().startswith(";"):
            continue
        yollar += [y.replace("\\", "/") for y in re.findall(r"\{#ProjectRoot\}\\([^\"\r\n;]+)", satir)]
    return [re.sub(r"/\*$", "", y.strip()) for y in yollar]


def test_KRITIK_EXE_simgesi_IZLENIR_ve_gercek_ICO():
    assert ps.EXE_SIMGESI in _izlenen(), f"EXE simgesi git'te yok: {ps.EXE_SIMGESI}"
    assert (KOK / ps.EXE_SIMGESI).read_bytes()[:4] == b"\x00\x00\x01\x00", "ICO başlığı yok"


def test_KRITIK_EXE_simgesi_YOKSA_zorunlu_eksik_sayilir(tmp_path):
    for rel, _hedef in ps.ZORUNLU_GIRDILER:
        (tmp_path / rel).mkdir(parents=True, exist_ok=True)
    assert ps.zorunlu_eksikler(tmp_path) == [ps.EXE_SIMGESI]
    simge = tmp_path / ps.EXE_SIMGESI
    simge.parent.mkdir(parents=True)
    simge.write_bytes(b"ico")
    assert ps.zorunlu_eksikler(tmp_path) == []


def test_KRITIK_spec_simgeyi_SOZLESMEDEN_alir_ve_SESSIZCE_dusurmez():
    agac = ast.parse(SPEC.read_text(encoding="utf-8"))
    atama = [
        ast.unparse(d.value) for d in agac.body if isinstance(d, ast.Assign) and ast.unparse(d.targets[0]) == "_icon"
    ]
    assert atama == ["_ps.kaynak(project_path, _ps.EXE_SIMGESI)"], atama
    exe = [c for c in ast.walk(agac) if isinstance(c, ast.Call) and ast.unparse(c.func) == "EXE"]
    assert len(exe) == 1
    icon = {k.arg: ast.unparse(k.value) for k in exe[0].keywords}["icon"]
    assert icon == "_icon", f"simge yokluğu sessizce geçiyor: icon={icon}"


def test_KRITIK_inno_assets_yollari_izlenen_agacta_VAR():
    izlenen = _izlenen()
    yollar = [
        y for y in _iss_depo_yollari(ISS.read_text(encoding="utf-8-sig", errors="replace")) if y.startswith("assets/")
    ]
    assert ps.EXE_SIMGESI in yollar and "assets/models/ai_models" in yollar, yollar
    yok = [y for y in yollar if y not in izlenen and not any(i.startswith(y + "/") for i in izlenen)]
    assert not yok, f"Inno betiği var olmayan yola bakıyor: {yok}"


def test_KRITIK_inno_ESKI_koklere_BAKMAZ():
    yollar = _iss_depo_yollari(ISS.read_text(encoding="utf-8-sig", errors="replace"))
    assert len(yollar) >= 8, f"vakum: {yollar}"
    eski = [y for y in yollar if y.startswith(tuple(TASINMIS_ASSETS))]
    assert not eski, f"Inno betiği eski köke bakıyor: {eski}"


def test_KARSIT_iss_cozucusu_yorumu_atlar_jokeri_ve_tirnagi_ayiklar():
    metin = (
        "; Source: \"{#ProjectRoot}\\yorum\\x\"\n"
        "SetupIconFile={#ProjectRoot}\\eski\\a.ico\n"
        'Source: "{#ProjectRoot}\\assets\\models\\ai_models\\*"; DestDir: "{app}"\n'
    )
    assert _iss_depo_yollari(metin) == ["eski/a.ico", "assets/models/ai_models"]


@pytest.mark.parametrize("ad", ["stlink", "stm32prog"])
def test_KRITIK_yakici_girdisi_TEK_dizinde_ve_git_DISI(ad):
    """`<ad>_paket.py hazirla` yazdığı yerden `make_base_zip` okur, yayın öncesi süit aynı yere bakar; dizin git'e giremez (lisans)."""
    metin = (KOK / "tools" / "build" / f"{ad}_paket.py").read_text(encoding="utf-8")
    dizinler = ["/".join(re.findall(r'"([^"]+)"', z)) for z in re.findall(r'GUII((?: / "[^"]+")+)', metin)]
    assert dizinler.count(f"assets/release/{ad}") == 2, f"okunan / yazılan öntanımlı dizin ayrıştı: {dizinler}"
    r = subprocess.run(
        ["git", "-C", str(KOK), "check-ignore", "-q", "--no-index", f"assets/release/{ad}/LICENSE.txt"], timeout=60
    )
    assert r.returncode == 0, f"yakıcı girdisi git'e girebilir: assets/release/{ad}"
    if ad == "stlink":
        suit = (KOK / "tools" / "release" / "yayin_oncesi_suit.ps1").read_text(encoding="utf-8-sig")
        assert r"$stlinkDizini = Join-Path $kok 'assets\release\stlink'" in suit


def test_KRITIK_agirlik_kaynagi_UC_arac_ve_URUNDE_ayni():
    """Paketleyen (`make_model_zip`), özetleyen (`model_butunluk`) ve çözen (`model_downloader`) aynı ağaca bakar."""
    # ⚠️ Öbür testlerle AYNI adla yüklenir: `tools.build.make_model_zip` ikinci bir modül nesnesi doğurur ve
    # `test_make_model_zip_atomik` kimlik kapısını sıraya bağlı KIRMIZI yapar (C4 fark kapsamı koşusunda ölçüldü).
    for dizin in ("build", "release"):
        if str(KOK / "tools" / dizin) not in sys.path:
            sys.path.insert(0, str(KOK / "tools" / dizin))
    import make_model_zip
    import model_butunluk
    from utils import model_downloader

    kaynak = KOK / "assets" / "models" / "ai_models"
    assert make_model_zip.KAYNAK == model_butunluk.KAYNAK == kaynak
    assert (
        model_butunluk.MANIFEST == KOK / "assets" / "models" / "ai_models_sha256.json"
        and model_butunluk.MANIFEST.is_file()
    )
    assert kaynak in [Path(k) for k in model_downloader._candidate_model_roots()]
