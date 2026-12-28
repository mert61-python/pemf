# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""SHP-21 (R243 D:G2a · Y554) — bobin SÜRÜLÜRKEN bilgisayarın uykuya geçmesi ve ekranın kapanması önlenir; sürüş bitince bırakılır.

ÖLÇÜLEN KUSUR (koordinatör 21-12 + istem 135 DY1 / DY2 olay 3, 9 / 9): uygulamada uykuyu önleyen hiçbir çağrı yoktu. Uyku süresi
seanstan kısaysa bilgisayar uyur → kart 1,5 sn sessizlikte ölü-adamla bobinleri keser (GÜVENLİ) ama seans yarıda kalır.

KURAL: kaynak TEK — canlılık bekçisi (`canlilik_bekcisi.CanlilikBekcisi.yazildi`) karta BAŞARIYLA yazılan her RUN paketinde (duty > 0;
seans, AI Pro, elle Kontrol hepsi aynı gönderici) `surus_goruldu()` çağırır (yalnız bir zaman damgası; gönderici yolu BEKLEMEZ,
FIRLATMAZ). Ayrı, uzun ömürlü iş parçacığı (`pemf-uyku-onleyici`, ilk RUN'da açılır) `TUR_S`'de bir karar verir: son RUN
`BIRAK_S` içindeyse `SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED)`, değilse `ES_CONTINUOUS`
(bırak). Çağrı İŞ PARÇACIĞINA bağlıdır → tutan ve bırakan aynı iş parçacığı. Boştayken hiçbir çağrı yok (uyku ayarı aynen).
Güç AYARI değişmez; süreç ölürse Windows engeli kendisi kaldırır. Windows dışında no-op.

UYKU AYRIMI (`uyku_kesintisi_mi`): kartın ölü-adamını tetikleyen boşluk ≥ `UYKU_ESIK_S` ise kesinti "bilgisayar uykuya geçti ya da
yanıt vermedi" sayılır (DY1 / DY2'de yük boşlukları en çok 5,7 sn; uyku / donma onlarca sn) → seans kaydında neden `uyku`, operatöre
"Seans N. dakikada kesildi" (`api_server._uyku_kesintisi_bildir`; olay `session.sleep_interrupted` ACİL DURDUR'dan SONRA ayrı iş parçacığında —
`_uyku_olayini_yayinla`, INC-D-32). Kapı: backend/server/tests/test_SHP21_*.py.
"""

from __future__ import annotations

import ctypes
import logging
import sys
import threading
import time

ES_CONTINUOUS = 0x80000000
ES_SYSTEM_REQUIRED = 0x00000001
ES_DISPLAY_REQUIRED = 0x00000002
TUT = ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED
BIRAK = ES_CONTINUOUS
#: Son RUN'dan bu kadar sonra engel bırakılır (keep-alive 0,5 sn; durdurulan sürüş en geç BIRAK_S + TUR_S'de bırakılır).
BIRAK_S = 5.0
TUR_S = 1.0
#: Kartın ölü-adamını tetikleyen boşluk bu süreden uzunsa uyku / donma (yük değil).
UYKU_ESIK_S = 10.0

_log = logging.getLogger(__name__)


def _win_cagri():
    """Windows'ta `kernel32.SetThreadExecutionState`, başka yerde None (no-op)."""
    if sys.platform != "win32":
        return None
    return ctypes.windll.kernel32.SetThreadExecutionState


def uyku_kesintisi_mi(bosluk_ms) -> bool:
    """Olay yükündeki `bosluk_ms` (kartın son canlılık paketinden bu yana) uyku / donma sınıfında mı (≥ `UYKU_ESIK_S`)."""
    if not isinstance(bosluk_ms, (int, float)):  # bool (True = 1) eşiğe zaten ulaşamaz
        return False
    return bosluk_ms >= UYKU_ESIK_S * 1000


class UykuOnleyici:
    def __init__(self, cagri=None, saat=time.monotonic, birak_s: float = BIRAK_S, tur_s: float = TUR_S):
        self._cagri = cagri
        self._saat = saat
        self.birak_s = float(birak_s)
        self.tur_s = float(tur_s)
        self._kilit = threading.Lock()
        self._son_run: float | None = None
        self._tutuluyor = False
        self._son_hata: int | None = None
        self._is: threading.Thread | None = None
        self._dur = threading.Event()

    def kaydet(self) -> None:
        """Yalnız son RUN anını yazar (iş parçacığı açmaz)."""
        with self._kilit:
            self._son_run = self._saat()

    def surus_goruldu(self) -> None:
        """Gönderici: karta RUN yazıldı. İlk çağrıda karar iş parçacığını açar (durdurulmuş önleyici yeniden açmaz)."""
        self.kaydet()
        with self._kilit:
            if self._is is not None or self._dur.is_set():
                return
            self._is = threading.Thread(target=self._dongu, name="pemf-uyku-onleyici", daemon=True)
        self._is.start()

    def tur(self) -> bool:
        """Tek karar turu (karar iş parçacığında): sürüş taze → TUT, bayat → BIRAK. Dönen: engel şu an tutuluyor mu."""
        with self._kilit:
            son = self._son_run
        isteniyor = son is not None and self._saat() - son <= self.birak_s
        if isteniyor != self._tutuluyor and self._uygula(TUT if isteniyor else BIRAK):
            self._tutuluyor = isteniyor
            _log.info(
                "[SHP-21] uyku / ekran kapanmasi engeli %s", "KURULDU (bobin suruluyor)" if isteniyor else "BIRAKILDI"
            )
        return self._tutuluyor

    def _uygula(self, bayrak: int) -> bool:
        if self._cagri is None:
            return True
        try:
            basarili = bool(self._cagri(bayrak))
        except Exception as exc:
            basarili, neden = False, f"{type(exc).__name__}: {exc}"
        else:
            neden = "cagri 0 dondu"
        if basarili:
            self._son_hata = None
            return True
        if self._son_hata != bayrak:  # aynı hata her turda günlüğü doldurmasın
            self._son_hata = bayrak
            _log.warning(
                "[SHP-21] SetThreadExecutionState(0x%08X) basarisiz (%s) — uyku engeli uygulanamadi", bayrak, neden
            )
        return False

    def _dongu(self) -> None:
        while True:
            self.tur()
            if self._dur.wait(self.tur_s):
                break
        if self._tutuluyor and self._uygula(BIRAK):
            self._tutuluyor = False

    def durdur(self, bekle: float = 2.0) -> None:
        self._dur.set()
        if self._is is not None:
            self._is.join(bekle)


_onleyici: UykuOnleyici | None = None
_tek_kilit = threading.Lock()


def onleyici() -> UykuOnleyici:
    global _onleyici
    with _tek_kilit:
        if _onleyici is None:
            _onleyici = UykuOnleyici(cagri=_win_cagri())
        return _onleyici


def surus_goruldu() -> None:
    """HWSender yazım yolu (bekçi): ASLA fırlatmaz — uyku engeli kurulamasa da sürüş / STOP akışı etkilenmez."""
    try:
        onleyici().surus_goruldu()
    except Exception:
        _log.debug("[SHP-21] uyku onleyici bildirimi basarisiz", exc_info=True)
