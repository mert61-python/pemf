# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""GA (istem 53) B4 — ÖRNEK MODÜL + SAHTE KART uçtan uca KABUL TESTLERİ (PLAN §2 kurallar A + B). GERÇEK süreçler: sahte kart AYRI
süreç (`modules/ornek/fake_board.py`, yerel adlandırılmış boru — ağ portu yok), sürücü `--alt-surec modul-surucu` alt süreci.

  A1 `acil_durdur_hepsi` dönüşü ≤ 50 ms · kart ≤ 100 ms içinde keser (kartın kendi zaman damgası)
  A2 kalp atışı akarken bobin AÇIK kalır; kesilince kart bekçisi bobini KENDİSİ keser (≤ bekçi + pay)
  A3 sınır dışı ayar SUNUCUDA reddedilir — karta HİÇ gitmez
  A4 ebeveyn bağlantıyı keserse (stdin kapanır) sürücü kabuğu ÖNCE acil_durdur → bobin durur
  B6 sürücü çökünce / takılınca sunucu ayakta; takılan sürücüde ACİL DURDUR yine ≤ 50 ms döner ve süreci öldürür; açılış gecikmez
     (yönetici / alt süreç İLK kullanımda)
  E2E HTTP `POST /api/hardware/emergency_stop` çalışan modülün kartını keser
Ölçümler `GA_KABUL_OLCUM` ortam değişkeni verilirse JSON satırı olarak yazılır (rapor için).
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import threading
import time
import uuid

import pytest

from pemf_testkit import kok
from pemf_testkit.time_limit import DUZENEK_SN, en_kisa, onde_kos
from pemf_testkit.time_limit import bekle as _bekle

KOK = kok()
KART = KOK / "backend" / "server" / "modules" / "ornek" / "fake_board.py"


def _olcum(ad: str, deger: float) -> None:
    yol = os.environ.get("GA_KABUL_OLCUM")
    if yol:
        with open(yol, "a", encoding="utf-8") as fh:
            fh.write(json.dumps({"olcum": ad, "ms": round(deger * 1000.0, 2)}) + "\n")


def _kart_istemci(ad: str):
    sys.path.insert(0, str(KART.parent))
    try:
        import fake_board
    finally:
        sys.path.remove(str(KART.parent))
    from multiprocessing.connection import Client

    adr, aile = fake_board.adres(ad)
    return Client(adr, family=aile, authkey=fake_board.ANAHTAR)


@pytest.fixture
def kart(monkeypatch):
    """Sahte kart AYRI süreçte; sürücü alt süreci boru adını `PEMF_ORNEK_BORU`'dan alır."""
    from pemf_backend.common import hidden_process

    ad = f"pemf-ga-test-{os.getpid()}-{uuid.uuid4().hex[:8]}"
    p = hidden_process.baslat(
        [sys.executable, "-X", "utf8", str(KART), "--boru", ad, "--bekci-ms", "1500"],
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
    )
    hazir = threading.Event()
    threading.Thread(target=lambda: (p.stdout.readline(), hazir.set()), daemon=True).start()
    assert hazir.wait(30), "sahte kart açılmadı"
    monkeypatch.setenv("PEMF_ORNEK_BORU", ad)
    monkeypatch.delenv("PEMF_MODULLER_KOKU", raising=False)
    from pemf_backend.modules import module_registry

    monkeypatch.setattr(module_registry, "gorunur_mu", lambda: True)
    baglanti = _kart_istemci(ad)

    def durum():
        baglanti.send({"k": "durum"})
        return baglanti.recv()

    durum.pid = p.pid
    yield durum
    baglanti.close()
    p.kill()
    p.wait(10)


@pytest.fixture
def yonetici():
    from pemf_backend.modules.module_manager import ModulYoneticisi

    y = ModulYoneticisi()
    yield y
    y.birak()


def _calistir(y, durum):
    y.sec("ornek")
    y.uygula({"frekans_hz": 100, "duty_yuzde": 25})
    y.baslat()
    assert durum()["bobin"] is True


def test_KRITIK_GA_B4_A1_ACIL_DURDUR_donus_50ms_KART_100ms(kart, yonetici):
    olcum = {}

    def _dene():
        _calistir(yonetici, kart)
        assert yonetici.durum()["surucu"] == {"bobin": True, "ayar": {"frekans_hz": 100, "duty_yuzde": 25}}
        with onde_kos(kart.pid, yonetici._etkin[2]._p.pid):
            t_duvar, t0 = time.time(), time.perf_counter()
            sonuc = yonetici.acil_durdur_hepsi()
            donus = time.perf_counter() - t0
            assert _bekle(lambda: kart()["bobin"] is False), "bobin her denemede kesilir"
        d = kart()["kapanma"]
        if sonuc != [
            {"kimlik": "ornek", "onay": True}
        ]:  # süreç 30 ms'de yanıtlayamadı → öldürüldü, kart bağlantı kopunca kesti
            return float("inf")
        assert d["neden"] == "acil"
        olcum.update(donus=donus, kesme=d["zaman"] - t_duvar)
        return max(donus / 0.05, olcum["kesme"] / 0.1)

    assert en_kisa(_dene, 1.0) <= 1.0, f"dönüş ≤ 50 ms ve kart kesmesi ≤ 100 ms hiçbir denemede tutmadı: {olcum}"
    _olcum("acil_donus", olcum["donus"])
    _olcum("kart_kesme", olcum["kesme"])


def test_KRITIK_GA_B4_A2_KALP_kesilince_KART_kendisi_keser(kart, yonetici):
    _calistir(yonetici, kart)
    time.sleep(3.2)  # kalp atışı akarken bobin AÇIK kalır (bekçi 1500 ms, kalp 500 ms)
    assert kart()["bobin"] is True
    t0 = time.time()
    yonetici._kalp_dur.set()  # sunucunun kalp atışı kesildi (donma / kablo)
    assert _bekle(lambda: kart()["bobin"] is False)
    d = kart()
    assert d["kapanma"]["neden"] == "bekci"
    gecikme = d["kapanma"]["zaman"] - t0
    assert gecikme <= 1.5 + 0.5 + 0.3, gecikme  # bekçi + son kalbin yaşı + pay
    _olcum("bekci_kesme", gecikme)


def test_KRITIK_GA_B4_A3_SINIR_DISI_ayar_karta_GITMEZ(kart, yonetici):
    from pemf_backend.modules.module_registry import ModulHatasi

    yonetici.sec("ornek")
    for ayar, kod in (
        ({"frekans_hz": 9999}, "ayarSinirDisi"),
        ({"guc_w": 5}, "ayarBilinmeyen"),
        ({"duty_yuzde": "50"}, "ayarSayiDegil"),
    ):
        with pytest.raises(ModulHatasi) as e:
            yonetici.uygula(ayar)
        assert e.value.kod == kod
    assert kart()["ayar"] == {}  # karta HİÇBİRİ gitmedi
    with pytest.raises(ModulHatasi) as e:
        yonetici.baslat()  # ayarsız kart başlamaz (kart kuralı)
    assert (e.value.kod, e.value.alan) == ("surucuHatasi", "ayarYok")
    assert kart()["bobin"] is False


def test_KRITIK_GA_B4_A4_EBEVEYN_gidince_bobin_DURUR(kart, yonetici):
    _calistir(yonetici, kart)
    p = yonetici._etkin[2]._p
    p.stdin.close()  # ana sunucu öldü / bağlantı koptu
    assert _bekle(lambda: kart()["bobin"] is False)
    assert kart()["kapanma"]["neden"] == "acil"  # kabuk ÖNCE acil_durdur çağırdı
    assert _bekle(lambda: p.poll() is not None)


def test_KRITIK_GA_B4_B6_surucu_COKUNCE_sunucu_AYAKTA_kart_DURUR(kart, yonetici):
    from pemf_backend.modules.module_registry import ModulHatasi

    _calistir(yonetici, kart)
    yonetici._etkin[2]._p.kill()
    assert _bekle(lambda: kart()["bobin"] is False)  # bağlantı koptu → kart keser
    with pytest.raises(ModulHatasi) as e:
        yonetici.durum()
    assert e.value.kod == "surucuOldu"

    def _dene():
        t0 = time.perf_counter()
        assert yonetici.acil_durdur_hepsi() == []  # canlı süreç yok → anında
        return time.perf_counter() - t0

    assert en_kisa(_dene, 0.05) <= 0.05


def test_KRITIK_GA_B4_B6_TAKILAN_surucu_ACIL_50ms_ve_OLDURULUR(monkeypatch):
    from pemf_backend.modules import module_registry
    from pemf_backend.modules.module_manager import ModulYoneticisi
    from pemf_backend.modules.module_registry import ModulHatasi

    monkeypatch.setenv("PEMF_MODULLER_KOKU", str(KOK / "backend" / "server" / "tests" / "data" / "modules"))
    monkeypatch.setattr(module_registry, "gorunur_mu", lambda: True)
    y = ModulYoneticisi()

    def _dene():
        y.sec("takilan")
        s = y._etkin[2]
        sonuc = {}
        t = threading.Thread(target=lambda: sonuc.update(r=_hata_kodu(y, {"frekans_hz": 100})), daemon=True)
        t.start()
        time.sleep(0.3)  # uygula sürücüde TAKILI
        t0 = time.perf_counter()
        assert y.acil_durdur_hepsi() in (
            [{"kimlik": "takilan", "onay": False}],
            [],
        )  # bütçe dolarsa sonuç eksik, öldürme sürer
        donus = time.perf_counter() - t0
        assert _bekle(lambda: not s.canli())  # takılan süreç ÖLDÜRÜLDÜ
        t.join(DUZENEK_SN)
        assert sonuc["r"] in ("surucuOldu", "surucuYanitsiz")  # sunucu ayakta, çağrı zaman aşımıyla döndü
        return donus

    try:
        donus = en_kisa(_dene, 0.05)
        assert donus <= 0.05, donus
        _olcum("takilan_acil_donus", donus)
    finally:
        y.birak()
    with pytest.raises(ModulHatasi):
        y.durum()


def _hata_kodu(y, ayar):
    from pemf_backend.modules.module_registry import ModulHatasi

    try:
        y.uygula(ayar)
    except ModulHatasi as e:
        return e.kod
    return None


def test_KRITIK_GA_B4_E2E_HTTP_ACIL_DURDUR_modul_kartini_KESER(kart, monkeypatch):
    from pemf_backend.api import api_server
    from pemf_backend.modules import module_manager

    from pemf_testkit.ai_pro_rig import istemci, mandali_sifirla

    class _HW:
        def stop_all_coils(self):
            return True

    y = module_manager.ModulYoneticisi()
    monkeypatch.setattr(module_manager, "_yonetici", y)
    monkeypatch.setattr(api_server.state, "hardware", _HW())
    c = istemci(api_server.app)
    try:
        nedenler = []

        def _dene():
            mandali_sifirla(c)
            _calistir(y, kart)
            with onde_kos(kart.pid, y._etkin[2]._p.pid):
                t_duvar = time.time()
                assert c.post("/api/hardware/emergency_stop").status_code == 200
                assert _bekle(lambda: kart()["bobin"] is False)
            d = kart()["kapanma"]
            nedenler.append(d["neden"])
            # sürücü 30 ms'de yanıtlayamazsa öldürülür, kart "baglanti" ile keser: bobin yine kapanır, deneme yinelenir
            return d["zaman"] - t_duvar if d["neden"] == "acil" else float("inf")

        kesme = en_kisa(_dene, sys.float_info.max)
        assert nedenler[-1] == "acil", f"ACİL DURDUR hiçbir denemede karta ulaşmadı: {nedenler}"
        _olcum("http_estop_kart_kesme", kesme)
    finally:
        mandali_sifirla(c)
        y.birak()


def test_KRITIK_GA_B4_B6_ACILIS_GECIKMEZ_yonetici_ilk_kullanimda():
    """Sunucu açılışı modül taramaz / süreç açmaz: api_server içe aktarılınca yönetici YOK (taze süreçte ölçülür)."""
    kod = (
        "import sys; sys.path[:0] = [sys.argv[1], sys.argv[2]];"
        "import pemf_backend.api.api_server;"
        "from pemf_backend.modules import module_manager;"
        "print('YONETICI', module_manager.varsa())"
    )
    r = subprocess.run(
        [sys.executable, "-X", "utf8", "-c", kod, str(KOK), str(KOK / "backend" / "server" / "src")],
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=120,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    assert "YONETICI None" in r.stdout, (r.stdout[-500:], r.stderr[-1500:])
