# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""SHP-24 (Y554 / Y557 · R243 E:G7a) — SEANS ŞABLONLARI: `/api/seans-sablonlari` (arayüz "Kayıtlı ayarım" sekmesi B:G7b).

Kullanıcı Kontrol'deki ayarını KENDİ verdiği adla kaydeder, sonra tek dokunuşla YÜKLER. Sözleşme:
  - YÜKLEME ≠ BAŞLATMA: `/yukle` yalnız değerleri döndürür (+ kullanım sayacı); karta / seansa / donanıma DOKUNMAZ. Başlatma her
    zaman Kontrol'ün kendi "Başlat"ıdır (değerler kartta görünür; seans / E-stop / STM kapıları orada). Bu modül sürüş / seans /
    donanım katmanını İÇE ALMAZ — karta yazan şablon ucu YOK (kapı: backend/server/tests/test_session_plans_SHP24.py).
  - ŞABLONDA HASTA ALANI YOK: modeller `extra="forbid"` — hasta / sahip / hedef hastalık / not / kip / operatör alanı 422; diske
    yalnız ayar alanları yazılır, dosyadan okunan kayıt da modelden geçer (dışarıdan eklenmiş alan yanıta / sonraki yazıma GEÇMEZ).
    ⚠️ Güvence ALAN düzeyindedir (INC-E-4): `ad` kullanıcının serbest metnidir — bir hayvan adı yazılırsa o ad şifresiz
    `seans_sablonlari.json`da kalır (hasta silinince temizlenmez) ve eşleşmiş her cihaz listede görür. Örnek adlar hayvan adı
    İÇERMEZ; "Kayıtlı ayarım" ad kutusunun ipucu / yer tutucusu bunu söyler (arayüz B:G7b).
    Hazır tedavi / tıbbi ad BİZDEN GELMEZ: sunucu hiçbir hazır şablon üretmez.
  - Frekans / duty SINIRLANMAZ (sahip kararı 2026-09-08, `frontend/ui/src/services/therapyLimits.ts`) — yalnız sonlu sayı; bobin / süre /
    başlatma türü `/api/session/start` gövdesinin (`SessionStartPayload`) aynı kurallarıyla.
  - Depo: veri kökünde `seans_sablonlari.json` (cihaz ayarı; hasta DB'sine girmez) — kilit + geçici dosya + `os.replace` (atomik).
    Bozuk dosya SİLİNMEZ: `seans_sablonlari.bozuk-<zaman>.json` olarak yanına ayrılır (ayrılamazsa ilk yazımdan önce kopyalanır,
    INC-E-16), liste boş başlar. Okunan ama modelden geçmeyen
    kayıt (elle düzenleme / ileri sürüm) ya da ileri `surum` varsa ilk YAZIMDAN önce dosyanın kopyası `seans_sablonlari.yedek-<zaman>.json`
    olarak alınır (INC-E-1: yeniden yazım o kayıtları düşürür); kopya alınamazsa yazılmaz (503).
  - Kimlik muafiyeti YOK (LAN'dan eşleştirme anahtarı ister). Gövdesiz `/yukle` yalnız `application/json` (D5 basit-POST envanteri).
Hata gövdesi `{"kod", "alan"}` — arayüz kendi kataloğunda iki dilde eylem söyler (sunucuda kullanıcı metni YOK). Depo hataları:
`yazilamadi` (503) · `okunamadi` (503 — dosya kilitli / erişim yok; bozuk sayılmaz).
"""

from __future__ import annotations

import json
import logging
import os
import secrets
import shutil
import threading
import time
import unicodedata
from datetime import datetime, timedelta, timezone
from typing import Annotated

from fastapi import APIRouter, HTTPException, Path, Request
from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    ValidationError,
    field_validator,
    model_validator,
)

from pemf_backend.common.path_utils import get_app_data_directory
from pemf_backend.common.temp_files import new_temp_file, replace_when_free

router = APIRouter(prefix="/api/seans-sablonlari", tags=["seans-sablonlari"])
logger = logging.getLogger("SeansSablonu")

DOSYA_ADI = "seans_sablonlari.json"
SURUM = 1
AZAMI_SABLON = 50
_KILIT = threading.Lock()
#: DS-14: dosya bir anlığına kilitliyken (virüs tarayıcı, yedekleme) okuma ~0,3 sn yeniden denenir.
_OKU_DENEME = 7
_OKU_BEKLE_SN = 0.05
_Kimlik = Annotated[str, Path(pattern=r"^[0-9a-f]{12}$")]

#: INC-E-3: denetim (Cc — C0 / DEL / C1 ör. U+0085), biçim (Cf — sıfır genişlikli boşluk, yön denetimi / bidi, yumuşak tire) ve
#: satır / paragraf ayırıcı (Zl / Zp — U+2028 / U+2029) karakteri YOK: satır kırığı listeyi bozar, görünmez karakter aynı görünen iki
#: ad üretir, yön denetimi adın görünümünü ters çevirir (`auth_router._istemci_cihaz_adi` deseni). Eskiden yalnız C0 + DEL reddediliyordu.
#: Tek istisna (INC-E-16): emoji dizisinin iki emojisi ARASINDAKİ birleştirici (`_zwj_emoji_arasinda`).
_AD_YASAK_SINIFLAR = frozenset({"Cc", "Cf", "Zl", "Zp"})
_ZWJ = "\u200d"


def _emoji_mi(ch: str) -> bool:
    return unicodedata.category(ch) == "So"


def _zwj_emoji_arasinda(ad: str, i: int) -> bool:
    """INC-E-16 (E-G4b-4): sıfır genişlikli birleştirici (U+200D, Cf) YALNIZ iki emoji ARASINDA geçer — telefon klavyesinin emoji
    dizileri (🐈‍⬛, 👩‍⚕️, 🏳️‍🌈, 👩🏽‍⚕️); öncesindeki emojiyi VS16 (U+FE0F) ya da ten rengi (U+1F3FB…U+1F3FF) izleyebilir. Harf arasında,
    başta / sonda ya da çift ZWJ görünmez ayrım üretir → yine reddedilir (eskiden ZWJ'li her emoji dizisi 422 alıyordu)."""
    j = i - 1
    if j >= 0 and (ad[j] == "\ufe0f" or "\U0001f3fb" <= ad[j] <= "\U0001f3ff"):
        j -= 1
    return j >= 0 and i + 1 < len(ad) and _emoji_mi(ad[j]) and _emoji_mi(ad[i + 1])


def _ad_karakterleri(ad: str) -> str:
    for i, ch in enumerate(ad):
        if unicodedata.category(ch) in _AD_YASAK_SINIFLAR and not (ch == _ZWJ and _zwj_emoji_arasinda(ad, i)):
            raise ValueError("gecersizKarakter")
    return ad


#: Ad kırpılır; denetim / biçim / satır ayırıcı karakteri YOK (yukarıda).
_Ad = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60), AfterValidator(_ad_karakterleri)
]
_Bobin = Annotated[int, Field(ge=1, le=8)]
_I_BICIMLERI = str.maketrans({"I": "i", "İ": "i", "ı": "i"})


def _tekil(degerler: list) -> list:
    if len(set(degerler)) != len(degerler):
        raise ValueError("yinelenenDeger")
    return degerler


class BobinAyari(BaseModel):
    """Tek bobinin ayarı (Kontrol bobin kartı — `api_server.BobinParametresi` ile aynı alanlar)."""

    model_config = ConfigDict(allow_inf_nan=False, extra="forbid")

    coil_id: _Bobin
    frequency: float
    duty: float
    phase: float = 0.0
    duration_minutes: int | None = Field(default=None, ge=1)


class SablonAyari(BaseModel):
    """Şablonun taşıdığı ayar — YALNIZ sürüş değerleri (hasta / hedef / kip / not YOK)."""

    model_config = ConfigDict(allow_inf_nan=False, extra="forbid")

    frequency: float
    duty: float
    phase: float = 0.0
    duration_minutes: int = Field(ge=1)
    #: boş = bütün bobinler (seans başlatmayla aynı anlam)
    coil_ids: list[_Bobin] = Field(default_factory=list, max_length=8)
    bobin_parametreleri: list[BobinAyari] = Field(default_factory=list, max_length=8)
    unipolar: list[bool] | None = Field(default=None, max_length=8)  # bobin başına sürüş kipi İSTEĞİ (None = dokunma)
    baslatma_turu: str = Field(default="", pattern=r"^(|toplu|bobin)$")

    @field_validator("coil_ids")
    @classmethod
    def _bobinler_tekil(cls, v):
        return _tekil(v)

    @field_validator("bobin_parametreleri")
    @classmethod
    def _satirlar_tekil(cls, v):
        _tekil([b.coil_id for b in v])
        return v


class SablonGovdesi(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ad: _Ad
    ayar: SablonAyari


class GuncellemeGovdesi(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ad: _Ad | None = None
    ayar: SablonAyari | None = None

    @model_validator(mode="after")
    def _bos_degil(self):
        if self.ad is None and self.ayar is None:
            raise ValueError("adYaDaAyarGerekli")
        return self


class Sablon(BaseModel):
    """Diskteki / yanıttaki kayıt (dosyadan okunan önce `_suz`dan geçer)."""

    model_config = ConfigDict(extra="forbid")

    kimlik: str = Field(pattern=r"^[0-9a-f]{12}$")
    ad: _Ad
    ayar: SablonAyari
    olusturma: str
    son_kullanim: str | None = None
    kullanim_sayisi: int = Field(default=0, ge=0)


def _simdi() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _zaman(deger: str | None) -> datetime | None:
    try:
        d = datetime.fromisoformat(deger) if deger else None
    except ValueError:
        return None
    return d.replace(tzinfo=timezone.utc) if d is not None and d.tzinfo is None else d


def _sonraki_an(sablonlar: list[Sablon], alan: str) -> str:
    """INC-E-5 (E:G7a G7a-6): yeni zaman damgası listedeki aynı alanın en büyük değerinden KESİN büyük — sıralama ("son kullanılan
    önce; kullanılmamışlar yeni oluşturulan önce") eşit damgada dosya sırasına (ESKİYİ öne) düşmesin. Saniye çözünürlüğünde aynı saniyedeki
    iki yükleme / oluşturma ters sıralanıyordu; kesin artış (gerekirse +1 µs) saat çözünürlüğüne bağlı değil."""
    an = _zaman(_simdi()) or datetime.now(timezone.utc)
    for s in sablonlar:
        d = _zaman(getattr(s, alan))
        if d is not None and d >= an:
            an = d + timedelta(microseconds=1)
    return an.isoformat(timespec="microseconds")


def _hata(durum: int, kod: str, alan: str = "") -> HTTPException:
    return HTTPException(status_code=durum, detail={"kod": kod, "alan": alan})


def _dosya():
    return get_app_data_directory() / DOSYA_ADI


def _ayir(yol, neden: str) -> None:
    """Bozuk dosyayı SİLMEDEN yanına ayırır; ayrılamazsa dosyaya dokunmaz (liste yine boş döner; sonraki yazım onu ezmeden ÖNCE
    kopyalar, kopyalayamazsa yazmaz — `_yedekle_gerekirse`, INC-E-16)."""
    hedef = yol.with_name(yol.stem + ".bozuk-" + datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S%f") + yol.suffix)
    try:
        os.replace(yol, hedef)
        logger.warning("seans şablonları dosyası okunamadı (%s) — silinmedi, ayrıldı: %s", neden, hedef.name)
    except OSError as e:
        logger.warning("seans şablonları dosyası okunamadı (%s) ve ayrılamadı: %s", neden, e)


def _alanlar(sozluk: dict, model) -> dict:
    return {a: d for a, d in sozluk.items() if a in model.model_fields}


def _suz(kayit: dict) -> dict:
    """Dosyadan okunan kayıtta YALNIZ bilinen alanlar kalır — dışarıdan eklenmiş (elle / başka sürüm) hasta alanı yanıta ve sonraki
    yazıma GEÇMEZ; bilinmeyen alan yüzünden kayıt da düşmez."""
    k = _alanlar(kayit, Sablon)
    if isinstance(k.get("ayar"), dict):
        k["ayar"] = _alanlar(k["ayar"], SablonAyari)
        satirlar = k["ayar"].get("bobin_parametreleri")
        if isinstance(satirlar, list):
            k["ayar"]["bobin_parametreleri"] = [_alanlar(b, BobinAyari) if isinstance(b, dict) else b for b in satirlar]
    return k


def _oku() -> list[Sablon]:
    """Kilit ALTINDA çağrılır."""
    yol = _dosya()
    # INC-E-2: erişim / paylaşım hatası (AV, yedekleme aracı kilidi) dosya BOZUK DEĞİL — ayrılmaz; `{kod}` gövdeli 503 (eskiden genel 500).
    # DS-14: kilit çoğu zaman bir anlıktır → 503'ten önce kısa yeniden deneme.
    for deneme in range(_OKU_DENEME):
        try:
            if not yol.exists():
                return []
            ham = yol.read_bytes()
            break
        except OSError:
            if deneme == _OKU_DENEME - 1:
                logger.warning("seans şablonları dosyası okunamadı (erişim hatası) — dosyaya dokunulmadı")
                raise _hata(503, "okunamadi") from None
            time.sleep(_OKU_BEKLE_SN)
    try:
        # INC-E-21 (R4a-4 VG-1): BOM'lu UTF-8 (PS 5.1 `Set-Content -Encoding UTF8`, eski Notepad — elle düzenleme) GEÇERLİ dosyadır;
        # eskiden `json.loads` düşüp dosya BOZUK sayılıyor, tüm "Kayıtlı ayarım" şablonları ekrandan kayboluyordu.
        veri = json.loads(ham.decode("utf-8-sig"))
        kayitlar = veri["sablonlar"]
        if not isinstance(kayitlar, list):
            raise TypeError
    except (ValueError, TypeError, KeyError) as e:
        _ayir(yol, type(e).__name__)
        return []
    sonuc: list[Sablon] = []
    for k in kayitlar:
        s = _kayit(k)
        if s is None:
            logger.warning("seans şablonları: geçersiz kayıt atlandı")
        else:
            sonuc.append(s)
    return sonuc


def _kayit(k) -> Sablon | None:
    try:
        return Sablon.model_validate(_suz(k) if isinstance(k, dict) else k)
    except ValidationError:
        return None


def _yedekle_gerekirse(yol) -> None:
    """INC-E-1: yeniden yazım diskteki bir şeyi DÜŞÜRECEKSE (ileri `surum` ya da modelden geçmeyen kayıt — `_oku` onları atlar) dosyanın
    kopyası ÖNCE yanına alınır; alınamazsa yazılmaz (503). INC-E-16 (E-G4b-5): `_oku`nun ayıramadığı (AV / yedekleme kilidi) ve
    yerinde kalan BOZUK dosya da aynı kuralla kopyalanır — eskiden ilk kayıt onu yedeksiz eziyordu. Okunamayan dosya (`OSError`:
    yok ya da erişilemiyor) `_oku`da ele alınır."""
    try:
        veri = json.loads(yol.read_text(encoding="utf-8-sig"))
        kayitlar = veri["sablonlar"]
        ileri = isinstance(veri.get("surum"), int) and veri["surum"] > SURUM
        dusecek = ileri or not all(_kayit(k) is not None for k in kayitlar)
    except OSError:
        return
    except (ValueError, TypeError, KeyError, AttributeError):
        dusecek = True
    if not dusecek:
        return
    hedef = yol.with_name(yol.stem + ".yedek-" + datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S%f") + yol.suffix)
    try:
        shutil.copy2(yol, hedef)
    except OSError:
        logger.warning("seans şablonları: yeniden yazımda düşecek kayıtların yedeği alınamadı — yazılmadı")
        raise _hata(503, "yazilamadi") from None
    logger.warning(
        "seans şablonları: yeniden yazım bozuk dosyayı / ileri sürümü / geçersiz kaydı düşürecek — önce yedeklendi: %s",
        hedef.name,
    )


def _yaz(sablonlar: list[Sablon]) -> None:
    """Kilit ALTINDA çağrılır — geçici dosya + `os.replace` (yarım dosya kalmaz)."""
    yol = _dosya()
    _yedekle_gerekirse(yol)
    govde = {"surum": SURUM, "sablonlar": [s.model_dump() for s in sablonlar]}
    # INC-E-2: geçici dosya oluşturma ve temizleme de "yazılamadı" sözleşmesinde (eskiden genel 500).
    try:
        fd, gecici = new_temp_file(yol.parent)
    except OSError:
        raise _hata(503, "yazilamadi") from None
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(govde, f, ensure_ascii=False, indent=2)
        replace_when_free(gecici, yol)
    except OSError:
        try:
            os.unlink(gecici)
        except OSError:
            logger.warning("seans şablonları: geçici dosya silinemedi: %s", os.path.basename(gecici))
        raise _hata(503, "yazilamadi") from None


# INC-E-25 (6): yalnız ÇAKIŞMA anahtarında silinir (ad AYNEN saklanır) — sıfır genişlikli birleştirici + emoji biçim seçicisi.
_GORUNMEZ_AYIRICILAR = {0x200D: None, 0xFE0F: None}


def _ad_anahtari(ad: str) -> str:
    """Yinelenen ad denetimi: boşluk tekleşir, büyük / küçük harf duyarsız. Türkçe ı / İ: `casefold` tek başına "KISA" ile "Kısa"yı
    AYIRIR (I → i, ı → ı) — dört i biçimi tek harfe indirilir (daha sıkı eşleşme; yalnız çakışma denetimi, ad AYNEN saklanır).
    INC-E-3: önce NFC — ayrıştırılmış (NFD) "İ" (I + U+0307) / "ç" (c + U+0327) hazır biçimiyle AYNI anahtara düşer (eskiden ayrı şablon).
    INC-E-25 (6) (E-G5H-3 / R5): ZWJ (U+200D) ve VS16 (U+FE0F) ANAHTARDAN atılır — birleşik glifi çizmeyen yazı tipinde (ve birleşik
    emoji olmayan "😀‍😀" gibi çiftlerde her yerde) "🐈‍⬛" ile "🐈⬛" AYNI görünür; ayrı frekans / duty'li iki şablon ayırt edilemezdi."""
    return (
        unicodedata.normalize("NFC", " ".join(ad.split()))
        .translate(_I_BICIMLERI)
        .translate(_GORUNMEZ_AYIRICILAR)
        .casefold()
    )


def _ad_cakisiyor(sablonlar: list[Sablon], ad: str, haric: str = "") -> bool:
    a = _ad_anahtari(ad)
    return any(s.kimlik != haric and _ad_anahtari(s.ad) == a for s in sablonlar)


def _bul(sablonlar: list[Sablon], kimlik: str) -> Sablon:
    for s in sablonlar:
        if s.kimlik == kimlik:
            return s
    raise _hata(404, "sablonYok")


@router.get("")
def sablonlar_listesi():
    """Son kullanılan önce; hiç kullanılmamışlar yeni oluşturulan önce."""
    with _KILIT:
        sablonlar = _oku()
    sablonlar.sort(key=lambda s: (s.son_kullanim or "", s.olusturma), reverse=True)
    return {"sablonlar": [s.model_dump() for s in sablonlar], "azami": AZAMI_SABLON}


@router.post("", status_code=201)
def sablon_kaydet(govde: SablonGovdesi):
    with _KILIT:
        sablonlar = _oku()
        if len(sablonlar) >= AZAMI_SABLON:
            raise _hata(409, "sinirDolu")
        if _ad_cakisiyor(sablonlar, govde.ad):
            raise _hata(409, "adKullaniliyor", "ad")
        yeni = Sablon(
            kimlik=secrets.token_hex(6), ad=govde.ad, ayar=govde.ayar, olusturma=_sonraki_an(sablonlar, "olusturma")
        )
        _yaz([*sablonlar, yeni])
    return {"sablon": yeni.model_dump()}


@router.put("/{kimlik}")
def sablon_guncelle(govde: GuncellemeGovdesi, kimlik: _Kimlik):
    """Yeniden adlandır ve / veya ayarı değiştir — kimlik, oluşturma zamanı ve kullanım sayacı KORUNUR."""
    with _KILIT:
        sablonlar = _oku()
        s = _bul(sablonlar, kimlik)
        if govde.ad is not None:
            if _ad_cakisiyor(sablonlar, govde.ad, haric=kimlik):
                raise _hata(409, "adKullaniliyor", "ad")
            s.ad = govde.ad
        if govde.ayar is not None:
            s.ayar = govde.ayar
        _yaz(sablonlar)
    return {"sablon": s.model_dump()}


@router.delete("/{kimlik}")
def sablon_sil(kimlik: _Kimlik):
    with _KILIT:
        sablonlar = _oku()
        s = _bul(sablonlar, kimlik)
        _yaz([x for x in sablonlar if x is not s])
    return {"silindi": kimlik}


@router.post("/{kimlik}/yukle")
def sablon_yukle(request: Request, kimlik: _Kimlik):
    """YÜKLEME ≠ BAŞLATMA: değerleri döndürür + kullanım sayacı; karta / seansa DOKUNMAZ (başlatma Kontrol'ün "Başlat"ı)."""
    if (request.headers.get("content-type") or "").split(";")[0].strip().lower() != "application/json":
        raise _hata(415, "jsonGerekli")
    with _KILIT:
        sablonlar = _oku()
        s = _bul(sablonlar, kimlik)
        s.kullanim_sayisi += 1
        s.son_kullanim = _sonraki_an(sablonlar, "son_kullanim")
        _yaz(sablonlar)
    return {"sablon": s.model_dump()}
