# Author: mertaygn, cglrgrkn
"""INC-B-34 (3) DOG-3 (erken inceleme B:G5b-4a; istem 136B G5b-4a2 — Y688).

ÖLÇÜLEN (r243/b 7830e1d3): UX-002'den beri landmark (yüz ağrısı) kapısı her istekte `termal_analiz`i koşuyor; termal palet tablosu
(8 palet × 32768 kutu × 256 nokta) süreçteki İLK istekte `ai_router._decode_image` → `image_domain.check` içinde OLAY DÖNGÜSÜNDE
kuruluyordu (~0,5–1 sn) — o sürede HTTP ACİL DURDUR eşyordamı da bekliyordu (ilk ev sahibi FGS fotoğrafı).
SÖZLEŞME: modül yüklenince tablo ARKA PLAN iş parçacığında (`termal-tablo-isit`) kurulur; çağıran iş parçacığı kurmaz; tablo hazırsa /
kapı kapalıysa iş parçacığı açılmaz; koşan ısıtma ikinci kez açılmaz; arka plan hatası süreci düşürmez (ilk istek kurar ve A-24 ile reddeder).
INC-B-37 (B-G5b-4a2 BI-DOG3-PYTHONPATH / DOG3-ICE-AKTARMA-IPLIK): çocuk süreç yolu PYTHONPATH'e DEĞİL argümana bağlıdır (gömülü KÖK Python'un
`python310._pth`'si PYTHONPATH + çalışma dizinini yok sayar → Y30 koşusunda kırmızıydı; çocuk aynı yalıtımı CI eşinde de kurar); iş parçacığı
BAŞLATILAMAZSA modül yine yüklenir (api_server içe aktarır → HTTP ACİL DURDUR ucu ayakta kalır), tabloyu ilk istek kurar.
"""

from __future__ import annotations

import logging
import subprocess
import sys
import threading

import pytest

from pemf_testkit import kok

KOK = kok()


@pytest.fixture
def idm(monkeypatch):
    from pemf_backend.ai import image_domain as m

    t = m._ISIT_IPLIGI
    if t is not None and t.is_alive():
        t.join(60)  # yükleme anındaki ısıtma bitsin (global tabloyla yarışmasın)
    monkeypatch.setattr(m, "_ISIT_IPLIGI", None)
    return m


_YALITIM = (
    "import os, sys\n"
    "sys.path[:] = [p for p in sys.path if p and not os.path.normcase(p).startswith(os.path.normcase(sys.argv[2]))]\n"
    "sys.path.insert(0, sys.argv[1])\n"
)


def _yalitik_cocuk(betik: str, monkeypatch) -> subprocess.CompletedProcess:
    """Gömülü KÖK Python'unki gibi PYTHONPATH + çalışma dizini YOK SAYILIR (depo yolları çocukta atılır) — yol yalnız argümandan gelir."""
    monkeypatch.setenv("PEMF_AI_DOMAIN_GUARD", "1")
    monkeypatch.setenv("PYTHONUTF8", "1")
    return subprocess.run(
        [sys.executable, "-c", _YALITIM + betik, str(KOK / "backend" / "server" / "src"), str(KOK)],
        cwd=str(KOK),
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=180,
    )


def test_modul_yuklenince_tablo_ARKA_PLANDA_kurulur(monkeypatch):
    """Ayrı süreç: yalnız `import` — termal_analiz çağrılmadan tablo `termal-tablo-isit` iş parçacığında hazır olur."""
    betik = (
        "import threading\n"
        "from pemf_backend.ai import image_domain as m\n"
        "t = m._ISIT_IPLIGI\n"
        "assert t is not None and t.name == 'termal-tablo-isit' and t.daemon and t is not threading.main_thread()\n"
        "t.join(60)\n"
        "assert m._TERMAL_TABLO is not None and len(m._TERMAL_TABLO) == len(m._TERMAL_CV_PALETLERI) + 1\n"
        "print('ISIT-TAMAM')\n"
    )
    r = _yalitik_cocuk(betik, monkeypatch)
    assert r.returncode == 0, r.stderr[-2000:]
    assert "ISIT-TAMAM" in r.stdout


def test_KRITIK_is_parcacigi_BASLATILAMAZSA_modul_yine_YUKLENIR(monkeypatch):
    """INC-B-37 (3): `Thread.start` RuntimeError verirse ("can't start new thread") içe aktarma DÜŞMEZ — api_server modülü modül düzeyinde
    alır; düşseydi sunucu hiç açılmaz, HTTP ACİL DURDUR ucu da olmazdı. Uyarı yazılır, tablo ilk istekte kurulur."""
    betik = (
        "import threading\n"
        "import cv2, numpy\n"
        "gercek = threading.Thread.start\n"
        "def _acilamaz(self):\n"
        "    if self.name == 'termal-tablo-isit':\n"
        "        raise RuntimeError(\"can't start new thread\")\n"
        "    return gercek(self)\n"
        "threading.Thread.start = _acilamaz\n"
        "from pemf_backend.ai import image_domain as m\n"
        "assert m._ISIT_IPLIGI is None and m._TERMAL_TABLO is None\n"
        "assert len(m._termal_tablosu()) == len(m._TERMAL_CV_PALETLERI) + 1\n"
        "print('YUKLENDI')\n"
    )
    r = _yalitik_cocuk(betik, monkeypatch)
    assert r.returncode == 0, r.stderr[-2000:]
    assert "YUKLENDI" in r.stdout
    assert "arka planda başlatılamadı" in r.stderr


def test_is_parcacigi_baslatilamazsa_UYARI_yazar_sonraki_cagri_yeniden_dener(idm, monkeypatch, caplog):
    acilan: list[str] = []

    class _Iplik:
        def __init__(self, target, name, daemon):
            self.name, self._acik = name, False

        def start(self):
            if not acilan:
                acilan.append("ret")
                raise RuntimeError("can't start new thread")
            acilan.append("acildi")
            self._acik = True

        def is_alive(self):
            return self._acik

    monkeypatch.setattr(idm, "_TERMAL_TABLO", None)
    monkeypatch.setattr(idm.threading, "Thread", _Iplik)
    with caplog.at_level(logging.WARNING, logger=idm.logger.name):
        assert idm.termal_tablosunu_isit() is None
    assert idm._ISIT_IPLIGI is None
    assert any("arka planda başlatılamadı" in r.getMessage() for r in caplog.records)
    assert idm.termal_tablosunu_isit() is not None
    assert acilan == ["ret", "acildi"]


def test_isitma_cagiran_is_parcaciginda_KURMAZ(idm, monkeypatch):
    kuran: list[str] = []
    gercek = idm._termal_tablosu

    def _izle():
        kuran.append(threading.current_thread().name)
        return gercek()

    monkeypatch.setattr(idm, "_TERMAL_TABLO", None)
    monkeypatch.setattr(idm, "_termal_tablosu", _izle)
    t = idm.termal_tablosunu_isit()
    assert t is not None
    t.join(60)
    assert kuran == ["termal-tablo-isit"]
    assert idm._TERMAL_TABLO is not None


def test_tablo_hazirsa_ya_da_kapi_KAPALIYSA_is_parcacigi_acilmaz(idm, monkeypatch):
    monkeypatch.setattr(idm, "_TERMAL_TABLO", {"jet": "hazir"})
    assert idm.termal_tablosunu_isit() is None
    monkeypatch.setattr(idm, "_TERMAL_TABLO", None)
    monkeypatch.setenv("PEMF_AI_DOMAIN_GUARD", "0")
    assert idm.termal_tablosunu_isit() is None
    assert idm._ISIT_IPLIGI is None


def test_kosan_isitma_varken_IKINCI_is_parcacigi_acilmaz(idm, monkeypatch):
    birak = threading.Event()
    monkeypatch.setattr(idm, "_TERMAL_TABLO", None)
    monkeypatch.setattr(idm, "_termal_tablosu", lambda: birak.wait(30))
    t1 = idm.termal_tablosunu_isit()
    t2 = idm.termal_tablosunu_isit()
    assert t1 is not None and t2 is t1 and t1.is_alive()
    birak.set()
    t1.join(30)
    t3 = idm.termal_tablosunu_isit()  # bitmiş (tablo yine yok — sahte) → YENİ ısıtma
    assert t3 is not None and t3 is not t1
    t3.join(30)


def test_arka_plan_hatasi_SURECI_dusurmez_ve_uyari_yazar(idm, monkeypatch, caplog):
    def _patla():
        raise MemoryError("tablo için bellek yok")

    monkeypatch.setattr(idm, "_TERMAL_TABLO", None)
    monkeypatch.setattr(idm, "_termal_tablosu", _patla)
    with caplog.at_level(logging.WARNING, logger=idm.logger.name):
        t = idm.termal_tablosunu_isit()
        t.join(30)
    assert not t.is_alive()
    assert any("arka planda kurulamadı" in r.getMessage() for r in caplog.records)
    assert idm._TERMAL_TABLO is None  # ilk istek kendisi kuracak (ve hatada A-24 ile REDDEDER — check)
