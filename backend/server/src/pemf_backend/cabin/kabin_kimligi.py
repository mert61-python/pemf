# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""KK1 c (istem 65, sahip Y323) — KABİN KİMLİĞİ: kabin kalibrasyonunu ait olduğu kabine, bağlı STM kartının DEĞİŞMEZ kimliğiyle bağlar.

ÖLÇÜLDÜ (KK1, 27-11): firmware v2.6 ve öncesinin banner'ı ve kimlik yanıtı (`pemf_backend.device.stm32_kimlik`) kartın 96 bitlik benzersiz kimliğini
(UID) BASMAZ → kimlik = kartın ST-Link USB seri numarası (Nucleo üstündeki ST-Link VCP; Windows'ta COM portunun USB `serial_number`ı —
YG2'deki kartta `066DFF565251887067064422`).
OF1b (istem 64, sahip Y341-3): DDS v2.7+ banner'ı kartın UID'ini basar (`uid=<24 onaltılık hane>`) → kimlik İKİ anahtar taşır:
`stlink_sn` (ST-Link aparatı) + `kart_uid` (kartın kendisi). Biçimler:
  * UID'siz (v2.6 kartı)  → KK1 biçimi BİREBİR: {"tur": "stlink-sn", "deger": <SN>, "vidpid"} (eski künyeler / yan dosyalar aynen okunur);
  * UID'li                → {"tur": "stm32-kart", "deger": "UID <uid>[ · ST-Link <SN>]" (ekranda gösterilen değer), "vidpid",
                             "kart_uid": <uid>, "stlink_sn": <SN> | None}.
Simülatör / uzak köprü (`socket://`) seri numarası vermez; simülatör UID de basmaz → kimlik YOK ("bilinmiyor"; uyarı yok).

Karşılaştırma dört durumludur (`karsilastir`): kalibrasyonda kimlik yoksa "kimliksiz" (eski kalibrasyon — geri uyum, uyarı yok) · kart
bağlı değil / kimliği okunamıyor → "bilinmiyor" · aynı → "ayni" · farklı → "farkli" (ekranda uyarı + açık onay; onaysız AI Pro alan
sürüşü YOK). OF1b kuralı (sahip): ORTAK bir anahtar farklıysa uyuşmazlık; ikisinde de UID varsa UID BELİRLEYİCİ (ST-Link aparatı değişse
de kabin aynı); UID ortak değilse ortak ST-Link SN; ortak anahtar YOKSA (biri UID'siz, öteki SN'siz) uyuşmazlık kanıtı yok → "ayni" (eski
SN'li künye + UID'li aynı kart = sahte uyarı YOK). Tanınmayan tür (bu iki biçim dışı) KK1 kuralıyla: tür + değer birebir.
Onay eşleşmesi (`ayni_kimlik_mi`) ve künyede birleştirme (`birlestir`) ise YALNIZ DOĞRULANMIŞ eşleşmeyle (ortak anahtar eşit) — ortak
anahtarsız "ayni" bir başka kartın onayını ya da UID'ini kalibrasyona BAĞLAMAZ.
Kimlik yalnız GÖSTERİM ve onay içindir: ACİL DURDUR / STOP hiçbir kimlik koşuluna bağlanmaz."""

from __future__ import annotations

import re

KIMLIK_TURU = "stlink-sn"
#: OF1b: kart UID'i bilinen kimliğin türü (UID + varsa ST-Link SN).
KIMLIK_TURU_KART = "stm32-kart"
DURUM_AYNI = "ayni"
DURUM_FARKLI = "farkli"
DURUM_BILINMIYOR = "bilinmiyor"
DURUM_KIMLIKSIZ = "kimliksiz"
DURUMLAR = (DURUM_AYNI, DURUM_FARKLI, DURUM_BILINMIYOR, DURUM_KIMLIKSIZ)
#: Kimlik değerinin üst sınırı (USB seri numarası 24 onaltılık hane; künyeden gelen keyfi uzun metin reddedilir).
DEGER_AZAMI = 128
#: UID'li kimliğin gösterim değeri: "UID " + 24 + " · ST-Link " + SN (≤ DEGER_AZAMI).
GOSTERIM_AZAMI = 200
#: Kartın 96 bit UID'i: tam 24 onaltılık hane (BÜYÜK harfe çevrilir).
_UID = re.compile(r"[0-9A-Fa-f]{24}")
#: Anahtar önceliği: UID belirleyici (kartın kendisi), sonra ST-Link SN (aparat).
_ANAHTARLAR = ("kart_uid", "stlink_sn")


def uid_normal(uid) -> str | None:
    """Kart UID'i → 24 BÜYÜK onaltılık hane; geçersiz / yok → None."""
    if not isinstance(uid, str) or not _UID.fullmatch(uid.strip()):
        return None
    return uid.strip().upper()


def _sn_normal(sn) -> str | None:
    if not isinstance(sn, str) or not sn.strip() or len(sn) > DEGER_AZAMI:
        return None
    return sn.strip().upper()


def anahtarlar(k) -> dict[str, str] | None:
    """Kimliğin karşılaştırma anahtarları {"kart_uid"?, "stlink_sn"?} (normal biçimde); tanınmayan tür → None (KK1 kuralı uygulanır)."""
    tur = k.get("tur")
    if tur == KIMLIK_TURU:
        sn = _sn_normal(k.get("deger"))
        return {"stlink_sn": sn} if sn else {}
    if tur == KIMLIK_TURU_KART:
        a = {"kart_uid": uid_normal(k.get("kart_uid"))}
        sn = _sn_normal(k.get("stlink_sn"))
        if sn:
            a["stlink_sn"] = sn
        return {ad: v for ad, v in a.items() if v}
    return None


def kimlik_gecerli_mi(k) -> bool:
    """{"tur": str, "deger": boş olmayan str, "vidpid": str | None[, "kart_uid", "stlink_sn"]} biçiminde mi (OF1b: UID'li türde UID
    24 onaltılık hane, SN varsa ≤ `DEGER_AZAMI`; değer ≤ `GOSTERIM_AZAMI`; öteki türlerde değer ≤ `DEGER_AZAMI`)."""
    if not isinstance(k, dict):
        return False
    tur, deger, vidpid = k.get("tur"), k.get("deger"), k.get("vidpid")
    if not (
        isinstance(tur, str)
        and bool(tur.strip())
        and isinstance(deger, str)
        and bool(deger.strip())
        and len(deger) <= (GOSTERIM_AZAMI if tur == KIMLIK_TURU_KART else DEGER_AZAMI)
        and (vidpid is None or (isinstance(vidpid, str) and len(vidpid) <= 16))
    ):
        return False
    if tur == KIMLIK_TURU_KART:
        sn = k.get("stlink_sn")
        return uid_normal(k.get("kart_uid")) is not None and (sn is None or _sn_normal(sn) is not None)
    return True


def gosterim(uid: str, sn: str | None) -> str:
    """UID'li kimliğin ekranda gösterilen değeri (teknik kimlik biçimi — dil bağımsız): `UID <uid>[ · ST-Link <SN>]`."""
    return f"UID {uid}" + (f" · ST-Link {sn}" if sn else "")


def _kur(uid: str | None, sn: str | None, vidpid: str | None) -> dict | None:
    if uid:
        return {"tur": KIMLIK_TURU_KART, "deger": gosterim(uid, sn), "vidpid": vidpid, "kart_uid": uid, "stlink_sn": sn}
    if sn:
        return {"tur": KIMLIK_TURU, "deger": sn, "vidpid": vidpid}
    return None


def kart_kimligi(port, comports=None, kart_uid=None) -> dict | None:
    """Seri port adı (+ OF1b: kartın banner'da beyan ettiği UID) → kimlik ya da None (port yok / simülatör ve UID yok / seri numarası
    yok ve UID yok / numaralandırma hatası ve UID yok).

    `comports`: test için `serial.tools.list_ports.comports` yerine geçen çağrılabilir."""
    if not port:
        return None
    uid = uid_normal(kart_uid)
    sn = vidpid = None
    if "://" not in str(port):
        try:
            if comports is None:
                from serial.tools import list_ports

                comports = list_ports.comports
            adaylar = list(comports())
        except Exception:  # numaralandırma hatası → SN bilinmiyor (bağlantıyı / sürüşü etkilemez)
            adaylar = []
        for p in adaylar:
            if str(getattr(p, "device", "")).upper() != str(port).upper():
                continue
            sn = str(getattr(p, "serial_number", None) or "").strip()
            if not sn or len(sn) > DEGER_AZAMI:
                sn = None
            vid, pid = getattr(p, "vid", None), getattr(p, "pid", None)
            vidpid = f"{int(vid):04X}:{int(pid):04X}" if isinstance(vid, int) and isinstance(pid, int) else None
            break
    return _kur(uid, sn, vidpid)


def _eslesme(a, b) -> bool | None:
    """İki GEÇERLİ kimlik: True = doğrulanmış aynı kart · False = farklı · None = ortak anahtar yok (karar verilemez)."""
    ka, kb = anahtarlar(a), anahtarlar(b)
    if ka is None or kb is None:  # tanınmayan tür → KK1 kuralı (tür + değer birebir)
        return a["tur"] == b["tur"] and a["deger"].strip().upper() == b["deger"].strip().upper()
    for ad in _ANAHTARLAR:  # UID belirleyici (ST-Link aparatı değişse de kart aynı)
        if ad in ka and ad in kb:
            return ka[ad] == kb[ad]
    return None


def ayni_kimlik_mi(a, b) -> bool:
    """İki kimlik DOĞRULANMIŞ biçimde aynı kartı mı gösteriyor (ortak anahtar eşit; VID:PID bilgi amaçlı, karşılaştırılmaz)."""
    return kimlik_gecerli_mi(a) and kimlik_gecerli_mi(b) and _eslesme(a, b) is True


def karsilastir(kalibrasyon, bagli) -> str:
    """Kalibrasyonun kabin kimliği ↔ bağlı kartın kimliği → `DURUMLAR`'dan biri (ortak anahtar yok → "ayni": uyuşmazlık kanıtı yok)."""
    if not kimlik_gecerli_mi(kalibrasyon):
        return DURUM_KIMLIKSIZ
    if not kimlik_gecerli_mi(bagli):
        return DURUM_BILINMIYOR
    return DURUM_FARKLI if _eslesme(kalibrasyon, bagli) is False else DURUM_AYNI


def birlestir(kalibrasyon, bagli) -> dict | None:
    """Dışa aktarma künyesinin kabin kimliği: kalibrasyonun kimliği DOĞRULANMIŞ aynı kartla (ortak anahtar eşit) iki anahtarı birleştirir
    (SN'li eski kimlik + UID'li aynı kart → SN + UID); farklı / doğrulanamayan kart kalibrasyonun kimliğini DEĞİŞTİRMEZ. Kalibrasyonda kimlik
    yoksa bağlı kartın kimliği (o da yoksa None)."""
    if not kimlik_gecerli_mi(kalibrasyon):
        return bagli if kimlik_gecerli_mi(bagli) else None
    if not ayni_kimlik_mi(kalibrasyon, bagli):
        return kalibrasyon
    ka, kb = anahtarlar(kalibrasyon), anahtarlar(bagli)
    if ka is None or kb is None:  # tanınmayan tür: birleştirilecek anahtar yok
        return kalibrasyon
    return _kur(
        ka.get("kart_uid") or kb.get("kart_uid"),
        ka.get("stlink_sn") or kb.get("stlink_sn"),
        kalibrasyon.get("vidpid") or bagli.get("vidpid"),
    )
