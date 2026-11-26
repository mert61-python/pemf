# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""KK1 c (istem 65, sahip Y323) — KABİN KİMLİĞİ: kabin kalibrasyonunu ait olduğu kabine, bağlı STM kartının DEĞİŞMEZ kimliğiyle bağlar.

ÖLÇÜLDÜ (KK1, 27-11): firmware banner'ı ve kimlik yanıtı (`utils.stm32_kimlik`) yalnız sürüm / kanal / kip / protokol / paket boyu beyan
eder — kartın 96 bitlik benzersiz kimliğini (UID) BASMAZ. Bu yüzden kimlik = kartın ST-Link USB seri numarası (Nucleo üstündeki ST-Link
VCP; Windows'ta COM portunun USB `serial_number`ı — YG2'deki kartta `066DFF565251887067064422`). Simülatör / uzak köprü (`socket://`)
ya da seri numarası okunamayan port → kimlik YOK ("bilinmiyor"; uyarı yok, durum satırında görünür).

Karşılaştırma dört durumludur (`karsilastir`): kalibrasyonda kimlik yoksa "kimliksiz" (eski kalibrasyon — geri uyum, uyarı yok) · kart
bağlı değil / kimliği okunamıyor → "bilinmiyor" · aynı → "ayni" · farklı → "farkli" (ekranda uyarı + açık onay; onaysız AI Pro alan
sürüşü YOK). Kimlik yalnız GÖSTERİM ve onay içindir: ACİL DURDUR / STOP hiçbir kimlik koşuluna bağlanmaz."""

from __future__ import annotations

KIMLIK_TURU = "stlink-sn"
DURUM_AYNI = "ayni"
DURUM_FARKLI = "farkli"
DURUM_BILINMIYOR = "bilinmiyor"
DURUM_KIMLIKSIZ = "kimliksiz"
DURUMLAR = (DURUM_AYNI, DURUM_FARKLI, DURUM_BILINMIYOR, DURUM_KIMLIKSIZ)
#: Kimlik değerinin üst sınırı (USB seri numarası 24 onaltılık hane; künyeden gelen keyfi uzun metin reddedilir).
DEGER_AZAMI = 128


def kimlik_gecerli_mi(k) -> bool:
    """{"tur": str, "deger": boş olmayan str (≤ `DEGER_AZAMI`), "vidpid": str | None} biçiminde mi."""
    if not isinstance(k, dict):
        return False
    tur, deger, vidpid = k.get("tur"), k.get("deger"), k.get("vidpid")
    return (
        isinstance(tur, str)
        and bool(tur.strip())
        and isinstance(deger, str)
        and bool(deger.strip())
        and len(deger) <= DEGER_AZAMI
        and (vidpid is None or (isinstance(vidpid, str) and len(vidpid) <= 16))
    )


def kart_kimligi(port, comports=None) -> dict | None:
    """Seri port adı → {"tur", "deger", "vidpid"} ya da None (port yok / simülatör / seri numarası yok / numaralandırma hatası).

    `comports`: test için `serial.tools.list_ports.comports` yerine geçen çağrılabilir."""
    if not port or "://" in str(port):
        return None
    try:
        if comports is None:
            from serial.tools import list_ports

            comports = list_ports.comports
        adaylar = list(comports())
    except Exception:  # numaralandırma hatası → kimlik bilinmiyor (bağlantıyı / sürüşü etkilemez)
        return None
    for p in adaylar:
        if str(getattr(p, "device", "")).upper() != str(port).upper():
            continue
        sn = str(getattr(p, "serial_number", None) or "").strip()
        if not sn or len(sn) > DEGER_AZAMI:
            return None
        vid, pid = getattr(p, "vid", None), getattr(p, "pid", None)
        vidpid = f"{int(vid):04X}:{int(pid):04X}" if isinstance(vid, int) and isinstance(pid, int) else None
        return {"tur": KIMLIK_TURU, "deger": sn, "vidpid": vidpid}
    return None


def ayni_kimlik_mi(a, b) -> bool:
    """İki kimlik aynı kartı mı gösteriyor (tür + değer; VID:PID bilgi amaçlı, karşılaştırılmaz)."""
    return (
        kimlik_gecerli_mi(a)
        and kimlik_gecerli_mi(b)
        and a["tur"] == b["tur"]
        and a["deger"].strip().upper() == b["deger"].strip().upper()
    )


def karsilastir(kalibrasyon, bagli) -> str:
    """Kalibrasyonun kabin kimliği ↔ bağlı kartın kimliği → `DURUMLAR`'dan biri."""
    if not kimlik_gecerli_mi(kalibrasyon):
        return DURUM_KIMLIKSIZ
    if not kimlik_gecerli_mi(bagli):
        return DURUM_BILINMIYOR
    return DURUM_AYNI if ayni_kimlik_mi(kalibrasyon, bagli) else DURUM_FARKLI
