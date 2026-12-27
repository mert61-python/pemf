# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""INC-E-16 (E:G4b erken incelemesi `ZINCIR/R243/inceleme/E-G4b.md` DÜŞÜK'leri · Y619 · R243 E:G5-H) — `backend/server/scripts/start_hotspot.ps1`:

(E-G4b-3 / E-G4b-6) netsh yedeği (ağ profili yok / WinRT başlatamadı) `netsh wlan set hostednetwork`'ün SONUCUNA bakmadan göç parolasını
dosyaya yazıyor ve "PEMF'in ağı açık" kaydını (başka erişim noktası kaydını silerek) koşulsuz bırakıyordu → barındırılan ağı desteklemeyen
sürücüde dosya YENİ, ağ ESKİ parolada; cihaz ekranı çalışmayan parolayı / karekodu gösterirdi. Artık parola yalnız `set` BAŞARILIYSA,
açık ağ kaydı yalnız `start` BAŞARILIYSA yazılır.
(E-G4b-7) `-Kapat` hotspot kilidini almıyordu → bekçi / açılış koşusu sürerken başlatıcının kapanış çağrısı AP'yi kapatıp hemen ardından
süren koşu yeniden açabiliyordu. Artık `-Kapat` de AYNI kilidi bekler (yalnız `-Kontrol` — salt tespit — almaz).
Sahte katman: `tools/testkit/src/pemf_testkit/hotspot_winrt_sahte.py` (`SAHTE_PROFIL_YOK`, `SAHTE_NETSH_DUSER`, kilit el sıkışması INC-E-15 ile AYNI).
"""

from __future__ import annotations

import json
import os
import time
from concurrent.futures import ThreadPoolExecutor

import pytest

from pemf_testkit.hotspot_winrt_sahte import SahteMakine
from pemf_testkit.ortak.INCE7_hotspot_gocu_UYGULANINCA_yazilir_ve_KILIT import _bekle, _kos_arkada, _tutucu

pytestmark = pytest.mark.skipif(os.name != "nt", reason="Windows yok")

ESKI_242 = "Ab3dEf7hJk9mNp2Q"
_YABANCI = {"yabanciSsid": "KomsuWifi"}


@pytest.fixture
def m(tmp_path):
    return SahteMakine(tmp_path)


def _yabanci_kaydi_yaz(m: SahteMakine) -> None:
    m.durum_dosyasi.parent.mkdir(parents=True, exist_ok=True)
    m.durum_dosyasi.write_text(json.dumps(_YABANCI), encoding="utf-8")


def _durum_kaydi(m: SahteMakine):
    # Kayıt SİLİNDİYSE de assert ile düşer (dosya okuma istisnası mutantı "ölçülemedi"ye düşürürdü).
    return json.loads(m.durum_dosyasi.read_text(encoding="utf-8-sig")) if m.durum_dosyasi.exists() else None


def _netsh_kos(m: SahteMakine, duser: str = "") -> tuple[list[str], str]:
    ortam = {"SAHTE_PROFIL_YOK": "1", "SAHTE_ESKI_PAROLA": ESKI_242}
    if duser:
        ortam["SAHTE_NETSH_DUSER"] = duser
    kayit, gunluk, _ = m.kos("yok", ortam_ek=ortam)
    assert "Ağ profili yok → netsh denenecek." in gunluk, gunluk  # aparat: netsh kolu GERÇEKTEN koştu
    return kayit, gunluk


def test_KRITIK_INCE16_netsh_SET_duserse_goc_parolasi_dosyaya_YAZILMAZ_acik_ag_kaydi_DEGISMEZ(m):
    m.conf_yaz("PEMF-Gateway", ESKI_242)
    _yabanci_kaydi_yaz(m)
    kayit, gunluk = _netsh_kos(m, duser="set")
    assert "netsh-anahtar YENI" in kayit, kayit  # yeni parola denendi …
    assert m.conf_oku() == {"ssid": "PEMF-Gateway", "pass": ESKI_242}, "AP'ye kurulamayan parola dosyaya YAZILDI"
    assert "OKUNUR bicime cevrildi" not in gunluk
    assert _durum_kaydi(m) == _YABANCI, "açılmayan PEMF ağı 'açık' kaydedildi (başka erişim noktası kaydı silindi)"
    assert "netsh barindirilan ag kurulamadi" in gunluk and "PEMF adiyla acilamadi (kuruldu=False" in gunluk
    assert ESKI_242 not in gunluk


def test_KRITIK_INCE16_netsh_START_duserse_acik_ag_kaydi_DEGISMEZ_kurulan_parola_dosyada(m):
    m.conf_yaz("PEMF-Gateway", ESKI_242)
    _yabanci_kaydi_yaz(m)
    _, gunluk = _netsh_kos(m, duser="start")
    yeni = m.conf_oku()["pass"]
    assert (
        yeni != ESKI_242 and gunluk.count("OKUNUR bicime cevrildi") == 1
    )  # `set` başarılı → ağ yeni parolada, dosya da
    assert _durum_kaydi(m) == _YABANCI, "başlamayan PEMF ağı 'açık' kaydedildi (başka erişim noktası kaydı silindi)"
    assert "PEMF adiyla acilamadi (kuruldu=True, basladi=False)" in gunluk and yeni not in gunluk


def test_KARSIT_INCE16_netsh_BASARILIYSA_dosya_yeni_parolada_ve_yabanci_kaydi_kalkar(m):
    m.conf_yaz("PEMF-Gateway", ESKI_242)
    _yabanci_kaydi_yaz(m)
    kayit, gunluk = _netsh_kos(m)
    assert "netsh-anahtar YENI" in kayit
    assert m.conf_oku()["pass"] != ESKI_242 and gunluk.count("OKUNUR bicime cevrildi") == 1
    assert not m.durum_dosyasi.exists()


def test_KRITIK_INCE16_Kapat_kilit_tutulurken_BEKLER_AP_yi_tutucu_birakmadan_KAPATMAZ(m):
    m.conf_yaz("PEMF-Gateway", "kedi-limon-bulut-elma-defne-47")
    isaret = m.tmp / "kilit_isareti.txt"
    p, birak_iste, birakti = _tutucu(m)
    try:
        with ThreadPoolExecutor(1) as ex:
            f = _kos_arkada(
                ex,
                m,
                isaret,
                "sahip",
                kip="Kapat",
                backend=False,
                ap={"ssid": "PEMF-Gateway", "parola": "x", "durum": "On"},
            )
            try:
                assert _bekle(lambda: isaret.exists() or f.done()), "Kapat koşusu ne kilide vardı ne bitti (aparat)"
                assert isaret.exists(), "Kapat hotspot kilidini HİÇ kurmadı — süren açılış / bekçi koşusuyla yarışır"
                time.sleep(0.5)
                kayit_yolu = m.tmp / f"winrt_kayit{m.no}.txt"
                assert "durdur" not in kayit_yolu.read_text(encoding="utf-8"), "Kapat kilit TUTULURKEN AP'yi kapattı"
                assert not f.done(), "Kapat kilit TUTULURKEN bitti (beklemedi)"
            finally:
                birak_iste.write_text("x", encoding="utf-8")
            kayit, gunluk, ap = f.result(timeout=240)
    finally:
        birak_iste.write_text("x", encoding="utf-8")
        p.wait(timeout=60)
    assert birakti.exists()
    assert "durdur" in m.winrt(kayit) and ap["durum"] == "Off", gunluk
