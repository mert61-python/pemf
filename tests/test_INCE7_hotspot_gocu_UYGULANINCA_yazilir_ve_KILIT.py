# -*- coding: utf-8 -*-
"""INC-E-7 (E:G4a erken incelemesi G4a-2 + PUI-2 · R243 E:G4b) — SHP-4 göçü: yeni parola AP'ye UYGULANINCA yazılır; bekçi ↔ açılış kilidi.

ESKİ: göç yeni okunur parolayı AP'ye uygulamadan ÖNCE hotspot.json'a yazıyordu. ConfigureAccessPointAsync düşerse (D6.58'de sahada görülen
kol) AP Windows'taki ESKİ parolayla aynı adla açılıyor, R4b-F.1 denetimi yalnız ada baktığı için "pemf" diyordu; ekran / karekod ÇALIŞMAYAN
yeni parolayı veriyordu ve hotspot açık kaldıkça düzelmiyordu. Ayrıca bekçi (3 dk) ile açılış koşusu aynı anda dosyayı okuyup iki ayrı parola
üretebiliyordu (kilit yoktu).
YENİ: dosya yalnız AP'ye uygulandıktan sonra yazılır (WinRT başarılı yapılandırma / netsh); düşerse bu koşu ESKİ parolayla sürer, dosya
değişmez; aynı hotspot.json için tek koşu (adlandırılmış mutex). Sahte WinRT: `tests/hotspot_winrt_sahte.py` (gerçek kökler KORUNUR).
"""

from __future__ import annotations

import hashlib
import os
import subprocess
import time

import pytest
from hotspot_winrt_sahte import PS51, SahteMakine

pytestmark = pytest.mark.skipif(os.name != "nt", reason="Windows yok")

ESKI_242 = "Ab3dEf7hJk9mNp2Q"


@pytest.fixture
def m(tmp_path):
    return SahteMakine(tmp_path)


def test_KRITIK_INCE7_AP_yapilandirmasi_DUSERSE_dosya_ESKI_parolada_kalir_hotspot_eskisiyle_acilir(m):
    m.conf_yaz("PEMF-Gateway", ESKI_242)
    kayit, gunluk, ap = m.kos("yok", ap={"ssid": "PEMF-Gateway", "parola": ESKI_242, "durum": "Off", "hata": True})
    assert "yapilandir" in m.winrt(kayit) and "baslat" in m.winrt(kayit)
    assert m.conf_oku() == {"ssid": "PEMF-Gateway", "pass": ESKI_242}, "AP'ye uygulanamayan parola dosyaya YAZILDI"
    assert ap == {"ssid": "PEMF-Gateway", "parola": ESKI_242, "durum": "On"}
    assert "UYGULANAMADI - eski parola surer" in gunluk and "OKUNUR bicime cevrildi" not in gunluk
    assert ESKI_242 not in gunluk


def test_KRITIK_INCE7_yapilandirma_ve_baslatma_DUSERSE_netsh_ESKI_anahtarla_dosya_DEGISMEZ(m):
    m.conf_yaz("PEMF-Gateway", ESKI_242)
    kayit, gunluk, _ = m.kos(
        "yok",
        ap={"ssid": "PEMF-Gateway", "parola": ESKI_242, "durum": "Off", "hata": True, "baslat_hata": True},
        ortam_ek={"SAHTE_ESKI_PAROLA": ESKI_242},
    )
    assert "netsh-anahtar ESKI" in kayit and "netsh-anahtar YENI" not in kayit, kayit
    assert m.conf_oku() == {"ssid": "PEMF-Gateway", "pass": ESKI_242}
    assert "OKUNUR bicime cevrildi" not in gunluk


def test_KARSIT_INCE7_WinRT_baslatamazsa_netsh_YENI_anahtarla_kurar_ve_DOSYAYA_yazar(m):
    m.conf_yaz("PEMF-Gateway", ESKI_242)
    kayit, gunluk, _ = m.kos(
        "yok",
        ap={"ssid": "PEMF-Gateway", "parola": ESKI_242, "durum": "Off", "baslat_hata": True},
        ortam_ek={"SAHTE_ESKI_PAROLA": ESKI_242},
    )
    assert "netsh-anahtar YENI" in kayit, kayit
    assert m.conf_oku()["pass"] != ESKI_242 and gunluk.count("OKUNUR bicime cevrildi") == 1


def test_KARSIT_INCE7_yapilandirma_BASARILIYSA_dosya_ve_AP_ayni_yeni_parolada(m):
    m.conf_yaz("PEMF-Gateway", ESKI_242)
    _, gunluk, ap = m.kos("yok", ap={"ssid": "PEMF-Gateway", "parola": ESKI_242, "durum": "Off"})
    assert m.conf_oku()["pass"] == ap["parola"] != ESKI_242
    assert gunluk.count("OKUNUR bicime cevrildi") == 1


def _kilit_adi(m: SahteMakine) -> str:
    yol = str(m.pd / "PEMF_System" / "hotspot.json").lower()
    return "Local\\PEMF-Hotspot-" + hashlib.sha256(yol.encode("utf-8")).hexdigest().upper()[:16]


def _tutucu(m: SahteMakine, sure_sn: float, birak: bool = True) -> tuple[subprocess.Popen, object, object]:
    tutuyor, birakti = m.tmp / "tutuyor.txt", m.tmp / "birakti.txt"
    son = (
        f"[System.IO.File]::WriteAllText('{birakti}', [string][DateTime]::UtcNow.Ticks); $k.ReleaseMutex()"
        if birak
        else "exit 0"
    )
    komut = (
        f"$k = New-Object System.Threading.Mutex($false, '{_kilit_adi(m)}'); [void]$k.WaitOne(); "
        f"[System.IO.File]::WriteAllText('{tutuyor}', 'x'); Start-Sleep -Milliseconds {int(sure_sn * 1000)}; {son}"
    )
    p = subprocess.Popen([str(PS51), "-NoProfile", "-NonInteractive", "-Command", komut])
    for _ in range(600):
        if tutuyor.exists():
            break
        time.sleep(0.05)
    assert tutuyor.exists(), "kilit tutucu süreç başlamadı (aparat)"
    return p, tutuyor, birakti


def _an(kayit: list[str]) -> int:
    return int(next(s for s in kayit if s.startswith("an ")).split()[1])


def test_KRITIK_INCE7_kilit_tutulurken_koşu_BEKLER_durum_olcumu_birakmadan_SONRA(m):
    m.conf_yaz("PEMF-Gateway", "kedi-limon-bulut-elma-defne-47")
    p, _, birakti = _tutucu(m, 2.0)
    try:
        kayit, _, _ = m.kos(
            "yok", ap={"ssid": "PEMF-Gateway", "parola": "kedi-limon-bulut-elma-defne-47", "durum": "Off"}
        )
    finally:
        p.wait(timeout=60)
    assert birakti.exists()
    assert _an(kayit) >= int(birakti.read_text()), (
        "koşu kilit BIRAKILMADAN hotspot durumunu ölçtü (bekçi / açılış yarışı)"
    )


def test_KARSIT_INCE7_Kontrol_kipi_kilit_BEKLEMEZ(m):
    p, _, birakti = _tutucu(m, 3.0)
    try:
        kayit, _, _ = m.kos("sahip", kip="Kontrol")
        assert not birakti.exists(), "Kontrol kipi kilidi bekledi"
        assert _an(kayit)
    finally:
        p.wait(timeout=60)


def test_INCE7_TERK_EDILMIS_kilit_alinir_kosu_SURER(m):
    # Tutucu kilidi BIRAKMADAN çıkar, betik o sırada BEKLİYOR (tanıtıcısı açık → çekirdek nesnesi yaşar → terk edilmiş istisnası).
    m.conf_yaz("PEMF-Gateway", "kedi-limon-bulut-elma-defne-47")
    p, _, _ = _tutucu(m, 2.0, birak=False)
    try:
        kayit, gunluk, ap = m.kos(
            "yok", ap={"ssid": "PEMF-Gateway", "parola": "kedi-limon-bulut-elma-defne-47", "durum": "Off"}
        )
    finally:
        p.wait(timeout=60)
    assert "baslat" in m.winrt(kayit) and ap["durum"] == "On", gunluk
    assert "bu kosu atlandi" not in gunluk
