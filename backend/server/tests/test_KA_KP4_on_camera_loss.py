# -*- coding: utf-8 -*-
"""KA KP4 (istem 112 · Y476 · plan `DENETIM\\ZINCIR\\KA\\UYGULAMA-PLANI.md`) — KAMERA KOPUNCA İLETİ + YENİDEN AÇMA.

KÖK NEDEN: seans döngüsü 3 ardışık okuma hatasında STOP veriyordu (DOĞRU, `_kamera_kaybi_stopu`) ama önbelleğe dokunmuyordu → ekranda son
overlay + "✓ Konumlandı" + "Güven %94" kalıyordu; `cap` nesnesi yeniden AÇILMIYORDU (USB geri takılınca OpenCV aynı nesneden kare vermez)
→ "hiçbir şey olmuyor". Hazırlık döngüsü okuyamazsa sessizce bekliyordu.
SÖZLEŞME: STOP ÖNCE ve AYNEN; sonra önbellek geçersiz + `kamera_koptu` (status / ai_vision `kameraKoptu`); kopukken 2 sn'de bir kamera
yeniden açılır, açılınca işaret iner ve yeniden lokalizasyon kurulur — yeniden açma kendi başına bobin SÜRMEZ. Kamera sahte (gerçek
kamera AÇILMAZ), zaman modül-yerel sahte (`ai_router.time`), donanım kayıtçı.
"""

from __future__ import annotations

import time

import numpy as np
import pytest
from pemf_backend.api import ai_router as air

from pemf_testkit import ai_pro_rig as ap
from pemf_testkit.shared.KP_ai_router_ai_pro_loops import _GERCEK_LOKALIZE, _GERCEK_TAHMIN, _Kamera, _sahte_zaman

KARE = np.zeros((48, 64, 3), np.uint8)


class _Donanim:
    def __init__(self, olaylar):
        self.olaylar = olaylar

    def update_coil(self, cid, *a, start=True, **k):
        self.olaylar.append(("surus" if start else "stop", cid))
        return True

    def calisan_bobin_durumu(self):
        return {}

    def stop_all_coils(self):
        return None


def _kameralar(monkeypatch, *kameralar):
    """`cv2.VideoCapture` sırayla verilen sahte kameraları açar (yeniden açma = sıradaki)."""
    sira = list(kameralar)
    acilan = []

    def _ac(indeks, *a):
        acilan.append(indeks)
        return sira.pop(0) if len(sira) > 1 else sira[0]

    monkeypatch.setattr(air.cv2, "VideoCapture", _ac)
    return acilan


@pytest.fixture
def ns(monkeypatch, tmp_path):
    o = ap.kur(monkeypatch, tmp_path, dongu_noop=False)
    monkeypatch.setattr(o.air, "_localize_organ", _GERCEK_LOKALIZE)
    monkeypatch.setattr(o.air, "_predict_and_drive", _GERCEK_TAHMIN)
    try:
        yield o
    finally:
        o.air._ai_loop_active = False
        o.geri()
        o.c.close()


def test_KRITIK_seansta_kamera_KOPUNCA_once_STOP_sonra_ileti_YENIDEN_ACILINCA_lokalizasyondan_ONCE_surus_YOK(
    ns, monkeypatch
):
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef
    from pemf_backend.device import estop_latch

    olaylar: list = []
    monkeypatch.setattr(ns.api.state, "hardware", _Donanim(olaylar))
    ap.muhurlu_seans_yaz(ns.api, onay_hedefi=2)
    monkeypatch.setattr(ai_pro_hedef.KediSaglayici, "yukle", lambda self: None)
    monkeypatch.setattr(ai_pro_hedef.KediSaglayici, "predict", lambda self, *a, **k: ([0.3] * 7, [0.0] * 7, 1.0))

    def _lokalize(self, kare, oid):
        olaylar.append(("lokalize", None))
        return True, 10.0, 20.0, 30.0, 0.9, np.full((20, 20, 3), 50, np.uint8), True, None

    monkeypatch.setattr(ai_pro_hedef.KediSaglayici, "localize", _lokalize)
    gercek_isaret = air._kamera_koptu_isaretle
    ara = {}

    def _isaret():
        olaylar.append(("koptu", None))
        gercek_isaret()
        ara.update(air._ai_organ_cache)

    monkeypatch.setattr(air, "_kamera_koptu_isaretle", _isaret)
    monkeypatch.setattr(ns.api, "_ws_broadcast_sync", lambda m: None)
    monkeypatch.setattr(ns.api, "_mqtt_publish", lambda *a: None)
    kopuk = _Kamera([None, None, None, None], lambda: None)  # USB çekildi: hep okuma hatası
    taze = _Kamera([KARE, KARE], lambda: setattr(ns.air, "_ai_loop_active", False))
    acilan = _kameralar(monkeypatch, kopuk, taze)

    def _her_uykuda(n):
        if n >= 8:
            ns.air._ai_loop_active = False

    _sahte_zaman(monkeypatch, [], _her_uykuda)
    monkeypatch.setattr(
        ns.air,
        "_ai_organ_cache",
        {
            **air._ai_organ_cache,
            "localized": True,
            "reliability": 0.94,
            "overlay_bgr": KARE,
            "organ_id": 2,
            "at": time.time(),
        },
    )
    monkeypatch.setattr(ns.air, "_ai_organ_id", 2)
    monkeypatch.setattr(ns.air, "_ai_relocalize", False)
    monkeypatch.setattr(ns.air, "_ai_hedef_modeli", "kedi")
    monkeypatch.setattr(ns.air, "_ai_duration_min", 5)
    monkeypatch.setattr(ns.air, "_ai_started_at", time.monotonic())
    monkeypatch.setattr(ns.air, "_ai_dongu_no", 51)
    monkeypatch.setattr(ns.air, "_ai_loop_active", True)
    ns.air._ai_pro_loop({"nesil": estop_latch.nesil(), "onay": "test-onay", "dongu": 51, "hedef": 2})

    assert ara["kamera_koptu"] is True and ara["localized"] is False and ara["overlay_bgr"] is None, ara
    assert ara["reliability"] == 0.0 and ara["kapi_eylem"] == "" and ara["kapi_uyari"] == ""
    ilk_koptu = olaylar.index(("koptu", None))
    assert [o for o in olaylar[:ilk_koptu]] == [("stop", c) for c in range(1, 8)], (
        "STOP işaretten ÖNCE ve AYNEN gitmeli"
    )
    assert kopuk.birakildi and len(acilan) == 2, "kopuk kamera bırakılıp yeniden açılmadı"
    # Yeniden açılınca konum YENİDEN ölçülür (panel hedefi görsün) ama TE-4 (Y521, 2.4.2): kamera dönüşü bobin SÜRMEZ — kayıp
    # duraklatması operatörün Sürdür'ünü ister (eskiden lokalizasyondan sonra kendiliğinden sürüyordu).
    sonrasi = olaylar[ilk_koptu:]
    assert ("lokalize", None) in sonrasi, "kamera yeniden açılınca konum yeniden ölçülmedi"
    assert not [o for o in sonrasi if o[0] == "surus"], (
        f"TE-4: kamera dönünce bobin operatör onayı OLMADAN sürüldü: {sonrasi}"
    )
    assert (
        estop_latch.kayip_duraklatmasi()["aktif"] is True and estop_latch.kayip_duraklatmasi()["neden"] == "kamera"
    )
    assert air._ai_organ_cache["kamera_koptu"] is False and taze.birakildi


def test_KRITIK_hazirlikta_kamera_KOPUNCA_ileti_STOP_YOK_yeniden_acilir(monkeypatch):
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef
    from pemf_backend.api import api_server as api

    stoplar = []
    monkeypatch.setattr(api, "_stop_session_coils", lambda *a, **k: stoplar.append(a))
    monkeypatch.setattr(ai_pro_hedef.KediSaglayici, "yukle", lambda self: None)
    lokal = []
    monkeypatch.setattr(
        air, "_localize_organ", lambda kare, oid: lokal.append(1) or (False, 0, 0, 0, 0.0, None, True, None)
    )
    monkeypatch.setattr(api, "_ws_broadcast_sync", lambda m: None)
    kopuk = _Kamera([None, None, None], lambda: None)
    taze = _Kamera([KARE], lambda: setattr(air, "_ai_hazirlik_active", False))
    acilan = _kameralar(monkeypatch, kopuk, taze)
    ara = {}
    gercek_isaret = air._kamera_koptu_isaretle
    monkeypatch.setattr(air, "_kamera_koptu_isaretle", lambda: gercek_isaret() or ara.update(air._ai_organ_cache))
    _sahte_zaman(monkeypatch, [])
    monkeypatch.setattr(air, "_ai_organ_cache", {**air._ai_organ_cache, "localized": True, "organ_id": -1, "at": 0.0})
    monkeypatch.setattr(air, "_ai_hazirlik_active", True)
    monkeypatch.setattr(air, "_ai_hazirlik_started_at", 0.0)
    monkeypatch.setattr(air, "_ai_relocalize", False)
    monkeypatch.setattr(air, "_ai_hedef_modeli", "kedi")
    air._ai_hazirlik_loop()
    assert ara["kamera_koptu"] is True and ara["localized"] is False
    assert stoplar == [], "hazırlıkta sürüş yok — STOP gönderilmez"
    assert len(acilan) == 2 and kopuk.birakildi and taze.birakildi
    assert air._ai_organ_cache["kamera_koptu"] is False and lokal == [1], "yeniden açılınca yeniden lokalize edilmedi"


def test_status_kameraKoptu_alani(ns, monkeypatch):
    monkeypatch.setattr(ns.air, "_ai_organ_cache", {**air._ai_organ_cache, "kamera_koptu": True})
    assert ns.c.get("/api/ai/pro/status").json()["kameraKoptu"] is True
    monkeypatch.setattr(ns.air, "_ai_organ_cache", {**air._ai_organ_cache, "kamera_koptu": False})
    assert ns.c.get("/api/ai/pro/status").json()["kameraKoptu"] is False


class _Acilmaz:
    birakildi = False

    def isOpened(self):  # noqa: N802
        return False

    def release(self):
        self.birakildi = True


class _BirakilamazKamera:
    def release(self):
        raise RuntimeError("sürücü dondu")


def test_yeniden_acma_KISITLI_secim_hatasi_ve_acilmayan_kamera(monkeypatch, caplog):
    from pemf_backend.cabin import cabin_camera

    eski = _BirakilamazKamera()
    acma = {"son": time.monotonic()}
    cagri = []
    monkeypatch.setattr(cabin_camera, "kamera_ac", lambda cv2: cagri.append(1) or (_Acilmaz(), 0))
    assert air._kamera_yeniden_ac(eski, acma) is eski and cagri == [], "2 sn dolmadan yeniden açıldı"
    acma["son"] = 0.0
    assert air._kamera_yeniden_ac(eski, acma) is eski and cagri == [1], "açılamayan kamera kullanılmamalı"

    def _secilmedi(cv2):
        raise cabin_camera.KameraSecilmedi()

    monkeypatch.setattr(cabin_camera, "kamera_ac", _secilmedi)
    acma["son"] = 0.0
    assert air._kamera_yeniden_ac(eski, acma) is eski
    assert "yeniden açılamadı" in caplog.text


def test_kare_gelince_BAYAT_kopuk_isareti_iner(monkeypatch):
    monkeypatch.setattr(air, "_ai_organ_cache", {**air._ai_organ_cache, "kamera_koptu": True})
    air._kamera_kare_verdi()
    assert air._ai_organ_cache["kamera_koptu"] is False
    air._kamera_kare_verdi()  # işaret yokken dokunmaz
    assert air._ai_organ_cache["kamera_koptu"] is False


class _Acilan:
    def isOpened(self):  # noqa: N802
        return True

    def release(self):
        return None


def test_KRITIK_yeniden_acilinca_YENIDEN_LOKALIZASYON_kurulur_konum_gecersiz_bobin_SURULMEZ(monkeypatch):
    from pemf_backend.cabin import cabin_camera

    yeni = _Acilan()
    monkeypatch.setattr(cabin_camera, "kamera_ac", lambda cv2: (yeni, 0))
    monkeypatch.setattr(air, "_ai_relocalize", False)
    monkeypatch.setattr(air, "_ai_organ_cache", {**air._ai_organ_cache, "localized": True, "kamera_koptu": True})
    surus = []
    monkeypatch.setattr(air, "_drive_coils_ai_pro", lambda *a, **k: surus.append(a))
    assert air._kamera_yeniden_ac(_Acilmaz(), {"son": 0.0}) is yeni
    assert air._ai_relocalize is True and air._ai_organ_cache["localized"] is False
    assert air._ai_organ_cache["kamera_koptu"] is True, "kare gelmeden 'yeniden bağlandı' sayılmaz"
    assert surus == []
