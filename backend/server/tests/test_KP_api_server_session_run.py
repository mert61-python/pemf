# Author: mertaygn, cglrgrkn
"""KP-1 · backend/server/src/pemf_backend/api/api_server.py · sözleşmeler: `/api/session/start` — DB açılış nedeni (göç) 503 ayrıntısında;
güncelleme sürerken 409, güncelleme yöneticisi sorgusu patlarsa başlatma sürer; başlangıç kaydının yan yazımları (hasta
dokunuşu, hasta özeti, hasta aynası, seans meta, sahip e-postası, denetim ref'i) patlasa da seans 200 başlar ve DB satırı
açılır; önceki seanstan kalan açık koşu kapatılamasa da başlar; canlı E bağlamı ve seans alan kaydı açılamasa da başlar;
hasta kaydı beklenmedik biçimdeyse canlı hasta özeti adla kurulur.

Aparat: `ai_pro_rig.kur` (gerçek `TreatmentHistoryDB` tmp'de, MQTT yayını kaydedici) + `recorder_hardware.gercek_hc`
(gerçek HardwareController, kayıtçı seri kuyruk). Sahte EN ALT katta: hasta DB'si (`get_patient_database`, arıza
`sqlite3.OperationalError`), tedavi DB'sinin tek tek yöntemleri (aynı arıza), güncelleme yöneticisi sorgusu, kayıt kuyruğu.
"""

from __future__ import annotations

import logging
import sqlite3
import types

import pytest

from pemf_testkit.shared.KP_api_server_session_run import GOVDE, o
from pemf_testkit.topology import STM_BOBIN


def _patlayan(hata):
    def _f(*_a, **_k):
        raise hata

    return _f


def _log(caplog):
    return [r.getMessage() for r in caplog.records]


def _t(anahtar, **k):
    from pemf_backend.common import translate as ceviri

    return ceviri.t(anahtar, dil="tr", **k)


def _seans_satiri(o, sid):
    with o.db._get_connection() as conn:
        return conn.execute("SELECT session_status FROM treatment_sessions WHERE id = ?", (sid,)).fetchone()


def test_DB_hazir_degil_ACILIS_nedeni_ayrintida_503(o, monkeypatch):
    """Tedavi DB'si açılışta göç nedeniyle açılamadı → 503, ayrıntı = `seans.hata.kayitDbAcilamadi` + `seans.hata.kayitDbNeden`
    (neden metniyle); bobin sürülmez, seans açılmaz."""
    monkeypatch.setattr(o.api, "_kayit_db_hazir", o.gercek_hazir)
    monkeypatch.setattr(
        o.api.state, "core", types.SimpleNamespace(stm_uyumlu=None, db_acilis_hatalari={"tedavi": "göç bekliyor"})
    )
    r = o.c.post("/api/session/start", json=GOVDE)
    assert r.status_code == 503
    assert r.json()["detail"] == _t("seans.hata.kayitDbAcilamadi") + _t("seans.hata.kayitDbNeden", sebep="göç bekliyor")
    assert o.api._active_session.get("is_active") is not True


def test_GUNCELLEME_suruyorken_409_sorgu_PATLARSA_baslar(o, monkeypatch):
    """Güncelleme uygulanıyor → 409 `seans.hata.guncellemeSuruyor`; güncelleme durumu sorgusu istisna → kapı yok sayılır, seans 200."""
    from pemf_backend.update import update_manager

    monkeypatch.setattr(update_manager, "is_update_in_progress", lambda: True)
    r = o.c.post("/api/session/start", json=GOVDE)
    assert r.status_code == 409 and r.json()["detail"] == _t("seans.hata.guncellemeSuruyor")
    monkeypatch.setattr(update_manager, "is_update_in_progress", _patlayan(OSError("kilit dosyası okunamadı")))
    r = o.c.post("/api/session/start", json=GOVDE)
    assert r.status_code == 200 and r.json()["status"] == "success"


class _HastaDb:
    """Hasta DB'si yerine: `touch_last_treatment` kilitli; `get_patient` ilk çağrıda (sahip e-postası) kayıt, sonra `ikinci`."""

    def __init__(self, ikinci):
        self.sayi = 0
        self.ikinci = ikinci

    def touch_last_treatment(self, _u):
        raise sqlite3.OperationalError("database is locked")

    def get_patient(self, _u):
        self.sayi += 1
        if self.sayi == 1:
            return {"owner_email": "sahip@ornek.com", "name": "Pamuk"}
        if isinstance(self.ikinci, Exception):
            raise self.ikinci
        return self.ikinci


def test_BASLANGIC_yan_yazimlari_PATLASA_da_seans_baslar_satir_acilir(o, monkeypatch, caplog):
    """Hasta dokunuşu / hasta özeti / hasta aynası (upsert) / seans meta / sahip e-postası ve denetim ref parametresi yazımı
    OperationalError → 200 success, seans aktif, DB satırı "active" açılır; her hata kendi debug metniyle yazılır."""
    a = o.api
    hdb = _HastaDb(sqlite3.OperationalError("kilitli"))
    monkeypatch.setattr(a, "get_patient_database", lambda *x, **k: hdb)
    monkeypatch.setattr(o.db, "upsert_patient", _patlayan(sqlite3.OperationalError("disk I/O error")))
    gercek_meta = o.db.set_session_meta

    def _meta(sid, **k):
        if "started_epoch" in k and "patient_id" in k:
            raise sqlite3.OperationalError("disk I/O error")
        return gercek_meta(sid, **k)

    monkeypatch.setattr(o.db, "set_session_meta", _meta)
    monkeypatch.setattr(o.db, "set_session_parameter", _patlayan(sqlite3.OperationalError("disk I/O error")))
    caplog.set_level(logging.DEBUG)
    r = o.c.post("/api/session/start", json={**GOVDE, "patient_id": "u-kp1", "patient_name": "Pamuk"})
    assert r.status_code == 200 and r.json()["status"] == "success", r.text[:300]
    sid = a._active_session.get("db_session_id")
    assert a._active_session.get("is_active") is True and sid
    assert _seans_satiri(o, sid)[0] == "active"
    log = _log(caplog)
    for parca in (
        "touch_last_treatment hatasi",
        "Hasta Özeti snapshot lookup hatasi",
        "upsert_patient hatasi",
        "set_session_meta(start) hatasi",
        "set_session_parameter(owner_email) hatasi",
        "set_session_parameter(audit_ref) hatasi",
    ):
        assert parca in log, parca


def test_BEKLENMEDIK_hasta_kaydi_bicimi_canli_ozet_ADLA_kurulur(o, monkeypatch, caplog):
    """Hasta özeti sorgusu sözlük olmayan kayıt döndürüyor → canlı hasta özeti istekteki adla {"name": "Pamuk", species/breed/owner
    boş}, seans 200; hata "Hasta Özeti snapshot lookup hatasi" ile yutulur."""
    a = o.api
    hdb = _HastaDb(["beklenmedik", "satir"])
    monkeypatch.setattr(a, "get_patient_database", lambda *x, **k: hdb)
    caplog.set_level(logging.DEBUG)
    r = o.c.post("/api/session/start", json={**GOVDE, "patient_id": "u-kp2", "patient_name": "Pamuk"})
    assert r.status_code == 200
    hasta = a._live_state["activeTreatment"].get("patient") or a._live_state.get("patient")
    assert hasta == {"name": "Pamuk", "species": "", "breed": "", "owner": ""}
    assert _log(caplog).count("Hasta Özeti snapshot lookup hatasi") >= 1


def test_ARTIK_kosu_kapatilamasa_da_ve_E_baglami_alan_kaydi_ACILAMASA_da_baslar(o, monkeypatch, caplog):
    """Önceki seanstan açık koşu kaydı + koşu kapatma kuyruğu kapalı + canlı E bağlamı ve seans alan kaydı açılış istisnası →
    seans 200; "artik kosu kapatilamadi (bobin N)", "canlı E bağlamı temizlenemedi", "seans alan kaydı açılamadı" yazılır."""
    from pemf_backend.common import off_loop_write
    from pemf_backend.field import efield_live

    a = o.api
    gercek = off_loop_write.calistir

    def _kuyruk(fn, *x, ad="kayit", **k):
        if str(ad).startswith("bobin kosu kaydi bitir"):
            raise RuntimeError("cannot schedule new futures after shutdown")
        return gercek(fn, *x, ad=ad, **k)

    monkeypatch.setattr(off_loop_write, "calistir", _kuyruk)
    monkeypatch.setattr(efield_live, "seans_basladi", _patlayan(RuntimeError("E bağlamı kilitli")))
    monkeypatch.setattr(
        a,
        "_seans_alan",
        types.SimpleNamespace(seans_basladi=_patlayan(OSError("masaüstü yazılamaz")), seans_bitti=lambda *x, **k: None),
    )
    artik = max(STM_BOBIN + 1, 2)
    with a._active_coil_runs_lock:
        a._active_coil_runs[artik] = 123456
    caplog.set_level(logging.WARNING)
    r = o.c.post("/api/session/start", json=GOVDE)
    assert r.status_code == 200 and r.json()["status"] == "success", r.text[:300]
    log = _log(caplog)
    assert f"artik kosu kapatilamadi (bobin {artik})" in log
    assert "canlı E bağlamı temizlenemedi (seans akışı etkilenmez)" in log
    assert "seans alan kaydı açılamadı (seans akışı etkilenmez)" in log


def test_KRITIK_UX009_INCA10_seans_baslangic_bildirimi_DOSYA_YOLU_gostermez_bitis_saatini_soyler(o, monkeypatch):
    """UX-009 + INC-A-10 (Y583): Ana Ekran bildirimi "📄 Seans alan kaydı başladı: C:\\Users\\…" tam Windows yolunu (kullanıcı adı dahil)
    gösteriyor ve kesiliyordu → yol yalnız Seans Detayı › "Bu seansın verisi"; bildirim bitiş saatini söyler. Hasta adı YOK (BLD-K)."""
    import re
    import time as _time
    from datetime import datetime, timedelta
    from pathlib import Path

    a = o.api
    yol = Path("C:/Users/veteriner.hekim/Desktop/PEMF_alan_seans11_2026-12-23.csv")
    monkeypatch.setattr(
        a, "_seans_alan", types.SimpleNamespace(seans_basladi=lambda *x, **k: yol, seans_bitti=lambda *x, **k: None)
    )
    t0 = _time.time()
    r = o.c.post("/api/session/start", json={**GOVDE, "patient_name": "Pamuk"})
    assert r.status_code == 200, r.text[:300]
    mesajlar = [m for m, _t in o.bildirim if m.startswith("📄")]
    assert len(mesajlar) == 1, o.bildirim
    m = mesajlar[0]
    for parca in ("Users", "veteriner", ":\\", ":/", ".csv", "Desktop"):
        assert parca not in m, f"bildirim dosya yolu parçası taşıyor ({parca!r}): {m}"
    assert "Pamuk" not in m, "bildirim hasta adı taşıyor (BLD-K: zil telefona alt küme olarak gider)"
    saat = re.search(r"\b(\d{2}):(\d{2})\b", m)
    assert saat, f"bitiş saati yok: {m}"
    beklenen = {
        (datetime.fromtimestamp(t0) + timedelta(minutes=GOVDE["duration_minutes"] + k)).strftime("%H:%M")
        for k in (-1, 0, 1)
    }
    assert saat.group(0) in beklenen, (
        f"bitiş saati {saat.group(0)} ≠ başlangıç + {GOVDE['duration_minutes']} dk ({beklenen})"
    )
    from pemf_backend.common import translate as ceviri

    en = ceviri.t("bildirim.alanKaydiBasladi", dil="en", bitis="23:38")
    assert en == "📄 Session started · ends 23:38", (  # INC-D-50 + INC-D-54 (Ana Ekran satırına sığar)
        f"EN bildirim yolu / eski metni taşıyor: {en}"
    )


def test_KRITIK_PC4_durdurulan_seansin_zil_satiri_bitti_der_gercek_uclarla(o, monkeypatch, tmp_path):
    """2.4.5 göz turu 2: seans 1-3 sn'de durdurulsa da zilde «Seans başladı · bitiş 12:52» duruyordu."""
    import re

    from pemf_backend.device import live_state as ls

    monkeypatch.setitem(ls._live_state, "notifications", [])
    monkeypatch.setattr(ls, "_cozum_bekleyen", {})
    monkeypatch.setattr(o.api, "_push_notification", ls._push_notification)
    monkeypatch.setattr(o.api._seans_alan, "seans_basladi", lambda *a, **k: tmp_path / "kayit.csv")
    metinler = lambda: [n["message"] for n in ls._live_state["notifications"]]  # noqa: E731
    assert o.c.post("/api/session/start", json=GOVDE).status_code == 200
    assert [m for m in metinler() if m.startswith("📄 Seans başladı")], metinler()
    assert o.c.post("/api/session/stop").status_code == 200
    assert not [m for m in metinler() if m.startswith("📄 Seans başladı")], metinler()
    assert len([m for m in metinler() if re.fullmatch(r"📄 Seans \d+ sona erdi · \d\d:\d\d – \d\d:\d\d", m)]) == 1, (
        metinler()
    )


@pytest.mark.parametrize("an", ["satirdan_once", "satirdan_sonra"])
def test_KRITIK_GC5_baslatma_surerken_durdurulan_seansin_satiri_da_bitti_der(o, monkeypatch, tmp_path, an):
    """YARIŞ: durdurma, başlatma satırı yazmadan önce ya da yazar yazmaz gelir. Öncekinde kapatılacak satır henüz yoktur."""
    from pemf_backend.device import live_state as ls

    monkeypatch.setitem(ls._live_state, "notifications", [])
    monkeypatch.setattr(ls, "_cozum_bekleyen", {})
    durdur = lambda: o.api.update_live_session_state(False)  # noqa: E731  (bütün durdurma yollarının ortak ucu)

    def _bildirim(*a, **k):
        ls._push_notification(*a, **k)
        if an == "satirdan_sonra" and a[0].startswith("📄 Seans başladı"):
            durdur()

    def _csv(*_a, **_k):
        if an == "satirdan_once":
            durdur()
        return tmp_path / "kayit.csv"

    monkeypatch.setattr(o.api, "_push_notification", _bildirim)
    monkeypatch.setattr(o.api._seans_alan, "seans_basladi", _csv)
    o.c.post("/api/session/start", json=GOVDE)
    metinler = [n["message"] for n in ls._live_state["notifications"]]
    assert not [m for m in metinler if m.startswith("📄 Seans başladı")], metinler
    assert len([m for m in metinler if m.startswith("📄 Seans ") and " sona erdi · " in m]) == 1, metinler
