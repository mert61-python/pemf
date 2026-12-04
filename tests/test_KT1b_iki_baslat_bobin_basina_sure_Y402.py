# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""KT1b (istem 89 · Y402) — Kontrol'de İKİ Başlat ve bobin başına SÜRE.

SAHİP (04-12 10:3x): "bobin kartındaki süre başlatta neden uygulanmıyor, uygulansın. 2 tane başlat olsun: biri toplu başlat —
üstteki frekans / duty / faz / süreye göre toplu uygulama; 2. başlat alttaki bobin kartlarında yazan değerlere göre aynı anda
7'sini başlatma olsun; ikisini isimle de ayır". Y399 madde 2 ("süre alanı uygulanmaz") GEÇERSİZ.

ÖLÇÜLEN KÖK NEDEN: `/session/start` bobin satırında süre alanı YOKTU; `_start_stm_coils` her bobini SEANSIN tek süresiyle
(`update_coil(..., payload.duration_minutes)`) sürüyordu → kart süresi hiçbir katmanda uygulanmıyordu.

TASARIM (kart zamanlayıcısı yok — firmware süresi keep-alive'la tazelenir, `main.c` notu): bobin başına süre HOST'ta uygulanır.
`HardwareController` zaten bobin başına son tarih tutar (`_coil_deadline`); `update_coil`'e bobinin KENDİ süresi verilir. Keep-alive
(`_tick`, 2 Hz) süresi dolan bobini durumda kapatır ve ötekilerle AYNI pakette duty 0 gönderir (ölü-adam sürüşü kesintisiz);
koşu kaydı süre kapağı kancasıyla o anda kapanır. Seans süresi = en uzun bobin (süre bekçisi seansı onda bitirir). Durdur /
ACİL DURDUR yolları DEĞİŞMEDİ: hepsini anında keser.

Kapı: GERÇEK `/api/session/start` + GERÇEK `HardwareController` (kayıtçı kuyruk, firmware aynasıyla paket çözümü; keep-alive
iş parçacığı durdurulmuş, `_tick` sahte saatle elle) + tmp tedavi DB'si. Sahte yalnız MQTT yayını ve saat.
"""

from __future__ import annotations

import json
import time
import types

import pytest
from topoloji import TUM_STM

_BOBINLER = sorted(TUM_STM)
_FREKANS = [76.0, 100.0, 107.0, 147.0, 63.0, 88.0, 121.0]
_DUTY = [20.0, 25.0, 30.0, 35.0, 40.0, 45.0, 50.0]  # ≤ %50 (çift yönlü tavan, Y221 · Y20)
_FAZ = [0.0, 45.0, 90.0, 135.0, 180.0, 225.0, 300.0]


@pytest.fixture
def ortam(monkeypatch, tmp_path):
    import database.treatment_history_db as thdb
    from controllers import hardware_controller as hcm
    from database.treatment_history_db import TreatmentHistoryDB
    from fastapi.testclient import TestClient
    from kayitci_donanim import gercek_hc
    from servers import api_server as api
    from servers import coil_run_tracker, history_router

    db = TreatmentHistoryDB(tmp_path)
    monkeypatch.setattr(api, "_get_treatment_db", lambda: db)
    monkeypatch.setattr(coil_run_tracker, "_treatment_db_getter", lambda: db)
    monkeypatch.setattr(thdb, "get_treatment_db", lambda *_a, **_k: db)
    api.app.dependency_overrides[history_router.get_db] = lambda: db
    yayinlar: list = []
    monkeypatch.setattr(api, "_mqtt_publish", lambda topic, payload: yayinlar.append((topic, dict(payload))) or True)
    monkeypatch.setattr(api, "_broker_reachable", lambda timeout=0.3: False)
    # Sahte saat YALNIZ HardwareController modülünde (bobin son tarihleri + keep-alive turu).
    saat = [10_000.0]
    monkeypatch.setattr(hcm, "time", types.SimpleNamespace(monotonic=lambda: saat[0], sleep=time.sleep, time=time.time))
    with api._session_lock:
        eski = dict(api._active_session)
        api._active_session.clear()
    with gercek_hc() as hc:
        monkeypatch.setattr(api.state, "hardware", hc)
        monkeypatch.setattr(api.state, "core", hc.core)
        c = TestClient(api.app, raise_server_exceptions=False)
        try:
            yield types.SimpleNamespace(api=api, hc=hc, db=db, c=c, yayinlar=yayinlar, saat=saat)
        finally:
            c.post("/api/session/stop")
            hc.stop_all_coils()
            api.app.dependency_overrides.pop(history_router.get_db, None)
            with api._session_lock:
                api._active_session.clear()
                api._active_session.update(eski)


def _govde(bobinler, satirlar=None, **ek):
    g = {
        "mode": "Manuel", "frequency": 100, "duty": 25, "phase": 0, "duration_minutes": 20,
        "coil_ids": bobinler, "patient_name": "Pamuk",
    }  # fmt: skip
    if satirlar is not None:
        g["bobin_parametreleri"] = satirlar
    g.update(ek)
    return g


def _satirlar(sureler: dict) -> list:
    """bobin → süre (dk): her bobin KENDİ f / duty / faz / süresiyle."""
    return [
        {
            "coil_id": b,
            "frequency": _FREKANS[b - 1],
            "duty": _DUTY[b - 1],
            "phase": _FAZ[b - 1],
            "duration_minutes": dk,
        }  # fmt: skip
        for b, dk in sureler.items()
    ]


def _paketler(hc) -> list:
    return hc.core._hw_send_queue.paketler


def _parametreler(db, sid: int) -> dict:
    return (db.get_session_details(sid) or {}).get("parameters") or {}


def _seans_kimligi(o, bekle_s: float = 3.0):
    t_son = time.monotonic() + bekle_s
    while time.monotonic() < t_son:
        sid = o.api._active_session.get("db_session_id")
        if sid:
            return sid
        time.sleep(0.02)
    raise AssertionError("seans DB satırı açılmadı")


# ── KRİTİK: 3 bobin 1 / 2 / 3 dk → her biri KENDİ anında durur, ötekiler sürer ───────────────────────────────────────────


def test_KRITIK_bobin_basina_sure_her_bobin_KENDI_aninda_durur_otekiler_surer(ortam):
    from kayitci_donanim import paket_coz

    o = ortam
    b1, b2, b3 = _BOBINLER[:3]
    once = len(_paketler(o.hc))
    r = o.c.post(
        "/api/session/start", json=_govde([b1, b2, b3], _satirlar({b1: 1, b2: 2, b3: 3}), baslatma_turu="bobin")
    )
    assert r.status_code == 200 and r.json().get("status") == "success", r.text[:300]
    yeni = _paketler(o.hc)[once:]
    assert len(yeni) == 1, f"başlatma {len(yeni)} paketle gitti — 'aynı anda' TEK paket olmalı"
    duty, _faz, _frek, sure, _ref, _kip = paket_coz(yeni[0])
    assert [sure[b - 1] for b in (b1, b2, b3)] == [1, 2, 3], (
        f"pakette bobin süreleri {sure[:3]} — kart süresi (1 / 2 / 3 dk) uygulanmadı (seansın tek süresiyle sürüldüyse sahip "
        "bildirimi aynen budur)"
    )
    for b, dk in ((b1, 1), (b2, 2), (b3, 3)):
        assert o.hc._coil_deadline[b] == pytest.approx(o.saat[0] + dk * 60), f"bobin {b} son tarihi kendi süresi değil"
    assert o.api._active_session["duration_minutes"] == 3, "seans süresi en uzun bobinin süresi (3 dk) olmalı"

    def _calisanlar():
        return [b for b in (b1, b2, b3) if o.hc.coils_state[b]["is_running"]]

    o.saat[0] += 30
    o.hc._tick()
    assert _calisanlar() == [b1, b2, b3]
    o.saat[0] += 31  # 61. sn: bobin 1 doldu
    once = len(_paketler(o.hc))
    o.hc._tick()
    assert _calisanlar() == [b2, b3], "bobin 1 kendi süresinde durmadı ya da ötekiler de durdu"
    son = paket_coz(_paketler(o.hc)[-1])
    assert len(_paketler(o.hc)) > once and son[0][b1 - 1] == 0.0 and son[0][b2 - 1] > 0 and son[0][b3 - 1] > 0, (
        "süresi dolan bobin pakette kapatılmalı, ötekiler AYNI pakette sürmeli (ölü-adam sürüşü kesintisiz)"
    )
    o.saat[0] += 60  # 121. sn
    o.hc._tick()
    assert _calisanlar() == [b3]
    o.saat[0] += 60  # 181. sn
    o.hc._tick()
    assert _calisanlar() == []


def test_KRITIK_suresi_dolan_bobinin_kosu_kaydi_O_ANDA_kapanir_otekiler_acik(ortam):
    o = ortam
    b1, b2 = _BOBINLER[:2]
    r = o.c.post("/api/session/start", json=_govde([b1, b2], _satirlar({b1: 1, b2: 3}), baslatma_turu="bobin"))
    assert r.status_code == 200, r.text[:300]
    t_son = time.monotonic() + 3
    while time.monotonic() < t_son and len(o.api._active_coil_runs) < 2:
        time.sleep(0.02)
    o.saat[0] += 61
    o.hc._tick()
    t_son = time.monotonic() + 3
    while time.monotonic() < t_son and b1 in o.api._active_coil_runs:
        time.sleep(0.02)
    assert b1 not in o.api._active_coil_runs, "bobin 1 süresi doldu ama koşu kaydı açık (kayıt = uygulanan değil)"
    assert b2 in o.api._active_coil_runs, "süresi dolmayan bobinin koşu kaydı kapandı"


def test_KRITIK_Durdur_bobin_basina_surede_de_HEPSINI_aninda_keser(ortam):
    o = ortam
    r = o.c.post(
        "/api/session/start", json=_govde(_BOBINLER, _satirlar(dict.fromkeys(_BOBINLER, 3)), baslatma_turu="bobin")
    )
    assert r.status_code == 200, r.text[:300]
    once = len(_paketler(o.hc))
    s = o.c.post("/api/session/stop")
    assert s.status_code == 200, s.text[:300]
    assert all(not o.hc.coils_state[b]["is_running"] for b in _BOBINLER), "Durdur bobin başına sürede bekletildi"
    assert len(_paketler(o.hc)) > once, "Durdur paketi gitmedi"


# ── Toplu Başlat: üst satır (süre dahil) ───────────────────────────────────────────────────────────────────────────────


def test_KRITIK_toplu_baslat_hepsi_UST_SATIR_suresiyle_tek_paket(ortam):
    from kayitci_donanim import paket_coz

    o = ortam
    once = len(_paketler(o.hc))
    r = o.c.post("/api/session/start", json=_govde(_BOBINLER, None, duration_minutes=4, baslatma_turu="toplu"))
    assert r.status_code == 200, r.text[:300]
    yeni = _paketler(o.hc)[once:]
    assert len(yeni) == 1
    duty, faz, frek, sure, *_ = paket_coz(yeni[0])
    assert set(sure) == {4} and set(frek) == {100.0} and set(faz) == {0.0}
    assert o.api._active_session["duration_minutes"] == 4
    assert o.api._active_session["baslatma_turu"] == "toplu"


def test_KARSIT_sure_verilmeyen_bobin_ISTENEN_seans_suresini_alir_seans_en_uzun(ortam):
    """Bobin 1 kendi süresi 30, bobin 2 süresiz satır → bobin 2 İSTEĞİN süresi (20), seans 30 (hesaplanan değil, istenen)."""
    from kayitci_donanim import paket_coz

    o = ortam
    b1, b2 = _BOBINLER[:2]
    once = len(_paketler(o.hc))
    satir2 = {"coil_id": b2, "frequency": 147, "duty": 40, "phase": 120}
    r = o.c.post("/api/session/start", json=_govde([b1, b2], _satirlar({b1: 30}) + [satir2]))
    assert r.status_code == 200, r.text[:300]
    _d, _f, _fr, sure, *_ = paket_coz(_paketler(o.hc)[once:][0])
    assert (sure[b1 - 1], sure[b2 - 1]) == (30, 20)
    assert o.api._active_session["duration_minutes"] == 30


def test_KARSIT_kapsam_disi_bobinin_suresi_seans_suresini_UZATMAZ(ortam):
    o = ortam
    b1, b2 = _BOBINLER[:2]
    r = o.c.post("/api/session/start", json=_govde([b1], _satirlar({b1: 2, b2: 90})))
    assert r.status_code == 200, r.text[:300]
    assert o.api._active_session["duration_minutes"] == 2, "coil_ids dışındaki bobinin süresi seansı uzattı"


@pytest.mark.parametrize("sure", [0, -1, "x"])
def test_gecersiz_bobin_suresi_422_ve_HICBIR_paket_yok(ortam, sure):
    o = ortam
    once = len(_paketler(o.hc))
    satir = {"coil_id": 1, "frequency": 100, "duty": 25, "phase": 0, "duration_minutes": sure}
    r = o.c.post("/api/session/start", json=_govde(_BOBINLER, [satir]))
    assert r.status_code == 422, r.text[:200]
    assert len(_paketler(o.hc)) == once


def test_gecersiz_baslatma_turu_422(ortam):
    r = ortam.c.post("/api/session/start", json=_govde(_BOBINLER, None, baslatma_turu="hepsi"))
    assert r.status_code == 422, r.text[:200]


# ── Seans kaydı → geçmiş → PDF ─────────────────────────────────────────────────────────────────────────────────────────


def test_KRITIK_seans_kaydi_baslatma_turu_ve_bobin_basina_ayar_GECMIS_ve_PDF(ortam):
    from utils.pdf_report_generator import PDFReportGenerator

    o = ortam
    b1, b2, b3 = _BOBINLER[:3]
    r = o.c.post(
        "/api/session/start", json=_govde([b1, b2, b3], _satirlar({b1: 1, b2: 2, b3: 5}), baslatma_turu="bobin")
    )
    assert r.status_code == 200, r.text[:300]
    sid = _seans_kimligi(o)
    prm = _parametreler(o.db, sid)
    assert prm["baslatma_turu"]["value"] == "bobin"
    ayar = json.loads(prm["bobin_ayarlari"]["value"])
    assert ayar == [
        {"coil_id": b1, "frequency": 76.0, "duty": 20.0, "phase": 0.0, "duration_minutes": 1},
        {"coil_id": b2, "frequency": 100.0, "duty": 25.0, "phase": 45.0, "duration_minutes": 2},
        {"coil_id": b3, "frequency": 107.0, "duty": 30.0, "phase": 90.0, "duration_minutes": 5},
    ]
    d = o.c.get(f"/api/history/{sid}/details").json()["session"]
    assert d["baslatma_turu"] == "bobin"
    assert d["bobin_ayar_araligi"] == {
        "frequency": [76.0, 107.0], "duty": [20.0, 30.0], "phase": [0.0, 90.0], "duration_minutes": [1.0, 5.0],
    }  # fmt: skip
    assert [s["coil_id"] for s in d["bobin_ayarlari"]] == [b1, b2, b3]
    gen = PDFReportGenerator.__new__(PDFReportGenerator)
    satirlar = gen._session_info_rows({"frequency_hz": 100}, prm, include_patient_info=True)
    from utils import ceviri

    etiketler = [s[0] for s in satirlar]
    i = etiketler.index(ceviri.t("pdf.seans.baslatma"))
    assert satirlar[i][1] == ceviri.t("pdf.seans.baslatmaBobin")
    assert etiketler[i - 1] == ceviri.t("pdf.seans.frekans"), "başlatma satırı Frekans'ın hemen ardından gelmeli"
    j = etiketler.index(ceviri.t("pdf.seans.bobinAyari"))
    assert satirlar[j][1] == ceviri.t(
        "pdf.seans.bobinAyarAraligi", frekans="76–107", duty="20–30", faz="0–90", sure="1–5"
    )


def test_toplu_seans_kaydi_tur_toplu_ve_PDF_toplu_etiketi(ortam):
    from utils import ceviri
    from utils.pdf_report_generator import PDFReportGenerator

    o = ortam
    r = o.c.post("/api/session/start", json=_govde(_BOBINLER[:2], None, duration_minutes=4, baslatma_turu="toplu"))
    assert r.status_code == 200, r.text[:300]
    prm = _parametreler(o.db, _seans_kimligi(o))
    assert prm["baslatma_turu"]["value"] == "toplu"
    assert {s["duration_minutes"] for s in json.loads(prm["bobin_ayarlari"]["value"])} == {4}
    satirlar = PDFReportGenerator.__new__(PDFReportGenerator)._session_info_rows({}, prm, include_patient_info=False)
    assert [ceviri.t("pdf.seans.baslatma"), ceviri.t("pdf.seans.baslatmaToplu")] in satirlar


def test_KARSIT_turu_vermeyen_istemci_Otomatik_eski_KAYIT_YAZMAZ_PDF_ve_gecmis_BIREBIR(ortam):
    from utils.pdf_report_generator import PDFReportGenerator

    o = ortam
    r = o.c.post("/api/session/start", json=_govde(_BOBINLER[:2]))
    assert r.status_code == 200, r.text[:300]
    sid = _seans_kimligi(o)
    prm = _parametreler(o.db, sid)
    assert "baslatma_turu" not in prm and "bobin_ayarlari" not in prm
    d = o.c.get(f"/api/history/{sid}/details").json()["session"]
    assert (d["baslatma_turu"], d["bobin_ayarlari"], d["bobin_ayar_araligi"]) == (None, None, None)
    gen = PDFReportGenerator.__new__(PDFReportGenerator)
    assert len(gen._session_info_rows({}, prm, include_patient_info=False)) == 9, (
        "eski kayıtta PDF satır sayısı değişti"
    )


def test_kayit_yazilamazsa_seans_YINE_baslar(ortam, monkeypatch):
    o = ortam
    gercek = o.db.set_session_parameter

    def _bozuk(sid, ad, *a, **k):
        if ad == "baslatma_turu":
            raise RuntimeError("disk dolu")
        return gercek(sid, ad, *a, **k)

    monkeypatch.setattr(o.db, "set_session_parameter", _bozuk)
    r = o.c.post("/api/session/start", json=_govde(_BOBINLER[:2], None, baslatma_turu="bobin"))
    assert r.status_code == 200 and r.json().get("status") == "success", r.text[:300]
    assert o.hc.coils_state[_BOBINLER[0]]["is_running"] is True


# ── "Parametreleri Uygula": /coil/batch bobin başına süre · parametre_guncelle seans kalanı ─────────────────────────


def test_KRITIK_batch_bobin_basina_SURE_kendi_son_tarihi(ortam):
    o = ortam
    b1, b2, b3 = _BOBINLER[:3]
    r = o.c.post(
        "/api/coil/batch",
        json={
            "coil_ids": [b1, b2, b3],
            "freq": 100,
            "duty": 25,
            "phase": 0,
            "duration": 600,
            "start": True,
            "bobin_parametreleri": _satirlar({b1: 1, b2: 2}),
        },  # fmt: skip
    )
    assert r.status_code == 200, r.text[:300]
    assert o.hc._coil_deadline[b1] == pytest.approx(o.saat[0] + 60)
    assert o.hc._coil_deadline[b2] == pytest.approx(o.saat[0] + 120)
    assert o.hc._coil_deadline[b3] == pytest.approx(o.saat[0] + 600), (
        "listede süresi olmayan bobin gövdenin süresini almalı"
    )


def test_batch_ESP_kolu_bobin_suresini_saniye_tasir(ortam, monkeypatch):
    o = ortam
    monkeypatch.setattr(o.api, "_esp_start_yayinla", lambda c, p, *a: o.yayinlar.append((c, dict(p))) or True)
    r = o.c.post(
        "/api/coil/batch",
        json={
            "coil_ids": [8],
            "freq": 100,
            "duty": 25,
            "phase": 0,
            "duration": 600,
            "start": True,
            "bobin_parametreleri": [{"coil_id": 8, "frequency": 50, "duty": 30, "phase": 0, "duration_minutes": 4}],
        },  # fmt: skip
    )
    assert r.status_code == 200, r.text[:300]
    assert [p["duration"] for c, p in o.yayinlar if c == 8] == [240]


def test_seans_ESP_kolu_bobin_suresini_saniye_tasir(ortam, monkeypatch):
    from servers import live_state

    o = ortam
    monkeypatch.setattr(live_state, "esp_etkin", lambda: True)
    monkeypatch.setattr(o.api, "_esp_start_yayinla", lambda c, p, *a: o.yayinlar.append((c, dict(p))) or True)
    satir = {"coil_id": 8, "frequency": 50, "duty": 30, "phase": 0, "duration_minutes": 7}
    r = o.c.post("/api/session/start", json=_govde([1, 8], _satirlar({1: 9}) + [satir], baslatma_turu="bobin"))
    assert r.status_code == 200, r.text[:300]
    t_son = time.monotonic() + 3
    while time.monotonic() < t_son and not any(c == 8 for c, _p in o.yayinlar):
        time.sleep(0.02)
    # ESP bobini EN UZUN değil (7 < 9): seansın süresi (9) değil, KENDİ süresi (7 dk = 420 sn) gitmeli
    assert [p["duration"] for c, p in o.yayinlar if c == 8] == [420]
    assert o.api._active_session["duration_minutes"] == 9


def _aktif_seans(o, dk=20):
    r = o.c.post("/api/session/start", json=_govde(_BOBINLER[:2], None, duration_minutes=dk, baslatma_turu="bobin"))
    assert r.status_code == 200, r.text[:300]
    _seans_kimligi(o)


def test_KRITIK_parametre_guncelle_seans_kalani_EN_UZUN_bobin_grubun_suresi_kayda(ortam):
    import time as gercek_saat

    o = ortam
    _aktif_seans(o)
    r = o.c.post(
        "/api/session/parametre_guncelle",
        json={"frequency": 76, "duty": 20, "phase": 0, "duration_minutes": 1, "seans_kalan_dk": 3, "coil_ids": [1]},
    )
    assert r.status_code == 200 and r.json()["kayda_yazildi"] is True, r.text[:300]
    s = o.api._active_session
    assert s["girilen_kalan_dk"] == 3, "seans kalanı grubun süresiyle (1) kısaltıldı — en uzun bobin (3) olmalı"
    assert s["bitis_mono"] == pytest.approx(gercek_saat.monotonic() + 180, abs=5)
    prm = _parametreler(o.db, s["db_session_id"])
    assert [v["value"] for k, v in prm.items() if k.startswith("degisiklik_sure_dk@")] == ["1"]


def test_parametre_guncelle_yalniz_seans_kalani(ortam):
    o = ortam
    _aktif_seans(o)
    r = o.c.post("/api/session/parametre_guncelle", json={"seans_kalan_dk": 4})
    assert r.status_code == 200, r.text[:300]
    assert o.api._active_session["girilen_kalan_dk"] == 4


@pytest.mark.parametrize(
    "govde", [{"seans_kalan_dk": 0}, {"seans_kalan_dk": 3, "duration_minutes": 0}, {"duration_minutes": -2}]
)
def test_parametre_guncelle_gecersiz_sure_422(ortam, govde):
    o = ortam
    _aktif_seans(o)
    r = o.c.post("/api/session/parametre_guncelle", json=govde)
    assert r.status_code == 422, r.text[:200]
