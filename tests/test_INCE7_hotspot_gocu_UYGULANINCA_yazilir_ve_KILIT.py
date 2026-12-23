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
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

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


# ── INC-E-15 (E:G4b erken incelemesi E-G4b-3 · Y619 · R243 E:G4b2): kilit testleri EL SIKIŞMALI ─────────────────────────────────────────
# ESKİ: tutucu kilidi SABİT 2 / 3 sn tutuyordu; ölçülen koşu soğuk PS 5.1 + sahte WinRT derlemesi (Add-Type) ile 1,5–3 sn'de kilide varıyordu →
# yükte koşu kilide BIRAKILDIKTAN sonra varınca kilit kodu silinse de KRİTİK test yeşil, terk kolu hiç koşmadan TERK testi yeşil, Kontrol testi
# (3 sn'de bitmezse) doğru kodda KIRMIZI. YENİ: tutucu kilidi `birak_iste` dosyası gelene dek tutar; sahte katman betiğin mutex'i KURDUĞU anı
# (WaitOne'dan hemen önce) işaret dosyasına yazar (`SAHTE_KILIT_ISARETI`); test bıraktırmayı ancak işaretten SONRA yapar. Ölçüt süre değil SIRA.
_PAROLA = "kedi-limon-bulut-elma-defne-47"
_AP = {"ssid": "PEMF-Gateway", "parola": _PAROLA, "durum": "Off"}


def _tutucu(m: SahteMakine, birak: bool = True) -> tuple[subprocess.Popen, Path, Path]:
    """Kilidi alır, `birak_iste` gelene dek TUTAR (süre yok; güvenlik tavanı 120 sn), sonra bırakır ya da BIRAKMADAN çıkar (terk)."""
    tutuyor, birak_iste, birakti = m.tmp / "tutuyor.txt", m.tmp / "birak_iste.txt", m.tmp / "birakti.txt"
    son = (
        f"[System.IO.File]::WriteAllText('{birakti}', [string][DateTime]::UtcNow.Ticks); $k.ReleaseMutex()"
        if birak
        else "exit 0"
    )
    komut = (
        f"$k = New-Object System.Threading.Mutex($false, '{_kilit_adi(m)}'); [void]$k.WaitOne(); "
        f"[System.IO.File]::WriteAllText('{tutuyor}', 'x'); $n = 0; "
        f"while (-not (Test-Path -LiteralPath '{birak_iste}') -and $n -lt 6000) {{ [System.Threading.Thread]::Sleep(20); $n++ }}; {son}"
    )
    p = subprocess.Popen([str(PS51), "-NoProfile", "-NonInteractive", "-Command", komut])
    assert _bekle(tutuyor.exists, 60), "kilit tutucu süreç başlamadı (aparat)"
    return p, birak_iste, birakti


def _bekle(kosul, sn: float = 240.0) -> bool:
    son = time.monotonic() + sn
    while time.monotonic() < son:
        if kosul():
            return True
        time.sleep(0.02)
    return bool(kosul())


def _an(kayit: list[str]) -> int:
    return int(next(s for s in kayit if s.startswith("an ")).split()[1])


def _kos_arkada(ex: ThreadPoolExecutor, m: SahteMakine, isaret: Path, *a, **k):
    return ex.submit(m.kos, *a, ortam_ek={"SAHTE_KILIT_ISARETI": str(isaret)}, **k)


def test_KRITIK_INCE7_kilit_tutulurken_koşu_BEKLER_durum_olcumu_birakmadan_SONRA(m):
    m.conf_yaz("PEMF-Gateway", _PAROLA)
    isaret = m.tmp / "kilit_isareti.txt"
    p, birak_iste, birakti = _tutucu(m)
    try:
        with ThreadPoolExecutor(1) as ex:
            f = _kos_arkada(ex, m, isaret, "yok", ap=_AP)
            try:
                assert _bekle(lambda: isaret.exists() or f.done()), "koşu ne kilide vardı ne bitti (aparat)"
                assert isaret.exists(), "koşu kilidi HİÇ kurmadı — bekçi / açılış yarışı korumasız"
                # El sıkışma: koşu kilide VARDI; tutucu hâlâ tutuyor → koşu İLERLEMEMELİ (durum ölçümü yok, bitmedi).
                time.sleep(0.5)
                kayit_yolu = m.tmp / f"winrt_kayit{m.no}.txt"
                assert "durum-olcumu" not in kayit_yolu.read_text(encoding="utf-8"), (
                    "koşu kilit TUTULURKEN durumu ölçtü (beklemedi)"
                )
                assert not f.done(), "koşu kilit TUTULURKEN bitti (beklemedi)"
            finally:
                birak_iste.write_text("x", encoding="utf-8")
            kayit, _, _ = f.result(timeout=240)
    finally:
        birak_iste.write_text("x", encoding="utf-8")
        p.wait(timeout=60)
    assert birakti.exists()
    assert _an(kayit) >= int(birakti.read_text()), (
        "koşu kilit BIRAKILMADAN hotspot durumunu ölçtü (bekçi / açılış yarışı)"
    )


def test_KARSIT_INCE7_Kontrol_kipi_kilit_BEKLEMEZ(m):
    # Tutucu kilidi koşu boyunca TUTAR (süre yok): Kontrol kilidi kurmadan biter; durum ölçümü tutucu bırakmadan ÖNCE (sıra, süre değil).
    isaret = m.tmp / "kilit_isareti.txt"
    p, birak_iste, birakti = _tutucu(m)
    try:
        with ThreadPoolExecutor(1) as ex:
            f = _kos_arkada(ex, m, isaret, "sahip", kip="Kontrol")
            try:
                assert _bekle(lambda: f.done() or isaret.exists()), "Kontrol koşusu bitmedi (aparat)"
                kilide_vardi = isaret.exists()
            finally:
                birak_iste.write_text("x", encoding="utf-8")  # kilide vardıysa da koşu bitsin (hızlı KIRMIZI)
            kayit, _, _ = f.result(timeout=240)
    finally:
        birak_iste.write_text("x", encoding="utf-8")
        p.wait(timeout=60)
    assert not kilide_vardi, "Kontrol kipi hotspot kilidini kurdu / bekledi"
    assert birakti.exists() and _an(kayit) < int(birakti.read_text()), "Kontrol kipi tutucu bırakana dek bekledi"


def test_INCE7_TERK_EDILMIS_kilit_alinir_kosu_SURER(m):
    # El sıkışma: koşu mutex'i KURDU (tanıtıcısı açık → çekirdek nesnesi yaşar); ANCAK SONRA tutucu kilidi BIRAKMADAN çıkar → koşunun
    # WaitOne'ı (beklerken ya da hemen ardından) terk edilmiş istisnası alır — kol her koşuda GERÇEKTEN koşar (eskiden yükte koşmuyordu).
    m.conf_yaz("PEMF-Gateway", _PAROLA)
    isaret = m.tmp / "kilit_isareti.txt"
    p, birak_iste, _ = _tutucu(m, birak=False)
    try:
        with ThreadPoolExecutor(1) as ex:
            f = _kos_arkada(ex, m, isaret, "yok", ap=_AP)
            try:
                assert _bekle(lambda: isaret.exists() or f.done()), "koşu ne kilide vardı ne bitti (aparat)"
                assert isaret.exists(), "koşu kilidi HİÇ kurmadı"
            finally:
                birak_iste.write_text("x", encoding="utf-8")
            p.wait(timeout=60)
            kayit, gunluk, ap = f.result(timeout=240)
    finally:
        birak_iste.write_text("x", encoding="utf-8")
        p.wait(timeout=60)
    assert "kilit-kuruldu" in " ".join(kayit)
    assert "baslat" in m.winrt(kayit) and ap["durum"] == "On", gunluk
    assert "bu kosu atlandi" not in gunluk
