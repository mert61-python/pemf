# -*- coding: utf-8 -*-
"""S-DI.13 (istem 110 R1 · DI4 canlı testi) — aktif seansın GEÇEN süresi canlı durumda HESAPLANIR (ikiz `seans.gecenSn` hep 0 DEĞİL).

ÖLÇÜLEN KUSUR (DI4, 06-12): `activeTreatment.elapsedSec` sunucuda yalnız başlat / durdur'da yazılıyordu (varsayılan 0; arayüz kendi
sayacını kullanıyor) → dijital ikize giden `pemf.ikiz.durum.seans.gecenSn` ve `pemf.ikiz.hedef.seans.gecenSn` seanslı 209 / 209
iletide 0 ("ölçülmeyen null, 0 DEĞİL" kuralına da aykırı). GA v1 köprüsünden beri; Kontrol'ün seans benimsemesi (Y212) de 0 okuyordu.
Düzeltme: seans AKTİF olurken taban (monotonik an + geçen sn + duvar saati başlangıcı) tutulur; canlı durum kopyası (WS anlık görüntü,
`session_update`, ikiz hedefi) `elapsedSec`'i O ANDA hesaplar ve `baslangicEpoch` (yalnız-ek) verir; aktif değilken None.
Kapı: GERÇEK `live_state` + GERÇEK `api_server._ikiz_hedef`; sahte yalnız `live_state.time` (saat). Yayın kuyruğu dinlenir.
"""

from __future__ import annotations

import types

import pytest


@pytest.fixture
def canli(monkeypatch):
    from pemf_backend.device import estop_mandali
    from pemf_backend.device import live_state as ls

    saat = {"mono": 1000.0, "duvar": 1_800_000_000.0}
    monkeypatch.setattr(
        ls,
        "time",
        types.SimpleNamespace(monotonic=lambda: saat["mono"], time=lambda: saat["duvar"], sleep=lambda _s: None),
    )
    monkeypatch.setattr(estop_mandali, "baslatma_engeli", lambda *_a, **_k: False)
    monkeypatch.setattr(estop_mandali, "mandalli_mi", lambda: False)
    yayinlar: list = []
    monkeypatch.setattr(ls, "_ws_broadcast_sync", lambda m: yayinlar.append(m))
    with ls._live_state_lock:
        eski = dict(ls._live_state["activeTreatment"])
    eski_taban = getattr(ls, "_gecen_taban", None)
    try:
        yield types.SimpleNamespace(ls=ls, saat=saat, yayinlar=yayinlar)
    finally:
        with ls._live_state_lock:
            ls._live_state["activeTreatment"].clear()
            ls._live_state["activeTreatment"].update(eski)
        ls._gecen_taban = eski_taban


def _ilerlet(c, sn: float) -> None:
    c.saat["mono"] += sn
    c.saat["duvar"] += sn


def test_KRITIK_elle_seans_tek_yazim_sonra_GECEN_sure_anlik_goruntude_ve_ikiz_hedefinde_ilerler(canli):
    from pemf_backend.api import api_server as api

    c = canli
    c.ls.update_live_session_state(is_active=True, mode="Manuel", freq=100, duration_sec=1200)
    _ilerlet(c, 65.4)
    at = c.ls._build_ws_snapshot()["activeTreatment"]
    assert at["elapsedSec"] == 65, f"geçen süre {at['elapsedSec']} (hep 0 kusuru)"
    assert at["baslangicEpoch"] == pytest.approx(1_800_000_000.0)
    hedef = api._ikiz_hedef()
    assert hedef["seans"]["gecenSn"] == 65 and hedef["seans"]["sureSn"] == 1200
    assert c.ls.aktif_tedavi_kopyasi()["elapsedSec"] == 65


def test_KRITIK_AI_Pro_her_tur_yazimi_tabani_SIFIRLAMAZ_olcum_yayini_guncel_sure_tasir(canli):
    c = canli
    c.ls.update_live_session_state(is_active=True, mode="AI Pro · Fantom", freq=40, duration_sec=600)
    _ilerlet(c, 30)
    c.ls.update_live_session_state(is_active=True, mode="AI Pro · Fantom", freq=40, duration_sec=600)  # sonraki tur
    assert c.yayinlar[-1]["type"] == "session_update" and c.yayinlar[-1]["data"]["elapsedSec"] == 30
    _ilerlet(c, 12)
    assert c.ls.update_measured_intensity(1.5, 6, 1.6) is True
    assert c.yayinlar[-1]["data"]["elapsedSec"] == 42


def test_KARSIT_seans_bitince_taban_dusur_yeni_seans_SIFIRDAN_sayar(canli):
    c = canli
    c.ls.update_live_session_state(is_active=True, mode="Manuel", duration_sec=300)
    _ilerlet(c, 100)
    c.ls.update_live_session_state(is_active=False, mode="Sistem Hazır")
    at = c.ls._build_ws_snapshot()["activeTreatment"]
    assert at["isActive"] is False and at["baslangicEpoch"] is None and at["elapsedSec"] == 0
    _ilerlet(c, 5)
    c.ls.update_live_session_state(is_active=True, mode="Manuel", duration_sec=300)
    _ilerlet(c, 3)
    assert c.ls.aktif_tedavi_kopyasi()["elapsedSec"] == 3


def test_KARSIT_cagiran_gecen_sureyi_VERIRSE_taban_ondan_kurulur(canli):
    c = canli
    c.ls.update_live_session_state(is_active=True, mode="Manuel", duration_sec=300)
    _ilerlet(c, 10)
    c.ls.update_live_session_state(is_active=True, mode="Manuel", duration_sec=300, elapsed_sec=120)
    _ilerlet(c, 2)
    at = c.ls.aktif_tedavi_kopyasi()
    assert at["elapsedSec"] == 122 and at["baslangicEpoch"] == pytest.approx(1_800_000_010.0 - 120)
