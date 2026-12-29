# -*- coding: utf-8 -*-
"""Y782 · H4-1.3: yavaş bilgisayarda (LattePanda ≈ 3 kat) AI Pro sürüşü ölçüm yüzünden kesilmez; kesilirse nedenini söyler.

ÖLÇÜLEN KUSUR: konum ölçümü hazırlıkta ve sürüşte aynı uzunluktaydı, süresini kimse ölçmüyordu. Fantomun tam ölçümü bu geliştirme
bilgisayarında bile 4–5 sn; 3 kat yavaş bilgisayarda 13 sn: konum hep bayat, bobin HİÇ sürülmez. Petride en uzun ölçüm 9,5 sn'lik sınırı
aşar ve hedef yerindeyken "plaka doğrulanamadı" / "hedef kayboldu" denirdi — kullanıcı yanlış yerde neden arardı.

SÖZLEŞME: süre cihazda ölçülür ve günlüğe yazılır · hazırlık hep TAM ölçer · tam ölçüm uzunsa sürüş KISA ölçer · durma sınırı (≤ 10 sn)
aynen · yine yetişmezse neden "ölçüm çok uzun sürdü" (ekran, zil, seans kaydı) · canlı durum `activeTreatment.sureIsliyor` taşır.

KAPI: GERÇEK `_ai_pro_loop` / `/frame` + GERÇEK `HardwareController` (kayıtçı kart), benzetim saati (`ai_pro_simulated_cabin`).
"""

from __future__ import annotations

import logging
import types

import numpy as np
import pytest

from pemf_testkit import ai_pro_rig as ap
from pemf_testkit import ai_pro_simulated_cabin as sim
from pemf_testkit.recorder_hardware import gercek_hc

#: Model → (tam, kısa) sn. ÖLÇÜLDÜ (28-12, bu bilgisayar, gerçek kareler): en uzun ölçümün 3 katı petri 12,4 / 2,9 · fantom 12,2 / 2,3 ·
#: kedi 3,8 / 3,7. Test daha ağırını, makine tam yüklüyken ölçülenin 3 katını koşar.
THREE_TIMES_SLOWER = {"petri": (16.1, 4.4), "fantom": (15.2, 2.9), "kedi": (4.4, 4.0)}
LIMIT_S = 10.0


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
def times():
    from pemf_backend.ai import ai_pro_measurement_time as mt

    mt.forget()
    yield mt
    mt.forget()


@pytest.fixture
def clock(times, monkeypatch):
    now = {"t": 100.0}
    monkeypatch.setattr(times.time, "monotonic", lambda: now["t"])
    return now


def _measure(times, clock, seconds, model="petri", driving=False, found=True):
    with times.measure(model, driving=driving) as m:
        clock["t"] += seconds
        m.found = found
    return m.short


# ── Sürüş: üç numune türü, 3 kat yavaş ───────────────────────────────────────────────────────────────────────────────────
@pytest.mark.parametrize("model, organ", sim.MODELS)
def test_a_three_times_slower_computer_keeps_driving_a_visible_target(ns, monkeypatch, model, organ):
    full, short = THREE_TIMES_SLOWER[model]
    d = sim.run(ns, monkeypatch, model, organ, prepare=2, measure_s=full, short_s=short, end_s=130.0)
    assert d.first_stop is None or d.first_stop - d.t0 > 130.0, f"{model}: hedef yerindeyken sürüş kesildi"
    assert not ns.bildirim, ns.bildirim
    assert d.short_measurements == len(d.measured_at) - 2 > 10, "sürüş kısa ölçmedi / hazırlık tam ölçmedi"


@pytest.mark.parametrize("kayip_s", [0.2, 2.6, 7.2, 11.1])
@pytest.mark.parametrize("model, organ", sim.MODELS)
def test_coils_still_stop_within_ten_seconds_on_a_slow_computer(ns, monkeypatch, model, organ, kayip_s):
    full, short = THREE_TIMES_SLOWER[model]
    d = sim.run(ns, monkeypatch, model, organ, prepare=2, measure_s=full, short_s=short, lost_s=kayip_s, end_s=90.0)
    assert d.first_stop is not None, "hedef kayboldu, bobinler HİÇ durmadı"
    gecen = d.first_stop - (d.first_drive + kayip_s)
    assert gecen <= LIMIT_S, f"{model}: hedef kaybolduktan {gecen:.1f} sn sonra durdu"
    assert not ap.calisan(ns), "durduktan sonra yeniden sürüldü (yalnız operatör Sürdür'ü)"


@pytest.mark.parametrize("model, organ", sim.MODELS)
def test_a_measurement_at_the_limit_does_not_interrupt(ns, monkeypatch, times, model, organ):
    """`LIMIT_S` gerçekten güvenli taraf: her ölçümü tam sınırda biten bilgisayarda sürüş kesilmez."""
    d = sim.run(ns, monkeypatch, model, organ, measure_s=times.LIMIT_S, end_s=90.0)
    assert d.first_stop is None or d.first_stop - d.t0 > 90.0, f"{model}: {times.LIMIT_S} sn'lik ölçüm sürüşü kesti"


def test_one_slow_full_measurement_shortens_the_rest_of_the_drive(ns, monkeypatch, times):
    d = sim.run(ns, monkeypatch, "petri", 1, measure_s=times.SHORTEN_FROM_S + 0.2, short_s=1.0, end_s=30.0)
    assert d.short_measurements == len(d.measured_at) - 1, "ilk tam ölçümden sonra kısaya geçmedi"


def test_a_fast_computer_always_measures_in_full(ns, monkeypatch, times):
    d = sim.run(ns, monkeypatch, "petri", 1, prepare=2, measure_s=times.SHORTEN_FROM_S - 0.2, short_s=0.1, end_s=30.0)
    assert d.short_measurements == 0


# ── Yine yetişmezse: neden ───────────────────────────────────────────────────────────────────────────────────────────────
@pytest.mark.parametrize("model, organ", sim.MODELS)
def test_a_measurement_over_the_limit_says_it_was_too_slow(ns, monkeypatch, model, organ):
    from pemf_backend.common import translate as ceviri
    from pemf_backend.device import estop_latch

    sid = ns.db.start_session(treatment_mode="AI Pro", patient_name="Örnek 1")
    seen = {}

    def _look():
        seen["pause"] = estop_latch.kayip_duraklatmasi()["neden"]
        seen["text"] = ns.air._dogrulama["neden"]
        seen["status"] = ns.c.get("/api/ai/pro/status").json()["kayipDuraklatma"]

    stop = (25.0, lambda: ns.c.post("/api/ai/pro/stop"))
    d = sim.run(
        ns, monkeypatch, model, organ, db_session_id=sid, measure_s=6.0, events=[(20.0, _look), stop], end_s=60.0
    )
    assert d.first_stop - d.first_drive <= LIMIT_S - 6.0, "sınır uzadı"
    assert seen["pause"] == "yavas", seen
    assert seen["status"] == {"aktif": True, "neden": "yavas", "surusBaslamadi": False}
    assert seen["text"] == ceviri.t("ai.pro.olcumYavas.durdu", dil="tr"), seen
    assert "bilgisayar" in seen["text"] and "Sürdür" in seen["text"]
    warned = [m for m, _tur in ns.bildirim if "çok uzun sürdü" in str(m)]
    assert len(warned) == 1 == len(ns.bildirim), ns.bildirim
    reason = (ns.db.get_session_details(sid)["parameters"].get("durdurma_nedeni") or {}).get("value")
    assert reason == "olcum_yavas"


@pytest.mark.parametrize("model, organ", sim.MODELS)
def test_a_drive_that_never_starts_because_of_the_measurement_says_so(ns, monkeypatch, model, organ):
    from pemf_backend.common import translate as ceviri
    from pemf_backend.device import estop_latch

    sid = ns.db.start_session(treatment_mode="AI Pro", patient_name="Örnek 1")
    d = sim.SimulatedCabin(ns, measure_s=9.0, end_s=40.0)
    ns.air._ai_pro_loop(sim.install(ns, monkeypatch, d, model, organ, db_session_id=sid))
    assert d.first_drive is None
    assert ns.air._dogrulama["neden"] == ceviri.t("ai.pro.olcumYavas.baslamadi", dil="tr")
    warned = [str(m) for m, _tur in ns.bildirim]
    assert len(warned) == 1 and "başlamadı" in warned[0] and "çok uzun sürdü" in warned[0], warned
    assert estop_latch.kayip_duraklatmasi()["neden"] in ("yavas", ""), "seans kapandıysa temiz"


@pytest.mark.parametrize("model, organ", sim.MODELS)
def test_a_lost_target_is_not_blamed_on_the_computer(ns, monkeypatch, model, organ):
    """Hedef gerçekten kayboldu (ölçüm bitti, bulamadı): yavaş bilgisayarda da neden hedef / plakadır."""
    from pemf_backend.device import estop_latch

    seen = {}
    sim.run(
        ns, monkeypatch, model, organ, measure_s=4.4, lost_s=0.1, end_s=60.0,
        events=[(20.0, lambda: seen.update(estop_latch.kayip_duraklatmasi()))],
    )  # fmt: skip
    assert seen["neden"] == ("plaka" if model == "petri" else "hedef"), seen


def test_a_camera_that_hangs_is_not_blamed_on_the_measurement(ns, monkeypatch, times):
    """Ölçüm kısa sürmüş, kamera okuması asılı kalmış: bekçi durdurur ama "ölçüm çok uzun sürdü" DEMEZ."""
    from pemf_backend.device import estop_latch

    d = sim.SimulatedCabin(ns, measure_s=0.3, end_s=40.0)
    real, seen = d.read, {}

    def _read():
        if d.first_drive is not None and not seen:
            seen["hung"] = True
            d.advance(15.0)
            seen.update(estop_latch.kayip_duraklatmasi())
        return real()

    d.read = _read
    ns.air._ai_pro_loop(sim.install(ns, monkeypatch, d, "fantom", 1))
    assert seen["neden"] == "hedef", seen


@pytest.mark.parametrize("reason, said", [({"yavas": True}, "sinirina yetismedi"), ({}, "bulunamadi")])
def test_the_log_line_of_the_stop_names_the_same_reason(ns, caplog, reason, said):
    """Destek günlüğü okur: durma satırı da ekrandaki nedeni söyler; neden verilmediyse hedef kaybıdır."""
    ap.muhurlu_seans_yaz(ns.api)
    caplog.set_level(logging.WARNING, logger=ns.air.logger.name)
    ns.air._hedef_kaybi_stopu(4, bildir=True, **reason)
    lines = [r.getMessage() for r in caplog.records if "bobinler DURDURULDU" in r.getMessage()]
    assert len(lines) == 1 and said in lines[0], lines


# ── Telefon yolu ─────────────────────────────────────────────────────────────────────────────────────────────────────────
def _phone(ns, monkeypatch, *, prepare=0, **k):
    cabin = sim.SimulatedCabin(ns, end_s=1e9, **k)
    sim.install(ns, monkeypatch, cabin, "kedi", 2)
    if prepare:
        with monkeypatch.context() as mp:
            mp.setattr(ns.air, "_ai_pro_surus_muhru", lambda: None)
            for _ in range(prepare):
                cabin.frame_at = cabin.t
                ns.air._ai_relocalize = True
                assert ap.kare(ns).status_code == 200
        ns.air._ai_relocalize = True
    return cabin


def _frames(ns, cabin, n):
    for _ in range(n):
        cabin.frame_at = cabin.t
        assert ap.kare(ns).status_code == 200
        cabin.advance(1.5)


def test_phone_frames_are_measured_and_shortened_too(ns, monkeypatch):
    cabin = _phone(ns, monkeypatch, prepare=2, measure_s=9.0, short_s=1.0)
    assert cabin.short_measurements == 0, "hazırlık karesi kısa ölçüldü"
    _frames(ns, cabin, 8)
    assert cabin.first_drive is not None and cabin.first_stop is None, "telefon yolunda sürüş ölçüme yetişmedi"
    assert cabin.short_measurements == len(cabin.measured_at) - 2 >= 2


def test_phone_frames_that_come_too_late_say_why(ns, monkeypatch):
    from pemf_backend.device import estop_latch

    cabin = _phone(ns, monkeypatch, measure_s=9.0)
    _frames(ns, cabin, 4)
    assert cabin.first_drive is None
    assert estop_latch.kayip_duraklatmasi()["neden"] == "yavas"
    assert [m for m, _tur in ns.bildirim if "çok uzun sürdü" in str(m)], ns.bildirim


@pytest.mark.parametrize(
    "cabin_args, frames, expected",
    [({"measure_s": 9.0}, 4, "olcum_yavas"), ({"measure_s": 0.3, "lost_s": 4.0}, 14, "hedef_kaybi")],
)
def test_the_phone_path_writes_the_real_reason_into_the_session_record(ns, monkeypatch, cabin_args, frames, expected):
    """Ekranın söylediği neden ile seans kaydındaki neden aynıdır: "ölçüm yetişmedi" ile "hedef kayboldu" karışmaz."""
    sid = ns.db.start_session(treatment_mode="AI Pro", patient_name="Örnek 1")
    cabin = sim.SimulatedCabin(ns, end_s=1e9, **cabin_args)
    sim.install(ns, monkeypatch, cabin, "kedi", 2, db_session_id=sid)
    ns.air._surus_muhasebesi.basla(sid)
    _frames(ns, cabin, frames)
    assert ns.c.post("/api/ai/pro/stop").status_code == 200
    reason = (ns.db.get_session_details(sid)["parameters"].get("durdurma_nedeni") or {}).get("value")
    assert reason == expected


def _position_error(*a, **k):
    raise RuntimeError("benzetim: konum ölçümü hata verdi")


@pytest.mark.parametrize(
    "name, broken, frames",
    [
        ("_localize_organ", _position_error, 5),  # kayıp sayacı durdurur
        ("_localize_organ", _position_error, 1),  # telefon tek hatadan sonra kare göndermez → konum bekçisi durdurur
        ("_predict_and_drive", lambda *a: ([0.0] * 7, [0.0] * 7, 0.0), 5),  # doz modeli hatasının dönüşü
    ],
)
def test_a_phone_model_error_is_not_blamed_on_a_slow_computer(ns, monkeypatch, name, broken, frames):
    """Konum ölçümü ya da doz modeli HATA verdi, yavaşlık yok: ekrandaki ve kayıttaki neden hedef kaybıdır."""
    from pemf_backend.device import estop_latch

    sid = ns.db.start_session(treatment_mode="AI Pro", patient_name="Örnek 1")
    cabin = sim.SimulatedCabin(ns, measure_s=0.3, end_s=1e9)
    sim.install(ns, monkeypatch, cabin, "kedi", 2, db_session_id=sid)
    ns.air._surus_muhasebesi.basla(sid)
    _frames(ns, cabin, 2)
    assert cabin.first_drive is not None and cabin.first_stop is None
    monkeypatch.setattr(ns.air, name, broken)
    ns.air._ai_relocalize = True
    for _ in range(frames):
        cabin.frame_at = cabin.t
        ap.kare(ns)
        cabin.advance(0.5)
    if cabin.first_stop is None:
        cabin.advance(LIMIT_S)
    assert cabin.first_stop is not None, "aparat: hata durdurmadı"
    assert estop_latch.kayip_duraklatmasi()["neden"] == "hedef"
    assert not [m for m, _tur in ns.bildirim if "çok uzun sürdü" in str(m)], ns.bildirim
    assert ns.c.post("/api/ai/pro/stop").status_code == 200
    reason = (ns.db.get_session_details(sid)["parameters"].get("durdurma_nedeni") or {}).get("value")
    assert reason == "hedef_kaybi"


# ── Canlı durum: süre duruyor (H4) ───────────────────────────────────────────────────────────────────────────────────────
@pytest.mark.parametrize("model, organ", sim.MODELS)
def test_the_live_state_says_the_clock_stopped_as_soon_as_the_coils_do(ns, monkeypatch, model, organ):
    """Ölçüm takılır, bekçi durdurur: canlı durum döngünün dönmesini BEKLEMEDEN "süre duruyor" der ve geçen süre donar."""
    sid, seen = ns.db.start_session(treatment_mode="AI Pro", patient_name="Örnek 1"), {}
    d = sim.SimulatedCabin(ns, measure_s=0.3, end_s=60.0)
    monkeypatch.setattr(ns.ls, "time", ns.ls.time)

    def _look(name):
        return lambda: seen.update({name: ns.ls.aktif_tedavi_kopyasi()})

    d.events = [
        (3.0, _look("driving")),
        (4.0, lambda: setattr(d, "measure_s", 40.0)),
        (18.0, _look("stopped")),
        (30.0, _look("later")),
    ]
    ns.air._ai_pro_loop(sim.install(ns, monkeypatch, d, model, organ, db_session_id=sid))
    assert seen["driving"]["sureIsliyor"] is True, seen["driving"]
    assert d.first_stop - d.first_drive < 18.0, "aparat: bekçi durdurmadı"
    assert seen["stopped"]["sureIsliyor"] is False, "bobinler durdu, canlı durum süre işliyor diyor"
    assert seen["stopped"]["elapsedSec"] == seen["later"]["elapsedSec"] == int(d.first_stop - d.first_drive)


def test_the_live_state_stops_on_the_phone_path_too(ns, monkeypatch):
    sid = ns.db.start_session(treatment_mode="AI Pro", patient_name="Örnek 1")
    cabin = sim.SimulatedCabin(ns, measure_s=0.3, lost_s=4.0, end_s=1e9)
    sim.install(ns, monkeypatch, cabin, "kedi", 2, db_session_id=sid)
    ns.air._surus_muhasebesi.basla(sid)
    _frames(ns, cabin, 2)
    assert ns.ls.aktif_tedavi_kopyasi()["sureIsliyor"] is True
    _frames(ns, cabin, 12)
    assert cabin.first_stop is not None, "aparat: hedef kaybı durdurmadı"
    assert ns.ls.aktif_tedavi_kopyasi()["sureIsliyor"] is False


def test_other_sessions_do_not_carry_the_clock_flag(ns):
    ls = ns.ls
    assert ls.aktif_tedavi_kopyasi()["sureIsliyor"] is None
    try:
        ls.update_live_session_state(is_active=True, mode="Manuel", duration_sec=600)
        assert ls.aktif_tedavi_kopyasi()["sureIsliyor"] is None, "elle seansta süre durmaz; alan boş kalır"
        ls.update_live_session_state(is_active=True, mode="AI Pro", sure_isliyor=False)
        assert ls.aktif_tedavi_kopyasi()["sureIsliyor"] is False
        assert ls.sure_durdu(5.0) is False, "zaten duran süre yeniden yayınlandı"
    finally:
        ls.update_live_session_state(is_active=False)
    assert ls.aktif_tedavi_kopyasi()["sureIsliyor"] is None
    assert ls.sure_durdu(5.0) is False, "seans yokken canlı durum yazıldı"


# ── Süre defteri ─────────────────────────────────────────────────────────────────────────────────────────────────────────
def test_preparation_decides_and_a_later_preparation_decides_again(times, clock):
    for s in (6.0, 6.0, 1.0):  # tek hızlı ölçüm kararı bozmaz
        assert _measure(times, clock, s) is False, "hazırlık kısa ölçüldü"
    assert times.shortens("petri") and not times.shortens("fantom")
    assert _measure(times, clock, 1.0, driving=True) is True
    _measure(times, clock, 1.0)
    assert not times.shortens("petri"), "bilgisayar hızlandı, karar yenilenmedi"
    assert _measure(times, clock, 1.0, driving=True) is False


def test_measurements_without_a_target_do_not_decide(times, clock):
    """Boş kabinde petri bütün kademeleri dener ve uzun sürer: o süre sürüşü anlatmaz."""
    for _ in range(3):
        _measure(times, clock, 9.0, found=False)
    assert not times.shortens("petri")


def test_a_failed_measurement_still_counts_and_leaves_no_trace(times, clock):
    with pytest.raises(RuntimeError), times.measure("kedi", driving=True):
        clock["t"] += 5.0
        raise RuntimeError("poz bulunamadı")
    assert times.too_slow() and times.shortens("kedi")
    with times.measure("kedi", driving=True):
        assert times.short_now() is True
    assert times.short_now() is False, "kısa ölçüm bayrağı ölçümden sonra kaldı"
    assert not times.too_slow()


def test_a_running_measurement_counts_as_slow_before_it_ends(times, clock):
    with times.measure("kedi", driving=True):
        clock["t"] += times.LIMIT_S
        assert not times.too_slow()
        clock["t"] += 0.1
        assert times.too_slow()


def test_preparation_does_not_leave_a_slow_mark_on_the_drive(times, clock):
    _measure(times, clock, 9.0, driving=True)
    assert times.too_slow()
    _measure(times, clock, 9.0)
    assert not times.too_slow(), "önceki seansın yavaş ölçümü yeni sürüşe taşındı"


def test_the_duration_is_written_to_the_log_but_not_every_time(times, clock, caplog):
    caplog.set_level(logging.INFO, logger=times.logger.name)
    for _ in range(3):
        _measure(times, clock, 1.0)
        clock["t"] += 2.0
    assert [r.message for r in caplog.records] == [
        "AI Pro konum ölçümü (petri, hazırlık, tam): 1.0 sn · son 1 ölçümün ortancası 1.0, en uzunu 1.0 sn"
    ]
    clock["t"] += times.LOG_EVERY_S
    _measure(times, clock, 2.0)
    assert caplog.records[-1].message.endswith(
        "(petri, hazırlık, tam): 2.0 sn · son 3 ölçümün ortancası 1.0, en uzunu 2.0 sn"
    )
    _measure(times, clock, 5.0, driving=True)  # hazırlıktan sürüşe geçiş + sınır aşıldı → beklemeden yazılır
    last = caplog.records[-1]
    assert last.levelno == logging.WARNING and "sürüş, tam): 5.0 sn" in last.message, last.message
    assert last.message.endswith("sürüş sınırı 4.5 sn AŞILDI")
    _measure(times, clock, 9.0)
    assert caplog.records[-1].levelno == logging.INFO, "hazırlıkta sınır yok"


@pytest.mark.parametrize(
    "found, fresh, slow, late",
    [
        (True, False, True, True),
        (False, False, True, False),  # hedef yok: neden hedef kaybı
        (True, True, True, False),  # yavaş ama konum hâlâ taze: sürüş durmaz
        (True, False, False, False),  # konum başka nedenle bayat (kare geç geldi): bilgisayar suçlanmaz
    ],
)
def test_only_a_found_target_measured_too_late_is_blamed_on_the_computer(ns, monkeypatch, found, fresh, slow, late):
    monkeypatch.setattr(ns.air, "_konum_taze_mi", lambda _t: fresh)
    monkeypatch.setattr(ns.air._olcum_suresi, "too_slow", lambda: slow)
    assert ns.air._gec_olculdu(found, 0.0) is late


@pytest.fixture()
def providers(monkeypatch):
    """Sağlayıcılar gerçek; hat, işaret araması ve kısa ölçüm kararı elde."""
    from pemf_backend.ai import ai_pro_target as hedef

    state = types.SimpleNamespace(hedef=hedef, short=False, marker=0, lines=[], step=None, method="kd_ayar_gudumlu")
    monkeypatch.setattr(hedef._olcum_suresi, "short_now", lambda: state.short)
    monkeypatch.setattr(hedef, "isaret_tazele", lambda _f: setattr(state, "marker", state.marker + 1))

    class _Line:
        def __init__(self, _cfg, **_k):
            state.lines.append(self)

        def process_image(self, _frame, **_k):
            self.kabul_kademesi = state.step
            found = {"detect_method": state.method}
            return types.SimpleNamespace(success=state.method != "", error="x", phantom_detection=found), {}

    state.cache = {"cls": _Line, "cfg": None, "yolo_path": None, "yolo": None}

    def make(cls):
        provider = cls()
        monkeypatch.setattr(provider, "_onbellek", lambda: state.cache)
        monkeypatch.setattr(provider, "_overlay", lambda *_a: None)
        monkeypatch.setattr(provider, "_adaylar", lambda _r: [])
        return provider

    state.make = make
    return state


def test_the_plate_line_is_told_to_measure_short_and_which_step_to_try(providers):
    s = providers.make(providers.hedef.PetriSaglayici)
    providers.hedef.odak_ayarla(s, {"doz_mT": 0.3, "kip": "KUYUCUK"}, "Kuyu C3")
    frame = np.zeros((8, 8, 3), np.uint8)
    providers.step = 2
    s.localize(frame, 0)
    assert providers.lines[-1].kisa_olcum is False and len(providers.lines[-1].kademe_sirasi) == 2
    providers.short, providers.step = True, None
    steps = []
    for _ in range(3):  # kapıdan geçmeyen her ölçüm sonrakini sıradaki kademeye geçirir
        s.localize(frame, 0)
        assert providers.lines[-1].kisa_olcum is True
        steps.append(providers.lines[-1].kademe_sirasi)
    providers.step = 0
    s.localize(frame, 0)
    s.localize(frame, 0)
    steps.append(providers.lines[-1].kademe_sirasi)
    assert steps == [(2,), (0,), (2,), (0,)]


def test_the_phantom_line_starts_with_the_way_that_found_it_last(providers):
    s = providers.make(providers.hedef.FantomSaglayici)
    frame = np.zeros((8, 8, 3), np.uint8)
    seen = []
    for short, method in ((False, "kd_ayar_gudumlu"), (True, ""), (True, "v2_yapili"), (True, "x")):
        providers.short, providers.method = short, method
        s.localize(frame, 0)
        seen.append((providers.lines[-1].kisa_olcum, providers.lines[-1].ayar_gudumlu_once))
    # bulunamayan kare son yolu unutturmaz; başka yolla bulununca sıra değişir
    assert seen == [(False, False), (True, True), (True, True), (True, False)]


@pytest.mark.parametrize("short", [False, True])
def test_the_marker_pose_is_refreshed_only_in_full_measurements(providers, monkeypatch, short):
    from pemf_backend.api import ai_router as air

    providers.short = short
    frame = np.zeros((8, 8, 3), np.uint8)
    monkeypatch.setattr(air, "ai_service_enabled", lambda: False)
    monkeypatch.setattr(air, "_localize_organ_cpu", lambda *_a: (False, 0.0, 0.0, 0.0, 0.0, None, False, None))
    providers.make(providers.hedef.PetriSaglayici).localize(frame, 0)
    providers.hedef.KediSaglayici().localize(frame, 2)
    assert providers.marker == (0 if short else 2)


def test_only_the_shown_preview_panel_is_drawn(providers):
    asked, ctx = [], {"img_und": np.zeros((4, 4, 3), np.uint8)}

    def _panels(_ctx, _result, *, lang, only):
        asked.append(only)
        return {only: np.zeros((4, 4, 3), np.uint8)}

    for cls in (providers.hedef.PetriSaglayici, providers.hedef.FantomSaglayici):
        assert cls()._overlay(types.SimpleNamespace(render_panels=_panels), ctx, None) is not None
    assert asked == ["04_classify", "04_tumors"]


def test_the_marker_is_not_searched_again_while_short(ns, monkeypatch, times, clock):
    """Kalite engeli kalkınca işaret pozu tazelenir; yavaş bilgisayarda bu, karenin ölçümünü geciktirir → atlanır."""
    calls = []
    monkeypatch.setattr(ns.air, "_isaret_zorla", lambda f: calls.append(1))
    for full, expected in ((1.0, 1), (6.0, 0)):
        calls.clear()
        cabin = sim.SimulatedCabin(ns, measure_s=full, short_s=0.5, end_s=20.0 + 2 * full)
        seal = sim.install(ns, monkeypatch, cabin, "petri", 1)
        for _ in range(2):
            ns.air._olculu_lokalize(np.zeros((4, 4, 3), np.uint8), 1, surus=False) if cabin.read()[0] else None
        once = {"n": 0}

        def _back(frame, once=once):
            once["n"] += 1
            return once["n"] == 1

        monkeypatch.setattr(ns.air, "_kalite_dondu_mu", _back)
        ns.air._ai_pro_loop(seal)
        assert len(calls) == expected, (full, calls)


def test_the_reason_text_is_built_after_the_stop_and_outside_the_target_lock(ns, monkeypatch):
    """H4 ikinci tur: metin `_session_lock` alıyor; `_dogrulama_kilit` tutulurken üretilirse ters sıra bir gün iki kilidi de bekletirdi."""
    order = []
    real = ns.air._olcum_yavas_metni
    monkeypatch.setattr(ns.api, "_stop_session_coils", lambda coils: order.append("stop") or [])
    monkeypatch.setattr(
        ns.air, "_olcum_yavas_metni", lambda *a: order.append(("text", ns.air._dogrulama_kilit.locked())) or real(*a)
    )
    ns.air._dogrulama_sifirla()
    ns.air._hedef_kaybi_stopu(4, bildir=False, yavas=True)
    assert order[:2] == ["stop", ("text", False)]
    assert ns.air._dogrulama["neden"] == real()
