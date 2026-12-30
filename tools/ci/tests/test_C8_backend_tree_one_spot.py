# -*- coding: utf-8 -*-
"""C8 (istem 91 · Y547 / Y770) — sunucu kodu `backend/server/src/pemf_backend/<15 klasör>`; kök `config/` · `bin/` · `moduller/` → `backend/server/`.

Eski ADLARIN çalışan kodda kalmaması `test_moved_dir_not_in_live_code.py`'de; `resource_path` çevirisi `test_KP3_be_helper_paths.py`'de.
Buradakiler taşımadan sonra SESSİZCE bozulabilenler:
  · klasör listesi üç yerde yazılı (disk · pyproject · EXE tarifi): biri eksik kalırsa o klasörün modülleri kurulumda / EXE'de yoktur;
  · `_MEIPASS`siz koşuda (geliştirme, CI) paket içi `bin/` · `moduller/` · `config/` adı arananlar bulunamaz ve kod "yok" deyip sürer;
  · giriş dosyası artık paketin İÇİNDE: betik olarak koşulunca paketin klasörü yola girerse `config` / `common` üst düzey ad olur;
  · TR tabanı eski yollarla mühürlü → çevrilmeyen dosyanın metni kıyastan düşer.
"""

from __future__ import annotations

import ast
import importlib.util
import os
import re
import subprocess
import sys
from pathlib import Path

import pytest

from pemf_testkit import kok

KOK = kok()
from tools.build import package_contract  # noqa: E402
from tools.i18n import common as ortak  # noqa: E402

SUNUCU = KOK / "backend" / "server"
PAKET = SUNUCU / "src" / "pemf_backend"
KLASORLER = {
    "api", "ai", "cabin", "field", "device", "session", "security",
    "database", "maintenance", "reports", "update", "network", "modules", "common", "simulation",
}  # fmt: skip
KOK_MODULLER = {"__init__", "backend_service", "headless_core", "event_bus", "config", "recovery", "support_cli"}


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
    from pemf_backend.common import package_paths
    from pemf_backend.common import translate as ceviri
    from pemf_backend.common.production_config_manager import ProductionConfigManager
    from pemf_backend.modules import module_registry
    from pemf_backend.network import headless_services, tunnel_manager

    assert (ceviri.katalog_dizini() / "tr.json").is_file()
    assert module_registry.kok() == SUNUCU / "modules" and (module_registry.kok() / "ornek").is_dir()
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
    girdiler = {h: k for k, h in (*package_contract.ZORUNLU_GIRDILER, *package_contract.URETILEN_GIRDILER)}
    for ad, yer in package_paths.KAYNAK_DIZINI.items():
        beklenen = {
            package_paths.KORUMALI_PAKET: "backend/ai/src/pemf_ai",
            package_paths.KART_YAZILIMI: "assets/release",  # Y809: kart uyum kuralı + imajı yayın hazırlığının dosyalarıdır
            "moduller": "backend/server/modules",
        }.get(ad, f"backend/server/{ad}")
        assert (KOK / yer).is_dir() and yer == beklenen
        for hedef, kaynak in girdiler.items():
            if hedef == ad or hedef.startswith(ad + "/"):
                if (
                    KOK / kaynak
                ).is_file():  # tek dosya hedef KLASÖRE konur (kart uyum kuralı): okunan yer dosyanın klasörüdür
                    kaynak = kaynak.rsplit("/", 1)[0]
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


#: C12: C8'de taşınan dosyalardan adı İngilizceye çevrilenler (eski ad → bugünkü ad).
_C12_ADI = {
    "ai_pro_hedef.py": "ai_pro_target.py",
    "ai_rapor_ogeleri.py": "ai_report_items.py",
    "dongu_disi_yazim.py": "off_loop_write.py",
    "estop_mandali.py": "estop_latch.py",
    "firmware_yakma_penceresi.py": "firmware_flash_window.py",
    "jeton.py": "token.py",
    "klinik_asgari.py": "clinical_min.py",
    "kvkk_anonimlestirme.py": "kvkk_anonymization.py",
    "mqtt_kimlik.py": "mqtt_id.py",
    "mt_duzeltme.py": "mt_fix.py",
    "panel_yayin.py": "panel_publish.py",
    "profil.py": "profile.py",
    "seans_alan_kaydi.py": "session_field_log.py",
    "seans_durum.py": "session_status.py",
    "sensor_kaydedici.py": "sensor_recorder.py",
    "ses_kalitesi.py": "sound_quality.py",
    "silme_yetkisi.py": "delete_auth.py",
    "stm32_kimlik.py": "stm32_id.py",
    "stm_yakma.py": "stm_flash.py",
    "surum_uyumu.py": "version_compat.py",
    "thdb_ai_gecmisi.py": "thdb_ai_history.py",
    "thdb_bakim.py": "thdb_maint.py",
    "thdb_seans.py": "thdb_session.py",
    "thdb_sema.py": "thdb_schema.py",
    "thdb_telemetri.py": "thdb_telemetry.py",
    "yedek_dosyasi.py": "backup_file.py",
}


def test_KRITIK_TR_tabani_cevirisi_HER_eski_sunucu_dosyasini_VAR_OLAN_tek_dosyaya_goturur():
    ciftler = [(e, y) for e, y in ortak.TASINAN_ONEKLER if y.startswith("backend/server/src/pemf_backend/")]
    izlenen = set(_izlenen("backend/server/src"))
    assert len(ciftler) > 60
    assert not [c for c in ciftler if c[1] not in izlenen]
    assert len({y for _, y in ciftler}) == len(ciftler), "iki eski dosya aynı yeni dosyaya gitmez"
    # yanlış satıra kayan çift burada görünür: ad ya aynı ya da C12 tablosundaki karşılığı
    assert not [c for c in ciftler if _C12_ADI.get(Path(c[0]).name, Path(c[0]).name) != Path(c[1]).name]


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


def _islev(yol: str, ad: str, **alan):
    """Dosyanın KENDİ işlevi (gerçek dosya adı + satırlarıyla); modülün geri kalanı koşmaz."""
    d = next(
        n
        for n in ast.walk(ast.parse((KOK / yol).read_text(encoding="utf-8")))
        if isinstance(n, ast.FunctionDef) and n.name == ad
    )
    # Gerçek modül adı ŞART: adsız yürütülen ürün dosyasını coverage.py bu süreçte bir daha ölçmez (Y312 kapısı).
    modul = yol.rsplit("/src/", 1)[-1].removesuffix(".py").replace("/", ".")
    alan = {"__name__": modul, "Path": Path, "re": re, "sys": sys, **alan}
    exec(compile(ast.Module([d], []), str(KOK / yol), "exec"), alan)  # noqa: S102 — deponun kendi işlevi
    return alan[ad]


def test_KRITIK_depo_koku_isareti_HER_betikte_sunucu_paketini_arar_yoksa_REDDEDER(tmp_path):
    """Bir betikte işaret eski kalsaydı araç hiç açılmazdı (kurtarma ve kart yazılımı araçları dahil)."""
    yeni, paketsiz = tmp_path / "yeni", tmp_path / "paketsiz"
    for kok_, ic in ((yeni, "backend/server/src/pemf_backend/common"), (paketsiz, "backend/server/src/common")):
        (kok_ / ic).mkdir(parents=True)
        (kok_ / ic / "package_paths.py").write_text("", encoding="utf-8")
        (kok_ / "pyproject.toml").write_text("", encoding="utf-8")
    betikler = []
    for yol in _izlenen("tools", "backend/server/src"):
        if yol.endswith(".py"):
            metin = (KOK / yol).read_text(encoding="utf-8")
            if "\ndef _depo_koku(" in metin and '/ "pemf_backend"' in metin:
                betikler.append(yol)
    assert len(betikler) >= 12, betikler
    for yol in betikler:
        depo_koku = _islev(yol, "_depo_koku")
        assert depo_koku(yeni / "a" / "b" / "x.py") == yeni, yol
        with pytest.raises(RuntimeError, match="backend/server/src/pemf_backend"):
            depo_koku(paketsiz / "a" / "x.py")


def test_KRITIK_uctan_uca_araclar_SUNUCU_kaynagini_YENI_yerinden_okur():
    from pemf_backend.device import live_state
    from pemf_backend.security import token as jeton

    assert _islev("tools/dev/e2e_smoke.py", "_esp_bobinleri", GUII=KOK)() == set(live_state.ESP_COIL_IDS)
    senaryo = "tools/dev/product_cases.py"
    assert _islev(senaryo, "jeton_kodda_acik", GUII=KOK)() is jeton.JETON_SAHIP_ACIK
    # B11: serbest uç listesi kaynaktan okunur; desen tutmazsa senaryo BOŞ listeyle "temiz" derdi
    blok = [
        n
        for n in ast.walk(ast.parse((KOK / senaryo).read_text(encoding="utf-8")))
        if isinstance(n, ast.Assign) and ast.unparse(n.targets[0]) == "blok" and "_SERBEST_AI_UCLARI" in ast.unparse(n)
    ]
    assert len(blok) == 1
    alan = {"GUII": KOK, "_re2": re}
    exec(compile(ast.Module(blok, []), str(KOK / senaryo), "exec"), alan)  # noqa: S102 — deponun kendi satırı
    assert set(jeton._SERBEST_AI_UCLARI) <= set(re.findall(r'"([^"]+)"', alan["blok"][1]))


def _tanimli_adlar(dosya: Path) -> set[str] | None:
    """Modülün tanımladığı adlar; `import *` ya da modül `__getattr__`'ı varsa None (AST ile bilinemez)."""
    adlar: set[str] = set()
    for n in ast.walk(ast.parse(dosya.read_text(encoding="utf-8"))):
        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            adlar.add(n.name)
        elif isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store):
            adlar.add(n.id)
        elif isinstance(n, (ast.Import, ast.ImportFrom)):
            adlar |= {(a.asname or a.name).split(".")[0] for a in n.names}
    return None if adlar & {"*", "__getattr__"} else adlar


#: Birinci taraf ürün paketleri → kaynak klasörü (C9: AI paketleri de aynı kapıda).
_PAKETLER = {
    "pemf_backend": PAKET,
    "pemf_ai": KOK / "backend" / "ai" / "src" / "pemf_ai",
    "pemf_ai_service": KOK / "backend" / "ai" / "src" / "pemf_ai_service",
}


def _import_istekleri(yol: Path, agac: ast.AST):
    """(satır, modül, alınan ad | None); göreli import dosyanın kendi paketine göre tam ada çevrilir."""
    kok_dizini = next((p.parent for p in _PAKETLER.values() if p in yol.parents), None)
    for n in ast.walk(agac):
        if isinstance(n, ast.Import):
            yield from ((n.lineno, a.name, None) for a in n.names)
        elif isinstance(n, ast.ImportFrom):
            modul = n.module or ""
            if n.level:
                if kok_dizini is None:
                    continue
                ust = yol.parents[n.level - 1].relative_to(kok_dizini).parts
                modul = ".".join((*ust, *([modul] if modul else [])))
            yield from ((n.lineno, modul, a.name) for a in n.names)


def test_KRITIK_sunucu_modulu_alan_HER_import_COZULUR_yutulanlar_dahil():
    """`try: from pemf_backend.x import y / except Exception: yedek` (pemf_ai) ya da işlev içi import yanlış ad taşırsa hata VERMEZ: yedek kola
    düşer (ör. ağırlık indirilmez, açıklama haritası çıkmaz) ya da ancak o düğmeye basılınca patlar. Burada hepsi koşturulmadan çözülür."""
    kotu, bellek, say = [], {}, dict.fromkeys(_PAKETLER, 0)
    for rel in _izlenen("backend/ai", "backend/server", "tools"):
        if not rel.endswith(".py"):
            continue
        yol = KOK / rel
        for satir, modul, ad in _import_istekleri(yol, ast.parse(yol.read_text(encoding="utf-8-sig"))):
            paket, *alt = modul.split(".")
            if paket not in _PAKETLER:
                continue
            say[paket] += 1
            yer = _PAKETLER[paket].joinpath(*alt)
            dosya = yer / "__init__.py" if yer.is_dir() else yer.with_suffix(".py")
            # `__init__.py`siz klasör (cat_disease, cat_thermal): kendisi değil, yalnız alt modülü alınabilir
            if not dosya.is_file() and not (yer.is_dir() and ad):
                kotu.append(f"{rel}:{satir}: {modul} yok")
            elif ad and not (yer / f"{ad}.py").is_file() and not (yer / ad / "__init__.py").is_file():
                if dosya not in bellek:
                    bellek[dosya] = _tanimli_adlar(dosya) if dosya.is_file() else set()
                if bellek[dosya] is not None and ad != "*" and ad not in bellek[dosya]:
                    kotu.append(f"{rel}:{satir}: {modul} içinde {ad} yok")
    assert say["pemf_backend"] > 1000 and say["pemf_ai"] > 150 and say["pemf_ai_service"], f"vakum: {say}"
    assert not kotu, "\n".join(kotu)


def test_KRITIK_ai_hub_agirligi_YOKSA_indirici_YENI_adiyla_cagrilir(monkeypatch):
    """İndirici bulunamazsa modül sessizce eski yerel yola döner ve analiz "model yok" der."""
    from pemf_backend.ai import model_downloader

    yol = KOK / "backend/ai/src/pemf_ai" / "cat_disease" / "inference_cat_disease.py"
    istenen = []
    gercek = os.path.exists
    monkeypatch.setattr(os.path, "exists", lambda p: False if str(p).endswith("XGBoost.pkl") else gercek(p))
    monkeypatch.setattr(model_downloader, "download_model_sync", lambda ad: istenen.append(ad) or "C:/indirilen.pkl")
    # Takma ad verilirse dosya bu süreçte ölçüm dışı kalır (`_islev` notu).
    spec = importlib.util.spec_from_file_location("pemf_ai.cat_disease.inference_cat_disease", yol)
    modul = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modul)
    assert istenen == ["ai_hub/cat_disease/XGBoost.pkl"] and modul.MODEL_PATH == "C:/indirilen.pkl"
