# -*- coding: utf-8 -*-
"""STM32 FIRMWARE OTOMATİK GÜNCELLEME — manifest → plan → indir → yak → doğrula.

SAHİP KARARI (2026-09-22): *"cihaz kendi alcak… pemf uygulaması ilk açılışta client
güncelleme kontrol ediyor zaten, ardından stm için de güncelleme kontrol etcek donanım
güncellemesi ismi altında, varsa güncelleyecek sonra açılacak. bu sırada stm bağlı ya da
bağlı değil, internet var yok ayrımları temiz yapılmalı… bu işlemler tamamen otomatik
olmalı, kullanıcı müdahalesi minimumda."*

═══════════════════════════════════════════════════════════════════════════════
İŞ BÖLÜMÜ — üç modül, üç ayrı sorumluluk
═══════════════════════════════════════════════════════════════════════════════
  · `update/version_compat`   → **KARAR** (hangi ikili uyumlu, uyumsuzsa ne yapılmalı)
  · `update/stm_flash`     → **YAKMA** (ön kontrol, yedek, yak, banner, geri dön)
  · bu modül              → **ORKESTRASYON** (manifest, indirme, sıra, durum)

Ayrı tutulmalarının sebebi ölçülebilirlik: karar donanımsız/ağsız sınanır, yakma
donanımsız sınanır, burası da ikisini yamalayarak sınanır.

═══════════════════════════════════════════════════════════════════════════════
DEĞİŞMEZLER
═══════════════════════════════════════════════════════════════════════════════
⚠️ **ACİL DURDURMA ASLA KAPILANMAZ.** Bu modül seansı/E-stop'u engellemez; yalnız
   güncelleme yapar. (Kayıtlı ilke — `VersionGapBanner`: *"bir tıbbi cihazın uzaktan ACİL
   DURDURMASINI sürüm eşleşmesine bağlamak kabul edilemez"*.)
⚠️ **FAIL-QUIET, FAIL-SILENT DEĞİL.** İnternet yoksa / STM bağlı değilse kullanıcı
   rahatsız edilmez ama durum `durum()` ile GÖRÜNÜR kalır — internetsiz klinikte sahte
   uyarı üretilmez, destek mühendisi de neden atlandığını okur.
⚠️ **İNDİRME ZİNCİRİ YENİDEN YAZILMADI.** `update_manager`ın host-pin'i
   (`_validate_installer_url` — DÖNÜŞÜ okunur, D1.110), yönlendirme denetimli açıcısı (`_pinli_ac`),
   boyut tavanı (`_download_to`) ve özel geçici dizini (`_private_temp_path`) AYNEN kullanılır. İkinci
   bir indirici, ikinci bir güvenlik yüzeyi demektir; bu depoda "aynı kural iki yerde" sınıfının bedeli
   ölçülmüştür.
⚠️ **SHA256 ZORUNLU.** Manifest özet vermiyorsa firmware YAKILMAZ. Yakma geri dönüşü
   pahalı bir işlemdir; doğrulanmamış ikili yakılmaz.
"""

from __future__ import annotations

import contextlib
import hashlib
import json
import logging
import os
import shutil
import sys
import threading
import time
import urllib.error
from pathlib import Path, PureWindowsPath

from pemf_backend.update import update_manager as um
from pemf_backend.update import version_compat as su

logger = logging.getLogger("firmware_manager")

#: Firmware ikilisi için boyut tavanı. STM32F429 uygulama alanı ~2 MB; 8 MB bol pay.
#: ⚠️ `update_manager._MAX_INSTALLER_BYTES` (512 MB) BURADA KULLANILMAZ — firmware çok
#: daha küçüktür ve dar tavan, bozuk/ele geçmiş bir sunucuya karşı daha iyi korur.
_MAX_FIRMWARE_BYTES = 8 * 1024 * 1024

_durum_kilidi = threading.Lock()
_durum: dict = {
    "kontrol_edildi": False,
    "eylem": su.EYLEM_YOK,
    "gerekce": "henüz kontrol edilmedi",
    "clientSurum": "",
    "firmwareSurum": "",
    "hedefSurum": "",
    "uygulandi": False,
    "hata": "",
    # D1.119 · Y16 — LAUNCHER'ın okuyacağı durum (`/api/health` → `firmwareGuncelleme`): uyum (True/False/None) ve
    # "client geri alınmalı" sinyali (KESİN uyumsuz + STM bağlı + ileri gidilemiyor). Geri almayı LAUNCHER yapar.
    "uyum": None,
    "istemciGeriAlinmali": False,
    # YH B2 · S-YLI.4 (yalnız-ek): bu karar STM 20 sn'de bağlanmadığı için yapılan YEDEK ÖLÇÜM mü (`backend_service.
    # DONANIM_KARAR_YEDEK_S`)? `True` iken gerçek karar ilk el sıkışmada GELECEK — launcher bunu son karar saymaz, bütçe içinde
    # bekler (`launcher/core/src/backend.rs::firmware_karari_govdeden`). Gerçek karar her zaman `False` yazar.
    "yedekOlcum": False,
    # LN L1 · Y82 (yalnız-ek): açılışta bulunan "yarım yakma" kaydının akıbeti — None (kayıt yok) ya da
    # {"sonuc": "tamamlanmis" | "geri_donuldu" | "elle" | "basarisiz", "ayrinti": "…"}.
    "yarimYakma": None,
    # Y843 (yalnız-ek): önerilen kart yazılımının akıbeti {"hedef", "durum": OD_*, "neden"} (öneri yok / kart zaten güncel → None) ve karar
    # veren kural {"kaynak": "ag" | "kayitli" | "paket", "revizyon"}. Destek paketi de bunu taşır.
    "onerilen": None,
    "kural": None,
    # OF1 d · Y321 (yalnız-ek): otomatik kart yazımı neden açık / kapalı — None (denetim yok) ya da `otomatik_yakma()` nedeni.
    "otomatikYakma": None,
}

# ══════════════════════════════════════════════════════════════════════════════
# EKRANDAKİ KART DURUMU — Y809 (2.4.5): `live_state` `kartGuncelleme` (WS `kart_guncelleme`); metin arayüz kataloğunda
# ══════════════════════════════════════════════════════════════════════════════
#: `durum`: kart denetiminin son hâli (kart yok / karar verilemedi → None). İzin listesi `live_state.KART_DURUMLARI`.
KD_UYUMLU, KD_GUNCELLENECEK, KD_INTERNET, KD_GUNCELLENIYOR, KD_BASARISIZ, KD_ESKI_SURUMLE, KD_YARIM = (
    "uyumlu",
    "guncellenecek",
    "internet_bekleniyor",
    "guncelleniyor",
    "basarisiz",
    "eski_surumle",
    "yarim_kaldi",
)
#: `eylem`: operatörün yapacağı iş. İzin listesi `live_state.KART_EYLEMLERI`.
EY_YOK, EY_INTERNET, EY_SEANS, EY_KILIT, EY_YAKICI, EY_STLINK, EY_YENIDEN, EY_DESTEK, EY_KABLO = (
    "yok",
    "internet",
    "seansi_bitir",
    "kilidi_ac",
    "yakici",
    "stlink",
    "yeniden_baslat",
    "destek",
    "kabloyu_tak",
)
#: `durum()["onerilen"]["durum"]` — önerilen yazılımın akıbeti (Y843).
OD_OLCULDU, OD_BOSTA, OD_YAZILAMIYOR, OD_DENENDI, OD_BIRAKILDI, OD_YAZILDI, OD_TUTMADI = (
    "olculdu",
    "bosta_bekliyor",
    "yazilamiyor",
    "denendi",
    "birakildi",
    "yazildi",
    "tutmadi",
)
#: Y843: aynı kart + aynı imaj en çok bu kadar yazılır (ikincisi sonraki takışta / açılışta ya da yarım kalan yazmanın onarımı).
YAZMA_HAKKI = 2
#: `bekleme_nedeni()`: ertelenen denetim neyi bekliyor (`backend_service._donanim_guncellemesi_kur` yeniden dener).
#: MESGUL: seans / bobin / kilit bitince · INTERNET: internet gelince + aralıklı · AG_KURALI: paketteki kuralla karar verildi, internet
#: gelince bir kez daha bakılır (yayındaki kural daha yeni olabilir) · BOSTA: önerilen yazılım programın bir süre boş kalmasını bekliyor.
BK_YOK, BK_MESGUL, BK_INTERNET, BK_AG_KURALI, BK_BOSTA = "", "mesgul", "internet", "ag_kurali", "bosta"

_kart_kilidi = threading.Lock()
_kart: dict = {"durum": None, "eylem": EY_YOK, "ag_okundu": True, "bekler": BK_YOK, "numara_bekler": False}
#: Kalıcı kaydı OLMAYAN denemeler ({"sha256", "kart"}): `son_yakma.json` yazılamadı ya da karta yazılamadan duruldu (yedek alınamadı) →
#: kart her takılışta yeniden denenmez. Yalnız bellekte: uygulama yeniden açılınca bir kez daha denenir.
_surec_denemeleri: list[dict] = []
#: Yarım yakma kurtarması bu süreçte denenen kartlar (ST-Link seri no; okunamadıysa ""): başarısız kurtarma her bağlantıda yinelenmez.
_surec_kurtarmalari: set[str] = set()
#: Y843: önerilen imaj (SHA) bu TAKIŞTA denendi → ekranda kalan satırın eylemi (None: satır yok). Kart çıkarılınca boşalır: ikinci deneme
#: sonraki takışta. Anahtar kart değil imajdır — takılı kart değişmeden seri numarası sorulmaz (sorgu kartı yeniden başlatır).
_takista_denenen: dict[str, str | None] = {}
#: Takılı kartın ST-Link numarası, bu takışta bir kez öğrenildiyse (her soru kartı yeniden başlatır). Kart çıkınca / yeniden bağlanınca unutulur;
#: yazma yine kendi sorusuyla bu numaraya sabitlenir (`stm_flash.stlink_sec`).
_takili: dict[str, str] = {}
#: Konuşmayan kartın ({"sn", "t"}) nöbette ilk görüldüğü an: yeni takılan sağlam kart da önce sessizdir (açılış + el sıkışma).
_sessiz: dict = {}
#: Takılıyken yarım kalan kart: {"isaret": o andaki açılış satırı sayacı} — sayaç ilerleyince kart konuşmuş demektir.
_yarim_takili: dict[str, int] = {}


def _kart_durumu_yaz(
    durum: str | None,
    eylem: str = EY_YOK,
    *,
    kart: str = "",
    hedef: str = "",
    kod: str | None = None,
    ayrinti: str = "",
    bekler: str = BK_YOK,
) -> None:
    """Kart denetiminin sonucunu ekrana (canlı durum) ve yeniden denemeye (`bekleme_nedeni`) yazar — TEK yer. `bekler`: ekranda bir eylem
    görünmeden beklenen neden (önerilen yazılım: kart çalışıyor, kullanıcıdan bir şey istenmez)."""
    from pemf_backend.device import firmware_flash_window as pencere

    with _kart_kilidi:
        _kart.update(durum=durum, eylem=eylem, bekler=bekler)
    pencere.yarim_caresi(destek=eylem == EY_DESTEK)
    _kart_guncelleme_bildir(kod, ayrinti, durum=durum, eylem=eylem, kartSurum=kart, hedefSurum=hedef)


class KartMesgul(Exception):
    """Kartın numarası ŞU AN sorulamaz (seans / bobin / ACİL DURDUR kilidi): "numara bilinmiyor" DEĞİL — karar engel kalkınca verilir."""


def kart_takildi() -> None:
    """Yeni bağlantı: kart konuşuyor; öncekinden başkası olabilir → öğrenilen numara geçersiz. Yarım yazılmış kart da konuşabilir (bozuk bellek açılışı
    engellemeyebilir) → bobin engelini bağlantı değil, hemen ardından koşan denetim kaldırır (`_denetle`)."""
    _takili.clear()
    _sessiz.clear()
    if yarim_kart_var():
        _yarim_isaretle(True)


def kart_ayrildi() -> None:
    """Kart çıkarıldı: ekranda takılı olmayan kartın durumu KALMAZ, beklenen yeniden deneme düşer (yeni kart kendi denetimini başlatır).
    Yakma penceresi açıkken dokunulmaz — kart yazılırken yeniden başlar ve bağlantı bir an kopar.
    Y843: yazımı yarıda kesilen kart «bağlı değil»e dönmez; ekran nedenini ve kabloyu takmayı söylemeyi sürdürür."""
    if _yakiliyor_mu():
        return
    _takista_denenen.clear()
    _takili.clear()
    _sessiz.clear()
    if not _stlink_gorunuyor():
        _surec_kurtarmalari.clear()  # kablo gerçekten çıktı: sonraki takışta onarım bir kez daha denenir
    # Çalışan kart çıktıysa duran kayıt başka kartındır: onun yazısı gösterilmez.
    if yarim_kart_var() and _kart["durum"] not in (KD_UYUMLU, KD_ESKI_SURUMLE):
        _yarim_ekrani()
    else:
        _kart_durumu_yaz(None)


#: Önceki sunucudan kalan yakıcı (2.4.5, İNC-L): yoklama aralığı ve ekranın «güncelleniyor» demeyi bıraktığı süre (sn) — `stm_flash.yak`
#: kendi yakıcısını en çok 600 sn bekler; onu aşan yakıcı asılıdır.
YETIM_YOKLAMA_S = 1.0
YETIM_SINIR_S = 600.0
_yetim: dict = {"beklendi": False}


def yetim_yakiciyi_karsila():
    """Önceki sunucu karta yazarken çöktüyse / kapatıldıysa yakıcısı yaşıyor olabilir. Yakıcı yoksa None; varsa YAKMA PENCERESİNİ hemen açar ve
    yakıcının bitmesini bekleyip pencereyi kapatan işlevi döner (çağıran onu kendi iş parçacığında koşturur).

    Pencere açıkken her şey bu sunucunun kendi yakmasındaki gibidir: bobin / seans / AI Pro başlamaz, başlatıcı kapanışta bekler, ekran
    «güncelleniyor, kabloyu çıkarmayın» der. ACİL DURDUR kapılanmaz (port açık kalır, STOP kartın hattına yazılır).
    Yakıcı ÖLDÜRÜLMEZ (kart yarım kalır); `YETIM_SINIR_S`yi aşarsa ekran bilgisayarı yeniden başlatmayı ister (#Z4: kilidi yalnız o ya da
    yakıcının bitmesi açar; yarım yazma sonraki açılışta onarılır), beklemeye devam edilir."""
    from pemf_backend.device import firmware_flash_window as pencere
    from pemf_backend.update import stm_flash as sy

    yakici = sy.yasayan_yakici()
    if not yakici:
        return None
    logger.warning(
        "önceki sunucudan kalan yakıcı karta yazmayı sürdürüyor: %s — kart denetimi ve yakma bekliyor", yakici
    )
    baslangic = time.monotonic()
    acik_pencere = contextlib.ExitStack()
    acik_pencere.enter_context(pencere.ac())
    _yetim["beklendi"] = True
    _kart_durumu_yaz(KD_GUNCELLENIYOR)

    def _bekle() -> None:
        asildi = False
        with acik_pencere:
            while sy.yasayan_yakici():
                if not asildi and time.monotonic() - baslangic >= YETIM_SINIR_S:
                    asildi = True
                    logger.error("yakıcı %.0f sn'dir bitmedi (asılı): %s — öldürülmüyor", YETIM_SINIR_S, yakici)
                    _kart_durumu_yaz(KD_BASARISIZ, EY_YENIDEN)
                time.sleep(YETIM_YOKLAMA_S)
        logger.info("önceki sunucudan kalan yakıcı bitti — kart denetimi sürüyor")

    return _bekle


def bekleme_nedeni() -> str:
    """Son denetim neyi bekliyor (`BK_*`); beklenen bir şey yoksa ""."""
    with _kart_kilidi:
        d = dict(_kart)
    if d.get("bekler"):
        return d["bekler"]
    if d["eylem"] in (EY_SEANS, EY_KILIT):
        return BK_MESGUL
    if d.get(
        "numara_bekler"
    ):  # yarım yazma kaydı kimin, seans sürerken sorulamadı → program boş kalınca denetim baştan koşar
        return BK_BOSTA
    if d["eylem"] == EY_INTERNET:
        return BK_INTERNET
    return BK_AG_KURALI if d["durum"] is not None and not d["ag_okundu"] else BK_YOK


# ══════════════════════════════════════════════════════════════════════════════
# OTOMATİK YAZIM BAYRAĞI — OF1 d · Y321 (sahip 25-11; Y1 DEĞİŞTİ)
# ══════════════════════════════════════════════════════════════════════════════
#: Kill-switch / açma değişkeni. Sahada yeniden derlemeden kapatılabilir: açık `0` (ya da '1' dışında HER açık değer) yazmaz.
BAYRAK = "PEMF_FW_AUTO_UPDATE"
#: Launcher backend'i HER ZAMAN bu değişkenle başlatır (`launcher/core/src/install.rs::ENV_LAUNCHER_VERSION`; `sync_worker` aynı işaret).
LAUNCHER_ISARETI = "PEMF_LAUNCHER_VERSION"
#: `otomatik_yakma()` nedenleri (`/api/health` → `firmwareGuncelleme.otomatikYakma`).
OY_ACIK, OY_KAPALI, OY_VARSAYILAN_ACIK, OY_VARSAYILAN_KAPALI = "acik", "kapali", "varsayilan_acik", "varsayilan_kapali"


def kurulu_urun_mu() -> bool:
    """Y321: KURULU ürün = donmuş (PyInstaller) EXE **ve** launcher çocuğu. Kaynaktan koşu / klon / test / tezgâh betikleri (Y2) ikisini
    birden taşımaz — donmuş EXE'nin elle (tezgâhta) başlatılması da launcher çocuğu değildir."""
    return bool(getattr(sys, "frozen", False)) and bool((os.environ.get(LAUNCHER_ISARETI) or "").strip())


def otomatik_yakma() -> tuple[bool, str]:
    """(açık mı, neden) — otomatik kart yazımının TEK karar yeri (`backend_service` açılışı + gerekçeler).

    Açık değer her yerde kazanır: yalnız `'1'` (boşluk kırpılır) açar; `'0'` kill-switch ve başka HER açık değer (`''`, `'false'`,
    `'true'` …) kapatır. Değişken TANIMSIZSA kurulu üründe AÇIK (Y321), kaynakta KAPALI (Y2)."""
    ham = os.environ.get(BAYRAK)
    if ham is not None:
        return (True, OY_ACIK) if ham.strip() == "1" else (False, OY_KAPALI)
    if kurulu_urun_mu():
        return True, OY_VARSAYILAN_ACIK
    return False, OY_VARSAYILAN_KAPALI


def _kapali_nedeni(neden: str) -> str:
    """Kapalı otomatik yazımın insan-okur nedeni (gerekçe / yarım yakma ayrıntısı); nasıl açılacağını da söyler."""
    if neden == OY_KAPALI:
        return (
            f"otomatik yakma KAPALI ({BAYRAK}='{os.environ.get(BAYRAK, '')}' — kill-switch; yalnız {BAYRAK}=1 ya da kurulu üründe "
            "değişken tanımsızken yazar)"
        )
    return (
        f"otomatik yakma KAPALI (kaynaktan / test / tezgâh koşusu — Y2; kurulu üründe değişken tanımsızken AÇIK (Y321), burada "
        f"yalnız {BAYRAK}=1 açar)"
    )


def _uygulanmama_nedeni() -> str:
    """`uygula=False` ile çağrılan denetimin nedeni: bayrak kapalıysa onun nedeni; bayrak açıkken çağıran yalnız ölçüm istemiştir."""
    acik, neden = otomatik_yakma()
    return "bu denetim YALNIZ ÖLÇÜM (yazma istenmedi)" if acik else _kapali_nedeni(neden)


def _yakiliyor_mu() -> bool:
    """LN L1 · Y82: oto-firmware YAKMA PENCERESİ şu an açık mı (MCU yeniden programlanıyor)? Launcher kapanışta bunu görürse uyarır ve
    yakmanın bitmesini bekler; yakıcıyı (`STM32_Programmer_CLI`) öldürmez."""
    try:
        from pemf_backend.device import firmware_flash_window as pencere

        return pencere.acik_mi()
    except Exception:  # noqa: BLE001 — sağlık ucu ASLA düşmez
        return False


def durum() -> dict:
    """`/api/health` ve destek paketi için anlık görüntü. ⚠️ Sır/DEĞER taşımaz.

    LN L1 · Y82: `yakiliyor` (yalnız-ek) OKUMA ANINDA pencereden türetilir — saklanan durum yakma bittiğinde bayatlamasın."""
    with _durum_kilidi:
        d = dict(_durum)
    d["yakiliyor"] = _yakiliyor_mu()
    return d


def _durum_yaz(**alanlar) -> dict:
    with _durum_kilidi:
        _durum.update(alanlar)
    return durum()


# ══════════════════════════════════════════════════════════════════════════════
# KALICI KAYITLAR (veri kökü `firmware_yedek/`) — LN L1 · Y80 / Y82
# ══════════════════════════════════════════════════════════════════════════════
#: Y80: bu cihazda otomatik denenmiş SON ikilinin kaydı (SHA, hedef, kartın bildirdiği, zaman, sonuç kodu) — aynı SHA bir daha OTOMATİK
#: yakılmaz. 2.4.5 (Y809): program açıkken başka kart takılabilir → kayıt `denemeler` listesinde her KARTIN son denemesini tutar
#: ({sha256, kart = ST-Link seri no, …}). Kartı yazmayan eski kayıt her kart için geçerlidir (fail-closed); sonraki deneme onun yerine geçer.
SON_YAKMA_DOSYASI = "son_yakma.json"
DENEME_TUT = 50
#: Karta yazmadan hemen ÖNCE kaydedilen, sonucu henüz belli olmayan deneme. Sonuç sonradan kaydedilemezse (dolu disk, salt okunur dosya) bu
#: sayılır: tutmayan yazma her açılışta yinelenmez. Kayıt baştan yazılamıyorsa karta da yazılmaz.
ACIK_DENEME = "yaziliyor"
#: Y82: yakmadan ÖNCE yazılır, doğrulama bittikten SONRA silinir — açılışta görülürse yakma YARIDA kalmıştır.
YARIM_YAKMA_DOSYASI = "yarim_yakma.json"
#: Y809: yarım kalan kart çıkarılıp başka kart yakılırsa eski kayıt EZİLMEZ, kartının seri numarasıyla kenara alınır.
YARIM_YAKMA_AYRIK = "yarim_yakma_{}.json"
#: Y843: ağdan okunan EN YENİ revizyonlu kural. İnternetsiz açılışta paketteki eski kural onun yerine geçip kartı geri çevirmesin
#: (yayından 2.6'ya döndürülen kart, internet kesilince yeniden 2.7'ye yazılırdı).
SON_KURAL_DOSYASI = "son_kural.json"
#: Y80: ilk yakmanın yedeğinin ADI (asıl saha firmware'i) — tutma sınırıyla budanmaz.
ILK_YEDEK_DOSYASI = "ilk_yedek.txt"


def _kayit_oku(kok: Path | None, ad: str) -> dict | None:
    if kok is None:
        return None
    try:
        veri = json.loads((Path(kok) / ad).read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None
    except Exception as e:  # noqa: BLE001 — bozuk kayıt "kayıt var" sayılır (aşağıda); içeriği okunamaz
        logger.warning("firmware kaydı okunamadı (%s: %s) — bozuk kayıt", ad, type(e).__name__)
        return {"bozuk": True}
    return veri if isinstance(veri, dict) else {"bozuk": True}


def _kayit_yaz(kok: Path | None, ad: str, veri: dict) -> None:
    """Atomik yazım (geçici dosya + `os.replace`). Hata FIRLATIR — çağıran karar verir (Y82: yarım kayıt yazılamazsa yakılmaz).

    Y876: hem içerik hem yeni ad diske indirilir. Önbellekte kalsaydı yazma ortasında kesilen elektrik kaydı geri alır, kart hakkı yenilenirdi."""
    if kok is None:
        raise OSError("firmware_yedek dizini çözülemedi")
    hedef = Path(kok) / ad
    hedef.parent.mkdir(parents=True, exist_ok=True)
    gecici = hedef.with_name(hedef.name + f".{os.getpid()}.tmp")
    gecici.write_text(json.dumps(veri, ensure_ascii=False, indent=2), encoding="utf-8")
    _diske_indir(gecici)
    os.replace(gecici, hedef)
    _diske_indir(hedef)


def _diske_indir(yol: Path) -> None:
    with open(yol, "rb+") as f:
        os.fsync(f.fileno())


def _kayit_sil(kok: Path | None, ad: str) -> None:
    if kok is None:
        return
    try:
        (Path(kok) / ad).unlink(missing_ok=True)
    except OSError as e:
        logger.warning("firmware kaydı silinemedi (%s): %s", ad, e)


def _zaman() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%S%z")


# ══════════════════════════════════════════════════════════════════════════════
# MANIFEST
# ══════════════════════════════════════════════════════════════════════════════
#: ⚠️ Y17 (sahip) · D1.120: firmware uyum kuralları AYRI bir yayın varlığındadır — `exe/latest.json`'a BAĞLANMAZ (o dosya
#: 2026-07-01'den beri değişmemiş, kapalı eski EXE kanalının 1.4.0 taslağı — B-4.25). Varlığı yayınlamak sahibin "yayınla"
#: kararıdır; yayınlanmamışsa (HTTP 404) "kural yok" → EYLEM_YOK (hata DEĞİL). Biçim `manifest_oku` belgesinde.
UYUM_ETIKETI = "firmware-uyum"
UYUM_VARLIGI = "firmware_uyum.json"
UYUM_URL = f"https://github.com/{um._UPDATE_REPO}/releases/download/{UYUM_ETIKETI}/{UYUM_VARLIGI}"
#: CY2 c2 · Y353-7 (sahip 30-11, İG-9.48): test / build / senaryo YALITIM anahtarı — YALNIZ '0' iken uyum varlığı için AĞA
#: ÇIKILMAZ (dönüş None = okunamadı → BEKLE; internetsiz sahayla aynı dal). Tanımsız ya da başka her değer = ürünün bugünkü
#: davranışı (sahada ağdan okur — DEĞİŞMEZ). Veren: tools/testkit/src/pemf_testkit/plugin.py (tüm süit) · build_backend_exe.ps1 AI kapısı ·
#: product_cases.py. Kapı: backend/server/tests/test_CY2c2_fw_manifest_net_isolation_key_IG948.py
MANIFEST_AG_ANAHTARI = "PEMF_FW_MANIFEST_AG"


def manifest_agi_kapali() -> bool:
    return os.environ.get(MANIFEST_AG_ANAHTARI, "").strip() == "0"


def manifest_oku(timeout: float = 15.0) -> dict | None:
    """Y17 firmware uyum varlığı (`UYUM_URL`) → `firmware.stm32` + `uyumluluk`. Varlık yayınlanmamışsa (404) `{}` = "kural
    yok"; ağ yok / bozuk / tavan aşımı → None (fail-quiet: BEKLE). İndirme zincirinin AYNISI: kaynak pini
    (`_validate_installer_url`, dönüşü okunur) + her yönlendirmesi doğrulanan açıcı (`_pinli_ac`) + boyut tavanı.

    Beklenen biçim:
        {"firmware": {"stm32": {"version": "2.4", "url": "https://github.com/<depo>/releases/download/…/pemf_fw.bin",
                                "sha256": "...", "previousStable": {"version": "...", "url": "...", "sha256": "..."}}},
         "uyumluluk": [{"clientMin": "...", "clientMax": "", "firmwareMin": "...", "firmwareMax": ""}]}
    """
    if manifest_agi_kapali():
        logger.info(
            "firmware uyum varlığı OKUNMADI — ağ okuması kapalı (%s=0, yalıtım) — kontrol ertelendi",
            MANIFEST_AG_ANAHTARI,
        )
        return None
    ok, hata = um._validate_installer_url(UYUM_URL)
    if not ok:
        logger.error("firmware uyum varlığının adresi pin dışında (%s) — kontrol atlanıyor", hata)
        return None
    try:
        with um._pinli_ac(
            UYUM_URL, timeout=timeout, headers={"User-Agent": "pemf-fw-updater", "Cache-Control": "no-cache"}
        ) as r:
            ham = r.read(um._MAX_MANIFEST_BYTES + 1)
        if len(ham) > um._MAX_MANIFEST_BYTES:
            raise ValueError("manifest boyut tavanını aştı — reddedildi")
        veri = json.loads(ham.decode("utf-8"))
        if not isinstance(veri, dict):
            raise ValueError("firmware uyum varlığı bir JSON nesnesi değil")
        return veri
    except urllib.error.HTTPError as e:
        if e.code == 404:
            logger.info("firmware uyum varlığı YAYINLANMAMIŞ (404, Y17) — uyumluluk kuralı yok")
            return {}
        logger.warning("firmware uyum varlığı okunamadı (HTTP %s) — kontrol atlanıyor", e.code)
        return None
    except Exception as e:  # noqa: BLE001
        # ⚠️ exc_info ŞART: bu depoda `logger.info(..., e)` bir kök nedeni saatlerce gizledi
        # (A9). "İnternet yok" ile "manifest bozuk" farklı arızalardır.
        logger.warning("firmware manifesti okunamadı (%s) — kontrol atlanıyor", type(e).__name__, exc_info=True)
        return None


# ── PAKETTEKİ KURAL + İMAJ — Y809 (2.4.5): internetsiz klinikte de denetim ve güncelleme ──
#: Yalıtım anahtarı (yalnız '0' kapatır): test süiti paketteki kuralı görmez — kaynaktan koşarken bu depo dosyasıdır ve takılı GERÇEK karta
#: yazma yolunu internetsiz de açardı. Ölçen test kendisi siler (tools/testkit/src/pemf_testkit/plugin.py).
PAKET_ANAHTARI = "PEMF_FW_PAKET"
#: Uygulama paketinde (ve kaynakta `assets/release/` altında) kuralın önerdiği imajın klasörü.
PAKET_IMAJ_DIZINI = "firmware-images"


def _paket_dizini() -> Path | None:
    if os.environ.get(PAKET_ANAHTARI, "").strip() == "0":
        return None
    from pemf_backend.common import package_paths, path_utils

    return Path(path_utils.packaged_resource_path(package_paths.KART_YAZILIMI))


def paket_kurali() -> dict | None:
    """Uygulamayla gelen uyum varlığı (`manifest_oku` ile AYNI biçim); yok / bozuk → None (yalnız ağdaki kural kalır)."""
    dizin = _paket_dizini()
    if dizin is None:
        return None
    try:
        veri = json.loads((dizin / UYUM_VARLIGI).read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        logger.warning("paketteki kart uyum kuralı okunamadı (%s) — yalnız ağdaki kural kullanılır", type(e).__name__)
        return None
    if not isinstance(veri, dict):
        logger.warning("paketteki kart uyum kuralı bir JSON nesnesi değil — yalnız ağdaki kural kullanılır")
        return None
    return veri


def _revizyon(varlik: dict | None) -> int:
    """Kuralın revizyonu; yok ya da tam sayı değilse 0 (2.4.4 ve öncesinin yayını revizyonsuzdur → paketteki daha yenidir)."""
    r = (varlik or {}).get("revizyon")
    return r if isinstance(r, int) and not isinstance(r, bool) else 0


def _etkin_kural() -> tuple[dict | None, bool]:
    """(uyum varlığı, ağ okundu mu). Yayındaki, daha önce yayından okunup saklanan ve paketteki kuraldan `revizyon`u EN BÜYÜK olan geçerlidir;
    eşitlikte sıra budur (yayın düzeltilebilir). Böylece uygulama yayınlanmadan yalnız kart yazılımı yayınlanabilir ya da herkes önceki kart
    yazılımına döndürülebilir (Y843); eski (revizyonsuz) yayın ise paketteki yeni öneriyi ezmez."""
    ag = manifest_oku()
    kok = _yedek_dizini()
    kayitli = _kayit_oku(kok, SON_KURAL_DOSYASI)
    adaylar = [("ag", ag), ("kayitli", kayitli if _revizyon(kayitli) else None), ("paket", paket_kurali())]
    kaynak, secilen = max(((k, v) for k, v in adaylar if v), key=lambda kv: _revizyon(kv[1]), default=("", ag))
    if ag and kaynak == "ag" and _revizyon(ag) and ag != kayitli:
        try:
            _kayit_yaz(kok, SON_KURAL_DOSYASI, ag)
        except OSError as e:
            logger.warning("yayındaki kart kuralı saklanamadı (%s) — internetsiz açılışta paketteki kullanılır", e)
    if ag and kaynak != "ag":
        logger.info(
            "yayındaki kart kuralı (revizyon %s) %s kuraldan (%s) eski — o kullanılıyor",
            _revizyon(ag),
            kaynak,
            _revizyon(secilen),
        )
    _durum_yaz(kural={"kaynak": kaynak, "revizyon": _revizyon(secilen)} if kaynak else None)
    return secilen, ag is not None


def _paketten_al(sha: str) -> Path | None:
    """İstenen imaj (SHA) uygulama paketindeyse ÖZEL geçici dizine doğrulanmış kopyası; değilse None (indirilir). Pakette kuralın önerdiği
    imajın yanında geri dönüş imajı da durur (Y843) → ada değil özete bakılır. Kopyanın özeti tutmazsa silinir ve kullanılmaz."""
    dizin = _paket_dizini()
    if dizin is None or not sha:
        return None
    from pemf_backend.update.stm_flash import sha256 as _ozet

    hedef = um._private_temp_path("pemf_fw.bin")
    try:
        for kaynak in sorted((dizin / PAKET_IMAJ_DIZINI).glob("*.bin")):
            if kaynak.stat().st_size <= _MAX_FIRMWARE_BYTES:
                shutil.copyfile(kaynak, hedef)
                if _ozet(hedef) == sha:
                    return hedef
    except OSError as e:
        logger.warning("paketteki kart yazılımı imajı kopyalanamadı (%s) — indirilecek", type(e).__name__)
    else:
        logger.warning("istenen kart yazılımı (SHA256 %s) pakette yok ya da bozuk — indirilecek", sha)
    _gecici_sil(hedef)
    return None


def _stm32_girdisi(manifest: dict) -> dict:
    fw = manifest.get("firmware")
    if not isinstance(fw, dict):
        return {}
    girdi = fw.get("stm32")
    return girdi if isinstance(girdi, dict) else {}


def _kurallar(manifest: dict) -> list[dict]:
    k = manifest.get("uyumluluk")
    return [x for x in k if isinstance(x, dict)] if isinstance(k, list) else []


# ══════════════════════════════════════════════════════════════════════════════
# İNDİRME — update_manager'ın güvenlik zinciriyle
# ══════════════════════════════════════════════════════════════════════════════
#: `firmware_indir` / `_ikili_al` hatasının AĞ kaynaklı olduğunu söyleyen önek (ekranda «internet bekleniyor»; özet / adres hatası değil).
INDIRME_HATASI = "indirme başarısız"


def _ikili_al(girdi: dict) -> tuple[Path | None, str]:
    """(yol, hata): imaj paketteyse oradan, değilse yayından. İki yolda da SHA256 doğrulanmadan dosya DÖNMEZ."""
    sha = str(girdi.get("sha256", "")).strip().lower()
    yol = _paketten_al(sha)
    if yol is not None:
        return yol, ""
    if (
        manifest_agi_kapali() and not _kart["ag_okundu"]
    ):  # kural paketten geldi: yalıtım anahtarı imaj için de ağa çıkarmaz
        return None, f"{INDIRME_HATASI}: ağ okuması kapalı ({MANIFEST_AG_ANAHTARI}=0) ve imaj pakette yok"
    return firmware_indir(str(girdi.get("url", "")), sha)


def firmware_indir(url: str, beklenen_sha256: str) -> tuple[Path | None, str]:
    """(yol, hata). ⚠️ SHA256 ZORUNLU — özet yoksa/tutmuyorsa dosya SİLİNİR."""
    if not url:
        return None, "manifest firmware url'i vermiyor"
    if not beklenen_sha256:
        return None, "manifest SHA256 vermiyor — doğrulanmamış firmware YAKILMAZ"
    # ⚠️ D1.110 (B-4.1): `_validate_installer_url` istisna FIRLATMAZ, (ok, hata) DÖNER — eskiden ifade-deyimi olarak
    # çağrılıp dönüşü atılıyordu: `http://…`, yabancı host ve `../` atlatması dahil HER URL indiriliyordu (özet de aynı
    # manifestten geldiği için eşleşir). Reddedilen URL'de ağa ÇIKILMAZ, geçici dizin de AÇILMAZ.
    ok, neden = um._validate_installer_url(url)
    if not ok:
        return None, f"firmware url'i reddedildi: {neden}"

    hedef = um._private_temp_path("pemf_fw.bin")
    try:
        # D1.110: yönlendirme hedefi de her adımda doğrulanır (`urlopen` 302'leri — `http://` dahil — sessizce izliyordu).
        with um._pinli_ac(url, timeout=120, headers={"User-Agent": "pemf-fw-updater"}) as r, open(hedef, "wb") as f:
            um._download_to(r, f, _MAX_FIRMWARE_BYTES, "firmware")
    except Exception as e:  # noqa: BLE001
        logger.warning("firmware indirilemedi (%s)", type(e).__name__, exc_info=True)
        _gecici_sil(hedef)
        return None, f"{INDIRME_HATASI}: {type(e).__name__}"

    from pemf_backend.update.stm_flash import sha256 as _ozet

    bulunan = _ozet(hedef)
    if bulunan != beklenen_sha256.lower():
        _gecici_sil(hedef)
        return None, f"SHA256 tutmadı (beklenen {beklenen_sha256.lower()}, bulunan {bulunan})"
    return hedef, ""


def _gecici_sil(yol: Path) -> None:
    """D1.115 (B-4.10): indirilen dosya VE `_private_temp_path`'in açtığı `pemf_upd_*` dizini silinir. Eskiden yalnız dosya
    siliniyordu: her başarısız/başarılı deneme %TEMP%'te yetim bir dizin bırakıyordu (1-H'de ölçüldü: 10 deneme → 10 dizin)."""
    try:
        Path(yol).unlink(missing_ok=True)
    except OSError as e:
        logger.warning("geçici firmware dosyası silinemedi: %s", e)
    um._discard_temp_dir(yol)


#: D1.115 (B-4.10): veri kökündeki kalıcı firmware yedeklerinden en yeni bu kadarı tutulur (elle kurtarma / geri dönüş).
FIRMWARE_YEDEK_TUT = 5


def _yedek_dizini() -> Path | None:
    """D1.115 (B-4.10): eski firmware'in yedeği veri kökündeki KALICI `firmware_yedek` dizinine yazılır. Eskiden
    `yakma_akisi` varsayılanı (`ikili.parent / "firmware_yedek"`) — yani GEÇİCİ indirme dizininin İÇİ — kullanılıyordu:
    elle kurtarmada gereken eski firmware'in yeri yalnız INFO günlüğünde kalıyor, dizinle birlikte kayboluyordu.
    Veri kökü çözülemezse None (varsayılana düşer, uyarı yazılır)."""
    try:
        from pemf_backend.common import path_utils

        return Path(path_utils.get_app_data_directory()) / "firmware_yedek"
    except Exception as e:  # noqa: BLE001
        logger.warning("firmware yedek dizini çözülemedi (%s) — yedek geçici dizine yazılacak", type(e).__name__)
        return None


def _ilk_yedek_adi(kok: Path, yedekler: list[Path]) -> str:
    """Y80 (sahip): İLK otomatik yakmanın yedeği = cihazın asıl saha firmware'i. Adı `ilk_yedek.txt`'te tutulur (saat geri alınsa da
    sıralamaya bağlı kalmaz); kayıt yoksa o an var olan EN ESKİ yedek ilktir ve kaydedilir."""
    try:
        ad = (kok / ILK_YEDEK_DOSYASI).read_text(encoding="utf-8").strip()
        if ad:
            return ad
    except OSError:
        pass
    if not yedekler:
        return ""
    ad = yedekler[0].name
    try:
        (kok / ILK_YEDEK_DOSYASI).write_text(ad, encoding="utf-8")
    except OSError as e:
        logger.warning("ilk firmware yedeğinin adı kaydedilemedi: %s", e)
    return ad


def _yedekleri_buda(kok: Path | None, tut: int = FIRMWARE_YEDEK_TUT) -> None:
    """En yeni `tut` yedek kalır (ad = zaman damgası → kronolojik) + Y80: İLK yakmanın yedeği HİÇ budanmaz (5 açılışta asıl saha
    firmware'inin yedeği kayboluyordu — S-İH1). Silinemeyen yedek yalnız günlüğe yazılır."""
    if kok is None or tut < 1 or not kok.is_dir():
        return
    yedekler = sorted(kok.glob("pemf_yedek_*.bin"))
    # Yarım kalan kartın geri dönüşü de budanmaz: kart sökülüp başka kartlar yazılırken yedeği kayboluyordu.
    korunan = {_ilk_yedek_adi(kok, yedekler)} | {
        Path(str((_kayit_oku(kok, y.name) or {}).get("yedek", ""))).name for y in kok.glob("yarim_yakma*.json")
    }
    for eski in yedekler[:-tut]:
        if eski.name in korunan:
            continue
        try:
            eski.unlink()
        except OSError as e:
            logger.warning("eski firmware yedeği silinemedi: %s — %s", eski.name, e)


# ══════════════════════════════════════════════════════════════════════════════
# AÇILIŞ DENETİMİ — sahip: "client kontrolünden SONRA, açılmadan ÖNCE"
# ══════════════════════════════════════════════════════════════════════════════
def guvenlik_engeli() -> tuple[str, str]:
    """(eylem, neden) — karta ŞU AN yazılamıyorsa operatörün yapacağı iş ve nedeni; engel yoksa ("", açıklama).

    D1.108 + D1.111 (B-10.12 · B-4.9) — backend'in KENDİ yakma kararının ön kontrolü SÜREÇ İÇİ durumu okur.

    ⚠️ HTTP DEĞİL: açılış denetimi `server.run()`'dan ÖNCE koşar; `127.0.0.1:<port>/api/health` ya bağlantı reddi alır
    ("backend kapalı → güvenli" — süreç kendisi bobin sürüyor olsa bile) ya da o portta BAŞKA bir süreç cevap verir. Üç
    kaynaktan biri "aktif" derse ya da okunamazsa YAKILMAZ (fail-closed): resmi seans (`_active_session`), STM
    keep-alive'ının sürdüğü bobinler (`HardwareController.calisan_bobin_durumu`) ve seans dışı sürülen bobinler dahil canlı
    durum (`update_manager._has_active_treatment` — `/api/health` `sessionActive`'in de kaynağı).
    Y809 (2.4.5): dördüncü kaynak ACİL DURDUR kilidi (`estop_latch`) — kilit kapalıyken karta yazılmaz; bobinlerin durduğu
    doğrulanmamış olabilir ve operatör kilidi açmadan cihazda hiçbir şey kendiliğinden başlamaz."""
    try:
        from pemf_backend.api import api_server as api
        from pemf_backend.device import estop_latch

        if api._active_session.get("is_active"):
            return EY_SEANS, "AKTİF SEANS VAR (süreç içi) — yakma MCU'yu resetler, bobinler ANİDEN durur; yakılmaz"
        hw = getattr(api.state, "hardware", None)
        calisan = hw.calisan_bobin_durumu() if hw is not None else {}
        if calisan:
            return EY_SEANS, f"BOBİN SÜRÜLÜYOR (süreç içi, STM): {sorted(calisan)} — yakılmaz"
        if um._has_active_treatment():
            return EY_SEANS, "AKTİF TEDAVİ / SÜRÜLEN BOBİN VAR (süreç içi canlı durum) — yakılmaz"
        if estop_latch.mandalli_mi():
            return EY_KILIT, "ACİL DURDUR kilidi KAPALI (süreç içi) — kilit açılana kadar yakılmaz"
    except Exception as e:  # noqa: BLE001 — doğrulanamayan durumda yakılmaz
        return EY_SEANS, f"seans/bobin durumu süreç içinden OKUNAMADI ({type(e).__name__}) — yakılmaz"
    return "", "seans yok, bobin sürülmüyor (süreç içi)"


def onerilen_engeli() -> str:
    """Y843: önerilen yazılım yalnız program BOŞTAYKEN yazılır — `guvenlik_engeli` + süren AI Pro hazırlığı. Engel yoksa ""."""
    guvenli, neden = _surec_ici_guvenlik_kontrolu()
    if not guvenli:
        return neden
    hazirlik = getattr(sys.modules.get("pemf_backend.api.ai_router"), "_ai_hazirlik_thread", None)
    return "AI Pro hazırlığı sürüyor" if hazirlik is not None and hazirlik.is_alive() else ""


def _surec_ici_guvenlik_kontrolu() -> tuple[bool, str]:
    """`stm_flash` akışlarının beklediği biçim: (yakılabilir mi, neden)."""
    eylem, neden = guvenlik_engeli()
    return not eylem, neden


def acilis_denetimi(
    *,
    firmware_surum: str,
    stm_bagli: bool,
    uygula: bool = True,
    banner_kaynagi=None,
    yedek_olcum: bool = False,
    kart_degisti=None,
) -> dict:
    """Kart denetimi (`_denetle`) — ilk el sıkışmada, her yeniden bağlantıda ve ertelenen denetimin nedeni kalkınca. Denetim beklenmeyen bir
    hatayla kesilirse ekrandaki durum «güncelleniyor»da ASILI KALMAZ (hata yine çağırana gider)."""
    try:
        return _denetle(firmware_surum, stm_bagli, uygula, banner_kaynagi, yedek_olcum, kart_degisti)
    except Exception:
        _kart_durumu_yaz(KD_BASARISIZ if stm_bagli else None, EY_DESTEK if stm_bagli else EY_YOK, kart=firmware_surum)
        raise


def _denetle(
    firmware_surum: str, stm_bagli: bool, uygula: bool, banner_kaynagi, yedek_olcum: bool, kart_degisti
) -> dict:
    """Uyumu ölç, plan yap, gerekirse uygula. Her yol `durum()`a yazar.

    ⚠️ HİÇBİR DALI SESSİZ DEĞİL: internet yok / STM bağlı değil / kural yok / uyumlu —
    hepsi gerekçesiyle kaydedilir. "Atlandı" ile "yapıldı" ayırt edilebilmeli.
    YH B2 · S-YLI.4: `yedek_olcum` = STM 20 sn'de bağlanmadı, bu SON karar DEĞİL (gerçek karar ilk el sıkışmada) — durum
    `yedekOlcum` ile launcher'a söyler; karar dalları AYNEN.
    Y809 (2.4.5): kural ağda okunamazsa uygulamayla gelen kural ve imaj kullanılır (`_etkin_kural`). `kart_degisti` (çağrılabilir):
    karar verilirken kart çıkarıldı / değişti mi — öyleyse karar ESKİ kartındır, karta YAZILMAZ.
    """
    # LN L1 · Y82: önceki süreçte YARIDA KALAN yakma (kayıt duruyor) — ağdan ÖNCE, planlamadan ÖNCE ele alınır.
    # OF1 d · Y321: `otomatikYakma` = bayrağın NEDENİ (açık değer / kurulu ürün varsayılanı) — `uygula`'yı çağıran (`backend_service`) verir.
    # Kaydın bu karta ait olup olmadığı meşgulken sorulamaz (KF-1): bobin süren kart yarım yazılmış değildir → karar kayıtsız verilir, numara
    # program boş kalınca sorulur. Yalnız kilit kapalıysa kart belirsizdir: ekran kilidi açmayı ister.
    if not stm_bagli:
        _takili.clear()
    try:
        yarim, numara_bekler = _yarim_yakmayi_ele_al(firmware_surum, stm_bagli, uygula, banner_kaynagi), False
    except KartMesgul as e:
        logger.info("yarım yazma kaydının hangi karta ait olduğu şimdi sorulamıyor: %s", e)
        kilitli = guvenlik_engeli()[0] == EY_KILIT
        yarim, numara_bekler = {"sonuc": "basarisiz", "ayrinti": str(e)} if kilitli else None, not kilitli
    if stm_bagli and firmware_surum and _takili:
        _degistirileni_gizle(_takili["sn"])
    if stm_bagli:  # kart sağlam çıktı / onarıldı / kayıt başka kartınmış → bobin açılır; onarım tutmadıysa kapalı kalır
        _yarim_isaretle((yarim or {}).get("sonuc") == "basarisiz", banner_kaynagi)
    with _kart_kilidi:
        _kart["numara_bekler"] = numara_bekler
    # Kart az önce yeniden yazıldıysa karar YENİ sürümle verilir (çağıranın okuduğu sürüm onarımdan öncekidir).
    firmware_surum = (yarim or {}).pop("surum", "") or firmware_surum
    _durum_yaz(yarimYakma=yarim, otomatikYakma=otomatik_yakma()[1], onerilen=None)
    client = um.get_current_version()
    manifest, ag_okundu = _etkin_kural()
    with _kart_kilidi:
        _kart["ag_okundu"] = ag_okundu
    if manifest is None:
        # 🔴 KAPI BU KUSURU YAKALADI (2026-09-22): önce boş kural listesiyle `plan_yap`
        #    çağırıyordum. Boş kural → karar `None` → plan `EYLEM_YOK` dönüyordu ve rapor
        #    "yok" oluyordu. Yani **"uyumlu, yapacak bir şey yok"** ile **"kontrol
        #    EDEMEDİM"** AYNI görünüyordu — kendi yazdığım "atlandı ile yapıldı ayırt
        #    edilebilmeli" değişmezinin ihlali.
        #    Manifest okunamaması bir UYUM kararı değildir; doğrudan BEKLE'dir.
        _kart_durumu_yaz(KD_INTERNET if stm_bagli else None, EY_INTERNET if stm_bagli else EY_YOK, kart=firmware_surum)
        return _durum_yaz(
            kontrol_edildi=True,
            eylem=su.BEKLE,
            gerekce="manifest okunamadı (internet yok ya da sunucu erişilemez) — "
            "donanım güncellemesi kontrolü ERTELENDİ",
            clientSurum=client,
            firmwareSurum=firmware_surum,
            hedefSurum="",
            uygulandi=False,
            hata="",
            uyum=None,
            istemciGeriAlinmali=False,
            yedekOlcum=bool(yedek_olcum),
        )

    girdi = _stm32_girdisi(manifest)
    kurallar = _kurallar(manifest)
    onerilen = str(manifest.get("onerilen", ""))
    geri = manifest.get("geri") is True and su.geri_cagrildi_mi(client, firmware_surum, onerilen, kurallar)
    if geri:
        kurallar = su.ust_sinirsiz(kurallar)
    uyum, _uyum_gerekcesi = su.uyumlu_mu(client, firmware_surum, kurallar)
    # ⚠️ D1.119 · Y16 (sahip): "client güncellenip STM güncellenmezse client geri döner" kararını LAUNCHER (sağlık kapılı
    # geri alma) uygular — backend client'ı GERİ ALMAZ, eski EXE kanalı (`update_manager.rollback()`, Inno) AÇILMAZ.
    # Eskiden `previousStable` eski kanalın manifestinden okunup `CLIENT_GERI_AL` dalında `um.rollback()` çağrılıyordu:
    # kanal kapalıyken (varsayılan) ölüydü; `PEMF_LEGACY_EXE_UPDATE=1` ile açıkken launcher'ın yönettiği kurulumun YANINA
    # ikinci bir kurulum yapardı (split-brain hasta DB'si). Artık `onceki_client` VERİLMEZ (plan geri almayı önermez);
    # durum `uyum` + `istemciGeriAlinmali` ile launcher'a bildirilir (`/api/health` → `firmwareGuncelleme`, D1.116).
    # LN L2: launcher (Rust) bu sinyali runtime güncellemesinin sağlık kapısında okur ve YALNIZ `true`'da geri alır
    # (`launcher/core/src/backend.rs::firmware_kararini_bekle`, docs/LAUNCHER_SPEC.md).
    plan = su.plan_yap(
        client,
        firmware_surum,
        kurallar,
        yeni_firmware=str(girdi.get("version", "")),
        onceki_client="",
        internet=True,
        stm_bagli=stm_bagli,
        onerilen=onerilen,
        geri=geri,
    )
    # Y80 (sahip): bu SHA bu cihazda bir kez OTOMATİK denendiyse (kayıt `son_yakma.json`) bir daha yakılmaz — "ileri" yol kapalı.
    y80_kaydi, mesgul = None, ""
    if plan.eylem == su.FIRMWARE_GUNCELLE and uygula:
        try:
            y80_kaydi = _ayni_sha_denendi_mi(girdi)
        except KartMesgul as e:
            mesgul = str(e)
    # Y809: bu açılışta karta YAZILAMADAN duran deneme (yedek alınamadı …) "ileri gidilemez" KANITI değildir — geri alma sinyali vermez.
    yazilmadi = (y80_kaydi or {}).get("yazilmadi")
    # Y81 (S-İH2): ileri gidilemeyen her durumda (plan BEKLE · otomatik yakma KAPALI · Y80 engeli) kesin uyumsuz + STM bağlı çift için
    # launcher'a geri alma sinyali; bayrak açık ve yakılabiliyorsa önce ileri gidilir (H-10.1).
    ileri_kapali = plan.eylem == su.BEKLE or (
        plan.eylem == su.FIRMWARE_GUNCELLE and (not uygula or (y80_kaydi is not None and not yazilmadi))
    )
    istemci_geri = bool(uyum is False and stm_bagli and ileri_kapali)
    gerekce = plan.gerekce
    if istemci_geri:
        gerekce += (
            " — client geri alma LAUNCHER'ın işi (Y16): launcher `istemciGeriAlinmali`yı okuyup sağlık kapılı geri alır; "
            "backend client'ı geri ALMAZ (eski EXE kanalı açılmaz)"
        )
    # H-1.2 (1-H incelemesi): `/api/health` NEDEN yakılmadığını söyler. (a) Y1 varsayılanında (bayrak yok / '0') karar
    # "firmware_guncelle" + "… uyumlu olacak" gerekçesiyle görünüyordu (`uygulandi=False`, `hata` boş); (b) STM bağlanmadan
    # yapılan ölçümde (D1.121 yedeği, Y76) gerekçe "firmware sürümü ayrıştırılamadı: ''" diyordu — asıl sebep kartın bağlı
    # olmaması.
    if plan.eylem == su.FIRMWARE_GUNCELLE and not uygula:
        # OF1 d · Y321: neden yeni varsayılanla — kill-switch ile kaynak varsayılanı ayrı, ikisi de nasıl açılacağını söyler.
        gerekce += f" — {_uygulanmama_nedeni()}: yalnız ölçüldü, kart DEĞİŞTİRİLMEDİ"
    if not stm_bagli:
        gerekce = f"STM bağlı değil (kart sürümü okunamadı) — {gerekce}"
    _durum_yaz(
        kontrol_edildi=True,
        eylem=plan.eylem,
        gerekce=gerekce,
        clientSurum=client,
        firmwareSurum=firmware_surum,
        hedefSurum=plan.hedef_surum,
        uygulandi=False,
        hata="",
        uyum=uyum,
        istemciGeriAlinmali=istemci_geri,
        yedekOlcum=bool(yedek_olcum),
    )
    if plan.eylem == su.FIRMWARE_ONERILEN and (yarim or {}).get("sonuc") not in ("elle", "basarisiz"):
        return _onerileni_uygula(girdi, plan, uygula, banner_kaynagi, firmware_surum, kart_degisti)
    # Y876: onarılamayan kartın belleği yedek diye alınamaz, yeni kayıt da biten hakkını yenilerdi → zorunlu yazma da başlamaz.
    if not uygula or plan.eylem != su.FIRMWARE_GUNCELLE or (yarim or {}).get("sonuc") == "basarisiz":
        logger.info("donanım güncellemesi: %s — %s", plan.eylem, gerekce)
        _yazilmayan_kartin_durumu(uyum, stm_bagli, yarim, firmware_surum, plan.hedef_surum)
        return durum()
    if mesgul:
        return _mesgul_yaz(mesgul, firmware_surum, plan.hedef_surum)
    if y80_kaydi is not None:
        hata = (
            f"kart bu açılışta güncellenemedi: {yazilmadi} — uygulama yeniden açılınca bir kez daha denenir"
            if yazilmadi
            else f"sürüm tutmadı — elle bakın: bu ikili (SHA {str(y80_kaydi.get('sha256', ''))[:16]}…) bu cihazda "
            f"{y80_kaydi.get('zaman') or '(zaman bilinmiyor)'} tarihinde bir kez otomatik yakıldı; kart hedef "
            f"{y80_kaydi.get('hedef') or plan.hedef_surum} yerine {y80_kaydi.get('kartin_bildirdigi') or '(okunamadı)'} bildirdi "
            "(Y80) — aynı ikili bir daha OTOMATİK yakılmaz; yeni bir yayın (başka SHA) ya da tezgâhta elle yakma gerekir"
        )
        logger.error("donanım güncellemesi ATLANDI (%s): %s", "bu açılışta denendi" if yazilmadi else "Y80", hata)
        _kart_durumu_yaz(KD_BASARISIZ, EY_DESTEK, kart=firmware_surum, hedef=plan.hedef_surum)
        return _durum_yaz(uygulandi=False, hata=hata)

    # OF1 e(i) · Y321 + Y16: yakıcı YOKSA "ileri gidilemez" KESİN değil (paket onarılınca / CubeProgrammer kurulunca gidilir) → BEKLE +
    # ekranda EYLEM (`kartGuncelleme` FW-YAKICI); ikili İNDİRİLMEZ, launcher'a geri alma sinyali VERİLMEZ (döngü yok).
    from pemf_backend.update import stm_flash as sy

    if sy.programmer_cli() is None:
        _yol, bilgi = sy.yakici_bul()
        hata = f"[{sy.YAKICI_YOK}] {sy.YAKICI_YOK_METNI} ({bilgi})"
        logger.error("donanım güncellemesi BEKLİYOR — %s", hata)
        _kart_durumu_yaz(
            KD_GUNCELLENECEK,
            EY_YAKICI,
            kart=firmware_surum,
            hedef=plan.hedef_surum,
            kod=KG_YAKICI,
            ayrinti=f"kart yazılımı yakıcısı bulunamadı — {bilgi}",
        )
        return _durum_yaz(eylem=su.BEKLE, uygulandi=False, hata=hata)

    def _kontrol() -> tuple[bool, str]:
        if kart_degisti is not None and kart_degisti():
            return False, "karar verilirken kart çıkarıldı ya da değişti — bu karar ESKİ kartındır, yakılmaz"
        return _surec_ici_guvenlik_kontrolu()

    # Y809: seans / bobin / kilit engeli imaj ALINMADAN da sorulur (engel kalkınca denetim baştan koşar); yakma akışı pencere içinde yeniden sorar.
    guvenli, neden = _kontrol()
    if not guvenli:
        return _mesgul_yaz(neden, firmware_surum, plan.hedef_surum)
    return _firmware_uygula(girdi, plan, banner_kaynagi, kart_surum=firmware_surum, kontrol=_kontrol)


def _onerileni_uygula(girdi: dict, plan: su.Plan, uygula: bool, banner_kaynagi, kart: str, kart_degisti) -> dict:
    """Y843: kart UYUMLU ama önerilen yazılımdan eski → boştayken yazılır. Hangi nedenle yazılamazsa yazılamasın kart eski yazılımıyla
    çalışır: ekran bir şey istemez, `istemciGeriAlinmali` verilmez, seans kapanmaz.

    ⚠️ Kartın seri numarasını sormak onu yeniden BAŞLATIR (`st-info --probe`, 02-12'de ölçüldü) → soru da yazma da yalnız yakma penceresi
    içinde, boşta olduğu orada bir kez daha görüldükten sonra (`_firmware_uygula`); süren seansın kartına dokunulmaz."""
    sha = str(girdi.get("sha256", "")).strip().lower()

    def _kontrol() -> tuple[bool, str]:
        if kart_degisti is not None and kart_degisti():
            return False, "karar verilirken kart çıkarıldı ya da değişti — bu karar ESKİ kartındır, yakılmaz"
        engel = onerilen_engeli()
        return not engel, engel or "program boşta"

    if not uygula:
        return _onerilen_yaz(plan, kart, OD_OLCULDU, f"{_uygulanmama_nedeni()}: yalnız ölçüldü, kart DEĞİŞTİRİLMEDİ")
    if sha in _takista_denenen:
        eylem = _takista_denenen[sha]
        return _onerilen_yaz(plan, kart, OD_DENENDI, "bu takışta denendi — sonraki takışta bakılır", eylem)
    bosta, neden = _kontrol()
    if not bosta:
        return _onerilen_yaz(plan, kart, OD_BOSTA, neden, bekler=BK_BOSTA)
    from pemf_backend.update import stm_flash as sy

    if sy.programmer_cli() is None:
        return _onerilen_yaz(plan, kart, OD_YAZILAMIYOR, sy.YAKICI_YOK_METNI)
    return _firmware_uygula(girdi, plan, banner_kaynagi, kart_surum=kart, kontrol=_kontrol)


def _onerilen_yaz(
    plan: su.Plan, kart: str, akibet: str, neden: str, eylem: str | None = None, *, bekler: str = BK_YOK
) -> dict:
    """Önerilen yazılımın akıbeti: ekran (`eylem` verilmişse küçük satır, yoksa «uyumlu» — bant yok) + `durum()` (destek paketi)."""
    logger.info("önerilen kart yazılımı %s: %s — %s", plan.hedef_surum, akibet, neden)
    satir = eylem is not None
    _kart_durumu_yaz(
        KD_ESKI_SURUMLE if satir else KD_UYUMLU,
        eylem or EY_YOK,
        kart=kart,
        hedef=plan.hedef_surum if satir else "",
        ayrinti=neden if satir else "",
        bekler=bekler,
    )
    return _durum_yaz(uygulandi=False, onerilen={"hedef": plan.hedef_surum, "durum": akibet, "neden": neden})


def _mesgul_yaz(neden: str, kart: str, hedef: str) -> dict:
    """Karta şu an yazılamıyor (seans / bobin / kilit): ekran ne yapılacağını söyler; engel kalkınca denetim kendiliğinden yeniden koşar."""
    from pemf_backend.update.stm_flash import DONANIM_MESGUL

    logger.info("donanım güncellemesi BEKLİYOR (cihaz meşgul): %s", neden)
    _kart_durumu_yaz(KD_GUNCELLENECEK, guvenlik_engeli()[0] or EY_SEANS, kart=kart, hedef=hedef)
    return _durum_yaz(uygulandi=False, hata=f"[{DONANIM_MESGUL}] {neden}")


def _yazilmayan_kartin_durumu(uyum: bool | None, stm_bagli: bool, yarim: dict | None, kart: str, hedef: str) -> None:
    """Bu denetimde karta yazma denenmedi → ekrandaki durum. Yarım kalmış ve kurtarılamamış kart «uyumlu» GÖRÜNMEZ."""
    if not stm_bagli and yarim is not None and yarim_kart_var():
        _yarim_ekrani()
    elif not stm_bagli and yarim is not None and _yetim["beklendi"]:
        # Önceki sunucudan kalan yakıcı bitti ama kart geri gelmedi: yazma tutmadı. «Bağlı değil» deyip kablo aratmaz.
        _kart_durumu_yaz(KD_BASARISIZ, EY_DESTEK)
    elif not stm_bagli:
        _kart_durumu_yaz(None)
    elif yarim is not None and yarim["sonuc"] in ("elle", "basarisiz"):
        engel = guvenlik_engeli()[0]
        _kart_durumu_yaz(KD_GUNCELLENECEK if engel else KD_BASARISIZ, engel or EY_DESTEK, kart=kart, hedef=hedef)
    elif uyum is None:
        _kart_durumu_yaz(None)
    elif uyum:
        _kart_durumu_yaz(KD_UYUMLU, kart=kart)
    else:
        _kart_durumu_yaz(KD_BASARISIZ, EY_DESTEK, kart=kart, hedef=hedef)


#: OF1 e(i): ekrandaki kart bandının kodları (`live_state.KART_GUNCELLEME_KODLARI`; metin arayüz kataloğunda `guvenlik.stmUyum.*`).
KG_YAKICI, KG_STLINK = "FW-YAKICI", "FW-STLINK"


def _kart_guncelleme_bildir(kod: str | None, ayrinti: str, **alanlar) -> None:
    """Canlı duruma yaz (WS `kart_guncelleme`); `None` bandı kaldırır. Görünürlüktür — yazılamazsa açılış / yakma akışı DÜŞMEZ."""
    try:
        from pemf_backend.device import live_state

        live_state.kart_guncelleme_yaz({"kod": kod, "ayrinti": ayrinti, **alanlar})
    except Exception:  # noqa: BLE001 — bant hatası akışı kesmez (yalnız günlük)
        logger.warning("kart güncelleme bandı canlı duruma yazılamadı", exc_info=True)


def _kart_kimligi() -> str:
    """Takılı kartın ST-Link seri numarası (yakıcının seçtiği prob — `stm_flash.stlink_sec`); yakıcı yok / seçilemedi → "".

    Kartın kendi UID'i kullanılmaz: v2.6 ve öncesi onu bildirmez, yani tam da güncellenecek kartlarda yoktur.
    ⚠️ KF-1: soru kartı yeniden BAŞLATIR → seans / bobin / kilit varken sorulmaz, `KartMesgul` fırlatır (çağıran denetimi erteler)."""
    from pemf_backend.device import firmware_flash_window as pencere
    from pemf_backend.update import stm_flash as sy

    if _takili:
        return _takili["sn"]
    with pencere.komut_penceresi() as engel:
        if engel:
            raise KartMesgul(engel)
        try:
            cli = sy.programmer_cli()
            sn = sy.stlink_sec(cli)[0] if cli is not None else None
        except Exception:  # noqa: BLE001 — kimlik okunamadı = bilinmeyen kart; kararı yakma akışının kendi ST-Link denetimi verir
            logger.warning("takılı kartın ST-Link seri numarası okunamadı", exc_info=True)
            return ""
    if sn:
        _takili["sn"] = sn.strip().upper()
    return _takili.get("sn", "")


def _pencere_on_kontrolu() -> tuple[bool, str]:
    return _surec_ici_guvenlik_kontrolu()


def _kart_kapisini_bagla() -> None:
    """Karta giden her komut (`stm_flash._karta`) bu sürecin ön kontrolünden geçer — hangi işlev sorarsa sorsun."""
    from pemf_backend.device import firmware_flash_window as pencere

    pencere.on_kontrol_bagla(_pencere_on_kontrolu)


_kart_kapisini_bagla()


def _ayni_denemeler(kart: str, sha: str) -> list[dict]:
    return [
        d
        for d in [*_denemeler(_kayit_oku(_yedek_dizini(), SON_YAKMA_DOSYASI)), *_surec_denemeleri]
        if str(d.get("sha256", "")).strip().lower() == sha and d.get("kart") in (kart, None, "")
    ]


def _yazma_sayilari(kart: str, sha: str) -> tuple[int, int]:
    """Y883: bu imajla süren denemelerde bu karta kaç kez (yeni, eski) yazılım yazıldı; sıradaki deneme buradan sayar. Alanı taşımayan eski
    kayıt: bir yeni, sıfır eski."""
    yazilan = [d for d in _ayni_denemeler(kart, sha) if not d.get("yazilmadi")]
    return (
        max((_hak(d, "sayi") or 1 for d in yazilan), default=0),
        max((_hak(d, "geri") for d in yazilan), default=0),
    )


def _deneme_sayisi(kart: str, sha: str) -> int:
    """Y843: bu imaj bu karta kaç kez yazılmaya çalışıldı (kalıcı kayıt + bu süreçte yazılamadan duranlar)."""
    return _yazma_sayilari(kart, sha)[0] + sum(1 for d in _ayni_denemeler(kart, sha) if d.get("yazilmadi"))


def _hak_bitti_mi(kart: str, sha: str) -> bool:
    """ÇALIŞAN karta yeni yazılım ancak hem yazma hem (tutmazsa) geri dönüş hakkı varken yazılır."""
    return max(_deneme_sayisi(kart, sha), _yazma_sayilari(kart, sha)[1]) >= YAZMA_HAKKI


def _denemeler(kayit: dict | None) -> list[dict]:
    """`son_yakma.json`'daki denemeler; listesiz eski kayıt tek (kartı bilinmeyen) denemedir."""
    if not kayit or kayit.get("bozuk"):
        return []
    liste = kayit.get("denemeler")
    return [d for d in liste if isinstance(d, dict)] if isinstance(liste, list) else [kayit]


def _denemeleri_yaz(kok: Path | None, liste: list[dict]) -> None:
    """Son deneme (alanlar kökte — eski biçim) + liste. Yazılamazsa FIRLATIR."""
    _kayit_yaz(kok, SON_YAKMA_DOSYASI, {**liste[-1], "denemeler": liste[-DENEME_TUT:]})


def _acik_mi(deneme: dict, esit: dict) -> bool:
    """`geri` eşlemeye girmez: aynı yazmanın sayacıdır, yazma sürerken artar."""
    return deneme.get("kod") == ACIK_DENEME and all(deneme.get(a) == d for a, d in esit.items() if a != "geri")


def _deneme_ac(kok: Path | None, deneme: dict) -> None:
    """Karta yazmadan hemen önce: yazma şimdiden sayılır (`ACIK_DENEME`). Kartın önceki denemeleri durur: bu yazma hiç başlamazsa geçerli olan
    onlardır. Yazılamazsa FIRLATIR → karta yazılmaz."""
    kalan = [d for d in _denemeler(_kayit_oku(kok, SON_YAKMA_DOSYASI)) if not _acik_mi(d, deneme)]
    _denemeleri_yaz(kok, [*kalan, {**deneme, "kod": ACIK_DENEME, "zaman": _zaman()}])


def _acik_denemeleri_sil(kok: Path | None, **esit) -> None:
    """Alanları `esit` olan açık denemeler sayılmaz: kart hedefe ulaştı (`kart`) ya da bu yazma hiç başlamadı (yazmanın bütün alanları)."""
    liste = _denemeler(_kayit_oku(kok, SON_YAKMA_DOSYASI))
    kalan = [d for d in liste if not _acik_mi(d, esit)]
    if len(kalan) == len(liste):
        return
    if not kalan:
        _kayit_sil(kok, SON_YAKMA_DOSYASI)
        return
    try:
        _denemeleri_yaz(kok, kalan)
    except OSError as e:
        logger.warning("biten kart yazmasının kaydı kaldırılamadı: %s", e)


def _deneme_kaydet(kok: Path | None, deneme: dict) -> None:
    """Y80: her kartın SON denemesi; kartın açık denemelerinin yerine geçer. Yazılamazsa bellekte tutulur ve FIRLATIR.

    Kartın BAŞKA imajla denemesi artık son deneme değildir (`asildi`: o imaj dönerse bir deneme daha, Y483) ama yazma sayıları durur (Y883)."""
    sha = str(deneme["sha256"]).lower()
    onceki = []
    for d in _denemeler(_kayit_oku(kok, SON_YAKMA_DOSYASI)):
        if d.get("kart") not in (None, "", deneme["kart"]):
            onceki.append(d)
        elif str(d.get("sha256", "")).lower() != sha:
            onceki.append({**d, "asildi": True})
    try:
        _denemeleri_yaz(kok, [*onceki, deneme])
    except OSError:
        _surec_denemeleri.append(deneme)
        raise


def _ayni_sha_denendi_mi(girdi: dict) -> dict | None:
    """Y80: bu manifest ikilisi BU KARTTA denendiyse kaydı döndür (bozuk kayıt da "denendi" sayılır — fail-closed: neyin denendiği
    okunamıyorsa aynı ikiliyi kör yeniden yakmak yerine elle bakılır). Kaydın ya da takılı kartın kimliği bilinmiyorsa "denendi" sayılır."""
    kayit = _kayit_oku(_yedek_dizini(), SON_YAKMA_DOSYASI)
    if kayit and kayit.get("bozuk"):
        return kayit
    sha = str(girdi.get("sha256", "")).strip().lower()
    # Y843: ÖNERİLEN yolun denemesi zorunlu yazmayı kapatmaz (kablo çekilmesi yeterdi; kart artık uyumsuzsa bir kez daha denenir). Y483: araya
    # giren imajın aştığı deneme de kapatmaz. Y883: ikisi de ancak kartın yazma hakkı bitmediyse.
    ayni = [
        d
        for d in [*_denemeler(kayit), *_surec_denemeleri]
        if str(d.get("sha256", "")).strip().lower() == sha
        and (not (d.get("onerilen") or d.get("asildi")) or max(_hak(d, "sayi"), _hak(d, "geri")) >= YAZMA_HAKKI)
    ]
    if not sha or not ayni:
        return None
    kart = _kart_kimligi() if all(d.get("kart") for d in ayni) else ""
    return next((d for d in ayni if not kart or d["kart"] == kart), None)


def _yarim_kaydi_bul(kok: Path | None, stm_bagli: bool) -> tuple[str, dict | None]:
    """(dosya adı, kayıt) — takılı karta ait yarım yakma kaydı. Kayıt BAŞKA kartınsa o karta uygulanmaz: yanlış yedek yazılırdı."""
    kayit = _kayit_oku(kok, YARIM_YAKMA_DOSYASI)
    ayrik = sorted(Path(kok).glob(YARIM_YAKMA_AYRIK.format("*"))) if kok is not None else []
    if not stm_bagli:
        # Kart konuşmuyor (kimliği sorulmaz): kayıt yalnız elle kurtarmanın yolunu söyler.
        ad = YARIM_YAKMA_DOSYASI if kayit or not ayrik else ayrik[0].name
        return ad, _kayit_oku(kok, ad)
    sahibi = str((kayit or {}).get("kart") or "")
    if not sahibi and (kayit or not ayrik):
        return YARIM_YAKMA_DOSYASI, kayit
    kart = _kart_kimligi()
    if kart == sahibi:
        return YARIM_YAKMA_DOSYASI, kayit
    if (
        not kart
    ):  # numara okunamadı: konuşan kartın sahibi olduğu bilinmeyen kaydı ne uygulanır ne «tamamlanmış» diye silinir
        return YARIM_YAKMA_DOSYASI, None
    ad = YARIM_YAKMA_AYRIK.format(kart)
    return ad, _kayit_oku(kok, ad)


def _yarim_kaydi_ayir(kok: Path | None, kart: str) -> None:
    """Yakmadan önce: duran yarım yakma kaydı BAŞKA kartınsa ezilmez, o kartın adıyla kenara alınır (taşınamazsa FIRLATIR → yakılmaz)."""
    sahibi = str((_kayit_oku(kok, YARIM_YAKMA_DOSYASI) or {}).get("kart") or "")
    if sahibi and sahibi != kart:
        os.replace(Path(kok) / YARIM_YAKMA_DOSYASI, Path(kok) / YARIM_YAKMA_AYRIK.format(sahibi))


def yarim_kart_var() -> bool:
    """Y843: yazımı yarıda kesilmiş ve programın KENDİSİNİN onaracağı kart, ekranda söylenecek mi (otomatik yazım kapalıysa onarılmaz;
    çalışan başka kartla değiştirildiyse söylenmez — `_degistirileni_gizle`)."""
    return otomatik_yakma()[0] and any(not k.get("gosterme") for _ad, k in _yarim_kayitlari())


def onarilacak_kart_var() -> bool:
    """Takılırsa onarılacak kart kaydı var mı — ekranda artık söylenmeyen (değiştirilmiş) kartınki dahil."""
    return otomatik_yakma()[0] and bool(_yarim_kayitlari())


def _yarim_kayitlari() -> list[tuple[str, dict]]:
    kok = _yedek_dizini()
    if kok is None:
        return []
    return [(y.name, _kayit_oku(kok, y.name) or {}) for y in sorted(kok.glob("yarim_yakma*.json"))]


def _degistirileni_gizle(kart: str) -> None:
    """`kart` numaralı kart ÇALIŞIYOR → başka kartların yarım kaydı ekrandan düşer: bozulan kart değiştirilmiştir, kablosu istenmez. Dosya kalır;
    o kart yeniden takılırsa onarılır."""
    for ad, kayit in _yarim_kayitlari():
        if kayit.get("kart") not in (None, "", kart) and not kayit.get("gosterme"):
            try:
                _kayit_yaz(_yedek_dizini(), ad, {**kayit, "gosterme": True})
            except OSError as e:
                logger.warning("değiştirilmiş kartın kaydı işaretlenemedi (%s): %s", ad, e)


def _stlink_gorunuyor() -> bool:
    return _stlink_sayisi() > 0


def _stlink_sayisi() -> int:
    """USB listesinde kaç ST-Link var — KARTA DOKUNMADAN (numara sorgusu kartı yeniden başlatır ve her seferinde bir süreç açar). Liste
    okunamıyorsa ya da kart ağ adresindeyse (sanal kart) 1: karar numara sorgusuna kalır."""
    from pemf_backend.device.stm32_transport import ST_LINK_USB_PIDS, ST_LINK_USB_VID

    if "://" in os.environ.get("PEMF_STM_PORT", ""):
        return 1
    try:
        from serial.tools import list_ports

        return sum(p.vid == ST_LINK_USB_VID and p.pid in ST_LINK_USB_PIDS for p in list_ports.comports())
    except Exception:  # noqa: BLE001 — bilinmiyor = var say
        return 1


def _yarim_isaretle(yarim: bool, banner_kaynagi=None) -> None:
    """Takılı kartın yazımı yarıda kaldı / kart sağlam → bobin başlatma kapısı (`firmware_flash_window.yarim_isaretle`)."""
    from pemf_backend.device import firmware_flash_window as pencere

    _yarim_takili.clear()
    if yarim:
        _yarim_takili["isaret"] = banner_kaynagi.isaret() if banner_kaynagi is not None else 0
    pencere.yarim_isaretle(yarim)


def yarim_kart_konustu(isaret: int) -> bool:
    """Takılıyken yarım kalan kart sonradan açılış satırı bastı mı (USB çıkmadığı için bağlantı olayı gelmez)? Bir kez True: çağıran denetimi koşar,
    bobin engelini denetim kaldırır."""
    if not _yarim_takili or isaret <= _yarim_takili["isaret"]:
        return False
    _yarim_takili.clear()
    return True


def _yarim_ekrani(kart: str = "") -> None:
    """Yazımı yarıda kesilen kart (`kart` verilmezse son yazılan): bobinler neden kapalı, ne yapılacak (kilidi açmak / kabloyu takmak). Onarımı bu
    takışta tutmadıysa destek."""
    kok = _yedek_dizini()
    kayit = _kayit_oku(kok, YARIM_YAKMA_DOSYASI)
    if not kayit:  # iki kart kullanan klinik: kayıt yalnız kartın kendi dosyasında
        kayit = next((k for _ad, k in _yarim_kayitlari() if not k.get("gosterme")), {})
    if kart and kayit.get("kart") != kart:
        kayit = _kayit_oku(kok, YARIM_YAKMA_AYRIK.format(kart)) or kayit
    hedef = str(kayit.get("hedef", ""))
    if kayit and (str(kayit.get("kart") or "") in _surec_kurtarmalari or _onarilamaz(kayit)):
        _kart_durumu_yaz(KD_BASARISIZ, EY_DESTEK, hedef=hedef)
    elif guvenlik_engeli()[0] == EY_KILIT:
        # Öteki engeller kendiliğinden geçer: konuşmayan kartta «seans bitince» denmez.
        _kart_durumu_yaz(KD_GUNCELLENECEK, EY_KILIT, hedef=hedef)
    else:
        _kart_durumu_yaz(KD_YARIM, EY_KABLO, hedef=hedef)


def yarim_karti_onar(banner_kaynagi, sessizlik_s: float = 0.0) -> bool:
    """Y843: yazımı yarıda kesilen kart KONUŞMAZ (açılış satırı yok → bağlantı olayı da yok); ST-Link'i takılıysa burada onarılır. Çağıran
    (`backend_service._donanim_guncellemesi_kur`) kart bağlı DEĞİLKEN aralıkla sorar. True: karta yazıldı ve kart konuştu.

    2.4.4'ün kaydı kartının seri numarasını taşımaz: konuşmayan kart ondan başkası olabilir, ama ona yazılacak olan bütünlüğü doğrulanmış
    aynı ürün yazılımıdır → takılı karta uygulanır.

    `sessizlik_s`: yeni görülen kart bu kadar susmadan yazılmaz. Sağlam kart da takılınca önce sessizdir (açılış + el sıkışma); hemen yazılırsa
    yazımı aslında bitmiş kart yeniden yazılır, hakkı harcanır. Bu sürede numara da sorulmaz (soru kartı yeniden başlatıp el sıkışmayı bozar)."""
    if not _surec_ici_guvenlik_kontrolu()[0]:
        _yarim_ekrani()
        return False
    simdi = time.monotonic()
    if _sessiz and simdi - _sessiz["t"] < sessizlik_s:
        return False
    _takili.clear()  # konuşmayan kart değiştirilince olay gelmez → numara her bakışta yeniden sorulur
    kart = _kart_kimligi() if _stlink_gorunuyor() else ""
    if not kart:
        _sessiz.clear()
        # Birden çok ST-Link: hangisi olduğu seçilemez; her soru hepsini yeniden başlatır, sağlam olan el sıkışamazdı.
        if _stlink_sayisi() > 1:
            _sessiz.update(sn="", t=simdi)
        _surec_kurtarmalari.clear()  # kablo çıktı: sonraki takışta onarım bir kez daha denenir
        if _kart["durum"] in (KD_YARIM, KD_GUNCELLENECEK, KD_BASARISIZ) and yarim_kart_var():
            _yarim_ekrani()
        return False
    kok = _yedek_dizini()
    dosya, kayit = _yarim_kaydi_bul(kok, True)
    sahipli = bool(kayit) and not kayit.get("bozuk") and kart not in _surec_kurtarmalari
    if not sahipli or (sessizlik_s and _sessiz.get("sn") != kart):
        _sessiz.update(sn=kart, t=simdi)
        if sahipli:
            if kayit.get("gosterme"):  # bir kenara konan kart yeniden takıldı
                _kayit_yaz(kok, dosya, {**kayit, "gosterme": False})
            _kart_durumu_yaz(KD_GUNCELLENECEK, hedef=str(kayit.get("hedef", "")))
        return False
    if not kayit.get("kart"):
        _kayit_yaz(kok, dosya, {**kayit, "kart": kart, "sayi": 1})
    sonuc = _yarim_yakmayi_ele_al("", True, True, banner_kaynagi) or {}
    surum = sonuc.pop("surum", "")
    _durum_yaz(yarimYakma=sonuc)
    if sonuc.get("sonuc") == "basarisiz":
        _yarim_ekrani(kart)
        return False
    _yarim_isaretle(False)
    _kart_durumu_yaz(KD_UYUMLU, kart=surum)  # kart yeniden bağlanınca kendi denetimi koşar
    return True


def _yaz(yol: Path, hedef: str, **secenek):
    """`stm_flash.yakma_akisi`: kart yazılımını yazan bütün yollar (zorunlu, önerilen, yarım kalanın yinelenmesi) buradan geçer.

    F09: önceki yazılımın son ret yanıtları 10 sn daha geçerli sayılıyor, güncellenmiş kartta Başlat «kart uyumsuz, teknik desteği arayın»
    diyordu → kart HEDEF sürümü kendisi bildirdiyse silinirler. Yazma tutmadıysa kalırlar; yeni yazılım da reddederse üç ret yine kilitler."""
    from pemf_backend.device import live_state
    from pemf_backend.update.stm_flash import TAMAM, yakma_akisi

    sonuc = yakma_akisi(yol, **secenek)
    if sonuc.kod == TAMAM and _ayni_surum(_banner_surumu(sonuc.banner), hedef):
        live_state.stm_komut_kabulu_bildir()
    return sonuc


def _hak(kayit: dict, alan: str) -> int:
    """Kayıttaki yazma sayısı: `sayi` hedef yazılım, `geri` yedekten geri dönüş."""
    n = kayit.get(alan)
    return n if isinstance(n, int) else 0


def _hak_dus(kok: Path | None, dosya: str, kayit: dict, alan: str) -> None:
    """Karta ilk yazımdan hemen ÖNCE: yazma sayılır ve diske iner (yazarken ölen programın hakkı yenilenmez). Yazılamazsa FIRLATIR → yazılmaz."""
    yeni = {alan: _hak(kayit, alan) + 1, "zaman": _zaman(), "gosterme": False}
    _kayit_yaz(kok, dosya, {**kayit, **yeni})
    kayit.update(yeni)


def _denemesi(kayit: dict) -> dict:
    """Yarım kaydının `son_yakma.json`'daki denemesi: yarım kaydı silinince sayılar orada sürer."""
    geri = {"geri": _hak(kayit, "geri")} if _hak(kayit, "geri") else {}
    return {
        "sha256": str(kayit.get("sha256", "")).lower(),
        "hedef": str(kayit.get("hedef", "")),
        "kart": str(kayit.get("kart") or ""),
        "sayi": _hak(kayit, "sayi") or 1,
        "onerilen": bool(kayit.get("onerilen")),
        **geri,
    }


def _geri_hakki_dus(kok: Path | None, dosya: str, kayit: dict) -> None:
    """Karta eski yazılım yazılacak: bu da sayılır (en çok `YAZMA_HAKKI` eski yazma). Hak bittiyse ya da yazılamazsa FIRLATIR → yazılmaz."""
    geri = _hak(kayit, "geri")
    if geri >= YAZMA_HAKKI:
        raise RuntimeError("önceki yazılımı yazma hakkı bitti")
    _deneme_ac(kok, {**_denemesi(kayit), "geri": geri + 1})
    _hak_dus(kok, dosya, kayit, "geri")


def _yedek_bul(kayit: dict) -> tuple[Path | None, str]:
    """Y876 (sahip): yarım kalan karta yalnız SAĞLAM yedek eldeyken kendiliğinden yazılır. (yedek, "") ya da (None, neden kodu).

    Kayıt yedeğin tam yolunu taşır; veri klasörü taşındıysa dosya bugünkü klasörde aynı adladır → önce orada aranır. Özeti tutmayan dosya
    kullanılmaz; 2.4.5 ve öncesinin kaydında özet yoktur → yalnız boş (sıfır / 0xFF dolu) dosya reddedilir."""
    yazili, ozet, kok = str(kayit.get("yedek") or ""), str(kayit.get("yedek_sha256") or ""), _yedek_dizini()
    adaylar = [Path(yazili)] if yazili else []
    if yazili and kok is not None:
        adaylar.insert(0, kok / PureWindowsPath(yazili).name)
    sorun = "YEDEK_OKUNAMADI"
    for yol in adaylar:
        try:
            veri = yol.read_bytes()
        except OSError:
            continue
        if ozet:
            if hashlib.sha256(veri).hexdigest() == ozet:
                return yol, ""
            sorun = "YEDEK_BOZUK"
        elif len(set(veri[:4096])) > 1:
            return yol, ""
        else:
            sorun = "YEDEK_BOS"
    return None, sorun


def _yedek_sorunu(kayit: dict) -> str:
    return _yedek_bul(kayit)[1]


def _onarilamaz(kayit: dict) -> bool:
    """Bu kartı program bir daha kendiliğinden yazmayacak mı → ekran kabloyu değil desteği söyler."""
    return bool(_yedek_sorunu(kayit)) or min(_hak(kayit, "sayi"), _hak(kayit, "geri")) >= YAZMA_HAKKI


def _bellek_ayni_mi(boyut: int, ozet: str, kart: str) -> bool | None:
    """Kartın belleğinin ilk `boyut` baytı bu özette mi — karta YAZMADAN (None: okunamadı). Okuma kartı yeniden başlatır → `_kart_kimligi` gibi
    meşgulken `KartMesgul`."""
    from pemf_backend.device import firmware_flash_window as pencere
    from pemf_backend.update import stm_flash as sy

    with pencere.komut_penceresi() as engel:
        if engel:
            raise KartMesgul(engel)
        ayni, neden = sy.bellek_ayni_mi(boyut, ozet, stlink_sn=kart or None, kok=_yedek_dizini())
    logger.info("yarım yakma kaydı: kartın ilk %d baytı beklenen yazılım mı: %s %s", boyut, ayni, neden)
    return ayni


def _hedef_eksik_mi(kayit: dict, kart: str) -> bool:
    """Y876: kart hedef sürümü söylüyor ama belleği tam değil mi? Açılış satırı imajın sonuna yakındır, ardındaki başlangıç değerleri yazılmadan da
    basılır. Karşılaştırılamıyorsa False: kartın sözü geçerlidir."""
    boyut = _hak(kayit, "boyut")
    if not boyut:  # 2.4.5 ve öncesinin kaydı boyutu taşımaz → imajın kendisinden
        yol, hata = _ikili_al(kayit)
        if yol is None:
            logger.info("yarım yakma kaydı: kartın belleği karşılaştırılamadı (%s)", hata)
            return False
        boyut = yol.stat().st_size
        _gecici_sil(yol)
    return _bellek_ayni_mi(boyut, str(kayit.get("sha256", "")), kart) is False


def _yedek_kartta_mi(yedek: Path, kart: str) -> bool:
    """Geri yazma bitmiş, program doğrularken ölmüş olabilir → kart önceki yazılımıyla çalışıyorsa bir daha yazılmaz."""
    veri = yedek.read_bytes().rstrip(b"\xff")
    return _bellek_ayni_mi(len(veri), hashlib.sha256(veri).hexdigest(), kart) is True


def _yazmadan_onceki_halinde_mi(kayit: dict, kart: str) -> bool:
    """Yedek dosyası kayıp / bozuk ama özeti kayıtta: kartın belleği yedeği alındığı andakiyle BİREBİR aynı mı? Aynıysa kart sağlamdır.
    Özeti olmayan 2.4.5 kaydında ve okunamayan bellekte False: kart kapalı kalır."""
    from pemf_backend.update.stm_flash import UYGULAMA_ALANI_BAYT  # yedeğin boyu (`yakma_akisi`)

    ozet = str(kayit.get("yedek_sha256") or "")
    return bool(ozet) and _bellek_ayni_mi(UYGULAMA_ALANI_BAYT, ozet, kart) is True


def _hedefi_yeniden_yaz(kayit: dict, kok: Path | None, dosya: str, kart: str, yedek: Path, banner_kaynagi) -> tuple:
    """Y843: yarıda KESİLEN yazma yazılımın bozuk olduğunu göstermez → önce aynı yazılım bir kez daha yazılır, kart yeni yazılımla çalışır.

    (sonuç, None): bitti ya da karta dokunulamadı · (None, yakma sonucu): tutmadı ama yakma akışı eski yazılıma kendisi döndü · (None, None):
    hak bitti / imaj yok / tutmadı → çağıran yedekten döner. `sayi` taşımayan (2.4.4 ve öncesi) kayıtta yalnız yedek."""
    from pemf_backend.device import firmware_flash_window as pencere
    from pemf_backend.update import stm_flash as sy

    sayi, hedef, sha = kayit.get("sayi"), str(kayit.get("hedef", "")), str(kayit.get("sha256", "")).lower()
    if not isinstance(sayi, int) or sayi >= YAZMA_HAKKI:
        return None, None
    yol, hata = _ikili_al(kayit)
    if yol is None:
        logger.warning("yarım kalan yazma yinelenemiyor (%s) — yedekten geri dönülecek", hata)
        return None, None

    def _yazmayi_say(_yedek) -> None:
        _deneme_ac(kok, {**_denemesi(kayit), "sayi": sayi + 1})
        _hak_dus(kok, dosya, kayit, "sayi")

    try:
        with pencere.ac():
            if _surec_ici_guvenlik_kontrolu()[0]:
                _kart_durumu_yaz(KD_GUNCELLENIYOR, hedef=hedef)
            sonuc = _yaz(
                yol,
                hedef,
                beklenen_sha256=sha,
                guvenlik_kontrolu=_surec_ici_guvenlik_kontrolu,
                banner_kaynagi=banner_kaynagi,
                yedek_dizin=kok,
                yakma_oncesi=_yazmayi_say,
                stlink_sn=kart or None,
                mevcut_yedek=yedek,
                geri_oncesi=lambda: _geri_hakki_dus(kok, dosya, kayit),
            )
    finally:
        _gecici_sil(yol)
    for adim in sonuc.adimlar:
        logger.info("yarım kalan yazmanın yinelenmesi: %s", adim)
    bildirilen = _banner_surumu(sonuc.banner)
    if sonuc.kod == sy.TAMAM and _ayni_surum(bildirilen, hedef):
        _kayit_sil(kok, dosya)
        _acik_denemeleri_sil(kok, kart=kart)
        logger.warning("yarım kalan yazma yinelendi: kart %s bildiriyor", bildirilen)
        return {"sonuc": "tamamlandi", "ayrinti": sonuc.ozet, "surum": bildirilen}, None
    if sonuc.kod in sy.YAZMADAN_ONCE_KODLARI:
        if (
            sonuc.kod == sy.YARIM_KAYIT_YAZILAMADI
        ):  # yinelemek bir şey değiştirmez, her yoklama kartı yeniden başlatırdı
            _surec_kurtarmalari.add(kart)
            _yarim_isaretle(True, banner_kaynagi)
        return {"sonuc": "basarisiz", "ayrinti": f"[{sonuc.kod}] {sonuc.ozet}"}, None
    logger.error("yarım kalan yazma yinelenince de tutmadı [%s]: %s", sonuc.kod, sonuc.ozet)
    if sonuc.kod in (sy.UYUMSUZ_GERI_DONULDU, sy.GERI_OKUMA_TUTMADI, sy.DOGRULANAMADI_GERI_DONULDU):
        return None, sy.Sonuc(sy.TAMAM, sonuc.ozet)
    return None, None


def _yarim_yakmayi_ele_al(firmware_surum: str, stm_bagli: bool, uygula: bool, banner_kaynagi) -> dict | None:
    """LN L1 · Y82 (sahip): `yarim_yakma.json` duruyorsa önceki süreç yakma sırasında öldü (launcher kill / elektrik) ya da kablo çekildi.

    * Kart bağlı ve HEDEF sürümü bildiriyor → yakma tamamlanmış; kayıt silinir (`tamamlanmis`). Y876: belleği eksikse tamamlanmamıştır.
    * Kart bağlı, hedefi bildirmiyor ve otomatik yakma AÇIK → aynı yazılım BİR kez daha yazılır (`tamamlandi`, Y843); o da tutmazsa
      yedekten eski firmware'e GERİ DÖNÜLÜR (`geri_donuldu` / `basarisiz`); deneme Y80 kaydına da işlenir (aynı SHA bir daha otomatik
      yakılmaz).
    * Y876: her iki yazmanın hakkı kayıttadır (`YAZMA_HAKKI`; `_hak_dus`). Hak bittiyse ya da sağlam yedek yoksa karta yazılmaz: kayıt KALIR,
      ekran desteği söyler. Yedek yok ama kart yazmadan önceki hâlindeyse (`_yazmadan_onceki_halinde_mi`) yalnız kayıt silinir, bobin açılır.
    * Otomatik yakma KAPALI (Y1 — kill-switch) ya da STM bağlı değil (Y76 — "asla yakmaz") → karta DOKUNULMAZ, kayıt KALIR (`elle`);
      ayrıntı yedeğin yolunu söyler (ST-Link ile elle kurtarma)."""
    kok = _yedek_dizini()
    dosya, kayit = _yarim_kaydi_bul(kok, stm_bagli)
    if not kayit:
        return None
    hedef = str(kayit.get("hedef", ""))
    kart = str(kayit.get("kart") or "")
    hedefte = bool(stm_bagli and hedef and _ayni_surum(firmware_surum, hedef))
    if hedefte and kart in _surec_kurtarmalari:
        hedefte = False  # eksik olduğu görüldü, onarılamıyor: her okuma kartı yeniden başlatır, o da bu denetimi yeniden çağırırdı
    elif hedefte and uygula and _hedef_eksik_mi(kayit, kart):
        logger.error(
            "yarım yakma kaydı: kart hedef sürümü (%s) söylüyor ama belleği EKSİK — yazma tamamlanmamış", hedef
        )
        hedefte = False
    if hedefte:
        _kayit_sil(kok, dosya)
        _acik_denemeleri_sil(kok, kart=kart)
        logger.warning(
            "yarım yakma kaydı bulundu ama kart hedef sürümü (%s) bildiriyor — yakma tamamlanmış, kayıt silindi", hedef
        )
        return {
            "sonuc": "tamamlanmis",
            "ayrinti": f"önceki yakma yarıda kalmış görünüyordu; kart hedef sürümü ({hedef}) bildiriyor",
        }
    saglam_yedek, sorun = _yedek_bul(kayit)
    yedek = str(saglam_yedek or kayit.get("yedek") or "")
    if not stm_bagli or not uygula:
        neden = "STM bağlı değil (Y76: bu kipte asla yakılmaz)" if not stm_bagli else _uygulanmama_nedeni()
        ayrinti = (
            f"önceki firmware yakması YARIDA KALDI (hedef {hedef or '?'}, kayıt {_zaman_kaydi(kayit)}); otomatik geri dönüş YAPILMADI — "
            f"{neden}. ST-Link ile ELLE kurtarın: yedek {yedek or '(yok)'} → 0x08000000"
        )
        logger.error("yarım yakma kaydı: %s", ayrinti)
        return {"sonuc": "elle", "ayrinti": ayrinti}
    if kart in _surec_kurtarmalari:
        # Y809: denetim artık her bağlantıda koşar — tutmayan kurtarma kartı her yeniden başlatışında YENİDEN yazmasın (döngü).
        return {
            "sonuc": "basarisiz",
            "ayrinti": f"kurtarma bu açılışta denendi ve doğrulanamadı — uygulamayı yeniden açın ya da ST-Link ile ELLE kurtarın: yedek {yedek}",
        }
    from pemf_backend.device import firmware_flash_window as pencere
    from pemf_backend.update import stm_flash as sy

    sonuc, yazilmadi = None, False
    if sorun and firmware_surum and not _ayni_surum(firmware_surum, hedef) and _yazmadan_onceki_halinde_mi(kayit, kart):
        yazilmadi = _hak(kayit, "sayi") <= 1 and not _hak(kayit, "geri")
        sonuc, sorun = sy.Sonuc(sy.TAMAM, "YAZMA_BASLAMAMIS" if yazilmadi else "YEDEK_ZATEN_KARTTA"), ""
    elif not sorun:
        yeniden, sonuc = _hedefi_yeniden_yaz(kayit, kok, dosya, kart, saglam_yedek, banner_kaynagi)
        if yeniden is not None:
            return yeniden
        if sonuc is None and firmware_surum and _yedek_kartta_mi(saglam_yedek, kart):
            sonuc = sy.Sonuc(sy.TAMAM, "YEDEK_ZATEN_KARTTA")
        elif sonuc is None and _hak(kayit, "geri") >= YAZMA_HAKKI:
            sorun = "HAK_BITTI"
    if sorun:
        _surec_kurtarmalari.add(kart)
        _yarim_isaretle(True, banner_kaynagi)
        logger.error(
            "yarım kalan karta kendiliğinden YAZILMAYACAK [%s] (yeni yazılım %d, önceki yazılım %d kez yazıldı) — ST-Link ile ELLE kurtarın: "
            "yedek %s",
            sorun,
            _hak(kayit, "sayi"),
            _hak(kayit, "geri"),
            yedek or "(yok)",
        )
        return {"sonuc": "basarisiz", "ayrinti": f"[{sorun}] {yedek}"}
    if sonuc is None:
        with pencere.ac():
            if _surec_ici_guvenlik_kontrolu()[0]:
                _kart_durumu_yaz(KD_GUNCELLENIYOR, kart=firmware_surum, hedef=hedef)
            sonuc = sy.yedekten_geri_don(
                saglam_yedek,
                guvenlik_kontrolu=_surec_ici_guvenlik_kontrolu,
                banner_kaynagi=banner_kaynagi,
                kok=kok,
                stlink_sn=kart or None,
                yazma_oncesi=lambda: _geri_hakki_dus(kok, dosya, kayit),
            )
    for adim in sonuc.adimlar:
        logger.info("firmware kurtarma: %s", adim)
    # Yedek dosyası yoksa / hak kaydı yazılamıyorsa yinelemek bir şey değiştirmez → o da denendi sayılır.
    if sonuc.kod not in sy.YAZMADAN_ONCE_KODLARI or sonuc.kod in (sy.BIN_YOK, sy.YARIM_KAYIT_YAZILAMADI):
        _surec_kurtarmalari.add(kart)
    if sonuc.kod == sy.TAMAM:
        _kayit_sil(kok, dosya)
        bu = _denemesi(kayit)
        _takista_denenen[bu["sha256"]] = EY_YOK if max(bu["sayi"], _hak(bu, "geri")) < YAZMA_HAKKI else EY_DESTEK
        deneme = {
            **bu,
            "kartin_bildirdigi": firmware_surum,
            "zaman": kayit.get("zaman") or _zaman(),
            "kod": "yarim_kaldi_geri_donuldu",
            "neden": "yazma yarıda kesildi; kart önceki yazılımıyla çalışıyor",
        }
        if yazilmadi:  # hak harcanmadı; yalnız bu açılışta yazılmaz, sonraki açılış yeni yedek alıp dener
            _acik_denemeleri_sil(kok, **bu)
            _surec_denemeleri.append({**deneme, "yazilmadi": deneme["neden"]})
        else:
            try:
                _deneme_kaydet(kok, deneme)
            except OSError as e:
                logger.warning("Y80 kaydı yazılamadı (kurtarma sonrası): %s", e)
        logger.warning("yarım kalan yakma: kart önceki yazılımıyla çalışıyor, kayıt silindi (%s)", sonuc.ozet)
        return {"sonuc": "geri_donuldu", "ayrinti": sonuc.ozet, "surum": _banner_surumu(sonuc.banner)}
    logger.error("yarım kalan yakma kurtarılamadı [%s]: %s", sonuc.kod, sonuc.ozet)
    if kart in _surec_kurtarmalari:
        _yarim_isaretle(True, banner_kaynagi)
    return {"sonuc": "basarisiz", "ayrinti": f"[{sonuc.kod}] {sonuc.ozet}"}


def _zaman_kaydi(kayit: dict) -> str:
    return str(kayit.get("zaman") or "(zaman bilinmiyor)")


def _firmware_uygula(girdi: dict, plan: su.Plan, banner_kaynagi=None, *, kart_surum: str = "", kontrol=None) -> dict:
    """İmajı al, yak, doğrula. `kontrol`: yakma penceresi içindeki ön kontrol (varsayılan `_surec_ici_guvenlik_kontrolu`).

    Y843: plan `FIRMWARE_ONERILEN` ise kart zaten çalışıyordur → tutmayan yazma hemen yedekten geri alınır, sonuç ekranda en çok küçük bir
    satırdır (`_onerilen_sonucu`)."""
    onerilen = plan.eylem == su.FIRMWARE_ONERILEN

    def _ekran(durum_: str, eylem: str = EY_YOK, **k) -> None:
        _kart_durumu_yaz(durum_, eylem, hedef=plan.hedef_surum, **{"kart": kart_surum, **k})

    yol, hata = _ikili_al(girdi)
    if yol is None:
        logger.warning("firmware alınamadı: %s", hata)
        ag_hatasi = hata.startswith(INDIRME_HATASI)
        if onerilen:
            return _onerilen_yaz(plan, kart_surum, OD_YAZILAMIYOR, hata, bekler=BK_INTERNET if ag_hatasi else BK_YOK)
        _ekran(KD_INTERNET if ag_hatasi else KD_BASARISIZ, EY_INTERNET if ag_hatasi else EY_DESTEK)
        return _durum_yaz(uygulandi=False, hata=hata)

    from pemf_backend.device import firmware_flash_window as pencere
    from pemf_backend.update.stm_flash import (
        DOGRULANAMADI_GERI_DONULDU,
        DONANIM_MESGUL,
        GERI_DONUS_BASARISIZ,
        GERI_OKUMA_TUTMADI,
        STLINK_SECILEMEDI,
        TAMAM,
        UYUMSUZ_GERI_DONULDU,
        YAKICI_YOK,
        YAZMADAN_ONCE_KODLARI,
        yedekten_geri_don,
    )

    # D1.108 + D1.111: ön kontrol SÜREÇ İÇİ — HTTP değil (bkz. `_surec_ici_guvenlik_kontrolu`).
    # D1.114 (B-4.6): port BIRAKILMAZ — yakma sonrası kimlik çekirdeğin KENDİ okuyucusundan (`banner_kaynagi`). Pencere ön
    # kontrolden ÖNCE açılır: içinde bobin başlatma reddedilir (HC kapısı durum kilidi altında — denetle-sonra-yap aralığı
    # kapanır), seans/AI Pro 409, ACİL DURDUR kapılanmaz ama teyidi dürüst (`pemf_backend.device.firmware_flash_window`).
    # D1.115 (B-4.10): yedek veri kökündeki KALICI `firmware_yedek`e (tutma sınırıyla); indirme dizini HER yolda silinir.
    yedek_kok = _yedek_dizini()
    sha = str(girdi.get("sha256", "")).strip().lower()
    # Y809: kayıtlar KART başına; aynı seri no yakma akışına da verilir → seçimle yazma arasında kart değişirse karta dokunulmadan durur.
    # Y843: önerilen yolda kart çalışıyor olabilir; numarasını sormak onu yeniden başlatır → pencere içinde, boşta olduğu görülünce sorulur.
    try:
        with pencere.ac() if not onerilen else contextlib.nullcontext():
            kart_sn = "" if onerilen else _kart_kimligi()
    except KartMesgul as e:  # imaj inerken kilit kapandı
        _gecici_sil(yol)
        return _mesgul_yaz(str(e), kart_surum, plan.hedef_surum)

    deneme = {"sha256": sha, "hedef": plan.hedef_surum, "onerilen": onerilen}
    yarim: dict = {}  # diskteki yarım kaydının eşi: geri dönüş yazmaları onun üstüne sayılır

    def _geri_yazmayi_say() -> None:
        _geri_hakki_dus(yedek_kok, YARIM_YAKMA_DOSYASI, yarim)
        deneme["geri"] = yarim["geri"]

    def _yarim_kaydi_yaz(yedek: Path) -> None:
        # Y82: karta ilk yazımdan hemen ÖNCE; yazılamazsa `yakma_akisi` YAKMAZ (YARIM_KAYIT_YAZILAMADI). Y876: yedek de önce diske iner.
        # Yarım kaydı ÖNCE: arada ölen program karta yazmamıştır, açık deneme tek başına kalsaydı yazmış sayılırdı.
        _diske_indir(yedek)
        _yarim_kaydi_ayir(yedek_kok, kart_sn)
        yarim.update(
            deneme,
            boyut=Path(yol).stat().st_size,
            url=str(girdi.get("url", "")),
            yedek=str(yedek),
            yedek_sha256=hashlib.sha256(yedek.read_bytes()).hexdigest(),
            zaman=_zaman(),
            ikili=Path(yol).name,
        )
        _kayit_yaz(yedek_kok, YARIM_YAKMA_DOSYASI, yarim)
        _deneme_ac(yedek_kok, deneme)

    try:
        with pencere.ac():
            if onerilen:
                bosta, neden = kontrol()
                try:
                    kart_sn = _kart_kimligi() if bosta else ""
                except KartMesgul as e:  # iki soru arasında kilit kapandı
                    bosta, neden = False, str(e)
                if not bosta:
                    return _onerilen_yaz(plan, kart_surum, OD_BOSTA, neden, bekler=BK_BOSTA)
                engel = _onerilen_yazilmaz(plan, kart_surum, kart_sn, sha)
                if engel is not None:
                    return engel
            # Y883: sayaç kartın önceki denemelerinden sürer (önerilen yoldan zorunluya geçilse de).
            yeni, eski = _yazma_sayilari(kart_sn, sha)
            deneme.update(kart=kart_sn, sayi=yeni + 1, **({"geri": eski} if eski else {}))
            _ekran(KD_GUNCELLENIYOR)
            sonuc = _yaz(
                yol,
                plan.hedef_surum,
                beklenen_sha256=str(girdi.get("sha256", "")),
                guvenlik_kontrolu=kontrol or _surec_ici_guvenlik_kontrolu,
                banner_kaynagi=banner_kaynagi,
                yedek_dizin=yedek_kok,
                yakma_oncesi=_yarim_kaydi_yaz,
                stlink_sn=kart_sn or None,
                geri_oncesi=_geri_yazmayi_say,
            )
            if onerilen and _onerilen_tutmadi_mi(sonuc, plan.hedef_surum):
                geri = yedekten_geri_don(
                    Path(sonuc.yedek),
                    # Yarım yazılmış kart bobin süremez; o sırada basılan ACİL DURDUR kilidi onu yarım BIRAKMAZ (pencere seansı kapatıyor).
                    guvenlik_kontrolu=lambda: (True, "yazma penceresi içinde geri dönüş"),
                    banner_kaynagi=banner_kaynagi,
                    kok=yedek_kok,
                    stlink_sn=kart_sn or None,
                    yazma_oncesi=_geri_yazmayi_say,
                )
                sonuc.adimlar += geri.adimlar
                sonuc.ozet += f" — {geri.ozet}"
                sonuc.kod = DOGRULANAMADI_GERI_DONULDU if geri.kod == TAMAM else GERI_DONUS_BASARISIZ
    finally:
        _gecici_sil(yol)
    # Y82: "yarım yakma" kaydı YALNIZ kart DOĞRULANMIŞ bir hâlde bırakıldıysa silinir ("doğrulamadan SONRA"): yeni firmware doğrulandı
    # (TAMAM) · eskiye geri dönülüp doğrulandı (UYUMSUZ_GERI_DONULDU / GERI_OKUMA_TUTMADI / T-a DOGRULANAMADI_GERI_DONULDU) · karta
    # hiç yazılmadı. Süreç akış ortasında öldüyse buraya gelinmez ve kayıt KALIR. YLI-A3.8: yakıcı hatası (kart yarım yazılmış olabilir),
    # geri dönüş başarısız / doğrulanamadı, kart kimliği okunamadı (PORT_MESGUL) → kayıt KALIR: sonraki açılış kartı doğrular, gerekirse
    # yedekten döner; STM bağlanmıyorsa `yarimYakma.sonuc = elle` yedeğin yolunu söyler.
    # Y843: yazmadan önce durulduysa duran kayıt BAŞKA kartın olabilir (kenara yalnız ilk yazımdan önce alınır) → o silinmez.
    yarim_kaldi = sonuc.kod not in YAZMADAN_ONCE_KODLARI and sonuc.kod not in (
        TAMAM,
        UYUMSUZ_GERI_DONULDU,
        GERI_OKUMA_TUTMADI,
        DOGRULANAMADI_GERI_DONULDU,
    )
    if not yarim_kaldi:
        if (_kayit_oku(yedek_kok, YARIM_YAKMA_DOSYASI) or {}).get("kart") in (kart_sn, "", None):
            _kayit_sil(yedek_kok, YARIM_YAKMA_DOSYASI)
    else:
        _yarim_isaretle(True, banner_kaynagi)
        logger.error(
            "yakma doğrulanmış bir hâlde bitmedi (kod %s) — yarım yakma kaydı KORUNUYOR (sonraki açılış kurtarır)",
            sonuc.kod,
        )
    _yedekleri_buda(yedek_kok)
    for adim in sonuc.adimlar:
        logger.info("firmware: %s", adim)

    kart = _banner_surumu(sonuc.banner) if sonuc.kod == TAMAM else ""
    hedefe_ulasti = sonuc.kod == TAMAM and _ayni_surum(kart, plan.hedef_surum)
    if hedefe_ulasti:
        _acik_denemeleri_sil(yedek_kok, kart=kart_sn)
    elif sonuc.kod in YAZMADAN_ONCE_KODLARI:
        _acik_denemeleri_sil(yedek_kok, **deneme)
    else:
        # Y80: karta YAZILDI ama hedef sürüme ulaşılmadı (hedef bildirilmedi / uyumsuz → geri dönüldü / yazma hatası …) → bu SHA
        # bu cihazda bir daha OTOMATİK yakılmaz (her açılış yeniden yakıp 5 açılışta asıl yedeği budamasın — S-İH1).
        try:
            _deneme_kaydet(
                yedek_kok,
                {
                    **deneme,
                    "kartin_bildirdigi": kart,
                    "zaman": _zaman(),
                    "kod": sonuc.kod,
                    "neden": f"[{sonuc.kod}] {sonuc.ozet}"[:600],
                },
            )
        except OSError as e:
            logger.error("Y80 kaydı (son_yakma.json) YAZILAMADI — deneme, yazmadan önceki kaydıyla sayılır: %s", e)

    if onerilen and not hedefe_ulasti:
        return _onerilen_sonucu(sonuc, plan, kart_surum, kart_sn, sha, yarim_kaldi)
    if sonuc.kod == TAMAM:
        # ⚠️ H-1.1 (1-H incelemesi): "uygulandı" ve `firmwareSurum` ÖLÇÜLENİ söyler — kartın yakmadan SONRA kendi bastığı
        # banner'ın sürümü. Eskiden planın HEDEF sürümü yazılıyordu: yakılan ikilinin banner'ı hedefi söylemese de (main.c'deki
        # sürüm dizesi artırılmadan yayınlanan ikili) durum "uygulandı, 2.4" diyordu ve sonraki her açılış AYNI ikiliyi
        # YENİDEN yakıyordu (ölçüldü — inceleme raporu, Kapsam 1).
        if hedefe_ulasti:
            logger.info("donanım güncellemesi TAMAM → %s (kart yakmadan sonra %s bildirdi)", plan.hedef_surum, kart)
            _ekran(KD_UYUMLU, kart=kart)  # OF1 e(i): yakıcı / ST-Link bandı (bu süreçte çıktıysa) kalkar
            # S-OF2.2 (OF2 tezgâhı, Y376): `uyum` karar anındaki ölçümdü (false) — kart artık hedefi bildiriyor ve plan hedefi YALNIZ
            # kuralla uyumluysa seçer (`plan_yap`: FIRMWARE_GUNCELLE ⇔ client × yeni firmware uyumlu) → true. Başarısız / yarım
            # yakmada (aşağıdaki dallar) DEĞİŞMEZ.
            if onerilen:
                _durum_yaz(onerilen={"hedef": plan.hedef_surum, "durum": OD_YAZILDI, "neden": sonuc.ozet})
            return _durum_yaz(uygulandi=True, hata="", firmwareSurum=kart, uyum=True)
        hata = (
            f"yakıldı ama kart hedef sürümü bildirmedi: kart {kart or '(sürüm ayrıştırılamadı)'}, hedef "
            f"{plan.hedef_surum} — yayınlanan ikilinin banner sürümü uyum varlığındaki sürümle UYUŞMUYOR (yayın hatası); "
            "aynı ikili bu cihazda bir daha OTOMATİK yakılmaz (Y80)"
        )
        logger.error("donanım güncellemesi DOĞRULANAMADI: %s", hata)
        _ekran(KD_BASARISIZ, EY_DESTEK, kart=kart)
        return _durum_yaz(uygulandi=False, hata=hata, firmwareSurum=kart)
    if sonuc.kod == DONANIM_MESGUL:
        return _mesgul_yaz(sonuc.ozet, kart_surum, plan.hedef_surum)
    if sonuc.kod in (STLINK_SECILEMEDI, YAKICI_YOK):
        # OF1 e(i): karta DOKUNULMADI ve ileri gidilemez KESİN değil (kablo / sürücü / yakıcı onarılınca gidilir) → BEKLE + ekranda
        # eylem; geri alma sinyali VERİLMEZ (`istemciGeriAlinmali` yukarıda bayrak açıkken zaten False).
        stlink = sonuc.kod == STLINK_SECILEMEDI
        _ekran(
            KD_GUNCELLENECEK,
            EY_STLINK if stlink else EY_YAKICI,
            kod=KG_STLINK if stlink else KG_YAKICI,
            ayrinti=sonuc.ozet,
        )
        logger.error("donanım güncellemesi BEKLİYOR (kod %s): %s", sonuc.kod, sonuc.ozet)
        return _durum_yaz(eylem=su.BEKLE, uygulandi=False, hata=f"[{sonuc.kod}] {sonuc.ozet}")
    if sonuc.kod in YAZMADAN_ONCE_KODLARI:
        # Yedek alınamadı / kayıt yazılamadı: karta yazılmadı ama kart her takılışta 2 MB okunup yeniden denenmesin (yalnız bu süreçte).
        _surec_denemeleri.append({"sha256": sha, "kart": kart_sn, "yazilmadi": f"[{sonuc.kod}] {sonuc.ozet}"})
    _ekran(KD_BASARISIZ, EY_DESTEK)
    logger.warning("donanım güncellemesi BAŞARISIZ (kod %s): %s", sonuc.kod, sonuc.ozet)
    return _durum_yaz(uygulandi=False, hata=f"[{sonuc.kod}] {sonuc.ozet}")


def _onerilen_yazilmaz(plan: su.Plan, kart: str, kart_sn: str, sha: str) -> dict | None:
    """Y843: takılı kartın numarası öğrenildi — önerilen yazılım ona yazılmayacaksa sonucu, yazılacaksa None."""
    if not kart_sn:
        return _onerilen_yaz(
            plan, kart, OD_YAZILAMIYOR, "kartın ST-Link'i seçilemedi (kablo / sürücü / birden çok kart)"
        )
    if not _hak_bitti_mi(kart_sn, sha):
        return None
    _takista_denenen[sha] = None  # bu takışta bir daha sorulmaz (soru kartı yeniden başlatır); satır da çıkmaz
    sayi = _deneme_sayisi(kart_sn, sha)
    neden = next((d["neden"] for d in reversed(_ayni_denemeler(kart_sn, sha)) if d.get("neden")), "ayrıntı kayıtta yok")
    return _onerilen_yaz(plan, kart, OD_BIRAKILDI, f"bu karta {sayi} kez yazılamadı, bir daha denenmez: {neden}")


def _onerilen_tutmadi_mi(sonuc, hedef: str) -> bool:
    """Karta yazıldı ama yakma akışı kendisi geri DÖNMEDİ: yakıcı hatası ya da kart yeni yazılımla başka sürüm bildiriyor."""
    from pemf_backend.update.stm_flash import TAMAM, YAKMA_HATASI

    return sonuc.kod == YAKMA_HATASI or (sonuc.kod == TAMAM and not _ayni_surum(_banner_surumu(sonuc.banner), hedef))


def _onerilen_sonucu(sonuc, plan: su.Plan, kart: str, kart_sn: str, sha: str, yarim_kaldi: bool) -> dict:
    """Y843: önerilen yazılım yazılamadı → ekran ve destek nedeni. Kart eski yazılımıyla çalışıyor; yalnız yazma YARIDA kaldıysa kapalıdır."""
    from pemf_backend.update.stm_flash import DONANIM_MESGUL, STLINK_SECILEMEDI, YAKICI_YOK, YAZMADAN_ONCE_KODLARI

    neden = f"[{sonuc.kod}] {sonuc.ozet}"
    if sonuc.kod == DONANIM_MESGUL:
        return _onerilen_yaz(plan, kart, OD_BOSTA, neden, bekler=BK_BOSTA)
    if sonuc.kod in (STLINK_SECILEMEDI, YAKICI_YOK):
        return _onerilen_yaz(plan, kart, OD_YAZILAMIYOR, neden)
    if sonuc.kod in YAZMADAN_ONCE_KODLARI:
        _surec_denemeleri.append({"sha256": sha, "kart": kart_sn, "yazilmadi": neden, "onerilen": True})
    elif yarim_kaldi:
        logger.error("önerilen kart yazılımı YARIDA kaldı: %s", neden)
        _yarim_ekrani(kart_sn)
        return _durum_yaz(
            uygulandi=False, hata=neden, onerilen={"hedef": plan.hedef_surum, "durum": OD_TUTMADI, "neden": neden}
        )
    _takista_denenen[sha] = EY_DESTEK if _hak_bitti_mi(kart_sn, sha) else EY_YOK
    return _onerilen_yaz(plan, kart, OD_TUTMADI, neden, _takista_denenen[sha])


def _banner_surumu(banner: str) -> str:
    """H-1.1: banner satırından karşılaştırılabilir firmware sürümü (D1.120 `firmware_surumu`); okunamazsa ""."""
    from pemf_backend.device import stm32_id

    kimlik = stm32_id.banner_ayristir(banner or "")
    return stm32_id.firmware_surumu(kimlik.surum) if kimlik else ""


def _ayni_surum(a: str, b: str) -> bool:
    """`2.4` ≡ `2.4.0` (eksik parçalar 0). Biri ayrıştırılamazsa False — bilinmeyen sürüm "hedefe ulaşıldı" sayılmaz."""
    x, y = su.surum_demeti(a), su.surum_demeti(b)
    if x is None or y is None:
        return False
    n = max(len(x), len(y))
    return x + (0,) * (n - len(x)) == y + (0,) * (n - len(y))
