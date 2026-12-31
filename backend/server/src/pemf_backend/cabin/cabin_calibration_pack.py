# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""KK1 (istem 65, sahip Y323 "kalibrasyon kabine ait") — KABİN KALİBRASYON PAKETİ: dışa / içe aktarma + kabin kimliği.

Kabin kalibrasyonu veri kökünde, makine başına durur (`PEMF_GUI\\kabin_kalibrasyonu\\`): alan modeli (`alan_kalibrasyonu.json`, ürün
yalnız OKUR) + kamera düzlemi (`duzlem_kalibrasyonu.json` + `duzlem_referans.png`). YG2'de (25-11) elle kopya LattePanda'da çalıştı ama
referans PNG aktarımda JPEG'e çevrilip "bozuk" oldu → aktarım TEK paket ve BAYT BAYT olmalı.

PAKET (`PEMF-kabin-kalibrasyonu-<tarih>.zip`, sıkıştırmasız): kalibrasyon dosyaları BAYT BAYT (yeniden kodlama / sıkıştırma YOK) + künye
(`kunye.json`: biçim sürümü, oluşturma tarihi, uygulama sürümü, kabin kimliği, her dosyanın adı / boyutu / sha256'sı — olmayan dosya
"var": false). DOSYA BİÇİMİ DEĞİŞMEZ: içe aktarılan dosyalar dışa aktarılanlarla bayt bayt aynıdır → yayındaki 1.9.53 de okur.

İÇE AKTARMA sırası (hepsi geçmeden diske tek bayt YAZILMAZ): zip yol güvenliği (üst dizin / mutlak yol / klasör / sembolik bağ / aşırı
boyut / dosya sayısı) → künye → her dosyanın boyutu + sha256'sı → ürünün BUGÜNKÜ okuyucuları (`pemf_ai.focus.field.kalibrasyon_oku`,
`pemf_ai.cv_common.fixed_plane.yukle` — AYNI fonksiyonlar, kopya mantık YOK; geçici kafeste) → mevcut dosyalar zaman damgalı YEDEK
klasörüne → geçici adlara yazım + `os.replace`; yarıda kalırsa yazılanlar yedekten geri konur (eski hâl).

KABİN KİMLİĞİ (`pemf_backend.cabin.cabin_id`; OF1b: ST-Link SN + kartın 96 bit UID'i, ikisi de varsa UID belirleyici): kalibrasyonun kabini künyede ve veri kökünde AYRI bir yan dosyada (`kabin_kimligi.json` —
kalibrasyon dosyalarına DOKUNULMAZ) durur. Bağlı kartın kimliği farklıysa SESSİZ GEÇİLMEZ, ENGELLENMEZ DE: uyarı + açık onay (denetim
izine), onaysız AI Pro alan sürüşü YOK (`kimlik_engeli` → `ai_pro_target.odak_plani`). Kart bağlı değil → "bilinmiyor"; kimliksiz eski
kalibrasyon → "kimliksiz" (uyarı yok).

SENSÖR PLANI (KK1b, sahip Y341-5): FK tezgâh planı `sensor_noktalari.json` (kalibrasyon DEĞİL, plan dosyası; ad / klasör
`pemf_backend.cabin.sensor_pos.HAZIR_DOSYA`) İSTEĞE BAĞLI üyedir: varsa bayt bayt + künyede sha256; yoksa künyede hiç anılmaz (paket KK1 biçimiyle
birebir). İçe aktarmada aynı denetimler + ürünün okuyucusu (`sensor_pos.hazir_noktalar`): kullanılabilir nokta yok / bozuk → TÜM paket
REDDEDİLİR. Plansız paket hedefteki planı silmez. Dışa aktarmada ürünün okuyamadığı plan pakete alınmaz (künyede `gecersiz`).

GÜVENLİK: içe aktarma alan sürüş kilidini ATLATAMAZ — sürüş her seferinde `kalibrasyon_oku` ile okur (bugünkü `KalibrasyonHatasi` yolu
AYNEN). ACİL DURDUR bu uçlara bağlı DEĞİL (Ö.4-Y8). AI Pro seansı sürerken içe aktarma 409 (hedefler kayar). Bulut YOK."""

from __future__ import annotations

import base64
import binascii
import contextlib
import hashlib
import io
import json
import logging
import os
import shutil
import stat
import threading
import time
import zipfile
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from pemf_backend.cabin import cabin_id as kk
from pemf_backend.common import translate as ceviri
from pemf_backend.common.temp_files import new_temp_file, new_temp_folder
from pemf_backend.security.entitlement import require_research

logger = logging.getLogger(__name__)
router = APIRouter(dependencies=[Depends(require_research)])

PAKET_BICIMI = "pemf-kabin-kalibrasyonu"
PAKET_SURUMU = 1
KUNYE_ADI = "kunye.json"
#: Kalibrasyonun kabin kimliği (veri kökü `kabin_kalibrasyonu/` içinde, kalibrasyon dosyalarından AYRI — onların biçimi değişmez).
KIMLIK_DOSYASI = "kabin_kimligi.json"
#: Mevcut kalibrasyonun içe aktarmadan önceki yedekleri: veri kökü altında, zaman damgalı alt klasör.
YEDEK_DIZINI = "kabin_kalibrasyonu_yedek"
#: Zip güvenlik sınırları (bugünkü dosyalar: alan ~16 KB, düzlem ~6 KB, referans ~216 KB).
AZAMI_PAKET_BAYT = 32 * 1024 * 1024
AZAMI_DOSYA_BAYT = 16 * 1024 * 1024
AZAMI_GIRDI = 8
#: Bağlı kartın kimliği (USB numaralandırması ~50–200 ms) bu kadar saniye önbellekte — ODAK planı her karede sorar.
KIMLIK_ONBELLEK_SN = 5.0

_ice_aktarma_kilidi = threading.Lock()
_kimlik_onbellek: dict = {}
_kimlik_onbellek_kilit = threading.Lock()
#: Testte yarıda kesilen yazımı kanıtlamak için tek değiştirme noktası (`os.replace`).
_degistir = os.replace


class PaketHatasi(Exception):
    """Paket reddi. `kod` → i18n `ai.kalibrasyon.paket.hata.<kod>` (eylem söyleyen metin); `neden` = ayrıntı (okuyucu hata kodu);
    `neden_anahtari` = ayrıntı KATALOGDAN (seçili dilde; ör. kırpık zip — istem 110 R1: tezgâh 09-12'de neden alanı "(—)" boştu)."""

    def __init__(self, kod: str, neden: str = "", neden_anahtari: str = ""):
        super().__init__(f"{kod}: {neden or neden_anahtari}" if (neden or neden_anahtari) else kod)
        self.kod = kod
        self.neden = neden
        self.neden_anahtari = neden_anahtari


def _neden_metni(e: PaketHatasi) -> str:
    """Ret iletisinin `{{neden}}` alanı: katalog nedeni (seçili dil) → ayrıntı → "—" (gerçekten ayrıntısız ret)."""
    if e.neden_anahtari:
        return ceviri.t(e.neden_anahtari)
    return e.neden or "—"


def _sd():
    from pemf_ai.cv_common import fixed_plane

    return fixed_plane


def _alan():
    from pemf_ai.focus import field as alan

    return alan


def _sk():
    from pemf_backend.cabin import sensor_pos

    return sensor_pos


def dosya_adlari() -> tuple[str, str, str]:
    """Pakete giren kalibrasyon dosyaları — adlar ürünün OKUYUCULARINDAN (tek kaynak): alan, düzlem, referans."""
    sd = _sd()
    return (_alan().KALIBRASYON_DOSYASI, sd.DOSYA_ADI, sd.REFERANS_ADI)


def plan_adi() -> str:
    """KK1b: FK tezgâh planının dosya adı — ürünün okuyucusundan (`sensor_pos.HAZIR_DOSYA`, kalibrasyonla aynı klasör)."""
    return _sk().HAZIR_DOSYA[-1]


def paket_uyeleri() -> tuple[str, ...]:
    """Pakete girebilen dosyalar: kalibrasyonlar + isteğe bağlı sensör planı (kalibrasyon SAYILMAZ)."""
    return (*dosya_adlari(), plan_adi())


def plan_nokta_sayisi(veri_koku) -> int:
    """Sensör planını ÜRÜNÜN okuyucusuyla (`sensor_pos.hazir_noktalar`, kopya mantık YOK) oku → kullanılabilir nokta sayısı;
    0 = yok / bozuk / boş (ürün bu dosyayla hiç hazır nokta göstermez)."""
    return len(_sk().hazir_noktalar(veri_koku))


def klasor(veri_koku) -> Path:
    return _sd().klasor(veri_koku)


def _sha(veri: bytes) -> str:
    return hashlib.sha256(veri).hexdigest()


def mevcut_dosyalar(veri_koku, adlar=None) -> dict[str, bytes]:
    """Veri kökündeki paket üyeleri (ad → bayt; varsayılan kalibrasyonlar + sensör planı); olmayan girmez."""
    k = klasor(veri_koku)
    cikti: dict[str, bytes] = {}
    for ad in paket_uyeleri() if adlar is None else adlar:
        yol = k / ad
        if yol.is_file():
            cikti[ad] = yol.read_bytes()
    return cikti


# ── kimlik yan dosyası ───────────────────────────────────────────────────────────────────────────────────────────────
def kimlik_oku(veri_koku) -> dict | None:
    """`kabin_kimligi.json` → {"kart": kimlik | None, "onaylar": [...]}; yok / bozuk → None (= kimliksiz)."""
    try:
        d = json.loads((klasor(veri_koku) / KIMLIK_DOSYASI).read_text(encoding="utf-8"))
    except (OSError, ValueError, UnicodeDecodeError):
        return None
    if not isinstance(d, dict):
        return None
    kart = d.get("kart") if kk.kimlik_gecerli_mi(d.get("kart")) else None
    onaylar = [o for o in d.get("onaylar") or [] if isinstance(o, dict) and kk.kimlik_gecerli_mi(o.get("kart"))]
    return {**d, "kart": kart, "onaylar": onaylar}


def _kimlik_baytlari(kayit: dict) -> bytes:
    return json.dumps(kayit, ensure_ascii=False, indent=1, sort_keys=True).encode("utf-8")


def bagli_kart_portu() -> str | None:
    """Bağlı STM kartının seri port adı (`HeadlessCore.bagli_stm_portu`); donanım yok / bağlı değil → None."""
    try:
        from pemf_backend.api.api_server import state

        core = getattr(getattr(state, "hardware", None), "core", None)
        islev = getattr(core, "bagli_stm_portu", None)
        return islev() if callable(islev) else None
    except Exception:  # kimlik yalnız gösterim / onay içindir — okunamazsa "bilinmiyor"
        logger.debug("kabin kimliği: bağlı port okunamadı", exc_info=True)
        return None


def bagli_kart_uid() -> str | None:
    """OF1b: bağlı kartın banner'da beyan ettiği 96 bit UID (`HeadlessCore.bagli_kart_uid`; DDS v2.7+); yok / eski kart → None."""
    try:
        from pemf_backend.api.api_server import state

        core = getattr(getattr(state, "hardware", None), "core", None)
        islev = getattr(core, "bagli_kart_uid", None)
        return islev() if callable(islev) else None
    except Exception:  # kimlik yalnız gösterim / onay içindir — okunamazsa UID'siz (SN ile) sürer
        logger.debug("kabin kimliği: kart UID'i okunamadı", exc_info=True)
        return None


def bagli_kart_kimligi(port_saglayici=None, comports=None, uid_saglayici=None) -> dict | None:
    """Bağlı kartın kimliği (ST-Link seri no + OF1b kart UID'i) — (port, UID) başına `KIMLIK_ONBELLEK_SN` önbellekli."""
    port = (port_saglayici or bagli_kart_portu)()
    if not port:
        return None
    uid = (uid_saglayici or bagli_kart_uid)()
    anahtar = (port, uid)
    simdi = time.monotonic()
    with _kimlik_onbellek_kilit:
        o = _kimlik_onbellek.get(anahtar)
        if o is not None and simdi - o[0] < KIMLIK_ONBELLEK_SN:
            return o[1]
    kimlik = kk.kart_kimligi(port, comports, kart_uid=uid)
    with _kimlik_onbellek_kilit:
        _kimlik_onbellek.clear()
        _kimlik_onbellek[anahtar] = (simdi, kimlik)
    return kimlik


def kimlik_durumu(veri_koku, bagli) -> dict:
    """Kalibrasyonun kabin kimliği ↔ bağlı kart → {"durum", "kalibrasyon", "bagli", "onaylandi"}."""
    kayit = kimlik_oku(veri_koku)
    kal_k = (kayit or {}).get("kart")
    durum = kk.karsilastir(kal_k, bagli)
    onaylandi = durum == kk.DURUM_FARKLI and any(
        kk.ayni_kimlik_mi(o.get("kart"), bagli) for o in (kayit or {}).get("onaylar") or []
    )
    return {"durum": durum, "kalibrasyon": kal_k, "bagli": bagli, "onaylandi": onaylandi}


def kimlik_engeli(veri_koku=None, bagli=None) -> str | None:
    """KK1 h: kimlik FARKLI ve bu kart için onay YOKSA AI Pro alan sürüşü engeli (`kabinKimligiFarkli`); değilse None.

    Kimlik okunamıyorsa (kart bağlı değil / numaralandırma hatası) "bilinmiyor" → engel YOK (istem: uyarı yok, durum satırında görünür).
    Kalibrasyonun kendisi (yok / bozuk) bu kapının işi DEĞİL — `kalibrasyon_oku` önce ve AYNEN keser."""
    try:
        kok = veri_koku if veri_koku is not None else _veri_koku()
        if not (kimlik_oku(kok) or {}).get("kart"):
            return None  # kimliksiz (eski / yerinde yapılmış kalibrasyon) → engel yok; donanıma sorulmaz
        d = kimlik_durumu(kok, bagli if bagli is not None else bagli_kart_kimligi())
    except Exception:
        logger.warning("kabin kimliği denetlenemedi (bilinmiyor sayıldı)", exc_info=True)
        return None
    return "kabinKimligiFarkli" if d["durum"] == kk.DURUM_FARKLI and not d["onaylandi"] else None


# ── paket ────────────────────────────────────────────────────────────────────────────────────────────────────────────
def _zip_tarihi(zaman: float) -> tuple:
    t = time.localtime(max(zaman, 315532800.0))  # zip 1980 öncesini taşıyamaz
    return (t.tm_year, t.tm_mon, t.tm_mday, t.tm_hour, t.tm_min, t.tm_sec)


def kunye_olustur(
    dosyalar: dict[str, bytes], *, kabin_kimligi, uygulama_surumu: str, zaman: str, degisiklik=None, plan_gecersiz=False
) -> dict:
    """Künye. Kalibrasyon dosyaları her zaman anılır (yoksa `var: false`); sensör planı YALNIZ pakette varsa (ya da ürünün okuyamadığı
    için ALINMADIYSA `var: false, gecersiz: true`) — plansız paket KK1 biçimiyle birebir."""
    degisiklik = degisiklik or {}
    plan = plan_adi()
    adlar = [*dosya_adlari(), *((plan,) if plan in dosyalar else ())]
    return {
        "bicim": PAKET_BICIMI,
        "surum": PAKET_SURUMU,
        "olusturma": zaman,
        "uygulamaSurumu": str(uygulama_surumu or ""),
        "kabinKimligi": kabin_kimligi if kk.kimlik_gecerli_mi(kabin_kimligi) else None,
        "dosyalar": [
            (
                {
                    "ad": ad,
                    "var": True,
                    "boyut": len(dosyalar[ad]),
                    "sha256": _sha(dosyalar[ad]),
                    "degisiklik": degisiklik.get(ad),
                }
                if ad in dosyalar
                else {"ad": ad, "var": False}
            )
            for ad in adlar
        ]
        + ([{"ad": plan, "var": False, "gecersiz": True}] if plan_gecersiz and plan not in dosyalar else []),
    }


def _isaret_duzlemi_mi(veri: bytes | None) -> bool:
    """KI1 (Y381): düzlem dosyası kabin İŞARETLERİNDEN bulunan poz mu (sürüm 3, `kaynak: isaret`)?"""
    try:
        d = json.loads(veri.decode("utf-8"))
    except (AttributeError, ValueError, UnicodeDecodeError):
        return False
    return isinstance(d, dict) and d.get("kaynak") == _sd().KAYNAK_ISARET


def paket_olustur(veri_koku, *, kabin_kimligi, uygulama_surumu: str, zaman: str | None = None) -> tuple[bytes, dict]:
    """Veri kökündeki kalibrasyon (+ varsa sensör planı) → (zip baytları, künye). Kalibrasyon dosyası yoksa PaketHatasi("bos").

    KI1 (Y381): kabin İŞARETLERİNDEN bulunan düzlem pozu (sürüm 3) ve referans karesi pakete ALINMAZ — her bilgisayar kendi kamerasından
    kendiliğinden bulur, 1.9.53 okuyucusu sürüm 3'ü bozuk sayıp TÜM paketi (alan modeli dahil) reddederdi. Künyede `var: false,
    isaret: true` (1.9.53 fazla alanı yok sayar) → alan modeli / sensör planı iki yönde taşınır."""
    dosyalar = mevcut_dosyalar(veri_koku)
    _a, duzlem_ad, referans_ad = dosya_adlari()
    isaret = _isaret_duzlemi_mi(dosyalar.get(duzlem_ad))
    if isaret:
        dosyalar.pop(duzlem_ad, None)
        dosyalar.pop(referans_ad, None)
    if not any(ad in dosyalar for ad in dosya_adlari()):
        raise PaketHatasi("yalnizIsaret" if isaret else "bos")  # yalnız plan = kalibrasyon paketi değil
    plan = plan_adi()
    plan_gecersiz = plan in dosyalar and plan_nokta_sayisi(veri_koku) == 0
    if (
        plan_gecersiz
    ):  # ürün bu planla zaten hazır nokta göstermiyor → pakete alınmaz, kalibrasyon taşınmasını kilitlemez
        logger.warning("kabin kalibrasyonu paketi: sensör planı okunamadı / boş — pakete alınmadı (%s)", plan)
        del dosyalar[plan]
    k = klasor(veri_koku)
    mtime = {ad: (k / ad).stat().st_mtime for ad in dosyalar}
    degisiklik = {ad: time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(m)) for ad, m in mtime.items()}
    kunye = kunye_olustur(
        dosyalar,
        kabin_kimligi=kabin_kimligi,
        uygulama_surumu=uygulama_surumu,
        zaman=zaman or _sd().zaman_damgasi(),
        degisiklik=degisiklik,
        plan_gecersiz=plan_gecersiz,
    )
    if isaret:
        for g in kunye["dosyalar"]:
            if g["ad"] in (duzlem_ad, referans_ad):
                g["isaret"] = True
    tampon = io.BytesIO()
    with zipfile.ZipFile(tampon, "w", compression=zipfile.ZIP_STORED) as z:
        z.writestr(
            zipfile.ZipInfo(KUNYE_ADI, _zip_tarihi(time.time())), json.dumps(kunye, ensure_ascii=False, indent=1)
        )
        for ad, veri in dosyalar.items():
            z.writestr(zipfile.ZipInfo(ad, _zip_tarihi(mtime[ad])), veri)  # ZIP_STORED: bayt bayt
    return tampon.getvalue(), kunye


def _guvenli_ad_mi(ad: str) -> bool:
    """Düz dosya adı mı: klasör / üst dizin / mutlak yol / sürücü / ters bölü / denetim karakteri YOK."""
    return (
        bool(ad)
        and ad not in (".", "..")
        and "/" not in ad
        and "\\" not in ad
        and ":" not in ad
        and not any(ord(c) < 32 for c in ad)
    )


def paket_coz(ham: bytes) -> tuple[dict, dict[str, bytes]]:
    """Zip baytları → (künye, ad → bayt). Yol güvenliği + künye + boyut / sha256 denetimi; okuyucu denetimi `icerik_dogrula`da."""
    if len(ham) > AZAMI_PAKET_BAYT:
        raise PaketHatasi("boyut", f"{len(ham)} bayt")
    try:
        z = zipfile.ZipFile(io.BytesIO(ham))
        bilgiler = z.infolist()
    except (zipfile.BadZipFile, zipfile.LargeZipFile, OSError, ValueError, EOFError):
        raise PaketHatasi("zipDegil", neden_anahtari="ai.kalibrasyon.paket.neden.zipYapisiBozuk") from None
    if len(bilgiler) > AZAMI_GIRDI:
        raise PaketHatasi("girdiSayisi", str(len(bilgiler)))
    izinli = set(paket_uyeleri()) | {KUNYE_ADI}
    okunan: dict[str, bytes] = {}
    for b in bilgiler:
        ad = b.filename
        if not _guvenli_ad_mi(ad) or b.is_dir() or ad in okunan:
            raise PaketHatasi("yol", ad[:80])
        if stat.S_ISLNK(b.external_attr >> 16):
            raise PaketHatasi("bag", ad[:80])
        if b.flag_bits & 0x1:  # şifreli girdi — bizim paketimiz değil
            raise PaketHatasi("zipDegil", ad[:80])
        if ad not in izinli:
            raise PaketHatasi("beklenmeyenDosya", ad[:80])
        if b.file_size > AZAMI_DOSYA_BAYT:
            raise PaketHatasi("boyut", ad)
        try:
            with z.open(b) as f:  # zipfile beyan edilen boyuttan fazlasını AÇMAZ (sıkıştırma bombası sınırı yukarıda)
                okunan[ad] = f.read()
        except (zipfile.BadZipFile, OSError, ValueError, EOFError, NotImplementedError, RuntimeError):
            raise PaketHatasi("bozuk", ad) from None  # CRC tutmadı / desteklenmeyen sıkıştırma
    if KUNYE_ADI not in okunan:
        raise PaketHatasi("kunyeYok")
    try:
        kunye = json.loads(okunan.pop(KUNYE_ADI).decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        raise PaketHatasi("kunyeBicim") from None
    if not isinstance(kunye, dict) or kunye.get("bicim") != PAKET_BICIMI or not isinstance(kunye.get("dosyalar"), list):
        raise PaketHatasi("kunyeBicim")
    surum = kunye.get("surum")
    if not isinstance(surum, int) or isinstance(surum, bool) or surum < 1:
        raise PaketHatasi("kunyeBicim", "surum")
    if surum > PAKET_SURUMU:
        raise PaketHatasi("kunyeSurum", str(surum))
    if kunye.get("kabinKimligi") is not None and not kk.kimlik_gecerli_mi(kunye.get("kabinKimligi")):
        raise PaketHatasi("kunyeBicim", "kabinKimligi")
    listelenen: set[str] = set()
    for g in kunye["dosyalar"]:
        if not isinstance(g, dict) or g.get("ad") not in izinli - {KUNYE_ADI} or g["ad"] in listelenen:
            raise PaketHatasi("kunyeBicim", "dosyalar")
        ad = g["ad"]
        listelenen.add(ad)
        if g.get("var") is True:
            if ad not in okunan:
                raise PaketHatasi("eksikDosya", ad)
            if g.get("boyut") != len(okunan[ad]) or g.get("sha256") != _sha(okunan[ad]):
                raise PaketHatasi("bozuk", ad)
        elif g.get("var") is False:
            if ad in okunan:
                raise PaketHatasi("fazlaDosya", ad)
        else:
            raise PaketHatasi("kunyeBicim", "dosyalar")
    fazla = set(okunan) - {g["ad"] for g in kunye["dosyalar"] if g.get("var") is True}
    if fazla:
        raise PaketHatasi("fazlaDosya", sorted(fazla)[0])
    if not set(okunan) & set(dosya_adlari()):
        raise PaketHatasi("bos")  # kalibrasyonsuz (yalnız plan) paket
    return kunye, okunan


def icerik_dogrula(dosyalar: dict[str, bytes], gecici_kok) -> dict:
    """Ürünün BUGÜNKÜ okuyucularıyla (kopya mantık YOK) geçici kökte doğrula → özet {"alan": …, "duzlem": …, "plan": …}."""
    alan_ad, duzlem_ad, referans_ad = dosya_adlari()
    k = klasor(gecici_kok)
    k.mkdir(parents=True, exist_ok=True)
    for ad, veri in dosyalar.items():
        (k / ad).write_bytes(veri)
    ozet: dict = {"alan": {"var": False}, "duzlem": {"var": False}}
    if alan_ad in dosyalar:
        A = _alan()
        try:
            K = A.kalibrasyon_oku(gecici_kok)
        except A.KalibrasyonHatasi as e:
            raise PaketHatasi("alanGecersiz", e.kod) from None
        ozet["alan"] = {"var": True, "tarih": K.get("tarih"), "kimlik": A.kalibrasyon_kimligi(K)}
    if referans_ad in dosyalar and duzlem_ad not in dosyalar:
        raise PaketHatasi("eksikDosya", duzlem_ad)  # referans kare tek başına kalibrasyon değil
    if duzlem_ad in dosyalar:
        kal, hata = _sd().yukle(gecici_kok)
        if kal is None:
            raise PaketHatasi("duzlemGecersiz", hata or "okunamadi")
        ref = (kal.get("referans") or {}).get("dosya")
        if ref and ref != referans_ad:
            raise PaketHatasi("duzlemGecersiz", "referans_adi")
        kimlik = (kal.get("kamera") or {}).get("kimlik") or {}
        ozet["duzlem"] = {"var": True, "tarih": kal.get("tarih"), "kamera": kimlik.get("ad")}
    plan = plan_adi()
    ozet["plan"] = {"var": False}
    if plan in dosyalar:
        n = plan_nokta_sayisi(gecici_kok)
        if n == 0:
            raise PaketHatasi("planGecersiz", plan)  # bozuk plan → TÜM paket reddedilir
        ozet["plan"] = {"var": True, "noktaSayisi": n}
    return ozet


def _yedek_klasoru(veri_koku) -> Path:
    kok = Path(veri_koku) / YEDEK_DIZINI
    ad = time.strftime("%Y%m%d-%H%M%S")
    hedef = kok / ad
    n = 1
    while hedef.exists():
        n += 1
        hedef = kok / f"{ad}_{n}"
    return hedef


def yaz(veri_koku, dosyalar: dict[str, bytes], kimlik_kaydi: dict) -> dict:
    """Doğrulanmış dosyaları + kimlik yan dosyasını veri köküne yaz: önce YEDEK, sonra geçici ad + `os.replace`; yarıda kalırsa eski hâl.

    Pakette OLMAYAN mevcut kalibrasyon dosyasına dokunulmaz (özet "değişmeyecek" der). Dönüş: {"yedek": yol | None, "yazilan": [...]}."""
    k = klasor(veri_koku)
    k.mkdir(parents=True, exist_ok=True)
    yeni = dict(dosyalar)
    yeni[KIMLIK_DOSYASI] = _kimlik_baytlari(kimlik_kaydi)
    eski: dict[str, bytes] = {}
    for ad in list(paket_uyeleri()) + [KIMLIK_DOSYASI]:  # yedek + eski hâl sensör planını da kapsar (KK1b)
        if (k / ad).is_file():
            eski[ad] = (k / ad).read_bytes()
    yedek = None
    if eski:
        yedek = _yedek_klasoru(veri_koku)
        try:
            yedek.mkdir(parents=True)
            for ad, veri in eski.items():
                (yedek / ad).write_bytes(veri)
                if _sha((yedek / ad).read_bytes()) != _sha(veri):
                    raise OSError(ad)  # yedeğin geri okunuşu tutmadı (kullanıcıya yalnız istisna türü gider)
        except OSError as e:
            raise PaketHatasi("yedeklenemedi", type(e).__name__) from None
    geciciler: dict[str, Path] = {}
    yazilan: list[str] = []
    try:
        for ad, veri in yeni.items():
            fd, g = new_temp_file(k, prefix=f".{ad}.", suffix=".ice.tmp")
            geciciler[ad] = Path(g)
            with os.fdopen(fd, "wb") as f:
                f.write(veri)
                f.flush()
                os.fsync(f.fileno())
        for ad in yeni:
            _degistir(str(geciciler[ad]), str(k / ad))
            yazilan.append(ad)
    except OSError as e:
        for ad in yazilan:  # eski hâl: yazılanları yedekteki baytlara (yoksa sil) geri getir
            try:
                if ad in eski:
                    (k / ad).write_bytes(eski[ad])
                else:
                    (k / ad).unlink()
            except OSError:
                logger.error("kabin kalibrasyonu geri alınamadı: %s (yedek %s)", ad, yedek, exc_info=True)
        raise PaketHatasi("yazilamadi", type(e).__name__) from None
    finally:
        for g in geciciler.values():
            with contextlib.suppress(OSError):
                g.unlink(missing_ok=True)
    return {"yedek": None if yedek is None else str(yedek), "yazilan": yazilan}


def incele(veri_koku, ham: bytes, bagli) -> tuple[dict, dict[str, bytes], dict]:
    """Paket → (künye, dosyalar, özet). DİSKE YAZMAZ (geçici kafes veri kökünün altında, sonunda silinir)."""
    kunye, dosyalar = paket_coz(ham)
    Path(veri_koku).mkdir(parents=True, exist_ok=True)
    gecici = Path(new_temp_folder(veri_koku, prefix=".kk-ice-"))
    try:
        ozet = icerik_dogrula(dosyalar, gecici)
    finally:
        shutil.rmtree(gecici, ignore_errors=True)
    mevcut = mevcut_dosyalar(veri_koku)
    paket_kimligi = kunye.get("kabinKimligi")
    durum = kk.karsilastir(paket_kimligi, bagli)
    girdiler = {g["ad"]: g for g in kunye["dosyalar"]}
    ozet.update(
        {
            "paket": {
                "olusturma": kunye.get("olusturma"),
                "uygulamaSurumu": kunye.get("uygulamaSurumu"),
                "kabinKimligi": paket_kimligi,
            },
            "dosyalar": [
                {
                    "ad": ad,
                    "boyut": len(v),
                    "sha256": _sha(v),
                    "degisiklik": girdiler[ad].get("degisiklik"),
                    "mevcutVar": ad in mevcut,
                    "mevcutAyni": mevcut.get(ad) == v,
                }
                for ad, v in dosyalar.items()
            ],
            "degismeyecek": sorted(set(mevcut) - set(dosyalar)),
            "kimlik": {
                "durum": durum,
                "paket": paket_kimligi,
                "bagli": bagli,
                "uyari": ceviri.t("ai.kalibrasyon.paket.kimlikUyari") if durum == kk.DURUM_FARKLI else None,
            },
            "onayGerekli": durum == kk.DURUM_FARKLI,
        }
    )
    return kunye, dosyalar, ozet


# ── uçlar ────────────────────────────────────────────────────────────────────────────────────────────────────────────
def _veri_koku():
    from pemf_backend.cabin import cabin_calibration

    return cabin_calibration._veri_koku()


def _hata(e: PaketHatasi, durum: int = 422) -> HTTPException:
    return HTTPException(
        status_code=durum,
        detail={"kod": e.kod, "mesaj": ceviri.t(f"ai.kalibrasyon.paket.hata.{e.kod}", neden=_neden_metni(e))},
    )


def _paket_baytlari(b64: str) -> bytes:
    """Tel → bayt (uzunluk sınırı gövde modelinde: `PaketGirdisi.paketB64` max_length)."""
    try:
        return base64.b64decode(b64, validate=True)
    except (binascii.Error, ValueError):
        raise PaketHatasi("zipDegil", neden_anahtari="ai.kalibrasyon.paket.neden.aktarimBozuk") from None


class DisaAktarGirdisi(BaseModel):
    kaydet: bool = False


class PaketGirdisi(BaseModel):
    paketB64: str = Field(max_length=(AZAMI_PAKET_BAYT * 4) // 3 + 8)  # noqa: N815 — tel sözleşmesi (arayüz camelCase)


class IceAktarGirdisi(PaketGirdisi):
    onay: bool = False
    kimlikUyusmazliginiOnayla: bool = False  # noqa: N815


class BosGovde(BaseModel):
    """Gövdesiz durum değiştiren uç JSON ister (D5 · Y204)."""


def paket_dosya_adi(zaman: str) -> str:
    return f"PEMF-kabin-kalibrasyonu-{str(zaman)[:10] or time.strftime('%Y-%m-%d')}.zip"


@router.post("/api/ai/pro/kalibrasyon/paket/disa-aktar")
def kalibrasyon_paketi_disa_aktar(g: DisaAktarGirdisi, request: Request):
    """Kabin kalibrasyonu → TEK zip. `kaydet` (yalnız cihazın kendisinden): backend masaüstüne yazar ve geri okuyup doğrular
    (WebView2'de `<a download>` sessizce ölebiliyor — D2.E01); değilse zip base64 döner (tarayıcı / telefon indirir)."""
    from pemf_backend.common.path_utils import get_app_version

    kok = _veri_koku()
    kayit = kimlik_oku(kok)
    # OF1b: kalibrasyonun kimliği (yan dosya) DOĞRULANMIŞ aynı kartla (ortak anahtar eşit) birleşir → künye SN + UID ikisini tutar;
    # farklı / doğrulanamayan kart künyeye GİRMEZ (kalibrasyonun kabini AYNEN). Yan dosya yoksa bağlı kartın kimliği.
    kabin = kk.birlestir((kayit or {}).get("kart"), bagli_kart_kimligi())
    try:
        ham, kunye = paket_olustur(kok, kabin_kimligi=kabin, uygulama_surumu=get_app_version())
    except PaketHatasi:  # tek kod: "bos" (veri kökünde kalibrasyon dosyası yok)
        raise HTTPException(status_code=404, detail=ceviri.t("ai.kalibrasyon.paket.yok")) from None
    ad = paket_dosya_adi(kunye["olusturma"])
    if g.kaydet:
        from pemf_backend.security.auth import cihazin_kendisinden_mi

        if not cihazin_kendisinden_mi(request):
            raise HTTPException(status_code=400, detail=ceviri.t("yedek.hata.cihazaKaydetEkran"))
        # Klinik yedeğinin masaüstü yazıcısı AYNEN (geçici ad + fsync + os.replace + geri okuyup sha256; masaüstü yoksa ortak masaüstü,
        # o da yoksa YAZMAZ). İç iletileri "yedek" der — kullanıcıya yalnız istisna türü gider (aşağıda), dosya adı türü söyler.
        from pemf_backend.api.api_server import _yedegi_masaustune_yaz

        try:
            yer = _yedegi_masaustune_yaz(ham, ad)
        except (OSError, RuntimeError) as e:
            logger.warning("kabin kalibrasyonu paketi masaüstüne yazılamadı: %r", e)
            raise HTTPException(
                status_code=500, detail=ceviri.t("ai.kalibrasyon.paket.kaydedilemedi", neden=type(e).__name__)
            ) from None
        return {"status": "success", "kunye": kunye, **yer}
    return {"status": "success", "kunye": kunye, "filename": ad, "data_b64": base64.b64encode(ham).decode("ascii")}


@router.post("/api/ai/pro/kalibrasyon/paket/incele")
def kalibrasyon_paketi_incele(g: PaketGirdisi):
    """Paketi doğrula (diske YAZMAZ) → özet: kalibrasyonlar, tarihleri, kabin kimliği, kimlik karşılaştırması, değişecek dosyalar."""
    try:
        _kunye, _dosyalar, ozet = incele(_veri_koku(), _paket_baytlari(g.paketB64), bagli_kart_kimligi())
    except PaketHatasi as e:
        raise _hata(e) from None
    return {"status": "success", "ozet": ozet}


@router.post("/api/ai/pro/kalibrasyon/paket/ice-aktar")
def kalibrasyon_paketi_ice_aktar(g: IceAktarGirdisi):
    """Paketi YENİDEN doğrula (istemcinin incelemesine güvenilmez) → açık onay → kimlik farklıysa ayrıca açık onay (409) → yedek +
    atomik yazım → denetim izi. Seans sürerken 409. Kalibrasyon kilidi ATLATILAMAZ: sürüş yine `kalibrasyon_oku` ile okur."""
    from pemf_backend.cabin import cabin_calibration as kkal

    kkal._seans_kapisi()
    if not _ice_aktarma_kilidi.acquire(blocking=False):
        raise HTTPException(status_code=409, detail=ceviri.t("ai.kalibrasyon.paket.suruyor"))
    try:
        kok = _veri_koku()
        bagli = bagli_kart_kimligi()
        try:
            kunye, dosyalar, ozet = incele(kok, _paket_baytlari(g.paketB64), bagli)
        except PaketHatasi as e:
            raise _hata(e) from None
        if not g.onay:
            raise HTTPException(
                status_code=409, detail={"mesaj": ceviri.t("ai.kalibrasyon.paket.onayYok"), "ozet": ozet}
            )
        if ozet["onayGerekli"] and not g.kimlikUyusmazliginiOnayla:
            raise HTTPException(
                status_code=409, detail={"mesaj": ceviri.t("ai.kalibrasyon.paket.kimlikOnayGerekli"), "ozet": ozet}
            )
        zaman = _sd().zaman_damgasi()
        kayit = {
            "surum": 1,
            "kart": kunye.get("kabinKimligi"),
            "kaynak": "iceAktarim",
            "zaman": zaman,
            "paketOlusturma": kunye.get("olusturma"),
            "onaylar": [{"kart": bagli, "zaman": zaman, "kaynak": "iceAktarim"}] if ozet["onayGerekli"] else [],
        }
        try:
            sonuc = yaz(kok, dosyalar, kayit)
        except PaketHatasi as e:
            raise _hata(e, 500) from None
        izi = kkal._denetim_izi(
            "kabin_kalibrasyonu_ice_aktarildi",
            {
                "paket": ozet["paket"],
                "dosyalar": [{k_: d[k_] for k_ in ("ad", "boyut", "sha256")} for d in ozet["dosyalar"]],
                "kimlik": {"durum": ozet["kimlik"]["durum"], "paket": ozet["kimlik"]["paket"], "bagli": bagli},
                "kimlikUyusmazligiOnaylandi": bool(ozet["onayGerekli"]),
                "yedek": sonuc["yedek"],
            },
        )
    finally:
        _ice_aktarma_kilidi.release()
    return {
        "status": "success",
        "ozet": ozet,
        "yedek": sonuc["yedek"],
        "durum": kkal.durum_ozeti(),
        "denetimIziYazildi": izi,
    }


@router.post("/api/ai/pro/kalibrasyon/kimlik-onayla")
def kabin_kimligi_onayla(_g: BosGovde):
    """Açılışta / bağlanınca kimlik FARKLI → kullanıcının açık onayı (bu kart için) yan dosyaya + denetim izine; sonra sürüş açılır."""
    from pemf_backend.cabin import cabin_calibration as kkal

    kkal._seans_kapisi()
    kok = _veri_koku()
    bagli = bagli_kart_kimligi()
    d = kimlik_durumu(kok, bagli)
    if d["durum"] != kk.DURUM_FARKLI:
        raise HTTPException(status_code=409, detail=ceviri.t("ai.kalibrasyon.paket.kimlikOnaylanacakYok"))
    kayit = kimlik_oku(kok) or {}
    zaman = _sd().zaman_damgasi()
    kayit["onaylar"] = (list(kayit.get("onaylar") or []) + [{"kart": bagli, "zaman": zaman, "kaynak": "acilis"}])[-20:]
    hedef = klasor(kok) / KIMLIK_DOSYASI
    try:
        _sd()._atomik_yaz(hedef, _kimlik_baytlari(kayit))
    except OSError as e:
        raise HTTPException(
            status_code=500, detail=ceviri.t("ai.kalibrasyon.paket.hata.yazilamadi", neden=type(e).__name__)
        ) from None
    izi = kkal._denetim_izi(
        "kabin_kimligi_uyusmazligi_onaylandi", {"kalibrasyon": d["kalibrasyon"], "bagli": bagli, "zaman": zaman}
    )
    return {"status": "success", "durum": kkal.durum_ozeti(), "denetimIziYazildi": izi}


# ── KK1 e: veri yedeği (.pemfbak) ────────────────────────────────────────────────────────────────────────────────────
def yedek_bolumu(veri_koku) -> dict | None:
    """Klinik veri yedeğine giren kabin kalibrasyonu: AYNI paket (dosyalar bayt bayt + sha256 künyesi), base64. Dosya yoksa None
    (yedek bugünküyle BİREBİR — anahtar eklenmez). Kimlik yalnız yan dosyadan (yedek alırken donanıma sorulmaz)."""
    from pemf_backend.common.path_utils import get_app_version

    try:
        ham, kunye = paket_olustur(
            veri_koku, kabin_kimligi=(kimlik_oku(veri_koku) or {}).get("kart"), uygulama_surumu=get_app_version()
        )
    except PaketHatasi:
        return None
    return {
        "bicim": PAKET_BICIMI,
        "paketB64": base64.b64encode(ham).decode("ascii"),
        "dosyaSayisi": sum(1 for g in kunye["dosyalar"] if g["var"]),
    }


def yedekten_yukle(veri_koku, bolum) -> dict:
    """Geri yüklemede yedekteki kabin kalibrasyonu → {"durum", "mesaj"}: YALNIZ bu bilgisayarda kalibrasyon YOKSA yazılır (içe aktarmayla
    AYNI doğrulama + atomik yazım); varsa DOKUNULMAZ ("atlandi" — başka bir kabinin kalibrasyonunu sessizce ezmesin; taşımak için
    Kabin kalibrasyonu › İçe aktar, kimlik uyarısıyla). Bozuk bölüm hastaların geri yüklenmesini DURDURMAZ ("gecersiz" + eylem metni).
    KK1b: bölümdeki sensör planı aynı kuralla — kalibrasyonla birlikte, bu bilgisayarda plan YOKSA yazılır (varsa dokunulmaz); yalnız plan
    olan bilgisayar "kalibrasyonlu" sayılmaz. Bozuk plan bölümü bütünüyle geçersiz kılar (içe aktarmayla aynı)."""
    if not isinstance(bolum, dict) or not isinstance(bolum.get("paketB64"), str):
        return {"durum": "yok", "mesaj": None}
    if mevcut_dosyalar(veri_koku, dosya_adlari()):
        return {"durum": "atlandi", "mesaj": ceviri.t("ai.kalibrasyon.paket.yedekAtlandi")}
    try:
        kunye, dosyalar, _ozet = incele(veri_koku, _paket_baytlari(bolum["paketB64"]), None)
        if (klasor(veri_koku) / plan_adi()).is_file():
            dosyalar.pop(plan_adi(), None)  # hedefteki plan DOKUNULMAZ
        yaz(
            veri_koku,
            dosyalar,
            {
                "surum": 1,
                "kart": kunye.get("kabinKimligi"),
                "kaynak": "veriYedegi",
                "zaman": _sd().zaman_damgasi(),
                "paketOlusturma": kunye.get("olusturma"),
                "onaylar": [],
            },
        )
    except PaketHatasi as e:
        logger.warning("veri yedeğindeki kabin kalibrasyonu yüklenmedi: %s", e)
        neden = ceviri.t(f"ai.kalibrasyon.paket.hata.{e.kod}", neden=_neden_metni(e))
        return {"durum": "gecersiz", "mesaj": ceviri.t("ai.kalibrasyon.paket.yedekGecersiz", neden=neden)}
    return {"durum": "yuklendi", "mesaj": ceviri.t("ai.kalibrasyon.paket.yedektenYuklendi")}
