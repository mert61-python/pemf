# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""D1.64 · B-11.18 · Y36 — RUNBOOK saha modelini (launcher'ın doğurduğu süreç; `PemfBackend` servisi YOK) esas alır.

ÖLÇÜLEN KUSUR (Y36 saha ölçümü 2026-09-30): sahada backend `PEMFVetClient.exe`'nin çocuğu `PEMF_Backend.exe`; NSSM
`PemfBackend` servisi YOK. RUNBOOK ise yalnız servis komutlarını veriyordu: olay anında `nssm stop PemfBackend` sahada
HİÇBİR ŞEYİ durdurmaz ama belge "bobinlere önce STOP gider" diyordu — operatör bobinin durduğunu sanır (kat. 1).
Yeniden başlatma satırı da HEAD tabanlı derlemede oto-firmware yakma denemesi olduğunu (Y1/Y2) söylemiyordu.

KAPI (belge BLOKLARI üzerinden; bölüm düzeyi kör kalırdı — "Kötü güncelleme" bölümü başka yerde launcher'ı zaten anar):
  1. Servis komutu/eylemi geçen her blok (paragraf, liste maddesi, tablo satırı, kod bloğu) launcher karşılığını içerir.
  2. Durdurma geçen her blok ACİL DURDUR ucunu (`/api/hardware/emergency_stop`) verir — sahada gerçekten durduran yol.
  3. Yeniden başlatma komutu geçen her blok, KURULU üründe `PEMF_FW_AUTO_UPDATE` tanımsızken otomatik kart yazımı AÇIKSA (davranış:
     `firmware_manager.otomatik_yakma` donmuş + launcher çocuğu taklidiyle — OF1 d · Y321; eskiden kaynağın AST varsayılanı okunurdu)
     oto-firmware uyarısını taşır; kapalıysa belge "varsayılan AÇIK" diye bayat kalmaz.
  4. Giriş paragrafı saha modelini söyler (launcher; servis YOK).
"""

from __future__ import annotations

import re
from pathlib import Path

KOK = Path(__file__).resolve().parents[1]
RUNBOOK = KOK / "docs" / "RUNBOOK.md"

_SERVIS = re.compile(
    r"\bnssm\b|PemfBackend|Restart-Service|Stop-Service|[Ss]ervis(?:i|in)?\s+(?:henüz\s+)?(?:\*\*)?(?:durdur|başlat|BAŞLAT)"
)
_DURDUR = re.compile(r"nssm\s+stop|Stop-Service|[Ss]ervisi?\s+durdur")
_YENIDEN = re.compile(r"nssm\s+restart|Restart-Service")
_LAUNCHER = re.compile(r"launcher|PEMF Vet Client", re.IGNORECASE)
_ESTOP = "/api/hardware/emergency_stop"


def _bloklar(metin: str) -> list[str]:
    """Markdown'ı bloklara böl: çitli kod bloğu tek blok; dışında boş satır paragrafı ayırır; liste maddesi ve tablo
    satırı kendi bloğudur (girintili devam satırları maddeye aittir)."""
    bloklar: list[str] = []
    cari: list[str] = []
    kodda = False

    def bitir():
        if cari:
            bloklar.append("\n".join(cari))
            cari.clear()

    for satir in metin.splitlines():
        if satir.lstrip().startswith("```"):
            if kodda:
                cari.append(satir)
                bitir()
                kodda = False
            else:
                bitir()
                cari.append(satir)
                kodda = True
            continue
        if kodda:
            cari.append(satir)
            continue
        if not satir.strip():
            bitir()
            continue
        if re.match(r"^\s{0,2}(?:[-*]\s|\d+\.\s|\|)", satir):
            bitir()
        cari.append(satir)
    bitir()
    return bloklar


def _kurulu_urun_varsayilani(monkeypatch) -> bool:
    """OF1 d · Y321: KURULU ürünün (donmuş EXE + launcher çocuğu) `PEMF_FW_AUTO_UPDATE` TANIMSIZKEN kararı — DAVRANIŞTAN (tek karar yeri
    `firmware_manager.otomatik_yakma`). Eskiden kaynağın `os.environ.get(..., "<varsayılan>")` AST'si okunuyordu; varsayılan artık kurulu
    ürüne bağlı (kaynakta 0, kurulu üründe 1) — tek sabit yok."""
    import sys

    from servers import firmware_manager as fm

    monkeypatch.setattr(sys, "frozen", True, raising=False)
    monkeypatch.setenv(fm.LAUNCHER_ISARETI, "1.9.56")
    monkeypatch.delenv(fm.BAYRAK, raising=False)
    acik, _neden = fm.otomatik_yakma()
    return acik


def test_KRITIK_servis_komutu_gecen_HER_blok_launcher_karsiligini_verir():
    bloklar = _bloklar(RUNBOOK.read_text(encoding="utf-8"))
    servisli = [b for b in bloklar if _SERVIS.search(b)]
    assert len(servisli) >= 4, f"ön koşul: RUNBOOK'ta servis komutu geçen blok bulunamadı ({len(servisli)})"
    eksik = [b[:160] for b in servisli if not _LAUNCHER.search(b)]
    assert not eksik, (
        "servis komutu (sahada YOK — Y36) launcher karşılığı OLMADAN veriliyor; olay anında operatör sahada hiçbir "
        f"şeyi durdurmayan komutu uygular: {eksik}"
    )


def test_KRITIK_durdurma_gecen_HER_blok_ACIL_DURDUR_ucunu_verir():
    bloklar = _bloklar(RUNBOOK.read_text(encoding="utf-8"))
    durduran = [b for b in bloklar if _DURDUR.search(b)]
    assert durduran, "ön koşul: durdurma bloğu yok"
    eksik = [b[:160] for b in durduran if _ESTOP not in b]
    assert not eksik, f"durdurma yönergesi sahada GERÇEKTEN durduran ACİL DURDUR ucunu vermiyor: {eksik}"


def test_KRITIK_yeniden_baslatma_HEAD_derlemesinde_OTO_FIRMWARE_uyarisi_tasir(monkeypatch):
    acik = _kurulu_urun_varsayilani(monkeypatch)
    bloklar = _bloklar(RUNBOOK.read_text(encoding="utf-8"))
    yeniden = [b for b in bloklar if _YENIDEN.search(b)]
    if not acik:
        # Y1 uygulandı (varsayılan KAPALI) — uyarı zorunlu değil; AMA belge "varsayılan 1/AÇIK" diye BAYAT kalmamalı
        # (1-H: operatör gereksiz bir '0' denetimine yönlenir, asıl tehlikeyi — açıkça verilmiş '1'i — kaçırır).
        bayat = [
            b[:160]
            for b in bloklar
            if re.search(r"PEMF_FW_AUTO_UPDATE\W{0,4}varsay[ıi]lan[ıi]\W{0,4}(?:1|'1'|\"1\"|A[ÇC]IK)", b, re.IGNORECASE)
        ]
        assert not bayat, f"kurulu üründe varsayılan KAPALI iken RUNBOOK 'varsayılan 1/AÇIK' diyor: {bayat}"
        return
    assert yeniden, "ön koşul: yeniden başlatma bloğu yok"
    eksik = [b[:160] for b in yeniden if "PEMF_FW_AUTO_UPDATE" not in b or "firmware" not in b.lower()]
    assert not eksik, (
        "kurulu üründe PEMF_FW_AUTO_UPDATE tanımsızken otomatik kart yazımı AÇIK (Y321) iken yeniden başlatma satırı oto-firmware "
        f"yakma denemesini (Y321 / Y2) söylemiyor: {eksik}"
    )


def test_KRITIK_giris_paragrafi_SAHA_MODELINI_soyler():
    bloklar = _bloklar(RUNBOOK.read_text(encoding="utf-8"))
    giris = next(b for b in bloklar if not b.startswith("#"))
    assert _LAUNCHER.search(giris) and re.search(r"\byok(?:tur)?\b", giris, re.IGNORECASE), (
        f"giriş paragrafı saha modelini (launcher'ın başlattığı süreç; servis YOK) söylemiyor: {giris[:200]!r}"
    )


def test_KARSIT_blok_bolucu_kod_blogunu_ve_maddeleri_AYIRIR():
    """Aparat: maddeler/kod bloğu ayrı bloklar — yoksa komşu metindeki 'launcher' eksik bir maddeyi örterdi."""
    ornek = "Giriş launcher.\n\n1. ilk madde\n   devam nssm stop\n2. ikinci launcher\n\n```\nnssm stop X\n```\n| a | b |\n| c | d |\n"
    b = _bloklar(ornek)
    assert b == [
        "Giriş launcher.",
        "1. ilk madde\n   devam nssm stop",
        "2. ikinci launcher",
        "```\nnssm stop X\n```",
        "| a | b |",
        "| c | d |",
    ], b
