# -*- coding: utf-8 -*-
"""INC-E-8 (E:G4a erken incelemesi G4a-1 + G4a-3 + PUI-1 · R243 E:G4b) — R4b-F.1'in üç varsayım hatası.

(b) "PEMF_HOTSPOT=0 → PEMF açmaz" yanlıştı: PEMF-Hotspot BEKÇİ görevi değişkeni okumuyor, PEMF-Gateway'i PEMF'in parolasıyla açmayı
    sürdürüyordu (ekran "bu kurulumda PEMF açmıyor" derken). Artık bekçi de `backend_service._start_hotspot_safe` ile AYNI kurala uyar
    (kırpılmış "0" / "false" / "False", büyük / küçük harfe DUYARLI); süreç ortamı yoksa kullanıcı, sonra makine ortamı (kayıt defteri —
    testte GÖLGE, gerçek kayıt defteri okunmaz).
(a) Başka Windows hesabının ProgramData'ya yazdığı "yabancı ağ" kaydı bu hesaptan silinemiyordu, hata sessizdi → PEMF'in kendi ağı açıkken
    de "başka erişim noktası açık". Artık silme sonucu denetlenir, kalan varsa kullanıcı kopyasına DAHA YENİ "yabancı yok" işareti; uç
    kayıtların EN YENİSİNE bakar.
(c) Durum satırı ("Cihaz Wi-Fi'si") metinle tutarlı (jest: GatewayStatusPanel.R4bF1.ucDurum).
"""

from __future__ import annotations

import json
import os
import time

import pytest

from pemf_testkit.hotspot_winrt_sahte import SahteMakine

ps51_gerek = pytest.mark.skipif(os.name != "nt", reason="Windows yok")
AP_PEMF = {"ssid": "PEMF-Gateway", "parola": "kedi-limon-bulut-elma-defne-47", "durum": "Off"}


@pytest.fixture
def m(tmp_path):
    mk = SahteMakine(tmp_path)
    mk.conf_yaz("PEMF-Gateway", AP_PEMF["parola"])
    return mk


@ps51_gerek
@pytest.mark.parametrize("deger", ["0", "false", "False", " 0 "])
def test_KRITIK_INCE8_b_bekci_PEMF_HOTSPOT_kapaliyken_hotspot_ACMAZ(m, deger):
    kayit, gunluk, ap = m.kos("yok", kip="BekciKipi", ap=AP_PEMF, ortam_ek={"PEMF_HOTSPOT": deger})
    assert m.winrt(kayit) == [] and not any(s.startswith("durum-olcumu") for s in kayit), kayit
    assert "PEMF_HOTSPOT kapali" in gunluk and ap["durum"] == "Off"


@ps51_gerek
@pytest.mark.parametrize("deger", ["1", "", "FALSE", "evet"])
def test_KARSIT_INCE8_b_acik_degerlerde_bekci_ESKISI_GIBI_acar(m, deger):
    kayit, gunluk, ap = m.kos("yok", kip="BekciKipi", ap=AP_PEMF, ortam_ek={"PEMF_HOTSPOT": deger})
    assert "baslat" in m.winrt(kayit) and ap["durum"] == "On", (kayit, gunluk[-400:])
    if deger:  # Windows'ta BOŞ ortam değeri = tanımsız (süreç ortamına geçmez) → kayıt defterine bakılması doğru
        assert "kayit-defteri" not in kayit, "süreç ortamında değer varken kayıt defterine bakılmamalı"


@ps51_gerek
@pytest.mark.parametrize(("kayit_degeri", "acar"), [("0", False), ("1", True), (None, True)])
def test_KRITIK_INCE8_b_surec_ortaminda_YOKSA_kayit_defteri_okunur(m, kayit_degeri, acar):
    ek = {} if kayit_degeri is None else {"SAHTE_KAYIT_PEMF_HOTSPOT": kayit_degeri}
    kayit, _, ap = m.kos("yok", kip="BekciKipi", ap=AP_PEMF, ortam_ek=ek)
    assert "kayit-defteri" in kayit
    assert (ap["durum"] == "On") is acar, (kayit_degeri, kayit)


@ps51_gerek
def test_KARSIT_INCE8_b_acilis_kosusu_bekci_DEGILKEN_kural_backend_tarafinda(m):
    """Açılış koşusunu backend zaten `PEMF_HOTSPOT=0`'da HİÇ başlatmaz (`_start_hotspot_safe`); betiğin bekçi dışı kipi değişmedi."""
    kayit, _, ap = m.kos("yok", ap=AP_PEMF, ortam_ek={"PEMF_HOTSPOT": "0"})
    assert "baslat" in m.winrt(kayit) and ap["durum"] == "On"


@ps51_gerek
def test_KRITIK_INCE8_a_baska_hesabin_SILINEMEYEN_kaydi_yerine_yeni_ISARET(m):
    engel = (
        m.pd / "PEMF_System" / "hotspot_durum.json"
    )  # silinemeyen kayıt taklidi: dolu dizin (Remove-Item -Recurse'süz düşer)
    (engel / "icerik").mkdir(parents=True)
    kayit, gunluk, _ = m.kos("sahip", ap={"ssid": "PEMF-Gateway", "parola": AP_PEMF["parola"], "durum": "On"})
    assert "pemf-eski-kayit-silinemedi" in gunluk and "hotspot_durum.json silinemedi" in gunluk, gunluk
    isaret = m.lad / "PEMF_System" / "hotspot_durum.json"
    assert isaret.is_file(), (
        "silinemeyen kaydın yerine 'yabancı yok' İŞARETİ yazılmadı — ekran eski 'başka ağ' kaydını gösterir"
    )
    assert json.loads(isaret.read_text(encoding="utf-8-sig")) == {"yabanciSsid": None}


@ps51_gerek
def test_KARSIT_INCE8_a_silinebilen_kayitlar_SILINIR_isaret_YAZILMAZ(m):
    for yol in (m.pd / "PEMF_System" / "hotspot_durum.json", m.lad / "PEMF_System" / "hotspot_durum.json"):
        yol.parent.mkdir(parents=True, exist_ok=True)
        yol.write_text('{"yabanciSsid":"EVIM"}', encoding="utf-8")
    _, gunluk, _ = m.kos("sahip", ap={"ssid": "PEMF-Gateway", "parola": AP_PEMF["parola"], "durum": "On"})
    assert "Acik erisim noktasi: pemf" in gunluk and "silinemedi" not in gunluk
    assert not (m.pd / "PEMF_System" / "hotspot_durum.json").exists()
    assert not (m.lad / "PEMF_System" / "hotspot_durum.json").exists()


# ── uç: kayıtların EN YENİSİ ─────────────────────────────────────────────────────────────────────────────────────────────


@pytest.fixture
def iki_kayit(tmp_path, monkeypatch):
    from pemf_backend.api import system_router

    pd, lad = tmp_path / "pd.json", tmp_path / "lad.json"
    monkeypatch.setattr(system_router, "_hotspot_durum_dosyalari", lambda: [pd, lad])
    return system_router, pd, lad


def _yaz(yol, icerik, an):
    yol.write_text(icerik, encoding="utf-8")
    os.utime(yol, (an, an))


def test_KRITIK_INCE8_a_uc_EN_YENI_kayda_bakar_eski_ProgramData_kaydi_ezilir(iki_kayit):
    sr, pd, lad = iki_kayit
    simdi = time.time()
    _yaz(pd, '{"yabanciSsid":"EVIM"}', simdi - 600)
    _yaz(lad, '{"yabanciSsid":null}', simdi)
    assert sr._hotspot_yabanci_ssid() is None, (
        "silinemeyen eski ProgramData kaydı PEMF'in kendi ağını 'yabancı' gösteriyor"
    )
    _yaz(lad, '{"yabanciSsid":"KAFE"}', simdi + 5)
    assert sr._hotspot_yabanci_ssid() == "KAFE"


def test_INCE8_a_uc_esit_zamanda_ProgramData_ONCE_sozluk_olmayan_atlanir(iki_kayit):
    sr, pd, lad = iki_kayit
    an = time.time()
    _yaz(pd, '{"yabanciSsid":"EVIM"}', an)
    _yaz(lad, '{"yabanciSsid":"KAFE"}', an)
    assert sr._hotspot_yabanci_ssid() == "EVIM"
    _yaz(pd, '["liste"]', an + 10)
    assert sr._hotspot_yabanci_ssid() == "KAFE", "sözlük olmayan kayıt geçerli olanı gölgeledi"
    pd.unlink()
    lad.unlink()
    assert sr._hotspot_yabanci_ssid() is None
