# Author: mertaygn, cglrgrkn
"""R243 D:G6b — INC-D-77 (1) (Y721 · DG-1 / TD-1 / GUV-1): seans sürerken kart kablosu çıkınca telefonda TEK Güvenlik bildirimi.

KUSUR: kopma `_emergency_stop_async` ile ACİL DURDUR'u tetikler; kablo çıkık olduğu için STOP porta yazılamaz ve `_emergency_stop_all`
teyitsizliği ayrı türle (BLD-1) ayrı kimlikte yayınlardı → kimse düğmeye basmamışken telefon İKİNCİ kez sesli çalıyordu. INC-D-53'ün
testi bunu görmedi: ACİL DURDUR iş parçacığını kaydediciyle değiştiriyordu.
KURAL: kopmanın teyitsizliği AYNI olaya (BLD-3 · "stm_disconnected") SATIR olarak eklenir — bilgi SUSTURULMAZ, zil satırları ayrı kalır.
Başka nedenle gelen ACİL DURDUR'un teyitsizliği (düğme, kart gözetimi …) BLD-1 olarak AYRI bildirimdir.
GERÇEK: çekirdek → olay veriyolu → `_handle_backend_event` → `_emergency_stop_async` → `_emergency_stop_all`; port yazım izi gerçek
çekirdeğin (gönderici yok = port kapalı). Sahte yalnız MQTT, WS yakalayıcı ve saat.
"""

from __future__ import annotations

import threading
import time

import pytest

from pemf_testkit.ortak.INCD52_TEYITSIZ_durdurma_yanlis_guvence_VERMEZ import KOLLAR, _cihaz
from pemf_testkit.ortak.INCD52_TEYITSIZ_durdurma_yanlis_guvence_VERMEZ import ortam as ortam52  # noqa: F401 — fikstür
from pemf_testkit.ortak.INCD53_56_ayni_olay_telefonda_TEK_bildirim_ve_iki_dakika_yeni_bitis import (
    _seans_ac,
    _t,
    _telefon,
    _zil,
)
from pemf_testkit.ortak.INCD53_56_ayni_olay_telefonda_TEK_bildirim_ve_iki_dakika_yeni_bitis import (
    o as o53,  # noqa: F401 — fikstür
)
from pemf_testkit.ortak.Y45_seanssiz_kopma_watchdog_CALISIRKEN_mandal_kurar import _sur
from pemf_testkit.ortak.Y45_seanssiz_kopma_watchdog_CALISIRKEN_mandal_kurar import ortam as y45  # noqa: F401 — fikstür


@pytest.fixture
def gercek_async(y45):  # noqa: F811
    """`o53` ACİL DURDUR iş parçacığını kaydediciyle değiştirmeden ÖNCE asıl işlev (fikstür sırası: `o`)."""
    return y45.api._emergency_stop_async


@pytest.fixture
def o(y45, gercek_async, o53, monkeypatch):  # noqa: F811
    """INC-D-53 düzeneği + GERÇEK ACİL DURDUR iş parçacığı; `bekle()` onun bitmesini bekler."""
    api, isler = o53.api, []
    y45_mandal = o53.mandal.mandalla
    monkeypatch.setattr(
        o53.mandal, "mandalla", lambda neden="", **_k: y45_mandal(neden)
    )  # aparatın imzası `bosta_kapanis` almaz

    def _async(**k):
        isler.append(k["reason"])
        gercek_async(**k)

    monkeypatch.setattr(api, "_emergency_stop_async", _async)
    for ad in ("hw_yazim_isareti", "hw_stop_yazildi_bekle", "hw_stop_sirasi_yazildi_bekle", "hw_stop_yaniti_bekle"):
        setattr(o53.hc.core, ad, getattr(o53.core, ad))

    def bekle():
        son = time.monotonic() + 20
        while any(t.name == f"estop-{isler[-1]}"[:24] for t in threading.enumerate()):
            assert time.monotonic() < son, "aparat: ACİL DURDUR bitmedi"
            time.sleep(0.01)
        return isler

    o53.bekle = bekle
    return o53


def test_KRITIK_INCD77_kablo_cikinca_ACIL_DURDUR_teyitsizligi_AYNI_telefon_bildirimine_satir_olur(o):
    _sur(o)
    _seans_ac(o)
    o.core._set_stm_connected(False)
    assert o.bekle() == ["stm_disconnected"], "ACİL DURDUR yine tetiklenir"
    c = _telefon(o)
    assert len({x["kimlik"] for x in c}) == 1, f"tek kopma telefonda birden çok bildirim açtı: {c}"
    assert {(x["tur"], x["kanal"], x["duzey"]) for x in c} == {("BLD-3", "guvenlik", "error")}
    anahtarlar = ("bildirim.mandalStmKopma", "bildirim.stmKoptuSeansDurdu", "bildirim.acilDurdurTeyitsiz")
    for dil in ("tr", "en"):
        satirlar = c[-1]["mesajlar"][dil].split("\n")
        assert sorted(satirlar) == sorted(_t(a, dil) for a in anahtarlar), "bir ileti kayboldu"
    assert sorted(_zil(o)) == sorted(_t(a) for a in anahtarlar), "zilde üç satır ayrı kalır"


@pytest.mark.parametrize("neden", ["manual", "stm_watchdog_timeout"])
def test_KRITIK_INCD77_baska_nedenle_ACIL_DURDUR_teyitsizligi_AYRI_BLD1(o, neden):
    _sur(o)
    o.core._set_stm_connected(False)  # seans yok → yalnız mandal bildirimi
    o.api._emergency_stop_all(neden)
    c = _telefon(o)
    assert [x["tur"] for x in c] == ["BLD-3", "BLD-1"] and len({x["kimlik"] for x in c}) == 2, c
    assert c[1]["mesajlar"]["tr"] == _t("bildirim.acilDurdurTeyitsiz")


@pytest.mark.parametrize(("kol", "metin"), KOLLAR)
def test_KRITIK_INCD77_kopma_nedeniyle_teyitsizligin_UC_kolu_da_kopma_bildirimine_yazar(ortam52, kol, metin):  # noqa: F811
    """Kart araya geri bağlanıp STOP'u reddederse / yanıtlamazsa da aynı olaydır."""
    ortam52.donanim(**kol)
    assert ortam52.a._emergency_stop_all("stm_disconnected")["confirmed"] is False
    ortam52.a._y45_mandal_sonrasi("stm_disconnected")
    c = _cihaz(ortam52)
    assert [x["tur"] for x in c] == ["BLD-3", "BLD-3"] and len({x["kimlik"] for x in c}) == 1, c
    assert c[0]["mesajlar"]["tr"] == metin and c[1]["mesajlar"]["tr"].split("\n")[0] == metin
