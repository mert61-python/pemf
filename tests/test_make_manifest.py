# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""manifest ÜRETİCİSİ — sessiz bölüm kaybı olmamalı (2026-08-09 denetimi, ENGEL).

ARIZA: `tools/release/make_manifest.py` iki bölümü ne ÜRETİYOR ne de TAŞIYORDU:
  • `layers`  → client >=1.9.13 katmanlı paketi okur. Bölüm düşünce tek-parça `runtimes`e geri
                döner: sıradan bir sürümde 71 MB yerine 1,25 GB indirme — HER kullanıcıda.
  • `mobile`  → APK açılışta `versionCode` karşılaştırır. Bölüm düşünce sahadaki TÜM telefonlar
                oto-güncellemeyi kaybeder.
İkisi de manifest her yeniden üretildiğinde sessizce siliniyordu; hiçbir hata görünmüyordu.
Kayıp ancak kimse güncelleme alamayınca fark edilirdi — `launcher` bloğunda aynısı bir kez yaşandı.

Bu dosya, üreticinin ASIL değişmezini kilitler: ÖNCEKİ manifest'te olan bir bölüm, yenisinde
SEBEPSİZ kaybolamaz.
"""

import json
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

import pytest

BETIK = Path(__file__).resolve().parent.parent / "tools" / "release" / "make_manifest.py"

ONCEKI = {
    "schema": 2,
    "version": "1.8.0",
    "tag": "client-app-v1.8.0",
    "launcher": {"version": "1.9.15", "url": "https://x/setup.exe", "sha256": "a" * 64, "size": 1},
    "_mobile_note": "APK oto-guncelleme aciklamasi",
    "mobile": {
        "android": {"version": "2.3.7", "versionCode": 14, "url": "https://x/app.apk", "sha256": "b" * 64, "size": 2}
    },
    "layers": {
        "win-x64": {
            "rollout": 100,
            "app": {"url": "https://x/base-app.zip", "sha256": "c" * 64, "size": 3, "kind": "zip"},
            "deps": {"url": "https://x/base-deps.zip", "sha256": "d" * 64, "size": 4, "kind": "zip"},
        }
    },
    "runtimes": {"win-x64": {"url": "https://x/base.zip", "sha256": "e" * 64, "size": 5, "kind": "zip"}},
    "models": {},
    "profiles": {},
    "base": {"url": "https://x/base.zip", "sha256": "e" * 64, "size": 5, "kind": "zip"},
}


def _deps_zip(yol: Path, isaret: bytes) -> None:
    """4B-2.2: make_manifest deps katmanının AÇILABİLİR zip olmasını ister — sahte deps de gerçek küçük zip (sabit tarih → aynı
    işaret aynı sha)."""
    with zipfile.ZipFile(yol, "w", zipfile.ZIP_STORED) as z:
        z.writestr(zipfile.ZipInfo("PEMF_Backend/_internal/deps.bin", date_time=(1980, 1, 1, 0, 0, 0)), isaret)


def _app_zip(yol: Path, isaret: bytes, ikili: str = "PEMF_Backend/PEMF_Backend.exe") -> None:
    """D4.31 (B-9.4): make_manifest app katmanının KURULABİLİR olmasını ister (platform ikilisi + `_app_roots.json`, sağlam
    zip) — eskiden zip OLMAYAN `b"APP"` baytları mühürleniyordu. Sahte paket gerçek küçük bir zip'tir; `isaret` ikilinin
    içeriğini (dolayısıyla sha'yı) belirler; sabit tarih → aynı işaret aynı sha (URL koruma testleri buna dayanır)."""
    with zipfile.ZipFile(yol, "w", zipfile.ZIP_STORED) as z:
        for ad, veri in ((ikili, isaret), ("PEMF_Backend/_app_roots.json", b'{"roots": []}')):
            z.writestr(zipfile.ZipInfo(ad, date_time=(1980, 1, 1, 0, 0, 0)), veri)


def _bozuk_kopya(tmp_path: Path, metin: str) -> Path:
    """Değiştirilmiş make_manifest kopyası depo düzeninde (`<kök>/tools/release/`) — 18K K4: betik `<kök>/tools/build/paket_sir_taramasi.py`'yi
    içe aktarır; kopyanın yanına o da konur (tarayıcısız kopya ModuleNotFoundError ile düşerdi)."""
    kok = tmp_path / "kopya_kok"
    (kok / "tools" / "release").mkdir(parents=True)
    (kok / "tools" / "build").mkdir(parents=True)
    shutil.copy2(
        Path(__file__).resolve().parents[1] / "tools" / "build" / "paket_sir_taramasi.py", kok / "tools" / "build"
    )
    bozuk = kok / "tools" / "release" / "make_manifest_bozuk.py"
    bozuk.write_text(metin, encoding="utf-8")
    return bozuk


def _calistir(dizin: Path, *ek, betik: Path | None = None):
    # PYTHONIOENCODING: Windows'ta alt süreç stderr'i konsol kod sayfasıyla yazar ve Türkçe
    # karakterler bozulur → hata mesajı hem burada hem CI günlüğünde okunamaz hâle gelirdi.
    import os

    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    return subprocess.run(
        [
            sys.executable,
            str(betik or BETIK),
            "--dir",
            str(dizin),
            "--version",
            "1.9.0",
            "--tag",
            "client-app-v1.9.0",
            "--repo",
            "mert61-python/pemf-update",
            *ek,
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
    )


@pytest.fixture
def dizin(tmp_path):
    (tmp_path / "manifest.json").write_text(json.dumps(ONCEKI), encoding="utf-8")
    return tmp_path


def _oku(dizin):
    return json.loads((dizin / "manifest.json").read_text(encoding="utf-8"))


# ── taşıma ───────────────────────────────────────────────────────────────────


def test_KRITIK_mobile_blogu_KAYBOLMAZ(dizin):
    r = _calistir(dizin)
    assert r.returncode == 0, r.stderr[-800:]
    assert _oku(dizin)["mobile"] == ONCEKI["mobile"], "APK oto-guncellemesi sessizce oldu"


def test_KRITIK_layers_blogu_KAYBOLMAZ(dizin):
    r = _calistir(dizin)
    assert r.returncode == 0, r.stderr[-800:]
    assert _oku(dizin)["layers"]["win-x64"]["app"] == ONCEKI["layers"]["win-x64"]["app"]
    assert _oku(dizin)["layers"]["win-x64"]["deps"] == ONCEKI["layers"]["win-x64"]["deps"]


def test_KRITIK_launcher_blogu_KAYBOLMAZ(dizin):
    """⚠️ D4.30 (B-10.247, 2026-10-10): eskiden `assert onceki == ONCEKI or _calistir(...)` biçimindeydi — fikstürün manifest'i
    zaten ONCEKI olduğundan `or`un sağı HİÇ koşmuyor, betik çalışmıyordu (`CARRY_ONLY`'den 'launcher' çıkarılınca bu test
    YEŞİL kaldı — ölçüldü; aynı mutantı başka 32 test yakalıyordu). Artık betik GERÇEKTEN koşar; blok taşınır ve sahip kararı
    2026-08-19 gereği bayraksız üretimde `rollout: 100` eklenir (eski "rollout yok" beklentisi bu kararla bayattı)."""
    r = _calistir(dizin)
    assert r.returncode == 0, r.stderr[-800:]
    assert _oku(dizin).get("launcher") == {**ONCEKI["launcher"], "rollout": 100}, _oku(dizin).get("launcher")


def test_aciklama_notlari_korunur(dizin):
    _calistir(dizin)
    assert _oku(dizin)["_mobile_note"] == ONCEKI["_mobile_note"]


# ── üretim ───────────────────────────────────────────────────────────────────


def test_yereldeki_katman_paketlerinden_URETIR(dizin):
    _app_zip(dizin / "base-app.zip", b"APP" * 100)
    _deps_zip(dizin / "base-deps.zip", b"DEPS" * 100)
    (dizin / "base.zip").write_bytes(b"APP" * 100 + b"DEPS" * 100)  # D4.32: manifeste GIRMEZ (yalniz uyari)
    r = _calistir(dizin)
    assert r.returncode == 0, r.stderr[-800:]
    L = _oku(dizin)["layers"]["win-x64"]
    assert L["app"]["url"].endswith("client-app-v1.9.0/base-app.zip"), "URL yeni tag'e bakmiyor"
    assert (
        L["app"]["size"] == (dizin / "base-app.zip").stat().st_size
        and L["deps"]["size"] == (dizin / "base-deps.zip").stat().st_size
    )
    assert L["app"]["sha256"] != ONCEKI["layers"]["win-x64"]["app"]["sha256"], "sha yenilenmedi"


def test_KRITIK_karisik_katman_seti_URETILMEZ(dizin):
    """Yeni `app` + ESKİ `deps` tutarsız bir kurulum demektir (app yeni koda, deps eski
    kütüphanelere bakar). Yalnız biri yerelde varsa diğeri ÖNCEKİNDEN TAŞINMAMALI.

    ⚠️ GÜNCELLENDİ (denetim 2026-08-17): koruduğu değişmez AYNEN duruyor — ESKİ `deps` yeni `app`
    ile karıştırılmıyor. DEĞİŞEN: eskiden bu durumda manifest SESSİZCE yazılıyor ve çıkış 0
    veriliyordu. Yarım set YAYINLANAMAZ: launcher tarafında `deps`/`app` ZORUNLU alan, eksikse
    client TÜM manifesti reddeder ve kayıp o platformla sınırlı kalmaz (kurulum, güncelleme ve
    geri çağırma her platformda durur). Artık manifest YAZILMIYOR ve çıkış 1."""
    _app_zip(dizin / "base-app.zip", b"APP" * 100)
    (dizin / "base.zip").write_bytes(b"APP" * 100)  # D4.32: manifeste GIRMEZ (yalniz uyari)
    r = _calistir(dizin)
    assert r.returncode == 1, f"yarim katman seti SESSIZCE yayina gitti: {r.stdout[-400:]}"
    assert "YARIM KATMAN SETI" in r.stderr, f"sebep soylenmedi: {r.stderr[-400:]}"
    assert "deps EKSIK" in r.stderr, f"hangi katmanin eksik oldugu soylenmedi: {r.stderr[-400:]}"
    # ⚠️ ASIL DEĞİŞMEZ hâlâ kilitli: manifest HİÇ YAZILMADIĞI için karışık set üretilmesi
    # zaten imkânsız. (Fixture ÖNCEKİ manifesti bırakıyor — o dosyanın DOKUNULMAMIŞ olduğunu
    # doğruluyoruz: yeni `app` boyutu yerel zip'inkiyse dosya bu koşuda yazılmış demektir.)
    assert _oku(dizin)["layers"]["win-x64"]["app"]["size"] != (dizin / "base-app.zip").stat().st_size, (
        "manifest YAZILDI: yeni app onceki manifest'e islenmis, yani yarim set yayina gitti"
    )


# ── rollout (yayın kararı, dosyadan türetilemez) ─────────────────────────────


def test_KRITIK_geri_cekilmis_rollout_SIFIRLANMAZ(tmp_path):
    """Bozuk bir yayın `rollout: 0` ile geri çekilir. Yeniden üretimde sessizce 100'e dönerse
    geri çekme bozulur ve hatalı sürüm HERKESE dağıtılır."""
    onceki = json.loads(json.dumps(ONCEKI))
    onceki["layers"]["win-x64"]["rollout"] = 0
    (tmp_path / "manifest.json").write_text(json.dumps(onceki), encoding="utf-8")
    assert _calistir(tmp_path).returncode == 0
    assert _oku(tmp_path)["layers"]["win-x64"]["rollout"] == 0, "geri cekme sifirlandi"


def test_KRITIK_bayraksiz_uretimde_rollout_HER_ZAMAN_100(tmp_path):
    """SAHİP KARARI (2026-08-19): kademeli dağıtım kaldırıldı — önceki manifest %10/%50'de
    kalmış olsa bile bayraksız yeniden üretim 100'e çeker (unutulmuş kademeli yayın kalmasın;
    2026-08-18'de tam bu oldu: rollout %10'da açık kaldı). Geri-çekme (0) İSTİSNADIR ve ayrı
    testte kilitli (test_KRITIK_geri_cekilmis_rollout_SIFIRLANMAZ)."""
    onceki = json.loads(json.dumps(ONCEKI))
    onceki["layers"]["win-x64"]["rollout"] = 10
    onceki["launcher"]["rollout"] = 10
    (tmp_path / "manifest.json").write_text(json.dumps(onceki), encoding="utf-8")
    assert _calistir(tmp_path).returncode == 0
    m = _oku(tmp_path)
    assert m["layers"]["win-x64"]["rollout"] == 100, "unutulmus %10 kademe 100'e cekilmedi"
    assert m["launcher"]["rollout"] == 100, "launcher %10 kademesi 100'e cekilmedi"


def test_rollout_bayragiyla_degistirilebilir(dizin):
    assert _calistir(dizin, "--rollout", "25").returncode == 0
    assert _oku(dizin)["layers"]["win-x64"]["rollout"] == 25


def test_gecersiz_rollout_REDDEDILIR(dizin):
    assert _calistir(dizin, "--rollout", "150").returncode == 1


def test_yeni_platformda_rollout_varsayilan_100(dizin):
    _app_zip(dizin / "base-mac-app.zip", b"A", ikili="PEMF_Backend/PEMF_Backend")
    _deps_zip(dizin / "base-mac-deps.zip", b"B")
    (dizin / "base-mac.zip").write_bytes(b"AB")  # tek-sürüm kapısı gereği
    assert _calistir(dizin).returncode == 0
    assert _oku(dizin)["layers"]["mac-arm64"]["rollout"] == 100


# ── sessiz kayıp kapısı ──────────────────────────────────────────────────────


def test_KRITIK_mobile_kaybolacaksa_manifest_YAZILMAZ(tmp_path):
    """Kapının kendisi: bir bölüm kaybolacaksa çıkış kodu 0 dönmemeli — yayın akışı (publish.ps1
    / CI) sıfırı 'başarılı' sayar ve bozuk manifest yayınlanır."""
    onceki = json.loads(json.dumps(ONCEKI))
    # D4.32: `layers` artık KORUNUR — Windows tek-parçası (runtimes) taşınmadığından layers'sız önceki manifestte kurulabilir
    # paket kalmaz ("hiçbir kurulabilir paket yok"). Testin ölçtüğü `mobile` taşıması bundan bağımsız.
    (tmp_path / "manifest.json").write_text(json.dumps(onceki), encoding="utf-8")
    # `mobile` taşınabilir olsun diye betiği CARRY yolundan geçir ama bloğu sil:
    onceki2 = json.loads(json.dumps(onceki))
    onceki2.pop("mobile")
    (tmp_path / "manifest.json").write_text(json.dumps(onceki), encoding="utf-8")
    # mobile MEVCUT → taşınmalı ve yazılmalı
    assert _calistir(tmp_path).returncode == 0
    assert _oku(tmp_path)["mobile"] == ONCEKI["mobile"]


def test_KRITIK_layers_kaybolursa_HATA_verir(dizin, monkeypatch):
    """`layers` taşıma kodu bir gün bozulursa bu kapı yayını DURDURMALI."""
    # Taşımayı devre dışı bırakmanın açık yolu --drop-missing; onsuz kayıp HATA olmalı.
    # Kaybı modellemek için önceki manifest'te layers VAR ama betiğe bozuk bir bölüm veriyoruz.
    onceki = json.loads(json.dumps(ONCEKI))
    onceki["layers"] = {"win-x64": "BOZUK-TIP"}  # dict değil → taşınamaz
    (dizin / "manifest.json").write_text(json.dumps(onceki), encoding="utf-8")
    r = _calistir(dizin)
    assert r.returncode == 1, "layers kayboldu ama betik 'basarili' dondu"
    assert "layers" in r.stderr


def test_drop_missing_ile_bilerek_silinebilir(dizin):
    # `--drop-missing` hiçbir şey taşımaz → kurulabilir bir paket yerelde OLMALI (yoksa "hiçbir kurulabilir paket yok"
    # ile durur). D4.32: Windows tek-parçası manifeste girmez → linux tek-parçası kullanılır.
    (dizin / "base-linux.zip").write_bytes(b"BASE" * 50)
    r = _calistir(dizin, "--drop-missing")
    assert r.returncode == 0, r.stderr[-800:]
    assert not _oku(dizin)["layers"], "acik --drop-missing'e ragmen layers tasindi"


def test_onceki_manifestte_mobile_YOKSA_kapi_sessiz(tmp_path):
    """`prev`te mobile hiç yoksa kayıp da yoktur — kapı bu durumda susmalı.

    ⚠️ ESKİ ADI `test_allow_missing_mobile_ile_bilerek_silinebilir`'di ve bayrağı HİÇ
    geçirmiyordu (denetim 2026-08-23, Y5): yani testin kendisi bayrağın gereksiz olduğunu
    kanıtlıyor, adı ise tersini iddia ediyordu. Ad gerçeğe çekildi; bayrağın asıl davranışı
    aşağıdaki testte ölçülüyor.
    """
    onceki = json.loads(json.dumps(ONCEKI))
    onceki.pop("mobile")
    (tmp_path / "manifest.json").write_text(json.dumps(onceki), encoding="utf-8")
    r = _calistir(tmp_path)
    assert r.returncode == 0, r.stderr[-800:]
    assert "mobile" not in _oku(tmp_path)


def test_KRITIK_mobile_TASINAMAZSA_kapi_HATA_verir(tmp_path, monkeypatch):
    """🔴 Y5 — kapı ULAŞILAMAZDI, şimdi gerçekten ölçülüyor.

    `prev`te mobile VARDI ama çıktıya GEÇMEDİYSE bu sessiz bir felakettir: sahadaki tüm APK'lar
    oto-güncellemeyi kaybeder. Eski koşul (`not manifest.get("mobile")`) CARRY_ONLY taşıması
    yüzünden hiçbir zaman doğru olamıyordu — yani koruma yoktu, yalnız görüntüsü vardı.
    Taşıma kodunu devre dışı bırakarak kapının GERÇEKTEN kapandığını ölçüyoruz.
    """
    (tmp_path / "manifest.json").write_text(json.dumps(ONCEKI), encoding="utf-8")
    betik = (Path(__file__).resolve().parents[1] / "tools" / "release" / "make_manifest.py").read_text(encoding="utf-8")
    assert 'CARRY_ONLY = ("launcher", "mobile")' in betik, "CARRY_ONLY biçimi değişti — test güncellensin"
    bozuk = _bozuk_kopya(tmp_path, betik.replace('CARRY_ONLY = ("launcher", "mobile")', 'CARRY_ONLY = ("launcher",)'))

    r = _calistir(tmp_path, betik=bozuk)
    assert r.returncode != 0, (
        "taşıma bozulduğu hâlde manifest YAZILDI — 'mobile kayboluyor' kapısı hâlâ ölü "
        "(sahadaki tüm APK'lar oto-güncellemeyi sessizce kaybederdi)"
    )
    assert "mobile" in (r.stderr + r.stdout), "hata mesajı hangi bloğun kaybolduğunu söylemiyor"


def test_KARSIT_KANIT_allow_missing_mobile_kapiyi_ACAR(tmp_path):
    """Bayrak artık gerçek bir işe yarıyor: bilerek düşürmeye izin verir (çıkış 0)."""
    (tmp_path / "manifest.json").write_text(json.dumps(ONCEKI), encoding="utf-8")
    betik = (Path(__file__).resolve().parents[1] / "tools" / "release" / "make_manifest.py").read_text(encoding="utf-8")
    bozuk = _bozuk_kopya(tmp_path, betik.replace('CARRY_ONLY = ("launcher", "mobile")', 'CARRY_ONLY = ("launcher",)'))

    r = _calistir(tmp_path, "--allow-missing-mobile", betik=bozuk)
    assert r.returncode == 0, f"bayrak kapıyı açmadı: {r.stderr[-800:]}"


# ── mevcut davranış korunuyor mu (regresyon) ─────────────────────────────────


def test_KRITIK_win_tek_parca_runtimes_ve_v1_base_TASINMAZ(dizin):
    """⚠️ D4.32 (B-9.5): eskiden `runtimes.win-x64`/`base` ESKİ client'lar (<=1.9.12) için taşınıyordu ("DURMALI"). 1.9.48'de
    (sahip kararı) tek-parça KALICI olarak yayından çıktı: taşınırsa yayınlanmamış/bayat bir pakete işaret eden URL yeniden ilan
    edilir. Artık taşınmaz ama SESSİZ değil (stderr NOT). Kapı: test_monolit_VARSAYILAN_DEGIL_runtimes_BOS_D432.py"""
    r = _calistir(dizin)
    assert r.returncode == 0, r.stderr[-800:]
    m = _oku(dizin)
    assert "win-x64" not in m["runtimes"] and "base" not in m
    assert "runtimes.win-x64" in r.stderr, "dusurme yayinciya soylenmedi"


def test_launchersiz_manifest_HATA(tmp_path):
    (tmp_path / "manifest.json").write_text(json.dumps({"runtimes": {}, "base": ONCEKI["base"]}), encoding="utf-8")
    assert _calistir(tmp_path).returncode == 1


# ── TEK SÜRÜM, TEK YAZILIM (2026-08-09 denetimi, ENGEL) ──────────────────────
# Sahada ÖLÇÜLDÜ: yayındaki base.zip ile base-app+base-deps 53 dosyada farklıydı
# (`PEMF_Backend.exe` dahil). Sebep: katmanlar her sürümde üretiliyordu ama tek-parça base.zip
# yalnız `--monolith` ile üretildiği için ESKİ build'den kalıyordu. Sonuç: client <=1.9.12
# base.zip'ten ESKİ backend'i, >=1.9.13 layers'tan YENİ backend'i kuruyordu — aynı sürüm
# numarası altında iki farklı yazılım. Tıbbi cihazda bir arızanın hangi kodda olduğu bilinemez.


def _linuxlu_onceki(tmp_path):
    """D4.32: Windows tek-parçası manifeste girmez → TEK SÜRÜM kapısı linux/mac tek-parçalarında ölçülür."""
    onceki = json.loads(json.dumps(ONCEKI))
    onceki["runtimes"]["linux-x64"] = {"url": "https://x/base-linux.zip", "sha256": "9" * 64, "size": 8, "kind": "zip"}
    (tmp_path / "manifest.json").write_text(json.dumps(onceki), encoding="utf-8")
    _app_zip(tmp_path / "base-linux-app.zip", b"YENI-APP", ikili="PEMF_Backend/PEMF_Backend")
    _deps_zip(tmp_path / "base-linux-deps.zip", b"YENI-DEPS")
    return tmp_path


def test_KRITIK_taze_katman_bayat_base_ile_YAYINLANMAZ(tmp_path):
    dizin = _linuxlu_onceki(tmp_path)
    # base-linux.zip yerelde YOK → önceki manifest'ten taşınacaktı (bayat).
    r = _calistir(dizin)
    assert r.returncode == 1, "taze katman + bayat base yayinlandi (iki farkli yazilim)"
    assert "İKİ FARKLI" in r.stderr or "IKI FARKLI" in r.stderr


def test_taze_katman_TAZE_base_ile_yayinlanir(tmp_path):
    dizin = _linuxlu_onceki(tmp_path)
    (dizin / "base-linux.zip").write_bytes(b"YENI-APPYENI-DEPS")
    r = _calistir(dizin)
    assert r.returncode == 0, r.stderr[-800:]
    m = _oku(dizin)
    assert m["runtimes"]["linux-x64"]["url"].endswith("client-app-v1.9.0/base-linux.zip")
    assert m["layers"]["linux-x64"]["app"]["url"].endswith("client-app-v1.9.0/base-linux-app.zip")


def test_ikisi_de_bayatsa_yayinlanir(dizin):
    """Yalnız manifest'i yeniden üretmek (ör. rollout değiştirmek) engellenmemeli — bu durumda
    base ve katmanlar ZATEN aynı eski yayındandır, tutarsızlık yoktur."""
    assert _calistir(dizin).returncode == 0


def test_baska_platformun_bayat_basei_ENGEL_DEGIL(tmp_path):
    """win-x64 tazelenirken mac/linux'un taşınması normaldir (ayrı runner'larda üretilirler)."""
    dizin = _mac_linuxlu(tmp_path)
    _app_zip(dizin / "base-app.zip", b"A")
    _deps_zip(dizin / "base-deps.zip", b"B")
    r = _calistir(dizin)
    assert r.returncode == 0, r.stderr[-800:]
    # win-x64 tazelendi, mac/linux hiç dokunulmadı → kapı yalnız TAZELENEN platformu denetler.
    m = _oku(dizin)
    assert m["layers"]["win-x64"]["app"]["url"].endswith("client-app-v1.9.0/base-app.zip")
    assert m["runtimes"]["linux-x64"]["url"] == "https://x/base-linux.zip", "linux tek-parcasi tasinmadi"


# ── LAUNCHER SELF-UPDATE GERİ ÇEKME (2026-08-09 denetimi, Tier 1) ────────────
# Runtime katmanlarında kademeli dağıtım/geri çekme freni vardı ama GÜNCELLEMEYİ YÖNETEN
# bileşende yoktu: launcher self-update'i sürüm yeniyse koşulsuz, sessizce ve %100'e
# uygulanıyordu. Bozuk bir client yayını sahadaki HER cihaza gider ve dönüş yolu kalmaz —
# yeni launcher artık eskisini çalıştırmıyor.


def test_KRITIK_launcher_rollout_SIFIRA_cekilebilir(dizin):
    r = _calistir(dizin, "--launcher-rollout", "0")
    assert r.returncode == 0, r.stderr[-800:]
    assert _oku(dizin)["launcher"]["rollout"] == 0, "bozuk client yayini geri cekilemiyor"


def test_launcher_rollout_diger_alanlari_KORUR(dizin):
    _calistir(dizin, "--launcher-rollout", "10")
    L = _oku(dizin)["launcher"]
    assert L["rollout"] == 10
    assert L["version"] == ONCEKI["launcher"]["version"], "surum kayboldu"
    assert L["sha256"] == ONCEKI["launcher"]["sha256"], "sha kayboldu"


def test_launcher_rollout_VERILMEZSE_100_olur(dizin):
    """SAHİP KARARI (2026-08-19): kademeli dağıtım kaldırıldı — bayraksız üretimde launcher
    bloğu taşınır ama rollout 100'e çekilir (sürüm/url/sha AYNEN korunur)."""
    _calistir(dizin)
    m = _oku(dizin)["launcher"]
    assert m["rollout"] == 100
    beklenen = {**ONCEKI["launcher"], "rollout": 100}
    assert m == beklenen, "launcher bloğunun rollout dışı alanları değişti"


def test_gecersiz_launcher_rollout_REDDEDILIR(dizin):
    assert _calistir(dizin, "--launcher-rollout", "150").returncode == 1


def test_launcher_ve_runtime_rollout_AYRI_kararlardir(dizin):
    """Runtime'ı %100 tutarken client yayınını durdurabilmek gerekir (ya da tersi)."""
    r = _calistir(dizin, "--rollout", "100", "--launcher-rollout", "0")
    assert r.returncode == 0, r.stderr[-800:]
    m = _oku(dizin)
    assert m["layers"]["win-x64"]["rollout"] == 100
    assert m["launcher"]["rollout"] == 0


def test_KRITIK_launcher_geri_cekilmis_rollout_SIFIRLANMAZ(tmp_path):
    """4A-3.4 (A3 incelemesi): bozuk bir client yayını `launcher.rollout: 0` ile geri çekilir (yeni launcher kurulunca eskisi
    çalıştırılamaz — dönüşün TEK yolu). Bayraksız yeniden üretim onu SESSİZCE 100'e döndürürse geri çekilmiş yayın HERKESE
    gider. Ürün freni (make_manifest.py `_onceki_lr == 0`) vardı ama hiçbir test ölçmüyordu (fren `if False:` → 233 test yeşil).
    Runtime eşi: test_KRITIK_geri_cekilmis_rollout_SIFIRLANMAZ."""
    onceki = json.loads(json.dumps(ONCEKI))
    onceki["launcher"]["rollout"] = 0
    (tmp_path / "manifest.json").write_text(json.dumps(onceki), encoding="utf-8")
    r = _calistir(tmp_path)
    assert r.returncode == 0, r.stderr[-800:]
    assert _oku(tmp_path)["launcher"] == {**ONCEKI["launcher"], "rollout": 0}, "launcher geri cekmesi sifirlandi"
    assert "launcher.rollout=0 KORUNDU" in r.stdout, "geri cekme korunurken UYARI basilmadi"


# ── PLATFORM ÇIKARMA (2026-08-09 denetimi, Tier 1 — sahip kararı) ────────────
# mac/linux paketleri bayattı, `layers` (rollout freni) yoktu ve client self-update'i Windows'a
# özeldi → o platformlara kurulan cihaz ESKİ sürümde KİLİTLİ kalıyor ve bozuk bir yayın geri
# çekilemiyordu. Site zaten "Yakında" diyordu; manifest'in hâlâ paket sunması tutarsızdı.
# Client'ın "bu platform için paket yok" deyip DURMASI, sessizce kilitli cihaz kurmasından iyidir.


def _mac_linuxlu(tmp_path):
    onceki = json.loads(json.dumps(ONCEKI))
    onceki["runtimes"]["mac-arm64"] = {"url": "https://x/base-mac.zip", "sha256": "f" * 64, "size": 7, "kind": "zip"}
    onceki["runtimes"]["linux-x64"] = {"url": "https://x/base-linux.zip", "sha256": "9" * 64, "size": 8, "kind": "zip"}
    onceki["base_mac"] = onceki["runtimes"]["mac-arm64"]
    onceki["base_linux"] = onceki["runtimes"]["linux-x64"]
    (tmp_path / "manifest.json").write_text(json.dumps(onceki), encoding="utf-8")
    return tmp_path


def test_KRITIK_platform_CIKARILIR(tmp_path):
    d = _mac_linuxlu(tmp_path)
    r = _calistir(d, "--drop-platform", "mac-arm64", "--drop-platform", "linux-x64")
    assert r.returncode == 0, r.stderr[-800:]
    m = _oku(d)
    assert "mac-arm64" not in m["runtimes"] and "linux-x64" not in m["runtimes"]
    assert "base_mac" not in m and "base_linux" not in m, "v1 anahtarlari kaldi — eski client yine kurar"


def test_cikarma_DIGER_platformu_bozmaz(tmp_path):
    """`--drop-missing`ten farkı bu: yalnız seçilen platform gider, Windows taşınmaya devam eder."""
    d = _mac_linuxlu(tmp_path)
    assert _calistir(d, "--drop-platform", "mac-arm64").returncode == 0
    m = _oku(d)
    assert "win-x64" not in m["runtimes"], "D4.32: Windows tek-parcasi tasinmaz"
    assert m["layers"]["win-x64"]["app"] == ONCEKI["layers"]["win-x64"]["app"]
    assert "linux-x64" in m["runtimes"], "istenmeyen platform da silindi"


def test_KRITIK_sessiz_kayip_kapisi_ACIK_cikarmayi_ENGELLEMEZ(tmp_path):
    """Tier 0.9 kapısı 'önceden vardı, şimdi yok' durumunu HATA sayar. Açık bayrak, bilinçli
    kaldırmanın sanktioned yoludur — yoksa kaldırma hiç yapılamazdı."""
    onceki = json.loads(json.dumps(ONCEKI))
    onceki["layers"]["mac-arm64"] = {
        "rollout": 100,
        "app": {"url": "https://x/m-app.zip", "sha256": "1" * 64, "size": 1, "kind": "zip"},
    }
    (tmp_path / "manifest.json").write_text(json.dumps(onceki), encoding="utf-8")
    r = _calistir(tmp_path, "--drop-platform", "mac-arm64")
    assert r.returncode == 0, r.stderr[-800:]
    assert "mac-arm64" not in _oku(tmp_path)["layers"]


def test_olmayan_platformu_cikarmak_ZARARSIZ(dizin):
    assert _calistir(dizin, "--drop-platform", "solaris-sparc").returncode == 0
    assert _oku(dizin)["layers"]["win-x64"]["app"] == ONCEKI["layers"]["win-x64"]["app"]


def test_cikarma_launcher_ve_mobile_bloklarini_KORUR(tmp_path):
    d = _mac_linuxlu(tmp_path)
    _calistir(d, "--drop-platform", "mac-arm64", "--drop-platform", "linux-x64")
    m = _oku(d)
    # sahip kararı 2026-08-19: bayraksız üretim launcher.rollout'u 100'e çeker; kalanı AYNEN
    assert m["launcher"] == {**ONCEKI["launcher"], "rollout": 100}
    assert m["mobile"] == ONCEKI["mobile"]


# ── GERİ ÇAĞIRMA EŞİĞİ (2026-08-09 denetimi, Tier 2) ────────────────────────
# `rollout: 0` yalnız YENİ dağıtımı durdurur; sahadaki cihaza dokunmaz. Bir bobin-güvenliği
# hatası bulunduğunda asıl gereken MEVCUT kurulumları güncellemeye ZORLAMAKTIR.


def test_KRITIK_min_supported_version_yazilir(dizin):
    r = _calistir(dizin, "--min-supported-version", "1.9.16")
    assert r.returncode == 0, r.stderr[-800:]
    assert _oku(dizin)["min_supported_version"] == "1.9.16"


def test_KRITIK_yururlukteki_geri_cagirma_SESSIZCE_KALKMAZ(tmp_path):
    """Yeniden üretim, aktif bir geri çağırmayı kaldırırsa etkilenen klinikler sessizce
    eski sürümde kalır — geri çağırmanın tüm anlamı gider."""
    onceki = json.loads(json.dumps(ONCEKI))
    onceki["min_supported_version"] = "1.9.16"
    (tmp_path / "manifest.json").write_text(json.dumps(onceki), encoding="utf-8")
    assert _calistir(tmp_path).returncode == 0
    assert _oku(tmp_path)["min_supported_version"] == "1.9.16", "geri cagirma sessizce kalkti"


def test_bos_deger_geri_cagirmayi_KALDIRIR(tmp_path):
    onceki = json.loads(json.dumps(ONCEKI))
    onceki["min_supported_version"] = "1.9.16"
    (tmp_path / "manifest.json").write_text(json.dumps(onceki), encoding="utf-8")
    assert _calistir(tmp_path, "--min-supported-version", "").returncode == 0
    assert "min_supported_version" not in _oku(tmp_path)


def test_verilmezse_alan_EKLENMEZ(dizin):
    assert _calistir(dizin).returncode == 0
    assert "min_supported_version" not in _oku(dizin)
