# -*- coding: utf-8 -*-
"""BG76 (GK3 A09, YÜKSEK · Y472 (3) · Y776): AI Pro'da hedef kaybolunca bobinler EN GEÇ 10 sn'de durur.

ÖLÇÜLEN KUSUR (kart benzetimi, 2.4.3): plaka kabinden çıkınca bobinler 8,3–16,1 sn sonra duruyordu. Sürüş sırasında konum 10 sn'de bir
ölçülüyor, aradaki turlarda ESKİ ölçüm "doğrulandı" sayılıp 8 sn'lik sayacı baştan başlatıyordu; plaka ölçümden hemen sonra çıkarsa iki
süre toplanıyordu. Kedi ve fantom yolunda da konum 10 sn'de bir ölçülüyordu.

SÖZLEŞME: sayaç hedefin gerçekten GÖRÜLDÜĞÜ son karenin çekim anından sayılır; 8 sn dolunca STOP. Ölçüm uzun sürse, kamera ya da ölçüm
takılsa bile bobinler görülen son kareden sonra 10 sn'yi aşmaz (ayrı bekçi iş parçacığı). Kısa gölge (3 sn) petride sürüşü KESMEZ; hedef
hep görünürken yavaş ölçüm de kesmez. Durduktan sonra yalnız operatörün Sürdür'ü başlatır (Y521, değişmez).

KAPI: GERÇEK `_ai_pro_loop` + GERÇEK `HardwareController` (kayıtçı kart). Saat benzetim: kamera, ölçüm ve tur uykusu onu ilerletir; bekçi
turu her 0,1 benzetim saniyesinde koşar (iş parçacığının yerine). Bekçinin gerçek iş parçacığı ayrı testte.
"""

from __future__ import annotations

import asyncio
import threading

import numpy as np
import pytest

from pemf_testkit import ai_pro_rig as ap
from pemf_testkit import ai_pro_simulated_cabin as sim
from pemf_testkit.recorder_hardware import gercek_hc

SINIR_S = 10.0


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


# Kaybolma anı ölçüm düzenine göre her yere düşer; ölçüm süreleri: hızlı bilgisayar · yavaş · kedi modelinin üst ucu.
@pytest.mark.parametrize("olcum_s", [0.3, 1.5, 4.0])
@pytest.mark.parametrize("kayip_s", [0.2, 1.1, 2.6, 3.4, 7.2, 10.3, 11.1])
@pytest.mark.parametrize("model, organ", sim.MODELS)
def test_coils_stop_within_ten_seconds_after_the_target_leaves(ns, monkeypatch, model, organ, kayip_s, olcum_s):
    d = sim.run(ns, monkeypatch, model, organ, measure_s=olcum_s, lost_s=kayip_s, end_s=40.0)
    assert d.first_stop is not None, "hedef kayboldu, bobinler HİÇ durmadı"
    gecen = d.first_stop - (d.first_drive + kayip_s)
    assert gecen <= SINIR_S, f"{model}: hedef kaybolduktan {gecen:.1f} sn sonra durdu (sınır {SINIR_S:.0f} sn)"
    assert not ap.calisan(ns), "durduktan sonra yeniden sürüldü (Y521: yalnız operatör Sürdür'ü)"


@pytest.mark.parametrize("olcum_s", [0.3, 1.5, 4.0])
@pytest.mark.parametrize("model, organ", sim.MODELS)
def test_a_visible_target_is_never_interrupted(ns, monkeypatch, model, organ, olcum_s):
    d = sim.run(ns, monkeypatch, model, organ, measure_s=olcum_s, end_s=60.0)
    calisiyordu_mu = d.first_stop is None or d.first_stop - d.t0 > 60.0
    assert calisiyordu_mu, f"{model}: hedef hep görünürken sürüş {d.first_stop - d.first_drive:.1f}. sn'de kesildi"
    assert not ns.bildirim, ns.bildirim


@pytest.mark.parametrize("model, organ", sim.MODELS)
def test_a_short_shadow_does_not_stop_the_session(ns, monkeypatch, model, organ):
    """El / gölge 1,5 sn geçer: tek kötü ölçüm sürüşü durdurmaz (operatörün Sürdür'e basması gerekmez)."""
    d = sim.run(ns, monkeypatch, model, organ, measure_s=0.3, lost_s=2.6, back_s=4.1, end_s=30.0)
    assert d.first_stop is None or d.first_stop - d.t0 > 30.0, f"{model}: 1,5 sn'lik gölgede sürüş kesildi"


def test_a_fixed_plate_survives_a_three_second_shadow(ns, monkeypatch):
    d = sim.run(ns, monkeypatch, "petri", 1, measure_s=0.7, lost_s=2.6, back_s=5.6, end_s=30.0)
    assert d.first_stop is None or d.first_stop - d.t0 > 30.0, "petride 3 sn'lik gölgede sürüş kesildi (tolerans 8 sn)"


def test_the_plate_is_given_the_full_eight_seconds(ns, monkeypatch):
    """Durma erken de gelmez: görülen son kareden 8 sn dolmadan petri bobinleri kapanmaz (ekran "8 sn" diyor)."""
    d = sim.run(ns, monkeypatch, "petri", 1, measure_s=0.3, lost_s=0.2, end_s=30.0)
    assert d.first_stop - d.first_drive >= 7.0, f"{d.first_stop - d.first_drive:.1f} sn'de durdu"


def test_the_position_is_measured_often_enough_while_driving(ns, monkeypatch):
    d = sim.run(ns, monkeypatch, "petri", 1, measure_s=0.3, end_s=40.0)
    aralik = np.diff(d.measured_at)
    assert max(aralik) <= 4.0, f"sürüş sırasında iki ölçüm arası {max(aralik):.1f} sn"


@pytest.mark.parametrize("model, organ", [m for m in sim.MODELS if m[0] != "petri"])
def test_each_lost_turn_is_a_new_measurement(ns, monkeypatch, model, organ):
    """Üç kayıp turda duran modellerde her tur AYRI ölçümdür: tek kötü ölçüm yinelenip sürüşü durdurmaz."""
    d = sim.run(ns, monkeypatch, model, organ, measure_s=0.3, lost_s=2.6, end_s=30.0)
    kayip = [t for t in d.measured_at if d.first_drive + 2.6 <= t <= d.first_stop]
    assert len(kayip) >= 3, f"{model}: {len(kayip)} ölçümle durdu"


@pytest.mark.parametrize("model, organ", sim.MODELS)
def test_a_measurement_that_hangs_does_not_extend_the_limit(ns, monkeypatch, model, organ):
    """Ürünün gerçek sınırıyla: sürüş başladıktan sonraki ölçüm hiç dönmezken de görülen son kareden 10 sn dolmadan durulur."""
    d = sim.SimulatedCabin(ns, measure_s=0.3, lost_s=0.2, end_s=40.0)
    d.events = [(0.1, lambda: setattr(d, "measure_s", 60.0))]
    ns.air._ai_pro_loop(sim.install(ns, monkeypatch, d, model, organ))
    assert d.first_stop is not None, f"{model}: ölçüm takıldı, bobinler HİÇ durmadı"
    assert d.first_stop - (d.first_drive + 0.2) <= SINIR_S, (
        f"{model}: {d.first_stop - d.first_drive:.1f} sn sonra durdu"
    )


@pytest.mark.parametrize("model, organ", sim.MODELS)
def test_a_position_older_than_the_limit_is_never_driven(ns, monkeypatch, model, organ):
    """Ölçüm 9 sn sürerse elindeki konum 9 sn önceki karenindir → bobin hiç sürülmez."""
    d = sim.SimulatedCabin(ns, measure_s=9.0, end_s=40.0)
    ns.air._ai_pro_loop(sim.install(ns, monkeypatch, d, model, organ))
    assert len(d.measured_at) >= 3, "aparat: ölçüm yapılmadı"
    assert d.first_drive is None, f"{model}: 9 sn önceki konumla bobin sürüldü"


def test_the_guard_ends_with_the_session(ns, monkeypatch):
    d, bitti = sim.SimulatedCabin(ns, measure_s=0.3, end_s=3.0), threading.Event()
    muhur = sim.install(ns, monkeypatch, d, "petri", 1)
    monkeypatch.setattr(ns.air, "_dogrulama_bekcisi_baslat", lambda *a, **k: bitti)
    ns.air._ai_pro_loop(muhur)
    assert bitti.is_set(), "seans bitti, bekçi iş parçacığına haber verilmedi"


# ── Ölçüm / kamera takılırsa: bekçinin GERÇEK iş parçacığı ────────────────────────────────────────────────────────────────
def test_coils_stop_even_when_the_measurement_never_returns(ns, monkeypatch):
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef
    from pemf_backend.device import estop_latch

    from pemf_testkit.shared.ODD_B1_petri_fixed_sample_plan_tolerance_Y300 import _SahteKamera

    takil, sayi = threading.Event(), {"n": 0}

    def _lok(kare, oid):
        sayi["n"] += 1
        if sayi["n"] > 1:
            takil.wait(20)
        return (True, 10.0, 20.0, 30.0, 0.9, None, True, None)

    monkeypatch.setattr(ns.air.cv2, "VideoCapture", _SahteKamera)
    monkeypatch.setattr(ai_pro_hedef.KediSaglayici, "yukle", lambda self: None)
    monkeypatch.setattr(ns.air, "_kedi_aipro_surus_acik", lambda: True)
    monkeypatch.setattr(ns.air, "_localize_organ", _lok)
    monkeypatch.setattr(ns.air, "_SEANS_OLCUM_ARALIGI_S", 0.0, raising=False)
    monkeypatch.setattr(ns.air, "_DOGRULAMA_AZAMI_S", 2.5, raising=False)
    try:
        _pid, r = ap.onayli_baslat(ns, organ=2, model="kedi")
        assert r.status_code == 200, r.text[:300]
        assert ap.bekle(lambda: bool(ap.calisan(ns)), 6), "aparat: sürüş başlamadı"
        assert ap.bekle(lambda: sayi["n"] > 1, 6), "aparat: ikinci ölçüm başlamadı"
        assert ap.bekle(lambda: not ap.calisan(ns), 6), "ölçüm takılı kaldı, bobinler enerjili kaldı"
        assert estop_latch.kayip_duraklatmasi()["neden"] == "hedef"
        takil.set()
        assert not ap.bekle(lambda: bool(ap.calisan(ns)), 2.5), "takılan ölçüm dönünce sürüş kendiliğinden başladı"
    finally:
        takil.set()
        ns.air._ai_loop_active = False
        ap.dongu_bitir(ns.air)
    assert not [t for t in threading.enumerate() if t.name == "ai-pro-dogrulama"], "bekçi iş parçacığı seansla bitmedi"


# ── Telefon karesi yolu (`/frame`) aynı kurala uyar ──────────────────────────────────────────────────────────────────────
@pytest.mark.parametrize("kayip_s", [0.2, 1.6, 9.0])
def test_phone_frames_follow_the_same_limit(ns, monkeypatch, kayip_s):
    dunya = sim.SimulatedCabin(ns, measure_s=0.3, lost_s=kayip_s, end_s=1e9)
    sim.install(ns, monkeypatch, dunya, "kedi", 2)
    for _ in range(30):
        dunya.frame_at = dunya.t
        assert ap.kare(ns).status_code == 200
        dunya.advance(1.5)  # panel kareyi ~1,5 sn'de bir gönderir
        if dunya.first_stop is not None:
            break
    assert dunya.first_stop is not None, "hedef kayboldu, telefon yolunda bobinler HİÇ durmadı"
    gecen = dunya.first_stop - (dunya.first_drive + kayip_s)
    assert gecen <= SINIR_S, f"telefon yolu: hedef kaybolduktan {gecen:.1f} sn sonra durdu"


@pytest.mark.parametrize("model, organ", sim.MODELS)
def test_resume_is_not_undone_by_the_old_sighting(ns, monkeypatch, model, organ):
    """Operatör Sürdür'e bastı, döngü henüz yeni kare almadı: bekçi ESKİ görülme anıyla sürüşü yeniden duraklatmaz."""
    from pemf_backend.device import estop_latch

    durum = {}

    def _surdur():
        durum["once"] = estop_latch.kayip_duraklatmasi()["aktif"]
        durum["yanit"] = ns.c.post("/api/ai/pro/surdur", json={"onay": True}).status_code
        ns.air._dogrulama_bekcisi_turu(lambda: True)
        durum["sonra"] = estop_latch.kayip_duraklatmasi()["aktif"]

    d = sim.run(
        ns, monkeypatch, model, organ, measure_s=0.3, lost_s=5.0, back_s=20.0, events=[(40.0, _surdur)], end_s=60.0
    )
    assert durum == {"once": True, "yanit": 200, "sonra": False}, durum
    assert d.driven_s >= 20.0, f"Sürdür'den sonra sürmedi (toplam {d.driven_s:.1f} sn)"


def test_a_frame_from_an_older_session_does_not_count_as_a_loss(ns, monkeypatch):
    ap.muhurlu_seans_yaz(ns.api)
    monkeypatch.setattr(ns.air, "_ai_relocalize", False)
    assert ns.air._frame_kaybi({"onay": "eski-onay"}) == (0, False)
    assert ns.air._ai_relocalize is False and ns.air._dogrulama["kayip"] is False


@pytest.mark.parametrize("past_limit_s, stops", [(0.0, True), (-0.1, False)])
def test_a_phone_frame_stops_at_the_limit_itself(ns, monkeypatch, past_limit_s, stops):
    """Tek kayıp karede durdurma nedeni süredir: sınır anının KENDİSİ durdurur, hemen öncesi durdurmaz."""
    ap.muhurlu_seans_yaz(ns.api)
    monkeypatch.setattr(ns.air, "_ai_relocalize", False)
    monkeypatch.setattr(ns.air, "_gorulmeyeli_s", lambda: ns.air._SABIT_NUMUNE_TOLERANS_S + past_limit_s)
    assert ns.air._frame_hedef_durumu({"onay": "test-onay"}, True) == 0  # sayaç sıfırdan başlar
    assert ns.air._frame_kaybi({"onay": "test-onay"}) == (1, stops)


@pytest.mark.parametrize("past_limit_s", [0.0, -0.1])
def test_the_loop_stops_at_the_limit_itself(ns, monkeypatch, past_limit_s):
    """Döngünün kendi kuralı (konum bekçisi susturulmuş): sınır anında ilk kayıp turda, öncesinde kayıp sayacıyla durdurur."""
    streaks, real = [], ns.air._hedef_kaybi_stopu
    monkeypatch.setattr(ns.air, "_hedef_kaybi_stopu", lambda seri, **k: streaks.append(seri) or real(seri, **k))
    monkeypatch.setattr(ns.air, "_dogrulama_bekcisi_turu", lambda gecerli: False)
    monkeypatch.setattr(ns.air, "_gorulmeyeli_s", lambda: ns.air._SABIT_NUMUNE_TOLERANS_S + past_limit_s)
    d = sim.run(ns, monkeypatch, "kedi", 2, measure_s=0.3, lost_s=2.0, end_s=20.0)
    assert d.first_drive is not None and d.first_stop is not None
    assert streaks[0] == (1 if past_limit_s == 0.0 else ns.air._AI_LOST_STOP_STREAK), streaks


def test_phone_frames_report_an_unconfirmed_stop_at_once_and_then_every_n_frames(ns, monkeypatch):
    """STOP her kayıp karede yinelenir. "Durdurma teyit edilemedi" haberi İLK STOP'la gider, sonra N karede bir (alarm yorgunluğu)."""
    events = []
    monkeypatch.setattr(ns.api, "_stop_session_coils", lambda ids, *a, **k: events.append("stop") or [3])
    monkeypatch.setattr(ns.api, "_bildir_teyitsiz_stop", lambda failed, *a, **k: events.append(("notice", failed)))
    ap.muhurlu_seans_yaz(ns.api)
    n = ns.air._AI_LOST_STOP_STREAK
    for streak in range(n, 2 * n + 1):
        asyncio.run(ns.air._frame_kayip_stopu("hedef bulunamadı", streak))
    assert events == ["stop", ("notice", [3])] + ["stop"] * n + [("notice", [3])]


def test_the_rig_leaves_no_trace_on_the_shared_providers(ns):
    """Sağlayıcılar tekildir: benzetim kabini yamasını nesnede bırakırsa sonraki testin sınıf yaması sessizce etkisiz kalır."""
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef

    once = {ad: dict(vars(s)) for ad, s in ai_pro_hedef.SAGLAYICILAR.items()}
    with pytest.MonkeyPatch.context() as mp:
        sim.install(ns, mp, sim.SimulatedCabin(ns, measure_s=0.3, end_s=1.0), "petri", sim.MODELS[0][1])
        assert "yukle" in vars(ai_pro_hedef.SAGLAYICILAR["petri"]), "aparat modeli yamalamadı"
    assert {ad: dict(vars(s)) for ad, s in ai_pro_hedef.SAGLAYICILAR.items()} == once
