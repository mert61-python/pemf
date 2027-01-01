# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""D1.37 · B-3.8 — AÇILIŞTA DB AÇILAMASA DA BACKEND AÇILIR (ACİL DURDUR dahil); DB'siz kısıtlı kip görünür.

ÖLÇÜLEN KUSUR: `HeadlessCore.__init__` hasta DB'sini (`get_patient_database`) ve tedavi DB'sini
(`get_session_manager` → `get_treatment_db`) SARMASIZ açıyordu. At-rest göçü dosya kilidine takılınca
(`.enc.tmp → db` taşıması kalıcı WinError 32) düz-metin DB `karantinaya_al`da `GocBekliyorHatasi`
verir (sahip kararı 3903ea9: düz-metin karantinaya ALINMAZ); istisna `backend_service.main()`'den
kaçıyor ve HİÇBİR uç açılmıyordu — ACİL DURDUR dahil. Aynı yol Karar-6 fail-closed `RuntimeError`'ları
için de geçerli (plan C1-7: düzeltme GENEL olmalı).

SÖZLEŞME (bu dosya ölçer, her senaryo AYRI çocuk süreçte, GERÇEK `main()`):
  1. `server.run()`'a ULAŞILIR; ACİL DURDUR rotası kayıtlı, `POST` 200 ve GERÇEK HardwareController'a
     STOP verilir.
  2. `/api/health` 200, `dbReady` **false** ve `dbSebep` nedeni söyler ("göç bekliyor"). HASTA DB'si
     tek başına göç beklese de `dbReady` false olur — launcher (`main.rs` `db_hazir_mi`) güncellemeyi
     ancak böyle GERİ ALIR; aksi hâlde onaylayıp `runtime.old`'u siler (plan D1.37 orkestratör notu).
  3. Sağlık yanıtı **launcher'ın 3 sn zaman aşımının çok altında** (< 2,5 sn): açılışta açılamayan DB
     İSTEK YOLUNDA yeniden denenmez. Denenseydi kalıcı kilitte her `/api/health` (async — olay
     döngüsünde) göçü ≥6 sn tekrar dener; launcher `None` ("bilinmiyor") alıp güncellemeyi ONAYLAR ve
     olay döngüsü bloklandığı için ACİL DURDUR isteği de gecikir.
     ⚠️ Y43 (sahip, D1.37 devamı): DB ARKA PLANDA (olay döngüsü dışı iş parçacığı) artan aralıklarla yeniden
     açılmaya çalışılır; bu dosyada aralıklar kısaltılır (çocukta sınıf özniteliği) → kalıcı kilit
     senaryolarında sağlık/E-stop ölçümleri arka plan denemeleri SÜRERKEN alınır. Geçici kilit senaryosu
     (`goc_gecici_*`): kilit kalkınca `dbReady` YENİDEN BAŞLATMADAN true olur, seans başlar, veri aynı
     anahtarla okunur, yeni anahtar üretilmez, karantina yok.
  4. STM seansı **503** (kayıtsız tedavi başlamaz) ve donanıma `update_coil` GİTMEZ.
  5. Düz-metin DB **yerinde ve düz-metin** kalır; `.acilamadi-*` karantina kopyası YOK.
  6. Karşıt: sağlam kurulumda aynı aparatla `dbReady` TRUE (aparat ve kilit yanlış alarm vermez).

⚠️ AĞ: çocukta `tools/testkit/src/pemf_testkit/subprocess_net_guard.py` ürün importundan ÖNCE yüklenir; her koşuda engellenen ağ
denemesi = [] ölçülür. Ağa çıkan yan alt sistemler (bulut senkronu, güncelleme denetleyicisi, donanım
güncellemesi denetimi — `PEMF_FW_AUTO_UPDATE=0`'da da manifesti GitHub'dan ölçer) ve
torch ısıtması çocukta KAYITÇI ile değiştirilir; yerel IP sondası (8.8.8.8 hilesi) loopback döner;
ACL sertleştirmesi (`.plain.bak`/anahtar dosyalarını SYSTEM'e kilitler → tmp silinemez) kaydedilir
ama uygulanmaz. Ölçülen zincir (HeadlessCore → api_server → sağlık/E-stop/seans) DEĞİŞTİRİLMEZ.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import sqlite3
import subprocess
from pathlib import Path

import pytest

from pemf_testkit import kok
from pemf_testkit.shared.startup_DB_not_open_estop_alive import (
    _A21_DOSYALAR,
    _D245_DOSYALAR,
    _D246_DOSYALAR,
    _IKINCI_DOSYALAR,
    _SQLITE_BASLIK,
    SAGLIK_SURE_SINIRI_SN,
    _cocuk,
    _kos,
    _kur,
    _ortak_iddialar,
)

KOK = kok()


def _sqlcipher_var() -> bool:
    from pemf_backend.database.sqlcipher_util import import_sqlcipher

    return import_sqlcipher() is not None


#: Kimliksiz uçlara (auth-muaf `/api/health`, seans 503 detayı) ÇIKMAMASI gerekenler: dosya yolu ve ham istisna metni.
_SIZINTI = (
    "\\",
    "/",
    ".db",
    "WinError",
    "PermissionError",
    "initialization failed",
    "file is not a database",
    "Traceback",
)


def _deneme_surerken_iddialari(s: dict) -> None:
    """Y43: ölçüm, arka plan göç denemesi kilitli taşımada BEKLERKEN alındı ve DB alıcıları beklemedi."""
    assert s["deneme_surerken"], "arka planda yeniden deneme BAŞLAMADI (20 sn içinde göç girişimi yok)"
    sureler = {k: s[k] for k in ("pdb_sure", "tdb_sure")}
    assert s["deneme_sonra_hala"], (
        f"DB alıcısı arka plan göç denemesi BİTENE KADAR BEKLEDİ {sureler} — kurucu modül kilidi altında koşuyor "
        "(olay döngüsündeki her `get_*` çağıranı ~6 sn bloklanır)"
    )
    yavas = {k: s[k] for k in ("pdb_sure", "tdb_sure") if s[k] >= SAGLIK_SURE_SINIRI_SN}
    assert not yavas, (
        f"arka plan göç denemesi sürerken DB alıcısı BEKLEDİ {yavas} — kurucu modül kilidi altında koşuyor"
    )


def _db_yok_iddialari(s: dict, sebep_kalibi: str, kok: Path) -> None:
    for h in s["saglik"]:
        assert h["dbReady"] is False, (
            f"DB açılamadı ama dbReady={h['dbReady']} — launcher güncellemeyi ONAYLAR: {s['saglik']}"
        )
        assert h["dbSebep"] and re.search(sebep_kalibi, h["dbSebep"], re.IGNORECASE), (
            f"dbSebep nedeni söylemiyor ({sebep_kalibi!r}): {h['dbSebep']!r}"
        )
    assert s["seans"]["kod"] == 503 and "kayıt" in s["seans"]["detail"].lower(), f"DB'siz seans: {s['seans']}"
    assert re.search(sebep_kalibi, s["seans"]["detail"], re.IGNORECASE), f"seans reddi NEDENİ söylemiyor: {s['seans']}"
    assert s["sayac"]["update"] == 0, f"DB'siz kipte STM bobini sürülmeye çalışıldı ({s['sayac']['update']})"
    assert s["hastalar"]["sure"] < SAGLIK_SURE_SINIRI_SN, (
        f"/api/patients {s['hastalar']['sure']:.1f} sn — açılışta açılamayan hasta DB'si her istekte yeniden deneniyor"
    )
    # 1-B bağımsız inceleme (i2): metin operatör içindir — YOL ve istisna ayrıntısı kimliksiz uca SIZMAZ (ölçüldü:
    # `{exc}` / `@ {app_data_dir}` eklenince kapı yeşildi) …
    for metin in [h["dbSebep"] for h in s["saglik"]] + [s["seans"]["detail"]]:
        sizan = [p for p in _SIZINTI if p in metin] + ([str(kok)] if str(kok) in metin else [])
        assert not sizan, f"dbSebep/seans detayı ayrıntı SIZDIRIYOR {sizan}: {metin!r}"
    # … ve kök neden zinciri YALNIZ günlüktedir: o satır silinirse saha teşhisi kaybolur (ölçüldü: kapı yeşildi).
    gunluk = (kok / "log" / "backend_service.log").read_text(encoding="utf-8", errors="replace")
    assert "DB'SİZ (kısıtlı) açılıyor" in gunluk and "Traceback" in gunluk, (
        "açılış DB hatası günlüğe izle (Traceback) YAZILMADI — sebep metni bilinçli ayrıntısız, teşhis yalnız günlükte"
    )


def _duz_metin_yerinde(app: Path, ad: str) -> None:
    """Çocuk süreç, arka plandaki göç denemesi iki taşımanın arasındayken kapanmış olabilir (`db` yok, veri `.plain.bak`ta); sonraki açılışın
    ilk işi onu geri koymaktır → sahadaki gibi önce o koşar. Dosya yerindeyse hiçbir şey yapmaz."""
    from pemf_backend.database.sqlcipher_util import _yarim_goc_toparla

    db = app / ad
    _yarim_goc_toparla(str(db))
    assert db.exists(), f"{ad} YERİNDE DEĞİL — düz-metin DB taşındı (sahip kararı: karantina YOK)"
    assert db.read_bytes()[:16] == _SQLITE_BASLIK, f"{ad} artık düz-metin değil (dokunuldu)"
    c = sqlite3.connect(str(db))
    try:
        assert c.execute("SELECT ad FROM kayit").fetchone()[0] == "GocBekleyenHasta"
    finally:
        c.close()
    karantina = sorted(p.name for p in app.glob("*.acilamadi-*"))
    assert karantina == [], f"karantina kopyası oluştu: {karantina}"


@pytest.mark.parametrize("senaryo", ["goc_hasta", "goc_tedavi"])
def test_KRITIK_goc_bekleyen_DB_backendi_OLDURMEZ_dbReady_FALSE_karantina_YOK(tmp_path, senaryo):
    if not _sqlcipher_var():
        pytest.skip("sqlcipher3 yok — göç senaryosu kurulamaz (GENEL kol bozuk_ikisi'nde koşar)")
    s, app = _kos(tmp_path, senaryo)
    _ortak_iddialar(s)
    _db_yok_iddialari(s, r"g[öo]ç", tmp_path)
    _deneme_surerken_iddialari(s)
    _duz_metin_yerinde(app, "patients.db" if senaryo == "goc_hasta" else "pemf_treatment_history.db")


def test_KRITIK_GENEL_bozuk_DB_RuntimeError_de_backendi_OLDURMEZ(tmp_path):
    """C1-7: yalnız `GocBekliyorHatasi`'nı yakalayan dar düzeltme Karar-6 / bozuk dosya `RuntimeError`larında
    backend'i (ve E-stop'u) öldürmeye devam ederdi."""
    s, app = _kos(tmp_path, "bozuk_ikisi")
    _ortak_iddialar(s)
    _db_yok_iddialari(s, r"a[çc][ıi]lamad[ıi]", tmp_path)
    for ad in ("patients.db", "pemf_treatment_history.db"):
        assert (app / ad).read_bytes().startswith(b"BU BIR SQLITE"), f"{ad}: bozuk dosyaya DOKUNULDU"


def test_KRITIK_D224_ALTER_KILITLIYKEN_backend_DBSIZ_acilir_kilit_kalkinca_KOLON_eklenir(tmp_path):
    """D2.24 (B-3.81 · Y9) UÇTAN UCA: yeni kolonun ilk açılışında tedavi DB'sinin yazma kilidi başka bir bağlantıda
    (gerçek `BEGIN IMMEDIATE`). Eskiden `_safe_add_column` `database is locked`ı YUTUYORDU → DB KOLONSUZ açılıyor,
    `dbReady` TRUE, seans başlıyor, kolonu yazan kayıt "no such column" ile düşüyordu (ölçüldü). Artık açılış görünür
    biçimde durur: backend DB'siz KISITLI kipte (ACİL DURDUR + açılış STOP mutabakatı + hızlı sağlık ucu, seans 503,
    yeni anahtar ÜRETİLMEZ, dosya yerinde, karantina YOK); kilit kalkınca YENİDEN BAŞLATMADAN arka planda açılır, kolon
    eklenir, eski seans okunur, yeni seans başlar."""
    s, app = _kos(tmp_path, "alter_kilitli")
    _ortak_iddialar(s)
    _db_yok_iddialari(s, r"a[çc][ıi]lamad[ıi]", tmp_path)
    a = s["alter"]
    assert a["kolon_kilitliyken"] is False and a["dosya_kilitliyken"] is True, f"kurgu/dosya: {a}"
    assert any(h["dbReady"] is True for h in a["sonra"]), (
        f"kilit kalkınca dbReady true OLMADI (40 sn): {a['sonra'][-3:]}"
    )
    assert a["kolon_sonra"] is True, "kilit kalkınca kolon EKLENMEDİ"
    assert a["seanslar"] == ["AlterKilitliSeans"], f"eski seans kaydı okunamadı: {a['seanslar']}"
    # Kayıt kapısı GEÇİLDİ: bobin sürülmeye çalışıldı (çocukta STM kartı yok → ürün "hiçbir bobin komutu kabul etmedi"
    # 503'ünü verir — Y43 kolundaki ölçütün aynısı; kayıt/DB nedeni OLMAMALI).
    assert a["update"] >= 1, f"DB iyileşti ama seans kayıt kapısında kaldı (bobin sürülmedi): {a['seans']}"
    assert not re.search(r"kay[ıi]t|veritaban|a[çc][ıi]lamad", a["seans"]["detail"], re.IGNORECASE), (
        f"iyileşme sonrası seans hâlâ KAYIT/DB nedeniyle reddedildi: {a['seans']}"
    )
    assert sorted(p.name for p in app.glob("*.acilamadi-*")) == [], (
        "kilit anahtar uyuşmazlığı değil — karantina OLMAMALI"
    )
    gunluk = (tmp_path / "log" / "backend_service.log").read_text(encoding="utf-8", errors="replace")
    assert "ai_analyses.reviewed_at kolonu eklenemedi" in gunluk, (
        "kök neden (eklenemeyen kolon + kilit) günlüğe YAZILMADI"
    )
    assert "Yeni SQLCipher anahtari uretildi" not in gunluk, "DB'siz kipe düşerken YENİ ANAHTAR üretildi (Y9 ihlali)"


def test_KRITIK_D245_SIR_COZULEMEZKEN_backend_DBSIZ_acilir_YENI_ANAHTAR_yok_KARANTINA_yok(tmp_path):
    """D2.45 (B-3.14 · Karar 6 · Y9) UÇTAN UCA, GERÇEK `main()`: sır dosyasındaki at-rest anahtarı bu makinede
    çözülemiyor, legacy `.sqlcipher_key` BAYAT. Eskiden tedavi DB'si RuntimeError'u yutup bayat legacy anahtara
    düşüyor, kurtarılabilir geçmişi `.acilamadi-*` olarak KARANTİNAYA alıp yerine bayat anahtarla BOŞ DB kuruyordu
    (ölçüldü). Şimdi backend DB'siz KISITLI kipte açılır (ACİL DURDUR + açılış STOP mutabakatı + hızlı sağlık ucu,
    seans 503); arka plan yeniden açma denemeleri de YENİ ANAHTAR ÜRETMEZ; iki DB, legacy anahtar dosyası ve
    çözülemeyen sır DEĞİŞMEZ, karantina YOK."""
    if not _sqlcipher_var():
        pytest.skip("sqlcipher3 yok — şifreli DB senaryosu kurulamaz")
    s, app = _kos(tmp_path, "sir_cozulemez")
    _ortak_iddialar(s)
    _db_yok_iddialari(s, r"a[çc][ıi]lamad[ıi]", tmp_path)
    assert sorted(p.name for p in app.glob("*.acilamadi-*")) == [], (
        "sır çözülemezken veritabanı KARANTİNAYA alındı (legacy adayla uyuşmazlık kararı — B-3.14)"
    )
    once = json.loads((tmp_path / "d245_once.json").read_text(encoding="utf-8"))
    degisen = [ad for ad in _D245_DOSYALAR if hashlib.sha256((app / ad).read_bytes()).hexdigest() != once[ad]]
    assert degisen == [], f"fail-closed açılışta veri/anahtar dosyasına DOKUNULDU: {degisen}"
    sir = json.loads((app / "pemf_secrets.json").read_text(encoding="utf-8"))
    assert sir["auto"]["sqlcipher_key"] == once["blob"], "çözülemeyen sır EZİLDİ (yeni anahtar üretildi)"
    gunluk = (tmp_path / "log" / "backend_service.log").read_text(encoding="utf-8", errors="replace")
    assert "Yeni SQLCipher anahtari uretildi" not in gunluk, "DB'siz kipe düşerken YENİ ANAHTAR üretildi (Y9 ihlali)"
    # 2-A inceleme A2-1.5: silinen eski log metni yerine legacy adayın DB'yi AÇTIĞI satır (gerçek işaret).
    assert "LEGACY anahtarla acildi" not in gunluk and "legacy yola" not in gunluk, (
        "birincil anahtar OKUNAMAZKEN tedavi DB'si legacy adayla AÇILDI (Karar 6 ihlali)"
    )
    assert "Sır çözülemedi (sqlcipher_key)" in gunluk, "fail-closed nedeni (çözülemeyen sır) günlükte YOK"


def test_KRITIK_D246_BINDING_YOKKEN_sifreli_DB_KARANTINAYA_alinmaz_backend_DBSIZ_acilir(tmp_path):
    """D2.46 (B-3.48 · Y9) UÇTAN UCA, GERÇEK `main()`: iki DB at-rest anahtarıyla şifreli, anahtar sırda okunur, ama
    çocukta sqlcipher3 binding YOK ve bayrak 0. Eskiden hasta DB'si düz bağlantının "file is not a database"ını
    uyuşmazlık sayıp sağlam şifreli dosyayı KARANTİNAYA alıyor, yerine DÜZ-METİN DB kuruyordu. Şimdi backend DB'siz
    KISITLI kipte açılır (ACİL DURDUR + açılış STOP mutabakatı + hızlı sağlık ucu, seans 503); iki DB değişmez,
    karantina YOK, yeni anahtar üretilmez."""
    if not _sqlcipher_var():
        pytest.skip("sqlcipher3 yok — şifreli DB senaryosu kurulamaz")
    s, app = _kos(tmp_path, "binding_yok")
    _ortak_iddialar(s)
    _db_yok_iddialari(s, r"a[çc][ıi]lamad[ıi]", tmp_path)
    assert sorted(p.name for p in app.glob("*.acilamadi-*")) == [], (
        "binding YOKKEN şifreli veritabanı KARANTİNAYA alındı (B-3.48)"
    )
    once = json.loads((tmp_path / "d246_once.json").read_text(encoding="utf-8"))
    degisen = [ad for ad in _D246_DOSYALAR if hashlib.sha256((app / ad).read_bytes()).hexdigest() != once[ad]]
    assert degisen == [], f"binding yokken şifreli DB'ye DOKUNULDU (yerine düz-metin DB?): {degisen}"
    gunluk = (tmp_path / "log" / "backend_service.log").read_text(encoding="utf-8", errors="replace")
    assert "sqlcipher3 binding YOK" in gunluk, "fail-closed nedeni (binding yok) günlükte YOK"
    assert "Yeni SQLCipher anahtari uretildi" not in gunluk


@pytest.mark.parametrize("senaryo", ["sir_bozuk", "sir_cozulemez_ikisi"])
def test_KRITIK_A21_SIR_BOZUK_ya_da_IKI_ANAHTAR_COZULEMEZKEN_backend_ICE_AKTARMADA_OLMEZ_DBSIZ_acilir(
    tmp_path, senaryo
):
    """2-A inceleme A2-1.1 (D2.45 · Y9 · Ö.4-Y8) UÇTAN UCA, GERÇEK `main()`: planın D2.45 kapısı "bozuk sırla açılışta
    POST E-stop 200 ve STM STOP". `pemf_backend.config`in modül düzeyi `ConfigManager()`ı alan anahtarını İÇE AKTARMADA
    alıyordu → sır dosyası bozukken ya da `patient_fernet_key` çözülemezken fail-closed `RuntimeError`
    `backend_service` → `headless_core` → `patient_database` içe aktarmasından kaçıyor, backend HİÇ açılmıyordu:
    ACİL DURDUR, sağlık ucu, açılış STOP mutabakatı ve günlük YOK (ölçüldü — veri sağlam ama cihaz kör). Şimdi backend
    DB'siz KISITLI kipte açılır (seans 503), iki DB değişmez, karantina YOK, YENİ ANAHTAR ÜRETİLMEZ (sır dosyası ezilmez
    / yeniden kurulmaz), neden günlükte."""
    if not _sqlcipher_var():
        pytest.skip("sqlcipher3 yok — şifreli DB senaryosu kurulamaz")
    s, app = _kos(tmp_path, senaryo)
    _ortak_iddialar(s)
    _db_yok_iddialari(s, r"a[çc][ıi]lamad[ıi]", tmp_path)
    assert sorted(p.name for p in app.glob("*.acilamadi-*")) == [], "sır okunamazken veritabanı KARANTİNAYA alındı"
    once = json.loads((tmp_path / "a21_once.json").read_text(encoding="utf-8"))
    degisen = [ad for ad in _A21_DOSYALAR if hashlib.sha256((app / ad).read_bytes()).hexdigest() != once[ad]]
    assert degisen == [], f"sır okunamazken veri dosyasına DOKUNULDU: {degisen}"
    sir = app / "pemf_secrets.json"
    if senaryo == "sir_cozulemez_ikisi":
        assert hashlib.sha256(sir.read_bytes()).hexdigest() == once["pemf_secrets.json"], (
            "çözülemeyen sır dosyası DEĞİŞTİ (yeni anahtar üretildi / ezildi)"
        )
    else:
        # Bozuk dosya kanıt olarak `.corrupt.<zaman>` adına alınır (bilinçli, kapı: test_bozuk_sir_dosyasi_kalici_…);
        # yerine YENİ sır dosyası (= yeni anahtarlar) KURULMAMALI.
        assert not sir.exists(), "bozuk sırın yerine YENİ sır dosyası kuruldu (yeni anahtar üretildi)"
        assert list(app.glob("pemf_secrets.json.corrupt.*")), "bozuk sır kanıt olarak saklanmadı"
    gunluk = (tmp_path / "log" / "backend_service.log").read_text(encoding="utf-8", errors="replace")
    assert "Yeni SQLCipher anahtari uretildi" not in gunluk and "Yeni RASTGELE Fernet" not in gunluk, (
        "sır okunamazken YENİ ANAHTAR üretildi (Y9 ihlali)"
    )
    assert re.search(r"S[ıi]r [çc][öo]z[üu]lemedi|BOZUK|karantina kaniti", gunluk), "sır hatasının nedeni günlükte YOK"


@pytest.mark.skipif(os.name != "nt", reason="Windows ACL (icacls) benzetimi")
def test_KRITIK_A14_IKINCI_HESAP_veri_koku_KILITLI_backend_DBSIZ_acilir_gunluk_TEMPe_yeni_anahtar_YOK(tmp_path):
    """2-A inceleme A2-1.4 (D2.45 · B-3.51 · A-2A.1 · Y9) UÇTAN UCA, GERÇEK `main()`: veri kökü ilk Windows hesabının
    ACL'ine kilitli (benzetim: `icacls /inheritance:r /grant:r *S-1-5-19:(OI)(CI)(F)` — bu kullanıcı listeleyemez/okuyamaz/
    yazamaz; ikinci hesap OLUŞTURULMAZ). D2.45'in birim kapısı günlük dizini ölüm noktasını yalnız "dizin yerinde DOSYA"
    (`FileExistsError`) ile ölçüyordu; ikinci hesabın GERÇEK hatası `PermissionError` (WinError 5) — düşüş yalnız
    `FileExistsError`ı yakalasa 40 kapı yeşil kalıyordu (ölçüldü), backend sebepsiz ölürdü. Beklenen: backend DB'siz KISITLI
    kipte açılır (ACİL DURDUR + açılış STOP mutabakatı + hızlı sağlık ucu, seans 503), günlük kullanıcının TEMP'ine düşer ve
    nedeni söyler, YENİ ANAHTAR üretilmez / kimlik kasasına yazılmaz, ilk hesabın dosyaları DEĞİŞMEZ, karantina YOK."""
    if not _sqlcipher_var():
        pytest.skip("sqlcipher3 yok — şifreli DB senaryosu kurulamaz")
    env, app = _kur(tmp_path, "ikinci_hesap")
    kilit = subprocess.run(
        ["icacls", str(app), "/inheritance:r", "/grant:r", "*S-1-5-19:(OI)(CI)(F)", "/T", "/C"], capture_output=True
    )
    try:
        try:
            os.listdir(app)
            erisim = "LISTELENDI"
        except PermissionError:
            erisim = "REDDEDILDI"
        assert erisim == "REDDEDILDI", f"benzetim kurulamadı (icacls rc={kilit.returncode}): veri kökü listelenebiliyor"
        s = _cocuk(tmp_path, env, "ikinci_hesap")
    finally:
        geri = subprocess.run(["icacls", str(app), "/reset", "/T", "/C"], capture_output=True)
    assert geri.returncode == 0 and os.listdir(app), "veri kökünün ACL'si geri ALINAMADI"
    _ortak_iddialar(s)
    # KP-5 · 18: #22 (`a4b18def`) ikinci hesapta nedeni "açılamadı"dan EYLEM söyleyen erişim iletisine çevirdi (`sistem.db.erisimYok`:
    # "… erişimi yok — başlatıcıdaki paylaşım kartıyla erişim verin."). KRİTİK amaç aynı: DB'siz kip + operatöre NEDEN + EYLEM.
    # (İH kapısı bu dosyayı kaçırdı: test değişen koda yalnız alt süreçteki gerçek `main()` ile ulaşır ve eski metni regex'le
    # bekler — değişen ad / katalog anahtarıyla kurulan grep kapı listesi onu SEÇMEZ; bkz. KAPSAM.md KP-5 · 18.)
    for h in s["saglik"]:
        assert h["dbReady"] is False, s["saglik"]
        assert re.search(r"eri[şs]imi yok", h["dbSebep"] or "") and re.search(r"payla[şs][ıi]m", h["dbSebep"] or ""), (
            f"ikinci hesapta neden ERİŞİM + EYLEM (paylaşım kartı) söylemiyor: {h['dbSebep']!r}"
        )
        assert not re.search(r"a[çc][ıi]lamad[ıi]", h["dbSebep"] or ""), (
            "erişim sorunu 'açılamadı' (bozukluk) gibi söyleniyor"
        )
    # KP-5 · 17 (İH #22 kalıntısı): hasta listesi de AYNI erişim nedenini söyler (sağlık nedeniyle tek kaynak) — "bağlantı / veritabanı
    # açılamıyor" değil; arayüz 503 gerekçesini gösterir (PatientScreen).
    hl = s["hastalar"]
    assert hl["kod"] == 503 and hl["detail"] == s["saglik"][0]["dbSebep"], (
        f"ikinci hesapta hasta listesi erişim nedenini söylemiyor: {hl} · sağlık: {s['saglik'][0]['dbSebep']!r}"
    )
    assert s["seans"]["kod"] == 503 and "kayıt" in s["seans"]["detail"].lower(), f"DB'siz seans: {s['seans']}"
    assert s["sayac"]["update"] == 0, f"DB'siz kipte STM bobini sürülmeye çalışıldı ({s['sayac']['update']})"
    once = json.loads((tmp_path / "ikinci_once.json").read_text(encoding="utf-8"))
    degisen = [ad for ad in _IKINCI_DOSYALAR if hashlib.sha256((app / ad).read_bytes()).hexdigest() != once[ad]]
    assert degisen == [], f"ikinci hesap ilk hesabın dosyalarına DOKUNDU: {degisen}"
    assert sorted(p.name for p in app.glob("*.acilamadi-*")) == [], "erişilemeyen veri kökünde karantina"
    assert s["kasa"] == [], f"ikinci hesapta YENİ ANAHTAR kimlik kasasına yazıldı (Karar 6 · Y9): {s['kasa']}"
    gunluk = Path(env["TEMP"]) / "PEMF_GUI" / "logs" / "backend_service.log"
    assert gunluk.exists(), "günlük yedek dizine (%TEMP%) düşmedi — günlük dizini yazılamayınca backend sebepsiz ölür"
    metin = gunluk.read_text(encoding="utf-8", errors="replace")
    assert "GUNLUK DIZINI YAZILAMADI" in metin and "PermissionError" in metin, "günlük düşüşünün NEDENİ yazılmadı"
    assert "OKUNAMADI/YAZILAMADI" in metin, "sır okunamadığı (fail-closed nedeni) günlükte YOK"
    assert "Yeni SQLCipher anahtari uretildi" not in metin and "Yeni RASTGELE Fernet" not in metin


def test_KARSIT_cekirdek_yok_ya_da_SAHTE_cekirdekte_acilis_hatasi_YOK(monkeypatch):
    """`_db_acilis_hatasi` yalnız gerçek sözlüğü okur: çekirdek yokken ya da sahte (MagicMock) çekirdekte
    açılış hatası UYDURMAZ — aksi hâlde testlerde/araçlarda dbReady sessizce false olur ve seans 503 alır."""
    from unittest.mock import MagicMock

    from pemf_backend.api import api_server as api

    for cekirdek in (None, MagicMock(), object()):
        monkeypatch.setattr(api.state, "core", cekirdek, raising=False)
        assert api._db_acilis_hatasi() == "", f"{type(cekirdek).__name__}: sahte açılış hatası"

    class _C:
        db_acilis_hatalari = {"hasta": "Hasta veritabanı göç bekliyor: …", "tedavi": None}

    monkeypatch.setattr(api.state, "core", _C(), raising=False)
    assert api._db_acilis_hatasi() == "Hasta veritabanı göç bekliyor: …"
    assert api._kayit_db_hazir() == (False, "Hasta veritabanı göç bekliyor: …")


def test_KARSIT_saglam_kurulumda_dbReady_TRUE(tmp_path):
    """Aparat ve 'yeniden deneme yok' kilidi sağlam kurulumda yanlış alarm vermez."""
    if not _sqlcipher_var():
        pytest.skip("sqlcipher3 yok")
    s, _app = _kos(tmp_path, "saglam")
    _ortak_iddialar(s)
    assert all(h["dbReady"] is True for h in s["saglik"]), f"sağlam kurulumda dbReady: {s['saglik']}"
    assert not any(h["dbSebep"] for h in s["saglik"]), s["saglik"]


@pytest.mark.parametrize("senaryo", ["goc_gecici_hasta", "goc_gecici_tedavi"])
def test_KRITIK_Y43_acilista_acilamayan_DB_ARKA_PLANDA_acilir_dbReady_YENIDEN_BASLATMADAN_true(tmp_path, senaryo):
    """Y43 (sahip): açılışta göç kilide takıldı → backend DB'siz açıldı (D1.37). Kilit sonradan kalkınca DB arka
    planda açılır; `dbReady` kendiliğinden true, seans başlar. Eskiden "bu süreçte yeniden denenmez" kilidi
    cihazı YENİDEN BAŞLATMADAN tedaviye dönülemiyordu."""
    if not _sqlcipher_var():
        pytest.skip("sqlcipher3 yok")
    s, app = _kos(tmp_path, senaryo)
    _ortak_iddialar(s)
    _db_yok_iddialari(s, r"g[öo]ç", tmp_path)  # kilit sürerken: DB'siz kısıtlı kip (D1.37 sözleşmesi aynen)
    _deneme_surerken_iddialari(s)
    y = s["y43"]
    assert y["deneme_once"] >= 3, (
        f"açılışta açılamayan DB ARKA PLANDA yeniden DENENMEDİ (göç girişimi {y['deneme_once']}; açılış + ≥2 beklenirdi)"
    )
    olcumler = y["once"] + y["sonra"]
    yavas = [h["sure"] for h in olcumler if h["kod"] != 200 or h["sure"] >= SAGLIK_SURE_SINIRI_SN]
    assert not yavas, f"arka plan yeniden denemesi SÜRERKEN /api/health yavaş/düştü: {yavas} (olay döngüsü bloklandı)"
    assert not any(h["dbReady"] for h in y["once"]), f"kilit sürerken dbReady true: {y['once']}"
    assert y["sonra"] and y["sonra"][-1]["dbReady"] is True, (
        f"kilit kalktı ama DB arka planda AÇILMADI — dbReady {[h['dbReady'] for h in y['sonra']][-3:]} "
        f"(göç girişimi {y['deneme_once']}→{y['deneme_sonra']}; cihaz yeniden başlatılmadan tedavi başlamaz)"
    )
    # Kayıt kapısı GEÇİLDİ: bobin sürülmeye çalışıldı. (Çocukta STM kartı yok → ürün "hiçbir bobin komutu kabul
    # etmedi" 503'ü verir; kayıt/DB nedeni OLMAMALI.)
    assert y["update"] >= 1, f"DB açıldı ama seans kayıt kapısında kaldı (bobin sürülmedi): {y['seans']}"
    assert not re.search(r"kay[ıi]t|g[öo][çc]|veritaban", y["seans"]["detail"], re.IGNORECASE), (
        f"DB açıldıktan sonra seans hâlâ KAYIT nedeniyle reddedildi: {y['seans']}"
    )
    assert y["veri"] == "GocBekleyenHasta", f"göç edilen veri okunamadı: {y['veri']}"
    ad = "patients.db" if senaryo.endswith("hasta") else "pemf_treatment_history.db"
    assert (app / ad).read_bytes()[:16] != _SQLITE_BASLIK, f"{ad} hâlâ düz-metin — göç arka planda tamamlanmadı"
    assert sorted(p.name for p in app.glob("*.acilamadi-*")) == [], "karantina kopyası oluştu"
    gunluk = (tmp_path / "log" / "backend_service.log").read_text(encoding="utf-8", errors="replace")
    assert gunluk.count("Yeni SQLCipher anahtari uretildi") <= 1, "arka plan denemesi YENİ anahtar üretti"


def test_Y43_yeniden_deneme_ARALIKLARI_artar_son_aralikta_surer_durdurulunca_biter(monkeypatch, tmp_path):
    """Döngü sınıf özniteliğindeki aralıkları SIRAYLA bekler (5 sn → 30 sn → 2 dk), sonra son aralıkta sürer;
    açılamayan DB'yi her turda dener; durdurma olayı (çekirdek `quit`) döngüyü bitirir."""
    import logging
    import types

    import pemf_backend.headless_core as hc
    from pemf_backend.database import treatment_history_db as thdb

    araliklar = hc.HeadlessCore.DB_YENIDEN_DENEME_ARALIKLARI_SN
    assert araliklar[0] >= 1 and list(araliklar) == sorted(araliklar) and araliklar[-1] > araliklar[0], araliklar
    assert araliklar[-1] <= 300, f"son aralık {araliklar[-1]} sn — düzelen DB çok geç fark edilir"

    class _Dur:
        def __init__(self):
            self.bekleyisler = []

        def is_set(self):
            return False

        def wait(self, sn):
            self.bekleyisler.append(sn)
            return len(self.bekleyisler) >= 6  # 6. beklemede çekirdek kapanıyor

    denemeler = []

    def _acilmaz(app_data_dir):
        denemeler.append(app_data_dir)
        raise RuntimeError("hala kilitli")

    monkeypatch.setattr(thdb, "acilista_acilamayani_yeniden_ac", _acilmaz)
    sahte = types.SimpleNamespace(
        DB_YENIDEN_DENEME_ARALIKLARI_SN=araliklar,
        db_acilis_hatalari={"tedavi": "Tedavi kaydı veritabanı göç bekliyor"},
        _db_yeniden_dur=_Dur(),
        app_data_dir=tmp_path,
        logger=logging.getLogger("y43"),
        _DB_ADI=hc.HeadlessCore._DB_ADI,
    )
    hc.HeadlessCore._db_yeniden_deneme_dongusu(sahte)
    beklenen = list(araliklar) + [araliklar[-1]] * (6 - len(araliklar))
    assert sahte._db_yeniden_dur.bekleyisler == beklenen, sahte._db_yeniden_dur.bekleyisler
    assert len(denemeler) == 5, f"her bekleyişten sonra (durdurulan hariç) bir deneme beklenirdi: {len(denemeler)}"
    assert sahte.db_acilis_hatalari.get("tedavi"), "açılamayan DB'nin nedeni silindi (dbReady yanlışlıkla true olur)"
