# -*- coding: utf-8 -*-
"""SHP-21 (R243 D:G2a · Y554) — bobin SÜRÜLÜRKEN Windows uykusu ve ekran kapanması önlenir, sürüş bitince bırakılır.

ÖLÇÜLEN KUSUR (koordinatör 21-12 kod okuması + istem 135 DY1 / DY2 olay 3, 9 / 9): uygulamanın hiçbir yerinde uykuyu önleyen çağrı yok
(`SetThreadExecutionState` / `PowerCreateRequest` 0 eşleşme). Uyku süresi seanstan kısaysa bilgisayar uyur → kart 1,5 sn sessizlikte
ölü-adamla bobinleri keser (güvenli) ama seans yarıda kalır. İSTENEN: yalnız sürüş sürerken (seans, AI Pro, elle Kontrol — karta
giden RUN paketi) uyku + ekran kapanması önlenir; son RUN'dan `BIRAK_S` sonra bırakılır; boştayken HİÇBİR çağrı yok.
Kaynak tek: canlılık bekçisi (`device/liveness_guard.yazildi`, HWSender'ın her başarılı RUN yazımı) → `device/sleep_blocker`.
"""

from __future__ import annotations

import sys
import threading
import time

import pytest
from pemf_backend.device import liveness_guard as cb
from pemf_backend.device import sleep_blocker as uo

from pemf_testkit.time_limit import DUZENEK_SN


class _Saat:
    def __init__(self, t: float = 1000.0):
        self.t = t

    def __call__(self) -> float:
        return self.t


class _Cagri:
    def __init__(self, donus: int = 1, hata: Exception | None = None):
        self.bayraklar: list[int] = []
        self.donus = donus
        self.hata = hata
        self.is_parcaciklari: list[int] = []

    def __call__(self, bayrak: int) -> int:
        self.bayraklar.append(bayrak)
        self.is_parcaciklari.append(threading.get_ident())
        if self.hata:
            raise self.hata
        return self.donus


def _onleyici(cagri=None, saat=None, **kw):
    return uo.UykuOnleyici(cagri=cagri if cagri is not None else _Cagri(), saat=saat or _Saat(), **kw)


def test_KRITIK_surus_gorulunce_UYKU_ve_EKRAN_tutulur_son_RUN_dan_BIRAK_S_sonra_birakilir():
    cagri, saat = _Cagri(), _Saat()
    o = _onleyici(cagri, saat)
    o.kaydet()
    assert o.tur() is True
    assert cagri.bayraklar == [0x80000003], (
        "sürüşte ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED uygulanmadı"
    )
    saat.t += uo.BIRAK_S  # sınırda hâlâ taze
    assert o.tur() is True and cagri.bayraklar == [0x80000003]
    saat.t += 0.01
    assert o.tur() is False
    assert cagri.bayraklar == [0x80000003, 0x80000000], "sürüş bitince uyku engeli BIRAKILMADI"


def test_KRITIK_bostayken_HIC_cagri_yok_uyku_engellenmez():
    cagri, saat = _Cagri(), _Saat()
    o = _onleyici(cagri, saat)
    for _ in range(5):
        assert o.tur() is False
        saat.t += 1.0
    assert cagri.bayraklar == []


def test_surus_SURDUKCE_tek_cagri_keep_alive_her_turda_yeniden_cagirmaz():
    cagri, saat = _Cagri(), _Saat()
    o = _onleyici(cagri, saat)
    for _ in range(20):
        o.kaydet()
        o.tur()
        saat.t += 0.5
    assert cagri.bayraklar == [0x80000003]


def test_cagri_BASARISIZ_cokmez_sonraki_turda_yeniden_dener_uyari_bir_kez(caplog):
    cagri, saat = _Cagri(donus=0), _Saat()
    o = _onleyici(cagri, saat)
    o.kaydet()
    with caplog.at_level("WARNING"):
        assert o.tur() is False
        assert o.tur() is False
    assert cagri.bayraklar == [0x80000003, 0x80000003], "başarısız çağrı yeniden denenmedi"
    assert sum("SHP-21" in r.getMessage() for r in caplog.records) == 1, "aynı hata her turda günlüğe yazıldı"
    cagri.donus = 1
    assert o.tur() is True


def test_cagri_ISTISNA_atarsa_cokmez():
    cagri, saat = _Cagri(hata=OSError("yok")), _Saat()
    o = _onleyici(cagri, saat)
    o.kaydet()
    assert o.tur() is False


def test_platform_cagrisi_YOKSA_sessiz_no_op():
    o = uo.UykuOnleyici(cagri=None, saat=_Saat())
    o.kaydet()
    assert o.tur() is True  # istenen durum kaydedilir, çağrı yok (Windows dışı)


def test_KRITIK_gercek_is_parcacigi_TUT_ve_BIRAK_AYNI_is_parcaciginda_durdurunca_birakir():
    """SetThreadExecutionState İŞ PARÇACIĞINA bağlıdır: tutan ve bırakan çağrı aynı (uzun ömürlü) iş parçacığında olmalı."""
    cagri = _Cagri()
    o = uo.UykuOnleyici(cagri=cagri, tur_s=0.02)
    try:
        o.surus_goruldu()
        bitis = time.monotonic() + DUZENEK_SN
        while not cagri.bayraklar and time.monotonic() < bitis:
            time.sleep(0.01)
        assert cagri.bayraklar[:1] == [0x80000003]
    finally:
        o.durdur()
    assert cagri.bayraklar[-1] == 0x80000000, "durdurulunca engel bırakılmadı"
    assert len(set(cagri.is_parcaciklari)) == 1 and cagri.is_parcaciklari[0] != threading.get_ident()
    o.surus_goruldu()  # durdurulmuş önleyici yeniden iş parçacığı AÇMAZ
    assert o._is is None or not o._is.is_alive()


def test_surus_goruldu_IS_PARCACIGINI_bir_kez_acar():
    cagri = _Cagri()
    o = uo.UykuOnleyici(cagri=cagri, tur_s=0.02)
    try:
        o.surus_goruldu()
        ilk = o._is
        o.surus_goruldu()
        assert o._is is ilk and ilk.is_alive() and ilk.daemon and ilk.name == "pemf-uyku-onleyici"
    finally:
        o.durdur()


def test_KRITIK_modul_surus_goruldu_ASLA_firlatmaz_gonderici_yolunda(monkeypatch):
    cagrilan = []

    class _Patlak:
        def surus_goruldu(self):
            cagrilan.append(1)
            raise RuntimeError("patlak")

    monkeypatch.setattr(uo, "onleyici", lambda: _Patlak())
    uo.surus_goruldu()  # HWSender yazım yolunda: istisna sürüşü durdurmamalı
    assert cagrilan == [1], "önleyici hiç çağrılmadı, hata yolu denenmedi"


def test_onleyici_TEK_ornek_platform_cagrisiyla():
    monkey = uo._onleyici
    try:
        uo._onleyici = None
        a = uo.onleyici()
        assert uo.onleyici() is a
        assert a._cagri is uo._win_cagri() or (a._cagri is None and sys.platform != "win32")
    finally:
        uo._onleyici = monkey


@pytest.mark.skipif(sys.platform != "win32", reason="P: Windows çekirdek çağrısı")
def test_GERCEK_SetThreadExecutionState_cagrilabilir():
    f = uo._win_cagri()
    assert f is not None
    # Bu iş parçacığının durumunu yalnız SIFIRLAR (ES_CONTINUOUS) — makineyi uyanık TUTMAZ; dönen önceki durum ≠ 0 (başarı).
    assert f(uo.BIRAK) != 0


def test_win_cagri_WINDOWS_DISINDA_None(monkeypatch):
    monkeypatch.setattr(uo.sys, "platform", "linux")
    assert uo._win_cagri() is None


@pytest.mark.parametrize(
    ("bosluk_ms", "beklenen"),
    [(9_999, False), (10_000, True), (90_000, True), (None, False), (True, False), ("90000", False), (0, False)],
)
def test_uyku_kesintisi_mi_ESIK_10_sn(bosluk_ms, beklenen):
    assert uo.uyku_kesintisi_mi(bosluk_ms) is beklenen


def test_KRITIK_bekci_RUN_yazimi_onleyiciye_bildirir_STOP_bildirmez(monkeypatch):
    goruldu: list[int] = []
    monkeypatch.setattr(uo, "surus_goruldu", lambda: goruldu.append(1))
    b = cb.CanlilikBekcisi()
    baglanti = object()
    b.yazildi(False, 1, baglanti)
    assert goruldu == []
    b.yazildi(True, 2, baglanti)
    b.yazildi(True, 3, baglanti)
    assert goruldu == [1, 1]


def test_KRITIK_kartin_watchdog_satiri_BOSLUGU_olcer_uyku_ayrimi_icin(monkeypatch):
    saat = _Saat(500.0)
    monkeypatch.setattr(cb, "_saat", saat)
    monkeypatch.setattr(uo, "surus_goruldu", lambda: None)
    b = cb.CanlilikBekcisi()
    baglanti = object()
    b.yazildi(True, 1, baglanti)
    saat.t += 90.0  # süreç / bilgisayar 90 sn uyudu; okuyucu kartın satırını uyanınca işler
    assert b.kart_watchdog(1) is True
    assert b.son_bosluk_s == pytest.approx(90.0)


def test_kart_watchdog_HIC_yazim_yokken_bosluk_0(monkeypatch):
    monkeypatch.setattr(cb, "_saat", _Saat(10.0))
    b = cb.CanlilikBekcisi()
    assert b.kart_watchdog(0) is True
    assert b.son_bosluk_s == 0.0


def test_surus_BITINCE_is_parcacigi_kendisi_birakir_durdur_ikinci_kez_BIRAK_cagirmaz():
    cagri, saat = _Cagri(), _Saat()
    o = uo.UykuOnleyici(cagri=cagri, saat=saat, tur_s=0.02)
    try:
        o.surus_goruldu()
        bitis = time.monotonic() + DUZENEK_SN
        while cagri.bayraklar != [0x80000003] and time.monotonic() < bitis:
            time.sleep(0.01)
        saat.t += uo.BIRAK_S + 1  # sürüş bitti (RUN yok)
        while cagri.bayraklar != [0x80000003, 0x80000000] and time.monotonic() < bitis:
            time.sleep(0.01)
    finally:
        o.durdur()
    assert cagri.bayraklar == [0x80000003, 0x80000000]


def test_durdur_IS_PARCACIGI_hic_acilmadiysa_sessiz():
    o = uo.UykuOnleyici(cagri=_Cagri())
    o.durdur()
    assert o._is is None
