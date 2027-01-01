# Author: mertaygn, cglrgrkn
"""pytest ortak ayarı (kök `conftest.py` yükler) — izole temp app_data, ağ / donanım / kasa yalıtımı, ortak fikstürler."""

import atexit
import os
import shutil
import sys
import tempfile
import threading
import time
from pathlib import Path

import pytest

from pemf_testkit import run_conditions

run_conditions.geciciyi_kur()
run_conditions.saati_kur()  # ürün ve testler içe aktarılmadan ÖNCE; yalnız TESTKIT_CLOCK verildiyse

# Import yolları (depo kökü, `backend/server/src/pemf_backend`, testkit, araç dizinleri) burada DEĞİL: pyproject `pythonpath` (C7).


# ⚠️ H-11.1 · 1-H §8 #10 (1-H incelemesi) — TestClient OLAY DÖNGÜSÜ Windows'ta SELECTOR (merkezi). TestClient her
# istekte AYRI bir iş parçacığında YENİ bir asyncio döngüsü açıp kapatır; gömülü CPython 3.10.2'nin Proactor döngüsünde
# bu desen bekleyen G/Ç'li `Overlapped` nesnesini GC'de serbest bırakır → "Windows fatal exception: access violation"
# (rc 139, özet satırı YOK). 1-C bunu yalnız `ai_pro_rig.istemci()`'de kapatmıştı; 1-H kapanışında tam süit
# `test_ai_log_delete_scope`'ta yine çöktü (`ai_pro_rig` dışında TestClient kuran 121 dosya Proactor'daydı). Ürün
# etkilenmez: uvicorn tek, uzun ömürlü döngü; backend Proactor'a özgü asyncio API'si (alt süreç, boru, `sock_connect`,
# `open_connection`, `start_server`) kullanmaz — `git grep` 0. Açıkça `backend_options` / başka `backend` veren test
# kendi seçimini korur. Kapı: tools/ci/tests/test_testclient_selector_loop_H111.py
if sys.platform == "win32":
    import asyncio as _asyncio

    from starlette import testclient as _starlette_tc

    _ORJ_TESTCLIENT_INIT = _starlette_tc.TestClient.__init__

    def _testclient_selector_init(self, *args, **kwargs):
        if kwargs.get("backend", "asyncio") == "asyncio":
            secenek = dict(kwargs.get("backend_options") or {})
            secenek.setdefault("loop_factory", _asyncio.SelectorEventLoop)
            kwargs["backend_options"] = secenek
        _ORJ_TESTCLIENT_INIT(self, *args, **kwargs)

    _starlette_tc.TestClient.__init__ = _testclient_selector_init


# TS (Y847): her xdist işçisi torch'u makinenin BÜTÜN çekirdekleriyle açar; dolu makinede birbirini bekleyen iş parçacıkları çekirdeği boşa döndürür ve
# 1 saniyelik ısı haritası testi 4 dakika sürüyordu (koşu 53062189936). Çekirdekler işçilere bölünür (torch yüklenmeden ÖNCE).
if _isci_sayisi := int(os.environ.get("PYTEST_XDIST_WORKER_COUNT", "0")):
    os.environ.setdefault("OMP_NUM_THREADS", str(max(1, (os.cpu_count() or 1) // _isci_sayisi)))


# ─────────────────────────────────────────────────────────────────────────────
# TOPLAMA-ZAMANI KORUMASI (fixture'lardan ÖNCE — MODÜL SEVİYESİNDE ÇALIŞIR)
# ─────────────────────────────────────────────────────────────────────────────
# ⚠️ DENETİM 2026-08-15: aşağıdaki `_gercek_kurulumu_koru` fixture'ı YETMİYOR, çünkü pytest
# test modüllerini TOPLAMA sırasında import eder ve bu, hiçbir fixture çalışmadan ÖNCE olur.
# Bazı test modülleri modül seviyesinde üretim modülü import ediyor; zincir şuraya varıyor:
#     backend/server/tests/test_patient_encryption.py (import)   [2026-08-15 ölçümü; D0Ö.01'den beri bu dosya
#       toplamada import ETMİYOR — aynı zincir ör. firmware/tests/test_esp_ack_roundtrip.py'nin modül düzeyi
#       `pemf_backend.api.api_server` import'u → `pemf_backend.database.patient_database` üzerinden sürer]
#       → backend/server/src/pemf_backend/database/patient_database.py  (modül seviyesi)
#         → backend/server/src/pemf_backend/config.py:346      (modül seviyesi SINGLETON)
#           → Config.__init__ → _get_or_create_key → secrets_manager.get_secret
# Yani PUAN: sadece `import` etmek bile GERÇEK `%APPDATA%\PEMF_GUI` içinde bir şifreleme
# anahtarı (`pemf_secrets.json`) ÜRETİP DİSKE YAZIYORDU. Anahtar orada belirince canlı
# (düz-metin) klinik veritabanı bir sonraki açılışta göçe girer, `.plain.bak` artığı bırakır
# ve "file is not a database" ile açılamaz hale gelir — yani süit, kurulu bir makinede HASTA
# VERİSİNE dokunuyordu. Ölçüldü: fixture düzeltmesinden SONRA bile 7 test sızdırıyordu.
#
# ÇÖZÜM: izolasyonu süreç başına, conftest IMPORT EDİLİRKEN kur. conftest her zaman test
# modüllerinden ÖNCE import edilir → import yan etkileri de yakalanır. Test başına izolasyon
# (aşağıdaki fixture) bunun ÜSTÜNE biner; bu yalnızca taban güvenliktir.
# (Regresyonu `test_data_dir_isolation.py` kilitliyor.)
_OTURUM_IZOLE = Path(tempfile.mkdtemp(prefix="pemf_test_veri_"))
(_OTURUM_IZOLE / "PEMF_GUI").mkdir(parents=True, exist_ok=True)
# ⚠️ D0Ö.05 (B-10.51): ezilmeden ÖNCEKİ gerçek değer saklanır — `test_data_dir_isolation.py`
# "gerçek kök" sentinelini BURADAN türetir. Test modülü toplanırken APPDATA ZATEN ezilmiştir;
# oradan okunan değer oturum temp kökünü gösterir ve sentinel gerçek hasta dizinini GÖRMEZ.
# ⚠️ Y312 (PX, paralel süit): xdist işçisi ortamı DENETLEYİCİDEN miras alır ve denetleyicinin bu conftest'i APPDATA'yı ZATEN ezmiştir →
# işçide `os.environ["APPDATA"]` başka bir oturumun temp kökü olurdu (ölçüldü: sentinel `p8at\pemf_test_veri_*`i izledi). Ezilmeden
# önceki değer ortam değişkeniyle taşınır: ilk içe aktaran süreç yazar, işçiler (ve alt süreçler) okur.
_ORIJINAL_APPDATA = os.environ.setdefault("PEMF_TEST_ORIJINAL_APPDATA", os.environ.get("APPDATA") or "") or None
# TS (Y847): alt süreçteki Python çıktısını makinenin kod sayfasıyla (cp1254, cp1252) yazmasın; test onu utf-8 okur, GitHub'da da böyledir (tests.yml).
os.environ.setdefault("PYTHONIOENCODING", "utf-8")
os.environ["PEMF_DATA_DIR"] = str(_OTURUM_IZOLE)
os.environ["APPDATA"] = str(_OTURUM_IZOLE)
# ⚠️ DENETİM 2026-08-28 #02: `device_registry_secret` artık VERİ KÖKÜNÜN DIŞINDA, makine
# kapsamlı bir dosyada tutuluyor (`backend/server/src/pemf_backend/security/secrets_manager._cihaz_kimlik_deposu`). O yol
# `PEMF_DATA_DIR`e BAKMAZ → yukarıdaki izolasyon onu KAPSAMAZ. ÖLÇÜLDÜ: süit, gerçek
# `C:\ProgramData\PEMF_System\device_identity.json` dosyasına TEST SIRRI yazdı ve
# oradaki değer klinik cihazınkinden FARKLIYDI. Sonucu sinsi: veri kökü bir gün
# yenilendiğinde o yanlış sır kullanılır ve düzeltilen `secret_mismatch` arızası GERİ GELİR.
# (Aynı sınıf: `test_data_dir_isolation.py`nin kilitlediği eski sızıntı.)
os.environ["PEMF_DEVICE_IDENTITY_DIR"] = str(_OTURUM_IZOLE / "makine_kimligi")


# T9-145 (istem 133 T9b · R243 D:G2a): oturum kökü SİLİNMİYORDU — her süreç (denetleyici + her xdist işçisi) bir
# `pemf_test_veri_*` bırakıyor, tam süitler birikiyordu (T9b: 131 klasör). Oturum sonunda (+ atexit: oturum açılmadan düşen
# süreç / sessionfinish'te tutamacı açık kalan dosya için ikinci deneme) kendi kökünü siler. Yalnız `pemf_test_veri_` önekli
# kendi köküne: değer bir gün başka yola dönerse (ör. gerçek veri kökü) hiçbir şey silinmez. Kapı: `%TEMP%` `pemf_test_veri_*`
# sayısı koşu SONRASI = ÖNCESİ — tools/ci/tests/test_T9145_login_isolated_root_cleaned.py (tek süreç + xdist).
# DS-20: bir dosyayı o anda virüs tarayıcısı ya da kapanan bir alt süreç tutuyorsa tek deneme klasörü bırakıyordu → birkaç kez denenir.
def _oturum_izole_sil(deneme: int = 5, bekle=time.sleep) -> None:
    kok = _OTURUM_IZOLE
    if not kok.name.startswith("pemf_test_veri_"):
        return
    for i in range(deneme):
        shutil.rmtree(kok, ignore_errors=True)
        if not kok.exists():
            return
        if i + 1 < deneme:
            bekle(0.1 * (i + 1))


atexit.register(_oturum_izole_sil)


@pytest.hookimpl(trylast=True)
def pytest_sessionfinish(session, exitstatus):
    _oturum_izole_sil()


# Scratch CPN warmup thread'i testte ASLA başlamasın (CI ölçümü 2026-08-26, exit 134:
# daemon thread + interpreter kapanışı yarışı — app.py'de find_spec ön-kontrolü de var,
# bu satır çift emniyet + testlerin startup davranışını deterministik kılar).
os.environ.setdefault("PEMF_SCRATCH_WARMUP", "0")
# ⚠️ D0Ö.10 (B-10.105) — aynı sınıf: `ai-warmup` daemon'ı (ses hattı + torch importu) test bitince
# yaşayıp SONRAKİ testlerle yarışıyordu (A9). Isıtmayı sınayan testler bayrağı kendileri siler/verir.
# ZORLA (setdefault DEĞİL): dış kabuk/CI `PEMF_AI_WARMUP=1` verse de süit ısıtmasız koşar (D0Ö.11 deseni).
os.environ["PEMF_AI_WARMUP"] = "0"

# ⚠️ D0Ö.11 (B-10.222 = DENETIM-12 P1) — `PEMF_SIMULATE` TEST MODÜLLERİNDE DEĞİL, BURADA TEK YERDE.
# 72 test modülü modül gövdesinde yazıyordu (16 `setdefault('1')` + 56 `pop`); değeri TOPLAMA SIRASI
# belirliyordu: tam süitte toplama sonunda YOK, tek dosya koşumunda '1' → aynı test iki ayrı ortamda
# koşuyordu (ürün lifespan'de okuyup hw-sim thread'ini başlatır; o thread `stm='online'` yazar).
# Artık süreç başında TEK normalizasyon: YOK (tam süitin fiilî değeri; dış kabuk/CI '1' ya da ''
# verse de — silinen dolu değer rapor başlığında söylenir). ⚠️ Sanal donanımı ENV İLE İSTEME: lifespan
# hw-sim'i süreç başına BİR KEZ başlatırdı ve o daemon durdurulamaz (D0Ö.10'dan beri conftest arka plan
# başlatıcısını engelliyor). Sim davranışı gereken test döngüyü doğrudan ve sınırlı turla koşturur
# (test_sim_within_truth.py deseni) ya da canlı durumu elle kurar. Toplama sonundaki değer kaydedilir;
# her testten sonra env'de PEMF_SIMULATE ya da canlı `hw-sim` kalırsa o test KIRMIZI (çalışma-anı
# sızıntısı — modül düzeyi taramanın görmediği fixture/test gövdesi yazımları).
# Kapı: backend/server/tests/test_pemf_simulate_one_source.py
_PEMF_SIMULATE_DISARIDAN = os.environ.pop("PEMF_SIMULATE", None)
_PEMF_SIMULATE_TOPLAMA_SONU: list = []
_HW_SIM_BILDIRILDI: list = []


def pytest_collection_finish(session):
    _PEMF_SIMULATE_TOPLAMA_SONU.append(os.environ.get("PEMF_SIMULATE"))


# Y312 (PX): `--dist loadgroup` (paralel Y30) altında işaretsiz testler DOSYA biriminde, `xdist_group("seri")` işaretliler tek işçide —
# düğüm kimliğine dokunmadan (yalnız zamanlayıcının birim seçimi). xdist yoksa kanca hiç çağrılmaz (optionalhook); seri koşuda None.
# Ayrıntı: tools/testkit/src/pemf_testkit/xdist_group.py · Kapı: tools/ci/tests/test_xdist_file_group_Y312.py
@pytest.hookimpl(optionalhook=True, tryfirst=True)
def pytest_xdist_make_scheduler(config, log):
    from pemf_testkit import xdist_group

    return xdist_group.zamanlayici(config, log)


def _test_dosyasi(item) -> str | None:
    return item.nodeid.split("::", 1)[0].replace("\\", "/") if item is not None else None


# Testin açtığı veritabanları izlenir (fikstürlerden ÖNCE); kapanış aşağıdaki teardown kancasında.
@pytest.hookimpl(tryfirst=True)
def pytest_runtest_setup(item):
    from pemf_testkit import open_databases

    open_databases.izle()


# DS-19: gerçek model dosyası bitince model önbellekleri boşalır (işçi 12,2 GB'a çıkıyordu). `trylast`: modül fikstürleri önce kapanır.
@pytest.hookimpl(trylast=True)
def pytest_runtest_teardown(item, nextitem):
    from pemf_testkit import model_memory, open_databases

    open_databases.kapat()  # testin açık bıraktığı veritabanı sonraki testin süre ölçümünde ölmesin
    model_memory.release_after(_test_dosyasi(item), _test_dosyasi(nextitem))
    _drop_empty_catalogue()


# DS-18: `sys.frozen` taklidi sürerken İLK okunan metin kataloğu paket yolunda aranır, bulunamaz ve BOŞ önbelleklenir; taklit bitince de
# boş kalıyor, aynı işçideki sonraki testler "katalogda olmayan anahtar" ile düşüyordu (koşu sırasına bağlı kırmızı).
def _drop_empty_catalogue() -> None:
    ceviri = sys.modules.get("pemf_backend.common.translate")
    if ceviri is not None and ceviri._kataloglar is not None and not all(ceviri._kataloglar.values()):
        ceviri._kataloglar = None


def pytest_addoption(parser):
    from pemf_testkit import ci_part_filter

    ci_part_filter.ekle(parser)


def pytest_ignore_collect(collection_path, config):
    from pemf_testkit import ci_part_filter

    return ci_part_filter.yoksay(collection_path, config)


def pytest_report_header(config):
    if _PEMF_SIMULATE_DISARIDAN:
        return f"UYARI: dis ortamdan PEMF_SIMULATE={_PEMF_SIMULATE_DISARIDAN!r} geldi; conftest SILDI (D0O.11)"
    return None


def pytest_configure(config):
    # A-46 yerel ikizi (2-A inceleme · sahip isteği 2026-10-07): "sqlcipher" nedenli ATLAMA koşuyu KIRMIZI bitirir —
    # CI'daki junit sayacı (D2.07) yerelde koşmuyordu, sqlcipher3'süz ortamda 66 kapı atlanıp koşu YEŞİL bitiyordu.
    # Bilinçli benzetim: PEMF_SQLCIPHER_ATLAMA_SERBEST=1. Kapı: tools/ci/tests/test_sqlcipher_skip_local_gate_A46.py
    from pemf_testkit import sqlcipher_skip_gate

    sqlcipher_skip_gate.kur(config)
    # S-A2.5 (2-C incelemesi · Y123): `*_FIKSTUR_YAZ=1` arayüz fikstürü yenilemesi YALNIZ tamamen yeşil koşuda kalıcı (aksi hâlde
    # geri alınır, koşu kırmızı). Kapı: tools/ci/tests/test_fixture_refresh_only_on_green_run_SA25.py
    from pemf_testkit import fixture_refresh_gate

    fixture_refresh_gate.kur(config)
    # CT1 c (istem 66 · Y324): Y sınıfı (yalnız yayın makinesi eseri) test Y30'da (`PEMF_YAYIN_MAKINESI=1`) ATLARSA KIRMIZI; CI'da
    # gerekçeli atlar (`tools/ci/ci_skipped_ledger.json` + `tools/ci/ci_skipped_gate.py`). Kapı: tools/ci/tests/test_CT1c_ci_skipped_ledger_gate.py
    from pemf_testkit import release_machine_gate

    release_machine_gate.kur(config)
    # CH3 (istem 99 · Y438): CI parçası test kökleri + `--ci-parca-dosyalari` ile toplanır (245 dosya ARGÜMANI pytest'te açılışı ~3,5 dk
    # yapıyordu). Kapı: tools/ci/tests/test_ci_part_filter_CH3.py
    from pemf_testkit import ci_part_filter

    ci_part_filter.kur(config)
    # DY (28-12): 3.11'de kapsam aracı `await request.json()` sonrasını kaçırıyordu (yalnız izleme açıkken etkir).
    # Kapı: tools/ci/tests/test_coverage_sees_lines_after_request_body_py311.py
    from pemf_testkit import coverage_trace_repair

    coverage_trace_repair.kur()
    # TS (Y847): hiçbir şey ölçmeden biten test yeşil sayılmaz. Kapı: tools/ci/tests/test_measured_tests.py
    from pemf_testkit import measured

    measured.kur(config)
    run_conditions.kur(config)  # başka gün / karışık sıra / dolu işlemci; yalnız TESTKIT_* verildiyse
    # Başlık `-q`/`--no-header` altında basılmaz → silme uyarı özetinde de görünsün (her kipte).
    if _PEMF_SIMULATE_DISARIDAN:
        config.issue_config_time_warning(
            pytest.PytestConfigWarning(
                f"dis ortamdan PEMF_SIMULATE={_PEMF_SIMULATE_DISARIDAN!r} geldi; conftest SILDI (D0O.11)"
            ),
            stacklevel=2,
        )


def _canli_hw_sim() -> list:
    """Adı `hw-sim` olan YA DA hedefi ürünün sanal donanım döngüsü olan canlı thread'ler (çıpa ada değil
    GERÇEK çağrıya: döngü başka adla başlatılsa da görünür)."""
    hedef = getattr(sys.modules.get("pemf_backend.api.api_server"), "_hardware_simulation_loop", None)
    return [
        t.name
        for t in threading.enumerate()
        if t.name == "hw-sim" or (hedef is not None and getattr(t, "_target", None) is hedef)
    ]


@pytest.fixture(autouse=True)
def _pemf_simulate_sizmaz():
    # Kurulumda zaten varsa suç BU testin değil: toplama (modül düzeyi yazım) ya da önceki bir kapsamlı
    # fixture bıraktı — ayrı iletiyle bildir (teşhis ilgisiz testin üstüne kalmasın).
    once = os.environ.pop("PEMF_SIMULATE", None)
    if once is not None:
        pytest.fail(f"PEMF_SIMULATE={once!r} bu test BAŞLAMADAN vardı — toplama/önceki bir fixture bıraktı (D0Ö.11)")
    yield
    kalan = os.environ.pop("PEMF_SIMULATE", None)  # sonraki testlere SIZMASIN
    sim = _canli_hw_sim() if not _HW_SIM_BILDIRILDI else []
    if sim:
        _HW_SIM_BILDIRILDI.append(sim)  # daemon durdurulamaz: bir kez bildir, zincirleme kırmızı üretme
    if kalan is not None or sim:
        pytest.fail(f"bu test PEMF_SIMULATE={kalan!r} bıraktı / canlı hw-sim: {sim} — çalışma-anı sızıntısı (D0Ö.11)")


# ⚠️ D0Ö.02 (B-3.6) — GERÇEK KİMLİK KASASI SÜİTTE python-keyring ÜZERİNDEN OKUNMAZ/YAZILMAZ.
# ÖLÇÜLDÜ: tam süit gerçek Windows kasasına 1603 okuma yapıyordu ve sahibin kasasında
# `PEMF_GUI/sqlcipher_key` VAR → gerçek at-rest anahtarı test DB'lerine göçüyor, kopyaları
# %TEMP%'te birikiyor, sonuçlar makinenin kasa durumuna bağlı kalıyordu (B-3.84 bunun kurbanıydı).
# (1) Süreç-geneli arka uç null: env + `set_keyring` birlikte — env TEK BAŞINA YETMEZ, keyring daha
#     önce import edilip arka ucunu seçtiyse env'e bir daha bakmaz. ⚠️ ENV SATIRI TAŞIYICIDIR:
#     conftest YÜKLEMEYEN alt süreçler (ör. test_recovery_reachable'ın `backend_service` koşumu)
#     arka ucu YALNIZ miras aldıkları env'den seçer.
# (2) Gerçek Windows arka ucu SAYAN bir engelle sarılır: bir test kendi arka ucunu kurup kasaya
#     uzanırsa çağrı düşer, `_GERCEK_KASA_CAGRILARI`'na yazılır ve o test kırmızı olur.
# ⚠️ KAPSAM: yalnız python-keyring kanalı. Kasaya `cmdkey` ALT SÜRECİYLE dokunan teardown testleri
#    (test_teardown_authentication.py, test_teardown_system_vault.py — yalnız geçici PEMF_GATE_*
#    kayıtları yazıp siler, kasayı listeler) bu bloğun DIŞINDADIR; açık bulgu (DUZELTME-D0O.md).
# Kapı: tools/ci/tests/test_vault_sandbox.py
os.environ["PYTHON_KEYRING_BACKEND"] = "keyring.backends.null.Keyring"
_GERCEK_KASA_CAGRILARI: list = []
try:
    import keyring as _keyring
    from keyring.backends import null as _keyring_null

    _keyring.set_keyring(_keyring_null.Keyring())
except Exception:  # keyring kurulu değilse ürün de kasaya ulaşamaz
    pass
try:
    from keyring.backends import Windows as _keyring_windows
    from keyring.errors import KeyringError as _KeyringError

    def _gercek_kasa_engeli(ad):
        def _engel(self, *args, **kwargs):
            _GERCEK_KASA_CAGRILARI.append((ad, args[:2]))
            raise _KeyringError(f"TEST SÜİTİ GERÇEK KİMLİK KASASINA UZANDI (engellendi): {ad}{args[:2]!r}")

        return _engel

    for _ad in ("get_password", "set_password", "delete_password", "get_credential"):
        if hasattr(_keyring_windows.WinVaultKeyring, _ad):
            setattr(_keyring_windows.WinVaultKeyring, _ad, _gercek_kasa_engeli(_ad))
except Exception:  # Windows arka ucu yüklenemiyorsa (Windows dışı) sarılacak bir şey yok
    pass


@pytest.fixture(autouse=True)
def _gercek_kasa_kaydedici():
    """D0Ö.02: bu testte gerçek kasaya uzanan (engellenen) çağrı varsa test KIRMIZI olur."""
    once = len(_GERCEK_KASA_CAGRILARI)
    yield
    yeni = _GERCEK_KASA_CAGRILARI[once:]
    if yeni:
        pytest.fail(f"Bu test GERÇEK kimlik kasasına uzandı (engellendi, D0Ö.02): {yeni}")


@pytest.fixture(autouse=True)
def _estop_mandali_sizmaz():
    """D1.81 · Y4: acil durdurma MANDALI süreç-geneldir (ürün böyle olmalı: sıfırlanana dek hiçbir START geçmez).
    Testler arası SIZMASIN — E-stop yapan bir testten sonra ilgisiz bir testin START'ı reddedilmesin. Her testin
    başında ve sonunda operatörün 'Sıfırla'sıyla AYNI işlev çağrılır (nesil artmaya devam eder; bayat niyetler
    bayat kalır)."""
    try:
        from pemf_backend.device import estop_latch
    except ImportError:
        yield
        return
    # D1.75: kapanış durumu (backend `_shutdown`) da süreç geneli — Sıfırla onu kaldırmaz (bilerek); ayrıca kaldırılır.
    _kapanis_kaldir = getattr(estop_latch, "kapanis_kaldir", lambda: None)
    # TE-4 (Y521): AI Pro KAYIP DURAKLATMASI da süreç geneli — kayıp STOP'u yapan testten sonra ilgisiz testin sürüşü reddedilmesin.
    _duraklatma_kaldir = getattr(estop_latch, "kayip_duraklatmasini_sifirla", lambda: None)
    estop_latch.kalicilik_kapat()  # Y46: bir testin bağladığı mandal dosyası sonrakine sızmasın
    _kapanis_kaldir()
    _duraklatma_kaldir()
    estop_latch.sifirla("pytest-izolasyon")
    yield
    estop_latch.kalicilik_kapat()
    _kapanis_kaldir()
    _duraklatma_kaldir()
    estop_latch.sifirla("pytest-izolasyon")


@pytest.fixture(autouse=True)
def _jeton_jwks_test_anahtari():
    """TA T4 (Y137 · S-D3.9): jeton kapısı JWT imzasını YERELDE (önbellekli JWKS) doğrular. Yüklüyse `pemf_backend.security.token`un JWKS
    taşıması (`_jwks_getir` — EN ALT kat, ağ GET'i) test anahtarına (`pemf_testkit/jwt_test_key.TEST_JWKS`) bağlanır ve önbellek her
    testte sıfırlanır; test belirteçleri `imzali_jwt` ile GERÇEKTEN imzalanır (doğrulama kodu sahtelenmez). İmza / kid / exp / alg /
    iss reddi kolları: backend/server/tests/test_TA_T4_jwt_sign_JWKS.py. `monkeypatch` İSTENMEZ (aşağıdaki AIK notu): öznitelik elle geri yüklenir."""
    m = sys.modules.get("pemf_backend.security.token")
    if m is None or not hasattr(m, "_jwks_getir"):
        yield
        return
    from pemf_testkit.jwt_test_key import TEST_JWKS

    eski = m._jwks_getir
    m._jwks_getir = lambda: TEST_JWKS
    m._jwks_onbellek.update(anahtarlar={}, zaman=None, son_zorla=None, ham=None)
    try:
        yield
    finally:
        m._jwks_getir = eski
        m._jwks_onbellek.update(anahtarlar={}, zaman=None, son_zorla=None, ham=None)


@pytest.fixture(autouse=True)
def _kabin_kamerasi_bugunku():
    """T2D-2: ürün kabin kamerası SEÇİLMEDEN AI Pro kamerasını açmaz (`pemf_backend.cabin.cabin_camera`). Süitin AI Pro kapıları (başlatma,
    hazırlık, döngü — sahte `cv2.VideoCapture(0)`) seçili kamerayla (indeks 0 = eski sabit) bugünkü davranışı ölçer. Seçim yok
    kolunu ölçen kapılar değişkeni KENDİLERİ siler (testin `monkeypatch`i): backend/ai/tests/test_T2D2_cabin_camera_choice_and_1080p.py.

    ⚠️ `monkeypatch` İSTENMEZ (ölçüldü, AIK): autouse fikstür `monkeypatch` isterse o, D1.41 nöbeti gibi sonraki autouse
    fikstürlerden ÖNCE kurulur → testin yamaları nöbet DENETLENDİKTEN SONRA geri alınır (`test_session_watchdog` kablolama
    testi `_bg_threads_started=True` ile nöbete yakalandı). Ortam elle kaydedilip geri yüklenir; testin kendi `monkeypatch`i
    bundan SONRA kurulduğu için ÖNCE geri alınır (değişkeni silen / bozan kapı etkilenmez)."""
    once = os.environ.get("PEMF_KABIN_KAMERASI")
    os.environ["PEMF_KABIN_KAMERASI"] = "0"
    # TE-5: odak durumu süreç boyu tutulur — önceki testin sahte kamerası sonrakinin beklemesini değiştirmesin
    getattr(sys.modules.get("pemf_backend.cabin.cabin_camera"), "_odak", {}).update(kip=None, deger=None, neden=None)
    try:
        yield
    finally:
        if once is None:
            os.environ.pop("PEMF_KABIN_KAMERASI", None)
        else:
            os.environ["PEMF_KABIN_KAMERASI"] = once


@pytest.fixture(autouse=True)
def _bellek_olcumu(request):
    """CY2 (istem 70; koordinatör 01-12): her testin başında / sonunda işçi sürecinin belleği junit özelliği `bellek` olarak
    (`<işçi> rss <önce>><sonra> ozel <önce>><sonra> bos <sistem boş>`, MB) — GitHub koşucusunda (16 GB) gerçek-model sayfalamasının
    ölçüsü; işçi başına tepe junit eserinden okunur. Testin davranışını DEĞİŞTİRMEZ; psutil yoksa / okunamazsa sessiz geçer.
    `_kabin_kamerasi_bugunku` deseni (`monkeypatch` İSTENMEZ)."""
    try:
        import psutil

        surec = psutil.Process()
        once = surec.memory_info()
    except Exception:  # noqa: BLE001 — ölçüm yardımcı; testi etkilemez
        yield
        return
    try:
        yield
    finally:
        try:
            sonra = surec.memory_info()
            mb = 1024 * 1024
            request.node.user_properties.append(
                (
                    "bellek",
                    f"{os.environ.get('PYTEST_XDIST_WORKER', 'ana')} rss {once.rss // mb}>{sonra.rss // mb} "
                    f"ozel {getattr(once, 'private', 0) // mb}>{getattr(sonra, 'private', 0) // mb} "
                    f"bos {psutil.virtual_memory().available // mb}",
                )
            )
        except Exception:  # noqa: BLE001
            pass


@pytest.fixture(autouse=True)
def _fw_manifest_agi_kapali():
    """CY2 c2 · Y353-7 (sahip 30-11): STM 20 sn bağlanmazsa ürün firmware uyum varlığını GitHub'dan okur (sahada tasarım gereği).
    Süit bu ağ yoluna ÇIKMASIN: `PEMF_FW_MANIFEST_AG=0` (yalnız '0' kapatır; tanımsız = ürünün bugünkü davranışı). Ağ kolunu
    ölçen kapılar değişkeni KENDİLERİ siler (testin `monkeypatch`i): backend/server/tests/test_CY2c2_fw_manifest_net_isolation_key_IG948.py.
    Y809 (2.4.5): uygulamayla gelen kural ve imaj da kapalıdır (`PEMF_FW_PAKET=0`): kaynaktan koşarken onlar bu deponun dosyalarıdır ve
    internetsiz kolu "kart güncellenir"e çevirirdi — sahte yakıcı kurmayan bir test takılı GERÇEK karta yazabilirdi. Paket kolunu ölçen kapı
    anahtarı kendisi siler: backend/server/tests/test_board_check_offline_and_every_connection_Y809.py. Süreç içi deneme kayıtları (aynı
    kartı aynı açılışta ikinci kez yazmama) ve son kart kararı (kuralın ağdan mı paketten mi geldiği) testler arasında SIZMAZ.
    `_kabin_kamerasi_bugunku` deseni (`monkeypatch` İSTENMEZ)."""
    once = {ad: os.environ.get(ad) for ad in ("PEMF_FW_MANIFEST_AG", "PEMF_FW_PAKET")}
    for ad in once:
        os.environ[ad] = "0"
    fm = sys.modules.get("pemf_backend.update.firmware_manager")
    if fm is not None:
        fm._surec_denemeleri.clear()
        fm._surec_kurtarmalari.clear()
        fm._kart.update(durum=None, eylem=fm.EY_YOK, ag_okundu=True)
    try:
        yield
    finally:
        for ad, deger in once.items():
            if deger is None:
                os.environ.pop(ad, None)
            else:
                os.environ[ad] = deger


@pytest.fixture(autouse=True)
def _yarim_kart_engeli_sizmaz():
    """Y843: yazımı yarıda kalan kartın bobin başlatma engeli süreç genelidir (`firmware_flash_window`); kart takılıp konuşunca kalkar, testte
    kart yok → sonraki testin başlatmasını reddederdi."""
    yield
    m = sys.modules.get("pemf_backend.device.firmware_flash_window")
    if m is not None:
        m.yarim_isaretle(False)
    # Testin kurduğu yarım kart nöbeti sonraki testin sahte kartına numara sormasın.
    dur = getattr(sys.modules.get("pemf_backend.backend_service"), "_yarim_nobet_dur", None)
    if dur is not None:
        dur.set()


@pytest.fixture(autouse=True)
def _oto_firmware_kapali():
    """OF1 d · Y321 (istem 64): kurulu üründe `PEMF_FW_AUTO_UPDATE` tanımsızsa otomatik kart yazımı AÇIK (`firmware_manager.otomatik_yakma`:
    donmuş EXE + launcher çocuğu). Süit kaynaktan koşar (Y2: 0) — ama kurulu ürün işaretini (`sys.frozen`, `PEMF_LAUNCHER_VERSION`)
    taklit eden bir test bayrağı AÇIKÇA vermeden yazma yoluna girmesin diye her test `0` görür. Açık / tanımsız kollarını ölçen kapılar
    değişkeni KENDİLERİ yazar / siler (testin `monkeypatch`i): backend/server/tests/test_OF1d_auto_firmware_default_on_in_product_Y321.py.
    `_kabin_kamerasi_bugunku` deseni (`monkeypatch` İSTENMEZ — hafıza)."""
    once = os.environ.get("PEMF_FW_AUTO_UPDATE")
    os.environ["PEMF_FW_AUTO_UPDATE"] = "0"
    try:
        yield
    finally:
        if once is None:
            os.environ.pop("PEMF_FW_AUTO_UPDATE", None)
        else:
            os.environ["PEMF_FW_AUTO_UPDATE"] = once


@pytest.fixture(autouse=True)
def _kamera_kimligi_kapali():
    """KD-2: `pemf_backend.cabin.camera_id.msmf_kameralar` GERÇEK Media Foundation aygıt listesini okur (Windows) — süit makinenin kameralarına
    bağlanmasın: varsayılan BOŞ liste (= kimlik bilinmiyor, bugünkü indeks davranışı). Kimliği ölçen kapılar kendi sahtesini kurar
    (backend/server/tests/test_KD_camera_id.py). `monkeypatch` İSTENMEZ (yukarıdaki desen)."""
    from pemf_backend.cabin import camera_id as kamera_kimligi

    once = kamera_kimligi.msmf_kameralar
    kamera_kimligi.msmf_kameralar = lambda: []
    try:
        yield
    finally:
        kamera_kimligi.msmf_kameralar = once


@pytest.fixture(autouse=True)
def _kosu_kaydi_sizmaz():
    """1-G inceleme G-14.2 (1G-YB3 sınıfı): bobin koşu kaydı haritaları (`coil_run_tracker._active_coil_runs` /
    `_coil_run_stats`) modül-geneldir. Testlerin AÇIK bıraktığı kayıt sonraki testlere sızıyordu — Y63'ten beri "Seansı
    Durdur" açık kaydı olan bobini de durdurduğu için ilgisiz testler SIRAYA bağlı kırmızı (ölçüldü: nack fikstürü {8} →
    1G-YB3; A47 seans kolu {6, 7} → `test_p2p3…devralma_YOKSA` [1, 2, 6, 7]) ya da açık kayıtla MASKELİ yeşil olur.
    Gözcü (159 dosya): 15 test / 9 dosya kayıt bırakıyor, 4 dosya dosya sonunda bile; tam süitte sonraki bir seans
    başlatması (`.clear()`) maskeliyor, alt küme koşuları kırmızı. Mandal yalıtımıyla (`_estop_mandali_sizmaz`) aynı
    ilke: her test haritaları kendinden ÖNCEKİ hâline YERİNDE geri alarak biter (`api_server` takma adları aynı nesne).
    Modül bu testte ilk kez yüklendiyse önceki hâl = boş. Kapı: backend/server/tests/test_run_record_no_leak_across_tests_G142.py"""
    crt = sys.modules.get("pemf_backend.session.coil_run_tracker")
    once = (dict(crt._active_coil_runs), dict(crt._coil_run_stats)) if crt is not None else ({}, {})
    yield
    # OYZ4: AI Pro koşu açılışı kayıt işçisinde ARKA PLANDA (`off_loop_write.arka_planda`) — test bitmeden yazılsın; kuyrukta kalan
    # iş sonraki testin DB'sine / seansına koşu açmasın.
    dyz = sys.modules.get("pemf_backend.common.off_loop_write")
    if dyz is not None:
        dyz.bosalt(30)
    crt = sys.modules.get("pemf_backend.session.coil_run_tracker")
    if crt is None:
        return
    kayit = sys.modules.get("pemf_backend.session.coil_record")
    if kayit is not None:
        kayit.reset()
    with crt._active_coil_runs_lock:
        crt._active_coil_runs.clear()
        crt._active_coil_runs.update(once[0])
    with crt._coil_run_stats_lock:
        crt._coil_run_stats.clear()
        crt._coil_run_stats.update(once[1])


@pytest.fixture(scope="session")
def _eslesme_kok(tmp_path_factory):
    return tmp_path_factory.mktemp("eslesme")


@pytest.fixture(autouse=True)
def _eslesme_kaydi_sizmaz(_eslesme_kok):
    """LE1 (istem 68): eşleştirme kaydı (`pemf_backend.security.pairing`) DİSKTE kalıcıdır ve modül önbelleği süreç-geneldir. Başarılı kod takası yapan
    test (`/api/auth/exchange`) kaydı veri köküne yazıp SONRAKİ testlere sızdırırdı (kayıt sınırı dolunca takas 409 — sıraya bağlı
    kırmızı). Her test işçiye özel geçici kayıtla başlar, kayıt ve önbellek test sonunda silinir. Testin kendi yolu (`monkeypatch`)
    önceliklidir. Modül yalnız stdlib içe aktarır (hafif); `monkeypatch` istenmez (autouse sırası — hafıza)."""
    import importlib

    es = importlib.import_module("pemf_backend.security.pairing")
    yol = _eslesme_kok / es.KAYIT_ADI
    es._dosya_yolu = yol
    es._sifirla_test_icin()
    yield
    es._dosya_yolu = yol
    for p in (yol, yol.with_name(yol.name + ".tmp")):
        try:
            p.unlink()
        except FileNotFoundError:
            pass
    es._sifirla_test_icin()
    es._dosya_yolu = None


@pytest.fixture(autouse=True)
def _jeton_rezervleri_sizmaz():
    """S-SGI.3: eşzamanlı analiz ayrımları (`pemf_backend.security.token._rezervler`) modül-geneldir. Kararı alıp tüketmeyen test (yalnız kararı
    sınayan kapı testleri) ayrımı 300 sn bırakır → aynı sahiple sonraki testin son jetonu SIRAYA bağlı 402 alır. Her test ayrımları
    kendinden ÖNCEKİ hâline YERİNDE geri alarak biter (`_kosu_kaydi_sizmaz` ilkesi; modül İÇE AKTARILMAZ, `monkeypatch` istenmez)."""
    jt = sys.modules.get("pemf_backend.security.token")
    once = {k: {r: list(v) for r, v in d.items()} for k, d in getattr(jt, "_rezervler", {}).items()}
    yield
    jt = sys.modules.get("pemf_backend.security.token")
    if jt is None or not hasattr(jt, "_rezervler"):
        return
    with jt._REZERV_KILIT:
        jt._rezervler.clear()
        jt._rezervler.update(once)


@pytest.fixture(autouse=True)
def _bildirim_tekrari_testler_arasi_sizmaz():
    """UX-113 — `live_state._son_bildirim` (aynı bildirimin 60 sn tekrar birleştirmesi) modül-geneldir: önceki testin "Acil durdurma
    uygulandı"sı listede kaldıysa sonraki testin AYNI bildirimi yeni satır / yayın yerine sayaca düşer (yayını bekleyen test sahte
    kırmızı, sayacı bekleyen sahte yeşil). Her test boş birleştirme tablosuyla başlar; `monkeypatch` istenmez (autouse sırası)."""
    ls = sys.modules.get("pemf_backend.device.live_state")
    if ls is not None and hasattr(ls, "_son_bildirim"):
        with ls._live_state_lock:
            ls._son_bildirim.clear()
    yield


@pytest.fixture(autouse=True)
def _canli_tedavi_durumu_sizmaz():
    """H-5.2 (1-H incelemesi) — canlı durumun `activeTreatment`'ı (`live_state._live_state`) modül-geneldir. Ölçüldü:
    `test_nack_visibility.py` `_active_session`'ı kapatıp `activeTreatment.isActive=True` BIRAKIYOR (D1.41 nöbeti yalnız
    `_active_session`'a bakar); ardından koşan firmware kapıları (`update_manager._has_active_treatment` → bu alan)
    "[4] AKTİF TEDAVİ … yakılmaz"a düşüyordu — D1.112 3 + D1.115 2 + H-5.1 kolu SIRAYA bağlı KIRMIZI (alt küme / mutasyon
    koşuları); tam süitte arada başka bir seans testi alanı sıfırladığı için MASKELİ. Ters yönde "aktif tedavi varken
    yakılmaz" kollarını sızıntıyla MASKELİ yeşil yapabilirdi. `_kosu_kaydi_sizmaz` ilkesi: her test alanı kendinden
    ÖNCEKİ hâline YERİNDE geri alarak biter. Kapı: backend/server/tests/test_live_treatment_state_no_test_leak_H52.py
    istem 110 R2: S-DI.13'ün geçen süre tabanı (`_gecen_taban`) da aynı alanın parçası — birlikte geri alınır (H52 3–4. kollar)."""
    ls = sys.modules.get("pemf_backend.device.live_state")
    once = None
    taban = None
    if ls is not None:
        with ls._live_state_lock:
            once = dict(ls._live_state.get("activeTreatment") or {})
            taban = ls._gecen_taban
    yield
    ls = sys.modules.get("pemf_backend.device.live_state")
    if ls is None or once is None:
        return
    with ls._live_state_lock:
        alan = ls._live_state.get("activeTreatment")
        if isinstance(alan, dict):
            alan.clear()
            alan.update(once)
        ls._gecen_taban = taban


@pytest.fixture(autouse=True)
def _sensor_birikimi_sizmaz():
    """Seansın yazılmayı bekleyen sensör satırları ve dakika birikimi (`_sensor_sample_buffer`, `_minute_acc`) modül-geneldir: bırakan testten
    sonra kapanan ilk seansa bir satır fazla yazılıyordu (karışık sıra buldu). Kapı: test_CT3b_ai_pro_drive_accounting_no_test_leak.py"""
    yield
    api = sys.modules.get("pemf_backend.api.api_server")
    if api is not None:
        with api._sensor_sample_buffer_lock:
            api._sensor_sample_buffer.clear()
        with api._minute_acc_lock:
            api._minute_acc.clear()
    # Seansın son görülme anı 5 sn'de bir yazılır ve seans kimliğiyle hatırlanır: taze veritabanında kimlik yine 1'dir, ilk yazım atlanırdı.
    son_gorulme = sys.modules.get("pemf_backend.session.last_seen")
    if son_gorulme is not None:
        son_gorulme.reset()


@pytest.fixture(autouse=True)
def _ai_pro_surus_muhasebesi_sizmaz():
    """CT3 (istem 66, ilk GitHub koşusu @ 6d1ebb75): YS2 a'nın AI Pro sürüş muhasebesi (`pemf_backend.ai.ai_pro_drive_accounting.
    _kayitlar`, anahtar = `db_session_id`) modül-geneldir. AI Pro döngüsünü (`basla`) koşturup seansı tek kapanış yolundan
    kapatmayan test kaydı BIRAKIR; aynı süreçte sonraki testin TAZE DB'sindeki seans da `id=1` alır → kapanışta bayat kayıt
    "hiç sürülmedi" sayılır, Manuel seans "stopped · 0 dk" yazılır (ölçüldü: GitHub xdist dağılımında
    `test_mid_session_time_means_left_Y5_D170::test_KRITIK_Y5_KISALTMA…` KIRMIZI; yerel tam koşularda dağılım şansıyla
    yeşil). `_kosu_kaydi_sizmaz` ilkesi: her test kayıtları kendinden ÖNCEKİ hâline YERİNDE geri alarak biter (modül İÇE
    AKTARILMAZ, `monkeypatch` istenmez). Kapı: backend/server/tests/test_CT3b_ai_pro_drive_accounting_no_test_leak.py"""
    m = sys.modules.get("pemf_backend.ai.ai_pro_drive_accounting")
    once = {k: dict(v) for k, v in m._kayitlar.items()} if m is not None else {}
    yield
    m = sys.modules.get("pemf_backend.ai.ai_pro_drive_accounting")
    if m is None:
        return
    with m._kilit:
        m._kayitlar.clear()
        m._kayitlar.update(once)


@pytest.fixture(autouse=True)
def _ai_pro_son_gorulme_sizmaz():
    """BG76: `ai_router._dogrulama` (hedefin son görüldüğü an) modül-geneldir. `/ai/pro/start`tan geçmeyen testler onu sıfırlamaz; önceki
    testin 8 sn'den eski görülme anı kalırsa İLK kayıp karede STOP gelir (3. yerine) — sıraya bağlı kırmızı. Her test temiz bırakır.
    Kapı: backend/server/tests/test_CT3b_ai_pro_drive_accounting_no_test_leak.py"""
    yield
    m = sys.modules.get("pemf_backend.api.ai_router")
    if m is not None:
        m._dogrulama_sifirla()
    # Hedef sağlayıcıları (fantom, petri) süreçte tektir; önceki testin hedef adlarını, ızgarasını ve örneğe yazılmış sahte işlevi taşırdı.
    hedef = sys.modules.get("pemf_backend.ai.ai_pro_target")
    for saglayici in hedef.SAGLAYICILAR.values() if hedef is not None else ():
        vars(saglayici).clear()
        vars(saglayici).update(vars(type(saglayici)()))


# ⚠️ O-A2.4 (2-B incelemesi → 2-B2) — CİHAZ OPERATÖR KAYDI testler arası SIZMAZ. `pemf_backend.security.auth_db.get_auth_db()` süreç-
# tekildir: ilk çağıran testin veri kökünde kurulur ve süitin GERİ KALANI aynı `auth_users.db`yi görür. Bir test kayıtlı
# operatör BIRAKINCA sonraki testler "kayıtlı operatörlü cihaz" kipinde koşar — `cozumlenmis_operator` / `kayitli_operator_var`
# Kural 2 (operatörsüz klinik) dalı yerine kimlik dalına girer: sıraya bağlı kırmızı ya da kimlik kapılarının sızıntıyla
# MASKELİ yeşili (2-B D2.41 kümesinde ölçüldü). Ölçüldü (gözcü, operatör kaydeden 24 dosya): `test_operator_identity_server_side`
# dosya sonunda `a@klinik.com` bırakıyordu ve sıradaki dosya (`…B226`) kayıtlı operatörlü cihazda başlıyordu; her testi ve
# `test_privileged_endpoints`'in enroll kolları sonraki teste operatör (+ jeton) devrediyordu.
# GÖZCÜ: testin (ve dosyanın) sonunda tekilde başta OLMAYAN operatör varsa ürünün kendi çıkarma yoluyla (kayıt + jetonları)
# YERİNDE geri alınır VE o test KIRMIZI olur (sızıntı görünür kalsın; D0Ö.11 deseni). Testin başında zaten olanlara (modül
# fikstürü) dokunulmaz. Bilinçli sızdıran tek yer meta kapının 1. kolu: `operator_sizintisi_beklenir` işareti (yalnız
# kırmızıyı kaldırır, geri alma aynen). Tekil kurulmamışsa boş; okunamazsa o test için karar verilmez.
# Kapı: backend/server/tests/test_operator_record_no_test_leak_OA24.py
_OPERATOR_SIZINTI_KAYDI: list = []


def _kayitli_operator_epostalari():
    """Süreç-tekil auth DB'deki cihaz operatörleri — SALT-OKUR (`mode=ro`); modül içe AKTARILMAZ, tekil KURULMAZ."""
    m = sys.modules.get("pemf_backend.security.auth_db")
    tek = getattr(m, "_auth_db", None) if m is not None else None
    if tek is None:
        return frozenset()
    try:
        import sqlite3

        yol = Path(str(tek.db_path)).resolve()
        if not yol.exists():
            return frozenset()
        c = sqlite3.connect(yol.as_uri() + "?mode=ro", uri=True, timeout=2)
        try:
            return frozenset(r[0] for r in c.execute("SELECT email FROM device_operators"))
        finally:
            c.close()
    except Exception:
        return None


def _operator_sizintisini_geri_al(once, request, kapsam: str) -> None:
    sonra = _kayitli_operator_epostalari()
    if once is None:
        return  # başta okunamadı → taban yok, karar verilmez
    if sonra is None:
        # ⚠️ C2-3.5 (2-C incelemesi A3): sonda okunamayan DB "karar yok" DEĞİL — test operatör bırakıp DB'yi kilitli bırakınca gözcü
        # sessiz kalıyor, sızıntı sonraki testlere geçiyordu (ölçüldü). Geri alma yapılamaz; test KIRMIZI olur (işaret yalnız kırmızıyı kaldırır).
        # Kapı: backend/server/tests/test_operator_watcher_not_silent_on_locked_DB_C2_3_5.py
        beklenen = request.node.get_closest_marker("operator_sizintisi_beklenir") is not None
        _OPERATOR_SIZINTI_KAYDI.append((request.node.nodeid, kapsam, ("<auth DB okunamadı>",), beklenen))
        if not beklenen:
            pytest.fail(
                f"bu {kapsam} SONUNDA cihaz operatör kaydı (auth DB) OKUNAMADI — sızıntı kararı verilemedi (kilit / bozuk dosya / "
                "izin). Test tekil auth DB'sini kilitli ya da bozuk bırakmamalı (O-A2.4 gözcüsü, C2-3.5)."
            )
        return
    sizan = sorted(sonra - once)
    if not sizan:
        return
    tek = sys.modules["pemf_backend.security.auth_db"]._auth_db
    ot = sys.modules.get("pemf_backend.security.operator_tokens")
    for e in sizan:
        tek.remove_operator(e)
        if ot is not None:
            ot.iptal_email(e)
    beklenen = request.node.get_closest_marker("operator_sizintisi_beklenir") is not None
    _OPERATOR_SIZINTI_KAYDI.append((request.node.nodeid, kapsam, tuple(sizan), beklenen))
    if not beklenen:
        pytest.fail(
            f"bu {kapsam} cihaz operatör kaydı BIRAKTI: {sizan} (geri alındı) — sonraki testler 'kayıtlı operatörlü cihaz' "
            "kipinde koşardı (Kural 2 sessizce çevrilir; O-A2.4). Operatör kaydeden fikstür yield SONRASI da temizlemeli."
        )


@pytest.fixture(autouse=True)
def _operator_kaydi_sizmaz(request):
    once = _kayitli_operator_epostalari()
    yield
    _operator_sizintisini_geri_al(once, request, "test")


@pytest.fixture(autouse=True, scope="module")
def _operator_kaydi_dosyadan_sizmaz(request):
    """Modül kapsamlı fikstürün bıraktığı operatör için (test düzeyi gözcü onu 'baştan vardı' sayar)."""
    once = _kayitli_operator_epostalari()
    yield
    _operator_sizintisini_geri_al(once, request, "dosya")


# KI1 (istem 83, Y381): kabin işaret hizmetinin BELLEK durumu (son denetim özeti + aralık sayacı) süreç-tekildir. Bir testin işaret
# denetimi sonrakinin kilit metnine ("kalibrasyon yok" + neden) SIZMASIN ve sürüş kapısı / AI Pro karesi her testte kameradan işaret
# denemesin: her test başında özet boşaltılır, sayaç "az önce denendi"ye kurulur (`ISARET_ARALIGI_SN` içinde yeniden denenmez). İşaret
# yolunu sınayan testler sayacı açıkça sıfırlar (tests/test_KI1_*). Modül içe aktarılmadıysa dokunulmaz (hafif).
@pytest.fixture(autouse=True)
def _kabin_isaret_durumu_sizmaz():
    m = sys.modules.get("pemf_backend.cabin.cabin_marker_pos")
    if m is not None:
        import time as _time

        m._son.clear()
        m._son_deneme["zaman"] = _time.monotonic()
        m._aday.clear()  # KA KP3: doğrulama bekleyen poz da sızmaz
    yield


# KA KP9 (istem 112): AI Pro kapı iletisi sayacı (`ai_router._kapi_ardisik` — aynı kodla art arda 2 lokalizasyonda göster) süreç-tekildir.
# Bir testin engeli sonrakinin İLK lokalizasyonunu "ikinci" sayıp iletiyi hemen gösterirdi (SIRAYA bağlı) → her test başında sıfır.
# Modül içe aktarılmadıysa dokunulmaz; `monkeypatch` istenmez (autouse sırası — hafıza).
@pytest.fixture(autouse=True)
def _ai_pro_kapi_ardisik_sizmaz():
    m = sys.modules.get("pemf_backend.api.ai_router")
    if m is not None and hasattr(m, "_kapi_ardisik"):
        m._kapi_ardisik.update({"kod": None, "sayi": 0, "engelli": 0})  # TE-6: kod değişse de art arda engelli sayacı
    yield


# ⚠️ D5 (ortam sızıntısı envanteri · D1B gözcü eklentisi): `PEMF_*` ortam değişkenleri süreç-tekildir; bir test dosyası `os.environ`a
# DOĞRUDAN yazıp bırakırsa sonraki dosyalar o kipte koşar — ölçüldü: `test_token_pay_as_you_go` → `PEMF_JETON_ENFORCED=1` +
# `PEMF_JETON_BORC_TAVANI`; `test_token_manager` → `PEMF_JETON_ENFORCED`; `test_discovery_port` → `PEMF_API_PORT=8123`
# (değişken yokken `monkeypatch.delenv(raising=False)` geri yüklenecek bir şey kaydetmez). Dosya sonunda `PEMF_*` kümesi başlangıçtakiyle
# aynı değilse eski hâline döndürülür ve dosya KIRMIZI olur (son testin söküm hatası). Değerler yazılmaz (sır olabilir), yalnız adlar.
# Kapı: tools/ci/tests/test_PEMF_env_no_leak_from_file_watcher_D5.py
def _pemf_ortami() -> dict:
    return {k: v for k, v in os.environ.items() if k.upper().startswith("PEMF_")}


@pytest.fixture(autouse=True, scope="module")
def _pemf_ortami_dosyadan_sizmaz():
    once = _pemf_ortami()
    yield
    sonra = _pemf_ortami()
    if sonra == once:
        return
    farkli = sorted(k for k in set(once) | set(sonra) if once.get(k) != sonra.get(k))
    for k in farkli:
        if k in once:
            os.environ[k] = once[k]
        else:
            os.environ.pop(k, None)
    pytest.fail(
        f"bu dosya PEMF_ ortamını değiştirip BIRAKTI: {farkli} (geri alındı) — sonraki dosyalar bu kipte koşardı. "
        "`monkeypatch.setenv` ya da yield sonrası geri yükleme kullanın (değişken yokken önce setenv, sonra delenv)."
    )


# ⚠️ D0Ö.07 (B-10.9) — SÜİT AĞA ÇIKMAZ (TCP connect, UDP sendto, DNS). ÖLÇÜLDÜ:
# `data/cloud_mqtt_provision.json` (git'e girmez) bu makinede VAR; aynayı stub'lamayan E-stop testleri
# `_estop_cloud_mirror` üzerinden GERÇEK (üretim) bulut broker'ına gerçek kimlikle TLS + STOP yayını
# DENİYORDU (4+4 TLS ClientHello). E-stop aynasının ÜRÜN kodu DEĞİŞMEZ (Ö.4-Y8); yalnız test aparatı:
# (1) Provizyon var olmayan bir tmp yola yönlenir ve `PEMF_MQTT_CLOUD_*` env'leri (provizyondan ÖNCE
#     okunur) silinir → ayna süitte sessizce devre dışı. ⚠️ Aynı değişken `make_cloud_provision.py`'nin
#     ÇIKTI yoludur: o yolda dosya belirirse `_bulut_provizyonu_yok_kalir` o testi KIRMIZI yapar.
# (2) Ağ bekçisi: loopback dışı connect/connect_ex/sendto ve DNS (getaddrinfo; gethostbyname* — yerel
#     makine adı serbest) ENGELLENİR. Loopback'te yalnız bu süreçte bir kez bind edilmiş port
#     NUMARALARINA izin (süreç boyunca tutulur, budanmaz); sahibin servis portları (8000 backend,
#     1883 broker, …) ne bağlanılır ne bind edilir — sahip makinesinde 127.0.0.1:8000'de gerçek
#     backend, 1883'te gerçek broker koşabilir; bind etmek canlı istekleri ELE GEÇİRİR (ölçülmüş tuzak).
#     Engellenen her deneme `_AG_ENGELLENEN`'e yazılır. Katlar: Python sarmalayıcıları + audit hook
#     (C düzeyi `_socket`) + asyncio IocpProactor.connect/sendto (Windows'ta ConnectEx/WSASendTo
#     `socket.*`'a uğramaz, audit olayı da üretmez — bu yama kurulamazsa conftest DÜŞER).
# ⚠️ KAPSAM: yalnız bu pytest süreci; alt süreçler bekçiyi MİRAS ALMAZ (yalnız env'i alır).
# Kapı: backend/server/tests/test_net_sandbox.py
os.environ["PEMF_CLOUD_PROVISION_PATH"] = str(_OTURUM_IZOLE / "YOK_cloud_mqtt_provision.json")
for _ad in ("PEMF_MQTT_CLOUD_HOST", "PEMF_MQTT_CLOUD_PORT", "PEMF_MQTT_CLOUD_USER", "PEMF_MQTT_CLOUD_PASS"):
    os.environ.pop(_ad, None)

import ipaddress as _ipaddress
import socket as _socket

_AG_ENGELLENEN: list = []
_AG_ACILAN_PORTLAR: set = set()
_AG_SAHIP_PORTLARI = frozenset({8000, 8100, 1883, 5173, 8177, 8200})
_AG_AILELER = (_socket.AF_INET, _socket.AF_INET6)
_AG_KANCA_YOKLAMA: list = []  # audit hook'un KAYITLI olduğunun kanıtı (sys.audit ile yoklanır)
try:
    _AG_YEREL_AD = _socket.gethostname().lower()
except Exception:
    _AG_YEREL_AD = ""


def _ag_loopback_mu(host) -> bool:
    h = str(host).strip().strip("[]").split("%")[0]
    if h.lower() in ("localhost", ""):
        return True
    try:
        ip = _ipaddress.ip_address(h)
    except ValueError:
        return False
    if isinstance(ip, _ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return ip.is_loopback or ip.is_unspecified


def _ag_denetle(adres, tur) -> None:
    if not (isinstance(adres, tuple) and len(adres) >= 2):
        return
    try:
        port = int(adres[1])
    except (TypeError, ValueError):
        port = -1
    if not _ag_loopback_mu(adres[0]):
        neden = "loopback dışı"
    elif port in _AG_SAHIP_PORTLARI:
        neden = "sahibin servis portu"
    elif port not in _AG_ACILAN_PORTLAR:
        neden = "bu süreçte açılmamış loopback portu"
    else:
        return
    _AG_ENGELLENEN.append((tur, str(adres[0]), port))
    raise ConnectionRefusedError(f"TEST SÜİTİ AĞ BEKÇİSİ (D0Ö.07): {tur} {adres[0]}:{port} engellendi — {neden}")


def _ag_ad_denetle(ad, tur) -> None:
    """gethostbyname*/gethostbyaddr: loopback ve YEREL makine adı serbest; diğer her ad ENGEL."""
    ad = ad.decode() if isinstance(ad, bytes) else str(ad)
    if _ag_loopback_mu(ad) or (_AG_YEREL_AD and ad.lower() == _AG_YEREL_AD):
        return
    _AG_ENGELLENEN.append((tur, ad, -1))
    raise _socket.gaierror(11001, f"TEST SÜİTİ AĞ BEKÇİSİ (D0Ö.07): {tur} {ad} engellendi")


_ag_orj_connect = _socket.socket.connect
_ag_orj_connect_ex = _socket.socket.connect_ex
_ag_orj_sendto = _socket.socket.sendto
_ag_orj_bind = _socket.socket.bind
_ag_orj_getaddrinfo = _socket.getaddrinfo
_ag_orj_gethostbyname = _socket.gethostbyname
_ag_orj_gethostbyname_ex = _socket.gethostbyname_ex
_ag_orj_gethostbyaddr = _socket.gethostbyaddr


def _ag_connect(self, adres):
    if self.family in _AG_AILELER:
        _ag_denetle(adres, "connect")
    return _ag_orj_connect(self, adres)


def _ag_connect_ex(self, adres):
    if self.family in _AG_AILELER:
        try:
            _ag_denetle(adres, "connect_ex")
        except ConnectionRefusedError:
            return 10061  # WSAECONNREFUSED
    return _ag_orj_connect_ex(self, adres)


def _ag_sendto(self, veri, *args):
    if self.family in _AG_AILELER and args:
        _ag_denetle(args[-1], "sendto")
    return _ag_orj_sendto(self, veri, *args)


def _ag_bind(self, adres):
    if self.family in _AG_AILELER and isinstance(adres, tuple) and len(adres) >= 2:
        try:
            port = int(adres[1])
        except (TypeError, ValueError):
            port = -1
        if port in _AG_SAHIP_PORTLARI:
            _AG_ENGELLENEN.append(("bind", str(adres[0]), port))
            raise PermissionError(f"TEST SÜİTİ AĞ BEKÇİSİ (D0Ö.07): bind {adres[0]}:{port} — sahibin servis portu")
    sonuc = _ag_orj_bind(self, adres)
    try:
        _AG_ACILAN_PORTLAR.add(int(self.getsockname()[1]))
    except Exception:
        pass
    return sonuc


def _ag_getaddrinfo(host, *args, **kwargs):
    if host is not None:
        ad = host.decode() if isinstance(host, bytes) else str(host)
        if not _ag_loopback_mu(ad):
            _AG_ENGELLENEN.append(("dns", ad, -1))
            raise _socket.gaierror(11001, f"TEST SÜİTİ AĞ BEKÇİSİ (D0Ö.07): dns {ad} engellendi")
    return _ag_orj_getaddrinfo(host, *args, **kwargs)


def _ag_gethostbyname(ad):
    _ag_ad_denetle(ad, "gethostbyname")
    return _ag_orj_gethostbyname(ad)


def _ag_gethostbyname_ex(ad):
    _ag_ad_denetle(ad, "gethostbyname_ex")
    return _ag_orj_gethostbyname_ex(ad)


def _ag_gethostbyaddr(ad):
    _ag_ad_denetle(ad, "gethostbyaddr")
    return _ag_orj_gethostbyaddr(ad)


def _ag_denetim_kancasi(olay, arg):
    if olay == "socket.connect":
        if getattr(arg[0], "family", None) in _AG_AILELER:
            _ag_denetle(arg[1], "audit:connect")
    elif olay == "socket.sendto":
        if getattr(arg[0], "family", None) in _AG_AILELER:
            _ag_denetle(arg[1], "audit:sendto")
    elif olay == "socket.getaddrinfo":
        if arg[0] is not None:
            ad = arg[0].decode() if isinstance(arg[0], bytes) else str(arg[0])
            if not _ag_loopback_mu(ad):
                _AG_ENGELLENEN.append(("audit:dns", ad, -1))
                raise _socket.gaierror(11001, f"TEST SÜİTİ AĞ BEKÇİSİ (D0Ö.07): dns {ad} engellendi")
    elif olay in ("socket.gethostbyname", "socket.gethostbyaddr"):
        _ag_ad_denetle(arg[0], "audit:" + olay.split(".", 1)[1])
    elif olay == "pemf.ag_bekcisi.yoklama":
        _AG_KANCA_YOKLAMA.append(arg)


_socket.socket.connect = _ag_connect
_socket.socket.connect_ex = _ag_connect_ex
_socket.socket.sendto = _ag_sendto
_socket.socket.bind = _ag_bind
_socket.getaddrinfo = _ag_getaddrinfo
_socket.gethostbyname = _ag_gethostbyname
_socket.gethostbyname_ex = _ag_gethostbyname_ex
_socket.gethostbyaddr = _ag_gethostbyaddr
sys.addaudithook(_ag_denetim_kancasi)
if os.name == "nt":
    # Windows Proactor'ı ConnectEx/WSASendTo ile `socket.*`'ı ve audit olaylarını ATLAR: bu yama tek
    # kat. Kurulamazsa SESSİZCE geçilmez — içe aktarma hatası conftest'i (dolayısıyla süiti) düşürür.
    import asyncio.windows_events as _ag_we

    _ag_orj_iocp_connect = _ag_we.IocpProactor.connect
    _ag_orj_iocp_sendto = _ag_we.IocpProactor.sendto

    def _ag_iocp_connect(self, conn, address):
        if getattr(conn, "family", None) in _AG_AILELER:
            _ag_denetle(address, "iocp.connect")
        return _ag_orj_iocp_connect(self, conn, address)

    def _ag_iocp_sendto(self, conn, buf, flags=0, addr=None):
        if addr is not None and getattr(conn, "family", None) in _AG_AILELER:
            _ag_denetle(addr, "iocp.sendto")
        return _ag_orj_iocp_sendto(self, conn, buf, flags, addr)

    _ag_we.IocpProactor.connect = _ag_iocp_connect
    _ag_we.IocpProactor.sendto = _ag_iocp_sendto


@pytest.fixture(autouse=True)
def _bulut_provizyonu_yok_kalir():
    """D0Ö.07: yönlendirilen provizyon yolu ASLA var olmamalı — aynı değişken `make_cloud_provision.py`'nin
    ÇIKTI yolu; orada dosya belirirse ayna sonraki testlerde (üretici gerçek `Secrets.h`'ı okuduysa)
    GERÇEK kimliği okurdu. Dosya kaldırılır ve onu üreten test KIRMIZI olur."""
    yield
    hedef = _OTURUM_IZOLE / "YOK_cloud_mqtt_provision.json"
    if hedef.exists():
        try:
            hedef.unlink()
        except OSError:
            pass
        pytest.fail(f"bu test yönlendirilmiş bulut provizyon yolunda DOSYA oluşturdu ({hedef}) — D0Ö.07")


# ⚠️ D0Ö.10 (B-10.104) — LIFESPAN GERÇEK mDNS KAYDI YAPMAZ, SÜRE SONUNA KALAN DAEMON BAŞLATMAZ.
# ÖLÇÜLDÜ: `with TestClient(api_server.app)` lifespan'ı (1) `_start_mdns_service` thread'ini başlatıyor
# → `register_service('PEMF-Vet-…._pemfvet._tcp')` → süit LAN'a ilan yapıyordu (aynı Wi-Fi'deki telefonlar
# TEST SÜRECİNİ cihaz sanıp keşfeder; UDP rota hilesi engellense de `ifaddr` gerçek LAN IP'sini bulur);
# (2) `_start_background_threads` ile SONSUZ daemon'lar başlatıyordu (session-watchdog, sensor-persist,
# daily-maintenance, esp-telemetry-watchdog, efield-live; PEMF_SIMULATE ile hw-sim). Bunlar süreç sonuna
# dek yaşıyor: watchdog her 1 sn SONRAKİ testlerin seansını durdurabiliyor, daily-maintenance 60 sn sonra
# o an yamalı DB'de retention/yedek koşuyordu. "Beklenemezler" (çıkışsız döngü) → ENGELLENİR.
# Ürün kodu DEĞİŞMEZ; ikisi de kaydeden bir boş-işlemle değiştirilir. OTURUM kapsamlı: modül/oturum
# kapsamlı bir `with TestClient` fixture'ı da korunur (fonksiyon kapsamlı yama ondan SONRA kurulurdu).
# mDNS'i SINAYAN testler `start_mdns`/`get_shared_zeroconf`'u, watchdog'u sınayanlar döngüyü doğrudan
# (sınırlı turla) çağırır. Ad değişirse `setattr` YÜKSEK SESLE düşer (korumasız süit sessizce koşmasın).
# Kapılar: backend/server/tests/test_lifespan_mdns_entry.py, backend/server/tests/test_session_watchdog.py (kablolama)
_MDNS_ENGELLENEN: list = []
_ARKA_PLAN_ENGELLENEN: list = []
_GERCEK_ARKA_PLAN_BASLATICI = None  # kablolama testi gerçek başlatıcıyı Thread kaydediciyle çağırır
_GERCEK_MDNS_BASLATICI = None  # DS-23: ilan kararını lifespan'dan sınayan test gerçeğini SAHTE zeroconf ile koşturur


def _mdns_baslatici_yerine() -> None:
    """Lifespan'ın `_start_mdns_service` yerine: kayıt YOK, yalnız çağrı sayılır."""
    _MDNS_ENGELLENEN.append(threading.current_thread().name)


def _arka_plan_baslatici_yerine() -> None:
    """Lifespan'ın `_start_background_threads` yerine: daemon YOK, yalnız çağrı sayılır."""
    _ARKA_PLAN_ENGELLENEN.append(threading.current_thread().name)


@pytest.fixture(autouse=True, scope="session")
def _lifespan_yan_etkilerini_engelle():
    global _GERCEK_ARKA_PLAN_BASLATICI, _GERCEK_MDNS_BASLATICI
    try:
        from pemf_backend.api import api_server as _api
    except ImportError:  # api_server içe aktarılamıyorsa lifespan da koşamaz
        yield
        return
    mp = pytest.MonkeyPatch()
    _GERCEK_ARKA_PLAN_BASLATICI = _api._start_background_threads
    _GERCEK_MDNS_BASLATICI = _api._start_mdns_service
    mp.setattr(_api, "_start_mdns_service", _mdns_baslatici_yerine)
    mp.setattr(_api, "_start_background_threads", _arka_plan_baslatici_yerine)
    yield
    mp.undo()


@pytest.fixture(autouse=True)
def _gercek_kurulumu_koru(tmp_path):
    """⚠️ HİÇBİR TEST GERÇEK KURULUMA DOKUNAMAZ — 2026-08-08 denetiminde bulundu.

    ARIZA: `TestClient(api_server.app)` kullanan test dosyaları (test_auth, test_api_design,
    test_ai_review…) izole bir veri dizini AYARLAMIYORDU. `backend/server/src/pemf_backend/security/secrets_manager` yolunu global
    `get_app_data_directory()`'den aldığı için bu testler GERÇEK `%APPDATA%\\PEMF_GUI` dizinine
    yazıyordu: orada SQLCipher anahtarı üretildi → gerçek (düz-metin) klinik veritabanı bir
    sonraki açılışta GÖÇE girdi, `.plain.bak` / `.enc.tmp` artıkları bıraktı ve testler
    "file is not a database" ile düşmeye başladı.

    Yani test süiti, canlı kurulumu olan bir geliştirici/klinik makinesinde HASTA
    VERİTABANINI değiştirebiliyordu. Bu fixture zinciri kökten keser: her test kendi temp
    dizinini kullanır. Gerçek dizine yazmak İSTEYEN bir test olursa bunu AÇIKÇA ezmelidir.

    ⚠️ DENETİM 2026-08-15 — KORUMA GERİ ALINABİLİYORDU (sızıntı ÖLÇÜLDÜ, 13 test).
    Bu fixture testin `monkeypatch` fixture'ını kullanıyordu. pytest test başına TEK
    `MonkeyPatch` örneği verir ve `undo()` o örnekteki TÜM işlemleri geri alır — yani bir
    testin kendi amacı için yazdığı `monkeypatch.undo()`, farkında olmadan BU KORUMAYI da
    siliyordu. Sonrasında `get_app_data_directory()` gerçek `%APPDATA%`ya çözümlenip
    `pemf_secrets.json`i (SQLCipher anahtarı) GERÇEK dizine yazıyordu — docstring'in
    yukarıda anlattığı hasarın aynısı, farklı bir kapıdan.
    ÇÖZÜM: koruma artık KENDİ `MonkeyPatch` örneğini kullanır. Testin `undo()`su ona
    erişemez; koruma yalnız bu fixture'ın teardown'ında kalkar.
    (Tekrarını `test_data_dir_isolation.py` kilitliyor.)
    """
    izole = tmp_path / "_izole_appdata"
    (izole / "PEMF_GUI").mkdir(parents=True, exist_ok=True)
    mp = pytest.MonkeyPatch()
    mp.setenv("PEMF_DATA_DIR", str(izole))
    mp.setenv("APPDATA", str(izole))
    # Denetim #02: makine kapsamlı bulut-kimlik deposu da izole edilmeli (veri kökünün dışında).
    mp.setenv("PEMF_DEVICE_IDENTITY_DIR", str(izole / "makine_kimligi"))
    try:
        import pemf_backend.security.secrets_manager as sm

        sm._cache = None
    except Exception:
        pass
    yield
    mp.undo()
    try:
        import pemf_backend.security.secrets_manager as sm

        sm._cache = None
    except Exception:
        pass


@pytest.fixture()
def temp_app_data(tmp_path):
    """Her test için izole app_data dizini (gerçek %APPDATA%/PEMF_GUI'ye dokunma).

    ⚠️ DENETİM 2026-08-08 — GERÇEK KURULUMU BOZAN SIZINTI KAPATILDI.
    Eskiden yalnız `APPDATA` ayarlanıyordu. Ama `backend/server/src/pemf_backend/security/secrets_manager` yolunu kendisine geçilen
    `app_data_dir` argümanından DEĞİL, global `pemf_backend.common.path_utils.get_app_data_directory()`'den
    alır ve o da önce `PEMF_DATA_DIR`'e bakar. Sonuç: temp dizinle kurulan bir test DB'si,
    SQLCipher anahtarını GERÇEK `%APPDATA%\\PEMF_GUI\\pemf_secrets.json` dosyasına yazıyordu.
    Anahtar orada belirince gerçek (düz-metin) klinik veritabanı bir sonraki açılışta GÖÇE
    giriyor; `.plain.bak` / `.enc.tmp` artıkları bırakıyor ve testler "file is not a database"
    ile patlıyordu. Yani test süiti, canlı kurulumu olan bir makinede HASTA VERİTABANINA
    dokunabiliyordu. `PEMF_DATA_DIR` de izole edilerek zincir kesildi.

    Ayrıca süreç-geneli sır önbelleği temizlenir: bir testte üretilen anahtar sonraki testin
    BAŞKA dizinine taşınırsa, onun düz-metin DB'si şifreli sanılır ve testler birbirini düşürür.

    ⚠️ DENETİM 2026-08-15: bu fixture de testin PAYLAŞILAN `monkeypatch`ini kullanıyordu →
    testin kendi amacı için yazdığı `monkeypatch.undo()` izolasyonu da siliyordu
    (ayrıntı: `_gercek_kurulumu_koru`). Kendi `MonkeyPatch` örneğine geçirildi.
    """
    d = tmp_path / "PEMF_GUI"
    d.mkdir(parents=True, exist_ok=True)
    mp = pytest.MonkeyPatch()
    mp.setenv("APPDATA", str(tmp_path))
    mp.setenv("PEMF_DATA_DIR", str(tmp_path))
    # Denetim #02: bkz. yukarıdaki not — bu yol PEMF_DATA_DIR'e bakmaz, ayrıca izole edilir.
    mp.setenv("PEMF_DEVICE_IDENTITY_DIR", str(tmp_path / "makine_kimligi"))

    def _onbellegi_temizle():
        try:
            import pemf_backend.security.secrets_manager as sm

            sm._cache = None
        except Exception:
            pass

    _onbellegi_temizle()
    yield d
    mp.undo()
    _onbellegi_temizle()


@pytest.fixture(autouse=True)
def _masaustunu_koru(tmp_path):
    """⚠️ HİÇBİR TEST SAHİBİN MASAÜSTÜNE DOSYA BIRAKAMAZ — 2026-09-11'de ölçüldü.

    ===========================================================================
    ARIZA
    ===========================================================================
    Sahip "uygulama açık bile değil, masaüstüne sürekli yeni CSV geliyor" dedi.
    Masaüstünde 18 adet `PEMF_alan_*.csv` birikmişti; içerikleri
    `operator_name,op` / `patient_name,Boncuk` — yani TEST FIXTURE verisi. Zaman
    damgaları süit koşularıyla birebir örtüşüyordu.

    `/session/start` yolundan geçen her test `api_server._seans_alan` SINGLETON'ını
    tetikliyor, o da `masaustu_dizini()` → `~/Desktop` çözüp oraya GERÇEKTEN dosya
    yazıyordu. Kendi fixture'ında yolu yamalayan iki test (`test_session_field_log`,
    `test_session_intensity_e2e`) temizdi; DİĞER HEPSİ sızdırıyordu.

    ===========================================================================
    ⚠️ NEDEN `_gercek_kurulumu_koru` BUNU YAKALAMADI
    ===========================================================================
    O fixture VERİ KÖKÜNÜ izole eder (`APPDATA`, `PEMF_DATA_DIR`, cihaz kimliği).
    Masaüstü veri kökü DEĞİLDİR ve `~` üzerinden çözülür. 2026-09-11'de masaüstüne
    yazan yeni bir özellik eklendiğinde izolasyon onunla birlikte genişletilmedi —
    bu deponun tekrar eden "koruma yazıldı ama YENİ yola uygulanmadı" sınıfı.

    ===========================================================================
    ⚠️ NEDEN `HOME`/`USERPROFILE` EZİLMEDİ (denendi, REDDEDİLDİ)
    ===========================================================================
    Tek satırda her `~` kullanıcısını (CSV + PDF + gelecekteki her yazıcı) kapatırdı
    ama İKİ ZARARI ölçüldü:
      1. `test_data_dir_isolation.py` GERÇEK `~/.pemf_gui`ye bakarak sızıntı arar.
         `~` sahteye çevrilseydi o kapı izole dizini ölçer ve SESSİZCE sahte-yeşile
         dönerdi — var olan bir korumayı hadım etmek, yeni bir koruma eklemekten
         daha pahalıdır.
      2. `test_gitleaks_config_compiles.py` gitleaks ikilisini `Path.home()/.cache`
         altında arar; bulamazsa kapı işlevsizleşir.
    Bu yüzden `~` DOKUNULMADAN kalır; yalnız masaüstüne YAZAN uçlar yönlendirilir.

    ===========================================================================
    NEDEN MODÜL NİTELİĞİ YAMANIYOR (import edilmiş ada DEĞİL)
    ===========================================================================
    `seans_basladi()` her çağrıda modül globalinden `masaustu_dizini()` okur → yama
    etkilidir. Buna karşılık `test_session_field_log.py` fonksiyonu `from ... import`
    ile ALMIŞTIR; o bağ import anında kurulduğu için ORİJİNALİ gösterir ve
    `systemprofile` davranışını sınayan kapı BOZULMADAN çalışmaya devam eder.
    (İkisi de ölçüldü.)

    Kapı: `backend/server/tests/test_desktop_leak.py` — bu fixture kaldırılırsa KIRMIZI.

    ⚠️ INC-D-77: test bitince süreç geneli kayıt da KAPANIR. Yol sahte olsa da açık kalan kayıt sonraki teste sızıyor, onun ilk
    seans kapanışı "Seans alan kaydı … yazıldı" iletisini yayımlıyordu (sıraya bağlı kırmızı); açık CSV tmp dizinini de kilitler.
    """
    hedef = tmp_path / "sahte_masaustu"
    hedef.mkdir(parents=True, exist_ok=True)
    mp = pytest.MonkeyPatch()
    kayit = None

    try:
        import pemf_backend.session.session_field_log as _sak

        kayit = _sak.seans_alan_kaydi

        # ⚠️ ORİJİNAL SAKLANIR: üretim mantığını (systemprofile reddi, aday sırası)
        # SINAYAN testler buna ihtiyaç duyar. Yamalı sürümle sınamak, kapının
        # KENDİ SAHTESİNİ doğrulaması olurdu.
        # ⚠️ Fonksiyon GÖVDESİNDE `from ... import masaustu_dizini` yapmak YETMEZ:
        # o satır test sırasında koşar ve YAMALI niteliği alır (ölçüldü). Yalnız
        # MODÜL SEVİYESİNDE import eden dosyalar (test_session_field_log.py)
        # orijinale bağlı kalır — çünkü o bağ toplama anında kurulur.
        mp.setattr(_sak, "_orijinal_masaustu_dizini", _sak.masaustu_dizini, raising=False)
        mp.setattr(_sak, "masaustu_dizini", lambda: (hedef, "test izolasyonu"), raising=False)
        # Y331: seans CSV'si artık kullanıcı klasörünün altında (`~/PEMF Vet/Seans CSV`) — o da GERÇEK eve yazılmaz.
        mp.setattr(_sak, "_orijinal_seans_csv_dizini", getattr(_sak, "seans_csv_dizini", None), raising=False)
        mp.setattr(_sak, "seans_csv_dizini", lambda: (hedef, "test izolasyonu"), raising=False)
        # Y342 (istem 63 YS3 e): İndir düğmeleri (`history_router._diske_kaydet`) `~/PEMF Vet/Raporlar`a yazar — gerçek eve yazılmaz.
        # Masaüstü sahtesinden AYRI dizin: "İndir yine masaüstüne yazıyor" gerilemesi testlerde görünür kalsın (aynı dizin olsaydı
        # eski çözücüye dönüş de yeşil geçerdi).
        raporlar = tmp_path / "sahte_raporlar"
        raporlar.mkdir(parents=True, exist_ok=True)
        mp.setattr(_sak, "_orijinal_raporlar_dizini", getattr(_sak, "raporlar_dizini", None), raising=False)
        mp.setattr(_sak, "raporlar_dizini", lambda: (raporlar, "test izolasyonu"), raising=False)
        # DS-08: ikisinin üst klasörü (`~/PEMF Vet`) — çözücü dizini OLUŞTURUR, gerçek evde oluşturulmaz.
        mp.setattr(_sak, "_orijinal_pemf_vet_dizini", getattr(_sak, "pemf_vet_dizini", None), raising=False)
        mp.setattr(_sak, "pemf_vet_dizini", lambda: (raporlar, "test izolasyonu"), raising=False)
    except Exception:
        pass

    # PDF raporları da masaüstüne yazar (`backend/server/src/pemf_backend/reports/pdf_report_generator._default_output_path`).
    # ⚠️ Bugün süitte sızıntı ÜRETMİYOR (masaüstünde test PDF'i yok) ama AYNI SINIF:
    # yolu burada da kapatmak, yarın bir testin rapor üretmesiyle sızıntının geri
    # gelmesini engeller. Sınıfı kapatmak, örneği kapatmaktan daha ucuzdur.
    try:
        from pemf_backend.reports.pdf_report_generator import PDFReportGenerator as _PDF

        _orijinal = _PDF._default_output_path

        def _izole_yol(self, prefix: str, name_hint: str = "") -> str:
            ham = _orijinal(self, prefix, name_hint)
            return str(hedef / Path(ham).name)

        mp.setattr(_PDF, "_default_output_path", _izole_yol, raising=False)
    except Exception:
        pass

    yield hedef
    if kayit is not None:
        # Sınıfın işlevi çağrılır: testin örnek üzerindeki `seans_bitti` yaması araya girmez. Kayıt nesnesi ileti yayımlamaz
        # (yayımlayan `api_server.update_live_session_state`).
        type(kayit).seans_bitti(kayit, "test bitti")
    mp.undo()


@pytest.fixture(autouse=True)
def _ack_bekcilerini_bosalt():
    """⚠️ ACK BEKÇİSİ SONRAKİ TESTE SIZAR — 2026-09-15'te CI'da ölçüldü (koşu 35005619586).

    ===========================================================================
    ARIZA
    ===========================================================================
    `windows-latest` matrisinde `test_KARSIT_KANIT_timeout_metni_DEGISMEDI` düştü.
    Kendi `uyarilar` listesinde BEŞ kayıt vardı ve kendi uyarısı ÜÇÜNCÜ sıradaydı:

        [('⚠️ Bobin 8: start onayı gelmedi …', 'warning'),      <- YABANCI
         ('⚠️ Bobin 8: start onayı gelmedi …', 'warning'),      <- YABANCI
         ('⚠️ Bobin 8: acil durdurma ESP onayı GELMEDİ …', 'error'),   <- kendi
         …]

    KÖK NEDEN: `_start_ack_izle_arka_planda` **daemon thread** açıyor
    (`start-ack-{coil}`) ve o thread `_START_ACK_TIMEOUT = 2.0` sn bekleyip
    `_push_notification` çağırıyor. Testler 2 sn'den KISA sürüyor → thread SONRAKİ
    testin içinde ateşliyor ve o an `_push_notification`'a takılı olan BAŞKA testin
    monkeypatch'ine yazıyor. E-stop bekçisi (`estop-ack-{coil}`) aynı desende.

    ⚠️ NEDEN YERELDE GEÇİYOR, CI'DA DÜŞÜYOR: tamamen ZAMANLAMA. Tam süit bu makinede
    iki kez yeşil geçti; CI runner'ının farklı hızında sıra kaydı. "Kararsız test"
    denip geçilecek sınıf DEĞİL — bu bir test-izolasyon arızası ve hangi testi
    vuracağı rastgele.

    ===========================================================================
    ⚠️ NEDEN TEARDOWN'DA (setup'ta değil)
    ===========================================================================
    Sızıntıyı ÜRETEN test kendi teardown'ında temizlemeli; sonraki testin setup'ına
    bırakmak, araya giren her fixture sırasında pencereyi açık bırakır. Ayrıca
    autouse conftest fixture'ı testin kendi `monkeypatch`inden ÖNCE kurulur, yani
    SONRA yıkılır → burada `_push_notification` artık GERÇEK fonksiyondur ve
    boşaltma kimsenin listesine yazmaz.

    ⚠️ THREAD ÖLDÜRÜLEMEZ (Python). Bu yüzden bekleyen `Event`'ler SET edilir →
    `_wait_ack` hemen döner → thread kendi akışını tamamlayıp biter; sonra `join`.
    Kayıt sözlüğü de temizlenir.
    """
    yield
    # H-8.1 (1-H incelemesi): yalnız `sys.modules`'tan — yıkımda içe aktarma modülü YÜKLER (yüklenmediyse bekçi de yoktur).
    _api = sys.modules.get("pemf_backend.api.api_server")
    if _api is None:
        return
    try:
        with _api._pending_acks_lock:
            for _giris in list(_api._pending_acks.values()):
                try:
                    _giris["event"].set()
                except Exception:
                    pass
            _api._pending_acks.clear()
    except Exception:
        pass
    for _t in list(threading.enumerate()):
        _ad = getattr(_t, "name", "") or ""
        if _ad.startswith(("start-ack-", "estop-ack-")) and _t.is_alive():
            try:
                _t.join(timeout=2.5)
            except Exception:
                pass
    try:  # 1-C i6-F-2/F-3: bobin başına "son START kimliği" haritası da sızmasın (bekçiler bittikten SONRA)
        with _api._pending_acks_lock:
            getattr(_api, "_son_start_kimligi", {}).clear()
    except Exception:
        pass


@pytest.fixture(autouse=True)
def _broker_kimlik_sondasini_durdur():
    """O-3.1 (1-H): `_start_mqtt_for_api` (ESP etkin) broker kimlik sondasını DAEMON iş parçacığında başlatır; broker'a
    ulaşamazsa `_SONDA_ARALIK_S` aralıkla yeniden dener ve sonunda UYARI yazar — ack bekçisi deseni: test bittikten sonra
    BAŞKA testin günlüğüne/yamasına yazabilirdi. Yıkımda durdurma olayı kurulur (bekleme biter, sonuç yazılmaz),
    iş parçacığı beklenir, olay temizlenir.
    ⚠️ H-8.1 (1-H incelemesi, 1-H §8 #11): modül İÇE AKTARILMAZ, yalnız `sys.modules`'tan okunur — yıkımdaki try/except'li
    `from pemf_backend.api import api_server` modül yüklü değilse onu YÜKLER (bugün `_lifespan_yan_etkilerini_engelle` oturum
    kurulumunda zaten yüklüyor; yıkım bunu varsaymamalı). Kapı alt süreçte:
    tools/ci/tests/test_conftest_teardown_no_api_server_H81.py. Modül yüklenmediyse sonda da başlamamıştır."""
    yield
    _api = sys.modules.get("pemf_backend.api.api_server")
    dur = getattr(_api, "_sonda_dur", None) if _api is not None else None
    if dur is None:
        return
    dur.set()
    try:
        for _t in list(threading.enumerate()):
            if getattr(_t, "name", "") == "BrokerKimlikSondasi" and _t.is_alive():
                _t.join(timeout=3.0)
    finally:
        dur.clear()


# ── O-A2-K.1 (2-A incelemesi): AI Pro DÖNGÜ İŞ PARÇACIĞI testten SIZMAZ ───────────────────────────────────────────
#
# ÖLÇÜLEN (2-A incelemesi, tanı eklentisi): `test_KRITIK_IG515_DONGU_…` biterken `ai-pro-dongu` YAŞIYORDU; iki test sonra
# döngünün kapanışı (`_ai_pro_loop` → `efield_live.set_context([])` + `seans_bitti`) süreç geneli E bağlamını sildi →
# `test_KARSIT_E07_em_fantom_OLCEKLI_kipte_baglam_KURULUR` zamanlamaya bağlı KIRMIZI. Testin `_ai_loop_active` bayrağını
# beklemesi döngünün BİTTİĞİNİ göstermez (bayrak durdurmada hemen iner, iş parçacığı bir tur daha yaşar).
# Yıkımda (testin kendi fikstürleri ve monkeypatch geri alındıktan SONRA): yaşayan döngü durdurulur, beklenir (kapanış
# yan etkisi BU testin yıkımında olur, sonrakine taşınmaz) ve test KIRMIZI yapılır — test döngüsünü kendisi beklemeli
# (`ai_pro_rig.dongu_bitir`). Modül içe AKTARILMAZ (H-8.1 dersi), yalnız `sys.modules`'tan okunur.
AI_PRO_DONGU_ADI = "ai-pro-dongu"


def ai_pro_dongu_sizinti_sorunu(air, is_parcaciklari, bekle: float = 10.0) -> str:
    """Gözcünün denetimi (test edilebilir saf işlev): yaşayan `ai-pro-dongu` varsa durdurur (`_ai_loop_active=False`),
    bekler ve sorunu döndürür; yoksa ''. Ölçüt iş parçacığının CANLILIĞIdır — bayrak değil (bayrak durdurmada hemen iner)."""
    canli = [t for t in is_parcaciklari if getattr(t, "name", "") == AI_PRO_DONGU_ADI and t.is_alive()]
    if not canli:
        return ""
    if air is not None:
        air._ai_loop_active = False
    for t in canli:
        t.join(timeout=bekle)
    kalan = sum(t.is_alive() for t in canli)
    return (
        f"O-A2-K.1: '{AI_PRO_DONGU_ADI}' iş parçacığı test sonunda YAŞIYORDU ({len(canli)}; beklemeden sonra {kalan}) — "
        "kapanışı sonraki testin süreç geneli durumunu (E bağlamı, seans) değiştirir; test döngüyü durdurup BEKLEMELİ "
        "(`ai_pro_rig.dongu_bitir`)"
    )


@pytest.fixture(autouse=True)
def _ai_pro_dongusu_sizmaz():
    yield
    sorun = ai_pro_dongu_sizinti_sorunu(sys.modules.get("pemf_backend.api.ai_router"), threading.enumerate())
    if sorun:
        pytest.fail(sorun, pytrace=False)


# ── D1.41 · B-10.243 · B-10.257: SEANS ve WATCHDOG NÖBETİ (ack bekçisi deseni) ─────────────────────────
#
# ÖLÇÜLEN (2026-10-01, tam süit + tanı eklentisi): 16 test `_active_session["is_active"]=True` bırakıyordu
# (test_session_lifecycle 6 · test_session_stop_verify 9 · test_live_state 1) — sonraki dosyanın ilk
# seans testi 409 alır ve "kararsız test" sanılır; süre-watchdog'u (bobini süre dolunca durduran TEK yazılım
# mekanizması) çalışıyorsa ARTIK BAŞKA bir testin seansını durdurur. Süreç geneli `time.sleep` yaması
# (test_sim_within_truth, B-10.257) ise o an uyuyan `session-watchdog`u KeyboardInterrupt ile öldürüyordu.
# Arka plan iş parçacıkları bugün süitte BAŞLAMIYOR (ölçüldü: `_bg_threads_started` hiçbir testte True
# değil) — ikinci kol bugün uykuda ama başlatan bir test eklendiğinde geçerlidir.
_WATCHDOG_OLUMU_BILDIRILDI = {"evet": False}


def uyku_nobetcisi_dongusu(uyku=None) -> None:
    """Sonsuza dek `time.sleep` ile uyur. Süreç geneli, FIRLATAN bir sleep yaması bu iş parçacığını öldürür —
    1-B bağımsız inceleme (i4): nöbetin watchdog kolu `_bg_threads_started` False iken (süitte HEP) uykudaydı;
    üç dosyadaki süreç geneli yama ölçülen biçimde uyuyan iş parçacığını öldürüyor ama nöbet susuyordu. Fırlatmayan
    yama (anında dönen sahte sleep) döngüyü döndürmesin diye kısa dönüşte olaya göre beklenir."""
    import time as _t

    bekle = threading.Event()
    while True:
        t0 = _t.monotonic()
        (uyku or _t.sleep)(0.005)  # kısa: testin kısa süreli yama penceresine denk gelsin
        if _t.monotonic() - t0 < 0.001:
            bekle.wait(0.005)


_UYKU_NOBETCISI = threading.Thread(target=uyku_nobetcisi_dongusu, daemon=True, name="nobetci-uyku")
_UYKU_NOBETCISI.start()
_UYKU_OLUMU_BILDIRILDI = {"evet": False}


@pytest.fixture(scope="session", autouse=True)
def _uyku_nobetcisi_OTURUM_SONU():
    """Ölüm SON testin teardown denetiminden sonra olursa da görünür olsun (oturum sonunda bir tur beklenir)."""
    yield
    _UYKU_NOBETCISI.join(0.05)
    if not _UYKU_NOBETCISI.is_alive() and not _UYKU_OLUMU_BILDIRILDI["evet"]:
        _UYKU_OLUMU_BILDIRILDI["evet"] = True
        pytest.fail(
            "D1.41 nöbeti (oturum sonu): süreç geneli `time.sleep` yaması nobetci-uyku'yu öldürdü", pytrace=False
        )


def seans_watchdog_nobet_sorunlari(api, is_parcaciklari) -> list[str]:
    """Nöbetin denetimi (test edilebilir saf işlev). `api`: pemf_backend.api.api_server benzeri; sızan aktif seans
    KAPATILIR (sonraki teste taşınmasın) ve raporlanır; watchdog ölümü süreçte YALNIZ BİR KEZ raporlanır."""
    sorunlar: list[str] = []
    try:
        with api._session_lock:
            if api._active_session.get("is_active") is True:
                api._active_session["is_active"] = False
                sorunlar.append(
                    f"aktif seans SIZDI (session_id={api._active_session.get('session_id')!r}) — test kendi seansını kapatmalı"
                )
    except Exception as e:  # noqa: BLE001
        sorunlar.append(f"seans durumu okunamadı: {e!r}")
    if getattr(api, "_bg_threads_started", False) and not _WATCHDOG_OLUMU_BILDIRILDI["evet"]:
        if not any(getattr(t, "name", "") == "session-watchdog" and t.is_alive() for t in is_parcaciklari):
            _WATCHDOG_OLUMU_BILDIRILDI["evet"] = True
            sorunlar.append("session-watchdog ÖLDÜ — bu testten sonra süre dolunca bobini durduran mekanizma YOK")
    return sorunlar


@pytest.fixture(autouse=True)
def _seans_ve_watchdog_nobeti():
    """Teardown'da (testin kendi fikstürleri yıkıldıktan SONRA): sızan aktif seans ya da ölü watchdog → KIRMIZI."""
    yield
    sorunlar: list[str] = []
    if not _UYKU_NOBETCISI.is_alive() and not _UYKU_OLUMU_BILDIRILDI["evet"]:
        _UYKU_OLUMU_BILDIRILDI["evet"] = True
        sorunlar.append(
            "süreç geneli `time.sleep` yaması UYUYAN iş parçacığını öldürdü (nobetci-uyku) — yamayı iş parçacığına "
            "yerel yap (`loop_one_turn.bir_tur_kos`)"
        )
    api = sys.modules.get("pemf_backend.api.api_server")
    if api is not None:
        sorunlar += seans_watchdog_nobet_sorunlari(api, threading.enumerate())
    if sorunlar:
        pytest.fail("D1.41 nöbeti: " + " · ".join(sorunlar), pytrace=False)


# ── 1-B (iii) · 1-A açık madde 13: ACL-KİLİTLİ düz-metin yedek ARTIĞI testin tmp'sinde KALMAZ ──────────────
#
# ÖLÇÜLEN (2026-10-01): emanet açıkken ürün `.plain.bak`'ı yalnız SYSTEM + Administrators'a kilitler; kullanıcı
# dosyayı OKUYAMAZ ve PowerShell `Remove-Item` onu SİLEMEZ (1-A temizliği bu yüzden `icacls /reset` istedi). Üst dizin
# kullanıcıya tam yetki verdiği için `os.unlink` / pytest `rm_rf` SİLER — "tmp rotasyonu kilitlenir" öncülü ölçümde
# DOĞRULANMADI; bu temizlik hijyendir (TEMP'te açılamayan düz-metin-biçimli yedek kalmasın). Teardown'da testin KENDİ
# tmp_path'i altındaki `*.plain.bak*` dosyaları silinir; silinemeyen kalırsa test KIRMIZI (sessiz artık yok).
# Yalnız tmp_path İSTEYEN testlerde çalışır.
@pytest.fixture(autouse=True)
def _acl_kilitli_duz_metin_yedek_ARTIGI_kalmaz(request):
    tmp = request.getfixturevalue("tmp_path") if "tmp_path" in request.fixturenames else None
    yield
    if tmp is None:
        return
    from pemf_testkit.acl_residue_cleanup import acl_kilitli_artiklari_temizle

    kalan = acl_kilitli_artiklari_temizle(tmp)
    if kalan:
        pytest.fail(f"1-B (iii): testin tmp'sinde SİLİNEMEYEN düz-metin yedek artığı: {kalan}", pytrace=False)
