# -*- coding: utf-8 -*-
"""C8 (istem 91 · Y547 / Y770) — sunucu kodu `backend/server/src/pemf_backend/<14 klasör>`; kök `config/` · `bin/` · `moduller/` → `backend/server/`.

Eski ADLARIN çalışan kodda kalmaması `test_tasinmis_dizin_calisan_kodda_YOK.py`'de; `resource_path` çevirisi `test_KP3_be_yardimci_kollari.py`'de.
Buradakiler taşımadan sonra SESSİZCE bozulabilenler:
  · klasör listesi üç yerde yazılı (disk · pyproject · EXE tarifi): biri eksik kalırsa o klasörün modülleri kurulumda / EXE'de yoktur;
  · `_MEIPASS`siz koşuda (geliştirme, CI) paket içi `bin/` · `moduller/` · `config/` adı arananlar bulunamaz ve kod "yok" deyip sürer;
  · giriş dosyası artık paketin İÇİNDE: betik olarak koşulunca paketin klasörü yola girerse `config` / `common` üst düzey ad olur;
  · TR tabanı eski yollarla mühürlü → çevrilmeyen dosyanın metni kıyastan düşer.
"""

from __future__ import annotations

import os
import re
import subprocess
import sys
from pathlib import Path

import pytest

from pemf_testkit import kok

KOK = kok()
from tools.build import paket_sozlesmesi  # noqa: E402
from tools.i18n import ortak  # noqa: E402

SUNUCU = KOK / "backend" / "server"
PAKET = SUNUCU / "src" / "pemf_backend"
KLASORLER = {
    "api", "ai", "cabin", "field", "device", "session", "security",
    "database", "maintenance", "reports", "update", "network", "modules", "common",
}  # fmt: skip
KOK_MODULLER = {"__init__", "backend_service", "headless_core", "event_bus", "config", "kurtarma", "destek_paketi"}


def _izlenen(*yol: str) -> list[str]:
    r = subprocess.run(["git", "-C", str(KOK), "ls-files", "-z", "--", *yol], capture_output=True, timeout=120)
    assert r.returncode == 0, r.stderr
    return [y.decode("utf-8") for y in r.stdout.split(b"\0") if y]


def test_KRITIK_klasor_listesi_DISKTE_pyprojectte_ve_EXE_TARIFINDE_ayni():
    ic = [y.split("pemf_backend/", 1)[1] for y in _izlenen("backend/server/src") if y.endswith(".py")]
    assert {y.split("/")[0] for y in ic if "/" in y} == KLASORLER, "yeni klasör üç listeye birden yazılır"
    assert {y[:-3] for y in ic if "/" not in y} == KOK_MODULLER, (
        "kök yalnız giriş + bağlayan dosyalar; öbürleri bir klasöre"
    )
    assert not [k for k in KLASORLER if not (PAKET / k / "__init__.py").is_file()]
    beklenen = {"pemf_backend"} | {f"pemf_backend.{k}" for k in KLASORLER}
    pyproject = (KOK / "pyproject.toml").read_text(encoding="utf-8")
    paketler = re.search(r"^packages = \[(.*?)^\]", pyproject, re.M | re.S)[1]
    assert set(re.findall(r'"(pemf_backend[^"]*)"', paketler)) == beklenen
    tarif = (KOK / "tools/build/PEMF_Backend_onedir.spec").read_text(encoding="utf-8")
    listeler = re.findall(r"^(?:_BIRINCI_TARAF_PAKETLER = |for pkg in )\((['\"]pemf_backend.*?)\)", tarif, re.M | re.S)
    assert len(listeler) == 2
    for liste in listeler:
        assert set(re.findall(r"['\"](pemf_backend[^'\"]*)['\"]", liste)) == beklenen


def test_KRITIK_kaynaktan_kosarken_paket_ici_klasorler_BACKEND_SERVERda_bulunur():
    """Her okuyucu kendi yolunu kurar; biri eski kökte kalırsa hata VERMEZ, yalnız "yok" sayar (broker / tünel / modül / öntanımlı ayar)."""
    from pemf_backend.common import ceviri, paket_yollari
    from pemf_backend.common.production_config_manager import ProductionConfigManager
    from pemf_backend.modules import modul_kayit
    from pemf_backend.network import headless_services, tunnel_manager

    assert (ceviri.katalog_dizini() / "tr.json").is_file()
    assert modul_kayit.kok() == SUNUCU / "moduller" and (modul_kayit.kok() / "ornek").is_dir()
    broker = headless_services.MosquittoSupervisor._mosquitto_bundle_dirs(None)[-1]
    assert broker == SUNUCU / "bin" / "mosquitto" and (broker / "mosquitto.exe").is_file()
    sablon = ProductionConfigManager._get_bundled_resource_path(None, "config/config.json.template")
    assert sablon == SUNUCU / "config" / "config.json.template"
    # cloudflared git dışıdır: aranan yer, dosya konmadan ölçülür
    aranan = []

    class _Yol(type(Path())):
        def exists(self):
            aranan.append(Path(self))
            return False

    with pytest.MonkeyPatch.context() as mp:
        mp.setattr("pemf_backend.common.path_utils.kaynak_kokunu_bul", lambda *_: _Yol(KOK))
        assert tunnel_manager._bundled_cloudflared() is None
    assert [y.parent for y in aranan] == [SUNUCU / "bin" / "cloudflared"]
    # derlemenin okuduğu kaynak = çalışma anının okuduğu kaynak
    girdiler = {h: k for k, h in (*paket_sozlesmesi.ZORUNLU_GIRDILER, *paket_sozlesmesi.URETILEN_GIRDILER)}
    for ad, yer in paket_yollari.KAYNAK_DIZINI.items():
        assert (KOK / yer).is_dir() and yer == f"backend/server/{ad}"
        for hedef, kaynak in girdiler.items():
            if hedef == ad or hedef.startswith(ad + "/"):
                assert kaynak == yer + hedef[len(ad) :], f"{hedef}: derleme {kaynak}, sunucu {yer} okuyor"


def test_KRITIK_giris_dosyasi_BETIK_olarak_kosunca_paket_klasoru_YOLDA_KALMAZ(tmp_path):
    """`python …/pemf_backend/backend_service.py`: Python betiğin klasörünü yolun başına koyar → `import config` sunucunun ayar modülünü İKİNCİ
    kez, başka adla yüklerdi (iki ayrı tekil nesne) ve aynı adlı üçüncü taraf modülü gölgelerdi."""
    kod = (
        "import json, runpy, sys\n"
        f"p = {str(PAKET)!r}\n"
        "sys.path.insert(0, p)\n"
        "runpy.run_path(p + '/backend_service.py', run_name='c8_deneme')\n"
        "import importlib.util as u\n"
        "ustte = [a for a in ('config', 'common', 'session', 'security', 'event_bus', 'headless_core') if u.find_spec(a)]\n"
        "print('SONUC ' + json.dumps([p in sys.path, ustte, [m for m in sys.modules if m.split('.')[0] in ('event_bus', 'headless_core')]]))\n"
    )
    ortam = dict(
        os.environ,
        PEMF_DATA_DIR=str(tmp_path),
        PEMF_SIMULATE="1",
        PYTHONIOENCODING="utf-8",
        PYTHONDONTWRITEBYTECODE="1",
    )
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
    assert [s for s in r.stdout.splitlines() if s.startswith("SONUC ")] == ["SONUC [false, [], []]"]


def test_KRITIK_TR_tabani_cevirisi_HER_eski_sunucu_dosyasini_VAR_OLAN_tek_dosyaya_goturur():
    ciftler = [(e, y) for e, y in ortak.TASINAN_ONEKLER if y.startswith("backend/server/src/pemf_backend/")]
    izlenen = set(_izlenen("backend/server/src"))
    assert len(ciftler) > 60
    assert not [c for c in ciftler if c[1] not in izlenen]
    assert len({y for _, y in ciftler}) == len(ciftler), "iki eski dosya aynı yeni dosyaya gitmez"
    # dosya adı değişmedi: yanlış satıra kayan çift burada görünür
    assert not [c for c in ciftler if Path(c[0]).name != Path(c[1]).name]


#: Tırnaktan hemen sonra eski paket adı + süslü ayraç / dizge sonu: f"database.{ad}" · "utils." + ad
_KURULAN_ESKI_AD = re.compile(r"""["'](?:controllers|database|servers|services|utils)\.(?:\{|["'])""")


def test_KRITIK_calisma_aninda_KURULAN_eski_modul_adi_YOK():
    """`import_module(f"database.{modul}")` import taramasında görünmez (C8'de bir testte kaldı, yalnız koşunca kırıldı)."""
    assert _KURULAN_ESKI_AD.search('import_module(f"database.{modul}")') and _KURULAN_ESKI_AD.search("'utils.' + ad")
    assert not _KURULAN_ESKI_AD.search('f"pemf_backend.database.{modul}"')
    kalan = []
    for yol in _izlenen("*.py"):
        dosya = KOK / yol
        if dosya.is_file() and dosya != Path(__file__).resolve():
            for i, satir in enumerate(dosya.read_text(encoding="utf-8").splitlines(), 1):
                if _KURULAN_ESKI_AD.search(satir):
                    kalan.append(f"{yol}:{i}: {satir.strip()}")
    assert not kalan, "eski modül adı çalışma anında kuruluyor: " + " · ".join(kalan)
