# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""BI2 · BI-B1 (istem 94 bağımsız inceleme) — KT1 `tek_paket` blok SONU paketi ACİL DURDUR STOP'unun ARKASINA girmez.

ÖLÇÜLEN HATA (BI1, `4fb5187f`): `HardwareController._send_stm_manual_update` paketi durum kilidi altında KURAR, kilidi bırakır
ve kuyruğa KİLİT DIŞINDA verir. Öteki bütün gönderenler (`update_coil` / `stop_all_coils` / `start_all_coils` / `_tick` /
`surus_kipi_ayarla`) onu DIŞ `with self._state_lock:` içinde çağırır (RLock) → kur + kuyruğa ver atomiktir. YALNIZ `tek_paket`in
`finally`si kilitsiz çağırıyordu: paket kurulduktan sonra, kuyruğa verilmeden önce başka iş parçacığından gelen ACİL DURDUR
STOP'unu kuyruğa koyar, blok sonu BAYAT RUN paketi STOP'un ARKASINA girer → bobinler E-stop "durdu" dedikten SONRA yeniden
enerjilenir (bir sonraki keep-alive STOP tekrarına dek, ≤ 0,5 sn).

Sahte EN ALT katta: yalnız donanım kuyruğu (kayıtçı). `put_nowait` anı = olağan iş parçacığı geçişi noktası; ACİL DURDUR o anda
başka iş parçacığında koşar. Ürün kodu (denetleyici, `/api/session/start`, `_emergency_stop_all`) GERÇEK.
"""

from __future__ import annotations

import queue
import threading

from pemf_testkit.time_limit import DUZENEK_SN
from pemf_testkit.topology import TUM_STM

_B = sorted(TUM_STM)


def _stop_mu(paket: bytes) -> bool:
    from pemf_testkit.recorder_hardware import paket_alanlari

    return max(paket_alanlari(paket)[0]) == 0.0


class _YarisKuyrugu:
    """İlk RUN paketi kuyruğa verilirken (gönderen iş parçacığı içinde) başka iş parçacığında ACİL DURDUR koşturur.

    Kilit tutuluyorsa ACİL DURDUR bekler (join zaman aşımı) ve STOP'u RUN'dan SONRA kuyruğa girer (doğru); tutulmuyorsa
    STOP ÖNCE girer, RUN arkasından (hata)."""

    def __init__(self, estop, tetik):
        self.paketler: list[bytes] = []
        self._estop = estop
        self._tetik = tetik
        self.tetiklendi = False
        self.estop_beklemeden_bitti = None
        self.t: threading.Thread | None = None

    def put_nowait(self, pkt):
        if not self.tetiklendi and self._tetik(pkt[0]):
            self.tetiklendi = True
            self.t = threading.Thread(target=self._estop, daemon=True)
            self.t.start()
            self.t.join(1.0)
            self.estop_beklemeden_bitti = not self.t.is_alive()
        self.paketler.append(pkt[0])

    def get_nowait(self):
        raise queue.Empty

    def sira(self) -> list[str]:
        return ["STOP" if _stop_mu(p) else "RUN" for p in self.paketler]


def _herhangi_run(paket: bytes) -> bool:
    return not _stop_mu(paket)


def test_BI2_B1_tek_paket_blok_sonu_RUN_paketi_ACIL_DURDUR_STOPunun_ARKASINA_girmez():
    from pemf_testkit.recorder_hardware import gercek_hc

    with gercek_hc() as hc:
        q = _YarisKuyrugu(lambda: hc.stop_all_coils(), _herhangi_run)
        hc.core._hw_send_queue = q
        with hc.tek_paket():
            for b in _B:
                assert hc.update_coil(b, 100, 25, 0, duration=3) is True
        assert q.tetiklendi, "aparat: blok sonu RUN paketi görülmedi"
        q.t.join(DUZENEK_SN)
        assert not any(hc.coils_state[b]["is_running"] for b in _B), "aparat: ACİL DURDUR durumu durdurmadı"
        assert q.sira()[-1] == "STOP", (
            f"kuyruk sırası {q.sira()}: ACİL DURDUR STOP'undan SONRA blok sonu RUN paketi karta gidiyor — bobinler E-stop'tan "
            f"sonra yeniden enerjilenir (E-stop blok sonu paketini beklemeden bitti: {q.estop_beklemeden_bitti})"
        )
        assert q.estop_beklemeden_bitti is False, "blok sonu paketi kur + kuyruğa ver durum kilidi altında olmalı"


def test_BI2_B1_KARSIT_tek_paket_DISI_update_coil_ayni_yarista_STOP_SONDA_kalir():
    """Karşıt (taban): aynı aparat bloksuz `update_coil`de — kur + kuyruğa ver dış kilit altında, E-stop bekler, STOP SONDA."""
    from pemf_testkit.recorder_hardware import gercek_hc

    with gercek_hc() as hc:
        q = _YarisKuyrugu(lambda: hc.stop_all_coils(), _herhangi_run)
        hc.core._hw_send_queue = q
        assert hc.update_coil(_B[0], 100, 25, 0, duration=3) is True
        q.t.join(DUZENEK_SN)
        assert q.estop_beklemeden_bitti is False, "karşıt: E-stop kilitli göndermeyi beklemeliydi"
        assert q.sira()[-1] == "STOP"


def test_BI2_B1_tek_bobinli_blokta_da_RUN_once_STOP_sonra_ve_sayac_iner():
    from pemf_testkit.recorder_hardware import gercek_hc

    with gercek_hc() as hc:
        q = _YarisKuyrugu(lambda: hc.stop_all_coils(), _herhangi_run)
        hc.core._hw_send_queue = q
        with hc.tek_paket():
            assert hc.update_coil(_B[0], 100, 25, 0, duration=3) is True
            assert q.paketler == [], "blok içindeki START ertelenmeliydi (KT1)"
        q.t.join(DUZENEK_SN)
        assert hc._tek_paket_suruyor == 0
        assert q.sira() == ["RUN", "STOP"]


def test_BI2_B1_UC_DUZEYI_session_start_blok_sonunda_ACIL_DURDUR_ucu_STOP_SONDA(monkeypatch, tmp_path):
    """Aynı yarış GERÇEK uçlarla: `/api/session/start` (KT1 tek paket) blok sonu paketi kuyruğa verilirken başka iş parçacığında
    `_emergency_stop_all` (ACİL DURDUR ucunun gövdesi) koşar → karta giden SON paket STOP olmalı."""
    import pemf_backend.database.treatment_history_db as thdb
    from fastapi.testclient import TestClient
    from pemf_backend.api import api_server as api
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB
    from pemf_backend.device import estop_latch
    from pemf_backend.session import coil_run_tracker

    from pemf_testkit.recorder_hardware import gercek_hc, paket_alanlari

    db = TreatmentHistoryDB(tmp_path)
    monkeypatch.setattr(api, "_get_treatment_db", lambda: db)
    monkeypatch.setattr(coil_run_tracker, "_treatment_db_getter", lambda: db)
    monkeypatch.setattr(thdb, "get_treatment_db", lambda *_a, **_k: db)
    monkeypatch.setattr(api, "_mqtt_publish", lambda topic, payload: True)
    monkeypatch.setattr(api, "_broker_reachable", lambda timeout=0.3: False)
    with api._session_lock:
        eski = dict(api._active_session)
        api._active_session.clear()
    with gercek_hc() as hc:
        monkeypatch.setattr(api.state, "hardware", hc)
        monkeypatch.setattr(api.state, "core", hc.core)
        q = _YarisKuyrugu(
            lambda: api._emergency_stop_all("test"),
            lambda p: sum(d > 0 for d in paket_alanlari(p)[0]) == len(_B),  # yalnız TAM blok sonu paketi
        )
        hc.core._hw_send_queue = q
        c = TestClient(api.app, raise_server_exceptions=False)
        try:
            c.post("/api/session/start", json={
                "mode": "Manuel", "frequency": 100, "duty": 25, "phase": 0, "duration_minutes": 5, "coil_ids": _B,
                "patient_name": "Pamuk", "baslatma_turu": "toplu",
            })  # fmt: skip
            assert q.tetiklendi, "aparat: tam RUN paketi görülmedi"
            q.t.join(DUZENEK_SN)
            assert q.sira()[-1] == "STOP", (
                f"kuyruk sırası {q.sira()}: ACİL DURDUR ucu STOP'unu verip döndükten SONRA (beklemeden bitti="
                f"{q.estop_beklemeden_bitti}) seans blok sonu RUN paketi karta gidiyor — bobinler E-stop'tan sonra yeniden "
                "enerjilenir"
            )
        finally:
            estop_latch.sifirla("test")
            hc.stop_all_coils()
            with api._session_lock:
                api._active_session.clear()
                api._active_session.update(eski)
