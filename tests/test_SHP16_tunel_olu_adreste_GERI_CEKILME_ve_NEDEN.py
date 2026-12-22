# -*- coding: utf-8 -*-
"""SHP-16 (R243 D:G2a; canlı günlük 15-12 19:10–19:24 + DY1 / DY2 9/9) — uzaktan erişim tüneli ÖLÜ ADRES döngüsü.

ÖLÇÜLEN KUSUR: `tunnel_manager.start_tunnel_watchdog` her BAŞARILI başlatmada geri çekilmeyi sıfırlıyor ve yeni adresi 20 sn sonra
yokluyordu → yeni quick tünel adresi (DNS yayılmadan) iki yoklamada "ölü" → yeniden başlat → ~40 sn'de bir yeni adres (14 dk'da 20
kez); yoklama hatasının NEDENİ (DNS / 5xx / zaman aşımı) günlüğe yazılmıyordu. İSTENEN: ilk 60 sn hoşgörü (yeni adres hemen
yoklanmaz), art arda ölü adreste yeniden başlatma aralığı 40 sn → 5 dk (60 · 80 · 160 · 300 · 300), sağlıklı yoklama sıfırlar,
neden günlükte. Sahte: Popen / urlopen / soket (ağ YOK); saat `_SahteOlay` (bekleme kaydı).
"""

from __future__ import annotations

import logging
import socket
import urllib.error

import pytest
from servers import tunnel_manager as tm
from test_KP_tunnel_manager_tunel_yasam_dongusu import (  # noqa: F401 — `_durum` autouse, `ortam` fikstürü
    _durum,
    _okuyucuyu_bekle,
    _SahteOlay,
    _Surec,
    _watchdog_kos,
    _Yanit,
    ortam,
)

DNS_YOK = urllib.error.URLError(socket.gaierror(11001, "getaddrinfo failed"))


def _surecler(n):
    return [_Surec([f"INF https://adres-{i}.trycloudflare.com\n".encode()]) for i in range(n)]


def test_KRITIK_SHP16_art_arda_olu_adreste_yeniden_baslatma_aralik_BUYUR_60_80_160_300_neden_gunlukte(
    ortam, monkeypatch, caplog
):
    ortam.popen.sira = _surecler(6)
    ortam.urlopen.sira = [DNS_YOK]
    # Her başlatmadan sonraki beklemede okuyucu adresi yakalar; aradaki yoklama beklemesinde adım yok.
    adimlar = [_okuyucuyu_bekle, None] * 5 + [_okuyucuyu_bekle]
    olay = _SahteOlay(adimlar)
    with caplog.at_level(logging.INFO, logger=tm.logger.name):
        _watchdog_kos(olay, monkeypatch, ci=20)
    assert olay.beklemeler == [60, 20, 60, 20, 80, 20, 160, 20, 300, 20, 300], (
        f"ölü adreste yeniden başlatma aralığı büyümüyor (40 sn döngüsü): {olay.beklemeler}"
    )
    assert len(ortam.popen.kayit) == 6
    metin = "\n".join(r.getMessage() for r in caplog.records)
    assert "DNS çözülemedi" in metin, "yoklama hatasının nedeni günlüğe yazılmadı"
    assert "art arda 4" in metin


def test_KRITIK_SHP16_yeni_adres_ilk_60_sn_YOKLANMAZ(ortam, monkeypatch):
    s = _surecler(1)
    ortam.popen.sira = s
    ortam.urlopen.sira = [_Yanit(status=200)]
    yoklama_sayisi = []
    olay = _SahteOlay([lambda: (_okuyucuyu_bekle(), yoklama_sayisi.append(len(ortam.urlopen.urller)))])
    _watchdog_kos(olay, monkeypatch, ci=20)
    assert olay.beklemeler == [60]
    assert yoklama_sayisi == [0], "yeni adres hoşgörü süresinde yoklandı"


def test_SHP16_saglikli_yoklama_geri_cekilmeyi_SIFIRLAR(ortam, monkeypatch):
    ortam.popen.sira = _surecler(4)

    def _olu():
        ortam.urlopen.sira = [DNS_YOK]

    def _saglikli():
        ortam.urlopen.sira = [_Yanit(status=200)]

    def _bekle_olu():
        _okuyucuyu_bekle()
        _olu()

    def _bekle_saglikli():
        _okuyucuyu_bekle()
        _saglikli()

    # başlat → ölü → ölü (yeniden 1: 60) → ölü → ölü (yeniden 2: 80) → sağlıklı (sıfır) → ölü → ölü (yeniden 1: 60 — 160 DEĞİL)
    adimlar = [_bekle_olu, None, _bekle_olu, None, _bekle_saglikli, _olu, None, _okuyucuyu_bekle]
    olay = _SahteOlay(adimlar)
    _watchdog_kos(olay, monkeypatch, ci=20)
    assert olay.beklemeler == [60, 20, 60, 20, 80, 20, 20, 60]
    assert len(ortam.popen.kayit) == 4


@pytest.mark.parametrize(
    ("hata", "neden"),
    [
        (DNS_YOK, "DNS çözülemedi"),
        (urllib.error.URLError(TimeoutError("timed out")), "zaman aşımı"),
        (TimeoutError("timed out"), "zaman aşımı"),
        (socket.timeout("timed out"), "zaman aşımı"),
        (urllib.error.URLError(ConnectionRefusedError(10061, "reddedildi")), "bağlantı reddedildi"),
        (urllib.error.URLError(ConnectionResetError(10054, "sıfırlandı")), "ConnectionResetError"),
        (urllib.error.URLError("edge yok"), "edge yok"),
        (ValueError("bozuk"), "ValueError"),
    ],
)
def test_SHP16_yoklama_NEDENI(monkeypatch, hata, neden):
    monkeypatch.setattr(tm, "_tunnel_url", "https://x.trycloudflare.com")

    def _patla(*_a, **_k):
        raise hata

    monkeypatch.setattr(tm.urllib.request, "urlopen", _patla)
    assert tm._tunnel_url_yokla(timeout=1.0) == (False, neden)
    assert tm._tunnel_url_alive(timeout=1.0) is False


@pytest.mark.parametrize(("kod", "beklenen"), [(502, (False, "HTTP 502")), (403, (True, "")), (404, (True, ""))])
def test_SHP16_yoklama_HTTP_kodu(monkeypatch, kod, beklenen):
    monkeypatch.setattr(tm, "_tunnel_url", "https://x.trycloudflare.com")

    def _http(*_a, **_k):
        raise urllib.error.HTTPError("https://x", kod, "k", None, None)

    monkeypatch.setattr(tm.urllib.request, "urlopen", _http)
    assert tm._tunnel_url_yokla(timeout=1.0) == beklenen


def test_SHP16_adres_yoksa_canli_sayilir(monkeypatch):
    monkeypatch.setattr(tm, "_tunnel_url", "")
    assert tm._tunnel_url_yokla() == (True, "")
