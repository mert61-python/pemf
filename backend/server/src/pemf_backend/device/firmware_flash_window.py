# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""OTO-FİRMWARE YAKMA PENCERESİ — süreç içi bayrak (D1.114 · B-4.6).

Backend kendi açılış yakmasını (`update/firmware_manager._firmware_uygula`) seri portu BIRAKMADAN yapar: kart kimliği
yakmadan sonra çekirdeğin KENDİ okuyucusundan alınır, ACİL DURDUR'un STM yolu hiç kopmaz. Pencere = ön kontrol → yedek →
yakma → banner → gerekirse geri dönüş. Pencere AÇIKKEN:

  * STM bobin BAŞLATMA reddedilir (`HardwareController` başlatma kapısı — durum kilidi ALTINDA, durum yazımıyla aynı kritik
    bölgede): ön kontrolle yakma arasındaki denetle-sonra-yap aralığında başlatılan bobin MCU resetiyle ANİDEN dururdu.
  * `update_manager.is_update_in_progress()` True → seans / AI Pro başlatma 409.
  * ⚠️ ACİL DURDUR KAPILANMAZ (Ö.4-Y8): STOP yine donanıma VERİLİR; yalnız TEYİDİ dürüstleşir — MCU yakılırken STOP baytı
    ST-Link VCP'ye YAZILIR ama kart işlemez, "porta yazıldı" teyit sayılamaz (`api_server._emergency_stop_all`).

KART KOMUTU KAPISI (Y843 · KF-1): `st-info` / `st-flash` karta bağlanınca işlemciyi durdurur ya da YENİDEN BAŞLATIR — numara sormak bile süren
seansın bobinlerini keser. Bu yüzden karta giden HER komut (`stm_flash._karta`) burada sorulur (`komut_engeli`): ölçüt `firmware_manager`ın
bağladığı süreç içi ön kontroldür (seans / bobin / ACİL DURDUR kilidi). Pencere boyunca BİR kez geçmesi yeter: pencere açıkken yeni seans
başlayamaz ve başlamış yazma yarıda BIRAKILMAZ (o sırada basılan kilit kartı yarım bırakırdı).

Bu modül YALNIZ bayrak taşır (bağımlılığı yok) — `controllers` / `servers` katmanları birbirini içe aktarmadan okur.
"""

from __future__ import annotations

import contextlib
import threading
from collections.abc import Callable

from pemf_backend.common import translate as ceviri

_acik = threading.Event()
_kilit = threading.Lock()
_derinlik = 0  # iç içe açılan pencereler; en dıştaki kapanınca kapanır
_izinli = False  # bu pencerede ön kontrol geçti
_yarim = False  # takılı kartın yazımı yarıda kaldı (Y843)
_destek = False  # o kartı program onarmayacak: ekran desteği söylüyor
_on_kontrol: Callable[[], tuple[bool, str]] | None = None

#: Başlatma reddinin operatöre/günlüğe giden metni.
BASLATMA_ENGELI = (
    "STM32 firmware'i YAZILIYOR (donanım güncellemesi) — bitene kadar bobin başlatılamaz; ACİL DURDUR çalışır."
)


#: Yazımı yarıda kalan kartta başlatma reddinin metni.
YARIM_ENGELI = (
    "Kart yazılımının güncellenmesi yarım kaldı; tamamlanana dek bobin başlatılamaz. Kartın USB kablosunu çıkarıp yeniden "
    "takın. ACİL DURDUR çalışır."
)

#: Programın onarmayacağı kartta: ekran «teknik desteği arayın» derken kabloyla oyalanmaz.
YARIM_ENGELI_DESTEK = "Kart yazılımının güncellenmesi tamamlanamadı; bu kartla bobin başlatılamaz. Teknik desteği arayın. ACİL DURDUR çalışır."


def yarim_isaretle(yarim: bool) -> None:
    """Y843: yazma yarıda kaldı ama USB takılı → COM kapısı açık olduğu için kart «bağlı» görünür. Denetim kartı sağlam görene
    dek bobin başlatma reddedilir (yoksa seans sayacı işler, bobin çalışmaz ya da kart doğrulanmamış yazılımla sürer). ACİL DURDUR kapılanmaz."""
    global _yarim, _destek
    _yarim, _destek = yarim, _destek and yarim


def yarim_caresi(destek: bool) -> None:
    """Kart ekranının söylediği çare (`firmware_manager._kart_durumu_yaz`): başlatma reddi de aynısını söyler. Kapının kararını değiştirmez."""
    global _destek
    _destek = destek


def acik_mi() -> bool:
    """Oto-firmware yakma penceresi şu an açık mı?"""
    return _acik.is_set()


def baslatma_engeli(dil: str | None = None) -> str:
    """Pencere açıksa ya da kart yarım yazılmışsa başlatmayı reddeden metin (`dil`de; varsayılan istek / cihaz dili), değilse "". ⚠️ Kapı
    KARARI dilden bağımsız; metin hatasında Türkçe sabit."""
    if not _acik.is_set() and not _yarim:
        return ""
    yaziliyor = _acik.is_set()
    sabit = BASLATMA_ENGELI if yaziliyor else YARIM_ENGELI_DESTEK if _destek else YARIM_ENGELI
    try:
        if yaziliyor:
            metin = ceviri.t("firmware.yakmaEngeli", dil=dil)
        elif _destek:
            metin = ceviri.t("firmware.yarimEngeliDestek", dil=dil)
        else:
            metin = ceviri.t("firmware.yarimEngeli", dil=dil)
    except Exception:
        metin = ""
    return metin or sabit


def on_kontrol_bagla(kontrol: Callable[[], tuple[bool, str]]) -> None:
    """(güvenli mi, neden) — sunucu sürecinin ön kontrolü. Bağlanmamışsa (ayrı süreçteki servis aracı) kapı sormaz: araç kendi ön kontrolünü yapar."""
    global _on_kontrol
    _on_kontrol = kontrol


def komut_engeli() -> str:
    """Karta ŞU AN komut gidemiyorsa nedeni, gidebiliyorsa ""."""
    global _izinli
    if _izinli or _on_kontrol is None:
        return ""
    guvenli, neden = _on_kontrol()
    if not guvenli:
        return neden or "cihaz meşgul"
    with _kilit:
        _izinli = _derinlik > 0
    return ""


@contextlib.contextmanager
def ac():
    """Blok boyunca pencereyi açık tutar; her çıkışta (istisna dahil) kapatır. İç içe açılabilir."""
    global _derinlik, _izinli
    with _kilit:
        _derinlik += 1
        _acik.set()
    try:
        yield
    finally:
        with _kilit:
            _derinlik -= 1
            if _derinlik == 0:
                _izinli = False
                _acik.clear()


@contextlib.contextmanager
def komut_penceresi():
    """Karta komut göndermek için: engelin nedenini, engel yoksa "" verir. Meşgulken pencere HİÇ açılmaz (süren seans pencereyi görmez); boşken
    açılıp bir kez daha sorulur → soru ile komut arasında seans başlayamaz."""
    engel = komut_engeli()
    if engel:
        yield engel
        return
    with ac():
        yield komut_engeli()
