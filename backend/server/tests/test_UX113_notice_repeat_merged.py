# Author: mertaygn, cglrgrkn
"""UX-113 (R243 D:G5-S) + INC-D-46 (D:G6a, Y658) — zilde aynı saniyede iki "Acil durdurma uygulandı": aynı (düzey, metin) bildirimi
2 sn içinde yeniden gelirse (aynı olayın çift iletisi) YENİ satır açılmaz; var olan satırın `tekrar` sayacı artar ve YENİ yayın gitmez.
AYRI olay (≥ 2 sn sonra) YENİ satır + yayın — eski 60 sn pencere ikinci güvenlik olayını zilde izsiz bırakıyordu (INC-D-46). BLD-K'nin
"aynı olay 60 sn içinde tek cihaz bildirimi" kuralı telefon katmanında (`test_BLDK_*`).

GÜVENLİK SIRASI (Bİ-5 çapraz kol, G1 / G2a ↔ UX-113): birleştirme YALNIZ bildirimi etkiler — iki ACİL DURDUR isteği İKİ kez STOP gönderir;
bildirim tek satır + tekrar 2. Birleştirme hiçbir koşulda fırlatmaz (I18NI-O.1: `_bildir` bazı yollarda STOP'tan ÖNCE koşar).
GERÇEK: `live_state._push_notification` / `_bildir` + gerçek `/api/hardware/emergency_stop` ucu (TestClient); sahte yalnız WS yayını
yakalayıcı, saat (`_bildirim_saati`) ve EN ALT katta donanım (`stop_all_coils` sayacı).
"""

from __future__ import annotations

import copy
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def ls_ortam(monkeypatch):
    from pemf_backend.device import live_state as ls

    yayin: list = []
    saat = {"t": 1000.0}
    monkeypatch.setattr(ls, "_ws_broadcast_sync", lambda m: yayin.append(m))
    monkeypatch.setattr(ls, "_bildirim_saati", lambda: saat["t"], raising=False)
    with ls._live_state_lock:
        once = copy.deepcopy(ls._live_state["notifications"])
        ls._live_state["notifications"].clear()
    getattr(ls, "_son_bildirim", {}).clear()
    try:
        yield SimpleNamespace(ls=ls, yayin=yayin, saat=saat)
    finally:
        with ls._live_state_lock:
            ls._live_state["notifications"][:] = once
        getattr(ls, "_son_bildirim", {}).clear()


def _bildirimler(ls):
    with ls._live_state_lock:
        return [dict(n) for n in ls._live_state["notifications"]]


def test_KRITIK_UX113_ayni_olayin_cift_iletisi_2_sn_icinde_TEK_satir_tekrar_sayaci_yayin_YOK(ls_ortam):
    ls = ls_ortam.ls
    ls._push_notification("Acil durdurma uygulandı", "error")
    ls_ortam.saat["t"] += 0.4
    ls._push_notification("Acil durdurma uygulandı", "error")
    ls_ortam.saat["t"] += 1.5
    ls._push_notification("Acil durdurma uygulandı", "error")
    b = _bildirimler(ls)
    assert len(b) == 1, b
    assert b[0]["tekrar"] == 3 and b[0]["message"] == "Acil durdurma uygulandı"
    assert "sonTimestamp" in b[0]
    assert [m["type"] for m in ls_ortam.yayin] == ["notification"], "tekrar YENİ yayın göndermemeli"
    # anlık görüntü sayacı taşır (bilgi alanı; ayrı olay zaten ayrı satırdır — INC-D-46)
    assert ls._build_ws_snapshot()["notifications"][0]["tekrar"] == 3


def test_KARSIT_UX113_2_sn_sonra_YENI_satir_farkli_duzey_ya_da_metin_AYRI(ls_ortam):
    ls = ls_ortam.ls
    ls._push_notification("Acil durdurma uygulandı", "error")
    ls_ortam.saat["t"] += 2.0  # pencere DOLDU
    ls._push_notification("Acil durdurma uygulandı", "error")
    ls._push_notification("Acil durdurma uygulandı", "warning")  # farklı düzey
    ls._push_notification("Bobin 6 bağlandı", "error")  # farklı metin
    b = _bildirimler(ls)
    assert len(b) == 4, b
    assert all("tekrar" not in n for n in b), b
    assert len([m for m in ls_ortam.yayin if m["type"] == "notification"]) == 4


def test_UX113_birlesecek_satir_listeden_dustuyse_YENI_satir(ls_ortam):
    """Zil temizlendi / 50 sınırıyla düştü → eski kimliğe sayaç YAZILMAZ, yeni satır açılır (kayıp bildirim yok)."""
    ls = ls_ortam.ls
    ls._push_notification("Acil durdurma uygulandı", "error")
    with ls._live_state_lock:
        ls._live_state["notifications"].clear()
    ls_ortam.saat["t"] += 1.0
    ls._push_notification("Acil durdurma uygulandı", "error")
    b = _bildirimler(ls)
    assert len(b) == 1 and "tekrar" not in b[0], b
    assert len(ls_ortam.yayin) == 2


def test_UX113_iki_dilli_bildir_de_birlesir_mesajlar_KORUNUR(ls_ortam):
    from pemf_backend.common import translate as ceviri

    ls = ls_ortam.ls
    for _ in range(2):
        ls._bildir(lambda d: ceviri.t("bildirim.acilDurdurUygulandi", dil=d), "error")
    b = _bildirimler(ls)
    assert len(b) == 1 and b[0]["tekrar"] == 2
    assert b[0]["mesajlar"] == {"tr": "Acil durdurma uygulandı", "en": "Emergency stop applied"}


def test_UX113_birlestirme_saati_bozuksa_FIRLATMAZ_bildirim_yine_eklenir(ls_ortam, monkeypatch):
    """I18NI-O.1: `_bildir` STOP'tan önce koşan yollarda — birleştirme denetimi atarsa bildirim yine eklenir, istisna SIZMAZ."""
    ls = ls_ortam.ls

    def _bozuk():
        raise RuntimeError("saat yok")

    monkeypatch.setattr(ls, "_bildirim_saati", _bozuk, raising=False)
    sizan = None
    try:
        ls._push_notification("Acil durdurma uygulandı", "error")
        ls._push_notification("Acil durdurma uygulandı", "error")
    except Exception as e:  # noqa: BLE001 — sızan istisna KIRMIZI (assert ile)
        sizan = e
    assert sizan is None, f"birleştirme istisna sızdırdı: {sizan!r}"
    assert len(_bildirimler(ls)) == 2


def test_KRITIK_UX113_capraz_kol_iki_ACIL_DURDUR_ISTEGI_iki_STOP_tek_bildirim(ls_ortam, monkeypatch):
    """Bİ-5 çapraz kol: gerçek uç iki kez → donanıma İKİ STOP gider (birleştirme STOP'u yutmaz), zilde TEK satır tekrar 2."""
    from pemf_backend.api import api_server as a

    stop: list = []
    hc = SimpleNamespace(
        core=SimpleNamespace(hw_yazim_isareti=lambda: (0, 0)),
        son_stop_sirasi=lambda: [],
        stop_all_coils=lambda *x, **k: stop.append(1) or True,
        coils_state={},
    )
    monkeypatch.setattr(a.state, "hardware", hc)
    monkeypatch.setattr(a, "_mqtt_publish", lambda t, p: True)
    monkeypatch.setattr(a, "_ws_broadcast_sync", lambda m: ls_ortam.yayin.append(m))
    with a._session_lock:
        seans_once = dict(a._active_session)
    try:
        with TestClient(a.app, client=("127.0.0.1", 50201)) as c:
            for _ in range(2):
                r = c.post("/api/hardware/emergency_stop")
                assert r.status_code == 200, r.text
    finally:
        with a._session_lock:
            a._active_session.clear()
            a._active_session.update(seans_once)
        from pemf_backend.device import estop_latch

        estop_latch.sifirla("test")
    assert len(stop) == 2, f"iki ACİL DURDUR isteği iki STOP göndermeli: {len(stop)}"
    acil = [n for n in _bildirimler(ls_ortam.ls) if n["message"] == "Acil durdurma uygulandı"]
    assert len(acil) == 1 and acil[0]["tekrar"] == 2, acil


def test_KRITIK_INCD46_AYRI_olay_40_sn_sonra_YENI_satir_ve_YAYIN_zilde_iz_birakir(ls_ortam):
    """INC-D-46 (Y658, erken inceleme D:G5-S DG-1 / GY-1 / PLT-2): okundu → 40 sn sonra AYNI metinli AYRI güvenlik olayı (ikinci ACİL DURDUR
    / watchdog / teyitsiz STOP). Eski 60 sn pencerede yayın gitmiyordu, satır eski kimlik + "okundu" kalıyordu → zilde İZ YOK. Şimdi:
    YENİ satır (yeni kimlik → istemcinin okundu kümesinde değil) + YENİ `notification` yayını (rozet artar). Birleştirme yalnız aynı olayın
    çift iletisi (≤ 2 sn)."""
    ls = ls_ortam.ls
    ls._push_notification("🔒 Bobin çalışırken STM32 watchdog zaman aşımı", "error")
    ls_ortam.saat["t"] += 40.0
    ls._push_notification("🔒 Bobin çalışırken STM32 watchdog zaman aşımı", "error")
    b = _bildirimler(ls)
    assert len(b) == 2, b
    yayin = [m for m in ls_ortam.yayin if m["type"] == "notification"]
    assert len(yayin) == 2, "ayrı olay YENİ yayın göndermeli (rozet artar)"
    assert yayin[0]["data"]["id"] != yayin[1]["data"]["id"], (
        "yeni satır YENİ kimlik taşımalı (istemci okundu kümesi kimliğe bağlı)"
    )
    assert all("tekrar" not in n for n in b), b


def test_INCD46_pencere_SINIRI_2_sn(ls_ortam):
    ls = ls_ortam.ls
    assert ls.BILDIRIM_TEKRAR_PENCERESI_S == 2.0
    ls._push_notification("Acil durdurma uygulandı", "error")
    ls_ortam.saat["t"] += 1.99
    ls._push_notification("Acil durdurma uygulandı", "error")  # aynı olayın çift iletisi → sayaç
    ls_ortam.saat["t"] += 0.01  # ilk görülmeden 2,00 sn → pencere DOLDU
    ls._push_notification("Acil durdurma uygulandı", "error")
    b = _bildirimler(ls)
    assert len(b) == 2, b
    assert b[1]["tekrar"] == 2 and "tekrar" not in b[0], b
