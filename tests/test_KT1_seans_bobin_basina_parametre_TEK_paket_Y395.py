# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""KT1 (istem 89 · Y395) — Kontrol "Başlat": her bobin KENDİ frekans / duty / fazıyla, hepsi AYNI paketle başlar.

SAHİP (04-12): "kontrol tabına her bir bobine ayrı faz ve duty ayarlasam bile 0 faz ve 50 duty ile çalışıyor, UI da öyle
göründü" · "her bir bobine farklı frekans farklı duty farklı faz ayarlayıp aynı anda başlatılmalıyım".

ÖLÇÜLEN KÖK NEDEN (iki katman):
  1. Arayüz: toplu "Başlat" (`ControlScreen.handleStartManual`) bobin panellerini HİÇ okumuyordu — `/session/start`'a
     yalnız "Toplu Uygulama" satırının TEK frekans / duty / fazını gönderiyordu (jest kapısı ayrı dosyada).
  2. Arka uç: `/session/start` gövdesinde bobin başına alan YOKTU ve `_start_stm_coils` bobinleri `update_coil` ile TEK TEK
     sürüyordu → her bobin AYRI paket (7 bobin = 7 paket; bobin 1 ilk pakette yalnız başına başlar).

Kapı: GERÇEK `/api/session/start` + GERÇEK `HardwareController` (kayıtçı kuyruk; paket firmware aynasıyla çözülür) + tmp
tedavi DB'si (koşu kayıtları). Sahte yalnız MQTT yayını (ESP kolu) ve bildirim.
"""

from __future__ import annotations

import time

import pytest
from topoloji import TUM_STM

_BOBINLER = sorted(TUM_STM)
# bobin → (frekans Hz, duty %, faz °): üç alan da bobinden bobine FARKLI; duty ≤ %50 (çift yönlü tavan, Y221 · Y20)
_FREKANS = [76.0, 100.0, 107.0, 147.0, 63.0, 88.0, 121.0]
_DUTY = [20.0, 25.0, 30.0, 35.0, 40.0, 45.0, 50.0]
_FAZ = [0.0, 45.0, 90.0, 135.0, 180.0, 225.0, 300.0]
_DEGER = {b: (_FREKANS[i], _DUTY[i], _FAZ[i]) for i, b in enumerate(_BOBINLER)}


@pytest.fixture
def ortam(monkeypatch, tmp_path):
    import database.treatment_history_db as thdb
    from database.treatment_history_db import TreatmentHistoryDB
    from fastapi.testclient import TestClient
    from kayitci_donanim import gercek_hc
    from servers import api_server as api
    from servers import coil_run_tracker

    db = TreatmentHistoryDB(tmp_path)
    monkeypatch.setattr(api, "_get_treatment_db", lambda: db)
    monkeypatch.setattr(coil_run_tracker, "_treatment_db_getter", lambda: db)
    monkeypatch.setattr(thdb, "get_treatment_db", lambda *_a, **_k: db)
    yayinlar: list = []
    monkeypatch.setattr(api, "_mqtt_publish", lambda topic, payload: yayinlar.append((topic, dict(payload))) or True)
    monkeypatch.setattr(api, "_broker_reachable", lambda timeout=0.3: False)
    with api._session_lock:
        eski = dict(api._active_session)
        api._active_session.clear()
    with gercek_hc() as hc:
        monkeypatch.setattr(api.state, "hardware", hc)
        monkeypatch.setattr(api.state, "core", hc.core)
        c = TestClient(api.app, raise_server_exceptions=False)
        try:
            yield api, hc, db, c, yayinlar
        finally:
            c.post("/api/session/stop")
            hc.stop_all_coils()
            with api._session_lock:
                api._active_session.clear()
                api._active_session.update(eski)


def _govde(bobinler, bobin_parametreleri=None, **ek):
    g = {
        "mode": "Manuel", "frequency": 100, "duty": 25, "phase": 0, "duration_minutes": 5,
        "coil_ids": bobinler, "patient_name": "Pamuk",
    }  # fmt: skip
    if bobin_parametreleri is not None:
        g["bobin_parametreleri"] = bobin_parametreleri
    g.update(ek)
    return g


def _liste(degerler: dict) -> list:
    return [{"coil_id": b, "frequency": f, "duty": d, "phase": p} for b, (f, d, p) in degerler.items()]


def _paketler(hc) -> list:
    return hc.core._hw_send_queue.paketler


def _kosular(db, bekle_s: float = 3.0) -> dict:
    """Koşu kayıtları (bobin → frekans, duty %, faz) — yazım döngü dışı işçide olabilir, kısa bekle."""
    son = {}
    t_son = time.monotonic() + bekle_s
    while time.monotonic() < t_son:
        with db._get_connection() as conn:
            son = {
                int(r[0]): (r[1], r[2], r[3])
                for r in conn.execute(
                    "SELECT coil_id, frequency_hz, duty_percent, phase FROM session_coil_runs"
                ).fetchall()
            }
        if len(son) >= 1 and all(v[0] is not None for v in son.values()):
            break
        time.sleep(0.05)
    return son


# ── KRİTİK: 7 bobin, 7 farklı f / duty / faz, TEK paket ──────────────────────────────────────────────────────────────


def test_KRITIK_seans_7_bobine_7_FARKLI_frekans_duty_faz_TEK_paketle_baslatir(ortam):
    from kayitci_donanim import paket_coz

    api, hc, db, c, _y = ortam
    once = len(_paketler(hc))
    r = c.post("/api/session/start", json=_govde(_BOBINLER, _liste(_DEGER)))
    assert r.status_code == 200 and r.json().get("status") == "success", r.text[:300]
    yeni = _paketler(hc)[once:]
    assert len(yeni) == 1, (
        f"7 bobinli başlatma {len(yeni)} paketle gitti — 'aynı anda' TEK paket olmalı (bobin bobin ayrı paket = sıralı "
        "başlatma; ilk pakette bobin 1 yalnız başına başlar)"
    )
    duty, faz, frek, _sure, _ref, _kip = paket_coz(yeni[0])
    for b in _BOBINLER:
        f, d, p = _DEGER[b]
        i = b - 1
        assert (frek[i], duty[i], faz[i]) == (pytest.approx(f), pytest.approx(d / 100.0), pytest.approx(p)), (
            f"bobin {b}: pakette f={frek[i]} duty={duty[i]} faz={faz[i]} — panelde girilen {f} Hz / %{d} / {p}° "
            "(toplu değer 100 Hz / %25 / 0° ile sürüldüyse sahip bildirimi aynen budur)"
        )
    for b in _BOBINLER:
        assert hc.coils_state[b]["is_running"] is True, f"bobin {b} çalışmıyor"


def test_KRITIK_kosu_kayitlari_bobin_basina_KARTA_GIDEN_degeri_yazar(ortam):
    api, hc, db, c, _y = ortam
    r = c.post("/api/session/start", json=_govde(_BOBINLER, _liste(_DEGER)))
    assert r.status_code == 200, r.text[:300]
    kosular = _kosular(db)
    assert sorted(kosular) == _BOBINLER, f"koşu kaydı bobinleri: {sorted(kosular)}"
    for b in _BOBINLER:
        f, d, p = _DEGER[b]
        assert kosular[b] == (pytest.approx(f), pytest.approx(d), pytest.approx(p)), (
            f"bobin {b} koşu kaydı {kosular[b]} — karta giden {f} Hz / %{d} / {p}° yazılmalı (tıbbi kayıt = uygulanan doz)"
        )


def test_KARSIT_bobin_parametresi_VERILMEYEN_bobin_seans_degerini_alir(ortam):
    from kayitci_donanim import paket_coz

    api, hc, db, c, _y = ortam
    b1, b2 = _BOBINLER[:2]
    once = len(_paketler(hc))
    r = c.post(
        "/api/session/start", json=_govde([b1, b2], [{"coil_id": b2, "frequency": 147, "duty": 40, "phase": 120}])
    )
    assert r.status_code == 200, r.text[:300]
    yeni = _paketler(hc)[once:]
    assert len(yeni) == 1, f"{len(yeni)} paket"
    duty, faz, frek, *_ = paket_coz(yeni[0])
    assert (frek[b1 - 1], duty[b1 - 1], faz[b1 - 1]) == (100.0, pytest.approx(0.25), 0.0), (
        "listede olmayan bobin seans değerini almalı"
    )
    assert (frek[b2 - 1], duty[b2 - 1], faz[b2 - 1]) == (147.0, pytest.approx(0.40), pytest.approx(120.0))


def test_KARSIT_listesiz_eski_istemci_DAVRANISI_ayni_ve_yine_TEK_paket(ortam):
    from kayitci_donanim import paket_coz

    api, hc, db, c, _y = ortam
    once = len(_paketler(hc))
    r = c.post("/api/session/start", json=_govde(_BOBINLER))
    assert r.status_code == 200, r.text[:300]
    yeni = _paketler(hc)[once:]
    assert len(yeni) == 1, f"listesiz seans da TEK paket olmalı: {len(yeni)}"
    duty, faz, frek, *_ = paket_coz(yeni[0])
    assert set(frek) == {100.0} and set(faz) == {0.0} and all(d == pytest.approx(0.25) for d in duty)


def test_KARSIT_seans_kapsami_DISINDAKI_bobinin_parametresi_bobini_SURMEZ(ortam):
    api, hc, db, c, _y = ortam
    b1, b2 = _BOBINLER[:2]
    r = c.post("/api/session/start", json=_govde([b1], [{"coil_id": b2, "frequency": 147, "duty": 40, "phase": 120}]))
    assert r.status_code == 200, r.text[:300]
    assert hc.coils_state[b2]["is_running"] is False, "coil_ids dışındaki bobin yalnız parametresi verildi diye sürüldü"


# ── Doğrulama: geçersiz bobin parametresi seans KURULMADAN 422 ─────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "satir",
    [
        {"coil_id": 9, "frequency": 100, "duty": 25, "phase": 0},  # aralık dışı bobin
        {"coil_id": 0, "frequency": 100, "duty": 25, "phase": 0},
        {"coil_id": 1, "frequency": "NaN", "duty": 25, "phase": 0},  # D1.99: NaN 422
        {"coil_id": 1, "frequency": 100, "duty": 1e41, "phase": 0},  # D1.95: oran 1e39 float32e sığmaz → 422
    ],
)
def test_KRITIK_gecersiz_bobin_parametresi_422_ve_HICBIR_paket_yok(ortam, satir):
    api, hc, db, c, _y = ortam
    once = len(_paketler(hc))
    r = c.post("/api/session/start", json=_govde(_BOBINLER, [satir]))
    assert r.status_code == 422, f"{satir} → {r.status_code} {r.text[:200]}"
    assert len(_paketler(hc)) == once, "geçersiz girdide paket gitti"
    with api._session_lock:
        assert not api._active_session.get("is_active"), "geçersiz girdide seans açıldı"


# ── ESP kolu (kapalı ürün; kod SİLİNMEZ, Ö.4-Y7): açıkken de bobin başına değer ─────────────────────────────────────


def test_KARSIT_ESP_acikken_ESP_bobini_KENDI_parametresiyle_yayinlanir(ortam, monkeypatch):
    from servers import live_state
    from topoloji import ESP_BOBIN

    if ESP_BOBIN is None:
        pytest.skip("topolojide ESP bobini yok")
    api, hc, db, c, yayinlar = ortam
    monkeypatch.setattr(live_state, "esp_etkin", lambda: True)
    b1 = _BOBINLER[0]
    r = c.post(
        "/api/session/start",
        json=_govde([b1, ESP_BOBIN], [{"coil_id": ESP_BOBIN, "frequency": 40, "duty": 33, "phase": 210}]),
    )
    assert r.status_code == 200, r.text[:300]
    t_son = time.monotonic() + 3
    while time.monotonic() < t_son and not any(f"/{ESP_BOBIN}/" in t for t, _p in yayinlar):
        time.sleep(0.02)
    esp = [p for t, p in yayinlar if f"/{ESP_BOBIN}/" in t and p.get("command") == "start"]
    assert esp, f"ESP bobini yayınlanmadı: {yayinlar}"
    assert (esp[0]["freq"], esp[0]["duty"], esp[0]["phase"]) == (40.0, 33.0, 210.0), esp[0]


# ── KİP (istem 89 KT1-f): seçilen kip İLK Başlat'ın paketinde karta gider ───────────────────────────────────────────


def test_KRITIK_surus_kipi_ILK_baslatma_paketinde_karta_gider(ortam):
    from kayitci_donanim import paket_coz

    api, hc, db, c, _y = ortam
    # Boşta kip değişimi: hiç bobin çalışmıyor → paket GİTMEZ (kasıtlı; kip sürüşle birlikte gider)
    once = len(_paketler(hc))
    istek = [i < 5 for i in range(len(_BOBINLER))]  # bobin 1-5 tek yönlü iste (6-7 zaten tek yönlü)
    r = c.post("/api/coil/surus_kipi", json={"unipolar": istek})
    assert r.status_code == 200, r.text[:200]
    assert len(_paketler(hc)) == once, "boşta kip değişimi paket göndermemeli"
    r = c.post("/api/session/start", json=_govde(_BOBINLER, _liste({b: (100.0, 50.0, 0.0) for b in _BOBINLER})))
    assert r.status_code == 200, r.text[:300]
    yeni = _paketler(hc)[once:]
    assert yeni, "başlatma paketi yok"
    *_alanlar, kip = paket_coz(yeni[0])
    beklenen = sum(1 << i for i, u in enumerate(istek) if u)
    assert kip == beklenen, (
        f"İLK başlatma paketinin kip baytı 0x{kip:02X} — seçilen 0x{beklenen:02X} olmalı (kip ancak ikinci Başlat'ta "
        "gidiyorsa sahip sorusunun cevabı 'hayır' olurdu)"
    )


# ── `HardwareController.tek_paket` sözleşmesi (paket düzeyi, ucu aşağıdan) ────────────────────────────────────────


def test_KRITIK_tek_paket_bloktaki_STARTlar_blok_SONUNDA_tek_paket():
    from kayitci_donanim import gercek_hc, paket_coz

    with gercek_hc() as hc:
        with hc.tek_paket():
            for b in _BOBINLER:
                f, d, p = _DEGER[b]
                assert hc.update_coil(b, f, d, p, duration=3) is True
            assert hc.core._hw_send_queue.paketler == [], "blok içinde paket gitti (bobin bobin = sıralı başlatma)"
        assert len(hc.core._hw_send_queue.paketler) == 1
        duty, faz, frek, *_ = paket_coz(hc.core._hw_send_queue.paketler[0])
    assert [round(x, 3) for x in frek] == _FREKANS and [round(x, 3) for x in faz] == _FAZ
    assert [round(x * 100, 3) for x in duty] == _DUTY


def test_KRITIK_tek_paket_icinde_STOP_ERTELENMEZ_O4_Y8():
    from kayitci_donanim import gercek_hc, paket_coz

    b1, b2 = _BOBINLER[:2]
    with gercek_hc() as hc:
        with hc.tek_paket():
            assert hc.update_coil(b1, 100, 25, 0, duration=3) is True
            assert hc.update_coil(b2, 0, 0, 0, 0, start=False) is True, "blok içi STOP 'kuyruğa verildi' demeli"
            assert len(hc.core._hw_send_queue.paketler) == 1, "STOP blok sonunu BEKLEDİ (Ö.4-Y8: durdurma ertelenmez)"
        assert len(hc.core._hw_send_queue.paketler) == 2, "bekleyen START blok sonunda gitmedi"
        duty, *_ = paket_coz(hc.core._hw_send_queue.paketler[-1])
    assert duty[b1 - 1] == pytest.approx(0.25) and duty[b2 - 1] == 0.0


def test_KARSIT_ic_ice_tek_paket_yalniz_DIS_blok_gonderir_bos_blok_gondermez():
    from kayitci_donanim import gercek_hc

    with gercek_hc() as hc:
        with hc.tek_paket():
            pass
        assert hc.core._hw_send_queue.paketler == [], "START'sız blok paket gönderdi"
        with hc.tek_paket():
            with hc.tek_paket():
                assert hc.update_coil(_BOBINLER[0], 100, 25, 0, duration=3) is True
            assert hc.core._hw_send_queue.paketler == [], "iç blok çıkışında paket gitti (dış blok bitmeden)"
        assert len(hc.core._hw_send_queue.paketler) == 1


def test_KARSIT_tek_paket_ISTISNADA_da_kabul_edilenleri_TEK_pakette_gonderir():
    from kayitci_donanim import gercek_hc, paket_coz

    b1 = _BOBINLER[0]
    with gercek_hc() as hc:
        with pytest.raises(RuntimeError):
            with hc.tek_paket():
                assert hc.update_coil(b1, 100, 25, 0, duration=3) is True
                raise RuntimeError("kt1: blok ortasında hata")
        assert len(hc.core._hw_send_queue.paketler) == 1, "istisnada yazılmış durum karta gitmedi (durum ≠ kart)"
        duty, *_ = paket_coz(hc.core._hw_send_queue.paketler[0])
        assert hc._tek_paket_suruyor == 0, "blok sayacı inmedi (keep-alive kalıcı susar)"
    assert duty[b1 - 1] == pytest.approx(0.25)


# ── "Parametreleri uygula" (çalışırken, `/coil/batch`): bobin başına değer — "tüm bobinlere uygula" yolu ezmesin ────


def test_KRITIK_coil_batch_bobin_basina_degerle_gunceller_ve_kosu_kaydi_KENDI_degeri(ortam):
    from kayitci_donanim import paket_coz

    api, hc, db, c, _y = ortam
    assert c.post("/api/session/start", json=_govde(_BOBINLER)).status_code == 200
    r = c.post(
        "/api/coil/batch",
        json={"coil_ids": _BOBINLER, "freq": 100, "duty": 25, "phase": 0, "duration": 300, "start": True,
              "bobin_parametreleri": _liste(_DEGER)},
    )  # fmt: skip
    assert r.status_code == 200 and all(s["status"] == "success" for s in r.json()["results"]), r.text[:300]
    duty, faz, frek, *_ = paket_coz(_paketler(hc)[-1])
    for b in _BOBINLER:
        f, d, p = _DEGER[b]
        assert (frek[b - 1], duty[b - 1], faz[b - 1]) == (
            pytest.approx(f),
            pytest.approx(d / 100.0),
            pytest.approx(p),
        ), f"bobin {b}: 'Parametreleri uygula' toplu değeri yazdı (bobin başına değer ezildi)"
    with db._get_connection() as conn:
        son = {
            int(r[0]): (r[1], r[2], r[3])
            for r in conn.execute(
                "SELECT coil_id, frequency_hz, duty_percent, phase FROM session_coil_runs WHERE ended_epoch IS NULL"
            ).fetchall()
        }
    for b in _BOBINLER:
        f, d, p = _DEGER[b]
        assert son.get(b) == (pytest.approx(f), pytest.approx(d), pytest.approx(p)), (
            f"bobin {b} açık koşu kaydı {son.get(b)}"
        )


def test_KARSIT_coil_batch_STOP_bobin_parametresini_YOK_sayar_ve_gecersiz_satir_422(ortam):
    api, hc, db, c, _y = ortam
    b1 = _BOBINLER[0]
    assert c.post("/api/session/start", json=_govde([b1])).status_code == 200
    r = c.post(
        "/api/coil/batch",
        json={"coil_ids": [b1], "start": True, "freq": 100, "duty": 25, "phase": 0, "duration": 60,
              "bobin_parametreleri": [{"coil_id": b1, "frequency": 100, "duty": 1e41, "phase": 0}]},
    )  # fmt: skip
    assert r.status_code == 422, r.text[:200]
    r = c.post(
        "/api/coil/batch",
        json={"coil_ids": [b1], "start": False, "freq": 0, "duty": 0, "phase": 0, "duration": 0,
              "bobin_parametreleri": [{"coil_id": b1, "frequency": 100, "duty": 1e41, "phase": 0}]},
    )  # fmt: skip
    assert r.status_code == 200 and r.json()["results"][0]["status"] == "success", r.text[:200]
    assert hc.coils_state[b1]["is_running"] is False, "STOP bobin parametresi yüzünden reddedildi / bobin durmadı"


def test_KARSIT_coil_batch_ESP_bobini_KENDI_parametresiyle_yayinlanir(ortam, monkeypatch):
    from topoloji import ESP_BOBIN

    if ESP_BOBIN is None:
        pytest.skip("topolojide ESP bobini yok")
    api, hc, db, c, yayinlar = ortam
    r = c.post(
        "/api/coil/batch",
        json={"coil_ids": [ESP_BOBIN], "start": True, "freq": 100, "duty": 25, "phase": 0, "duration": 60,
              "bobin_parametreleri": [{"coil_id": ESP_BOBIN, "frequency": 40, "duty": 33, "phase": 210}]},
    )  # fmt: skip
    assert r.status_code == 200, r.text[:200]
    esp = [p for t, p in yayinlar if f"/{ESP_BOBIN}/" in t and p.get("command") == "start"]
    assert esp and (esp[0]["freq"], esp[0]["duty"], esp[0]["phase"]) == (40.0, 33.0, 210.0), yayinlar


def _blokta_bekleyen(hc, b1):
    """Ayrı iş parçacığında `tek_paket` açar, bobin 1'i yazar ve blok İÇİNDE bekler → (iş parçacığı, içeride, bırak)."""
    import threading

    iceride, birak = threading.Event(), threading.Event()

    def _calis():
        with hc.tek_paket():
            hc.update_coil(b1, 100, 25, 0, duration=3)
            iceride.set()
            birak.wait(10)

    t = threading.Thread(target=_calis, daemon=True)
    t.start()
    assert iceride.wait(5), "aparat: blok içine girilmedi"
    return t, birak


def test_KRITIK_blok_SURERKEN_baska_is_parcaciginin_DURDURMASI_beklemez_ve_ANINDA_gider_O4_Y8():
    from kayitci_donanim import gercek_hc, paket_coz

    b1 = _BOBINLER[0]
    with gercek_hc() as hc:
        t, birak = _blokta_bekleyen(hc, b1)
        try:
            assert hc.core._hw_send_queue.paketler == [], "blok içi START ertelenmedi"
            t0 = time.monotonic()
            hc.stop_all_coils()
            assert time.monotonic() - t0 < 1.0, (
                "ACİL DURDUR yolu tek_paket bloğunu BEKLEDİ (durum kilidi blokta tutuluyor)"
            )
            assert len(hc.core._hw_send_queue.paketler) == 1, "durdurma paketi blok sonunu bekledi"
        finally:
            birak.set()
            t.join(5)
        duty, *_ = paket_coz(hc.core._hw_send_queue.paketler[-1])
    assert duty[b1 - 1] == 0.0, "blok sonu paketi durdurulmuş bobini yeniden sürdü"


def test_KRITIK_blok_SURERKEN_keep_alive_DUZ_tazelemeyi_atlar_DURDURMA_tazelemesini_ATLAMAZ():
    from kayitci_donanim import gercek_hc

    b1 = _BOBINLER[0]
    with gercek_hc() as hc:
        t, birak = _blokta_bekleyen(hc, b1)
        try:
            hc._tick()
            assert hc.core._hw_send_queue.paketler == [], (
                "keep-alive yarım yazılmış başlatmayı pakete koydu (bobin 1 erken başlar)"
            )
            hc._force_send_left = 1  # STOP tekrarı bekliyor
            hc._tick()
            assert len(hc.core._hw_send_queue.paketler) == 1, "keep-alive durdurma tazelemesini blok yüzünden ATLADI"
        finally:
            birak.set()
            t.join(5)
        assert len(hc.core._hw_send_queue.paketler) == 2, "blok sonu paketi gitmedi"
        hc._tick()
        assert len(hc.core._hw_send_queue.paketler) == 3, "blok bittikten sonra keep-alive tazelemesi dönmedi"
