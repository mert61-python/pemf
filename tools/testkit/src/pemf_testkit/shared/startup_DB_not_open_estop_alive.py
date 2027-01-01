# -*- coding: utf-8 -*-
"""`test_startup_DB_not_open_estop_alive` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import re
import sqlite3
from pathlib import Path

from pemf_testkit import TESTKIT_YOLU, kok
from pemf_testkit.script_subprocess import kostur, yalitik_ortam

KOK = kok()
_SQLITE_BASLIK = b"SQLite format 3\x00"
#: launcher `backend::db_hazir_mi` zaman aşımı 3 sn (launcher/core/src/backend.rs) — pay bırakılır.
#: Ölçülen (2026-10-01): kilitliyken 4–140 ms; 20+ koşuda BİR kez 2,0 sn (kaynağı ölçülemedi). Kilit yokken
#: (açılışta açılamayan DB her çağrıda yeniden denenince) ≥6 sn — eşik ikisini ayırır.
SAGLIK_SURE_SINIRI_SN = 2.5
_SURUCU = r"""
import sys
sys.path.insert(0, {testkit!r})
from pemf_testkit import subprocess_net_guard as _ag
sys.path.remove({testkit!r})
import json, os, shutil, time, traceback
sys.path[:0] = [{kok!r}, {backend!r}]
SENARYO = {senaryo!r}
sonuc = {{"run": False, "senaryo": SENARYO}}
# D2.46 (B-3.48) "binding_yok": sqlcipher3 binding YOK (paket eksik/bozuk) — urun importundan ONCE engellenir.
if SENARYO == "binding_yok":
    for _ad in ("sqlcipher3", "sqlcipher3.dbapi2", "pysqlcipher3", "pysqlcipher3.dbapi2"):
        sys.modules[_ad] = None

# 2-A inceleme A2-1.4 "ikinci_hesap": veri koku BASKA bir SID'e kilitli (ebeveyn icacls ile kurar). Bu surec dosyalarin
# SAHIBI oldugundan ortuk WRITE_DAC tasir (gercek ikinci hesapta YOK) -> ACL degistiren cagrilar sahip-olmayan hesaptaki gibi
# DUSER (kaydedilir). Kimlik kasasina yazim (servis, ad) KAYDEDILIR, deger tutulmaz — yeni anahtar uretimi gorunsun.
ACL = []
KASA = []
if SENARYO == "ikinci_hesap":
    import pemf_backend.security.file_acl as _fa

    def _acl_dusur(ad):
        def _f(*a, **k):
            ACL.append(ad)
            return False
        return _f
    _fa.lock_down_dir = _acl_dusur("dir")
    _fa.lock_down_file = _acl_dusur("file")
    import keyring as _kr
    _o_kr_set = _kr.set_password

    def _kr_set(s, n, v):
        KASA.append([s, n])
        return _o_kr_set(s, n, v)
    _kr.set_password = _kr_set

# Y118 "ag_kok": veri koku AG SURUCUSUNDE — surucu turu sorgusu (GetDriveTypeW sarmalayicisi, urunun EN ALT kati) DRIVE_REMOTE
# doner; geri kalan her sey gercek (main(), gunluk, /api/health).
if SENARYO == "ag_kok":
    import pemf_backend.common.path_utils as _pu
    _pu._surucu_turu = lambda kok: 4

# 2-A inceleme A2-1.1: urun zincirinin ILK ice aktarimi (headless_core -> patient_database -> pemf_backend.config) ICE
# AKTARMADA olurse de SONUC basilir — "cocuk sonuc basmadi" diye gizlenmesin (ACIL DURDUR ucu hic kurulmamistir).
try:
    import pemf_backend.headless_core as _hc_ilk  # noqa: F401
except BaseException as _e:
    sonuc["kacan"] = "ICE AKTARMADA: " + type(_e).__name__ + ": " + str(_e)[:300]
    sonuc["iz"] = traceback.format_exc()[-1500:]
    print("SONUC " + json.dumps(sonuc, default=str))
    sys.stdout.flush()
    os._exit(0)

gercek_move = shutil.move
KILIT = {{"aktif": True}}
if SENARYO.startswith("goc"):
    def _kalici_kilit(src, dst, *a, **k):
        # .enc.tmp -> db tasimasi HER denemede duser (Windows gecici kilit sinifinin KALICI hali);
        # goc_gecici_*: kilidi tutan (AV / yedekleme) KILIT["aktif"]=False olunca birakir.
        if str(src).endswith(".enc.tmp") and KILIT["aktif"]:
            raise PermissionError(32, "The process cannot access the file because it is being used by another process")
        return gercek_move(src, dst, *a, **k)
    shutil.move = _kalici_kilit

# Y43: goc girisimleri sayilir — bir girisim = `.enc.tmp -> db` tasimasi (girisimde 3 tasima var: db->.plain.bak,
# .enc.tmp->db, geri alma). sqlcipher_util ici GLOBAL arama -> modul ozniteligi yamasi tutar.
import pemf_backend.database.sqlcipher_util as _su
GOC = {{"deneme": 0, "suruyor": False}}
_o_tasi = _su._tasi_yeniden_dene
def _sayan_tasi(*a, **k):
    if not str(a[0] if a else k.get("kaynak", "")).endswith(".enc.tmp"):
        return _o_tasi(*a, **k)
    GOC["deneme"] += 1
    GOC["suruyor"] = True
    try:
        return _o_tasi(*a, **k)
    finally:
        GOC["suruyor"] = False
_su._tasi_yeniden_dene = _sayan_tasi
# Y43: arka plan yeniden deneme araliklari kisaltilir (urunde 5 sn -> 30 sn -> 2 dk) — kalici kilit
# senaryolarinda saglik/E-stop olcumleri denemeler SURERKEN alinir.
import pemf_backend.headless_core as _hc
_hc.HeadlessCore.DB_YENIDEN_DENEME_ARALIKLARI_SN = (0.1, 0.2, 0.3)

# 2-A (Y9): ACILIS STOP MUTABAKATI DB'siz kipte de kosmali — `startup-reconcile` is parcaciginin GERCEK
# HardwareController.stop_all_coils cagrisi SINIF duzeyinde sayilir (cekirdek kurulmadan once yamanir).
import threading as _th
from pemf_backend.device.hardware_controller import HardwareController as _HC
MUTABAKAT = {{"stop": 0}}
_o_hc_stop = _HC.stop_all_coils
def _hc_stop(self, *a, **k):
    if _th.current_thread().name == "startup-reconcile":
        MUTABAKAT["stop"] += 1
    return _o_hc_stop(self, *a, **k)
_HC.stop_all_coils = _hc_stop

# D2.24 (B-3.81 · Y9) "alter_kilitli": baska bir baglanti tedavi DB'sinin YAZMA kilidini tutar (yedekleyici / ikinci
# surec); eski semadaki eksik kolonun ALTER'i busy_timeout sonra `database is locked` verir. GERCEK kilit, sahte yok.
import sqlite3 as _sq
TUTUCU = {{"baglanti": None}}
TEDAVI_DB = os.path.join(os.environ["PEMF_DATA_DIR"], "PEMF_GUI", "pemf_treatment_history.db")
if SENARYO == "alter_kilitli":
    TUTUCU["baglanti"] = _sq.connect(TEDAVI_DB, isolation_level=None)
    TUTUCU["baglanti"].execute("BEGIN IMMEDIATE")

import pemf_backend.backend_service as bs
yan = []
bs._start_cloud_sync = lambda logger: yan.append("cloud_sync")
bs._start_update_checker_safe = lambda logger: yan.append("update_checker")
# FW_AUTO_UPDATE=0'da da manifesti GitHub'dan ÖLÇER (ağ) — Y1/Ö.4-Y2: testte koşturulmaz
bs._donanim_guncellemesi_safe = lambda core, logger: yan.append("donanim_guncellemesi")
bs._harden_secret_file_acls = lambda d, logger: yan.append("acl")
import pemf_backend.ai.heavy_import as _ai
_ai.torch_isit = lambda *a, **k: yan.append("torch")
import pemf_backend.network.auto_discovery as _ad
_ad._get_local_ip = lambda: "127.0.0.1"


class _Casus:
    should_exit = False
    force_exit = False

    def run(self):
        sonuc["run"] = True
        from fastapi.testclient import TestClient
        from pemf_backend.api import api_server as api
        c = TestClient(api.app, client=("127.0.0.1", 50077))
        sonuc["estop_rota"] = any(getattr(r, "path", "") == "/api/hardware/emergency_stop" for r in api.app.routes)
        hw = api.state.hardware
        sonuc["hc"] = type(hw).__name__
        sayac = {{"stop": 0, "update": 0}}
        _o_stop, _o_upd = hw.stop_all_coils, hw.update_coil
        def _stop():
            sayac["stop"] += 1
            return _o_stop()
        def _upd(*a, **k):
            sayac["update"] += 1
            return _o_upd(*a, **k)
        hw.stop_all_coils, hw.update_coil = _stop, _upd
        if SENARYO.startswith("goc"):
            _getter_olc(api)
        sonuc["saglik"] = []
        for _ in range(3):
            t0 = time.perf_counter()
            r = c.get("/api/health")
            g = r.json() if r.status_code == 200 else {{}}
            sonuc["saglik"].append({{"kod": r.status_code, "sure": time.perf_counter() - t0,
                                     "dbReady": g.get("dbReady"), "dbSebep": g.get("dbSebep"),
                                     "veriKokuAgda": g.get("veriKokuAgda")}})
        # Hasta listesi ucu (eşzamanlı uç, iş parçacığı havuzu): açılışta açılamayan hasta DB'si her istekte
        # yeniden denenmemeli. raise_server_exceptions=False: 5xx yanıt olarak ölçülür.
        t0 = time.perf_counter()
        r = TestClient(api.app, client=("127.0.0.1", 50078), raise_server_exceptions=False).get("/api/patients")
        sonuc["hastalar"] = {{"kod": r.status_code, "sure": time.perf_counter() - t0}}
        # KP-5 · 17: listenin 503 gerekçesi (ikinci hesapta "bağlantı" değil ERİŞİM iletisi beklenir)
        try:
            sonuc["hastalar"]["detail"] = (r.json() or {{}}).get("detail", "")
        except ValueError:
            sonuc["hastalar"]["detail"] = r.text[:200]
        t0 = time.perf_counter()
        r = c.post("/api/hardware/emergency_stop")
        sonuc["estop"] = {{"kod": r.status_code, "sure": time.perf_counter() - t0}}
        # D1.81 · Y4: acil durdurma MANDALLAR — yeni START'tan önce operatörün "Sıfırla"sı gerekir; DB'siz kipte de
        # çalışmalı (denetim izi yazılamaz, sıfırlama yine olur).
        r = c.post("/api/hardware/estop_mandali/sifirla", json={{"onay": True}})  # 1-C i3-F-6: bilinçli JSON (şablon: {{}} kaçış)
        sonuc["sifirla"] = {{"kod": r.status_code}}
        if SENARYO != "saglam":
            r = c.post("/api/session/start", json={{"mode": "Manuel", "frequency": 100, "duty": 40, "phase": 0,
                       "intensity": 0, "duration_minutes": 5, "coil_ids": [1], "patient_name": "D137"}})
            sonuc["seans"] = {{"kod": r.status_code, "detail": (r.json() or {{}}).get("detail", "")}}
            c.post("/api/session/stop", json={{}})
        sonuc["sayac"] = dict(sayac)
        # Y9: acilis STOP mutabakati (3 sn sonra `startup-reconcile`) DB'siz kipte de STM'e STOP verir.
        son = time.monotonic() + 10
        while MUTABAKAT["stop"] < 1 and time.monotonic() < son:
            time.sleep(0.05)
        sonuc["mutabakat_stop"] = MUTABAKAT["stop"]
        if SENARYO.startswith("goc_gecici"):
            _y43(c, api, sayac)
        if SENARYO == "alter_kilitli":
            _alter_iyilesme(c, api, sayac)


def _sema_kolonlari():
    k = _sq.connect(TEDAVI_DB)
    try:
        return [r[1] for r in k.execute("PRAGMA table_info(ai_analyses)")]
    finally:
        k.close()


def _alter_iyilesme(c, api, sayac):
    # D2.24: kilit SURERKEN kolon eklenmedi ve dosya yerinde; kilidi tutan BIRAKINCA (backend YENIDEN BASLATILMAZ)
    # arka plan yeniden acmasi kolonu ekler, dbReady true olur, eski seans okunur, seans KAYIT kapisini gecer.
    a = sonuc["alter"] = {{"sonra": []}}
    a["kolon_kilitliyken"] = "reviewed_at" in _sema_kolonlari()
    a["dosya_kilitliyken"] = os.path.exists(TEDAVI_DB)
    TUTUCU["baglanti"].execute("ROLLBACK")
    TUTUCU["baglanti"].close()
    son = time.monotonic() + 40
    while time.monotonic() < son:
        a["sonra"].append(_saglik_olc(c))
        if a["sonra"][-1]["dbReady"] is True:
            break
        time.sleep(0.2)
    a["kolon_sonra"] = "reviewed_at" in _sema_kolonlari()
    try:
        a["seanslar"] = [s.get("treatment_mode") for s in api._get_treatment_db().get_session_history(limit=10)]
    except Exception as e:
        a["seanslar"] = "HATA " + type(e).__name__ + ": " + str(e)[:200]
    r = c.post("/api/session/start", json={{"mode": "Manuel", "frequency": 100, "duty": 40, "phase": 0,
               "intensity": 0, "duration_minutes": 5, "coil_ids": [1], "patient_name": "D224"}})
    a["seans"] = {{"kod": r.status_code, "detail": str((r.json() or {{}}).get("detail", ""))[:200]}}
    a["update"] = sayac["update"]
    c.post("/api/session/stop", json={{}})


def _getter_olc(api):
    # Y43: arka plan goc denemesi SURERKEN (kilitli tasima beklemesinde) DB alicilari BEKLEMEMELI — kurucu modul
    # kilidi altinda kossaydi her get_* (olay dongusundeki cagiranlar dahil) ~6 sn bloklanirdi.
    son = time.monotonic() + 20
    while not GOC["suruyor"] and time.monotonic() < son:
        time.sleep(0.02)
    sonuc["deneme_surerken"] = GOC["suruyor"]
    from pemf_backend.database.patient_database import get_patient_database
    t0 = time.perf_counter()
    try:
        get_patient_database()
    except Exception:
        pass
    sonuc["pdb_sure"] = round(time.perf_counter() - t0, 3)
    t0 = time.perf_counter()
    api._get_treatment_db()
    sonuc["tdb_sure"] = round(time.perf_counter() - t0, 3)
    sonuc["deneme_sonra_hala"] = GOC["suruyor"]


def _saglik_olc(c):
    t0 = time.perf_counter()
    r = c.get("/api/health")
    g = r.json() if r.status_code == 200 else {{}}
    return {{"kod": r.status_code, "sure": round(time.perf_counter() - t0, 3), "dbReady": g.get("dbReady")}}


def _y43(c, api, sayac):
    y = sonuc["y43"] = {{"once": [], "sonra": []}}
    # Kilit SURERKEN: arka plan en az 2 kez yeniden denesin (acilis + 2). Saglik her an hizli, dbReady false.
    son = time.monotonic() + 30
    while GOC["deneme"] < 3 and time.monotonic() < son:
        y["once"].append(_saglik_olc(c))
        time.sleep(0.2)
    y["deneme_once"] = GOC["deneme"]
    KILIT["aktif"] = False  # kilidi tutan birakti — backend YENIDEN BASLATILMAZ
    son = time.monotonic() + 30
    while time.monotonic() < son:
        y["sonra"].append(_saglik_olc(c))
        if y["sonra"][-1]["dbReady"] is True:
            break
        time.sleep(0.2)
    y["deneme_sonra"] = GOC["deneme"]
    r = c.post("/api/session/start", json={{"mode": "Manuel", "frequency": 100, "duty": 40, "phase": 0,
               "intensity": 0, "duration_minutes": 5, "coil_ids": [1], "patient_name": "Y43"}})
    y["seans"] = {{"kod": r.status_code, "detail": str((r.json() or {{}}).get("detail", ""))[:200]}}
    y["update"] = sayac["update"]
    c.post("/api/session/stop", json={{}})
    # Goc edilen veri AYNI anahtarla okunur (yeni anahtar uretilmedi, dosya kaybolmadi)
    try:
        if SENARYO.endswith("hasta"):
            from pemf_backend.database.patient_database import get_patient_database
            db = get_patient_database()
        else:
            db = api._get_treatment_db()
        with db._get_connection() as cn:
            y["veri"] = cn.execute("SELECT ad FROM kayit").fetchone()[0]
    except Exception as e:
        y["veri"] = "HATA " + type(e).__name__ + ": " + str(e)[:200]


def _sunucu_casusu(app, args):
    # 1-B inceleme (i1/B2): GERÇEKTEN dinlenecek port ve keşfe yayınlanan port kaydedilir (launcher `--port`
    # önceliği main() düzeyinde ölçülür — yalnız parser değil).
    sonuc["dinlenen_port"] = args.port
    sonuc["yayinlanan_port"] = os.environ.get("PEMF_API_PORT")
    return _Casus()


bs._build_server = _sunucu_casusu
try:
    sonuc["rc"] = bs.main({argv!r})
except BaseException as e:
    sonuc["kacan"] = type(e).__name__ + ": " + str(e)[:300]
    sonuc["iz"] = traceback.format_exc()[-1500:]
sonuc["yan"] = yan
sonuc["acl"] = ACL
sonuc["kasa"] = KASA
sonuc["ag"] = _ag.ENGELLENEN
sonuc["alt"] = _ag.ALT_SURECLER
print("SONUC " + json.dumps(sonuc, default=str))
sys.stdout.flush()
os._exit(0)
"""


def _duz_db(yol: Path, tablo: str = "kayit") -> None:
    yol.parent.mkdir(parents=True, exist_ok=True)
    c = sqlite3.connect(str(yol))
    c.execute(f"CREATE TABLE {tablo} (ad TEXT)")
    c.execute(f"INSERT INTO {tablo} VALUES ('GocBekleyenHasta')")
    c.commit()
    c.close()


def _eski_semali_tedavi_db(app: Path) -> None:
    """D2.24: GERÇEK tedavi şeması + 1 seans; ardından yeni bir kolon (`ai_analyses.reviewed_at`) DÜŞÜRÜLÜR → sonraki açılış
    o kolonu ALTER ile eklemeye çalışır. Ebeveynde, anahtarsız (düz-metin) kurulur; çocukta bayrak 0."""
    from pemf_backend.database import treatment_history_db as thdb

    db = thdb.TreatmentHistoryDB(app)
    sid = db.start_session("AlterKilitliSeans")
    db.end_session(sid)
    db.close_connections()
    del db
    c = sqlite3.connect(str(app / "pemf_treatment_history.db"))
    try:
        c.execute("ALTER TABLE ai_analyses DROP COLUMN reviewed_at")
        c.commit()
    finally:
        c.close()


#: D2.45: DB'leri şifreleyen DOĞRU anahtar ve legacy kaynaktaki BAYAT anahtar (sentetik).
_K_DOGRU, _K_BAYAT = "D245-e2e-dogru-anahtar", "D245-e2e-bayat-anahtar"


def _sifreli_iki_db(app: Path, anahtar: str) -> None:
    """Hasta + tedavi DB'si ebeveynde GERÇEK sqlcipher3 ile `anahtar`la şifrelenir (`kayit` tablosunda 1 satır)."""
    from pemf_backend.database.sqlcipher_util import import_sqlcipher

    mod = import_sqlcipher()
    for ad in ("patients.db", "pemf_treatment_history.db"):
        kaynak = app / (ad + ".kaynak")
        _duz_db(kaynak)
        k = mod.connect(str(kaynak))
        try:
            hedef = str(app / ad).replace("'", "''")
            k.execute(f"ATTACH DATABASE '{hedef}' AS enc KEY '{anahtar}'")
            k.execute("SELECT sqlcipher_export('enc')")
            k.execute("DETACH DATABASE enc")
        finally:
            k.close()
        kaynak.unlink()
        assert (app / ad).read_bytes()[:16] != _SQLITE_BASLIK, f"ön koşul: {ad} şifreli kurulmalı"


def _sir_cozulemez_kur(app: Path, tmp_path: Path) -> None:
    """D2.45 (B-3.14 · Karar 6): iki DB DOĞRU anahtarla şifreli; sır dosyasındaki `sqlcipher_key` bu makinede
    ÇÖZÜLEMEZ (makine değişimi / Windows yeniden kurulumu); legacy `.sqlcipher_key` BAYAT. Dosya özetleri sonradan
    karşılaştırılmak üzere `d245_once.json`a yazılır."""
    _sifreli_iki_db(app, _K_DOGRU)
    (app / ".sqlcipher_key").write_text(_K_BAYAT, encoding="utf-8")
    onek = "DPAPI:" if os.name == "nt" else "MKEY:"
    blob = onek + base64.b64encode(b"D245 baska makinenin blobu " * 4).decode("ascii")
    (app / "pemf_secrets.json").write_text(
        json.dumps({"_version": 1, "auto": {"sqlcipher_key": blob}, "operator": {}, "embedded": {}}), encoding="utf-8"
    )
    ozet = {ad: hashlib.sha256((app / ad).read_bytes()).hexdigest() for ad in _D245_DOSYALAR}
    ozet["blob"] = blob
    (tmp_path / "d245_once.json").write_text(json.dumps(ozet), encoding="utf-8")


_D245_DOSYALAR = ("patients.db", "pemf_treatment_history.db", ".sqlcipher_key")
_D246_DOSYALAR = ("patients.db", "pemf_treatment_history.db")
_A21_DOSYALAR = ("patients.db", "pemf_treatment_history.db")


def _a21_kur(app: Path, tmp_path: Path, senaryo: str) -> None:
    """2-A inceleme A2-1.1 (D2.45 · Y9): iki DB DOĞRU anahtarla gerçekten şifreli; sır dosyası GERÇEKÇİ biçimde
    okunamaz — `sir_bozuk`: JSON yarıda kesilmiş (güç kesintisi / elle düzenleme); `sir_cozulemez_ikisi`: İKİ kritik
    anahtar da (`sqlcipher_key` + `patient_fernet_key`) bu makinede ÇÖZÜLEMEYEN DPAPI/MKEY blobu (makine değişimi /
    Windows yeniden kurulumu — ikisi aynı mekanizmayla sarıldığı için birlikte düşer). D2.45 kolu (`sir_cozulemez`)
    yalnız `sqlcipher_key`i çözülemez yapıyor, `patient_fernet_key` YOKTU → içe aktarmadaki ölüm görünmüyordu."""
    _sifreli_iki_db(app, _K_DOGRU)
    sir = app / "pemf_secrets.json"
    if senaryo == "sir_bozuk":
        sir.write_text('{"_version": 1, "auto": {"sqlcipher_key": "DPAPI:QUJD', encoding="utf-8")
    else:
        onek = "DPAPI:" if os.name == "nt" else "MKEY:"
        doc = {
            "_version": 1,
            "auto": {
                "sqlcipher_key": onek + base64.b64encode(b"A21 baska makinenin sqlcipher blobu " * 4).decode("ascii"),
                "patient_fernet_key": onek + base64.b64encode(b"A21 baska makinenin fernet blobu " * 4).decode("ascii"),
            },
            "operator": {},
            "embedded": {},
        }
        sir.write_text(json.dumps(doc), encoding="utf-8")
    ozet = {ad: hashlib.sha256((app / ad).read_bytes()).hexdigest() for ad in (*_A21_DOSYALAR, "pemf_secrets.json")}
    (tmp_path / "a21_once.json").write_text(json.dumps(ozet), encoding="utf-8")


_IKINCI_DOSYALAR = ("patients.db", "pemf_treatment_history.db", "pemf_secrets.json", "logs/backend_service.log")


def _ikinci_hesap_kur(app: Path, tmp_path: Path) -> None:
    """2-A inceleme A2-1.4 (B-3.51 · A-2A.1 · Y9): İLK hesabın kurulumu — iki DB doğru anahtarla gerçekten şifreli, sır
    dosyasında iki kritik anahtar bu makinenin GERÇEK DPAPI/MKEY'iyle sarılı, ilk hesabın günlüğü. Test bunu sonra BAŞKA bir
    SID'e kilitler (ikinci Windows hesabı OLUŞTURULMAZ)."""
    from pemf_backend.security import secrets_manager as sm

    _sifreli_iki_db(app, _K_DOGRU)
    alan = base64.urlsafe_b64encode(bytes(range(32, 64))).decode("ascii")
    doc = {
        "_version": 1,
        "auto": {"sqlcipher_key": sm._enc(_K_DOGRU, critical=True), "patient_fernet_key": sm._enc(alan, critical=True)},
        "operator": {},
        "embedded": {},
    }
    (app / "pemf_secrets.json").write_text(json.dumps(doc), encoding="utf-8")
    (app / "logs").mkdir()
    (app / "logs" / "backend_service.log").write_text("ilk hesabin gunlugu\n", encoding="utf-8")
    ozet = {ad: hashlib.sha256((app / ad).read_bytes()).hexdigest() for ad in _IKINCI_DOSYALAR}
    (tmp_path / "ikinci_once.json").write_text(json.dumps(ozet), encoding="utf-8")


def _binding_yok_kur(app: Path, tmp_path: Path) -> None:
    """D2.46 (B-3.48): iki DB at-rest anahtarıyla GERÇEKTEN şifreli, anahtar sır dosyasında OKUNUR; çocukta sqlcipher3
    YOK, bayrak 0 (B-3.45 yolu: bayrak servise ulaşmamış). Özetler `d246_once.json`a yazılır."""
    _sifreli_iki_db(app, _K_DOGRU)
    (app / "pemf_secrets.json").write_text(
        json.dumps({"_version": 1, "auto": {"sqlcipher_key": _K_DOGRU}, "operator": {}, "embedded": {}}),
        encoding="utf-8",
    )
    ozet = {ad: hashlib.sha256((app / ad).read_bytes()).hexdigest() for ad in _D246_DOSYALAR}
    (tmp_path / "d246_once.json").write_text(json.dumps(ozet), encoding="utf-8")


def _kur(tmp_path: Path, senaryo: str) -> tuple[dict, Path]:
    veri = tmp_path / "veri"
    app = veri / "PEMF_GUI"
    app.mkdir(parents=True, exist_ok=True)
    env = yalitik_ortam(tmp_path / "ev")
    env.update(
        {
            "PEMF_DATA_DIR": str(veri),
            "PEMF_DEVICE_IDENTITY_DIR": str(tmp_path / "kimlik"),
            "PEMF_CLOUD_PROVISION_PATH": str(tmp_path / "yok" / "provizyon.json"),
            "PEMF_CLOUD_PATIENT_SYNC": "0",
            "SUPABASE_URL": "http://127.0.0.1:9",
            "PEMF_LOG_DIR": str(tmp_path / "log"),
            "PEMF_ESP_ENABLED": "0",
            "PEMF_FW_AUTO_UPDATE": "0",
            "PEMF_HOTSPOT": "0",
            "PEMF_AI_WARMUP": "0",
            "PEMF_ENABLE_TUNNEL": "0",
            "PEMF_ENCRYPT_AT_REST": "1"
            if senaryo.startswith("goc")
            or senaryo in ("saglam", "sir_cozulemez", "sir_bozuk", "sir_cozulemez_ikisi", "ikinci_hesap")
            else "0",
        }
    )
    if senaryo in ("goc_hasta", "goc_gecici_hasta"):
        _duz_db(app / "patients.db")
    elif senaryo in ("goc_tedavi", "goc_gecici_tedavi"):
        _duz_db(app / "pemf_treatment_history.db")
    elif senaryo == "bozuk_ikisi":
        for ad in ("patients.db", "pemf_treatment_history.db"):
            (app / ad).write_bytes(b"BU BIR SQLITE DOSYASI DEGIL " * 64)
    elif senaryo == "bozuk_port":
        # 1-A açık madde 6 (kol D1.14 kapısında): launcher `--port` verir; ortamdaki bozuk port açılışı öldürmemeli.
        env["PEMF_API_PORT"] = "80O0"
    elif senaryo == "alter_kilitli":
        _eski_semali_tedavi_db(app)
    elif senaryo == "sir_cozulemez":
        _sir_cozulemez_kur(app, tmp_path)
    elif senaryo == "binding_yok":
        _binding_yok_kur(app, tmp_path)
    elif senaryo in ("sir_bozuk", "sir_cozulemez_ikisi"):
        _a21_kur(app, tmp_path, senaryo)
    elif senaryo == "ikinci_hesap":
        _ikinci_hesap_kur(app, tmp_path)
        env.pop("PEMF_LOG_DIR")  # gerçek günlük dizini türetimi (veri kökü) + %TEMP% düşüşü sınansın
    return env, app


#: Launcher biçimi (`launcher/core/src/backend.rs`: `--port` HER ZAMAN verilir).
ARGV_LAUNCHER = ["--host", "127.0.0.1", "--port", "51999", "--no-headless-services"]


def _kos(tmp_path: Path, senaryo: str, argv: list[str] | None = None) -> tuple[dict, Path]:
    env, app = _kur(tmp_path, senaryo)
    return _cocuk(tmp_path, env, senaryo, argv), app


def _cocuk(tmp_path: Path, env: dict, senaryo: str, argv: list[str] | None = None) -> dict:
    kod = _SURUCU.format(
        testkit=str(TESTKIT_YOLU),
        kok=str(KOK),
        backend=str(KOK / "backend" / "server" / "src"),
        senaryo=senaryo,
        argv=list(ARGV_LAUNCHER if argv is None else argv),
    )
    (tmp_path / "surucu.py").write_text(kod, encoding="utf-8")
    p = kostur([str(tmp_path / "surucu.py")], cwd=tmp_path, env=env, sure=420)
    for satir in p.stdout.splitlines():
        if satir.startswith("SONUC "):
            return json.loads(satir[len("SONUC ") :])
    raise AssertionError(f"çocuk sonuç basmadı (rc={p.returncode}); stderr sonu: {p.stderr[-1500:]}")


#: Çocuğun başlatmasına izin verilen alt süreçler (D1.14 ile aynı: `platform` sürüm sorgusu) + D2.79: `pemf_backend.security.file_acl`ın veri kökü
#: kilidi — YALNIZ onun tam komut biçimi (Users / Authenticated Users kaldırılır; SYSTEM, Administrators ve süreç SID'i verilir).
#: ⚠️ D2.79 öncesi bu kilit çocukta HİÇ koşmuyordu: yalıtık ortamda `USERNAME` yok → `getpass.getuser()` istisna → her
#: `keep_current_user=True` kilidi SESSİZCE düşüyordu (D-3.1'in ortam biçimi). SID ile kilit artık gerçekten uygulanıyor.
#: Yol BOŞLUKSUZ (`\S+`): eskiden `.+` idi — yol ile `/inheritance:r` arasına ek seçenek (`/T`, `/grant …`) sızabiliyordu.
#: Bozuk-bayrak aparatıyla AYNI desen (backend/server/tests/test_bad_numeric_flag_no_estop_kill.py) — biri değişirse öteki de.
_IZINLI_ALT_SUREC = re.compile(
    r"subprocess\.Popen:(?:"
    r'(?:[A-Za-z]:\\(?:[^"\\]+\\)*)?cmd\.exe /c "?ver"?'
    r"|icacls (?:[A-Za-z]:\\\S+|\x22[A-Za-z]:\\[^\x22]+\x22) /inheritance:r /remove:g \*S-1-5-32-545 /remove:g \*S-1-5-11"
    r"(?: /remove:g \*S-1-(?:1-0|5-4|2-0|2-1|5-32-546|5-7|5-2))*"  # E2-1.3: öbür geniş grupların açık ACE'leri de kaldırılır
    r" /grant:r \*S-1-5-18:(?:\(OI\)\(CI\))?F /grant:r \*S-1-5-32-544:(?:\(OI\)\(CI\))?F"
    r"(?: /grant:r \*S-1-5-(?:18|21-[0-9-]+):(?:\(OI\)\(CI\))?F)*"
    r")",
    re.IGNORECASE,
)


def _ortak_iddialar(s: dict) -> None:
    assert "kacan" not in s, (
        f"main()'den istisna KAÇTI — backend açılmadı, ACİL DURDUR ucu YOK: {s.get('kacan')}\n{s.get('iz', '')}"
    )
    assert s["run"] is True, f"server.run()'a ulaşılmadı: {s}"
    assert s["estop_rota"] is True and s["hc"] == "HardwareController", s
    assert s["estop"]["kod"] == 200 and s["sayac"]["stop"] >= 1, (
        f"ACİL DURDUR donanıma STOP vermedi: {s['estop']} {s['sayac']}"
    )
    assert s["estop"]["sure"] < SAGLIK_SURE_SINIRI_SN, f"ACİL DURDUR yanıtı {s['estop']['sure']:.2f} sn (bloklandı)"
    assert s["sifirla"]["kod"] == 200, f"mandal 'Sıfırla' bu kipte çalışmadı (D1.81 · Y4): {s['sifirla']}"
    # 2-A (Y9): açılış STOP mutabakatı (`startup-reconcile`, GERÇEK HardwareController) DB'siz kipte de koşar.
    assert s.get("mutabakat_stop", 0) >= 1, (
        f"açılış STOP mutabakatı STM'e STOP vermedi (10 sn içinde): {s.get('mutabakat_stop')} — önceki süreçten kalan "
        "bobin durumu temizlenmedi"
    )
    assert all(h["kod"] == 200 for h in s["saglik"]), f"sağlık ucu düştü: {s['saglik']}"
    yavas = [round(h["sure"], 2) for h in s["saglik"] if h["sure"] >= SAGLIK_SURE_SINIRI_SN]
    assert not yavas, (
        f"/api/health {yavas} sn — launcher 3 sn'de vazgeçip dbReady'yi 'bilinmiyor' sayar ve güncellemeyi "
        "ONAYLAR; olay döngüsü bloklandığı için ACİL DURDUR da gecikir (açılışta açılamayan DB yeniden deneniyor)"
    )
    assert s["ag"] == [], f"çocuk AĞA çıkmayı denedi (bekçi engelledi): {s['ag']}"
    assert all(_IZINLI_ALT_SUREC.fullmatch(a) for a in s["alt"]), f"izin listesi dışı alt süreç: {s['alt']}"
    assert s.get("rc") == 0, f"main() dönüş kodu {s.get('rc')}"
