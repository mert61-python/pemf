# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""GI3 · GB-B3 (ORTA) KAPISI — AI Pro seansı YOKKEN gelen `/api/ai/pro/stop` süren ELLE (Manuel / Otomatik) seansın bobinlerini
durdurur (STOP ZAYIFLATILMAZ — Ö.4-Y8: kimlik muaf uç, bayat panel / mobil söküm temizliği / ikinci istemci); "bobin durdu ama seans
aktif" ayrışması OLMAZ: o seans da KAPANIR ve satırı "Kesintiye Uğradı" (`interrupted`) yazılır — süre bekçisi sonra uygulanmamış dozu
"Tamamlandı" mühürleyemez.

ÖLÇÜLDÜ (uç 3e4ae26d, önce-KIRMIZI): uç `_stop_session_coils(range(1, 9), yetkiyi_kes=True)` gönderiyor (elle seansın bobini durdu)
ama `_active_session` yalnız `_ai_seansi_mi` ise pasife alınıyordu → elle seans `is_active=True` kaldı, DB satırı `active`.

GERÇEK uçlar (`/api/session/start` → `/api/ai/pro/stop`) + GERÇEK `HardwareController` (kayıtçı donanım) + tmp tedavi DB'si (aparat).
"""

from __future__ import annotations

import pytest

from pemf_testkit import ai_pro_aparati as ap


@pytest.fixture
def o(monkeypatch, tmp_path):
    from pemf_testkit.kayitci_donanim import gercek_hc

    o = ap.kur(monkeypatch, tmp_path)
    try:
        with gercek_hc() as hc:
            monkeypatch.setattr(o.api.state, "hardware", hc)
            o.hc = hc
            yield o
            o.c.post("/api/session/stop")
    finally:
        o.air._ai_loop_active = False
        o.geri()


def _manuel_baslat(o, mode: str = "Manuel") -> int:
    r = o.c.post(
        "/api/session/start",
        json={
            "coil_ids": [1, 2],
            "frequency": 100,
            "duty": 30,
            "phase": 0,
            "duration_minutes": 20,
            "mode": mode,
            "patient_name": "Boncuk",
        },
    )
    assert r.status_code == 200, r.text[:300]
    assert sorted(ap.calisan(o)) == [1, 2], "aparat: elle seans bobinleri sürmedi"
    with o.api._session_lock:
        return o.api._active_session.get("db_session_id")


def _durum(o, sid):
    with o.db._get_connection() as c:
        return tuple(
            c.execute("SELECT session_status, end_time FROM treatment_sessions WHERE id = ?", (sid,)).fetchone()
        )


def _aktif(o) -> bool:
    with o.api._session_lock:
        return bool(o.api._active_session.get("is_active"))


@pytest.mark.parametrize("mod", ["Manuel", "Otomatik"])
def test_KRITIK_GBB3_ai_pro_stop_ELLE_seansin_bobinlerini_durdurur_ve_seansi_KESINTIYE_UGRADI_kapatir(o, mod):
    """MUTASYON: kapanış dalını silmek / anlık görüntüyü almamak / sebebi değiştirmek → KIRMIZI."""
    sid = _manuel_baslat(o, mod)
    r = o.c.post("/api/ai/pro/stop", json={})
    assert r.status_code == 200, r.text[:200]
    calisan = sorted(ap.calisan(o))
    assert calisan == [], f"STOP zayıfladı: elle seansın bobinleri {calisan} hâlâ sürülüyor"
    assert not _aktif(o), (
        f"AI Pro seansı yokken /api/ai/pro/stop {mod} seansın bobinlerini durdurdu (çalışan={calisan}) ama seans AKTİF kaldı — "
        "arayüz / kayıt 'tedavi sürüyor' der, bobinler ölü"
    )
    assert ap.bekle(lambda: _durum(o, sid)[0] != "active", 5), "satır kayıt kuyruğunda kapanmadı"
    durum, bitis = _durum(o, sid)
    assert (durum, bool(bitis)) == ("interrupted", True), (
        f"bobinleri durdurulan {mod} seans '{durum}' yazıldı (beklenen interrupted)"
    )


def test_KRITIK_GBB3_STOP_ZAYIFLAMAZ_tum_bobinlere_yetki_keserek_gider(o, monkeypatch):
    """Ö.4-Y8: düzeltme STOP'u AI seansı varlığına BAĞLAMAZ. MUTASYON: STOP'u yalnız AI seansında göndermek → KIRMIZI."""
    _manuel_baslat(o)
    cagri: list = []
    orj = o.api._stop_session_coils

    def _casus(ids, *a, **k):
        cagri.append((list(ids), k.get("yetkiyi_kes")))
        return orj(ids, *a, **k)

    monkeypatch.setattr(o.api, "_stop_session_coils", _casus)
    assert o.c.post("/api/ai/pro/stop", json={}).status_code == 200
    assert cagri == [(list(range(1, 9)), True)], cagri
    assert o.hc.coils_state[1]["is_running"] is False


def test_KARSIT_GBB3_STOP_sirasinda_baslayan_YENI_seans_KAPATILMAZ(o, monkeypatch):
    """TOCTOU: STOP'tan SONRA (yeni nesille) başlayan başka bir seans bu durdurmanın değildir — kapatılırsa bobini süren seans
    'pasif' görünür (ters ayrışma). Bobinleri bu STOP'la duran ESKİ elle seansın satırı yine "Kesintiye Uğradı" kapanır (açık
    kalsa sonraki açılışta "Elektrik Kesintisi" mühürlenirdi). MUTASYON: oturum kimliği denetimini kaldırmak / eski satırı
    kapatmamak → KIRMIZI."""
    eski_sid = _manuel_baslat(o)
    orj = o.api._stop_session_coils

    def _stop_sonra_yeni_seans(ids, *a, **k):
        sonuc = orj(ids, *a, **k)
        with o.api._session_lock:
            o.api._active_session.clear()
            o.api._active_session.update(
                {"is_active": True, "session_id": "yeni-seans", "mode": "Manuel", "coil_ids": [3]}
            )
        return sonuc

    monkeypatch.setattr(o.api, "_stop_session_coils", _stop_sonra_yeni_seans)
    assert o.c.post("/api/ai/pro/stop", json={}).status_code == 200
    with o.api._session_lock:
        s = dict(o.api._active_session)
    assert s.get("session_id") == "yeni-seans" and s.get("is_active") is True, s
    assert ap.bekle(lambda: _durum(o, eski_sid)[0] != "active", 5), "eski elle seansın satırı kapanmadı"
    assert _durum(o, eski_sid)[0] == "interrupted"


def test_KARSIT_GBB3_seans_YOKKEN_stop_yine_STOP_gonderir_kapatacak_satir_yok(o, monkeypatch):
    cagri: list = []
    monkeypatch.setattr(o.api, "_stop_session_coils", lambda ids, *a, **k: cagri.append(list(ids)) or [])
    r = o.c.post("/api/ai/pro/stop", json={})
    assert r.status_code == 200 and r.json().get("status") == "success"
    assert cagri == [list(range(1, 9))] and not _aktif(o)


def test_KARSIT_GBB3_AI_Pro_seansi_DURDURULDU_kalir(o):
    """Operatörün KENDİ AI Pro seansını durdurması önceki kuralla 'Durduruldu' (ODD B-4) — elle seans kuralı ona uygulanmaz."""
    _pid, r = ap.onayli_baslat(o, organ=2)
    assert r.status_code == 200, r.text[:300]
    with o.api._session_lock:
        sid = o.api._active_session.get("db_session_id")
    assert o.c.post("/api/ai/pro/stop", json={}).status_code == 200
    assert not _aktif(o)
    assert ap.bekle(lambda: _durum(o, sid)[0] != "active", 5)
    assert _durum(o, sid)[0] == "stopped"
