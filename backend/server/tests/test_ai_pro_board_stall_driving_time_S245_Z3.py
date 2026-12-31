# -*- coding: utf-8 -*-
"""2.4.5 #Z3 — AI Pro sürerken bilgisayar / USB birkaç saniye takılırsa Geçmiş'e bobinlerin gerçekten sürüldüğü süre yazılsın.

ÖLÇÜLEN KUSUR (sanal kart, 3–4 sn iki yönlü takılma): kart son paketten 1,5 sn sonra bobinleri keser, sürüş sayacı ise durdurma GELENE dek
işliyordu → 2,3 sn süren seansa 3,9 sn (operatör durdurdu) / 6,4 sn (kimse basmadı) yazılıyordu. 10 sn'den uzun boşluğu uyku kuralı kesiyordu.

ZİNCİR GERÇEK (öneri → onay → başlat → kare → HC → HWSender → seri port → kart benzetimi); doğru süre kartın port kaydından hesaplanır.
"""

from __future__ import annotations

import time

import pytest

from pemf_testkit import ai_pro_rig as ap
from pemf_testkit import sim_board as sb
from pemf_testkit.shared.ODK_ai_pro_integration import M2, P2, _Hat, _hazirlik, _Sonuc, o  # noqa: F401 — aparat
from pemf_testkit.shared.stm_reject_watchdog_stop_session import _estop_bekle
from pemf_testkit.sim_board import bekle, sanal_kartli_sistem, sozlesme

OLU_ADAM_S = 1.5
TAKILMA_S = 3.6
DURDURMA_S = 2.9  # takılmanın başından


@pytest.fixture
def k(o, monkeypatch, tmp_path):  # noqa: F811 — aparat fikstürü
    from pemf_backend.device import estop_latch

    gercek_oku = sb._SanalSeriPort.readline
    monkeypatch.setattr(
        sb._SanalSeriPort,
        "readline",
        lambda p: (time.sleep(0.05), b"")[1] if getattr(p._kart, "sagir", False) else gercek_oku(p),
    )  # donan bilgisayar / takılan USB kartın satırını da okuyamaz; satır tamponda bekler
    eski = o.api.state.hardware
    with sanal_kartli_sistem(monkeypatch, tmp_path / "kart") as (kart, _core, hc, _bus):
        o.kart = kart
        try:
            yield o
        finally:
            kart.yazim_gecikmesi, kart.sagir = 0.0, False
            o.c.post("/api/ai/pro/stop")
            hc.stop_all_coils()
            _estop_bekle()
            estop_latch.sifirla("test-izolasyon")
            monkeypatch.setattr(o.api.state, "hardware", eski)


def _sur(k) -> None:
    """Fantom planı onaylanır, başlatılır; ilk kare bobinleri sürer."""
    s = sozlesme("aiPro")["fantom"]
    _hazirlik(k)
    pid = k.c.post("/api" + s["oneri"]["yol"], json=s["oneri"]["govde"]).json()["proposalId"]
    for adim in ("onay", "baslat"):
        r = k.c.post("/api" + s[adim]["yol"], json={**s[adim]["govde"], "proposal_id": pid})
        assert r.status_code == 200, r.text[:300]
    _Hat.sonuc = _Sonuc([(P2, M2, 300)])
    assert ap.kare(k, istemci=s["baslat"]["govde"]["client_id"]).json().get("driven") is True
    assert bekle(lambda: _run_anlari(k.kart)), "aparat: karta sürüş paketi gitmedi"


def _run_anlari(kart) -> list[float]:
    import tools.dev.stm32_simulator as sim

    with kart._kilit:
        yazilan = list(kart.yazilanlar)
    paketler = [(an, sim.decode_packet(b)[0]) for an, b in yazilan if len(b) == sim.PKT_SIZE and b[:2] == b"\xaa\x55"]
    return [an for an, p in paketler if p is not None and any(d > 0 for d in p[0])]


def _kayit(k, sid) -> float:
    from pemf_backend.common import off_loop_write

    _estop_bekle()
    assert off_loop_write.bosalt(30), "kayıt kuyruğu boşalmadı"
    return float(k.api._get_treatment_db().get_session_details(sid)["parameters"]["surus_suresi_sn"]["value"])


@pytest.mark.parametrize(
    "durduran",
    ["/api/ai/pro/stop", "/api/session/stop", "/api/hardware/emergency_stop", "gönderici", "kartın satırı"],
)
def test_KRITIK_Z3_yazim_takilinca_kayit_KARTIN_surdugu_sureyi_yazar(k, durduran):
    _sur(k)
    sid = k.api._active_session["db_session_id"]
    time.sleep(1.0)
    k.kart.yazim_gecikmesi, k.kart.sagir = TAKILMA_S, True
    bas = time.monotonic()
    time.sleep(DURDURMA_S)
    k.kart.yazim_gecikmesi = 0.0  # süren yazım yine TAKILMA_S'de biter
    if durduran.startswith("/"):
        assert k.c.post(durduran, json={}).status_code < 500
    else:  # kimse basmaz: biten yazımı gören gönderici (P-5) ya da kartın bekleyen satırı durdurur
        k.kart.sagir = durduran == "gönderici"
        assert bekle(lambda: not k.api._active_session.get("is_active"), 6.0), "seans durmadı"
    k.kart.sagir = False
    yazilan = _kayit(k, sid)
    anlar = _run_anlari(k.kart)
    son = max(a for a in anlar if a <= bas + 0.05)
    gercek = son + OLU_ADAM_S - anlar[0]
    assert yazilan == pytest.approx(gercek, abs=0.5), f"{durduran}: kayıt {yazilan} sn, kart {gercek:.1f} sn sürdü"
