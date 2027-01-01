# -*- coding: utf-8 -*-
"""2.4.5 (İNC-L ŞÜPHE) — KART YAZILIRKEN SUNUCU ÇÖKERSE: yakıcı yaşamaya devam eder, başlatıcı yeni sunucuyu kendiliğinden açar.

ÖLÇÜLEN KUSUR (`d20a642aa`, gerçek sunucu + sahte yakıcı + sanal kart): yeni sunucu yaşayan yakıcıyı hiç aramıyordu. Yazma sürerken ekran
«STM32 bağlı değil, USB kablosunu takın» diyordu (kablo o anda çekilirse kart yarım kalır), `yakiliyor` false olduğu için başlatıcı kapanışta
beklemiyordu, kart o arada konuşursa ikinci yakma aynı ST-Link'e gidiyordu.

KAPI: GERÇEK `_donanim_guncellemesi_kur` → `yetim_yakiciyi_karsila` → yakma penceresi → uçlar; süreç listesi EN ALT katta sahte. ST-Link / COM YOK."""

from __future__ import annotations

import logging
import os
import shutil
import subprocess
import threading
import time
from pathlib import Path
from types import SimpleNamespace

import pytest

from pemf_testkit.shared.firmware_auto_preconditions_Y80_Y81_Y82_LN import _ac, ortam  # noqa: F401 — fikstür
from pemf_testkit.sim_board import bekle, dt_ortami

LOG = logging.getLogger("yetim-yakici")


class _Bus:
    def __init__(self):
        self.geri = {}

    def subscribe(self, olay, geri, _abone, **_k):
        self.geri[olay] = geri


@pytest.fixture()
def y(ortam, monkeypatch):  # noqa: F811
    """`y.surecler`: şu an koşan süreçler ({ad: [(pid, yol)]}). `y.kur()` yeni sunucunun açılışı; denetimin kendisi kayıtçı (`y.karar`)."""
    import pemf_backend.backend_service as bs
    from pemf_backend.device import firmware_flash_window as pencere
    from pemf_backend.device import live_state as ls
    from pemf_backend.network import headless_services as hs

    n = SimpleNamespace(fm=ortam.fm, o=ortam, bs=bs, pencere=pencere, ls=ls, mp=monkeypatch, bus=_Bus(), karar=[])
    n.surecler = {"st-flash.exe": [(4242, r"C:\PEMF\tools\stlink\bin\st-flash.exe")]}
    monkeypatch.setattr(hs, "_surec_yollari", lambda ad: list(n.surecler.get(ad, [])))
    monkeypatch.setattr(ls, "_ws_broadcast_sync", lambda *_a, **_k: None)
    monkeypatch.setitem(ls._live_state, "kartGuncelleme", None)
    monkeypatch.setattr(ortam.fm, "YETIM_YOKLAMA_S", 0.01)
    monkeypatch.setattr(bs, "DONANIM_KARAR_YEDEK_S", 60.0)
    monkeypatch.setattr(
        bs,
        "_donanim_guncellemesi_safe",
        lambda core, _lg, *, yalniz_olcum=False, kart_degisti=None: n.karar.append((yalniz_olcum, pencere.acik_mi())),
    )
    n.core = SimpleNamespace(stm_is_connected=False)
    n.kur = lambda: bs._donanim_guncellemesi_kur(n.core, LOG, n.bus)
    n.ekran = lambda: tuple((ls._live_state.get("kartGuncelleme") or {}).get(k) for k in ("durum", "eylem"))
    yield n
    n.surecler.clear()
    assert bekle(lambda: not pencere.acik_mi()), "yakıcı bitti ama yakma penceresi açık kaldı"


def test_KRITIK_kart_YAZILIRKEN_acilan_sunucu_yakiciyi_GORUR_ekran_ve_baslatici_bilir(y):
    y.kur()
    # `_kur` döndüğünde (HTTP daha açılmadı) pencere AÇIK olmalı: arada kabul edilen seans yazmanın sonundaki resetle dururdu.
    assert y.pencere.acik_mi() and y.fm.um.is_update_in_progress(), "yazma sürerken seans / AI Pro başlatılabiliyor"
    assert y.fm.durum()["yakiliyor"] is True, "başlatıcı kapanışta yazmanın bitmesini beklemez"
    assert y.ekran() == ("guncelleniyor", "yok"), "ekran yazmayı söylemiyor (kablo o anda çekilebilir)"
    y.surecler.clear()
    assert bekle(lambda: not y.pencere.acik_mi()) and y.fm.durum()["yakiliyor"] is False


def test_KRITIK_yakici_YASARKEN_denetim_ve_ikinci_yakma_BASLAMAZ_bitince_kendiliginden_kosar(y):
    y.kur()
    y.core.stm_is_connected = True
    y.bus.geri["hardware.stm.connected"](object())
    time.sleep(0.15)
    assert y.karar == [], "yakıcı karta bağlıyken kart denetlendi (ikinci yakma aynı ST-Link'e giderdi)"
    y.surecler.clear()
    assert bekle(lambda: y.karar), "yakıcı bitti ama kart denetlenmedi"
    assert y.karar == [(False, False)]


def test_KRITIK_yakici_yasarken_SEANS_ve_bobin_baslamaz_ACIL_DURDUR_calisir(y, tmp_path):
    with dt_ortami(y.mp, tmp_path) as o:
        y.kur()
        bas = time.monotonic()
        r = o.c.post("/api/session/start", json={"coil_ids": [1], "frequency": 50, "duty": 25, "duration_minutes": 5})
        assert r.status_code == 409 and "Güncelleme uygulanıyor" in r.json()["detail"], r.text
        o.hc.update_coil(1, 25.0, 50.0, 0.0, True)
        assert o.kart.calisan_paketler(bas) == [], "kart yazılırken bobin çalıştırma paketi gitti"
        bas = time.monotonic()
        r = o.c.post("/api/hardware/emergency_stop")
        assert r.status_code == 200 and bekle(lambda: o.kart.paketler(bas)), (
            f"ACİL DURDUR kartın hattına yazılmadı: {r.text}"
        )
        assert o.c.post("/api/hardware/estop_mandali/sifirla", json={"onay": True}).status_code == 200
        y.surecler.clear()
        assert bekle(lambda: not y.pencere.acik_mi())
        r = o.c.post("/api/session/start", json={"coil_ids": [1], "frequency": 50, "duty": 25, "duration_minutes": 5})
        assert r.status_code == 200, f"yakıcı bitti ama seans başlamıyor: {r.text}"


def test_KRITIK_ASILI_yakici_OLDURULMEZ_ekran_YENIDEN_BASLAT_der_bitince_denetim_surer(y):
    """#Z4: kilidi yalnız yakıcının bitmesi ya da yeniden başlatma açar; ekran yalnız «destek» diyordu."""
    y.mp.setattr(y.fm, "YETIM_SINIR_S", 600.0)
    y.surecler["STM32_Programmer_CLI.exe"] = [(7, "")]
    del y.surecler["st-flash.exe"]
    y.kur()
    assert y.ekran() == ("guncelleniyor", "yok"), "süre dolmadan destek istendi"
    y.mp.setattr(y.fm, "YETIM_SINIR_S", 0.1)
    assert bekle(lambda: y.ekran() == ("basarisiz", "yeniden_baslat")), y.ekran()
    y.fm._kart_durumu_yaz("uyumlu")
    bekle(lambda: y.ekran() == ("uyumlu", "yok"))
    time.sleep(0.1)
    assert y.ekran() == ("uyumlu", "yok"), "uyarı her yoklamada yeniden yazılıyor"
    assert y.pencere.acik_mi(), "asılı yakıcı karta bağlıyken seans açıldı"


@pytest.mark.parametrize(("yarim", "ekran"), [(True, ("basarisiz", "destek")), (False, (None, "yok"))])
def test_KRITIK_yakici_bitti_KART_DONMEDIYSE_ekran_bagli_degil_demekle_yetinmez(y, yarim, ekran):
    """Yazma tutmadıysa (yarım yakma kaydı duruyor) destek istenir; yalnız yedek okunurken çöktüyse karta yazılmamıştır."""
    if yarim:
        y.o.kok.mkdir(parents=True, exist_ok=True)
        y.fm._kayit_yaz(y.o.kok, y.fm.YARIM_YAKMA_DOSYASI, {"hedef": "2.4", "yedek": "y.bin", "kart": "A"})
    _ac(y.o, bagli=False, surum="")
    assert y.ekran() == (None, "yok"), "yakıcı beklenmediyse takılı olmayan kart için uyarı çıkmaz"
    y.mp.setattr(y.bs, "DONANIM_KARAR_YEDEK_S", 0.01)
    y.mp.setattr(
        y.bs,
        "_donanim_guncellemesi_safe",
        lambda *_a, **_k: y.karar.append(_ac(y.o, bagli=False, surum="", uygula=False)),
    )
    y.kur()
    y.surecler.clear()
    assert bekle(lambda: y.karar) and y.ekran() == ekran


def test_KRITIK_yakici_YOKSA_ya_da_ARANAMAZSA_acilis_eskisi_gibi(y, caplog):
    y.surecler.clear()
    y.kur()
    assert not y.pencere.acik_mi() and y.ekran()[0] is None

    def _patla():
        raise OSError("sahte: süreç listesi")

    y.mp.setattr(y.o.sy, "yasayan_yakici", _patla)
    y.core.stm_is_connected = True
    with caplog.at_level(logging.WARNING):
        y.kur()
    assert "yakıcısı aranamadı" in caplog.text
    assert bekle(lambda: y.karar) and y.karar == [(False, False)], "arama hatası kart denetimini durdurdu"


@pytest.mark.skipif(os.name != "nt", reason="Windows süreç listesi (Toolhelp32)")
def test_KRITIK_GERCEK_yakici_sureci_adiyla_bulunur_bitince_kaybolur(tmp_path):
    from pemf_backend.update import stm_flash as sy

    exe = tmp_path / "st-flash.exe"
    shutil.copyfile(Path(os.environ["SystemRoot"]) / "System32" / "PING.EXE", exe)
    p = subprocess.Popen(
        [str(exe), "-n", "60", "127.0.0.1"], stdout=subprocess.DEVNULL, creationflags=subprocess.CREATE_NO_WINDOW
    )
    try:
        assert bekle(lambda: f"st-flash.exe (pid {p.pid})" == sy.yasayan_yakici()), sy.yasayan_yakici()
    finally:
        p.kill()
        p.wait()
    assert bekle(lambda: str(p.pid) not in sy.yasayan_yakici())
