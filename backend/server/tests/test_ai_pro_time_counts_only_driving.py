# -*- coding: utf-8 -*-
"""BG60 · Y776 (sahip, 28-12): AI Pro'da seçilen süre bobinlerin SÜRDÜĞÜ zamandır — ilk sürüşle başlar, duraklarken durur, Geçmiş doğru
süreyi yazar; toplam sürüş seçilen süreyi hiçbir yolda aşmaz.

ÖLÇÜLEN KUSUR (2.4.3): süre duvar saatiydi. İlk konum ölçümü ve her duraklama ("hedef kayboldu", operatörün Sürdür'ünü bekleme)
hastanın süresinden yeniyordu; 2 dakikalık seansta 40 sn duraklama 80 sn tedavi demekti, kayıt yine "2 dk" yazıyordu.

KAPI: GERÇEK döngü + GERÇEK HC + GERÇEK tedavi DB'si, benzetim saatiyle (`pemf_testkit.ai_pro_simulated_cabin`): bobinlerin gerçekten
enerjili kaldığı süre kart durumundan toplanır.
"""

from __future__ import annotations

import threading
import time
import types

import pytest

from pemf_testkit import ai_pro_rig as ap
from pemf_testkit import ai_pro_simulated_cabin as sim
from pemf_testkit import cross as capraz
from pemf_testkit.csv_rows import csv_rows
from pemf_testkit.loop_one_turn import bir_tur_kos
from pemf_testkit.recorder_hardware import gercek_hc


@pytest.fixture
def ns(monkeypatch, tmp_path):
    o = ap.kur(monkeypatch, tmp_path, dongu_noop=False)
    try:
        with gercek_hc() as hc:
            o.hc = hc
            monkeypatch.setattr(o.api.state, "hardware", hc)
            yield o
    finally:
        o.air._ai_loop_active = False
        o.geri()
        o.c.close()


@pytest.fixture
def ledger():
    from pemf_backend.ai import ai_pro_drive_accounting as m

    m._kayitlar.clear()
    yield m
    m._kayitlar.clear()


def _row(ns) -> int:
    return ns.db.start_session(treatment_mode="AI Pro · Petri Kuyu", patient_name="Örnek 1")


def _record(ns, sid) -> dict:
    d = ns.db.get_session_details(sid)
    p = d.get("parameters") or {}
    return {
        "status": d["session_status"],
        "minutes": d["duration_minutes"],
        "driven": float((p.get("surus_suresi_sn") or {}).get("value") or -1),
        "reason": (p.get("durdurma_nedeni") or {}).get("value"),
        "closed_by": (p.get("kapanis_nedeni") or {}).get("value"),
    }


def _resume(ns):
    """Operatör Sürdür'e bastı (gerçek uç)."""
    r = ns.c.post("/api/ai/pro/surdur", json={"onay": True})
    assert r.status_code == 200, f"aparat: duraklatma kurulmamış ({r.text})"


# ── Süre ────────────────────────────────────────────────────────────────────────────────────────────────────────────
@pytest.mark.parametrize("model, organ", sim.MODELS)
def test_a_paused_session_still_delivers_the_full_time(ns, monkeypatch, model, organ):
    """2 dk'lık seans: 20. sn'de hedef kaybolur, 35. sn'de döner, operatör 70. sn'de Sürdür'e basar → bobinler yine 2 dk sürer."""
    sid = _row(ns)
    cabin = sim.run(
        ns, monkeypatch, model, organ, minutes=2, db_session_id=sid,
        measure_s=1.5, lost_s=20.0, back_s=35.0, events=[(70.0, lambda: _resume(ns))], end_s=600.0,
    )  # fmt: skip
    assert 119.5 <= cabin.driven_s <= 120.4, f"{model}: bobinler {cabin.driven_s:.1f} sn sürdü (seçilen 120 sn)"
    assert cabin.t - cabin.first_drive >= 155.0, "aparat: duraklama olmadı"
    assert not ap.calisan(ns), "süre dolunca bobinler durmadı"
    record = _record(ns, sid)
    assert (record["status"], record["minutes"], record["reason"]) == ("completed", 2, None), record
    assert abs(record["driven"] - cabin.driven_s) <= 1.5, (record, cabin.driven_s)


@pytest.mark.parametrize("stale_global", [False, True])
def test_a_long_measurement_at_the_end_does_not_add_driving(ns, monkeypatch, stale_global):
    """Son saniyede başlayan 3 sn'lik ölçüm süreyi uzatmaz; başarısız bir başlatmadan kalan bayat süre de kısaltmaz (mühür esastır)."""
    sid = _row(ns)
    cabin = sim.SimulatedCabin(ns, measure_s=3.0, end_s=400.0)
    seal = sim.install(ns, monkeypatch, cabin, "petri", 1, minutes=2, db_session_id=sid)
    if stale_global:
        monkeypatch.setattr(ns.air, "_ai_duration_min", 1)
    ns.air._ai_pro_loop(seal)
    assert 119.5 <= cabin.driven_s <= 120.4, f"bobinler {cabin.driven_s:.1f} sn sürdü (seçilen 120 sn)"
    record = _record(ns, sid)
    assert (record["status"], record["minutes"]) == ("completed", 2) and record["driven"] <= 120.4, record


@pytest.mark.parametrize(
    "offset, expected",
    [(-3.0, ("stopped", "uyku", 0)), (-0.01, ("stopped", "uyku", 0)), (0.01, ("completed", None, 1))],
)
def test_a_cut_by_the_board_before_the_loops_own_stop_is_recorded(ns, monkeypatch, offset, expected):
    """2.4.5 V-4: kart sürüşü döngünün STOP'undan ÖNCE kestiyse (uyku) kayıt «Durduruldu (uyku)», «tamamlandı» haberi yok; STOP'tan sonraki
    kesme olağan bitiştir."""
    sid, told = _row(ns), []
    cabin = sim.SimulatedCabin(ns, measure_s=0.3, end_s=400.0)
    seal = sim.install(ns, monkeypatch, cabin, "petri", 1, minutes=1, db_session_id=sid)
    monkeypatch.setattr(ns.hc.core, "kart_kesintisi", lambda _start: (cabin.t + offset, 62.0), raising=False)
    monkeypatch.setattr(ns.api, "_stm_stop_porta_yazildi_mi", lambda *_a: True)
    monkeypatch.setattr(ns.api, "_seans_tamamlandi_bildir", told.append)
    monkeypatch.setattr(ns.api, "time", types.SimpleNamespace(**{**vars(time), "monotonic": lambda: cabin.t}))
    ns.air._ai_pro_loop(seal)
    record = _record(ns, sid)
    assert (record["status"], record["reason"], len(told)) == expected, record
    assert record["driven"] == pytest.approx(cabin.driven_s + min(offset, 0.0), abs=0.6), (record, cabin.driven_s)


def test_a_loop_ending_while_driving_records_only_what_the_board_drove(ns, monkeypatch):
    """2.4.5 #Z3: döngü bobinler sürülürken biter (önce başka STOP gitmedi), kart 3 sn önce kesmişti → kayıt kestiği ana dek."""
    sid = _row(ns)
    cabin = sim.SimulatedCabin(ns, measure_s=0.3, end_s=20.0)
    seal = sim.install(ns, monkeypatch, cabin, "petri", 1, minutes=2, db_session_id=sid)
    monkeypatch.setattr(ns.hc.core, "kart_kesintisi", lambda _start: (cabin.t - 3.0, 62.0), raising=False)
    monkeypatch.setattr(ns.api, "time", types.SimpleNamespace(**{**vars(time), "monotonic": lambda: cabin.t}))
    ns.air._ai_pro_loop(seal)
    assert cabin.driven_s > 10.0, "aparat: bobinler sürülmedi"
    assert _record(ns, sid)["driven"] == pytest.approx(cabin.driven_s - 3.0, abs=0.6)


def test_the_clock_stands_still_before_the_first_drive_and_while_paused(ns, monkeypatch):
    """Panel (`/status`), seans ucu ve canlı kart aynı süreyi verir; ilk sürüşten önce ve duraklarken değişmez."""
    sid, seen = _row(ns), {}

    def _read(name):
        def _oku():
            status = ns.c.get("/api/ai/pro/status").json()
            active = ns.c.get("/api/session/active").json()
            card = ns.ls.aktif_tedavi_kopyasi()
            seen[name] = {
                "status": (status["remainingSec"], status["sureIsliyor"]),
                "active": (active["remaining_sec"], active["elapsed_sec"], active["sure_isliyor"]),
                "card": (card["elapsedSec"], card["durationSec"]),
            }

        return _oku

    first = threading.Event()

    def _localize(frame, organ):
        if not first.is_set():
            first.set()
            cabin.advance(30.0)  # ilk konum ölçümü 30 sn sürdü
            _read("before")()
        return cabin.localize(frame, organ)

    cabin = sim.SimulatedCabin(
        ns, measure_s=0.3, lost_s=20.0, end_s=200.0,
        events=[(40.0, _read("pause1")), (90.0, _read("pause2"))],
    )  # fmt: skip
    seal = sim.install(ns, monkeypatch, cabin, "fantom", 1, minutes=5, db_session_id=sid)
    monkeypatch.setattr(ns.air, "_localize_organ", _localize)
    ns.air._ai_pro_loop(seal)

    assert seen["before"]["status"] == (300, False), seen["before"]
    assert seen["before"]["active"] == (300, 0, False), seen["before"]
    assert seen["pause1"]["status"] == seen["pause2"]["status"], seen
    assert seen["pause1"]["active"] == seen["pause2"]["active"], seen
    assert seen["pause1"]["card"] == seen["pause2"]["card"], seen
    remaining, elapsed, ticking = seen["pause1"]["active"]
    assert not ticking and not seen["pause1"]["status"][1]
    assert 20 <= elapsed <= 30 and remaining + elapsed == 300, seen["pause1"]
    assert abs(seen["pause1"]["card"][0] - elapsed) <= 1, seen["pause1"]
    record = _record(ns, sid)
    assert record["minutes"] == 0 and abs(record["driven"] - cabin.driven_s) <= 1.0, (record, cabin.driven_s)


def test_the_board_never_gets_more_than_the_time_left(ns, monkeypatch):
    """Karta giden süre sınırı da KALAN sürüştür: sunucu takılsa bile toplam sürüş seçilen süreyi aşmaz."""
    sent = []
    real = ns.hc.update_coil

    def _spy(coil, *a, **k):
        if k.get("start") and coil == 1:
            sent.append((cabin.driven_s, k["duration_seconds"]))
        return real(coil, *a, **k)

    monkeypatch.setattr(ns.hc, "update_coil", _spy)
    cabin = sim.SimulatedCabin(
        ns, measure_s=0.3, lost_s=20.0, back_s=30.0, events=[(50.0, lambda: _resume(ns))], end_s=600.0,
    )  # fmt: skip
    ns.air._ai_pro_loop(sim.install(ns, monkeypatch, cabin, "kedi", 2, minutes=1, db_session_id=_row(ns)))
    assert len(sent) > 30
    assert max(driven + left for driven, left in sent) <= 60.3, "karta kalan süreden uzun sürüş yetkisi gitti"
    assert min(driven + left for driven, left in sent) >= 58.5, "duraklama karta giden süreden yendi"


def test_phone_frames_use_the_same_clock(ns, monkeypatch):
    sid = _row(ns)
    cabin = sim.SimulatedCabin(ns, measure_s=0.3, lost_s=15.0, back_s=40.0, end_s=1e9)
    sim.install(ns, monkeypatch, cabin, "kedi", 2, minutes=1, db_session_id=sid)
    resumed = False
    for _ in range(120):
        cabin.frame_at = cabin.t
        body = ap.kare(ns).json()
        cabin.advance(1.0)
        if not resumed and cabin.first_drive and cabin.t - cabin.first_drive > 60.0:
            _resume(ns)
            resumed = True
        if resumed and not body["sessionActive"]:
            break
    assert 57.0 <= cabin.driven_s <= 62.0, f"telefon yolunda bobinler {cabin.driven_s:.1f} sn sürdü (seçilen 60 sn)"


# ── Kayıt ───────────────────────────────────────────────────────────────────────────────────────────────────────────
def test_emergency_stop_records_the_driven_time(ns, monkeypatch):
    sid = _row(ns)
    cabin = sim.run(
        ns, monkeypatch, "fantom", 1, minutes=20, db_session_id=sid, measure_s=0.3, lost_s=70.0, end_s=900.0,
        events=[(300.0, lambda: ns.api._emergency_stop_all("manual"))],
    )  # fmt: skip
    record = _record(ns, sid)
    assert record["status"] == ns.api_status, record
    assert record["minutes"] == 1 and 70.0 <= record["driven"] <= 80.0, (record, cabin.driven_s)
    assert record["reason"] == "operator_acil", "acil durdurmanın nedeni ezildi"


def test_emergency_stop_while_driving_freezes_the_time_at_the_stop(ns, monkeypatch):
    """Süre STOP anında durur: ardından gelen ağ yayınları ve kayıt 8 sn sürse de sürülen süreye eklenmez."""
    sid = _row(ns)
    cabin = sim.SimulatedCabin(
        ns, measure_s=0.3, end_s=200.0, events=[(65.0, lambda: ns.api._emergency_stop_all("manual"))]
    )
    seal = sim.install(ns, monkeypatch, cabin, "fantom", 1, minutes=20, db_session_id=sid)
    monkeypatch.setattr(ns.api, "_modullere_acil_durdur", lambda: cabin.advance(8.0))
    ns.air._ai_pro_loop(seal)
    record = _record(ns, sid)
    assert (record["status"], record["minutes"]) == (ns.api_status, 1), record
    assert abs(record["driven"] - cabin.driven_s) <= 1.0 and record["driven"] <= 66.5, (record, cabin.driven_s)


def test_the_sleep_message_names_the_driven_minute(ns):
    """ "Seans N. dakikada kesildi": AI Pro'da N, Geçmiş'teki süreyle aynı sayaçtan; elle seansta duvar saatinden."""
    from pemf_backend.ai import ai_pro_drive_accounting as m

    sid, bir_saat_once = _row(ns), time.monotonic() - 3600.0
    m.basla(sid, an=0.0)
    m.surdu(sid, an=100.0)
    m.bobinler_durdu(an=225.0)
    assert ns.api._uyku_kesinti_dakikasi(bir_saat_once, None, sid) == 3
    assert ns.api._uyku_kesinti_dakikasi(bir_saat_once, None, None) == 61


@pytest.fixture(autouse=True)
def _status_name(ns):
    from pemf_backend.database.treatment_history_db import SEANS_DURUMU_ACIL_DURDURMA

    ns.api_status = SEANS_DURUMU_ACIL_DURDURMA


def _finished(ns, seconds: float) -> int:
    from pemf_backend.ai import ai_pro_drive_accounting as m

    sid = _row(ns)
    m.basla(sid, an=0.0)
    m.surdu(sid, an=100.0)
    fix = m.kapanis_duzeltmesi(sid, "stopped", an=100.0 + seconds)
    ns.db.end_session(sid, duration_minutes=fix["sure_dk"], session_status=fix["durum"])
    ns.db.set_session_meta(sid, started_epoch=1_000.0, ended_epoch=1_900.0)
    ns.api._ai_pro_duzeltmesini_yaz(ns.db, sid, fix)
    return sid


def test_history_list_detail_and_csv_show_the_driven_time(ns):
    from pemf_backend.api import history_router as hr

    sid, manual = _finished(ns, 90.0), ns.db.start_session(treatment_mode="Manuel", patient_name="Örnek 2")
    ns.db.end_session(manual, duration_minutes=7, session_status="completed")
    rows = {s["id"]: s for s in ns.db.get_session_history()}
    assert rows[sid]["surus_sn"] == 90.0 and rows[manual]["surus_sn"] is None
    assert hr.get_session_full_details(sid, db=ns.db)["session"]["surus_sn"] == 90.0
    assert hr.get_session_full_details(manual, db=ns.db)["session"]["surus_sn"] is None
    ns.api.app.dependency_overrides[hr.get_db] = lambda: ns.db
    try:
        r = ap.istemci(ns.api.app).get("/api/history/export_csv")
    finally:
        ns.api.app.dependency_overrides.pop(hr.get_db, None)
    table = csv_rows(r.content)
    minutes = {row[0]: row[4] for row in table[1:]}
    assert minutes[str(sid)] == "1,5" and minutes[str(manual)] == "7", table


@pytest.mark.parametrize("seconds, cell", [(120.0, 2), (30.0, 0.5), (0.0, 0)])
def test_csv_cell_keeps_whole_minutes_whole(seconds, cell):
    from pemf_backend.api.history_router import _sure_hucresi

    assert repr(_sure_hucresi({"surus_sn": seconds, "duration_minutes": 9})) == repr(cell)


def test_report_shows_the_driven_seconds_of_a_short_session(ns, tmp_path):
    fitz = capraz.paket_yoksa_atla("fitz")
    from pemf_backend.reports.pdf_report_generator import PDFReportGenerator

    sid, path = _finished(ns, 42.0), str(tmp_path / "s.pdf")
    PDFReportGenerator(tmp_path / "gecmis").generate_session_report(session_ids=[sid], output_path=path)
    with fitz.open(path) as d:
        text = " ".join(" ".join(p.get_text().split()) for p in d)
    assert "42 saniye" in text, text[:900]


# ── Açık unutulan seans ─────────────────────────────────────────────────────────────────────────────────────────────
@pytest.mark.parametrize("paused", [True, False])
def test_a_session_left_paused_is_closed_after_thirty_minutes(ns, monkeypatch, ledger, paused):
    sid = _row(ns)
    ap.muhurlu_seans_yaz(ns.api, sure_dk=20, db_session_id=sid)
    now = time.monotonic()
    ledger.basla(sid, an=now - 3600.0)
    ledger.surdu(sid, an=now - 3000.0)
    if paused:
        ledger.durdu(sid, ledger.NEDEN_PLAKA_KAYDI, an=now - 2900.0)
    else:
        ledger.bobinler_durdu(an=now - 2900.0)
    monkeypatch.setattr(ns.api, "AI_PRO_BEKLEME_TAVANI_S", 2950.0)
    bir_tur_kos(ns.api._session_duration_watchdog)
    assert ns.api._active_session["is_active"], "tavan dolmadan kapandı"
    monkeypatch.setattr(ns.api, "AI_PRO_BEKLEME_TAVANI_S", 1800.0)
    bir_tur_kos(ns.api._session_duration_watchdog)
    assert not ns.api._active_session["is_active"], "30 dakikadır sürülmeyen seans açık kaldı"
    record = _record(ns, sid)
    assert (record["status"], record["minutes"], record["driven"]) == ("stopped", 1, 100.0), record
    assert record["reason"] == ("plaka_kaydi" if paused else None), record
    assert record["closed_by"] is None, "seansı operatör kapatmadı"
    assert [m for m, _ in ns.bildirim] == [
        "AI Pro seansı kapatıldı: bobinler 30 dakika boyunca çalışmadı. Devam etmek için yeni seans başlatın."
    ], ns.bildirim


def test_the_duration_guard_closes_a_fully_driven_session(ns, ledger):
    sid = _row(ns)
    ap.muhurlu_seans_yaz(ns.api, sure_dk=1, db_session_id=sid, baslangic_mono=time.monotonic() - 900.0)
    now = time.monotonic()
    ledger.basla(sid, an=now - 900.0)
    ledger.surdu(sid, an=now - 50.0)
    bir_tur_kos(ns.api._session_duration_watchdog)
    assert ns.api._active_session["is_active"], "10 sn sürüş kalmışken duvar saatiyle kapandı"
    ledger.surdu(sid)
    ledger._kayitlar[sid]["toplam_s"] = 11.0
    bir_tur_kos(ns.api._session_duration_watchdog)
    assert not ns.api._active_session["is_active"]
    assert _record(ns, sid)["status"] == "completed"
    assert any("tamamlandı" in m for m, _ in ns.bildirim), ns.bildirim


# ── Sayaç ───────────────────────────────────────────────────────────────────────────────────────────────────────────
def test_a_stop_that_lands_during_the_command_wins(ledger):
    """Sürüş komutu 10,0'da çıktı, bekçinin STOP'u 10,4'te gitti, döngü sürüşü ondan sonra saydı → süre İŞLEMEZ."""
    ledger.basla(5, an=0.0)
    ledger.durdu(5, ledger.NEDEN_HEDEF_KAYBI, an=10.4)
    ledger.surdu(5, an=10.0)
    assert ledger.suruyor_mu(5) is False
    assert ledger.surulen_s(5, an=99.0) == pytest.approx(0.4)
    ledger.surdu(5, an=10.0)  # aynı aralık iki kez sayılmaz
    assert ledger.surulen_s(5, an=99.0) == pytest.approx(0.4)
    assert ledger.kapanis_duzeltmesi(5, "completed", an=99.0)["neden"] == ledger.NEDEN_HEDEF_KAYBI


def test_sleep_is_not_counted_as_driving(ledger):
    """Bilgisayar 1 saat uyudu: kart 1,5 sn sonra kendi durdu (DY-3) — uyku ne süreye ne kayda yazılır."""
    ledger.basla(6, an=0.0)
    ledger.yokla(an=0.5)
    ledger.surdu(6, an=1.0)
    for i in range(1, 60):
        ledger.yokla(an=float(i))
    assert ledger.surulen_s(6, an=3659.0) == pytest.approx(59.5)
    ledger.yokla(an=3659.0)
    assert ledger.surulen_s(6, an=3660.0) == pytest.approx(60.5)
    ledger.bobinler_durdu(an=3661.0)
    assert ledger.kapanis_duzeltmesi(6, "completed", an=9999.0)["surus_sn"] == pytest.approx(61.5)


def test_waiting_time_is_measured_from_the_last_stop(ledger):
    assert ledger.bekleme_s(None) == 0.0 and ledger.bekleme_s(7) == 0.0
    assert ledger.suruyor_mu(7) is None and ledger.surulen_s("x") is None
    ledger.bobinler_durdu(an=5.0)
    assert ledger.surulen_s(7) is None, "STOP kayıt açtı"
    ledger.basla(7, an=10.0)
    assert ledger.bekleme_s(7, an=40.0) == 30.0
    ledger.surdu(7, an=40.0)
    assert ledger.bekleme_s(7, an=99.0) == 0.0
    ledger.bobinler_durdu(an=100.0)
    ledger.bobinler_durdu(an=150.0)  # yinelenen STOP bekleme başını kaydırmaz
    assert ledger.bekleme_s(7, an=160.0) == 60.0 and ledger.surulen_s(7, an=160.0) == 60.0


def test_only_time_is_corrected_for_cancelled_and_emergency_sessions(ledger):
    ledger.basla(8, an=0.0)
    ledger.durdu(8, ledger.NEDEN_PLAKA_KAYDI, an=1.0)
    fix = ledger.kapanis_duzeltmesi(8, "EMERGENCY_STOPPED", an=500.0)
    assert fix == {
        "durum": "EMERGENCY_STOPPED", "sure_dk": 0, "surus_sn": 0.0, "doz_sifir": False, "neden": None, "kapanis": None,
    }  # fmt: skip


@pytest.mark.parametrize("status, minutes", [("completed", 20), ("stopped", 19)])
def test_the_last_second_does_not_cost_a_minute(ledger, status, minutes):
    """Süre bekçisi son saniyede bakar: 19:59,4 sürülen TAM seans "20 dk" yazılır; elle durdurulan 19:59,4 yukarı yuvarlanmaz."""
    ledger.basla(9, an=0.0)
    ledger.surdu(9, an=0.0)
    assert ledger.kapanis_duzeltmesi(9, status, an=1199.4)["sure_dk"] == minutes


def test_coils_stopped_one_by_one_stop_the_clock(ns, monkeypatch, ledger):
    """Operatör bobinleri tek tek durdurdu (hepsi plan dışı): hiçbir bobin kabul edilmez, telde çalışan yok → süre durur."""
    ap.muhurlu_seans_yaz(ns.api, db_session_id=77)
    ledger.basla(77)
    ns.air._surusu_say([1, 2], time.monotonic() - 5.0)
    monkeypatch.setattr(ns.air, "_teldeki_ai_pro_bobinleri", lambda: {3: (100.0, 30.0, 0.0)})
    ns.air._surusu_say([], time.monotonic())
    assert ledger.suruyor_mu(77) is True, "telde çalışan bobin varken süre durdu"
    monkeypatch.setattr(ns.air, "_teldeki_ai_pro_bobinleri", dict)
    ns.air._surusu_say([], time.monotonic())
    assert ledger.suruyor_mu(77) is False


def test_a_broken_ledger_never_blocks_a_stop(ns, monkeypatch, ledger):
    ns.hc.update_coil(1, 100.0, 30.0, 0.0, 5, start=True)
    assert ap.calisan(ns)

    def _patla(an=None):
        raise RuntimeError("sayaç bozuk")

    monkeypatch.setattr(ledger, "bobinler_durdu", _patla)
    ns.api._stop_session_coils(range(1, 8))
    assert not ap.calisan(ns)


def test_stopping_some_coils_does_not_stop_the_clock(ns, ledger):
    ledger.basla(78, an=0.0)
    ledger.surdu(78)
    ns.api._stop_session_coils([1, 2])
    assert ledger.suruyor_mu(78) is True
    ns.api._stop_session_coils(range(1, 9))
    assert ledger.suruyor_mu(78) is False


def test_the_live_card_freezes_and_restarts(ns, monkeypatch):
    from pemf_backend.device import live_state as ls

    clock = {"t": 1_000.0}
    monkeypatch.setattr(ls.time, "monotonic", lambda: clock["t"])
    monkeypatch.setattr(ls.time, "time", lambda: 50_000.0 + clock["t"])
    try:
        ls.update_live_session_state(is_active=True, mode="AI Pro", elapsed_sec=12.6, sure_isliyor=True)
        clock["t"] += 3.0
        d = ls.aktif_tedavi_kopyasi()
        assert (d["elapsedSec"], round(d["baslangicEpoch"], 1)) == (15, 50_987.4)
        ls.update_live_session_state(is_active=True, mode="AI Pro", elapsed_sec=15.6, sure_isliyor=False)
        clock["t"] += 100.0
        d = ls.aktif_tedavi_kopyasi()
        assert d["elapsedSec"] == 15
        assert round(50_000.0 + clock["t"] - d["baslangicEpoch"], 1) == 15.6, (
            "istemcinin başlangıçtan saydığı süre yürüdü"
        )
    finally:
        ls.update_live_session_state(is_active=False)


# ── Uyku: konum bekçisi, kartın kendi durmasının nedenini (uyku) ezmez ──────────────────────────────────────────────
@pytest.mark.parametrize("frozen, first_wait", [(True, 1.0), (False, None)])
def test_the_position_guard_yields_to_the_sleep_guard(ns, monkeypatch, ledger, frozen, first_wait):
    waits, turns = [], []
    clock = {"t": 100.0}

    class _Event:
        def wait(self, s):
            waits.append(s)
            clock["t"] += 60.0 if frozen and len(waits) == 1 else s
            return False

        def set(self):
            pass

    monkeypatch.setattr(ns.air, "time", types.SimpleNamespace(monotonic=lambda: clock["t"]))
    monkeypatch.setattr(ns.air, "_dogrulama_bekcisi_turu", lambda valid: turns.append(clock["t"]))
    started = []
    monkeypatch.setattr(
        ns.air,
        "_ai_threading",
        types.SimpleNamespace(
            Event=_Event, Thread=lambda target, **k: types.SimpleNamespace(start=lambda: started.append(target))
        ),
    )
    ns.air._dogrulama_bekcisi_baslat(lambda: len(turns) < 2)
    started[0]()
    step = ns.air._DOGRULAMA_BEKCI_ARALIGI_S
    assert waits == ([step, first_wait, step] if frozen else [step, step]), waits


def test_a_failing_guard_turn_is_reported_and_the_guard_lives_on(ns, monkeypatch, ledger):
    reported, turns = [], {"n": 0}

    def _turn(valid):
        turns["n"] += 1
        raise RuntimeError("bekçi turu")

    monkeypatch.setattr(ns.air, "_dogrulama_bekcisi_turu", _turn)
    monkeypatch.setattr(ns.air, "dongu_hatasini_bildir", lambda m, **k: reported.append(m))
    monkeypatch.setattr(ns.air, "_DOGRULAMA_BEKCI_ARALIGI_S", 0.01)
    done = ns.air._dogrulama_bekcisi_baslat(lambda: turns["n"] < 3)
    assert ap.bekle(lambda: turns["n"] >= 3 and len(reported) >= 3, 5), (turns, reported)
    done.set()
