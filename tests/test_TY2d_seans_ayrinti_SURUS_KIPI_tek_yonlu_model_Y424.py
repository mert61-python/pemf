# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""TY2d (istem 85 · Y424 · BI-A4) — tek yönlü sürülen seansın AYRINTISINDAKİ (detay / CSV / PDF) model tahmini seansın Sürüş Kipi'yle.

ÖLÇÜLEN KUSUR (`DENETIM\\BAGIMSIZ-INCELEME.md` BI-A4): Kontrol ⚡ Sürüş Kipi "Hepsi Unipolar" iken canlı alan (TY2b) Y308 sensör noktasını
TEK YÖNLÜ modelle hesaplar; seansın detayı (`sensor_konumu.dilimler` → `nokta_tahmini` → `varsayilan_model(f)`) kipten habersiz ÇİFT
YÖNLÜ modelle — kayıtta sürüş kipi yoktu. Aynı seans, aynı nokta: canlı 0,2914 mT, detay 0,2573 mT; ölçümle fark (`fark_yuzde`) yanlış.

SÖZLEŞME:
  · Seans BAŞINDA (Kontrol `/api/session/start` + AI Pro `start_ai_session`) Sürüş Kipi isteği (`surus_kipi_istegi`, canlı alanla AYNI tek
    kaynak; kip seans içinde 409 ile sabit — TY2b) `session_parameters.surus_kipi`ye yazılır — YALNIZ 1–5'ten biri tek yönlüyse (çift yönlü
    seansın kaydı BİREBİR).
  · `dilimler(..., surus_kipi=)`: kayıt YOK → tahmin ESKİSİYLE BİREBİR (çift yönlü, model kipsiz çağrılır) · dilimde SÜRÜLEN 1–5 bobinden
    tek yönlü olan varsa o kipin modeli (canlı alan kuralı: istek & çalışan) · kayıt BOZUK ya da tek yönlü eğri yok → tahmin YOK (çift yönlü
    sayı YAZILMAZ).
  · Detay, CSV ve PDF kayıttaki kipi geçirir.
"""

from __future__ import annotations

import csv
import io
import json

import pytest
from test_KT1_seans_bobin_basina_parametre_TEK_paket_Y395 import (  # noqa: F401  aynı düzenek (Kontrol seansı)
    _BOBINLER,
    _govde,
    ortam,
)
from test_OYZ4_7_sensor_konumu_Y308 import (  # noqa: F401  aynı düzenek (şifresiz tmp tedavi DB'si)
    _seans,
    db,
    kok,
)
from test_TY2b_canli_alan_SURUS_KIPI_ve_seansta_KIP_REDDI import BOBIN, TEK_EK, _saglayici
from test_TY2b_canli_alan_SURUS_KIPI_ve_seansta_KIP_REDDI import Kt as Kt  # noqa: F401  modül fikstürü
from test_TY2b_canli_alan_SURUS_KIPI_ve_seansta_KIP_REDDI import T as T  # noqa: F401  modül fikstürü
from test_TY2b_canli_alan_SURUS_KIPI_ve_seansta_KIP_REDDI import _istek as _hesap_istegi

P = [10.0, -150.0, 20.0]


def _kosular():
    return [
        {
            "coil_id": b,
            "started_epoch": 0.0,
            "ended_epoch": 100.0,
            "frequency_hz": f,
            "duty_percent": d * 100.0,
            "phase": p,
        }
        for b, f, d, p in BOBIN
    ]


def _dilim(sk, **ek):
    konum = [{"id": 1, "zaman_epoch": 0.0, "sol_cm": 1.0, "on_cm": 1.0, "yukseklik_cm": 1.0}]
    ornek = [{"coil_id": "6", "sample_ts": 50.0, "magnetic_field_mt": 0.25}]  # kabin sensörü kanalı (OYZ4_7 düzeneği)
    d = sk.dilimler(konum, 0.0, 100.0, ornek, _kosular(), nokta=lambda *_a: P, **ek)
    assert len(d) == 1
    return d[0]


@pytest.fixture
def sag(Kt, T, monkeypatch):  # noqa: F811
    """Ürün yolu: `nokta_tahmini` varsayılan sağlayıcıyı (`canli_alan_hesapci.varsayilan_model`) kullanır — gerçek AlanModeli + tek eğri."""
    from servers import canli_alan_hesapci as h

    cagri: list = []
    s = _saglayici(Kt, T, cagri)
    monkeypatch.setattr(h, "varsayilan_model", s)
    s.cagri = cagri
    return s


def _canli(sag, kip):
    from servers import canli_alan_hesapci as h

    return h.Hesapci(sag).isle(_hesap_istegi(BOBIN, kip=kip, nokta=P))["nokta"]["mT"]


# ── KRİTİK: BI-A4 sondası — detay = canlı (tek yönlü) ─────────────────────────────────────────────────────────────────────
@pytest.mark.parametrize("kayit", ["31", "127", 31])
def test_KRITIK_TY2d_tek_yonlu_seansin_DETAY_tahmini_CANLI_sensor_degeriyle_AYNI(sag, kayit):
    from servers import sensor_konumu as sk

    canli = _canli(sag, 0x1F)  # seans sırasında: Hepsi Unipolar
    cift = _canli(sag, 0)
    assert canli is not None and cift is not None and abs(canli - cift) > 1e-3, "sonda kör: iki kipin değeri aynı"
    d = _dilim(sk, surus_kipi=kayit)
    assert d["tahmin_mt"] == canli, f"detay tahmini {d['tahmin_mt']} ≠ canlı sensör (tek yönlü) {canli}"
    assert d["fark_yuzde"] == round((0.25 - canli) / canli * 100.0, 1)


def test_KRITIK_TY2d_KARISIK_kip_yalniz_SURULEN_bobinin_biti_tek_yonlu(sag):
    """Kayıt yalnız bobin 1 tek yönlü (0x01) + sürülmeyen bobin 2 (0x02) → bobin 1 tek, 3 çift (canlı alanın kuralı: istek & çalışan)."""
    from servers import sensor_konumu as sk

    beklenen = _canli(sag, 0x01)
    assert abs(beklenen - _canli(sag, 0)) > 1e-3 and abs(beklenen - _canli(sag, 0x05)) > 1e-3
    assert _dilim(sk, surus_kipi="3")["tahmin_mt"] == beklenen


# ── KARŞIT: kayıt yok / çift yönlü → BİREBİR ──────────────────────────────────────────────────────────────────────────────
@pytest.mark.parametrize(
    "ek", [{}, {"surus_kipi": None}, {"surus_kipi": "0"}, {"surus_kipi": "96"}, {"surus_kipi": "2"}]
)
def test_KRITIK_TY2d_kayit_YOK_ya_da_SURULEN_bobinde_tek_yonlu_YOK_cift_yonlu_BIREBIR(sag, ek):
    """Eski kayıt (alan yok), 0, yalnız 6–7 (donanımda zaten tek yönlü) ya da yalnız SÜRÜLMEYEN bobin 2 → model KİPSİZ çağrılır (bugünkü
    davranış) ve değer çift yönlü canlı değerle aynı."""
    from servers import sensor_konumu as sk

    cift = _canli(sag, 0)
    sag.cagri.clear()
    assert _dilim(sk, **ek)["tahmin_mt"] == cift
    assert sag.cagri and all(k == {} for _f, k in sag.cagri), sag.cagri


@pytest.mark.parametrize("bozuk", ["abc", "", "1.5", "128", "-1", "0x1F"])
def test_KRITIK_TY2d_BOZUK_kip_kaydi_tahmin_YOK_cift_yonlu_sayi_YAZILMAZ(sag, bozuk):
    from servers import sensor_konumu as sk

    sag.cagri.clear()
    d = _dilim(sk, surus_kipi=bozuk)
    assert (d["tahmin_mt"], d["fark_yuzde"]) == (None, None), d
    assert sag.cagri == [], "bozuk kayıtta model çağrıldı"
    assert d["ortalama_mt"] == 0.25, "ölçüm sütunu etkilendi"


def test_KRITIK_TY2d_tek_yonlu_EGRI_YOKSA_tahmin_YOK_cift_yonluye_DUSMEZ(Kt, T, monkeypatch):  # noqa: F811
    from servers import canli_alan_hesapci as h
    from servers import sensor_konumu as sk

    K = {k: v for k, v in Kt.items() if k != "duty_egrisi_olcum_tek"}
    monkeypatch.setattr(h, "varsayilan_model", _saglayici(K, T))
    assert _dilim(sk)["tahmin_mt"] is not None, "sonda kör: çift yönlü tahmin de yok"
    d = _dilim(sk, surus_kipi="31")
    assert (d["tahmin_mt"], d["fark_yuzde"]) == (None, None), d


# ── yardımcılar ───────────────────────────────────────────────────────────────────────────────────────────────────────────
@pytest.mark.parametrize(
    "parametreler,beklenen",
    [
        (None, None),
        ({}, None),
        ({"duration": {"value": "5", "unit": "min"}}, None),
        ({"surus_kipi": {"value": "31", "unit": ""}}, "31"),
        ({"surus_kipi": "31"}, None),
    ],
)
def test_TY2d_seans_surus_kipi_PARAMETREDEN_okur(parametreler, beklenen):
    from servers import sensor_konumu as sk

    assert sk.seans_surus_kipi(parametreler) == beklenen


@pytest.mark.parametrize(
    "istek,beklenen",
    [(0, None), (None, None), (0x60, None), (0x20, None), (0x01, "1"), (0x10, "16"), (0x1F, "31"), (0x7F, "127")],
)
def test_KRITIK_TY2d_kip_kaydi_YALNIZ_1_5_ten_biri_tek_yonluyse(istek, beklenen):
    from servers import sensor_konumu as sk

    assert sk.kip_kaydi(istek) == beklenen


# ── uçlar: detay / CSV / PDF kayıttaki kipi geçirir ───────────────────────────────────────────────────────────────────────
def _konumlu_seans(db, kip):  # noqa: F811
    from servers import sensor_konumu as sk

    sid = _seans(db)
    rid = db.start_coil_run(sid, 1, started_epoch=1000.0, frequency_hz=100, duty_percent=40, phase=0, hw_type="STM")
    db.end_coil_run(rid, 1600.0)
    db.add_sensor_samples_batch(sid, [{"coil_id": "6", "sample_ts": 1300.0, "magnetic_field_mt": 2.2}])
    db.sensor_konumu_ekle(sid, 1200.0, serbest=False, sol_cm=10, on_cm=20, yukseklik_cm=3)
    if kip is not None:
        db.set_session_parameter(sid, sk.SURUS_KIPI_PARAMETRESI, kip, "")
    return sid


@pytest.fixture
def sahte_tahmin(monkeypatch):
    from servers import sensor_konumu as sk

    cagri: list = []

    def tahmin(P, bobinler, bipolar=None):
        cagri.append(bipolar)
        return 2.0 if bipolar is None else 4.0

    monkeypatch.setattr(sk, "kabin_noktasi", lambda s, o, y: [s, o, y])
    monkeypatch.setattr(sk, "nokta_tahmini", tahmin)
    return cagri


TEK1 = (False, True, True, True, True, False, False)  # bobin 1 tek yönlü (sürülen tek bobin)


@pytest.mark.parametrize("kip,tahmin,bip", [("31", 4.0, TEK1), (None, 2.0, None)])
def test_KRITIK_TY2d_DETAY_ve_CSV_kayittaki_kiple(db, sahte_tahmin, kip, tahmin, bip):  # noqa: F811
    from servers import history_router as h

    sid = _konumlu_seans(db, kip)
    d = h.get_session_full_details(sid, db=db)
    assert [x["tahmin_mt"] for x in d["konum_dilimleri"]] == [None, tahmin]
    satirlar = list(csv.reader(io.StringIO(h.export_coil_runs_csv(sid, db=db).body.decode("utf-8-sig"))))
    i = satirlar.index([])
    assert satirlar[i + 4][5] == str(tahmin)
    assert sahte_tahmin == [bip, bip]


@pytest.mark.parametrize("kip,metin,bip", [("31", "4,00", TEK1), (None, "2,00", None)])
def test_KRITIK_TY2d_PDF_kayittaki_kiple(db, sahte_tahmin, monkeypatch, kip, metin, bip):  # noqa: F811
    from utils import pdf_report_generator as prg

    sid = _konumlu_seans(db, kip)
    g = prg.PDFReportGenerator.__new__(prg.PDFReportGenerator)
    g.db = db
    g.styles = {"Heading3": None, "UnicodeNormal": None}
    g.unicode_font, g.unicode_font_bold = "Helvetica", "Helvetica-Bold"
    eklenen: list = []
    monkeypatch.setattr(prg, "Paragraph", lambda metin, stil: ("P", metin))
    monkeypatch.setattr(prg, "Spacer", lambda *a: ("S",))
    g._add_sensor_konum_table(eklenen, sid)
    tablo = next(x for x in eklenen if isinstance(x, prg.Table))
    assert tablo._cellvalues[2][5] == metin
    assert sahte_tahmin == [bip]


# ── Kontrol `/api/session/start` (gerçek uç + gerçek HardwareController + tmp tedavi DB'si) ───────────────────────────────


def _seans_parametreleri(api, db) -> dict:
    with api._session_lock:
        sid = api._active_session.get("db_session_id")
    assert sid is not None, "seans DB satırı yok"
    return db.get_session_details(sid)["parameters"]


@pytest.mark.parametrize(
    "unipolar,beklenen", [([True] * 5 + [False] * 2, "31"), ([False] * 7, None), ([True] + [False] * 6, "1")]
)
def test_KRITIK_TY2d_Kontrol_seansi_BASLARKEN_surus_kipi_KAYDA(ortam, unipolar, beklenen):
    from servers import sensor_konumu as sk

    api, hc, db, c, _y = ortam
    r = c.post("/api/coil/surus_kipi", json={"unipolar": unipolar[: len(api.STM_COIL_IDS)]})
    assert r.status_code == 200, r.text[:200]
    b = _BOBINLER[0]
    r = c.post("/api/session/start", json=_govde([b], [{"coil_id": b, "frequency": 100, "duty": 25, "phase": 0}]))
    assert r.status_code == 200, r.text[:300]
    p = _seans_parametreleri(api, db)
    assert sk.seans_surus_kipi(p) == beklenen, p
    if beklenen is None:
        assert sk.SURUS_KIPI_PARAMETRESI not in p, "çift yönlü seansın kaydına alan eklendi (BİREBİR değil)"
    assert c.post("/api/session/stop").status_code == 200
    hc.surus_kipi_ayarla(0)


def test_TY2d_kip_YAZILAMAZSA_seans_YINE_baslar(ortam, monkeypatch, caplog):
    import logging

    api, hc, db, c, _y = ortam
    hc.surus_kipi_ayarla(0x1F)
    asil = db.set_session_parameter

    def bozuk(sid, ad, deger, birim=""):
        if ad == "surus_kipi":
            raise OSError("disk")
        return asil(sid, ad, deger, birim)

    monkeypatch.setattr(db, "set_session_parameter", bozuk)
    caplog.set_level(logging.WARNING)
    b = _BOBINLER[0]
    r = c.post("/api/session/start", json=_govde([b], [{"coil_id": b, "frequency": 100, "duty": 25, "phase": 0}]))
    assert r.status_code == 200, r.text[:300]
    with api._session_lock:
        assert api._active_session.get("is_active") is True
    assert "surus_kipi" not in _seans_parametreleri(api, db)
    assert any("TY2d" in r.getMessage() for r in caplog.records), [r.getMessage() for r in caplog.records]
    assert c.post("/api/session/stop").status_code == 200
    hc.surus_kipi_ayarla(0)


def test_TY2d_tek_ek_dosyasi_VAR():
    """Düzenek: tek yönlü eğri eki depoda (TY2b) — yoksa yukarıdaki tek yönlü kapılar kör olurdu."""
    with open(TEK_EK, encoding="utf-8") as fh:
        assert json.load(fh)["duty_egrisi_olcum_tek"]
