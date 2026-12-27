# Author: mertaygn, cglrgrkn
"""INC-D-69 (1) + (4) (Y704 · D-G5b-4b.md DG-4 / PUI-2 / GUV-4 / TD-3 · DG-2) — `/api/history/` satırı HASTA KİMLİĞİNİ ve PLANLANAN süreyi taşır.

KUSUR: (1) satırda yalnız hasta ADI vardı → arayüz iki "Boncuk"u ayıramıyor, birinin sayfasında ötekinin seansları görünüyordu (A-62 ilkesi).
(4) `treatment_duration` hiçbir üretim yolunda yazılmıyordu (hep null) → sahip onaylı "4 sn / 20 dk" (Y550) hiç görünmüyordu.
SÖZLEŞME:
  · `patient_uuid` = hasta DB'sindeki kimlik (TE-7 bağı: `treatment_sessions.patient_id` → ayna satır); bağ yoksa None. Yalnız EKLEME.
  · `treatment_duration` = başlatmada PLANLANAN dakika (elle / AI Pro). Seans ortasında süre değiştiyse None (eski plan yanıltır).
  · Plan PDF'in "Süre" hücresine GİRMEZ: rapor GERÇEKLEŞEN süreyi yazar (`duration` parametresi oradaki geçersiz kılma anahtarıdır).
  · Excel (CSV) kimlik taşımaz.
GERÇEK: `/api/session/start`, `/api/ai/pro/start`, `/api/history/`, tmp tedavi DB'si, PDF süre işlevi.
"""

from __future__ import annotations

from pemf_testkit.kd_kalibrasyon_yardimci import odak_tahminci  # noqa: F401 (AI Pro önerisi ODAK tahmininden)
from pemf_testkit.ortak.ai_pro_seans_HASTAYA_baglanir_ve_KAPANIR_E15_E07 import (  # noqa: F401 (fikstür)
    U1,
    _oner_onayla_baslat,
    o,
)
from pemf_testkit.ortak.KT1b_iki_baslat_bobin_basina_sure_Y402 import (  # noqa: F401 (fikstür)
    _BOBINLER,
    _govde,
    _satirlar,
    ortam,
)
from pemf_testkit.ortak.KT1c_gecmis_listesi_baslatma_turu_Y411 import _kayit, _liste, _yeni_seans


def _baslat_durdur(o, onceki=None, **ek):  # noqa: F811
    r = o.c.post("/api/session/start", json=_govde(_BOBINLER[:2], ek.pop("satirlar", None), **ek))
    assert r.status_code == 200, r.text[:300]
    sid = _yeni_seans(o, onceki)
    assert o.c.post("/api/session/stop").status_code == 200
    return sid


def test_KRITIK_ayni_adli_IKI_hayvanin_seansi_KIMLIKLE_ayrilir(ortam):  # noqa: F811
    a = _baslat_durdur(ortam, patient_name="Boncuk", patient_id="boncuk-kedi-1")
    b = _baslat_durdur(ortam, a, patient_name="Boncuk", patient_id="boncuk-kopek-2")
    c = _baslat_durdur(ortam, b, patient_name="Boncuk")  # hasta seçilmeden (kimliksiz)
    liste = _liste(ortam)
    assert [liste[s]["patient_name"] for s in (a, b, c)] == ["Boncuk"] * 3
    assert [liste[s]["patient_uuid"] for s in (a, b, c)] == ["boncuk-kedi-1", "boncuk-kopek-2", None]


def test_KRITIK_planlanan_sure_listede_PDFin_gerceklesen_suresine_GIRMEZ(ortam):  # noqa: F811
    from pemf_backend.reports.pdf_report_generator import PDFReportGenerator as P

    toplu = _baslat_durdur(ortam, duration_minutes=20, baslatma_turu="toplu")
    b1, b2 = _BOBINLER[:2]
    bobin = _baslat_durdur(ortam, toplu, satirlar=_satirlar({b1: 1, b2: 3}), baslatma_turu="bobin")
    liste = _liste(ortam)
    assert (liste[toplu]["treatment_duration"], liste[toplu]["duration_minutes"]) == ("20", 0)
    assert liste[bobin]["treatment_duration"] == "3", "bobin ayarlı seansın planı en uzun bobin süresidir"
    d = ortam.db.get_session_details(toplu)
    assert P._format_duration(d["parameters"], d) == "0", "rapor planı gerçekleşen süre gibi YAZMAZ"


def test_KRITIK_seans_ortasinda_sure_degistiyse_ESKI_plan_verilmez(ortam):  # noqa: F811
    r = ortam.c.post("/api/session/start", json=_govde(_BOBINLER[:2], None, duration_minutes=20))
    assert r.status_code == 200, r.text[:300]
    sid = _yeni_seans(ortam, None)
    assert _liste(ortam)[sid]["treatment_duration"] == "20"
    r = ortam.c.post("/api/session/parametre_guncelle", json={"duration_minutes": 5})
    assert r.status_code == 200 and r.json()["kayda_yazildi"] is True, r.text[:300]
    r = ortam.c.post("/api/session/parametre_guncelle", json={"duration_minutes": 6})  # iki değişiklik satırı ÇOĞALTMAZ
    assert r.status_code == 200, r.text[:300]
    satirlar = [s for s in ortam.c.get("/api/history/", params={"limit": 50}).json() if s["id"] == sid]
    assert [s["treatment_duration"] for s in satirlar] == [None]
    assert ortam.c.post("/api/session/stop").status_code == 200


def test_KARSIT_eski_kayit_plansiz_ve_kimliksiz(ortam):  # noqa: F811
    sid = _kayit(ortam.db, "Manuel")
    s = _liste(ortam)[sid]
    assert (s["treatment_duration"], s["patient_uuid"]) == (None, None)


def test_plan_yazilamazsa_seans_yine_BASLAR(ortam, monkeypatch):  # noqa: F811
    asil = ortam.db.set_session_parameter

    def _patla(sid, ad, *x):
        if ad == "planlanan_sure_dk":
            raise OSError("disk dolu")
        return asil(sid, ad, *x)

    monkeypatch.setattr(ortam.db, "set_session_parameter", _patla)
    sid = _baslat_durdur(ortam, duration_minutes=20, baslatma_turu="toplu")
    s = _liste(ortam)[sid]
    assert (s["treatment_duration"], s["baslatma_turu"]) == (None, "toplu")


def test_plani_olmayan_seansa_0_yazilmaz(ortam):  # noqa: F811
    sid = _kayit(ortam.db, "Manuel")
    for dakika in (0, None):
        ortam.api._planlanan_sureyi_yaz(ortam.db, sid, dakika)
    assert "planlanan_sure_dk" not in ortam.db.get_session_details(sid)["parameters"]


def test_KRITIK_AI_Pro_seansi_da_KIMLIK_ve_PLAN_tasir(o):  # noqa: F811
    from pemf_backend.api.history_router import get_db

    sid = _oner_onayla_baslat(o, {"patient_id": U1, "patient_name": "Boncuk"})
    o.c.post("/api/ai/pro/stop")
    o.api.app.dependency_overrides[get_db] = lambda: o.db
    try:
        yanit = o.c.get("/api/history/?limit=10").json()
        csv = o.c.get(f"/api/history/export_csv?session_ids={sid}").content.decode("utf-8-sig")
    finally:
        o.api.app.dependency_overrides.pop(get_db, None)
    s = next(h for h in yanit if h["id"] == sid)
    assert (s["patient_uuid"], s["treatment_duration"]) == (U1, "5")
    assert "Boncuk" in csv and U1 not in csv, "Excel kimlik taşımaz"
