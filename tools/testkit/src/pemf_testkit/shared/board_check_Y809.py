# Author: mertaygn, cglrgrkn
"""Kart yazılımı denetimi testlerinin paylaştığı parça (`test_board_check_offline_and_every_connection_Y809`,
`test_board_recommended_firmware_Y843`; C7: test → test import'u yerine). GERÇEK `acilis_denetimi` → `_firmware_uygula` →
`stm_flash.yakma_akisi`; EN ALT katlar sahte. GERÇEK ST-Link / COM / ağ YOK.

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import hashlib
import json
import logging
import threading
import time
import urllib.error
from pathlib import Path
from types import SimpleNamespace

import pytest

from pemf_testkit.shared.firmware_auto_preconditions_Y80_Y81_Y82_LN import (  # noqa: F401 — `ortam` fikstürü
    KURAL,
    _ac,
    _yeni_surec,
    ortam,
)
from pemf_testkit.stlink_fake import liste as stlink_liste

PAKET_IKILISI = b"PAKET-FW-2.4-" * 60
BASKA_SN = "0670FF999888777666555444"


def _sha(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def _varlik(ikili: bytes, surum: str = "2.4", ad: str = "kart.bin", **ek) -> dict:
    url = f"https://github.com/mert61-python/pemf-update/releases/download/firmware-uyum/{ad}"
    return {"firmware": {"stm32": {"version": surum, "url": url, "sha256": _sha(ikili)}}, "uyumluluk": KURAL, **ek}


@pytest.fixture()
def o(ortam, monkeypatch, tmp_path):  # noqa: F811
    """`ortam` + uygulamayla gelen kural / imaj (`PEMF_FW_PAKET` açık, paket kökü geçici dizin) + internet anahtarı (`o.internet`)."""
    from pemf_backend.common import path_utils
    from pemf_backend.device import live_state as ls

    monkeypatch.delenv("PEMF_FW_PAKET", raising=False)
    monkeypatch.setattr(path_utils, "packaged_resource_path", lambda *p: tmp_path / "paket" / Path(*p))
    dizin = tmp_path / "paket" / "board_firmware"
    (dizin / "firmware-images").mkdir(parents=True)
    ortam.dizin = dizin
    ortam.internet = False
    ortam.ls = ls
    ortam.mp = monkeypatch
    ag = ortam.um._pinli_ac

    def _pinli_ac(url, timeout, headers=None):
        if not ortam.internet:
            raise urllib.error.URLError("sahte: internet yok")
        return ag(url, timeout, headers)

    monkeypatch.setattr(ortam.um, "_pinli_ac", _pinli_ac)

    def paketle(ikili: bytes = PAKET_IKILISI, **ek) -> None:
        (dizin / "firmware_uyum.json").write_text(json.dumps(_varlik(ikili, **ek)), encoding="utf-8")
        (dizin / "firmware-images" / "kart.bin").write_bytes(ikili)

    ortam.paketle = paketle
    ortam.yayin = []
    monkeypatch.setattr(ls, "_ws_broadcast_sync", lambda m, *a, **k: ortam.yayin.append(m))
    ortam.ekran = lambda: {
        k: (ls._build_ws_snapshot().get("kartGuncelleme") or {}).get(k)
        for k in ("durum", "eylem", "kartSurum", "hedefSurum")
    }
    paketle()
    return ortam


def _ekran(durum, eylem="yok", kart="2.3", hedef="2.4"):
    return {"durum": durum, "eylem": eylem, "kartSurum": kart, "hedefSurum": hedef}


def _sn(o, sn: str) -> None:
    """Takılı kartın ST-Link'i (her Nucleo kartının ST-Link'i kendi üstündedir → seri no = kart)."""
    gercek = o.kart.kos
    o.mp.setattr(
        o.sy, "_kos", lambda cli, a, timeout=300.0: (0, stlink_liste(sn)) if list(a)[:1] == ["-l"] else gercek(cli, a)
    )


@pytest.fixture()
def cihaz(o, monkeypatch):
    """GERÇEK süreç içi ön kontrol (`ortam` onu sahteliyordu)."""
    from pemf_backend.api import api_server as api
    from pemf_backend.device import estop_latch

    monkeypatch.setattr(
        o.fm, "_surec_ici_guvenlik_kontrolu", lambda: (lambda e: (not e[0], e[1]))(o.fm.guvenlik_engeli())
    )
    monkeypatch.setattr(o.um, "_has_active_treatment", lambda: False)
    monkeypatch.setattr(api.state, "hardware", None, raising=False)
    monkeypatch.setitem(api._active_session, "is_active", False)
    kilit = {"kapali": False}
    monkeypatch.setattr(estop_latch, "mandalli_mi", lambda: kilit["kapali"])
    return SimpleNamespace(api=api, kilit=kilit, mp=monkeypatch)


class _Oldu(BaseException):
    pass


def _yarim_birak(o) -> dict:
    def _ol(_ikili):
        o.kart.flash[:16] = b"\xff" * 16
        raise _Oldu

    o.kart.yazmada = _ol
    with pytest.raises(_Oldu):
        _ac(o)
    o.kart.yazmada = None
    _yeni_surec(o)
    return json.loads((o.kok / "yarim_yakma.json").read_text(encoding="utf-8"))


class _Bus:
    def __init__(self):
        self.geri = {}

    def subscribe(self, olay, geri, _abone, **_k):
        self.geri[olay] = geri


def _bekle(kosul, sure=5.0):
    son = time.monotonic() + sure
    while time.monotonic() < son and not kosul():
        time.sleep(0.01)
    return kosul()


@pytest.fixture()
def tetik(monkeypatch):
    """GERÇEK `_donanim_guncellemesi_kur`; denetimin kendisi kayıtçı, sonucu `t.sonuc` (firmware_manager'ın yazdığı durum) belirler."""
    import pemf_backend.backend_service as bs
    from pemf_backend.device import live_state as ls
    from pemf_backend.update import firmware_manager as fm
    from pemf_backend.update import stm_flash

    monkeypatch.setattr(
        stm_flash, "yasayan_yakici", lambda: ""
    )  # bu bilgisayarda o an koşan bir st-flash denetimi bekletmesin
    monkeypatch.setattr(bs, "DONANIM_KARAR_YEDEK_S", 60.0)
    monkeypatch.setattr(bs, "DONANIM_TEKRAR_YOKLAMA_S", 0.01)
    monkeypatch.setitem(ls._live_state, "internet", "offline")
    monkeypatch.setitem(ls._live_state, "kartGuncelleme", None)
    monkeypatch.setattr(fm, "_kart", {"durum": None, "eylem": "yok", "ag_okundu": True})
    t = SimpleNamespace(bs=bs, fm=fm, ls=ls, mp=monkeypatch, karar=[], engel=[""], es=0, enfazla=0, dur=None)
    t.core = SimpleNamespace(stm_is_connected=True)
    t.sonuc = lambda: fm._kart_durumu_yaz("uyumlu")
    monkeypatch.setattr(fm, "guvenlik_engeli", lambda: (t.engel[0], "sahte"))

    def _safe(core, _logger, *, yalniz_olcum=False, kart_degisti=None):
        t.es += 1
        t.enfazla = max(t.enfazla, t.es)
        if t.dur is not None:
            t.dur.wait(5)
        t.karar.append(kart_degisti())
        t.sonuc()
        t.es -= 1

    monkeypatch.setattr(bs, "_donanim_guncellemesi_safe", _safe)
    t.bus = _Bus()

    def kur():
        t.core.stm_is_connected = False
        bs._donanim_guncellemesi_kur(t.core, logging.getLogger("y809"), t.bus)
        t.core.stm_is_connected = True

    t.kur = kur
    t.tak = lambda: t.bus.geri["hardware.stm.connected"](object())

    def cikar():
        t.core.stm_is_connected = False
        t.bus.geri["hardware.stm.disconnected"](object())

    t.cikar = cikar
    yield t
    fm._kart_durumu_yaz(None)  # bekleyen yeniden deneme iş parçacığı bitsin
    _bekle(lambda: not [x for x in threading.enumerate() if x.name == "donanim-guncellemesi-tekrar"])
