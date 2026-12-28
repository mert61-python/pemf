# -*- coding: utf-8 -*-
"""DY-2 (R243 D:G2a; istem 135 DY1 olay 3 / 4 / 10 / 12, DY2 kablo 8/8 · uyku 9/9 · ölü-adam 7) — ACİL DURDUR'la kesilen seansın
NEDENİ kayıtta.

ÖLÇÜLEN KUSUR: operatörün ACİL DURDUR'u, kart kablosunun çıkması ve kartın canlılık zaman aşımı (uyku / donma / yük) hepsi geçmişte
yalın "Acil Durduruldu"; `durdurma_nedeni` yalnız AI Pro'da yazılıyordu, neden yalnız günlükte. İSTENEN (SURUM-243 DY-2): elle seansta
da neden yazılsın; geçmiş / detay / CSV / PDF "Acil Durduruldu (kart bağlantısı koptu)" · "(kart güvenlik zaman aşımı)" · "(operatör)".
Listede olmayan kaynak (komut reddi, ESP alarmı) ve olağan bitiş neden YAZMAZ.

GERÇEK zincir (D1.03 düzeni, `test_stm_red_ve_watchdog_seansi_DURDURUR` aparatı): taze EventBus + `_handle_backend_event` →
`estop-…` iş parçacığı → `_emergency_stop_all` → `_finalize_session_db` → tmp tedavi DB'si; okuma `get_session_history` /
`get_session_full_details` / CSV ucu.
"""

from __future__ import annotations

import csv
import io

import pytest

from pemf_testkit import kok
from pemf_testkit.ortak.stm_red_ve_watchdog_seansi_DURDURUR import _aktif_seans_kur, _estop_bekle, ortam  # noqa: F401

ETIKET = {
    ("kart_zaman_asimi", "tr"): "Acil Durduruldu (kart güvenlik zaman aşımı)",
    ("kart_zaman_asimi", "en"): "Emergency Stopped (board safety timeout)",
    ("kart_koptu", "tr"): "Acil Durduruldu (kart bağlantısı koptu)",
    ("kart_koptu", "en"): "Emergency Stopped (board connection lost)",
    ("operator_acil", "tr"): "Acil Durduruldu (operatör)",
    ("operator_acil", "en"): "Emergency Stopped (operator)",
}


@pytest.fixture(autouse=True)
def _mandal_temiz():
    from pemf_backend.device import estop_mandali

    estop_mandali.sifirla("test-izolasyon")
    yield
    estop_mandali.sifirla("test-izolasyon")


def _kuyruk_bosalsin():
    """Yükte `_emergency_stop_all` kapanışı `DURDURMA_KAYIT_BEKLEME_SN` içinde bitmeyebilir (YUK-KIRMIZISI 22-12 17:5x) — okumadan önce kayıt
    kuyruğu boşalır (davranış değil, okuma sırası)."""
    from pemf_backend.common import dongu_disi_yazim

    assert dongu_disi_yazim.bosalt(30), "kayıt kuyruğu 30 sn'de boşalmadı"


def _kart_watchdog(api):
    import pemf_backend.event_bus as eb

    assert eb.publish("hardware.stm.watchdog_timeout", {"message": "Watchdog Timeout"}) is True
    assert _estop_bekle()


def _kart_koptu(api):
    import pemf_backend.event_bus as eb

    assert eb.publish("hardware.stm.disconnected", {"message": "port gitti"}) is True
    assert _estop_bekle()


def _operator(api):
    api._emergency_stop_all("manual")


@pytest.mark.parametrize(
    ("tetik", "kod"),
    [(_kart_watchdog, "kart_zaman_asimi"), (_kart_koptu, "kart_koptu"), (_operator, "operator_acil")],
    ids=["kart_watchdog", "kart_koptu", "operator"],
)
def test_KRITIK_DY2_acil_durdurma_nedeni_LISTE_DETAY_ve_CSV_iki_dilde(ortam, tetik, kod):  # noqa: F811
    from fastapi.testclient import TestClient
    from pemf_backend.api import history_router as hr
    from pemf_backend.database.treatment_history_db import SEANS_DURUMU_ACIL_DURDURMA

    api, db, hw, _b = ortam
    sid = _aktif_seans_kur(api, db, [1])
    tetik(api)
    _kuyruk_bosalsin()
    with api._session_lock:
        assert api._active_session.get("is_active") is False
    satir = {s["id"]: s for s in db.get_session_history()}[sid]
    assert satir["session_status"] == SEANS_DURUMU_ACIL_DURDURMA
    assert satir["durdurma_nedeni"] == kod, f"kesinti nedeni kayda yazılmadı: {satir.get('durdurma_nedeni')!r}"
    assert hr.get_session_full_details(sid, db=db)["session"]["durdurma_nedeni"] == kod
    api.app.dependency_overrides[hr.get_db] = lambda: db
    try:
        c = TestClient(api.app, client=("127.0.0.1", 53227))
        for dil in ("tr", "en"):
            r = c.get("/api/history/export_csv", headers={"X-PEMF-Dil": dil})
            assert r.status_code == 200, r.text[:200]
            tablo = list(csv.reader(io.StringIO(r.content.decode("utf-8-sig"))))
            sutun = tablo[0].index("Durum" if dil == "tr" else "Status")
            satirlar = {s[0]: s for s in tablo[1:]}
            assert satirlar[str(sid)][sutun] == ETIKET[(kod, dil)], (dil, satirlar[str(sid)])
    finally:
        api.app.dependency_overrides.pop(hr.get_db, None)


@pytest.mark.parametrize("kaynak", ["bilinmeyen_kaynak", "esp_alarm_8_overtemp"])  # BG67: kart reddi artık nedenli
def test_KARSIT_DY2_listede_olmayan_kaynak_neden_YAZMAZ_etiket_AYNEN(ortam, kaynak):  # noqa: F811
    from pemf_backend.session.seans_durum import durum_etiketi

    api, db, hw, _b = ortam
    sid = _aktif_seans_kur(api, db, [1])
    api._emergency_stop_all(kaynak)
    _kuyruk_bosalsin()
    satir = {s["id"]: s for s in db.get_session_history()}[sid]
    assert satir["durdurma_nedeni"] is None
    assert durum_etiketi(satir["session_status"], satir["durdurma_nedeni"]) == "Acil Durduruldu"


def test_KARSIT_DY2_olagan_bitis_neden_YAZMAZ(ortam):  # noqa: F811
    api, db, hw, _b = ortam
    sid = _aktif_seans_kur(api, db, [1])
    api._finalize_session_db(sid, None, coil_ids=[1], reason="auto")
    satir = {s["id"]: s for s in db.get_session_history()}[sid]
    assert satir["session_status"] == "completed" and satir["durdurma_nedeni"] is None


@pytest.mark.parametrize(
    ("sebep", "kod"),
    [
        ("acil-durdurma:manual", "operator_acil"),
        ("acil-durdurma:stm_disconnected", "kart_koptu"),
        ("acil-durdurma:stm_watchdog_timeout", "kart_zaman_asimi"),
        ("acil-durdurma:stm_komut_reddi", "kart_reddetti"),  # BG67
        ("acil-durdurma:cikista_durdurma", "cikista"),  # BG91
        ("acil-durdurma:uygulama_kapanisi", "cikista"),
        ("acil-durdurma:", None),
        ("manual", None),
        ("kapanis:manual", None),
        ("", None),
        (None, None),
    ],
)
def test_DY2_neden_eslemesi(sebep, kod):
    from pemf_backend.api import api_server as api

    assert api._acil_durdurma_nedeni(sebep) == kod


def test_DY2_kod_kumesi_arayuz_ve_sunucu_eslemesinde_AYNI():
    """Sunucunun yazdığı her kod hem PDF / CSV eşlemesinde hem arayüz eşlemesinde (yoksa "Acil Durduruldu" yalın kalır)."""

    from pemf_backend.api import api_server as api
    from pemf_backend.session.seans_durum import DURDURMA_NEDENLERI

    ts = (kok() / "frontend/ui/src/utils/seansDegerEtiketi.ts").read_text(encoding="utf-8")
    for kod in api.ACIL_DURDURMA_NEDENLERI.values():
        assert DURDURMA_NEDENLERI[kod] == f"seans.durdurmaNedeni.{kod}"
        # BG67 / BG91: arayüz eşi DS3'te (frontend/ui DS2'ye kapalı) — bağı `test_i18n_anahtar_K3.py` ARAYUZ_KALANI tutar.
        if kod not in {"kart_reddetti", "cikista"}:
            assert f'{kod}: "seans.durdurmaNedeni.{kod}"' in ts, f"arayüz eşlemesinde yok: {kod}"
