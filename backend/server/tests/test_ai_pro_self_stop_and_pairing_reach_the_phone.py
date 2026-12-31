# -*- coding: utf-8 -*-
"""DS-05 (2.4.4 · INC-D-82 / K-d63, K-d36, K-d37) — "AI Pro kendiliğinden durdu" (BLD-6) ve "yeni cihaz eşleşti" (BLD-8) telefona gider.

KUSUR: tür tablosunda ikisi de vardı, çağıranlar `meta` vermiyordu → haber yalnız zildeydi. Üstelik hedef / kamera kaybıyla ONAYLI
durma hiç haber üretmiyordu: bobinler durmuş, seans açık kalmış, operatör odada değilse bunu bilmiyordu.
SÖZLEŞME: her kayıp duraklatması için TEK haber (yinelenen STOP yeni haber üretmez, Sürdür'den sonraki yeni kayıp üretir); nedeni tek
cümleyle söyler; STOP doğrulanamadıysa "durduruldu" DENMEZ (o olayın haberi BLD-1); bildirim katmanı bozulsa da STOP ve döngü sürer.
GERÇEK: onay akışı, `_ai_pro_loop`, `/frame`, HardwareController, `live_state._bildir`; sahte yalnız kamera, konum ve doz modeli.
"""

from __future__ import annotations

import numpy as np
import pytest

from pemf_testkit import ai_pro_rig as ap


class _Camera:
    ok = True

    def __init__(self, *a, **k):
        pass

    def isOpened(self):  # noqa: N802
        return True

    def read(self):
        return (True, np.zeros((8, 8, 3), dtype=np.uint8)) if _Camera.ok else (False, None)

    def release(self):
        pass


def _record(monkeypatch, ns):
    sent = []
    monkeypatch.setattr(ns.ls, "_ws_broadcast_sync", lambda m: sent.append(m))
    monkeypatch.setattr(ns.ls, "_cihaz_son", {})
    monkeypatch.setattr(ns.ls, "_son_bildirim", {})
    monkeypatch.setattr(
        ns.api, "_push_notification", ns.ls._push_notification
    )  # aparat onu sayaçla değiştirir; burada GERÇEK
    return sent


def _phone(ns) -> list:
    return [m["data"] for m in ns.sent if m.get("type") == "cihaz_bildirimi" and m["data"]["tur"] != "ACIL-DURDUR"]


@pytest.fixture
def rig(monkeypatch, tmp_path):
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef
    from pemf_backend.device import live_state

    from pemf_testkit.recorder_hardware import gercek_hc

    ns = ap.kur(monkeypatch, tmp_path, dongu_noop=False)
    ns.ls = live_state
    ns.state = {"found": True}
    _Camera.ok = True
    monkeypatch.setattr(ai_pro_hedef.KediSaglayici, "yukle", lambda self: None)
    monkeypatch.setattr(ns.air, "_ORGAN_LOCALIZE_INTERVAL_S", 0.0)
    monkeypatch.setattr(ns.air, "KAMERA_YENIDEN_ACMA_SN", 0.1)
    monkeypatch.setattr(ns.air.cv2, "VideoCapture", _Camera)
    monkeypatch.setattr(ns.air, "_localize_organ", lambda f, o: (ns.state["found"], 10.0, 20.0, 30.0, 0.9, None, True))
    ns.sent = _record(monkeypatch, ns)
    try:
        with gercek_hc() as hc:
            monkeypatch.setattr(ns.api.state, "hardware", hc)
            ns.hc = hc
            yield ns
    finally:
        ns.air._ai_loop_active = False
        ap.dongu_bitir(ns.air)
        ns.geri()


def _start(ns):
    _pid, r = ap.onayli_baslat(ns)
    assert r.status_code == 200, r.text[:300]
    assert ap.bekle(lambda: bool(ap.calisan(ns)), 8), "aparat: döngü bobini sürmedi"
    ns.sent.clear()


def _stops(ns) -> list:
    return [n for n in _phone(ns) if n["tur"] == "BLD-6"]


def test_target_loss_sends_one_notice_and_a_new_loss_after_resume_sends_another(rig):
    _start(rig)
    rig.state["found"] = False
    assert ap.bekle(lambda: ap.calisan(rig) == [] and bool(_stops(rig)), 8), rig.sent
    ap.bekle(lambda: False, 3.4)  # duraklatmada STOP her turda yinelenir
    first = _stops(rig)
    assert len(first) == 1 and first[0]["tekrar"] == 1, first
    assert first[0]["kanal"] == "seans" and first[0]["duzey"] == "warning"
    tr, en = first[0]["mesajlar"]["tr"], first[0]["mesajlar"]["en"]
    assert "hedef kayboldu" in tr and "Bobinler durduruldu" in tr and "Sürdür" in tr and "Bitir" in tr, tr
    assert "the target was lost" in en and "coils were stopped" in en and "Resume" in en and "End" in en, en
    bell = [m["data"]["message"] for m in rig.sent if m.get("type") == "notification"]
    assert bell.count(tr) == 1, bell
    rig.state["found"] = True
    assert rig.c.post("/api/ai/pro/surdur", json={"onay": True}).status_code == 200
    assert ap.bekle(lambda: bool(ap.calisan(rig)), 4)
    rig.ls._cihaz_son.clear()
    rig.state["found"] = False
    assert ap.bekle(lambda: len(_stops(rig)) == 2, 8), "Sürdür'den sonraki yeni kayıp haber vermedi"


def test_camera_loss_names_the_camera(rig):
    _start(rig)
    _Camera.ok = False
    assert ap.bekle(lambda: bool(_stops(rig)), 8), rig.sent
    ap.bekle(lambda: False, 2.0)
    notes = _stops(rig)
    assert len(notes) == 1
    assert "kabin kamerasından görüntü gelmiyor" in notes[0]["mesajlar"]["tr"]
    assert "no picture from the cabin camera" in notes[0]["mesajlar"]["en"]


def test_unconfirmed_stop_sends_the_safety_notice_instead_until_the_stop_is_confirmed(rig, monkeypatch):
    """Teyitsizken "Bobinler durduruldu" demek yanlış güvence olur (INC-D-52): yalnız BLD-1. Sonraki turda teyit gelirse BLD-6 gider."""
    _start(rig)
    real = rig.api._stop_session_coils
    bad = {"on": True}
    monkeypatch.setattr(rig.api, "_stop_session_coils", lambda *a, **k: real(*a, **k) or ([1] if bad["on"] else []))
    rig.state["found"] = False
    assert ap.bekle(lambda: any(n["tur"] == "BLD-1" for n in _phone(rig)), 8)
    assert _stops(rig) == []
    bad["on"] = False
    assert ap.bekle(lambda: len(_stops(rig)) == 1, 4), "duraklatmadaki teyitli STOP haber vermedi"
    assert "hedef kayboldu" in _stops(rig)[0]["mesajlar"]["tr"]


def test_never_driven_session_is_not_told_that_coils_were_stopped(rig, monkeypatch):
    monkeypatch.setattr(rig.air._surus_muhasebesi, "surdu_mu", lambda sid: False)
    from pemf_backend.device import estop_latch

    estop_latch.kayip_nesli_artir(neden="hedef")
    rig.air._kendiliginden_durdu_bildir([])
    tr, en = (_stops(rig)[0]["mesajlar"][d] for d in ("tr", "en"))
    assert "sürüşü başlamadı" in tr and "durduruldu" not in tr and "Sürdür" in tr, tr
    assert "did not start" in en and "stopped" not in en, en


def test_dose_failure_is_named_as_the_reason(rig):
    from pemf_backend.device import estop_latch

    estop_latch.kayip_nesli_artir(neden="hedef")
    rig.air._kendiliginden_durdu_bildir([], doz=True)
    assert "doz modeli geçerli doz üretmedi" in _stops(rig)[0]["mesajlar"]["tr"]
    assert "the dose model did not produce a valid dose" in _stops(rig)[0]["mesajlar"]["en"]


def test_dose_failure_in_the_loop_reaches_the_phone_with_its_own_reason(rig, monkeypatch):
    _start(rig)
    monkeypatch.setattr(rig.air, "_predict_and_drive", lambda *a: ([0.0] * 7, [0.0] * 7, 0.0))
    assert ap.bekle(lambda: len(_stops(rig)) >= 2, 8), rig.sent
    texts = [n["mesajlar"]["tr"] for n in _stops(rig)]
    assert any("SÜRÜLMEDİ" in t for t in texts) and any("kendiliğinden durdu: doz modeli" in t for t in texts), texts
    assert not any("hedef kayboldu" in t for t in texts), texts


def test_mobile_frame_loss_also_reaches_the_phone(monkeypatch, tmp_path):
    from pemf_backend.device import live_state

    from pemf_testkit.recorder_hardware import gercek_hc

    ns = ap.kur(monkeypatch, tmp_path)
    ns.ls = live_state
    monkeypatch.setattr(ns.air, "_ORGAN_LOCALIZE_INTERVAL_S", 0.0)
    found = {"v": True}
    monkeypatch.setattr(ns.air, "_localize_organ", lambda f, o: (found["v"], 10.0, 20.0, 30.0, 0.9, None, True))
    ns.sent = _record(monkeypatch, ns)
    try:
        with gercek_hc() as hc:
            monkeypatch.setattr(ns.api.state, "hardware", hc)
            ns.hc = hc
            assert ap.onayli_baslat(ns)[1].status_code == 200
            assert ap.kare(ns).json().get("driven") is True
            found["v"] = False
            for _ in range(6):
                ap.kare(ns)
            assert ap.calisan(ns) == []
            notes = [n for n in _phone(ns) if n["tur"] == "BLD-6"]
            assert len(notes) == 1 and "hedef kayboldu" in notes[0]["mesajlar"]["tr"], notes
            assert ns.c.post("/api/ai/pro/surdur", json={"onay": True}).status_code == 200
            found["v"] = True
            assert ap.kare(ns).json().get("driven") is True
            monkeypatch.setattr(ns.air, "_predict_and_drive", lambda *a: ([0.0] * 7, [0.0] * 7, 0.0))
            for _ in range(3):
                ap.kare(ns)
            assert any("kendiliğinden durdu: doz modeli" in n["mesajlar"]["tr"] for n in _phone(ns)), ns.sent
    finally:
        ns.geri()


def test_fixed_sample_stop_reaches_the_phone_with_the_reason_of_the_panel(rig, monkeypatch):
    from pemf_backend.device import estop_latch

    monkeypatch.setattr(rig.api, "_stop_session_coils", lambda *a, **k: [])
    text = rig.air._sabit_numune_stopu(None, bildir=True)
    notes = _stops(rig)
    assert len(notes) == 1 and notes[0]["mesajlar"]["tr"] == text, notes
    assert estop_latch.kayip_duraklatmasi()["neden"] == "plaka", "aparat: plaka duraklatması kurulmadı"
    rig.air._duraklatma_stopu(True)  # duraklatmada STOP her turda yinelenir
    assert len(_stops(rig)) == 1, "plaka durması ikinci kez, başka bir nedenle haber verildi"
    rig.sent.clear()
    rig.ls._cihaz_son.clear()  # yoksa aynı haberin yineleme süzgeci ölçülür, teyit kuralı değil
    rig.ls._son_bildirim.clear()
    monkeypatch.setattr(rig.api, "_stop_session_coils", lambda *a, **k: [3])
    rig.air._sabit_numune_stopu(None, bildir=True)
    assert _stops(rig) == [] and [n["tur"] for n in _phone(rig)] == ["BLD-1"], (
        "teyitsiz STOP'ta telefona 'durduruldu' gitti"
    )


def test_no_drive_reasons_reach_the_phone(rig, monkeypatch):
    monkeypatch.setattr(rig.air, "_kabin_okunamaz_bildirilen", {"anahtar": None})
    monkeypatch.setattr(rig.air, "_doz_hatasi_bildirilen", {"anahtar": None})
    with rig.api._session_lock:
        rig.api._active_session["onay_kimligi"] = "ds05"
    rig.air._kabin_okunamaz_bildir()
    rig.air._doz_hatasi_bildir()
    texts = [n["mesajlar"]["tr"] for n in _stops(rig)]
    assert len(texts) == 2 and "kabin yapılandırması" in texts[0] and "doz modeli" in texts[1], texts


def test_broken_notice_layer_never_reaches_the_stop_path(rig, monkeypatch, caplog):
    from pemf_backend.device import estop_latch

    def _boom(*a, **k):
        raise RuntimeError("bildirim yok")

    monkeypatch.setattr(rig.api, "_bildir", _boom)
    estop_latch.kayip_nesli_artir(neden="hedef")
    rig.air._kendiliginden_durdu_bildir([])
    assert "kendiliğinden durdu" in caplog.text, "hata sessizce yutulmaz"


def _finish_by_itself(ns, monkeypatch):
    """Döngü süreyi KENDİ sayacıyla doldurur (süre bekçisi araya girmeden); döner: telefona giden türler."""
    _start(ns)
    monkeypatch.setattr(ns.api, "_tamamlandi_bildirilen", {"seans": None})
    ap.sureyi_doldur(ns)
    assert ap.bekle(lambda: not ns.air._ai_loop_active, 8)
    assert ap.dongu_bitir(ns.air) == 0 and ap.calisan(ns) == []
    return [n["tur"] for n in _phone(ns)]


def test_session_that_fills_its_own_time_is_announced_as_completed_once(rig, monkeypatch):
    """DS1 notu: süreyi süre bekçisinden önce döngü doldurursa "Seans tamamlandı" haberi hiç gitmiyordu."""
    from pemf_testkit.loop_one_turn import bir_tur_kos

    assert _finish_by_itself(rig, monkeypatch) == ["SEANS-BITTI"]
    bir_tur_kos(rig.api._session_duration_watchdog)
    assert [n["tur"] for n in _phone(rig)] == ["SEANS-BITTI"], "bekçi aynı seansı ikinci kez duyurmaz"


def test_the_watchdog_and_the_loop_seeing_the_same_end_announce_it_once(rig, monkeypatch):
    """İkisi aynı saniyede görürse haber TEK gider; sonraki seansın haberi yutulmaz, kimliksiz seans susturulmaz."""
    monkeypatch.setattr(rig.api, "_tamamlandi_bildirilen", {"seans": None})

    def announced(session_id):
        rig.sent.clear()
        rig.ls._cihaz_son.clear()  # yoksa bildirimin genel yineleme süzgeci ölçülür
        rig.ls._son_bildirim.clear()
        rig.api._seans_tamamlandi_bildir(session_id)
        return [n["tur"] for n in _phone(rig)]

    assert [announced(s) for s in ("a", "a", "b", None, None)] == [["SEANS-BITTI"], [], *[["SEANS-BITTI"]] * 3]


def test_unconfirmed_stop_at_the_end_is_not_announced_as_completed(rig, monkeypatch):
    monkeypatch.setattr(rig.api, "_stm_stop_porta_yazildi_mi", lambda *a: False)
    assert _finish_by_itself(rig, monkeypatch) == ["BLD-1"]


def test_the_same_unconfirmed_end_rings_the_phone_once_even_on_a_slow_computer(rig, monkeypatch):
    """2.4.5 #Z6 (GitHub koşusu 52932779299): süre dolunca konum bekçisi ve döngü ayrı ayrı STOP yollar. Aralarında 2 sn'den çok geçerse aynı
    olay telefonu iki kez çaldırıyordu. Haberde olmayan bobin ve başka seans yutulmaz."""
    clock = iter(range(1000, 10**6, 3))
    monkeypatch.setattr(rig.ls, "_bildirim_saati", lambda: next(clock))
    monkeypatch.setattr(rig.api, "_stm_stop_porta_yazildi_mi", lambda *a: False)
    guard = rig.air._sure_doldu_stopu
    monkeypatch.setattr(rig.air, "_sabit_numune_referansini_birak", guard)  # döngü bitişinden hemen önce bekçi de görür
    assert _finish_by_itself(rig, monkeypatch) == ["BLD-1"]
    seans = rig.api._active_session["session_id"]
    for coils, session in (
        ([1, 7], seans),
        ([], seans),
        ([7, 8], seans),
        ([1, 8], seans),
        ([1], "baska"),
        ([1], None),
        ([1], None),
    ):
        rig.api._sure_doldu_teyitsiz_bildir(coils, session)
    assert [n["tur"] for n in _phone(rig)] == ["BLD-1"] * 5


def test_loop_cut_by_another_stop_announces_nothing(rig, monkeypatch):
    """Süre dolarken yetki başka bir durdurmayla kesildiyse haber o durdurmanındır (yanlış "teyitsiz" alarmı yok)."""
    real = rig.air._sabit_numune_referansini_birak

    def _cut():
        from pemf_backend.device import estop_latch

        real()
        estop_latch.nesil_artir()

    monkeypatch.setattr(rig.air, "_sabit_numune_referansini_birak", _cut)
    assert _finish_by_itself(rig, monkeypatch) == []


def test_removed_phone_is_told_to_the_device_and_the_other_phones(rig, monkeypatch):
    """Y778 (2): silme de haber verir (Güvenlik kanalı); eşleşme haberine KARIŞMAZ, sır / tam kimlik taşımaz."""
    from fastapi.testclient import TestClient
    from pemf_backend.api import auth_router
    from pemf_backend.security import pairing as eslesme

    kimlik = "abcdef0123456789"
    monkeypatch.setattr(eslesme, "listele", lambda: [{"kimlik": kimlik, "ad": "SM-A525F"}])
    monkeypatch.setattr(eslesme, "kaldir", lambda k: k == kimlik)
    c = TestClient(rig.api.app, client=("127.0.0.1", 5555))
    auth_router._yeni_eslesme_bildir({"ad": "SM-A525F", "kimlik": kimlik})
    assert c.post(f"/api/auth/eslesmis-cihazlar/{kimlik}/kaldir", json={}).json() == {"ok": True, "kimlik": kimlik}
    notes = _phone(rig)
    assert [(n["tur"], n["kanal"], n["duzey"]) for n in notes] == [("BLD-8", "guvenlik", "warning")] * 2
    assert notes[0]["kimlik"] != notes[1]["kimlik"], "iki ayrı olay, iki ayrı bildirim"
    tr, en = notes[1]["mesajlar"]["tr"], notes[1]["mesajlar"]["en"]
    assert tr.startswith("Eşleşmiş cihaz kaldırıldı: SM-A525F (abcdef01)") and en.startswith(
        "Paired device removed: SM-A525F"
    )
    assert kimlik not in str(notes[1])
    rig.sent.clear()
    assert c.post("/api/auth/eslesmis-cihazlar/yok/kaldir", json={}).status_code == 404
    assert _phone(rig) == [], "silinmeyen eşleşme haber üretmez"


def test_removal_succeeds_even_if_the_name_or_the_notice_fails(rig, monkeypatch, caplog):
    from fastapi.testclient import TestClient
    from pemf_backend.security import pairing as eslesme

    def _boom(*a, **k):
        raise OSError("kayıt okunamadı")

    monkeypatch.setattr(eslesme, "listele", _boom)
    monkeypatch.setattr(eslesme, "kaldir", lambda k: True)
    c = TestClient(rig.api.app, client=("127.0.0.1", 5555))
    assert c.post("/api/auth/eslesmis-cihazlar/k1/kaldir", json={}).status_code == 200
    assert "kaldırıldı: - (k1)" in _phone(rig)[0]["mesajlar"]["tr"]
    monkeypatch.setattr(rig.api, "_bildir", _boom)
    assert c.post("/api/auth/eslesmis-cihazlar/k1/kaldir", json={}).status_code == 200
    assert "kaldirildi bildirimi gonderilemedi" in caplog.text


def test_new_pairing_reaches_the_phone_as_a_safety_notice(rig):
    from pemf_backend.api import auth_router

    auth_router._yeni_eslesme_bildir({"ad": "SM-A525F", "kimlik": "abcdef0123456789"})
    notes = _phone(rig)
    assert [(n["tur"], n["kanal"], n["duzey"]) for n in notes] == [("BLD-8", "guvenlik", "warning")], notes
    assert "SM-A525F" in notes[0]["mesajlar"]["tr"] and "abcdef0123456789" not in str(notes[0])


def test_unreadable_cabin_setup_is_not_reported_as_a_lost_target(rig, monkeypatch):
    """Kabin yapılandırması okunamıyorsa HER hedef reddedilir; haber gerçek nedeni söyler, ardından "hedef kayboldu" GELMEZ. Kabin
    düzeldikten sonraki gerçek kayıp ise yine haber verir."""
    from pemf_backend.device import estop_latch

    monkeypatch.setattr(rig.air, "_kabin_okunamaz_bildirilen", {"anahtar": None})
    monkeypatch.setattr(rig.air, "_kabin_okunamaz_son", {"anahtar": None, "an": 0.0})
    clock = {"t": 1000.0}
    monkeypatch.setattr(rig.air, "time", type("T", (), {"monotonic": staticmethod(lambda: clock["t"])}))
    rig.air._kabin_okunamaz_bildir()
    estop_latch.kayip_nesli_artir(neden="hedef")
    rig.air._kendiliginden_durdu_bildir([])
    clock["t"] += 60.0
    rig.air._kendiliginden_durdu_bildir([])  # duraklatma sürerken yinelenen STOP da yanlış neden söylemez
    texts = [n["mesajlar"]["tr"] for n in _stops(rig)]
    assert len(texts) == 1 and "kabin yapılandırması okunamıyor" in texts[0], texts
    rig.ls._cihaz_son.clear()
    assert estop_latch.kayip_surdur() is True
    estop_latch.kayip_nesli_artir(neden="hedef")
    rig.air._kendiliginden_durdu_bildir([])
    assert "hedef kayboldu" in _stops(rig)[-1]["mesajlar"]["tr"]
