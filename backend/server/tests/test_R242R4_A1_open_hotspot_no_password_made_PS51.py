# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""R4-A.1 = R4-C.5 (istem 120 R4 bağımsız inceleme, 2.4.2 gerilemesi — yayından önce düzeltildi, Y545): açık hotspot'ta parola ÜRETİLMEZ.

ÖLÇÜLEN (`2532bddb`, gerçek betik, PS 5.1): uygulama AÇIKKEN güncellenince PEMF-Gateway hotspot'u 2.4.1'in ortak parolasıyla açık kalıyor;
2.4.2'nin `start_hotspot.ps1`'i cihaza özel parolayı ÜRETİP hotspot.json'a yazıyor, sonra "Hotspot zaten aktif — atlandı" deyip UYGULAMADAN
çıkıyordu → cihaz ekranı yeni parolayı gösterir, telefon onunla bağlanamaz.
KURAL: hotspot BİZDE açıkken (192.168.137.1, DHCP dışı) parola üretilmez, dosya yazılmaz; hotspot kapandıktan sonraki koşu üretir ve AYNI
koşuda uygular; durum TEK KEZ ölçülür (üretim ile uygulama farklı ölçüme bakamaz). `-Kontrol` / `-Kapat` hiç üretmez. Cihaz ekranı bu arada
nedeni söyler (`/api/gateway/status` `hotspotParolaBekliyor` → panel metni: `GatewayStatusPanel.R242R4_A1…test.tsx`).
GERÇEK: betiğin TAMAMI Windows PowerShell 5.1'de koşar (ürün onu kullanır). SAHTE yalnız ağ / süreç sınırı: `Get-NetIPAddress`, `Add-Type`
(WinRT kolu baştan düşer), `netsh`, `Get-Process` — gölgeler devrede değilse sarmalayıcı 99 ile çıkar; GERÇEK hotspot'a dokunulmaz.
ProgramData / LOCALAPPDATA geçici dizindir.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
from pathlib import Path

import pytest

from pemf_testkit import kok

KOK = kok()
BETIK = KOK / "backend" / "server" / "scripts" / "start_hotspot.ps1"
PS51 = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32" / "WindowsPowerShell" / "v1.0" / "powershell.exe"
ps51_gerek = pytest.mark.skipif(os.name != "nt", reason="Windows yok")

_SARMAL = r"""
param([string]$Betik, [string]$Kayit, [string]$Durumlar, [string]$Kip)
$global:R4Kayit = $Kayit
$global:R4Durumlar = @($Durumlar -split ',')
$global:R4Sira = 0
function global:R4Yaz([string]$m) { [System.IO.File]::AppendAllText($global:R4Kayit, $m + "`n") }
function global:Get-NetIPAddress {
  [CmdletBinding()] param($AddressFamily)
  $d = $global:R4Durumlar[[Math]::Min($global:R4Sira, $global:R4Durumlar.Count - 1)]
  $global:R4Sira++
  R4Yaz "durum-olcumu $d"
  if ($d -eq 'sahip') { return [pscustomobject]@{ IPAddress = '192.168.137.1'; PrefixOrigin = 'Manual'; InterfaceAlias = 'r4' } }
  if ($d -eq 'istemci') { return [pscustomobject]@{ IPAddress = '192.168.137.106'; PrefixOrigin = 'Dhcp'; InterfaceAlias = 'Wi-Fi' } }
}
function global:Add-Type { R4Yaz 'winrt'; throw 'TAKLIT: WinRT yok' }
function global:netsh { R4Yaz ('netsh ' + ($args -join ' ')); $global:LASTEXITCODE = 0; 'taklit' }
function global:Get-Process { }
foreach ($ad in 'Get-NetIPAddress', 'Add-Type', 'netsh', 'Get-Process') {
  if (@(Get-Command $ad)[0].CommandType -ne 'Function') { Write-Output "GOLGE DEVREDE DEGIL: $ad"; exit 99 }
}
$ek = @{}
if ($Kip) { $ek[$Kip] = $true }
& $Betik @ek
Write-Output "PS=$($PSVersionTable.PSVersion.Major).$($PSVersionTable.PSVersion.Minor)"
exit 0
"""


class _Ortam:
    """Bir bilgisayar: kalıcı ProgramData / LOCALAPPDATA + art arda koşular (gerçek açılış sırası)."""

    def __init__(self, tmp: Path):
        self.tmp = tmp
        self.pd, self.lad = tmp / "pd", tmp / "lad"
        self.pd.mkdir()
        self.lad.mkdir()
        self.dosya = self.pd / "PEMF_System" / "hotspot.json"
        self.no = 0

    def kos(self, durumlar: str, kip: str = "") -> tuple[list[str], str, str]:
        """→ (sınır çağrıları, bu koşunun günlüğü, stdout)."""
        self.no += 1
        sarmal, kayit = self.tmp / "sarmal.ps1", self.tmp / f"kayit{self.no}.txt"
        sarmal.write_text(_SARMAL, encoding="utf-8-sig")
        kayit.write_text("", encoding="utf-8")
        gunluk = self.lad / "PEMF_System" / "hotspot.log"
        gunluk.unlink(missing_ok=True)
        # PSModulePath: pwsh 7'den miras kalırsa 5.1 yanlış modülleri yükler → 5.1 kendi varsayılanını kurar
        atla = ("PROGRAMDATA", "LOCALAPPDATA", "PSMODULEPATH", "PEMF_HOTSPOT_PASS", "PEMF_HOTSPOT_SSID")
        ortam = {k: v for k, v in os.environ.items() if k.upper() not in atla}
        ortam.update({"ProgramData": str(self.pd), "LOCALAPPDATA": str(self.lad)})
        govde = [str(BETIK), str(kayit), durumlar, *([kip] if kip else [])]
        r = subprocess.run(
            [str(PS51), "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(sarmal), *govde],
            env=ortam,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=120,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        assert "GOLGE DEVREDE DEGIL" not in r.stdout, f"sınır gölgesi devrede değil — betik KOŞTURULMADI: {r.stdout}"
        assert r.returncode == 0, f"rc={r.returncode}\n{r.stdout}\n{r.stderr}"
        cagri = [s for s in kayit.read_text(encoding="utf-8").splitlines() if s]
        return cagri, gunluk.read_text(encoding="utf-8-sig") if gunluk.is_file() else "", r.stdout

    def parola(self) -> str | None:
        """Kayıtlı parola (iki dosya yolu); hiçbiri yoksa None."""
        for d in (self.dosya, self.lad / "PEMF_System" / "hotspot.json"):
            if d.is_file():
                return json.loads(d.read_text(encoding="utf-8-sig"))["pass"]
        return None


@pytest.fixture
def pc(tmp_path):
    return _Ortam(tmp_path)


def _uygulanan(cagri: list[str]) -> list[str]:
    """netsh kolunda AP'ye verilen parolalar (WinRT taklidi düştüğü için uygulama yolu budur)."""
    return [m.group(1) for s in cagri if (m := re.search(r"set hostednetwork .*key=(.*)$", s))]


@ps51_gerek
def test_KRITIK_hotspot_BIZDE_acikken_parola_URETILMEZ_dosya_YAZILMAZ_ag_DEGISMEZ(pc):
    cagri, gunluk, cikti = pc.kos("sahip")
    assert "PS=5.1" in cikti or cikti.strip() == "", cikti  # `exit 0` sarmalayıcıyı da bitirebilir
    assert pc.parola() is None, "açık hotspot'a UYGULANMAYACAK parola üretildi: ekran çalışmayan parolayı gösterir"
    # R4b-F.1 (a): açık AP'nin ADI yalnız okunur (WinRT yöneticisi — burada sahte sınırda düşer); netsh / yapılandırma YOK.
    assert cagri == ["durum-olcumu sahip", "winrt"], cagri
    assert "zaten aktif" in gunluk and "URETILMEDI" in gunluk and "URETILDI ve" not in gunluk, gunluk


@ps51_gerek
def test_KRITIK_guncelleme_sirasi_acik_KAPANIR_sonraki_kosu_uretir_ve_AYNI_kosuda_UYGULAR(pc):
    pc.kos("sahip")  # güncellemeden hemen sonra: eski parolayla açık
    pc.kos("sahip", "BekciKipi")  # zamanlanmış görev (3 dk) — backend yok sayılır, dokunmaz
    assert pc.parola() is None
    cagri, gunluk, _ = pc.kos("yok")  # PEMF kapanıp açıldı / Windows boşta kapattı
    p = pc.parola()
    # SHP-4: okunur biçim (5 kelime + 2 rakam)
    assert p and re.fullmatch(r"[a-z]{3,8}(-[a-z]{3,8}){4}-[0-9]{2}", p), "hotspot kapandıktan sonra parola ÜRETİLMEDİ"
    assert _uygulanan(cagri) == [p], f"üretilen parola AYNI koşuda uygulanmadı: {cagri}"
    assert "URETILDI ve kaydedildi" in gunluk and p not in gunluk
    once = pc.dosya.read_bytes()
    cagri, gunluk, _ = pc.kos("sahip")  # artık yeni parolayla açık
    assert pc.dosya.read_bytes() == once and cagri == [
        "durum-olcumu sahip",
        "winrt",
    ]  # R4b-F.1 (a): yalnız ad okuma denemesi
    assert "parola kaynagi=dosya" in gunluk and "URETILMEDI" not in gunluk, gunluk


@ps51_gerek
@pytest.mark.parametrize("sira", ["sahip,yok", "yok,sahip"])
def test_KRITIK_durum_TEK_KEZ_olculur_araya_giren_degisiklik_BOS_parola_uygulatmaz(pc, sira):
    """İki ölçüm olsaydı: 'sahip → üretme' + 'yok → uygula' = AP'ye BOŞ parola; 'yok → üret' + 'sahip → atla' = ekranda çalışmayan parola."""
    cagri, _, _ = pc.kos(sira)
    assert len([s for s in cagri if s.startswith("durum-olcumu")]) == 1, cagri
    assert _uygulanan(cagri) == ([pc.parola()] if sira.startswith("yok") else []), cagri


@ps51_gerek
def test_baska_PEMF_Gatewaye_ISTEMCI_iken_uretilir_ve_kendi_hotspotuna_UYGULANIR(pc):
    cagri, gunluk, _ = pc.kos("istemci")
    assert pc.parola() and _uygulanan(cagri) == [pc.parola()], cagri
    assert "ISTEMCI" in gunluk and any("connectionmode=manual" in s for s in cagri)


@ps51_gerek
@pytest.mark.parametrize("durum", ["sahip", "yok", "istemci"])
def test_KONTROL_yalniz_durumu_soyler_parola_URETMEZ_aga_DOKUNMAZ(pc, durum):
    cagri, gunluk, cikti = pc.kos(durum, "Kontrol")
    assert f"DURUM={durum}" in cikti and pc.parola() is None
    assert cagri == [f"durum-olcumu {durum}"] and "URETILDI ve" not in gunluk


@ps51_gerek
@pytest.mark.parametrize("durum", ["sahip", "yok"])
def test_KAPAT_parola_URETMEZ_durum_OLCMEZ_dogrudan_kapatir(pc, durum):
    cagri, _, _ = pc.kos(durum, "Kapat")
    assert pc.parola() is None
    assert cagri == ["winrt", "netsh wlan stop hostednetwork"], cagri


# ── cihaz ekranı (uç) ──────────────────────────────────────────────────────────────────────────────────────────────────────
@pytest.fixture
def uc(monkeypatch, tmp_path):
    from types import SimpleNamespace

    import pemf_backend.security.auth as auth
    from fastapi.testclient import TestClient
    from pemf_backend.api import api_server, system_router

    monkeypatch.setattr(auth, "_require", True)
    for ad in (
        "PEMF_HOTSPOT",
        "PEMF_HOTSPOT_PASS",
        "PEMF_HOTSPOT_SSID",
    ):  # R4b-F.1: koşucu (ci-esi) PEMF_HOTSPOT=0 verir → (b) kolu
        monkeypatch.delenv(ad, raising=False)
    dosya = tmp_path / "hotspot.json"
    monkeypatch.setattr(system_router, "_hotspot_dosyalari", lambda: [dosya])
    ag = {"hotspot_active": True, "internet_connected": True}
    monkeypatch.setattr(
        api_server.state, "core", SimpleNamespace(get_service_status=lambda: {"network": ag}), raising=False
    )

    def durum(adres, **k):
        return TestClient(api_server.app, client=adres).get("/api/gateway/status", **k).json()

    return SimpleNamespace(durum=durum, dosya=dosya, ag=ag)


def test_KRITIK_uc_hotspot_acik_parola_YOK_iken_BEKLIYOR_parola_gelince_KALKAR(uc):
    yerel = ("127.0.0.1", 52811)
    d = uc.durum(yerel)
    assert d["hotspotActive"] is True and d["hotspotParola"] is None and d["hotspotParolaBekliyor"] is True
    uc.dosya.write_text(json.dumps({"ssid": "PEMF-Gateway", "pass": "Kx7mQ2vR9tLp4Wn8"}), encoding="utf-8")
    d = uc.durum(yerel)
    assert d["hotspotParola"] == "Kx7mQ2vR9tLp4Wn8" and d["hotspotParolaBekliyor"] is False


def test_uc_hotspot_KAPALIYKEN_ve_LAN_istemcisine_BEKLIYOR_denmez(uc):
    from pemf_backend.security import pairing as eslesme

    anahtar, _ = eslesme.eslestir("t")
    lan = uc.durum(("192.168.137.70", 52812), headers={"X-API-Key": anahtar})
    assert lan["hotspotActive"] is True and lan["hotspotParolaBekliyor"] is False
    uc.ag["hotspot_active"] = False
    assert uc.durum(("127.0.0.1", 52813))["hotspotParolaBekliyor"] is False
