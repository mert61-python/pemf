# -*- coding: utf-8 -*-
"""INC-E-6 (E:G4a erken incelemesi G4a-1, ORTA — R243 E:G4b): `backend/server/scripts/start_hotspot.ps1`'in WinRT KOLUNU testte KOŞTURAN sahte katman.

SORUN: tam betik testleri `Add-Type`'ı (güvenlik için) ilk satırda FIRLATAN bir gölgeyle koşuyordu — PS 5.1'de sonraki
`[…, ContentType = WindowsRuntime]` satırı GERÇEK WinRT'yi yükler, `CreateFromConnectionProfile` makinenin GERÇEK hotspot yöneticisini
döndürürdü. Sonuç: `Get-PemfHotspotYoneticisi` gövdesi, açık hotspot kolunun salt-okuma çağrıları, göç sonrası `ConfigureAccessPointAsync`
ve `StartTetheringAsync` HİÇ koşmuyordu (yalnız netsh yedeği) — o kollardaki bir hata (ör. açık kolda başlatma) testleri geçerdi.
ÇÖZÜM (ürün kodu DEĞİŞMEZ): betiğin GEÇİCİ kopyasında 6 WinRT tür niteleyicisi (`, Windows.Networking.*, ContentType = WindowsRuntime`) ve iki
bekleme işlevi (`AwaitResult` / `AwaitAction`) çıkarılır (sayılar ölçülür — betik değişince kapı KIRMIZI). Niteleyicisiz tür adı gerçek WinRT'yi
YÜKLEMEZ; aynı tam adla C# SAHTE türler (`Add-Type -TypeDefinition`) yüklenir: ağ profili, tethering yöneticisi (çağrıları kayda yazar; durum
statik alanlardan), AP yapılandırması, bant, işlem sonucu. Sonra `Add-Type` kayıt tutan BOŞ bir işlevle gölgelenir, `AwaitAction` /
`AwaitResult` / `Start-Sleep` / `netsh` / `Get-NetIPAddress` / `Get-Process` gölgeleri kurulur. Sahte yüklenmediyse sarmalayıcı `exit 99`.
GERÇEK ProgramData / LOCALAPPDATA'ya DOKUNULMAZ (ortam sahte köklere çevrilir); gerçek hotspot yöneticisi ASLA kurulmaz.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import tempfile
from pathlib import Path

from pemf_testkit import kok

KOK = kok()
PS1 = KOK / "backend" / "server" / "scripts" / "start_hotspot.ps1"
PS51 = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32" / "WindowsPowerShell" / "v1.0" / "powershell.exe"
NITELEYICI = re.compile(r", Windows\.Networking\.(?:NetworkOperators|Connectivity), ContentType = WindowsRuntime")
BEKLEME_ISLEVI = re.compile(r"^\s*function Await(?:Result|Action)\(.*$", re.M)
# Koşucunun / CI eşinin bu değişkenleri betiği başka kola sokar (PEMF_HOTSPOT=0 bekçiyi durdurur, ortam parolası dosyayı atlar).
ORTAM_ATLA = {
    "PEMF_HOTSPOT",
    "PEMF_HOTSPOT_SSID",
    "PEMF_HOTSPOT_PASS",
    "PROGRAMDATA",
    "LOCALAPPDATA",
    "ALLUSERSPROFILE",
}

SAHTE_CS = r"""
using System;
using System.IO;
namespace Windows.Networking.Connectivity {
  public class ConnectionProfile { }
  public static class NetworkInformation {
    // INC-E-16: SAHTE_PROFIL_YOK=1 → ağ profili yok (betik WinRT'yi denemeden netsh'e düşer).
    static bool ProfilYok() { return Environment.GetEnvironmentVariable("SAHTE_PROFIL_YOK") == "1"; }
    public static ConnectionProfile GetInternetConnectionProfile() { return ProfilYok() ? null : new ConnectionProfile(); }
    public static ConnectionProfile[] GetConnectionProfiles() { return ProfilYok() ? new ConnectionProfile[0] : new ConnectionProfile[] { new ConnectionProfile() }; }
  }
}
namespace Windows.Networking.NetworkOperators {
  public enum TetheringWiFiBand { Auto = 0, TwoPointFourGigahertz = 1, FiveGigahertz = 2 }
  public enum TetheringOperationalState { Unknown = 0, On = 1, Off = 2, InTransition = 3 }
  public enum TetheringOperationStatus { Success = 0, Unknown = 1 }
  public class NetworkOperatorTetheringAccessPointConfiguration {
    public string Ssid { get; set; }
    public string Passphrase { get; set; }
    public TetheringWiFiBand Band { get; set; }
  }
  public class NetworkOperatorTetheringOperationResult {
    public TetheringOperationStatus Status { get; set; }
    public string AdditionalErrorMessage { get; set; }
  }
  public class NetworkOperatorTetheringManager {
    public static bool SAHTE = true;
    public static string KayitYolu = "";
    public static string ApSsid = "";
    public static string ApParola = "";
    public static TetheringWiFiBand ApBant = TetheringWiFiBand.TwoPointFourGigahertz;
    public static TetheringOperationalState Durum = TetheringOperationalState.Off;
    public static bool YapilandirmaHatasi = false;
    public static bool BaslatmaHatasi = false;
    // DS-09: süresi içinde bitmeyen WinRT işlemi. SAHTE_YAPILANDIR_ASILI = uygulandi (iş arkada bitti) | gec (AP açılırken uygulanır) |
    // uygulanmadi · SAHTE_BASLAT_ASILI = ilk N başlatma çağrısı bitmez · SAHTE_BASLAT_GEC = 1 → bitmeyen çağrı ağı yine de açar.
    public const string ASILI = "ASILI";
    static string GecSsid = null, GecParola = null;
    static int BaslatSayisi = 0;
    static string Ortam(string ad) { return Environment.GetEnvironmentVariable(ad) ?? ""; }
    static void GecUygula() { if (GecSsid != null) { ApSsid = GecSsid; ApParola = GecParola; GecSsid = null; } }
    public static void Yaz(string m) { File.AppendAllText(KayitYolu, "winrt " + m + "\n"); }
    public static void Kur(string kayit, string ssid, string parola, string durum, bool hata, bool baslatHata) {
      KayitYolu = kayit; ApSsid = ssid; ApParola = parola; YapilandirmaHatasi = hata; BaslatmaHatasi = baslatHata;
      Durum = (TetheringOperationalState)Enum.Parse(typeof(TetheringOperationalState), durum);
    }
    public static NetworkOperatorTetheringManager CreateFromConnectionProfile(object profil) { Yaz("create"); return new NetworkOperatorTetheringManager(); }
    public TetheringOperationalState TetheringOperationalState { get { return Durum; } }
    public NetworkOperatorTetheringAccessPointConfiguration GetCurrentAccessPointConfiguration() {
      Yaz("oku");
      return new NetworkOperatorTetheringAccessPointConfiguration { Ssid = ApSsid, Passphrase = ApParola, Band = ApBant };
    }
    public object ConfigureAccessPointAsync(NetworkOperatorTetheringAccessPointConfiguration c) {
      Yaz("yapilandir");
      if (YapilandirmaHatasi) { throw new InvalidOperationException("SAHTE: AP yapilandirmasi uygulanamadi"); }
      string asili = Ortam("SAHTE_YAPILANDIR_ASILI");
      if (asili == "uygulanmadi") { return ASILI; }
      if (asili == "gec") { GecSsid = c.Ssid; GecParola = c.Passphrase; return ASILI; }
      if (asili == "uygulandi") { ApSsid = c.Ssid; ApParola = c.Passphrase; return ASILI; }
      ApSsid = c.Ssid; ApParola = c.Passphrase; ApBant = c.Band;
      return null;
    }
    public object StartTetheringAsync() {
      Yaz("baslat"); BaslatSayisi++;
      string kapanis = Ortam("SAHTE_BASLATINCA_BACKEND_KAPANIR");
      if (kapanis != "") { File.Delete(kapanis); }
      int asili; int.TryParse(Ortam("SAHTE_BASLAT_ASILI"), out asili);
      if (BaslatSayisi <= asili) {
        if (Ortam("SAHTE_BASLAT_GEC") == "1") { GecUygula(); Durum = TetheringOperationalState.On; }
        return ASILI;
      }
      if (BaslatmaHatasi) { return new NetworkOperatorTetheringOperationResult { Status = TetheringOperationStatus.Unknown, AdditionalErrorMessage = "sahte" }; }
      GecUygula(); Durum = TetheringOperationalState.On;
      return new NetworkOperatorTetheringOperationResult { Status = TetheringOperationStatus.Success, AdditionalErrorMessage = "" };
    }
    public NetworkOperatorTetheringOperationResult StopTetheringAsync() {
      Yaz("durdur"); Durum = TetheringOperationalState.Off;
      return new NetworkOperatorTetheringOperationResult { Status = TetheringOperationStatus.Success, AdditionalErrorMessage = "" };
    }
  }
}
"""

SARMAL = r"""
param([string]$Betik, [string]$Kayit, [string]$Durum, [string]$Kip, [string]$Sahte, [string]$Ap)
# GÜVENLİK (R243 E:G4b olayı 23-12 01:58): Windows'ta ortam anahtarı büyük / küçük harfe duyarsız — sahte kök verilemezse betik GERÇEK
# ProgramData'daki hotspot.json'u okur / göçürürdü. Gerçek ortak veri klasörü (bilinen klasör; ortamdan bağımsız) görülürse KOŞMA.
$gercekOrtak = [Environment]::GetFolderPath('CommonApplicationData')
$gercekYerel = [Environment]::GetFolderPath('LocalApplicationData')
if (-not $env:ProgramData -or -not $env:LOCALAPPDATA -or $env:ProgramData.TrimEnd('\') -ieq $gercekOrtak.TrimEnd('\') -or $env:LOCALAPPDATA.TrimEnd('\') -ieq $gercekYerel.TrimEnd('\')) {
  Write-Output "GERCEK KOK — KOSULMADI (ProgramData=$env:ProgramData)"; exit 98
}
$global:FKayit = $Kayit
function global:FYaz([string]$m) { [System.IO.File]::AppendAllText($global:FKayit, $m + "`n") }
Add-Type -AssemblyName System.Runtime.WindowsRuntime
Add-Type -TypeDefinition ([System.IO.File]::ReadAllText($Sahte))
$y = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager]
if (-not $y::SAHTE) { Write-Output 'SAHTE YUKLENMEDI'; exit 99 }
$apIlk = [System.IO.File]::ReadAllText($Ap) | ConvertFrom-Json  # ($ap DEĞİL: PS değişkenleri harf duyarsız — [string]$Ap parametresine yazılırdı)
$y::Kur($Kayit, [string]$apIlk.ssid, [string]$apIlk.parola, [string]$apIlk.durum, [bool]$apIlk.hata, [bool]$apIlk.baslat_hata)
function global:Add-Type { FYaz 'winrt-yukle' }
# DS-09: bitmeyen işlem betiğin KENDİ `Wait-PemfGorev`inde beklenir (hiç bitmeyen .NET görevi) → üst sınır ve toplam süre gerçekten işler.
$global:FBitmeyen = (New-Object 'System.Threading.Tasks.TaskCompletionSource[bool]').Task
function global:AwaitAction($t) { if ('ASILI' -eq $t) { FYaz 'asili-bekleme'; Wait-PemfGorev $global:FBitmeyen } }
function global:AwaitResult($t, $rt) { if ('ASILI' -eq $t) { FYaz 'asili-bekleme'; Wait-PemfGorev $global:FBitmeyen }; $t }
function global:Start-Sleep { }
function global:Get-NetIPAddress {
  [CmdletBinding()] param($AddressFamily)
  FYaz "durum-olcumu $Durum"
  FYaz ("an " + [DateTime]::UtcNow.Ticks)  # INC-E-7 kilit sırası kanıtı (durum ölçümü kilitten SONRA)
  if ($Durum -eq 'sahip') { return [pscustomobject]@{ IPAddress = '192.168.137.1'; PrefixOrigin = 'Manual'; InterfaceAlias = 'f1' } }
}
function global:netsh {
  $a = ($args -join ' ')
  if ($env:SAHTE_ESKI_PAROLA -and $a.Contains('key=' + $env:SAHTE_ESKI_PAROLA)) { FYaz 'netsh-anahtar ESKI' } elseif ($a -match 'key=') { FYaz 'netsh-anahtar YENI' }
  FYaz ('netsh ' + ($a -replace 'key=\S+', 'key=<P>'))
  # INC-E-16: SAHTE_NETSH_DUSER=set|start → o netsh adımı çıkış 1 (sürücü barındırılan ağı desteklemiyor); öteki adımlar 0.
  $dus = ($env:SAHTE_NETSH_DUSER -eq 'set' -and $a -match '^wlan set hostednetwork') -or ($env:SAHTE_NETSH_DUSER -eq 'start' -and $a -match '^wlan start hostednetwork')
  $global:LASTEXITCODE = $(if ($dus) { 1 } else { 0 })
  $(if ($dus) { 'The hosted network couldn''t be started.' } else { 'taklit' })
}
# DS-09: SAHTE_BACKEND_DOSYASI verilirse backend o dosya DURDUKÇA çalışıyor sayılır (koşu sürerken PEMF'in kapanması).
function global:Get-Process { [CmdletBinding()] param($Name) if ($(if ($env:SAHTE_BACKEND_DOSYASI) { [System.IO.File]::Exists($env:SAHTE_BACKEND_DOSYASI) } else { $env:SAHTE_BACKEND -eq '1' })) { [pscustomobject]@{ Name = 'PEMF_Backend' } } }
# INC-E-8: PEMF_HOTSPOT kayıt defteri okuması gölgede (GERÇEK kayıt defteri teste sızmaz); SAHTE_KAYIT_PEMF_HOTSPOT verilirse o değer.
function global:Get-ItemProperty {
  [CmdletBinding()] param([Parameter(ValueFromRemainingArguments=$true)]$Rest)
  FYaz 'kayit-defteri'
  if ($null -ne $env:SAHTE_KAYIT_PEMF_HOTSPOT) { return [pscustomobject]@{ PEMF_HOTSPOT = $env:SAHTE_KAYIT_PEMF_HOTSPOT } }
  throw 'GOLGE: deger yok'
}
# INC-E-15 (E:G4b erken incelemesi E-G4b-3): kilit EL SIKIŞMASI — betik adlandırılmış mutex'i KURDUĞU an (WaitOne'dan hemen önce) işaret
# dosyası yazılır; test tutucuyu ancak bunu gördükten sonra bıraktırır (sabit süre penceresi YOK). Yalnız işaret istenince gölgelenir; nesne
# aynen döner (`,$o`: boş liste / dizi boru hattında açılmasın).
$golgeler = @('Get-NetIPAddress', 'Add-Type', 'netsh', 'Get-Process', 'AwaitAction', 'AwaitResult', 'Get-ItemProperty')
if ($env:SAHTE_KILIT_ISARETI) {
  function global:New-Object {
    $o = Microsoft.PowerShell.Utility\New-Object @args
    if ($o -is [System.Threading.Mutex]) {
      FYaz ('kilit-kuruldu ' + [DateTime]::UtcNow.Ticks)
      [System.IO.File]::WriteAllText($env:SAHTE_KILIT_ISARETI, [string][DateTime]::UtcNow.Ticks)
    }
    return ,$o
  }
  $golgeler += 'New-Object'
}
foreach ($ad in $golgeler) {
  if (@(Get-Command $ad)[0].CommandType -ne 'Function') { Write-Output "GOLGE DEVREDE DEGIL: $ad"; exit 99 }
}
$ek = @{}
if ($Kip) { $ek[$Kip] = $true }
$global:LASTEXITCODE = 0
& $Betik @ek
[System.IO.File]::WriteAllText($Kayit + '.cikis.txt', [string]$LASTEXITCODE)  # Y782: betiğin kendi çıkış kodu (`SahteMakine.cikis`)
$son = [ordered]@{ ssid = $y::ApSsid; parola = $y::ApParola; durum = "$($y::Durum)" }
[System.IO.File]::WriteAllText($Kayit + '.ap.json', ($son | ConvertTo-Json -Compress))
exit 0
"""


def sahte_betik(hedef: Path, kaynak: str | None = None) -> Path:
    """Betiğin WinRT niteleyicisiz + bekleme işlevsiz GEÇİCİ kopyası (sayılar ölçülür: betik değişirse kapı kırmızı)."""
    metin = (
        kaynak if kaynak is not None else PS1.read_text(encoding="utf-8-sig")
    )  # betiğin kendi BOM'u — çift BOM PS 5.1'de ilk satırı bozar
    n_nit = len(NITELEYICI.findall(metin))
    n_bek = len(BEKLEME_ISLEVI.findall(metin))
    assert n_nit == 6, f"WinRT tür niteleyicisi sayısı değişti ({n_nit} ≠ 6) — sahte katmanı güncelleyin"
    assert n_bek == 2, f"AwaitResult / AwaitAction tanımı sayısı değişti ({n_bek} ≠ 2)"
    metin = BEKLEME_ISLEVI.sub("", NITELEYICI.sub("", metin))
    hedef.write_text(metin, encoding="utf-8-sig")
    return hedef


def _derleyici_gecicisi() -> dict[str, str]:
    """PS 5.1 `Add-Type` sahteyi TEMP'te derler ve derleyiciye yolu makinenin kod sayfasıyla verir; kullanıcı adı o sayfaya sığmıyorsa (İngilizce
    Windows'ta «Işık») sahte yüklenmez. O hâlde ortak kullanıcı klasörü (`C:\\Windows\\Temp`te derleyici kaynağı okuyamıyor). Ürün betikleri C# derlemez."""
    try:
        tempfile.gettempdir().encode("mbcs", "strict")
        return {}
    except UnicodeEncodeError:
        klasor = os.environ.get("PUBLIC", r"C:\Users\Public")
        return {"TEMP": klasor, "TMP": klasor}


class SahteMakine:
    """Sahte ProgramData / LOCALAPPDATA kökleri + sahte WinRT; `kos` betiği PS 5.1'de tam koşturur."""

    def __init__(self, tmp: Path):
        self.tmp = tmp
        self.pd, self.lad = tmp / "pd", tmp / "lad"
        self.conf = self.pd / "PEMF_System" / "hotspot.json"
        self.durum_dosyasi = self.pd / "PEMF_System" / "hotspot_durum.json"
        self.gunluk_yolu = self.lad / "PEMF_System" / "hotspot.log"
        self.no = 0
        self.cikis: int | None = None  # son koşuda betiğin çıkış kodu
        self.betik = sahte_betik(tmp / "start_hotspot_sahte.ps1")
        (tmp / "sahte_winrt.cs").write_text(SAHTE_CS, encoding="utf-8")
        (tmp / "sarmal_winrt.ps1").write_text(SARMAL, encoding="utf-8-sig")

    def sureleri_kisalt(self, **ms: int) -> None:
        """DS-09: betiğin GEÇİCİ kopyasında `$<ad> = <sayı>` süre sabitleri (ör. ToplamButceMs=1500); ad bulunamazsa düşer."""
        metin = self.betik.read_text(encoding="utf-8-sig")
        for ad, deger in ms.items():
            metin, n = re.subn(rf"(?m)^(\$(?:script:)?{ad}\s*=\s*)\d+", rf"\g<1>{deger}", metin)
            assert n == 1, f"${ad} süre sabiti betikte bulunamadı ({n})"
        self.betik.write_text(metin, encoding="utf-8-sig")

    def kos(
        self,
        durum: str = "yok",
        kip: str = "",
        ap: dict | None = None,
        backend: bool = True,
        ortam_ek: dict | None = None,
        zaman_asimi: int = 180,
    ) -> tuple[list[str], str, dict]:
        """(kayıt satırları, hotspot.log, son AP durumu). `ap`: {ssid, parola, durum: On|Off, hata: bool}."""
        self.no += 1
        kayit = self.tmp / f"winrt_kayit{self.no}.txt"
        kayit.write_text("", encoding="utf-8")
        ap_yolu = self.tmp / f"ap{self.no}.json"
        ap_yolu.write_text(
            json.dumps({"ssid": "", "parola": "", "durum": "Off", "hata": False, "baslat_hata": False, **(ap or {})}),
            encoding="utf-8",
        )
        self.gunluk_yolu.unlink(missing_ok=True)
        ortam = {k: v for k, v in os.environ.items() if k.upper() not in ORTAM_ATLA}
        # Anahtarlar os.environ'la AYNI (büyük harf) yazımda — Windows ortam bloğunda "ProgramData" + "PROGRAMDATA" ikilisi gerçek değeri
        # kazandırıyordu (R243 E:G4b olayı). Sahte kökler tmp altında olmalı (aksi hâlde koşma).
        ortam.update(
            {"PROGRAMDATA": str(self.pd), "LOCALAPPDATA": str(self.lad), "SAHTE_BACKEND": "1" if backend else "0"}
        )
        ortam.update(_derleyici_gecicisi())
        ortam.update(ortam_ek or {})
        for anahtar in ("PROGRAMDATA", "LOCALAPPDATA"):
            assert Path(ortam[anahtar]).resolve().is_relative_to(self.tmp.resolve()), (anahtar, ortam[anahtar])
        r = subprocess.run(
            [
                str(PS51),
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                str(self.tmp / "sarmal_winrt.ps1"),
                "-Betik",
                str(self.betik),
                "-Kayit",
                str(kayit),
                "-Durum",
                durum,
                "-Kip",
                kip,
                "-Sahte",
                str(self.tmp / "sahte_winrt.cs"),
                "-Ap",
                str(ap_yolu),
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=zaman_asimi,
            env=ortam,
        )
        assert r.returncode == 0, (r.returncode, r.stdout[-800:], r.stderr[-800:])
        cikis_yolu = Path(str(kayit) + ".cikis.txt")
        self.cikis = int(cikis_yolu.read_text(encoding="utf-8-sig")) if cikis_yolu.exists() else None
        son_yolu = Path(str(kayit) + ".ap.json")
        son = json.loads(son_yolu.read_text(encoding="utf-8-sig")) if son_yolu.exists() else {}
        gunluk = self.gunluk_yolu.read_text(encoding="utf-8-sig") if self.gunluk_yolu.exists() else ""
        return kayit.read_text(encoding="utf-8").splitlines(), gunluk, son

    @staticmethod
    def winrt(kayit: list[str]) -> list[str]:
        return [s.split(" ", 1)[1] for s in kayit if s.startswith("winrt ")]

    def conf_yaz(self, ssid: str, parola: str) -> None:
        self.conf.parent.mkdir(parents=True, exist_ok=True)
        self.conf.write_text(json.dumps({"ssid": ssid, "pass": parola}), encoding="utf-8")

    def conf_oku(self) -> dict:
        return json.loads(self.conf.read_text(encoding="utf-8-sig"))
