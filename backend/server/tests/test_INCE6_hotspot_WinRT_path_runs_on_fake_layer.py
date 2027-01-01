# -*- coding: utf-8 -*-
"""INC-E-6 (E:G4a erken incelemesi G4a-1, ORTA · R243 E:G4b) — `start_hotspot.ps1` WinRT kolu testte GERÇEKTEN koşar.

Eski tam betik testlerinde sahte `Add-Type` ilk satırda düştüğü için WinRT kolu HİÇ koşmuyordu (yalnız netsh yedeği): açık hotspot kolunda
yönetici yalnız OKUR mu, göçen parola AYNI koşuda AP'ye uygulanır mı, AP zaten doğruysa dokunulmaz mı — ölçülmüyordu (ölçüldü: o kollara
konan 4 mutant eski kapılarda HAYATTA). Sahte katman: `tools/testkit/src/pemf_testkit/hotspot_winrt_fake.py` (gerçek WinRT ASLA yüklenmez; sahte kökler).
"""

from __future__ import annotations

import json
import os
import re

import pytest

from pemf_testkit.hotspot_winrt_fake import PS51, SahteMakine

pytestmark = pytest.mark.skipif(
    os.name != "nt", reason="Windows yok"
)  # PS 5.1 her Windows'ta var (D5: ham eser atlaması YASAK)

ESKI_242 = "Ab3dEf7hJk9mNp2Q"  # 2.4.2 biçimi: 16 karakter, karışmayan harf + rakam
OKUNUR = re.compile(r"^[a-z]{3,8}(-[a-z]{3,8}){4}-[0-9]{2}$")


@pytest.fixture
def m(tmp_path):
    return SahteMakine(tmp_path)


def test_KRITIK_INCE6_kapali_hotspot_242_gocu_AYNI_kosuda_WinRT_ile_UYGULANIR(m):
    m.conf_yaz("PEMF-Gateway", ESKI_242)
    kayit, gunluk, ap = m.kos("yok", ap={"ssid": "PEMF-Gateway", "parola": ESKI_242, "durum": "Off"})
    cagri = m.winrt(kayit)
    assert "yapilandir" in cagri and "baslat" in cagri, (cagri, gunluk[-600:])
    assert cagri.index("yapilandir") < cagri.index("baslat"), "AP başlatıldıktan SONRA yapılandırılıyor"
    yeni = m.conf_oku()["pass"]
    assert OKUNUR.match(yeni), "göç okunur parola üretmedi"
    assert ap == {"ssid": "PEMF-Gateway", "parola": yeni, "durum": "On"}, "göçen parola AP'ye AYNI koşuda uygulanmadı"
    assert not [s for s in kayit if s.startswith("netsh")], "WinRT başarılıyken netsh yedeğine düştü"
    assert yeni not in gunluk and ESKI_242 not in gunluk, "parola günlüğe yazıldı"


def test_KRITIK_INCE6_acik_PEMF_hotspotunda_yonetici_YALNIZ_okur(m):
    m.conf_yaz("PEMF-Gateway", "kedi-limon-bulut-elma-defne-47")
    once = m.conf.read_bytes()
    kayit, _, ap = m.kos("sahip", ap={"ssid": "PEMF-Gateway", "parola": "eski-ap-parolasi", "durum": "On"})
    # DS-09: ad + parola karşılaştırması iki okuma — ikisi de salt okuma.
    assert m.winrt(kayit) == ["create", "oku", "oku"], (
        "açık hotspot kolunda yönetici yalnız OKUMALI (yapılandırma / başlatma YOK)"
    )
    assert ap == {"ssid": "PEMF-Gateway", "parola": "eski-ap-parolasi", "durum": "On"}
    assert m.conf.read_bytes() == once
    # DS-09: ağın parolası dosyadakinden başka → 'başka ağ' kaydı YOK, yalnız parola işareti (ekran çalışmayan parolayı göstermez).
    assert json.loads(m.durum_dosyasi.read_text(encoding="utf-8-sig")) == {"yabanciSsid": None, "parolaUyusmuyor": True}


def test_KRITIK_INCE6_acik_YABANCI_hotspotta_ad_kaydedilir_yonetici_yalniz_okur(m):
    kayit, _, ap = m.kos("sahip", ap={"ssid": "EVIM", "parola": "evin-parolasi", "durum": "On"})
    assert m.winrt(kayit) == ["create", "oku"]
    assert ap["ssid"] == "EVIM" and ap["parola"] == "evin-parolasi"
    assert json.loads(m.durum_dosyasi.read_text(encoding="utf-8-sig")) == {"yabanciSsid": "EVIM"}


def test_KARSIT_INCE6_AP_zaten_dogruysa_YAPILANDIRILMAZ_yalniz_baslatilir(m):
    m.conf_yaz("PEMF-Gateway", "kedi-limon-bulut-elma-defne-47")
    kayit, gunluk, ap = m.kos(
        "yok", ap={"ssid": "PEMF-Gateway", "parola": "kedi-limon-bulut-elma-defne-47", "durum": "Off"}
    )
    cagri = m.winrt(kayit)
    assert "yapilandir" not in cagri and "baslat" in cagri, cagri
    assert "zaten dogru" in gunluk
    assert ap["durum"] == "On"


def test_INCE6_kontrol_kipi_WinRT_yoneticisi_KURMAZ(m):
    kayit, _, _ = m.kos("sahip", kip="Kontrol", ap={"ssid": "PEMF-Gateway", "durum": "On"})
    assert m.winrt(kayit) == []


def test_KRITIK_INCE6_GUVENLIK_sarmalayici_GERCEK_kokte_betigi_KOSTURMAZ(tmp_path):
    """23-12 01:58 olayı: sahte kök verilemeyince betik GERÇEK ProgramData'daki hotspot.json'u göçürdü. Sarmalayıcı gerçek ortak / yerel veri
    klasörünü (bilinen klasör, ortamdan bağımsız) görünce betiği KOŞTURMADAN çıkar. Zararsız: betik yerine işaret yazan boş betik."""

    import subprocess

    from pemf_testkit.hotspot_winrt_fake import SAHTE_CS, SARMAL

    isaret = tmp_path / "KOSTU.txt"
    bos = tmp_path / "bos.ps1"
    bos.write_text(f"Set-Content -LiteralPath '{isaret}' -Value x\n", encoding="utf-8-sig")
    (tmp_path / "s.ps1").write_text(SARMAL, encoding="utf-8-sig")
    (tmp_path / "s.cs").write_text(SAHTE_CS, encoding="utf-8")
    (tmp_path / "ap.json").write_text('{"ssid":"","parola":"","durum":"Off","hata":false}', encoding="utf-8")
    gercek = subprocess.run(
        [str(PS51), "-NoProfile", "-Command", "[Environment]::GetFolderPath('CommonApplicationData')"],
        capture_output=True,
        text=True,
        timeout=60,
        encoding="utf-8",
        errors="replace",
    ).stdout.strip()
    assert gercek, "gerçek ortak veri klasörü okunamadı (aparat)"
    ortam = {k: v for k, v in os.environ.items() if k.upper() not in ("PROGRAMDATA", "LOCALAPPDATA")}
    ortam.update({"PROGRAMDATA": gercek, "LOCALAPPDATA": str(tmp_path / "lad")})
    kayit = tmp_path / "k.txt"
    kayit.write_text("", encoding="utf-8")
    r = subprocess.run(
        [
            str(PS51),
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
            str(tmp_path / "s.ps1"),
            "-Betik",
            str(bos),
            "-Kayit",
            str(kayit),
            "-Durum",
            "yok",
            "-Kip",
            "",
            "-Sahte",
            str(tmp_path / "s.cs"),
            "-Ap",
            str(tmp_path / "ap.json"),
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=120,
        env=ortam,
    )
    assert r.returncode == 98 and "GERCEK KOK" in r.stdout, (r.returncode, r.stdout[-300:], r.stderr[-300:])
    assert not isaret.exists(), "sarmalayıcı GERÇEK kökte betiği koşturdu"


def test_KRITIK_INCE6_GUVENLIK_python_yardimcisi_sahte_koku_TMP_disina_cikarmaz(m):
    with pytest.raises(AssertionError):
        m.kos("yok", ortam_ek={"PROGRAMDATA": r"C:\ProgramData"})
