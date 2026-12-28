# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""S-KT1d.3 (koordinatör 05-12 10:3x · Y425; istem 77 YC1) — 0 Hz park ile geri alınan seansın GEÇMİŞ satırı.

0 Hz BAŞLATMA = o bobin için DURDURMA (A-05, `sifir_hz_durdurma_mi`). Seansın BÜTÜN bobinleri 0 Hz iken (KT1 bobin
başına kartlar ya da eski üst satır yolu) hiçbir bobin sürülmez; seans DB satırı açılmış olduğundan geri alınır
(`_seansi_geri_al`). KT1d yanıt iletisini düzeltti ("bobinler park edildi") ama satır hâlâ `donanim-reddi` sebebiyle
mühürleniyordu → geçmişte "Donanım Reddetti". Donanım REDDETMEDİ — kullanıcı durdurma değeri girdi → satır
"İptal Edildi" (`cancelled`, mevcut `seans.durum.cancelled` etiketi; yeni anahtar YOK).

Karşıt: gerçek donanım reddi (kartlar dolu / bir kart 0 Hz + öteki reddedildi) "Donanım Reddetti" KALIR.
Düzenek KT1b / KT1d kapısıyla AYNI (gerçek uçlar + gerçek `HardwareController` kayıtçı kuyruk + tmp tedavi DB'si).
"""

from __future__ import annotations

from pemf_testkit.shared.KT1b_two_starts_per_coil_time_Y402 import _BOBINLER, _govde, ortam

_IPTAL = "cancelled"


def _durumlar(db) -> list[str]:
    with db._get_connection() as conn:
        return [r[0] for r in conn.execute("SELECT session_status FROM treatment_sessions ORDER BY id").fetchall()]


def _satir(b, f, d=25, faz=0, dk=5):
    return {"coil_id": b, "frequency": f, "duty": d, "phase": faz, "duration_minutes": dk}


def _donanim_reddi() -> str:
    from pemf_backend.database.treatment_history_db import SEANS_DURUMU_DONANIM_REDDI

    return SEANS_DURUMU_DONANIM_REDDI


def test_KRITIK_bobin_ayarlariyla_HEPSI_0Hz_geri_alinan_satir_IPTAL_EDILDI_donanim_reddi_DEGIL(ortam):
    o = ortam
    b1, b2 = _BOBINLER[:2]
    r = o.c.post("/api/session/start", json=_govde([b1, b2], [_satir(b1, 0), _satir(b2, 0, 40)], baslatma_turu="bobin"))
    assert r.status_code == 503, r.text[:300]
    assert o.api._active_session.get("is_active") is not True
    assert _durumlar(o.db) == [_IPTAL], f"0 Hz park satırı: {_durumlar(o.db)}"


def test_KRITIK_ust_satir_0Hz_toplu_geri_alinan_satir_IPTAL_EDILDI(ortam):
    o = ortam
    b1, b2 = _BOBINLER[:2]
    r = o.c.post(
        "/api/session/start",
        json=_govde([b1, b2], [_satir(b1, 0), _satir(b2, 0)], frequency=0, baslatma_turu="toplu"),
    )
    assert r.status_code == 503, r.text[:300]
    assert _durumlar(o.db) == [_IPTAL], f"üst satır 0 Hz satırı: {_durumlar(o.db)}"


def test_KRITIK_eski_istemci_govde_0Hz_listesiz_satir_IPTAL_EDILDI(ortam):
    o = ortam
    r = o.c.post("/api/session/start", json=_govde([_BOBINLER[0]], frequency=0))
    assert r.status_code == 503, r.text[:300]
    assert _durumlar(o.db) == [_IPTAL], f"eski istemci 0 Hz satırı: {_durumlar(o.db)}"


def test_KARSIT_kartlar_DOLU_donanim_reddi_satiri_DONANIM_REDDETTI_kalir(ortam, monkeypatch):
    o = ortam
    b1, b2 = _BOBINLER[:2]
    monkeypatch.setattr(o.hc, "_stm_baslatma_engeli", lambda: "SAHTE-KOPUK-STM-NEDENI")
    r = o.c.post(
        "/api/session/start",
        json=_govde([b1, b2], [_satir(b1, 100), _satir(b2, 120)], frequency=0, baslatma_turu="bobin"),
    )
    assert r.status_code == 503, r.text[:300]
    assert _durumlar(o.db) == [_donanim_reddi()], f"gerçek donanım reddi: {_durumlar(o.db)}"


def test_KARSIT_BIR_kart_0Hz_oteki_REDDEDILIRSE_satir_DONANIM_REDDETTI(ortam, monkeypatch):
    o = ortam
    b1, b2 = _BOBINLER[:2]
    monkeypatch.setattr(o.hc, "_stm_baslatma_engeli", lambda: "SAHTE-KOPUK-STM-NEDENI")
    r = o.c.post("/api/session/start", json=_govde([b1, b2], [_satir(b1, 0), _satir(b2, 100)], baslatma_turu="bobin"))
    assert r.status_code == 503, r.text[:300]
    assert _durumlar(o.db) == [_donanim_reddi()], f"karma (biri park, öteki red): {_durumlar(o.db)}"


def test_KARSIT_iptal_etiketi_MEVCUT_anahtar_TR_EN():
    """Yeni katalog anahtarı YOK: satır mevcut `seans.durum.cancelled` ile gösterilir (TR "İptal Edildi" / EN "Canceled")."""
    from pemf_backend.common import translate as ceviri
    from pemf_backend.session.session_status import DURUM_ETIKETLERI

    assert DURUM_ETIKETLERI[_IPTAL] == "seans.durum.cancelled"
    assert ceviri.t("seans.durum.cancelled", dil="tr") == "İptal Edildi"
    assert ceviri.t("seans.durum.cancelled", dil="en") == "Canceled"
