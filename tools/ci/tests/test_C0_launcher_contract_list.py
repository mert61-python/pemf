# -*- coding: utf-8 -*-
"""C0 (istem 91 · Y364 · PLAN-C §b C0-6) — BAŞLATICI SÖZLEŞME LİSTESİ: sahadaki DERLENMİŞ başlatıcının baktığı sabit yollar ↔ paket yol tabanı.

Sahadaki 1.9.53 başlatıcısı yeni paketi kurup çalıştırabilmeli (PLAN-C §b tablo): #1 `PEMF_Backend/PEMF_Backend.exe` · #2
`_internal/frontend/dist/index.html` ("kurulum sağlam mı", flow.rs) · #3 `_internal/bin/mosquitto/mosquitto.exe` (güvenlik duvarı kuralı,
firewall.rs) · #4 `_internal/VERSION` (kurulu sürüm / geri çağırma, install.rs) · #5 `_app_roots.json` (app sınırı) · #10 günlük adı
`backend_service.log` (backend yazar, başlatıcı okur). Liste `package_path_base.json::baslatici_sozlesmesi`; her girdi (a) tabanın doğru
katmanında, (b) Rust kaynağında KOD olarak (yorum satırı sayılmaz) bulunmalı — biri tutmazsa KIRMIZI. Yalnız test / kapı: başlatıcı ikilisi
DEĞİŞMEZ (2.4.0 kurucusu YC0'da donduruldu).
"""

from __future__ import annotations

import importlib.util
import json
import re
import subprocess
import tomllib
from pathlib import Path

import pytest

from pemf_testkit import kok
from pemf_testkit.rs_strip import bicimsiz_rust, ifade_deseni

KOK = kok()


@pytest.fixture(scope="module")
def pyt():
    tanim = importlib.util.spec_from_file_location("_c0_pyt_soz", KOK / "tools" / "ci" / "package_path_base.py")
    m = importlib.util.module_from_spec(tanim)
    tanim.loader.exec_module(m)
    return m


@pytest.fixture
def taban(pyt):
    return pyt.taban_oku()


def test_KRITIK_sozlesme_BUGUNKU_kaynak_ve_tabanla_TUTARLI(pyt, taban):
    assert pyt.sozlesme_denetle(taban) == []
    planlar = {g["plan"] for g in taban["baslatici_sozlesmesi"]}
    assert planlar == {"1", "2", "3", "4", "5", "10"}, planlar


@pytest.mark.parametrize("plan", ["1", "2", "3", "4", "5"])
def test_KRITIK_tabandan_DUSEN_sozlesme_yolu_KIRMIZI(pyt, taban, plan):
    g = next(x for x in taban["baslatici_sozlesmesi"] if x["plan"] == plan)
    k = g["katman"]
    anahtar, dosya = (
        g["yol"].rsplit("/", 1)
        if g["yol"].count("/") < 3
        else ("/".join(g["yol"].split("/")[:3]), "/".join(g["yol"].split("/")[3:]))
    )
    taban["katmanlar"][k][anahtar] = [r for r in taban["katmanlar"][k].get(anahtar, []) if r != dosya]
    sorun = pyt.sozlesme_denetle(taban)
    assert any(f"sozlesme #{plan}:" in s and "YOK" in s for s in sorun), sorun


def test_KRITIK_rust_kaynagi_DEGISIRSE_ya_da_YALNIZ_YORUMDA_kalirsa_KIRMIZI(pyt, taban, tmp_path):
    g = next(x for x in taban["baslatici_sozlesmesi"] if x["plan"] == "2")
    sahte = tmp_path / "launcher" / "core" / "src"
    sahte.mkdir(parents=True)
    kaynak = (KOK / g["kaynak"][0][0]).read_text(encoding="utf-8")
    kod = 'kok.join("_internal").join("frontend").join("dist").join("index.html").is_file()'
    degismis, n = ifade_deseni(kod).subn('kok.join("yeni_web").is_file()', kaynak)
    assert n >= 1, "sözleşme ifadesi kaynakta yok"
    (sahte / "flow.rs").write_text(f"{degismis}\n// {kod}\n", encoding="utf-8")
    t = {**taban, "baslatici_sozlesmesi": [g]}
    sorun = pyt.sozlesme_denetle(t, kok=tmp_path)
    assert sorun and "desen YOK" in sorun[0], sorun
    t2 = {**taban, "baslatici_sozlesmesi": [{**g, "kaynak": [["launcher/yok.rs", "x"]]}]}
    assert "kaynak yok launcher/yok.rs" in pyt.sozlesme_denetle(t2)[0]
    assert pyt.sozlesme_denetle({**taban, "baslatici_sozlesmesi": []}) == [
        "baslatici_sozlesmesi BOS — sahadaki baslaticinin baktigi yollar denetlenmiyor"
    ]


#: Y433 (sahip 2026-12-05, "hepsi 2.4.0'a" — GB-A3 DAHİL): GI3'ün başlatıcı düzeltmeleri. Kurucu dondurması YALNIZ bu dosyalar için
#: kalktı → 2.4.0 başlatıcısı / kurucusu bunlarla YENİDEN üretilir. Liste DAR: başka her başlatıcı ürün dosyası hâlâ KIRMIZI.
_Y433_GI3_BASLATICI = {
    "launcher/core/src/install.rs",  # GB-A2 (yalnız yorum) + GB-A3 ENV_SAHIPLIK_SIRRI
    "launcher/core/src/backend.rs",  # GB-A3 sahiplenme / jeton devri SIRLA
    "launcher/core/src/extract.rs",  # GB-A3 backend.sahiplik profil paketi yasak listesinde
    "launcher/app/windows/hooks.nsi",  # GB-A3 backend.sahiplik kaldırmada silinir
    "launcher/core/src/flow.rs",  # GI2-C.3 yedeksiz değişmiş app'te geri alma "dönüldü" demez
}

#: R241 (istem 110 · 2.4.1): yayın dalı `yayin/2.4.1` ← `yayin/1.9.54` (= yayındaki 2.4.0). 2.4.1'in BİLİNÇLİ başlatıcı değişiklikleri — liste
#: DAR kalır (her madde kendi satırıyla); burada olmayan başlatıcı ürün dosyası hâlâ KIRMIZI.
_R241_BASLATICI = {
    "launcher/Cargo.lock",  # S-CI0912 (R0): serde_json 1.0.151 → 1.0.157 (RUSTSEC-2026-0649 / 0650 / 0659) + serde ailesi 1.0.229 yanked → 1.0.230
    "launcher/core/src/disk.rs",  # DK (R1 b295eedf): Depolama satırı silinebilir miktar (kuru hesap = temizlik)
    "launcher/core/src/cache.rs",  # DK (R1 b295eedf): önbellek temizliği meşgul / manifestsiz NEDEN döndürür
    "launcher/app/src/shell.rs",  # GI4-D1 (R1 9707c4ce) Onar / profil kaldır / öz-güncelleme seans kapısı + DK komutları
    "launcher/app/src/main.rs",  # GI4-D1 (R1 9707c4ce) + DK (R1 b295eedf) komut kaydı
    "launcher/app/ui/index.html",  # DK neden satırı + pasif görünüm (b295eedf) · Y445 adım adım güncelleme ilerlemesi (R1 a7d6bda4)
    "launcher/app/ui/i18n_catalog.js",  # DK + Y445 yeni metinler (launcher_make.py çıktısı)
    "launcher/i18n/tr.json",  # DK + Y445 yeni metinler (TR)
    "launcher/i18n/en.json",  # DK + Y445 yeni metinler (EN)
    "launcher/Cargo.toml",  # R3: sürüm 2.4.1 (sync_versions; Y370 — başlatıcı değişti)
    "launcher/app/tauri.conf.json",  # R3: sürüm 2.4.1 (sync_versions)
}

#: R242 (istem 120 · 2.4.2): yayın dalı `yayin/2.4.2` ← yayındaki 2.4.1 (`c8727638`). 2.4.2'nin BİLİNÇLİ başlatıcı değişiklikleri — liste DAR.
_R242_BASLATICI = {
    "launcher/README.md",  # R0 (36727142 README tazelemesi + 789d30f5 S-242.6 yol düzeltmesi) — belge, ürün kodu değil
    "launcher/app/ui/index.html",  # S-242.5 (R1 99fac88f): manifest geç gelince depolama satırı yeniden hesaplanır
}

#: R243 (istem 136 · 2.4.3): yayın dalı `yayin/2.4.3` ← yayındaki 2.4.2 (`80206ea2`). Önceki listelerde OLMAYAN bilinçli başlatıcı değişiklikleri — DAR.
_R243_BASLATICI = {
    "launcher/core/src/manifest.rs",  # K7 (C:G3): uygulama notu belge yorumu — kaynak kısa not (`kart`), `baslatici` komut adı (yalnız yorum)
    "launcher/app/coverage_classes.json",  # INC-C-35 (2)(3)(7): yeni salt okur komutun kapsam sınıfı (KP-3 defteri; ikiliye girmez)
    "launcher/.cargo/audit.toml",  # R3 (Y740) tao istisnası, 2.4.4 DC-13'te silindi (cargo-audit yapılandırması; derlemeye ve ikiliye girmez)
}

#: R244 (istem 143 DC · 2.4.4): yayındaki 2.4.3'ten sonra ilk kez KODU değişen başlatıcı dosyaları (ötekiler yukarıdaki listelerde) — DAR.
_R244_BASLATICI = {
    "launcher/core/src/firewall.rs",  # DC-07 (INC-C-36): durum sorgusu düşerse "sorun yok" değil "okunamadı"
    "launcher/core/src/update_approval.rs",  # DC-08: kurulamayan paket özette ayrı söylenir
    "launcher/core/src/lib.rs",  # DC-01 / BG97: iki yeni modülün kaydı
    "launcher/core/src/single_instance.rs",  # DC-01 (INC-C-36): ikinci başlatıcı açık olanı öne getirir (yeni)
    "launcher/core/src/overall_progress.rs",  # BG97: akışın tek toplam yüzdesi (yeni)
    "launcher/core/src/lock_retry.rs",  # R4-P.1 (yeni): takas, klasörü başka süreç tutuyorsa bekleyip yineler
    *(
        f"launcher/app/ui/fonts/inter-{k}.woff2" for k in (400, 600, 700, 800)
    ),  # TG 61: uygulamanın yazı tipi, ağsız (yeni)
    "launcher/app/ui/fonts/OFL.txt",  # TG 61: yazı tipinin lisansı
    "launcher/app/ui/logo.png",  # TG2d: üst şeridin ve "Hakkında"nın logosu (uygulama simgesinin 128 px'i)
}

#: 2.4.5 #V1: Tauri'nin her derlemede yazdığı izin şeması (kullanılabilecek izinlerin listesi). Yetki VERMEZ: yetkiler `capabilities` klasöründen
#: gelir (tek dosya, `_YETKI`). Eski kalırsa derleme ağacı kirletir, yayın derlemesi durur.
_YETKI = "launcher/app/capabilities/launcher-window.json"
_R245_SEMA = {
    f"launcher/app/gen/schemas/{ad}.json": "#V1: kilitteki Tauri 2.12.7'nin ürettiği izin şeması (ikiliye yetki eklemez)"
    for ad in ("acl-manifests", "capabilities", "desktop-schema", "windows-schema")
}

#: R245 (istem 147 · 2.4.5): yayındaki 2.4.4'ten sonra ilk kez KODU değişen / gelen başlatıcı dosyaları (ötekiler yukarıdaki listelerde) — DAR.
_R245_BASLATICI = {
    "launcher/core/src/backend_watch.rs",  # #41 (yeni): beklenmedik kapanan arka ucu sınırlı sayıda yeniden açan bekçi
    "launcher/core/src/offline_account.rs",  # #40 (yeni): internetsiz açılan hesabın yerel doğrulama kaydı
    "launcher/core/src/retired_models.json",  # #56 (yeni): eski sürümlerin silinebilecek model dosyaları (ad, boyut, özet)
    "launcher/core/src/secret_store.rs",  # #40: DPAPI yardımcıları çekirdek içinden kullanılır (yalnız görünürlük)
    _YETKI,  # YT-14 (yeni): başlatıcının kendi sayfası olay dinleyebilir, başka hiçbir şey
    *_R245_SEMA,
}

#: Aşağıdaki "yalnız yorum" / "yalnız ad" izinlerinden 2.4.5'te ÇIKANLAR: kodları değişti, gerekçeleri `_R245_KENDI_TABANINDAN`da. Kapalı
#: aralıklarda (2.4.3, 2.4.4) o izinler geçerli kalır.
_R245_KODU_DEGISEN = {
    "launcher/core/Cargo.toml",
    "launcher/core/src/auth.rs",
    "launcher/core/src/extract.rs",
    "launcher/core/src/model_list.rs",
    "launcher/core/src/test_source.rs",
}

#: C5 / C8 / C10 (istem 91 · Y758 / Y770): araç, sunucu ve test klasörleri taşındı; bu dört dosyada YALNIZ yorumdaki yol değişti (auth + net: C8, extract: C10). İzin koşullu: yorumsuz kod 2.4.2 / 2.4.3
#: tabanıyla birebir olmalı (`test_KRITIK_C5_yalniz_YORUM…`).
_C5_YALNIZ_YORUM = {
    "launcher/core/src/lang.rs",
    "launcher/core/src/auth.rs",
    "launcher/core/src/net.rs",
    "launcher/core/src/extract.rs",
}

#: C12 (istem 145): dosya adları İngilizceye çevrildi; bu dosyalarda yalnız modül / dosya ADI değişti (bugünkü yol → 2.4.2'deki yol). İzin koşullu:
#: yorumsuz kod, adlar çevrilince 2.4.2 tabanıyla birebir (`test_KRITIK_C5_yalniz_YORUM…`).
_C12_YALNIZ_AD = {
    "launcher/core/Cargo.toml": "launcher/core/Cargo.toml",
    "launcher/core/src/cache.rs": "launcher/core/src/onbellek.rs",
    "launcher/core/src/model_list.rs": "launcher/core/src/model_listesi.rs",
    "launcher/core/src/platform.rs": "launcher/core/src/platform.rs",
    "launcher/core/src/share.rs": "launcher/core/src/paylasim.rs",
    "launcher/core/src/test_source.rs": "launcher/core/src/test_kaynak.rs",
    "launcher/core/src/verify.rs": "launcher/core/src/verify.rs",
}
_C12_ESKI_YOL = {**_C12_YALNIZ_AD, "launcher/core/src/lang.rs": "launcher/core/src/dil.rs"}
_C12_MODUL = {
    "dil": "lang",
    "kabuk": "shell",
    "onbellek": "cache",
    "paylasim": "share",
    "model_listesi": "model_list",
    "guncelleme_onayi": "update_approval",
    "test_kaynak": "test_source",
}


def _c12_adlariyla(kod: str) -> str:
    """2.4.2 kodundaki modül adları (`dil::t`, `mod dil;`, `kabuk.rs`) → C12 adları; başka hiçbir şeye dokunmaz."""
    ad = "|".join(_C12_MODUL)
    kod = re.sub(rf"(?<!\w)({ad})(?=::|\.rs\b)", lambda m: _C12_MODUL[m[1]], kod)
    return re.sub(rf"\bmod ({ad});", lambda m: f"mod {_C12_MODUL[m[1]]};", kod)


#: Ürün kodu DEĞİL: Rust testleri + başlatıcının pytest kökü (C10: `launcher/tests`).
_TEST_KOKLERI = ("launcher/core/tests/", "launcher/tests/")


def test_KRITIK_baslatici_IKILISI_degismedi_yalniz_TEST_dosyasi():
    """Bu dalda launcher altında değişen dosyalar Rust TEST dosyaları ya da Y433 dar listesi olmalı (2.4.0 kurucusu donduruldu;
    Y433 ile yalnız GI3 düzeltme dosyaları için kalktı).

    CI (CH2): başka dalın koşusunda yerel `yayin/1.9.54` dalı yok, tam geçmişle gelen `origin/yayin/1.9.54` var → ona düşülür
    (yalnız ikisi de yoksa atlanır; atlama defterde değil = atlanan kapısı kırmızı)."""
    for ref in ("yayin/1.9.54", "origin/yayin/1.9.54"):
        r = subprocess.run(
            ["git", "diff", "--name-only", f"{ref}...HEAD", "--", "launcher"],
            cwd=KOK,
            capture_output=True,
            text=True,
            timeout=60,
            encoding="utf-8",
            errors="replace",
        )
        if r.returncode == 0:
            break
    if r.returncode != 0:
        pytest.skip(f"yayin/1.9.54 referansı yok (klon / CI): {r.stderr.strip()[:120]}")
    degisen = [s for s in r.stdout.splitlines() if s]
    izinli = (
        _Y433_GI3_BASLATICI
        | _R241_BASLATICI
        | _R242_BASLATICI
        | _R243_BASLATICI
        | _R244_BASLATICI
        | _R245_BASLATICI
        | _C5_YALNIZ_YORUM
        | set(_C12_YALNIZ_AD)
    )
    disarida = [s for s in degisen if not s.startswith(_TEST_KOKLERI) and s not in izinli]
    assert not disarida, f"başlatıcı ÜRÜN kodu Y433 / R241 listesi DIŞINDA değişti: {disarida}"


def test_KRITIK_V1_izin_semasi_YETKI_vermez():
    """Şema dosyaları listede olduğu için başlatıcıya yetki ekleyen değişiklik onların arkasına saklanamasın."""
    app = KOK / "launcher" / "app"
    verilen = json.loads((app / "gen" / "schemas" / "capabilities.json").read_text(encoding="utf-8"))
    assert [p.name for p in (app / "capabilities").iterdir()] == [Path(_YETKI).name], (
        "yetki dosyası eklendi: gerekçesiyle dar listeye yaz"
    )
    kaynak = json.loads((KOK / _YETKI).read_text(encoding="utf-8"))
    assert list(verilen) == [kaynak["identifier"]], "derlenmiş şema yetki dosyasıyla ayrışmış (başlatıcıyı derleyin)"
    for y in (verilen["launcher-window"], kaynak):
        assert y["windows"] == ["main"] and "remote" not in y and "webviews" not in y, (
            "yetki yalnız başlatıcının kendi penceresine"
        )
        assert y["permissions"] == ["core:event:allow-listen", "core:event:allow-unlisten"], (
            "yetki yalnız olay dinlemek"
        )


#: INC-C-25 (R4a-2 R4a2-TD-3): yukarıdaki kapı 1.9.54'ten beri BİRİKİMLİ (listelerin birleşimi) — 2.4.3'te değişen dosyaların hepsi önceki
#: listelerde olduğu için bilinçsiz bir değişikliği görmüyordu. Bu küme 2.4.3'ün KENDİ tabanından (yayındaki 2.4.2 = `80206ea2`) bilinçli
#: başlatıcı değişiklikleridir; her satır maddesiyle. 2.4.3 YAYINLANDI → bu aralık KAPALI (`_R243_TABAN` … `_R244_TABAN`), kayıt olarak kalır;
#: 2.4.4 de öyle (… `_R245_TABAN`). Açık dalı `_R245_KENDI_TABANINDAN` tutar.
_R243_TABAN = "80206ea26b13a64f95d8d278f2ab5de0a0cb35cb"
_R243_KENDI_TABANINDAN = {
    "launcher/app/src/shell.rs": "SHP-3 (C:G3): pencere yüklendi olayı · INC-C-35 (2)(3) kendiliğinden başlatma sorgusu",
    "launcher/app/src/main.rs": "SHP-3 · INC-C-4 (C:G3 / G5-L) · OK3 olu-kod / revert (pull_desktop_session) · INC-C-35",
    "launcher/app/ui/index.html": "SHP-1 / 3 · R4-C.1 / 2 / 4 · K7 · DIL-2 · UX-060…064 / 073 / 078 · INC-C-5…25 · INC-D-23 (C) · UX-065 (C:G5b-6)",
    "launcher/app/ui/i18n_catalog.js": "launcher_make.py çıktısı (tr / en.json ile birlikte)",
    "launcher/i18n/tr.json": "DIL-2 · SHP-3 · UX-060…078 · INC-C-15 / 25 · INC-D-23 (TR)",
    "launcher/i18n/en.json": "aynı anahtarlar (EN)",
    "launcher/core/src/backend.rs": "SHP-3 · INC-C-7 / 12 (kart yoklaması) · INC-C-34 (1) açık pencere · OK3 olu-kod / revert",
    "launcher/core/src/install.rs": "T9-145 kurulum kilidi dosyası iş bitince kalkar · INC-C-35 (1)(3) dış kayıt yerleri, kilit yoklaması",
    "launcher/app/coverage_classes.json": "INC-C-35 (2)(3)(7): yeni salt okur komutun kapsam sınıfı (KP-3 defteri)",
    "launcher/core/src/manifest.rs": "K7 (yalnız belge yorumu)",
    "launcher/core/src/flow.rs": "INC-C-34 (5) / INC-C-35 (2)(5)(7): yarıda kalan app açılımı, geri alınamadı türü · INC-C-25 M5 (test çapası)",
    "launcher/Cargo.toml": "R3: sürüm 2.4.3 (sync_versions)",
    "launcher/Cargo.lock": "R3: sürüm 2.4.3 (sync_versions)",
    "launcher/app/tauri.conf.json": "R3: sürüm 2.4.3 (sync_versions)",
    "launcher/README.md": "R3 / BAYATLAMA: README sürüm / komut satırı (belge)",
    "launcher/.cargo/audit.toml": "R3 (Y740): cargo-audit istisnası tao RUSTSEC-2026-0717 (yalnız Linux / BSD; ikiliye girmez), 2.4.4'te Tauri yükseltilince silinir",
    "launcher/app/windows/hooks.nsi": "K-C26 / INC-D-43 / INC-C-32 (D:G6a, D:G6b): kaldırma kutusu PEMF_kaldirildiKutu gerçek silme yolu · INC-C-35 (1)(d) dış kayıtlar (launcher_make.py çıktısı)",
}


#: C12: kapalı 2.4.3 aralığında git dosyaları O GÜNKÜ adlarıyla verir; yukarıdaki satırlar bugünkü adı taşır. Yalnız kapalı aralığa uygulanır:
#: açık dalda eski ad geri gelirse KIRMIZI kalır.
_C12_ONCEKI_AD = {
    "launcher/app/src/kabuk.rs": "launcher/app/src/shell.rs",
    "launcher/app/ui/i18n_katalog.js": "launcher/app/ui/i18n_catalog.js",
    "launcher/app/kapsam_siniflari.json": "launcher/app/coverage_classes.json",
}

#: R244 (2.4.4, istem 143): taban yayındaki 2.4.3 (`e65b5ae0`). Sürüm dosyaları ÖNCEDEN yazılı (yayın anında yeni kırmızı doğmasın).
_R244_TABAN = "e65b5ae03643eca1a46a88fcc79c1d966bfd4486"
_R244_KENDI_TABANINDAN = {
    "launcher/app/src/shell.rs": "DC-01 tek pencere + kilit nedeni · DC-05 pencere yönlendirme (yol yorumları: C5 / C8)",
    "launcher/app/src/main.rs": "DC-01 / 04 / 05 / 06 / 08: kurtarma kilitle, durdurma sonrası hata, yanıtsız arka uç, geri alma sonucu",
    "launcher/app/ui/index.html": "DC-02 … DC-06 tek durum kaynağı · BG85 / 86 / 97 / 98 · TG 60–62 (test yolu yorumları: C10)",
    "launcher/app/ui/i18n_catalog.js": "launcher_make.py çıktısı (tr / en.json ile birlikte)",
    "launcher/i18n/tr.json": "DC-03 … DC-12 · BG86 / 97 / 98 · TG 62 (TR)",
    "launcher/i18n/en.json": "aynı anahtarlar (EN)",
    "launcher/core/src/backend.rs": "DC-06 yanıtsız arka uç yoklaması (yol yorumları: C5 / C8)",
    "launcher/core/src/install.rs": "DC-01 kilit yoklaması gerçek · DC-10 Masaüstü'ndeki eski CSV'ler · DS-10 etkisiz PII ayarı kalkar",
    "launcher/core/src/firewall.rs": "DC-07 durum okunamadı ≠ sorun yok",
    "launcher/core/src/flow.rs": "DC-01 kurtarma kilitle · DC-08 `runtime.old` yokken geri alma HATA, açılamayan paket döngü kırıcıda",
    "launcher/core/src/manifest.rs": "yalnız belge yorumu (C5 / C6 yolları)",
    "launcher/core/src/lib.rs": "DC-01 / BG97: `single_instance` ve `overall_progress` modüllerinin kaydı",
    "launcher/core/src/single_instance.rs": "DC-01 (yeni): ikinci başlatıcı açık olanı öne getirir",
    "launcher/core/src/overall_progress.rs": "BG97 (yeni): akışın tek toplam yüzdesi",
    "launcher/core/src/lock_retry.rs": "R4-P.1 (yeni): takasta klasörü başka süreç tutuyorsa kısa süre bekleyip yineler",
    "launcher/core/src/update_approval.rs": "DC-08: kurulamayan paket özette ayrı söylenir",
    **{
        f"launcher/app/ui/fonts/inter-{k}.woff2": "TG 61 (yeni): uygulamanın yazı tipi, ağsız"
        for k in (400, 600, 700, 800)
    },
    "launcher/app/ui/fonts/OFL.txt": "TG 61 (yeni): yazı tipinin lisansı",
    "launcher/app/ui/logo.png": "TG2d (yeni): üst şeridin ve \"Hakkında\"nın logosu",
    "launcher/app/coverage_classes.json": "DC-01 / DC-07: yeni ince kabukların kapsam sınıfı (KP-3 defteri)",
    "launcher/app/windows/hooks.nsi": "launcher_make.py çıktısı + C10 yol yorumları",
    "launcher/Cargo.toml": "yayın: sürüm 2.4.4 (sync_versions)",
    "launcher/Cargo.lock": "DC-13 (INC-C-40): Tauri 2.12.7 → tao 0.37.3 (RUSTSEC-2026-0717) · yayın: sürüm 2.4.4",
    "launcher/app/tauri.conf.json": "yayın: sürüm 2.4.4 (sync_versions)",
    "launcher/README.md": "BAYATLAMA: komut listesi / yollar (belge)",
    "launcher/.cargo/audit.toml": "DC-13: tao RUSTSEC-2026-0717 ve unic-* satırları silindi (paketler kilitten çıktı)",
}

#: R245 (2.4.5, istem 147): taban yayındaki 2.4.4 (`31303a7a`). Sürüm dosyaları ÖNCEDEN yazılı (yayın anında yeni kırmızı doğmasın).
_R245_TABAN = "31303a7a70dbf09316c79119a3d849a5ac0371e0"
_R245_KENDI_TABANINDAN = {
    "launcher/app/src/shell.rs": "#40 `auth_offline` · #41 bekçi ve `arka_uc_durumu` · #56 açılışta eski model temizliği (ince kabuklar)",
    "launcher/app/src/main.rs": "#40 çevrimdışı hesap · #41 arka uç bekçisi · #56 onaydan sonra eski model temizliği",
    "launcher/app/ui/index.html": "#40 «Çevrimdışı başlat» hesabı açar · #41 arka uç durunca ekran söyler · Y871 bilgisayarın yazı tipi",
    "launcher/app/ui/i18n_catalog.js": "launcher_make.py çıktısı (tr / en.json ile birlikte)",
    "launcher/i18n/tr.json": "#40 · #41 yeni metinler (TR)",
    "launcher/i18n/en.json": "aynı anahtarlar (EN)",
    "launcher/app/coverage_classes.json": "#40 · #41 · #56: yeni işlevlerin kapsam sınıfı (KP-3 defteri)",
    "launcher/app/windows/hooks.nsi": "#40 çevrimdışı kayıt kaldırmada silinir · #41 sahiplik dosyası süreçten önce silinir",
    "launcher/core/Cargo.toml": "#40 · #41: `windows-sys` özellikleri (yeni paket yok) · yayın: sürüm 2.4.5",
    "launcher/core/src/auth.rs": "#40: jetonsuz (internetsizken yerelde doğrulanan) oturum",
    "launcher/core/src/backend.rs": "#40 jetonsuz devir ve silme bildirimi · #41 iptal edilebilir başlatma",
    "launcher/core/src/backend_watch.rs": "#41 (yeni): arka uç bekçisi",
    "launcher/core/src/extract.rs": "#40: profil paketi çevrimdışı kaydı ezemez",
    "launcher/core/src/flow.rs": "#41: iptal edilebilir başlatma",
    "launcher/core/src/install.rs": "#55 (Y805): petri bayrağı tanımsızken «0» yazılmaz",
    "launcher/core/src/lib.rs": "#40 · #41: yeni modüllerin kaydı",
    "launcher/core/src/manifest.rs": "Y840: yalnız test bölümü (sürüm dosyasının yeni yolu, `tools/version/`)",
    "launcher/core/src/model_list.rs": "#56: hiçbir pakette olmayan eski ürün modelleri silinir",
    "launcher/core/src/offline_account.rs": "#40 (yeni): çevrimdışı açma kaydı",
    "launcher/core/src/retired_models.json": "#56 (yeni): silinebilecek eski model dosyalarının tablosu",
    "launcher/core/src/secret_store.rs": "#40: DPAPI yardımcıları çekirdek içinden kullanılır",
    "launcher/core/src/test_source.rs": "#TS (Y847): yalnız test yardımcısı (`#[cfg(test)]`), sıra kapısı satır bölünmesinden etkilenmez",
    "launcher/Cargo.toml": "yayın: sürüm 2.4.5 (sync_versions)",
    "launcher/Cargo.lock": "yayın: sürüm 2.4.5 (sync_versions)",
    "launcher/app/tauri.conf.json": "yayın: sürüm 2.4.5 (sync_versions)",
    "launcher/README.md": "BAYATLAMA: yeni modüller ve komutlar (belge)",
    _YETKI: "YT-14 (yeni): başlatıcının kendi sayfası olay dinleyebilir (pencere açıldı, kart yazılıyor); başka yetki yok",
    **{
        f"launcher/app/ui/fonts/inter-{k}.woff2": "Y871 (kalktı): yazı tipi bilgisayarda seçili olan, dosya gömülmez"
        for k in (400, 600, 700, 800)
    },
    "launcher/app/ui/fonts/OFL.txt": "Y871 (kalktı): gömülü yazı tipinin lisansı",
    **_R245_SEMA,
}


@pytest.mark.parametrize(
    "taban_sha, uc, liste, ad",
    [
        (_R243_TABAN, _R244_TABAN, _R243_KENDI_TABANINDAN, "2.4.3 (kapalı)"),
        (_R244_TABAN, _R245_TABAN, _R244_KENDI_TABANINDAN, "2.4.4 (kapalı)"),
        (_R245_TABAN, "HEAD", _R245_KENDI_TABANINDAN, "2.4.5"),
    ],
    ids=["2.4.3", "2.4.4", "2.4.5"],
)
def test_KRITIK_INC_C25_baslatici_degisiklikleri_KENDI_tabanindan_DAR_listede(taban_sha, uc, liste, ad):
    """Önceki yayından bu yana değişen her başlatıcı ürün dosyası sürümün kendi listesinde gerekçesiyle (Rust test dosyaları hariç).
    Geçmişsiz klonda ATLAMAZ (D sınıfı deftere giremez) — KIRMIZI, nedenini söyler (CI tam geçmişle çeker)."""
    r = subprocess.run(
        ["git", "diff", "--name-only", f"{taban_sha}...{uc}", "--", "launcher"],
        cwd=KOK,
        capture_output=True,
        text=True,
        timeout=60,
        encoding="utf-8",
        errors="replace",
    )
    assert r.returncode == 0, f"yayın commit'i ({taban_sha[:8]}) git'te yok (sığ klon mu?): {r.stderr.strip()[:200]}"
    degisen = [s for s in r.stdout.splitlines() if s and not s.startswith(_TEST_KOKLERI)]
    izinli = set(liste) | _C5_YALNIZ_YORUM | set(_C12_YALNIZ_AD)
    if uc != "HEAD":
        degisen = [_C12_ONCEKI_AD.get(s, s) for s in degisen]
    else:
        izinli -= _R245_KODU_DEGISEN - set(liste)
    disarida = [s for s in degisen if s not in izinli]
    assert not disarida, (
        f"INC-C-25: {ad} başlatıcı ürün dosyası DAR liste dışında değişti (gerekçesiyle ekle): {disarida}"
    )
    assert all(len(g) >= 10 for g in liste.values()), "gerekçesiz satır"


@pytest.mark.parametrize("dosya", sorted((_C5_YALNIZ_YORUM | set(_C12_YALNIZ_AD)) - _R245_KODU_DEGISEN))
def test_KRITIK_C5_yalniz_YORUM_degisen_baslatici_dosyasinin_KODU_AYNI(dosya):
    """Dar listedeki C5 / C12 izni kod değişikliğini GİZLEYEMEZ: yorumsuz KOD `_R243_TABAN` (yayındaki 2.4.2) ile birebir (C12 adlarıyla). Satır
    bölünmesi kod değişikliği DEĞİLDİR; dize içeriğindeki tek boşluk bile öyledir (`bicimsiz_rust`)."""
    eski_yol = _C12_ESKI_YOL.get(dosya, dosya)
    r = subprocess.run(["git", "show", f"{_R243_TABAN}:{eski_yol}"], cwd=KOK, capture_output=True, timeout=60)
    assert r.returncode == 0, f"{_R243_TABAN[:8]}:{eski_yol} okunamadı (sığ klon mu?): {r.stderr[:200]!r}"
    eski, yeni = _c12_adlariyla(r.stdout.decode("utf-8")), (KOK / dosya).read_text(encoding="utf-8")
    oku = tomllib.loads if dosya.endswith(".toml") else bicimsiz_rust
    assert oku(yeni) == oku(eski), (
        f"{dosya}: C5 izni yalnız yorum içindi, KOD değişmiş — maddesiyle bir sonraki sürümün dar listesine yazın"
    )


def test_rust_yorum_soyucu_tam_satir_yorumlari_atar(pyt):
    metin = '/// `x/y`\n    // kok.join("a")\nlet a = "http://b"; // son\n//! modul\nkod();'
    assert pyt.rust_yorumsuz(metin) == 'let a = "http://b"; // son\nkod();'
    assert json.loads(json.dumps(pyt.taban_oku()["baslatici_sozlesmesi"]))  # JSON gidiş-dönüş
