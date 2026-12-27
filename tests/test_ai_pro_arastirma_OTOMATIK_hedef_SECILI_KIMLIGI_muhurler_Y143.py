# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""Y143 (S-AII.4, sahip 2026-10-13) — araştırma AI Pro'da "otomatik" hedefle (0) onaylanan seans, onay anında SEÇİLİ hedefin
KİMLİĞİYLE mühürlenir: onay ekranında görülen = sürülen.

ÖLÇÜLEN KUSUR (AI incelemesi AII-2.4, A2 K1.10): `/propose` `organ_id=0` (otomatik) ile çağrılınca mühüre 0 yazılıyordu; onay
ekranı o anki otomatik seçimin ETİKETİNİ ("Tümör 2") gösteriyordu ama seans döngüsü / kare yolu her karede yeniden
"en yüksek öncelikli" hedefi seçiyor → öncelik değişince (odak büyüdü, ışık değişti, yeni tespit) ONAYLANMAYAN hedef sürülüyordu.

SÖZLEŞME (Y143): `/propose` hedef 0 iken o anki seçili hedefin KİMLİĞİNİ mühüre yazar (`specs.organ_id`); `/start` mühürden okur;
döngü / kare yolu yalnız o kimliği sürer (D1.60 2. katman). Seçili hedef yoksa öneri anlaşılır iletiyle REDDEDİLİR. Kimlik
kaybolunca / başka hedefe geçince sürüş durur (AII-2.1 korunur). Mühür onaydan SONRA güncellenmez. Kedi hattı (0 = Tüm Vücut)
DEĞİŞMEZ. `PEMF_ARASTIRMA_AIPRO` ürün varsayılanı KAPALI (Y145) — bu kapı bayrak AÇIK kolla sınar (kapalıyken öneri zaten 409).

KAPI: sahte EN ALT katta (`process_image` + doz modelinin `predict`'i — çağrılan koordinat kaydedilir); sağlayıcı (gerçek
`FantomSaglayici` takip / seçim), `/frame`, `/propose`, `/start`, `_predict_and_drive`, `_drive_coils_ai_pro` ve
`HardwareController` GERÇEK. ⚠️ Beklenen metin BURADA sabittir (ürün sabitinden okunmaz).
"""

from __future__ import annotations

import numpy as np

from pemf_testkit import ai_pro_aparati as ap
from pemf_testkit.kd_kalibrasyon_yardimci import (
    kd_gecerli_kalibrasyon,  # noqa: F401,E402  KD · Y259: kalibrasyon ön koşulu sağlanmış (bu dosya başka kuralı ölçer)
)
from pemf_testkit.ortak.ai_pro_arastirma_OTOMATIK_hedef_SECILI_KIMLIGI_muhurler_Y143 import (
    _hazirlik_karesi,
    _kare,
    _onayla_baslat,
    _oner,
    _urun_sakla,
    o,
)

P1, P2, P3 = (100.0, 100.0), (200.0, 100.0), (300.0, 100.0)
M1, M2, M3 = (-40.0, -60.0, 0.0), (-40.0, 0.0, 0.0), (-40.0, 60.0, 0.0)
SECILEMEDI = "Otomatik seçimde mühürlenecek hedef bulunamadı"


def test_KRITIK_Y143_otomatik_oneri_SECILI_hedefin_KIMLIGINI_muhurler(o):
    _hazirlik_karesi(o, [(P1, M1, 100), (P2, M2, 300), (P3, M3, 200)])  # otomatik seçim: EN BÜYÜK odak = P2 (kimlik 2)
    r = _oner(o, 0)
    assert r.status_code == 200, r.text[:200]
    sp, me = r.json()["specs"], r.json()["meta"]
    assert sp["organ_id"] == 2, f"otomatik (0) öneri seçili hedefin kimliğini mühürlemedi: organ_id={sp['organ_id']!r}"
    assert sp["target_label"] == "Tümör 2", (
        f"onay ekranındaki etiket mühürlenen kimlikle uyuşmuyor: {sp['target_label']!r}"
    )
    assert me.get("otomatik_secim") is True, (
        f"mühür otomatik seçimden geldiğini söylemiyor: {me.get('otomatik_secim')!r}"
    )
    assert tuple(o.doz.cagri[-1]) == M2, f"öneri dozu seçili hedefin konumundan hesaplanmadı: {o.doz.cagri[-1]}"


def test_KRITIK_Y143_onaylanan_otomatik_seans_YALNIZ_muhurlu_kimligi_surer_ve_muhur_ONAYDAN_SONRA_degismez(o):
    _hazirlik_karesi(o, [(P1, M1, 100), (P2, M2, 300), (P3, M3, 200)])
    r = _oner(o, 0)
    assert r.status_code == 200, r.text[:200]
    pid = r.json()["proposalId"]
    # Öneri ile başlatma arasında otomatik seçim DEĞİŞİR (P3 büyüdü) — mühür onaylanan P2'de KALMALI.
    _hazirlik_karesi(o, [(P1, M1, 100), (P2, M2, 300), (P3, M3, 900)])
    s = _onayla_baslat(o, pid)
    assert s.status_code == 200, s.text[:200]
    with o.api._session_lock:
        assert o.api._active_session.get("onay_hedefi") == 2, (
            f"seans mührü onaylanan kimlik (2) değil: {o.api._active_session.get('onay_hedefi')!r}"
        )
    once = len(o.doz.cagri)
    # Seans: P3 hâlâ en büyük → otomatik seçim P3'ü seçerdi; mühürlü seans YALNIZ P2'yi sürer.
    _kare([(P1, M1, 100), (P2, M2, 300), (P3, M3, 900)])
    j = ap.kare(o).json()
    surulen = [tuple(c) for c in o.doz.cagri[once:]]
    assert j.get("driven") is True and surulen and all(c == M2 for c in surulen), (
        f"mühürlü otomatik seans onaylanmayan hedefi sürdü / sürmedi: driven={j.get('driven')} koordinatlar={surulen}"
    )


def test_KRITIK_Y143_muhurlu_kimlik_KAYBOLUNCA_baska_hedef_SURULMEZ(o):
    _hazirlik_karesi(o, [(P1, M1, 100), (P2, M2, 300), (P3, M3, 200)])
    pid = _oner(o, 0).json()["proposalId"]
    assert _onayla_baslat(o, pid).status_code == 200
    once = len(o.doz.cagri)
    _kare([(P1, M1, 100), (P3, M3, 900)])  # mühürlü P2 kayboldu
    j = ap.kare(o).json()
    assert j.get("driven") is not True and not o.doz.cagri[once:], (
        f"mühürlü kimlik kaybolunca başka hedef sürüldü: driven={j.get('driven')} {o.doz.cagri[once:]}"
    )


def test_KRITIK_Y143_secili_hedef_YOKKEN_otomatik_oneri_ANLASILIR_iletiyle_REDDEDILIR(o):
    import time

    # Konumlanmış görünen ama seçili hedef kimliği OKUNAMAYAN önbellek (eski biçim / kimlik düşmüş) → mühürlenecek hedef yok.
    o.air._ai_organ_cache.update(
        {
            "x_mm": -40.0,
            "y_mm": 0.0,
            "z_mm": 0.0,
            "reliability": 0.9,
            "localized": True,
            "at": time.time(),
            "organ_id": 0,
            "kedi_var": True,
            "model": "fantom",
            "target_label": "Tümör 2",
            "secili_id": None,
        }
    )
    r = _oner(o, 0)
    assert r.status_code == 409, f"seçili hedef yokken otomatik öneri verildi ({r.status_code}): {r.text[:200]}"
    assert SECILEMEDI in r.json().get("detail", ""), r.json()
    assert "elle seçin" in r.json().get("detail", ""), f"ret iletisi eylem söylemiyor: {r.json()}"


def test_KARSIT_Y143_elle_secilen_hedef_AYNEN_muhurlenir(o):
    o.air._ai_organ_id = 3
    _hazirlik_karesi(o, [(P1, M1, 100), (P2, M2, 300), (P3, M3, 200)])
    r = _oner(o, 3)
    assert r.status_code == 200 and r.json()["specs"]["organ_id"] == 3, r.text[:200]
    assert not r.json()["meta"].get("otomatik_secim")


def test_KARSIT_Y143_KEDI_tum_vucut_0_DEGISMEZ(o, monkeypatch):
    import time

    monkeypatch.setattr(o.air, "_predict_and_drive", lambda *a, **k: ([0.2] * 7, [0.0] * 7, 0.1))
    monkeypatch.setattr(o.air, "_ai_hedef_modeli", "kedi")
    o.air._ai_organ_cache.update(
        {
            "x_mm": 0.0,
            "y_mm": 0.0,
            "z_mm": 0.0,
            "reliability": 0.9,
            "localized": True,
            "at": time.time(),
            "organ_id": 0,
            "kedi_var": True,
            "model": "kedi",
        }
    )
    r = o.c.post("/api/ai/pro/propose", json={"organ_id": 0, "duration_minutes": 5})
    assert r.status_code == 200 and r.json()["specs"]["organ_id"] == 0, r.text[:200]
