# Author: mertaygn, cglrgrkn
"""R243 D:G6a2 — INC-D-53 (G6a-DG-3 · BLD-K) + INC-D-56 (R4a11-VG-1 · BLD-5): telefon bildirimi sunucu kolu.

KUSUR (53): seans sürerken kart kablosu çıkınca telefonda İKİ sesli Güvenlik bildirimi çalıyordu ("kilit kuruldu" + "seans durduruldu") —
birleştirme anahtarı (tür, metin) idi. KURAL: tek fiziksel olay = tek `kimlik`; ikinci ileti aynı bildirime SATIR eklenir (hiçbiri
kaybolmaz), aynı metnin yinelenmesi yalnız `tekrar` sayacını artırır; ayrı olay ayrı bildirim; zil satırları ayrı kalır.
KUSUR (56): "Seansa 2 dk kaldı" durumu seansın ilk bitişine yapışıktı → uzatılan seans yeni bitişinden önce haber vermiyor, 2 dk ile
başlayıp uzatılan seans hiç vermiyordu. KURAL (geç gelen veri): bitiş değişince durum baştan kurulur.
Aparat: GERÇEK `HeadlessCore` → olay veriyolu → `_handle_backend_event` → `_bildir` (Y45 düzeneği); sahte yalnız WS yakalayıcı ve saat.
"""

from __future__ import annotations

import copy
import threading
import time
from types import SimpleNamespace

import pytest
from test_Y45_seanssiz_kopma_watchdog_CALISIRKEN_mandal_kurar import _B, _sur, _watchdog_satiri
from test_Y45_seanssiz_kopma_watchdog_CALISIRKEN_mandal_kurar import ortam as y45  # noqa: F401 — fikstür


@pytest.fixture
def o(y45, monkeypatch):  # noqa: F811
    """Y45 düzeneği + bildirim zinciri gerçek; ACİL DURDUR iş parçacığı yalnız kaydedilir (STOP yolu Y45 testlerinin konusu)."""
    api, ls = y45.api, y45.ls
    yayin: list = []
    saat = {"t": 5000.0}
    durdurma: list = []
    monkeypatch.setattr(ls, "_ws_broadcast_sync", lambda m, **k: yayin.append(copy.deepcopy(m)))
    monkeypatch.setattr(api, "_push_notification", ls._push_notification)
    monkeypatch.setattr(ls, "_bildirim_saati", lambda: saat["t"])
    monkeypatch.setattr(api, "_emergency_stop_async", lambda **k: durdurma.append(k.get("reason")))
    with ls._live_state_lock:
        once_n = copy.deepcopy(ls._live_state["notifications"])
        ls._live_state["notifications"].clear()
    ls._son_bildirim.clear()
    ls._cihaz_son.clear()
    with api._session_lock:
        once_s = dict(api._active_session)
    try:
        yield SimpleNamespace(**vars(y45), yayin=yayin, saat=saat, durdurma=durdurma)
    finally:
        with ls._live_state_lock:
            ls._live_state["notifications"][:] = once_n
        ls._son_bildirim.clear()
        ls._cihaz_son.clear()
        with api._session_lock:
            api._active_session.clear()
            api._active_session.update(once_s)


def _seans_ac(o, **ek) -> None:
    with o.api._session_lock:
        o.api._active_session.update({"is_active": True, "session_id": "s53", "coil_ids": [_B], **ek})


def _telefon(o):
    return [m["data"] for m in o.yayin if m.get("type") == "cihaz_bildirimi"]


def _zil(o):
    return [m["data"]["message"] for m in o.yayin if m.get("type") == "notification"]


def _t(anahtar, dil="tr", **k):
    from utils import ceviri

    return ceviri.t(anahtar, dil=dil, **k)


def _tek_bildirim(o, *anahtarlar, **k) -> None:
    c = _telefon(o)
    assert [x["tur"] for x in c] == ["BLD-3"] * len(anahtarlar), c
    assert len({x["kimlik"] for x in c}) == 1, (
        f"tek olay telefonda {len({x['kimlik'] for x in c})} ayrı bildirim açtı: {c}"
    )
    for dil in ("tr", "en"):
        assert c[-1]["mesajlar"][dil].split("\n") == [_t(a, dil, **k) for a in anahtarlar], (
            "bir ileti kayboldu / sıra bozuldu"
        )
    assert {x["tekrar"] for x in c} == {1}, "farklı iletiler tekrar sayacını artırmaz"


def test_KRITIK_INCD53_kablo_cikinca_kilit_ve_seans_iletisi_TEK_telefon_bildirimi(o):
    _sur(o)
    _seans_ac(o)
    o.core._set_stm_connected(False)
    _tek_bildirim(o, "bildirim.mandalStmKopma", "bildirim.stmKoptuSeansDurdu")
    assert _zil(o) == [_t("bildirim.mandalStmKopma"), _t("bildirim.stmKoptuSeansDurdu")], "zil iki satır kalır"
    assert o.durdurma == ["stm_disconnected"], "ACİL DURDUR yine tetiklenir"


def test_KRITIK_INCD53_kart_gozetimi_seansli_TEK_telefon_bildirimi(o):
    _sur(o)
    _seans_ac(o)
    o.core._handle_stm_line(_watchdog_satiri(), None)
    _tek_bildirim(o, "bildirim.mandalStmWatchdog", "bildirim.stmWatchdogSeansDurdu")
    assert o.durdurma, "ACİL DURDUR yine tetiklenir"


def test_INCD53_uyku_abonesi_kart_gozetimiyle_AYNI_bildirime_yazar(o):
    o.api._y45_mandal_sonrasi("stm_watchdog_timeout")
    o.api._uyku_cihaz_bildirimi(SimpleNamespace(data={"dakika": 7}))
    c = _telefon(o)
    assert len({x["kimlik"] for x in c}) == 1 and "7. dakikada" in c[-1]["mesajlar"]["tr"].split("\n")[1], c


def test_KRITIK_INCD77_iki_satirli_olay_IKI_kez_olunca_sayac_iki_der_satir_sayisi_DEGIL(o):
    """INC-D-77 (7) DG-5: gevşek kablo — kart 60 sn içinde iki kez kopar, her kopma iki satır yollar → "2 kez" (3 değil)."""
    kopma = o.ls.cihaz_meta("BLD-3", olay="stm_disconnected")
    for tr in ("a", "b", "a", "b", "a"):
        o.ls.cihaz_bildirimi_yayinla(kopma, {"tr": tr, "en": tr.upper()}, "error")
    c = _telefon(o)
    assert [x["tekrar"] for x in c] == [1, 1, 2, 2, 3]
    assert len({x["kimlik"] for x in c}) == 1 and c[-1]["mesajlar"] == {"tr": "a\nb", "en": "A\nB"}


def test_INCD53_ayni_olay_YENIDEN_sayac_artar_ayri_olay_ve_60_sn_sonrasi_AYRI_bildirim(o):
    ls = o.ls
    kopma = ls.cihaz_meta("BLD-3", olay="stm_disconnected")
    for tr in ("a", "b", "a"):
        ls.cihaz_bildirimi_yayinla(kopma, {"tr": tr, "en": tr.upper()}, "error")
    c = _telefon(o)
    assert [(x["mesajlar"]["tr"], x["mesajlar"]["en"], x["tekrar"]) for x in c] == [
        ("a", "A", 1),
        ("a\nb", "A\nB", 1),
        ("a\nb", "A\nB", 2),
    ]
    ls.cihaz_bildirimi_yayinla(ls.cihaz_meta("BLD-3", olay="stm_watchdog_timeout"), {"tr": "a"}, "error")
    ls.cihaz_bildirimi_yayinla(ls.cihaz_meta("BLD-1", olay="stm_disconnected"), {"tr": "a"}, "error")
    o.saat["t"] += 60.0
    ls.cihaz_bildirimi_yayinla(kopma, {"tr": "b"}, "error")
    c = _telefon(o)[2:]
    assert len({x["kimlik"] for x in c}) == 4, "ayrı olay / ayrı tür / 60 sn sonrası YENİ bildirimdir"
    assert c[-1]["mesajlar"]["tr"] == "b" and c[-1]["tekrar"] == 1, "eski olayın satırları yeni bildirime TAŞINMAZ"


@pytest.mark.parametrize("seansli", [True, False])
def test_KRITIK_INCD53_BLD7_kabin_sensoru_telemetri_olayindan_telefona_YALNIZ_seansta(o, seansli):
    """G6a-5: koşul metinle değil OLAYLA ölçülür (sensör düştü → geri geldi)."""
    if seansli:
        _seans_ac(o)
    for veri in ({"alan_kayip": True}, {"magnetic_field": 1.0}):
        o.api._handle_backend_event(SimpleNamespace(event_type="hardware.stm.telemetry", data={"coil_id": _B, **veri}))
    assert _zil(o) == [_t("bildirim.mlxDustu", coil=_B), _t("bildirim.mlxGeriGeldi", coil=_B)], "zil her durumda yazar"
    assert [x["tur"] for x in _telefon(o)] == (["BLD-7", "BLD-7"] if seansli else [])


@pytest.fixture
def saat(monkeypatch):
    s = {"t": 1000.0}
    ana, asil = threading.get_ident(), time.monotonic
    monkeypatch.setattr(time, "monotonic", lambda: s["t"] if threading.get_ident() == ana else asil())
    return s


def _iki_dk(o) -> int:
    return sum(1 for x in _telefon(o) if x["tur"] == "BLD-5")


def test_KRITIK_INCD56_uzatilan_seans_YENI_bitisinden_2_dk_once_yeniden_haber_verir(o, saat):
    o.api._iki_dakika_durumu.clear()
    s = {"session_id": "u1", "duration_minutes": 20, "start_mono": 1000.0}
    o.api._iki_dakika_denetle(s)
    saat["t"] = 1000.0 + 18 * 60 + 1
    o.api._iki_dakika_denetle(s)
    assert _iki_dk(o) == 1
    s["bitis_mono"] = saat["t"] + 600  # `parametre_guncelle`: kalan süre 10 dk yapıldı
    o.api._iki_dakika_denetle(s)
    saat["t"] += 300
    o.api._iki_dakika_denetle(s)
    assert _iki_dk(o) == 1, "yeni bitişe 5 dk var"
    o.saat["t"] += 480  # telefonun 60 sn birleştirme penceresi geçti
    saat["t"] += 181
    o.api._iki_dakika_denetle(s)
    # 60 sn'lik tekrar birleştirmesi GEÇTİKTEN sonraki bekçi turu da susmalı (birleştirme, kayıtsız durumu gizlerdi)
    o.saat["t"] += 61
    saat["t"] += 61
    o.api._iki_dakika_denetle(s)
    assert _iki_dk(o) == 2, "uzatılan seans yeni bitişinden 2 dk önce BİR kez haber verir"


def test_KRITIK_INCD56_kisa_baslayip_uzatilan_haber_verir_KISALTILAN_yanlis_sure_soylemez(o, saat):
    o.api._iki_dakika_durumu.clear()
    kisa = {"session_id": "u2", "duration_minutes": 2, "start_mono": 1000.0}
    o.api._iki_dakika_denetle(kisa)
    kisa["bitis_mono"] = 1000.0 + 900
    o.api._iki_dakika_denetle(kisa)
    saat["t"] = 1000.0 + 781
    o.api._iki_dakika_denetle(kisa)
    assert _iki_dk(o) == 1, "2 dk ile başlayıp 15 dk'ya uzatılan seans haber verir"
    uzun = {"session_id": "u3", "duration_minutes": 20, "start_mono": saat["t"]}
    o.api._iki_dakika_denetle(uzun)
    uzun["bitis_mono"] = saat["t"] + 60  # kalan süre 1 dk'ya indirildi → "2 dk kaldı" yanlış olurdu
    o.saat["t"] += 120
    o.api._iki_dakika_denetle(uzun)
    o.api._iki_dakika_denetle(uzun)
    assert _iki_dk(o) == 1
