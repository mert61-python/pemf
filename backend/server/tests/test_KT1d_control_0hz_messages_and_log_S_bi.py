# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""KT1d (istem 89 · Y424) — Kontrol sekmesinde 0 Hz iletileri ve kaydı (bağımsız inceleme S-BI.1 / S-BI.2 / BI-A5).

0 Hz BAŞLATMA = o bobin için DURDURMA (A-05, `sifir_hz_durdurma_mi`); bobin sürüşü bu kapıda DEĞİŞMEZ. Ölçülen kusurlar:

* S-BI.1: "Bobin Ayarlarıyla Başlat"ta BÜTÜN bobin kartları 0 Hz → bobinler park edildi ama yanıt "donanım komutu kabul
  etmedi" diyordu (park metni yalnız GÖVDE frekansı 0 iken). Ayrıca gövde (üst satır) 0, kartlar dolu ve donanım reddedince
  gerçek neden ("kablo") yerine "0 Hz = durdurma" deniyordu.
* S-BI.2: "Parametreleri Uygula"da (`/api/coil/batch`) 0 Hz yapılan bobinin satırı "invalid" → arayüz "güncellenemedi".
  Artık STOP kuyruğa verildiyse satır "stopped" (bobin durduruldu); verilemediyse "invalid" kalır (teyitsiz durdurma).
* BI-A5: park edilen bobin seansın `bobin_ayarlari` kaydına protokol tabanıyla "1 Hz, %25" yazılıyordu → geçmiş / PDF
  aralığı "1–100 Hz". Artık karta GİDEN değer: 0 Hz, %0 (STOP).

Düzenek KT1b kapısıyla AYNI (gerçek uçlar + gerçek `HardwareController` kayıtçı kuyruk + tmp tedavi DB'si).
"""

from __future__ import annotations

import json

from pemf_testkit.shared.KT1b_two_starts_per_coil_time_Y402 import (
    _BOBINLER,
    _govde,
    _paketler,
    _parametreler,
    _seans_kimligi,
    ortam,
)


def _surulen_var(hc) -> bool:
    from pemf_testkit.recorder_hardware import paket_coz

    return any(d > 0 for p in _paketler(hc) for d in paket_coz(p)[0])


def _satir(b, f, d=25, faz=0, dk=5):
    return {"coil_id": b, "frequency": f, "duty": d, "phase": faz, "duration_minutes": dk}


# ── S-BI.1: "Bobin Ayarlarıyla Başlat"ta BÜTÜN kartlar 0 Hz → park iletisi ────────────────────────────────────────────────


def test_KRITIK_S_BI1_bobin_ayarlariyla_HEPSI_0Hz_park_iletisi_donanim_reddi_DEMEZ(ortam):
    from pemf_backend.common import translate as ceviri

    o = ortam
    b1, b2 = _BOBINLER[:2]
    r = o.c.post("/api/session/start", json=_govde([b1, b2], [_satir(b1, 0), _satir(b2, 0, 40)], baslatma_turu="bobin"))
    assert r.status_code == 503, r.text[:300]
    detay = r.json().get("detail")
    assert "0 Hz" in detay, f"park yerine: {detay!r}"
    assert detay == ceviri.t("seans.hata.sifirHzBobinler"), f"park yerine: {detay!r}"
    assert detay != ceviri.t("seans.hata.sifirHz")  # üst satır değil, KARTLAR 0 Hz — ileti kartları söyler
    assert not _surulen_var(o.hc), "park isteğinde bobin SÜRÜLDÜ"
    assert o.api._active_session.get("is_active") is not True


def test_KARSIT_toplu_0Hz_ESKI_sifirHz_iletisi_aynen(ortam):
    from pemf_backend.api.api_server import sifir_hz_seans_mesaji

    o = ortam
    b1, b2 = _BOBINLER[:2]
    r = o.c.post(
        "/api/session/start",
        json=_govde([b1, b2], [_satir(b1, 0), _satir(b2, 0)], frequency=0, baslatma_turu="toplu"),
    )
    assert (r.status_code, r.json().get("detail")) == (503, sifir_hz_seans_mesaji())
    assert not _surulen_var(o.hc)


def test_KARSIT_eski_istemci_govde_0Hz_listesiz_ESKI_sifirHz_iletisi(ortam):
    from pemf_backend.api.api_server import sifir_hz_seans_mesaji

    o = ortam
    r = o.c.post("/api/session/start", json=_govde([_BOBINLER[0]], frequency=0))
    assert (r.status_code, r.json().get("detail")) == (503, sifir_hz_seans_mesaji())


def test_KARSIT_yalniz_ESP_slotu_ESP_KAPALI_govde_kurali_aynen(ortam):
    """Kapsamda STM bobini yok (yalnız slot 8 istendi, ESP kapalı → kapsamdan çıktı): park kararı ESKİ kural, gövde frekansı."""
    from pemf_backend.api.api_server import sifir_hz_seans_mesaji

    from pemf_testkit.topology import TUM_ESP

    o = ortam
    esp = sorted(TUM_ESP)
    assert esp and not o.api.live_state.esp_etkin(), "senaryo: ESP kapalı olmalı"
    r0 = o.c.post("/api/session/start", json=_govde(esp, frequency=0, baslatma_turu="bobin"))
    assert (r0.status_code, r0.json().get("detail")) == (503, sifir_hz_seans_mesaji())
    r1 = o.c.post("/api/session/start", json=_govde(esp, [_satir(esp[0], 0)], baslatma_turu="bobin"))
    assert r1.status_code == 503 and "0 Hz" not in r1.json().get("detail", ""), r1.text[:300]


def test_KRITIK_ust_satir_0_kartlar_DOLU_donanim_reddinde_GERCEK_neden_soylenir(ortam, monkeypatch):
    """Bobin Ayarlarıyla Başlat'ta üst satır 0 Hz ama kartlar 100 Hz: bobinler park İSTENMEDİ — donanım (kopuk STM) reddederse
    yanıt "0 Hz = durdurma" DEĞİL, donanımın kendi nedeni."""
    o = ortam
    b1, b2 = _BOBINLER[:2]
    neden = "SAHTE-KOPUK-STM-NEDENI"
    monkeypatch.setattr(o.hc, "_stm_baslatma_engeli", lambda: neden)
    r = o.c.post(
        "/api/session/start",
        json=_govde([b1, b2], [_satir(b1, 100), _satir(b2, 120)], frequency=0, baslatma_turu="bobin"),
    )
    assert r.status_code == 503, r.text[:300]
    assert neden in r.json().get("detail", ""), r.text[:300]


def test_KARSIT_BIR_kart_0Hz_oteki_donanimca_REDDEDILIRSE_park_DEGIL_gercek_neden(ortam, monkeypatch):
    """Park iletisi yalnız BÜTÜN kartlar 0 Hz iken: biri 0 Hz, öteki sürülmek istenip donanım (kopuk STM) reddettiyse neden
    donanımınkidir — "park edildi" denirse operatör kabloyu aramaz."""
    o = ortam
    b1, b2 = _BOBINLER[:2]
    neden = "SAHTE-KOPUK-STM-NEDENI"
    monkeypatch.setattr(o.hc, "_stm_baslatma_engeli", lambda: neden)
    r = o.c.post("/api/session/start", json=_govde([b1, b2], [_satir(b1, 0), _satir(b2, 100)], baslatma_turu="bobin"))
    assert r.status_code == 503 and neden in r.json().get("detail", ""), r.text[:300]


def test_KARSIT_bobin_ayarlariyla_BIR_kart_0Hz_seans_BASLAR_oteki_surulur(ortam):
    o = ortam
    b1, b2 = _BOBINLER[:2]
    r = o.c.post("/api/session/start", json=_govde([b1, b2], [_satir(b1, 0), _satir(b2, 100)], baslatma_turu="bobin"))
    assert r.status_code == 200, r.text[:300]
    assert o.hc.coils_state[b1]["is_running"] is False and o.hc.coils_state[b2]["is_running"] is True


# ── BI-A5: park edilen bobin kayıtta "1 Hz" UYDURMAZ ──────────────────────────────────────────────────────────────────────


def test_KRITIK_BI_A5_park_edilen_bobin_KAYITTA_0Hz_yuzde_0_gecmis_ve_PDF_araligi(ortam):
    from pemf_backend.common import translate as ceviri
    from pemf_backend.reports.pdf_report_generator import PDFReportGenerator

    o = ortam
    b1, b2, b3 = _BOBINLER[:3]
    satirlar = [_satir(b1, 0, 40, 90, 3), _satir(b2, 100, 25, 0, 2), _satir(b3, 120, 30, 45, 4)]
    r = o.c.post("/api/session/start", json=_govde([b1, b2, b3], satirlar, baslatma_turu="bobin"))
    assert r.status_code == 200, r.text[:300]
    sid = _seans_kimligi(o)
    prm = _parametreler(o.db, sid)
    ayar = {s["coil_id"]: s for s in json.loads(prm["bobin_ayarlari"]["value"])}
    assert ayar[b1] == {"coil_id": b1, "frequency": 0.0, "duty": 0.0, "phase": 90.0, "duration_minutes": 3}, ayar[b1]
    # sürülen bobinler karta GİDEN değeriyle (değişmedi)
    assert ayar[b2] == {"coil_id": b2, "frequency": 100.0, "duty": 25.0, "phase": 0.0, "duration_minutes": 2}
    assert ayar[b3] == {"coil_id": b3, "frequency": 120.0, "duty": 30.0, "phase": 45.0, "duration_minutes": 4}
    d = o.c.get(f"/api/history/{sid}/details").json()["session"]
    assert d["bobin_ayar_araligi"]["frequency"] == [0.0, 120.0]
    assert d["bobin_ayar_araligi"]["duty"] == [0.0, 30.0]
    gen = PDFReportGenerator.__new__(PDFReportGenerator)
    pdf = dict(gen._session_info_rows({"frequency_hz": 100}, prm, include_patient_info=True))
    assert pdf[ceviri.t("pdf.seans.bobinAyari")].startswith("0–120 Hz"), pdf[ceviri.t("pdf.seans.bobinAyari")]


# ── S-BI.2: "Parametreleri Uygula"da 0 Hz bobin → satır "stopped" (bobin durduruldu) ─────────────────────────────────────


def test_KRITIK_S_BI2_batch_0Hz_bobin_satiri_STOPPED_oteki_GUNCELLENIR(ortam):
    from pemf_testkit.recorder_hardware import paket_coz

    o = ortam
    b1, b2 = _BOBINLER[:2]
    assert o.c.post("/api/session/start", json=_govde([b1, b2], baslatma_turu="toplu")).status_code == 200
    r = o.c.post(
        "/api/coil/batch",
        json={
            "coil_ids": [b1, b2], "freq": 100, "duty": 25, "phase": 0, "duration": 300, "start": True,
            "bobin_parametreleri": [_satir(b1, 0), _satir(b2, 120, 30)],
        },
    )  # fmt: skip
    assert r.status_code == 200, r.text[:300]
    satirlar = {s["coilId"]: s["status"] for s in r.json()["results"]}
    assert satirlar == {b1: "stopped", b2: "success"}, satirlar
    assert "sifirHzDurdurma" not in r.json()  # gövde 0 Hz değil (tek bobin durdu)
    assert o.hc.coils_state[b1]["is_running"] is False and o.hc.coils_state[b2]["is_running"] is True
    duty, _faz, freq, *_ = paket_coz(_paketler(o.hc)[-1])
    assert duty[b1 - 1] == 0.0 and freq[b2 - 1] == 120.0, (duty, freq)


def test_KARSIT_S_BI2_STOP_kuyruga_VERILEMEZSE_durduruldu_DEMEZ(ortam, monkeypatch):
    o = ortam
    b1, b2 = _BOBINLER[:2]
    assert o.c.post("/api/session/start", json=_govde([b1, b2], baslatma_turu="toplu")).status_code == 200
    monkeypatch.setattr(o.hc, "_send_stm_manual_update", lambda: False)
    r = o.c.post(
        "/api/coil/batch",
        json={"coil_ids": [b1], "freq": 100, "duty": 25, "start": True, "bobin_parametreleri": [_satir(b1, 0)]},
    )
    assert [s["status"] for s in r.json()["results"]] == ["invalid"], r.text[:300]


def test_KARSIT_S_BI2_govde_0Hz_batch_satirlari_ESKISI_gibi_success(ortam):
    o = ortam
    b1, b2 = _BOBINLER[:2]
    assert o.c.post("/api/session/start", json=_govde([b1, b2], baslatma_turu="toplu")).status_code == 200
    r = o.c.post("/api/coil/batch", json={"coil_ids": [b1, b2], "freq": 0, "duty": 25, "start": True}).json()
    assert r.get("sifirHzDurdurma") is True and [s["status"] for s in r["results"]] == ["success", "success"], r
