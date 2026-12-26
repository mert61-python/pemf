# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""TEK SÜRÜM, TEK YAZILIM — base.zip == base-app + base-deps (2026-08-09 denetimi, ENGEL).

ARIZA: `make_base_zip.py`'de `--monolith` OPSİYONELDİ ve yorumda "normalde GEREKMEZ" yazıyordu.
Katmanlar her sürümde üretiliyor, tek-parça `base.zip` ise ESKİ build'den kalıyordu. Sahada
ÖLÇÜLDÜ: ikisi 53 dosyada farklıydı — `PEMF_Backend.exe` DAHİL. Sonuç:

    client <=1.9.12  →  `runtimes`/`base` okur  →  ESKİ backend
    client >=1.9.13  →  `layers` okur           →  YENİ backend

Aynı sürüm numarası altında iki farklı yazılım. Tıbbi cihazda bu kabul edilemez: sahadaki bir
arızanın hangi kodda olduğu bilinemez, düzeltme doğrulanamaz.

Bu dosya betiği GERÇEKTEN çalıştırır (sahte bir `dist/` ağacı üzerinde) — kapının çalıştığını
iddia etmek yerine kanıtlar.
"""

import ast
import os
import subprocess
import sys
import zipfile
from pathlib import Path

import pytest

GUII = Path(__file__).resolve().parent.parent
BETIK = GUII / "tools" / "build" / "make_base_zip.py"


def _sahte_dist(kok: Path) -> Path:
    """Betiğin YAPI DOĞRULAMA kapılarını geçen en küçük frozen-build taklidi."""
    d = kok / "dist" / "PEMF_Backend"
    (d / "_internal" / "ai_hub").mkdir(parents=True)
    (d / "_internal" / "frontend" / "dist").mkdir(parents=True)
    (d / "_internal" / "bin" / "mosquitto").mkdir(parents=True)
    (d / "_internal" / "torch").mkdir(parents=True)
    (d / "_internal" / "ai_models").mkdir(parents=True)

    (d / "PEMF_Backend.exe").write_bytes(b"EXE-v1")
    (d / "_internal" / "ai_hub" / "model.pyd").write_bytes(b"PYD")
    (d / "_internal" / "ai_hub" / "__init__.py").write_text("")  # kasıtlı muaf
    (d / "_internal" / "frontend" / "dist" / "index.html").write_text("<html>")
    (d / "_internal" / "bin" / "mosquitto" / "mosquitto.exe").write_bytes(b"MOSQ")
    (d / "_internal" / "torch" / "lib.dll").write_bytes(b"TORCH" * 100)
    (d / "_internal" / "ai_models" / "buyuk.onnx").write_bytes(b"MODEL")  # HARİÇ olmalı
    # ÇEKİRDEK ORTAK MODEL (2026-08-10): `inference_cat_organ` AI Pro'nun organ lokalizasyonunu
    # çalıştırır ve `home.zip` içindeydi → "Veteriner" profili "Ev Sahibi"ne BAĞIMLIYDI. Artık
    # çekirdekte (deps katmanı) → profiller arası bağımlılık kalktı.
    (d / "_internal" / "ai_models" / "ai_hub" / "inference_cat_organ" / "models").mkdir(parents=True)
    (d / "_internal" / "ai_models" / "ai_hub" / "inference_cat_organ" / "models" / "rtmpose_s.onnx").write_bytes(
        b"ORGAN"
    )
    return d


def _calistir(dist: Path, *ek, cikti: Path = None):
    """⚠️ 2026-08-15: çıktı `PEMF_PKG_OUT` ile tmp'ye yönlendirilir.

    Eskiden betik GERÇEK `assets/release/` üzerinde koşuyor, aşağıdaki fixture da yayın
    ziplerini yedekleyip geri yazıyordu. Bu, yayın/yükleme ile aynı anda test koşulursa BOZUK
    asset yayınlanmasına yol açabilirdi — bu tur gerçekten yakalandı: 1,4 GB'lık `base-deps.zip`
    GitHub'a yüklenirken bu test koşacaktı. Artık gerçek klasöre HİÇ dokunulmuyor.
    """
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    if cikti is not None:
        env["PEMF_PKG_OUT"] = str(cikti)
    return subprocess.run(
        [sys.executable, str(BETIK), str(dist), *ek],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
    )


@pytest.fixture
def ortam(tmp_path):
    """Çıktı tmp'ye yönlendirilir — GERÇEK yayın ziplerine dokunulmaz (yedek/geri-yükleme YOK).

    Eski hâli 3 GB'lık yayın zipini okuyup geri yazıyordu; hem yavaştı hem de yayın sırasında
    koşulursa asset'i bozabiliyordu. `PEMF_PKG_OUT` bunu kökten kaldırdı.
    """
    dist = _sahte_dist(tmp_path)
    cikti = tmp_path / "paket_cikti"
    cikti.mkdir()
    yield dist, cikti


def _crc(z: Path):
    with zipfile.ZipFile(z) as f:
        return {i.filename: i.CRC for i in f.infolist() if not i.is_dir()}


# ── monolith artık VARSAYILAN ────────────────────────────────────────────────


def test_KRITIK_base_zip_YALNIZ_monolith_bayragiyla_uretilir(ortam):
    """TARİHSEL: eskiden `--monolith` gerekiyordu, unutulunca yayındaki base.zip bayat kalıyordu → 2026-08-09'da VARSAYILAN
    yapıldı. ⚠️ D4.32 (B-9.5): 1.9.48'den beri tek-parça YAYINLANMAZ → varsayılan yeniden YALNIZ katmanlar; `--monolith` açık
    bayrakla katmanlarla AYNI kümeden üretilir (bayraksız koşu bayat kopyayı siler — test_no_monolith_BAYAT_dosyayi_SILER)."""
    dist, cikti = ortam
    r = _calistir(dist, cikti=cikti)
    assert r.returncode == 0, r.stdout[-1500:] + r.stderr[-800:]
    assert not (cikti / "base.zip").exists(), "bayraksiz kosu tek-parca base.zip URETTI (1.9.48'den beri yayinlanmaz)"
    r = _calistir(dist, "--monolith", cikti=cikti)
    assert r.returncode == 0, r.stdout[-1500:] + r.stderr[-800:]
    assert (cikti / "base.zip").exists(), "--monolith verildigi halde base.zip uretilmedi"


def test_KRITIK_base_zip_katmanlarla_BIREBIR_ayni(ortam):
    dist, cikti = ortam
    assert _calistir(dist, "--monolith", cikti=cikti).returncode == 0
    katman = _crc(cikti / "base-app.zip")
    katman.update(_crc(cikti / "base-deps.zip"))
    assert _crc(cikti / "base.zip") == katman, "base.zip katmanlardan FARKLI icerik tasiyor"


def test_tek_surum_kapisi_dogrulamada_raporlanir(ortam):
    dist, cikti = ortam
    r = _calistir(dist, "--monolith", cikti=cikti)
    assert "[OK] base.zip == app+deps" in r.stdout, r.stdout[-1500:]


# ── kapı gerçekten ısırıyor mu ───────────────────────────────────────────────


# ⚠️ D4.30 (B-10.245 · B-10.246, 2026-10-10): aşağıdaki test eskiden kapının mantığını TESTİN İÇİNDE "birebir" yeniden
# yazıp KENDİ kopyasını ölçüyordu (totoloji) — `_monolith_esit` hep True, karşılaştırma `if True:` ya da kontrol tablosunda
# sabit True olsa bile bu dosyanın 18 testi YEŞİLDİ (ölçüldü). Artık BETİĞİN KENDİ doğrulama adımı bayat bir base.zip
# üzerinde koşar. Bayatlık EN ALT katta kurulur: betik gerçek `dist/`ten her şeyi üretir, yalnız monolith'in `os.replace`i
# "yerine oturmaz" → diskte ÖNCEKİ build'in base.zip'i kalır (yarım `.tmp`yi `_yaz`ın finally'si siler).
_BAYAT_SARMAL = """import os
import runpy
import sys

betik, dist = sys.argv[1], sys.argv[2]
_gercek = os.replace


def _replace(src, dst, *a, **k):
    if os.path.basename(str(dst)) == "base.zip":
        return None
    return _gercek(src, dst, *a, **k)


os.replace = _replace
sys.argv = [betik, dist, "--monolith"]  # D4.32: tek-parca yalniz acik bayrakla
runpy.run_path(betik, run_name="__main__")
"""


def _monolith_yerine_oturmadan_kos(tmp_path: Path, dist: Path, cikti: Path):
    sarmal = tmp_path / "bayat_sarmal.py"
    sarmal.write_text(_BAYAT_SARMAL, encoding="utf-8")
    env = {**os.environ, "PYTHONIOENCODING": "utf-8", "PEMF_PKG_OUT": str(cikti)}
    return subprocess.run(
        [sys.executable, str(sarmal), str(BETIK), str(dist)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
    )


def _eski_builde_cevir(base_zip: Path) -> None:
    """base.zip'i "eski build" hâline getir: exe'nin içeriği farklı."""
    ham = {}
    with zipfile.ZipFile(base_zip) as z:
        for n in z.namelist():
            ham[n] = z.read(n)
    ham["PEMF_Backend/PEMF_Backend.exe"] = b"EXE-v0-ESKI"
    with zipfile.ZipFile(base_zip, "w", zipfile.ZIP_STORED, allowZip64=True) as z:
        for n in sorted(ham):
            z.writestr(n, ham[n])


def test_KRITIK_BAYAT_base_zip_BETIGIN_dogrulamasini_DUSURUR(tmp_path, ortam):
    """Asıl senaryonun modeli: diskte eski bir build'in base.zip'i kalmış (exe farklı) ve bu koşunun monolith'i yerine
    oturmamış. BETİĞİN kendi `[FAIL] base.zip == app+deps` satırı, farklı dosyanın adı ve çıkış 1 beklenir."""
    dist, cikti = ortam
    assert _calistir(dist, "--monolith", cikti=cikti).returncode == 0
    _eski_builde_cevir(cikti / "base.zip")
    r = _monolith_yerine_oturmadan_kos(tmp_path, dist, cikti)
    assert r.returncode == 1, f"bayat base.zip ile betik GECTI (rc={r.returncode})\n{r.stdout[-1500:]}{r.stderr[-800:]}"
    assert "[FAIL] base.zip == app+deps" in r.stdout and "VALIDATION: FAIL" in r.stdout, r.stdout[-1500:]
    assert "ICERIGI FARKLI" in r.stdout and "PEMF_Backend/PEMF_Backend.exe" in r.stdout, (
        "fark raporu bayat dosyayi ADLANDIRMIYOR\n" + r.stdout[-1500:]
    )


def _ad_degistir(base_zip: Path) -> None:
    """base.zip'i "eski build" hâline getir: İÇERİK aynı, bir dosyanın ADI farklı (eski build'de başka adla duruyordu)."""
    ham = {}
    with zipfile.ZipFile(base_zip) as z:
        for n in z.namelist():
            ham[n] = z.read(n)
    ham["PEMF_Backend/_internal/torch/lib_eski.dll"] = ham.pop("PEMF_Backend/_internal/torch/lib.dll")
    with zipfile.ZipFile(base_zip, "w", zipfile.ZIP_STORED, allowZip64=True) as z:
        for n in sorted(ham):
            z.writestr(n, ham[n])


def test_KRITIK_BAYAT_base_zip_AD_farki_BETIGIN_dogrulamasini_DUSURUR(tmp_path, ortam):
    """4A-3.5 (A3 incelemesi): `_monolith_esit`in AD kolu — içerik (CRC çoklu kümesi) aynı, ad listesi farklı bayat base.zip.
    Karşılaştırma yalnız CRC değerlerine inerse (adlar yok sayılırsa) eski testler yeşil kalıyordu."""
    dist, cikti = ortam
    assert _calistir(dist, "--monolith", cikti=cikti).returncode == 0
    _ad_degistir(cikti / "base.zip")
    r = _monolith_yerine_oturmadan_kos(tmp_path, dist, cikti)
    assert r.returncode == 1, f"ad farkli bayat base.zip ile betik GECTI (rc={r.returncode})\n{r.stdout[-1500:]}"
    assert "[FAIL] base.zip == app+deps" in r.stdout and "VALIDATION: FAIL" in r.stdout, r.stdout[-1500:]
    assert "yalniz katmanlarda" in r.stdout and "PEMF_Backend/_internal/torch/lib.dll" in r.stdout, r.stdout[-1500:]
    assert "yalniz base.zip'te" in r.stdout and "lib_eski.dll" in r.stdout, r.stdout[-1500:]


def test_KRITIK_BOZUK_bayat_base_zip_karsilastirilamazsa_FAIL(tmp_path, ortam):
    """4A-3.5 (A3 incelemesi): `_monolith_esit`in fail-closed kolu — diskte kalan bayat base.zip BOZUK (açılamıyor) →
    karşılaştırma yapılamadı → FAIL. Kol `return True`ya dönerse eski testler yeşil kalıyordu."""
    dist, cikti = ortam
    assert _calistir(dist, "--monolith", cikti=cikti).returncode == 0
    (cikti / "base.zip").write_bytes(b"PK\x03\x04 bozuk - yarim kalmis eski indirme")
    r = _monolith_yerine_oturmadan_kos(tmp_path, dist, cikti)
    assert r.returncode == 1, f"BOZUK bayat base.zip ile betik GECTI (rc={r.returncode})\n{r.stdout[-1500:]}"
    assert "monolith karsilastirmasi yapilamadi" in r.stdout, r.stdout[-1500:]
    assert "[FAIL] base.zip == app+deps" in r.stdout and "VALIDATION: FAIL" in r.stdout, r.stdout[-1500:]


def test_KARSIT_KANIT_ayni_sarmal_TAZE_base_zip_ile_GECER(tmp_path, ortam):
    """Ölçücü kör değil: aynı sarmalayıcı (monolith yerine oturmaz) diskteki TAZE base.zip ile [OK] ve çıkış 0 verir."""
    dist, cikti = ortam
    assert _calistir(dist, "--monolith", cikti=cikti).returncode == 0
    r = _monolith_yerine_oturmadan_kos(tmp_path, dist, cikti)
    assert r.returncode == 0 and "[OK] base.zip == app+deps" in r.stdout, r.stdout[-1500:] + r.stderr[-800:]


def test_no_monolith_BAYAT_dosyayi_SILER(ortam):
    """Monolitsiz koşuda (D4.32'den beri VARSAYILAN; `--no-monolith` geriye uyum) diskte bayat base.zip KALMAMALI — yayın
    adımında yanlışlıkla yüklenirse eski client'lara bayat backend giderdi."""
    dist, cikti = ortam
    for bayrak in ((), ("--no-monolith",)):
        assert _calistir(dist, "--monolith", cikti=cikti).returncode == 0
        assert (cikti / "base.zip").exists()
        r = _calistir(dist, *bayrak, cikti=cikti)
        assert r.returncode == 0, r.stdout[-1500:]
        assert not (cikti / "base.zip").exists(), f"bayat base.zip diskte birakildi (bayrak={bayrak})"


# ── mevcut kapılar korunuyor mu (regresyon) ──────────────────────────────────


def test_ai_models_HARIC_kalir(ortam):
    """⚠️ 2026-08-10: TEK İSTİSNA `inference_cat_organ` (çekirdeğe alınan ortak model). Geri
    kalan ~2,1 GB'lık model ağacı hâlâ HARİÇ — profil zip'lerinde gelir. İstisnanın genişlemediği
    ayrıca `test_DIGER_ai_models_HALA_HARIC` ile kilitli."""
    dist, cikti = ortam
    assert _calistir(dist, cikti=cikti).returncode == 0
    hepsi = set(_crc(cikti / "base-app.zip")) | set(_crc(cikti / "base-deps.zip"))  # D4.32: paket = iki katman
    sizan = [n for n in hepsi if "/_internal/ai_models/" in n and "inference_cat_organ" not in n]
    assert not sizan, f"ai_models pakete girdi: {sizan[:5]}"


def test_katmanlar_KESISMIYOR(ortam):
    dist, cikti = ortam
    assert _calistir(dist, cikti=cikti).returncode == 0
    ortak = set(_crc(cikti / "base-app.zip")) & set(_crc(cikti / "base-deps.zip"))
    assert ortak <= {"PEMF_Backend/_app_roots.json"}, f"katmanlar kesisiyor: {ortak}"


def test_exe_APP_katmaninda_torch_DEPSte(ortam):
    dist, cikti = ortam
    assert _calistir(dist, cikti=cikti).returncode == 0
    app = set(_crc(cikti / "base-app.zip"))
    deps = set(_crc(cikti / "base-deps.zip"))
    assert "PEMF_Backend/PEMF_Backend.exe" in app
    assert any(n.startswith("PEMF_Backend/_internal/torch/") for n in deps)


def test_KRITIK_VERSION_dosyasi_APP_katmaninda(ortam):
    """SÜRÜM DOSYASI APP'E AİT (2026-08-09 denetimi, Tier 3 tatbikatı buldu).

    `_internal/VERSION` app kökleri arasında DEĞİLDİ → deps'e düşüyordu. Sıradan bir yayın
    yalnız app katmanını yeniler (~71 MB), deps'e (1,19 GB) yılda birkaç kez dokunulur. Yani
    sürüm dosyası aylarca TAZELENMİYORDU. Launcher'ın `install::kurulu_surum()`u tam bu dosyayı
    okur ve GERİ ÇAĞIRMA (`min_supported_version`) ona bakar → düzeltilmiş bir cihaz "destek
    dışı" sanılıp zorla güncellenebilir, ya da bozuk bir cihaz geri çağırma kapsamı dışında
    kalabilir. İkizi: launcher/core/tests/upgrade_drill.rs
    """
    dist, cikti = ortam
    (dist / "_internal" / "VERSION").write_text("1.9.5", encoding="utf-8")
    assert _calistir(dist, cikti=cikti).returncode == 0
    app = set(_crc(cikti / "base-app.zip"))
    deps = set(_crc(cikti / "base-deps.zip"))
    assert "PEMF_Backend/_internal/VERSION" in app, (
        "VERSION app katmaninda DEGIL — siradan yayinda surum tazelenmez, geri cagirma yanilir"
    )
    assert "PEMF_Backend/_internal/VERSION" not in deps, "VERSION iki katmanda birden"


def test_KRITIK_frontend_version_APP_katmaninda(ortam):
    """VERSION'ın İKİZİ — aynı arıza, aynı yöntemle 2026-09-05'te ölçüldü.

    Yayın öncesi `base-deps.zip` (1,49 GB) yeni sha aldı ama BOYUTU eskisiyle birebir aynıydı.
    Uzak zip'in merkezi dizini HTTP Range ile okunup karşılaştırıldı: **7021 girdinin 7020'si
    bayt-bayt aynı**, farklı olan TEK dosya `_internal/frontend_version.json` (153 bayt).

    `sync_versions.ps1` bu dosyayı `versions.json → frontendOta`dan HER yayında yazar. DEPS
    katmanında kaldığı sürece frontendOta'nın her değişimi 1,49 GB'lık katmanı "bayat" gösterir
    ve HER KLİNİK HER YAYINDA 1,49 GB indirir — katmanlı paketin varlık sebebi tam olarak budur.
    (VERSION 2026-08-09'da, cloud_mqtt_provision.json 2026-08-19'da, deploy/*.env 2026-08-22'de
    aynı sebeple taşınmıştı; bu dördüncüsü.)
    """
    dist, cikti = ortam
    (dist / "_internal" / "frontend_version.json").write_text('{"version": "1.4.2"}', encoding="utf-8")
    assert _calistir(dist, cikti=cikti).returncode == 0
    app = set(_crc(cikti / "base-app.zip"))
    deps = set(_crc(cikti / "base-deps.zip"))
    yol = "PEMF_Backend/_internal/frontend_version.json"
    assert yol in app, (
        "frontend_version.json app katmaninda DEGIL — her frontendOta degisimi kliniklere 1,49 GB indirtir"
    )
    assert yol not in deps, "frontend_version.json iki katmanda birden"


def test_KRITIK_SURUM_ZINCIRINDEKI_HER_dosya_APP_kokunde():
    """GENEL KURAL: kurulu sürümü BELİRLEYEN her paket dosyası APP katmanındadır.

    Tek tek dosya saymak bu arızayı dört kez kaçırdı; kural kaynağa bağlanıyor:
    `apps/backend/utils/path_utils.get_app_version()` sürümü hangi paket dosyalarından okuyorsa, `make_base_zip`
    onların HEPSİNİ app kökü saymalıdır. Biri deps'e düşerse ya sürüm aylarca tazelenmez (geri
    çağırma yanlış sürüme bakar) ya da her yayın 1,49 GB'lık katmanı bayatlatır.

    ⚠️ Çıpa AST'ye pinli: ham metinde `packaged_resource_path("...")` aramak yorumları ve
    başka fonksiyonlardaki çağrıları da yakalardı.
    """
    agac = ast.parse((GUII / "apps" / "backend" / "utils" / "path_utils.py").read_text(encoding="utf-8"))
    govde = next(
        (d for d in ast.walk(agac) if isinstance(d, ast.FunctionDef) and d.name == "get_app_version"),
        None,
    )
    assert govde is not None, "get_app_version bulunamadi — surum zinciri tasinmis, kapi guncellenmeli"

    # C0 (PLAN-C §b C0-2): çalışma anı okuyucusu paket içi yolu TEK tablodan (`utils/paket_yollari`) adla verir → ad DEĞERİNE çözülür.
    from utils import paket_yollari

    def _deger(arg):
        if isinstance(arg, ast.Constant) and isinstance(arg.value, str):
            return arg.value
        if isinstance(arg, ast.Name) and isinstance(getattr(paket_yollari, arg.id, None), str):
            return getattr(paket_yollari, arg.id)
        return None

    beklenen = {
        _deger(c.args[0])
        for c in ast.walk(govde)
        if isinstance(c, ast.Call)
        and getattr(c.func, "id", None) == "packaged_resource_path"
        and c.args
        and _deger(c.args[0]) is not None
    }
    assert beklenen, "surum zinciri hicbir paket dosyasi okumuyor — kapi bos kalirdi"

    kaynak = ast.parse((GUII / "tools" / "build" / "make_base_zip.py").read_text(encoding="utf-8"))
    kokler: set[str] = set()
    for dugum in ast.walk(kaynak):
        if isinstance(dugum, ast.Assign) and any(
            isinstance(h, ast.Name) and h.id == "APP_ROOTS" for h in dugum.targets
        ):
            for liste in ast.walk(dugum.value):
                if isinstance(liste, ast.List):
                    kokler |= {e.value for e in liste.elts if isinstance(e, ast.Constant) and isinstance(e.value, str)}
    assert kokler, "APP_ROOTS listesi AST'den okunamadi — bicim degismis, kapi guncellenmeli"

    eksik = sorted(ad for ad in beklenen if f"PEMF_Backend/_internal/{ad}" not in kokler)
    assert not eksik, (
        f"surum zincirindeki {eksik} APP_ROOTS'ta yok -> deps katmanina duser: "
        "ya surum bayatlar (geri cagirma yanilir) ya da her yayin kliniklere 1,49 GB indirtir"
    )


def test_KRITIK_korumasiz_py_PAKETLEMEYI_DURDURUR(ortam):
    """⚠️ Kod koruması kapısı — kaldırılmamalı (sahip ilkesi: ai_hub daima .pyd)."""
    dist, cikti = ortam
    (dist / "_internal" / "ai_hub" / "gizli_model.py").write_text("# duz kaynak")
    r = _calistir(dist, cikti=cikti)
    assert r.returncode == 1, "korumasiz .py ile paketleme gecti"
    assert "KORUMASIZ" in r.stdout


def test_belirlenimci_zip_ayni_sha(ortam):
    """İki ardışık koşu BİREBİR aynı sha üretmeli (katmanlı paketin kazancı buna bağlı)."""
    dist, cikti = ortam
    r1 = _calistir(dist, cikti=cikti)
    ilk = (cikti / "base-deps.zip").read_bytes()
    r2 = _calistir(dist, cikti=cikti)
    assert r1.returncode == r2.returncode == 0
    assert (cikti / "base-deps.zip").read_bytes() == ilk, "zip belirlenimci degil"


# ── ÇEKİRDEK ORTAK MODEL (2026-08-10, sahip kararı) ──────────────────────────
# `inference_cat_organ` (3 ONNX, ~200 MB) AI Pro'nun ORGAN LOKALİZASYONUNU çalıştırır ve
# `home.zip` içindeydi. Bu yüzden "Veteriner" profili "Ev Sahibi"ne BAĞIMLIYDI: yalnız veteriner
# kurmak isteyen kullanıcı gereksiz ~503 MB indirmek zorundaydı. Ortak model çekirdeğe alındı →
# profiller arası bağımlılık TAMAMEN kalktı.


def test_KRITIK_cekirdek_model_cat_organ_PAKETTE(ortam):
    dist, cikti = ortam
    assert _calistir(dist, cikti=cikti).returncode == 0
    hepsi = set(_crc(cikti / "base-app.zip")) | set(_crc(cikti / "base-deps.zip"))  # D4.32: paket = iki katman
    assert any("inference_cat_organ" in n for n in hepsi), (
        "cekirdek ortak model pakete GIRMEDI — vet-only kurulumda AI Pro organ lokalizasyonu "
        "sessizce calismaz ve profil bagimliligini kaldirmak ANLAMSIZ olur"
    )


def test_KRITIK_cekirdek_model_DEPS_katmaninda(ortam):
    """App katmanı HER sürümde iner (~71 MB). 200 MB'lık modeli oraya koymak sıradan bir yayını
    271 MB'a çıkarırdı — katmanlı paketin bütün kazancı giderdi. Modeller seyrek değişir."""
    dist, cikti = ortam
    assert _calistir(dist, cikti=cikti).returncode == 0
    app = set(_crc(cikti / "base-app.zip"))
    deps = set(_crc(cikti / "base-deps.zip"))
    assert not any("inference_cat_organ" in n for n in app), (
        "cekirdek model APP katmaninda — her siradan yayin 200 MB sisirdi"
    )
    assert any("inference_cat_organ" in n for n in deps), "cekirdek model DEPS katmaninda degil"


def test_DIGER_ai_models_HALA_HARIC(ortam):
    """İstisna YALNIZ ortak modeldir. Genişlerse 2,1 GB'lık model ağacı çekirdeğe sızar."""
    dist, cikti = ortam
    assert _calistir(dist, cikti=cikti).returncode == 0
    hepsi = set(_crc(cikti / "base-app.zip")) | set(_crc(cikti / "base-deps.zip"))  # D4.32: paket = iki katman
    sizan = [n for n in hepsi if "/_internal/ai_models/" in n and "inference_cat_organ" not in n]
    assert not sizan, f"ai_models istisnasi GENISLEMIS: {sizan[:5]}"


def _sha(yol: Path) -> str:
    import hashlib

    return hashlib.sha256(yol.read_bytes()).hexdigest()


def test_KRITIK_L10_katman_seti_kimligi_IKI_katmanin_shasini_tasir_ve_basarisiz_kosu_DEGISTIRMEZ(ortam):
    """LN L10 (ortak build kimliği · D4B-İNCELEME §9 #7): başarılı koşu iki katman yerleşip doğrulandıktan SONRA `base-katman-seti.json`'a
    İKİSİNİN sha'sını yazar — `make_manifest` karma seti (yeni app + eski deps) bununla tanır. Kimlik katmanların İÇİNDE DEĞİL (deps sha'sı
    belirlenimci kalır). Başarısız koşu (bozuk iç-zip) kimliği DEĞİŞTİRMEZ: eski zip'lerle tutarlı kalır."""
    import json

    dist, cikti = ortam
    assert _calistir(dist, cikti=cikti).returncode == 0
    seti = json.loads((cikti / "base-katman-seti.json").read_text(encoding="utf-8"))
    assert seti["app"]["sha256"] == _sha(cikti / "base-app.zip"), "kimlik app sha'sini tasimiyor"
    assert seti["deps"]["sha256"] == _sha(cikti / "base-deps.zip"), "kimlik deps sha'sini tasimiyor"
    for ad in ("base-app.zip", "base-deps.zip"):
        with zipfile.ZipFile(cikti / ad) as z:
            assert not any("katman-seti" in n or "build_id" in n.lower() for n in z.namelist()), (
                f"kimlik {ad} ICINE yazilmis"
            )
    once = (cikti / "base-katman-seti.json").read_bytes()
    (dist / "_internal" / "base_library.zip").write_bytes(b"NOT-A-ZIP")  # determinist patlama (yandaki testin aparati)
    assert _calistir(dist, cikti=cikti).returncode != 0
    assert (cikti / "base-katman-seti.json").read_bytes() == once, "basarisiz kosu kimligi degistirdi"
    assert not (cikti / "base-katman-seti.json.tmp").exists()


def test_KRITIK_yarim_kalan_yazim_ONCEKI_zipi_BOZMAZ(ortam):
    """DENETİM 2026-08-17 (bulgu 15'in yan bulgusu): yarım kalan yazım ÖNCEKİ geçerli zip'i bozmamalı.

    Hedef eskiden doğrudan `'w'` ile açılıp KIRPILIYORDU. Yazım ortasında bir hata olursa
    `zipfile`ın `__exit__`i merkezi dizini YAZDIĞI için diskte "GEÇERLİ ama EKSİK" bir arşiv
    kalıyordu (ölçüldü: `testzip()` → None). `tools/release/make_manifest.py` böyle bir dosyayı yalnızca
    `[UYARI]` ile geçip **sha'sını mühürler ve EXIT=0** verir → taze kurulum açılma aşamasında düşer.
    Daha ağır varyantı: kırpılan dosya `base-app.zip` olursa zarar ölü `base` kanalında değil
    **canlı `layers` kanalındadır**.

    ⚠️ SERT-KİLL TAKLİDİ YOK (bu ortamda güvenilir değil). Bunun yerine DETERMİNİST bir patlama:
    `_ic_zip_belirlenimci` bozuk bir iç-zip'te `BadZipFile` atar ve `base_library.zip` adı
    `_IC_ZIPLER` kümesinde olduğu için hata tam **deps** yazımının ortasında oluşur.
    """
    dist, cikti = ortam
    assert _calistir(dist, "--monolith", cikti=cikti).returncode == 0, "on-kosul: ilk kosu basarili olmali"
    saglam = {ad: (cikti / ad).read_bytes() for ad in ("base-app.zip", "base-deps.zip", "base.zip")}

    # PyInstaller iç-zip'i taklidi ama BOZUK → `_ic_zip_belirlenimci` `BadZipFile` atar.
    # ⚠️ ÖLÇÜLDÜ: bu dosya `_internal/` kökünde olduğu için **APP** katmanına düşüyor, yani kaza
    # `base-app.zip` yazımının ortasında oluyor. Bu, bulgunun raporda "daha ağır varyant" denen
    # yüzüdür: zarar ölü `base` kanalında değil, **canlı `layers` kanalındadır**.
    (dist / "_internal" / "base_library.zip").write_bytes(b"NOT-A-ZIP")

    r = _calistir(dist, "--monolith", cikti=cikti)

    assert r.returncode != 0, "bozuk ic-zip ile kosu BASARILI dondu (patlama beklenmisti)"
    assert "BadZipFile" in r.stdout + r.stderr, (
        f"beklenen determinist patlama olusmadi (kaza baska bir nedenle): {(r.stdout + r.stderr)[-400:]}"
    )
    assert "base-app.zip  :" not in r.stdout, (
        f"app yazimi TAMAMLANMIS → kaza yazim ortasinda degil, test anlamsiz: {r.stdout[-400:]}"
    )

    for ad, beklenen in saglam.items():
        assert (cikti / ad).read_bytes() == beklenen, (
            f"onceki GECERLI {ad} EZILDI → make_manifest bu eksik arsivin sha'sini MUHURLER ve "
            "EXIT=0 verir; taze kurulum acilma asamasinda duser (yeniden indirme telafi etmez, "
            "cunku paket onbellekte ve sha UYUSUR)"
        )
        with zipfile.ZipFile(cikti / ad) as z:
            assert z.testzip() is None, f"{ad} bozuk"

    # Başarısız koşudan HİÇBİR artık kalmamalı (`finally` temizliği).
    # LN L10: `base-katman-seti.json` İLK (başarılı) koşunun meşru çıktısıdır (iki katmanın ortak kimliği) — artık değil; başarısız
    # koşu onu da DEĞİŞTİRMEDİ (eski zip'lerle tutarlı) — `test_KRITIK_L10_katman_seti_…` ayrıca ölçer.
    assert sorted(x.name for x in cikti.iterdir()) == [
        "base-app.zip",
        "base-deps.zip",
        "base-katman-seti.json",
        "base.zip",
    ], f"cikti dizininde artik dosya kaldi: {sorted(x.name for x in cikti.iterdir())}"


def test_gecici_ad_YAYIN_JOKERINE_gorunmez():
    """Geçici dosya adı `.zip` ile BİTMEMELİ — `gh release upload ... *.zip` onu YAYINA sokardı.

    ⚠️ BU KİLİT NEDEN AYRI BİR TESTTE: yukarıdaki testte geçici adı gözlemlemek İMKÂNSIZ, çünkü
    `_yaz`ın `finally`si dosyayı her hâlükârda siliyor. İlk yazımda oradaki "tarayıcıya görünmez"
    assert'i BOŞTU — geçici adı `.new.zip` yapan bir mutasyon o testten SESSİZCE geçti (ölçüldü).
    Artık kalmış bir geçici dosya YALNIZ süreç SERT ÖLDÜRÜLÜRSE oluşur — yani bulgu 15'in bizzat
    tarif ettiği senaryoda. O yüzden kilit gerekli, ama davranışı doğru yerden ölçmek şart.

    ⚠️ METİN ARAMASI DEĞİL: adlandırma ifadesi `ast` ile BULUNUP GERÇEKTEN DEĞERLENDİRİLİYOR.
    Yorum/docstring `ast`te düğüm olarak görünmediği için "doğru deseni anlatan bir yorum yazarak"
    geçilemez (bu depoda yorumla kandırılan kapı hatası dört kez oldu)."""
    import ast

    agac = ast.parse(BETIK.read_text(encoding="utf-8"))
    fn = next(n for n in ast.walk(agac) if isinstance(n, ast.FunctionDef) and n.name == "_yaz")
    atama = next(n for n in fn.body if isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "") == "gecici")
    ad = eval(  # noqa: S307 — ifade `_yaz` gövdesinden AST ile alındı, dış girdi değil
        compile(ast.Expression(atama.value), "<gecici>", "eval"),
        {"str": str, "os": os},
        {"out": os.path.join("C:", "paket", "base-app.zip")},
    )

    assert not str(ad).endswith(".zip"), (
        f"gecici dosya adi '.zip' ile bitiyor ({ad!r}) → sert-kill sonrasi kalan YARIM dosya "
        "`gh release upload ... *.zip` joker'iyle YAYINA girer"
    )
    assert "base-app.zip" != os.path.basename(str(ad)), "gecici ad hedefle AYNI (atomiklik yok)"
