# -*- coding: utf-8 -*-
"""`test_KP_tunnel_manager_tunel_yasam_dongusu` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import platform
import socket
import subprocess
import sys
import urllib.error
import urllib.request
import urllib.response

import pytest
from pemf_backend.network import tunnel_manager as tm


class _Akis:
    """cloudflared stderr'i: satır satır okunur, sonda b'' (EOF)."""

    def __init__(self, satirlar):
        self._satirlar = list(satirlar)

    def readline(self):
        return self._satirlar.pop(0) if self._satirlar else b""


class _Surec:
    """subprocess.Popen'ın döndürdüğü süreç (EN ALT kat)."""

    def __init__(self, satirlar=(), canli=True, wait_hatasi=None):
        self.stderr = _Akis(satirlar)
        self._canli = canli
        self.wait_hatasi = wait_hatasi
        self.cagrilar: list = []

    def poll(self):
        return None if self._canli else 0

    def terminate(self):
        self.cagrilar.append("terminate")

    def wait(self, timeout=None):
        self.cagrilar.append(("wait", timeout))
        if self.wait_hatasi is not None:
            raise self.wait_hatasi
        self._canli = False
        return 0

    def kill(self):
        self.cagrilar.append("kill")
        self._canli = False


class _Popen:
    """Popen sahtesi: sıradaki süreci ya da istisnayı döndürür; komut + kwargs kaydı."""

    def __init__(self):
        self.kayit: list = []
        self.sira: list = []

    def __call__(self, cmd, *a, **k):
        self.kayit.append(([str(x) for x in cmd], k))
        if not self.sira:
            raise FileNotFoundError(2, "Sistem belirtilen dosyayı bulamıyor")
        s = self.sira.pop(0)
        if isinstance(s, BaseException):
            raise s
        return s


class _Yanit:
    def __init__(self, govde=b"", status=200, kod=None):
        self._g = govde
        self._i = 0
        self.status = status
        self._kod = status if kod is None else kod

    def read(self, n=None):
        r = self._g[self._i :] if n is None else self._g[self._i : self._i + n]
        self._i += len(r)
        return r

    def getcode(self):
        return self._kod

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class _Urlopen:
    def __init__(self):
        self.urller: list = []
        self.sira: list = []

    def __call__(self, url, *a, **k):
        self.urller.append((str(url), k.get("timeout")))
        if not self.sira:
            raise AssertionError("beklenmeyen ağ isteği (ağ YOK)")
        s = self.sira[0] if len(self.sira) == 1 else self.sira.pop(0)  # son öğe kalıcı
        if isinstance(s, BaseException):
            raise s
        return s


class _Baglanti:
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class _Soket:
    """socket.create_connection sahtesi: (adres, timeout) kaydı; `sonuc` OSError / başka istisna / True."""

    def __init__(self, sonuc=True):
        self.kayit: list = []
        self.sonuc = sonuc

    def __call__(self, adres, timeout=None):
        self.kayit.append((adres, timeout))
        s = self.sonuc(adres) if callable(self.sonuc) else self.sonuc
        if isinstance(s, BaseException):
            raise s
        return _Baglanti()


class _SahteOlay:
    """watchdog'un `_watchdog_stop` olayı (SAAT): wait() gerçekten beklemez, süreyi kaydeder ve senaryonun sıradaki adımını koşar.
    Adımlar bitince olay kurulur → döngü çıkar."""

    def __init__(self, adimlar):
        self._adimlar = list(adimlar)
        self._kurulu = False
        self.beklemeler: list = []
        self.temizle_sayisi = 0

    def is_set(self):
        return self._kurulu

    def set(self):
        self._kurulu = True

    def clear(self):
        self.temizle_sayisi += 1
        self._kurulu = False

    def wait(self, t=None):
        self.beklemeler.append(t)
        if self._adimlar:
            adim = self._adimlar.pop(0)
            if adim is not None:
                adim()
        if not self._adimlar:
            self._kurulu = True
        return self._kurulu


@pytest.fixture(autouse=True)
def _durum(monkeypatch):
    """Modül geneli durum bu dosyada her testte temiz başlar ve eski hâline döner."""
    monkeypatch.setattr(tm, "_tunnel_process", None)
    monkeypatch.setattr(tm, "_tunnel_url", "")
    monkeypatch.setattr(tm, "_tunnel_thread", None)
    monkeypatch.setattr(tm, "_url_callbacks", [])
    monkeypatch.setattr(tm, "_watchdog_thread", None)
    monkeypatch.setattr(platform, "system", lambda: "Windows")
    monkeypatch.setattr(platform, "machine", lambda: "AMD64")
    yield


@pytest.fixture
def ortam(monkeypatch, tmp_path):
    """Popen / urlopen / soket / kasa sahteleri + paketli ikili (frozen `_MEIPASS`)."""
    popen = _Popen()
    uo = _Urlopen()
    soket = _Soket(True)
    monkeypatch.setattr(subprocess, "Popen", popen)
    monkeypatch.setattr(urllib.request, "urlopen", uo)
    monkeypatch.setattr(socket, "create_connection", soket)
    monkeypatch.setattr(tm, "_BIN_DIR", tmp_path / "onbellek")
    import pemf_backend.security.secrets_manager as sm

    sirlar: dict = {}
    monkeypatch.setattr(sm, "get_secret", lambda ad, *a, **k: sirlar.get(ad, ""))
    mei = tmp_path / "meipass"
    (mei / "bin" / "cloudflared").mkdir(parents=True)
    paketli = mei / "bin" / "cloudflared" / "cloudflared.exe"
    paketli.write_bytes(b"PAKETLI-IKILI")
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    monkeypatch.setattr(sys, "_MEIPASS", str(mei), raising=False)

    class O:
        pass

    o = O()
    o.popen, o.urlopen, o.soket, o.sirlar, o.paketli = popen, uo, soket, sirlar, paketli
    return o


def _okuyucuyu_bekle():
    t = tm._tunnel_thread
    if t is not None:
        t.join(10)
        assert not t.is_alive(), "stderr okuyucu thread'i bitmedi"


def _watchdog_kos(olay, monkeypatch, port=48999, ci=20):
    monkeypatch.setattr(tm, "_watchdog_stop", olay)
    tm.start_tunnel_watchdog(port=port, check_interval=ci)
    t = tm._watchdog_thread
    assert t is not None and t.name == "CloudflareTunnelWatchdog"
    t.join(10)
    assert not t.is_alive(), "watchdog döngüsü olay kurulunca çıkmadı"
    _okuyucuyu_bekle()
