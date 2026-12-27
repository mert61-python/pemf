# -*- coding: utf-8 -*-
"""`test_install_backend_service_FW_kurali_ICERIKLE_D5H1` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import json
from pathlib import Path

from pemf_testkit import kok
from pemf_testkit.ortak.setup_services_firewall_kaniti import _ps_lit, _pwsh_file

BETIK = kok() / "backend" / "server" / "scripts" / "install_backend_service.ps1"
FONK = "Ensure-PemfBackendFirewallKurali"
API = "PEMF Backend API"
KESIF = "PEMF UDP Discovery"
PROG = r"C:\PEMF\dist\PEMF_Backend\PEMF_Backend.exe"
# Profil portu bilerek 8000 DEĞİL: sabit 8000 kodu bu kapıda görünür.
PORT = 8010
DOGRU_API = {
    "n": API,
    "p": "TCP",
    "port": str(PORT),
    "prog": PROG,
    "en": "True",
    "act": "Allow",
    "dir": "Inbound",
    "prof": "Any",
    "ra": ["Any"],
}
DOGRU_KESIF = dict(DOGRU_API, n=KESIF, p="UDP", port="5051")
GOLGELER = (
    "Get-NetFirewallRule",
    "Get-NetFirewallPortFilter",
    "Get-NetFirewallApplicationFilter",
    "Get-NetFirewallAddressFilter",
    "Set-NetFirewallRule",
    "Remove-NetFirewallRule",
    "New-NetFirewallRule",
    "Write-Status",
    "Write-Host",
)
_SURUCU = r"""
Import-Module Microsoft.PowerShell.Management, Microsoft.PowerShell.Utility
$PSModuleAutoLoadingPreference = 'None'
$Durum = @@DURUM@@; $Olay = @@OLAY@@; $SilDuser = @@SILDUSER@@; $YeniDuser = @@YENIDUSER@@; $YeniBozuk = @@YENIBOZUK@@
$SorguDuser = @@SORGUDUSER@@; $KesifSorguDuser = @@KESIFSORGUDUSER@@
function _Oku { $j = Get-Content -LiteralPath $Durum -Raw | ConvertFrom-Json; foreach ($k in @($j)) { if ($k) { $k } } }  # PS 5.1 + 7
function _Yaz($t) { Set-Content -LiteralPath $Durum -Value (ConvertTo-Json -InputObject @($t) -Depth 5) -Encoding UTF8 }
function _Olay($m) { Add-Content -LiteralPath $Olay -Value $m -Encoding UTF8 }
function _Bul($o) { @(_Oku) | Where-Object { $_.id -eq $o.Kimlik } | Select-Object -First 1 }
function _Nesne($k) { [pscustomobject]@{ DisplayName = $k.n; Enabled = $k.en; Action = $k.act; Direction = $k.dir; Profile = $k.prof; Kimlik = $k.id } }
# D5 M-1 TUR 2: `sorguduser` — NetSecurity sorgusu FIRLATIR (modül yok / MpsSvc durmuş / beklenmeyen istisna) → çağıranın dış `catch`i ölçülür.
# D5 M-1 TUR 3: `kesifsorguduser` — YALNIZ 'PEMF UDP Discovery' sorgusu fırlatır (1. kural doğrulanır, 2. kural düşer): önceki kuralın
# sonucu sonrakine TAŞINMAMALI (çürütücü n4).
function Get-NetFirewallRule { [CmdletBinding()] param($DisplayName)
    if ($SorguDuser -or ($KesifSorguDuser -and "$DisplayName" -eq 'PEMF UDP Discovery')) { throw 'NetSecurity sorgusu düştü (sahte: MpsSvc durmuş)' }
    foreach ($k in @(_Oku)) { if ($k.n -eq $DisplayName) { _Nesne $k } } }
function Get-NetFirewallPortFilter { [CmdletBinding()] param([Parameter(ValueFromPipeline = $true)]$InputObject)
    process { $k = _Bul $InputObject; if ($k) { [pscustomobject]@{ Protocol = $k.p; LocalPort = $k.port } } } }
function Get-NetFirewallApplicationFilter { [CmdletBinding()] param([Parameter(ValueFromPipeline = $true)]$InputObject)
    process { $k = _Bul $InputObject; if ($k) { [pscustomobject]@{ Program = $k.prog } } } }
function Get-NetFirewallAddressFilter { [CmdletBinding()] param([Parameter(ValueFromPipeline = $true)]$InputObject)
    process { $k = _Bul $InputObject; if ($k) { [pscustomobject]@{ RemoteAddress = @($k.ra) } } } }
function Set-NetFirewallRule { [CmdletBinding()] param([Parameter(ValueFromPipeline = $true)]$InputObject, $DisplayName, $RemoteAddress,
        $LocalPort, $Program, $Enabled, $Action, $Profile, $Direction, $Protocol)
    process { _Olay ("SET " + $(if ($InputObject) { $InputObject.DisplayName } else { $DisplayName })) } }
function Remove-NetFirewallRule { [CmdletBinding()] param([Parameter(ValueFromPipeline = $true)]$InputObject, $DisplayName)
    process { if ($SilDuser) { throw 'Erişim reddedildi' }
        $ad = if ($InputObject) { $InputObject.DisplayName } else { $DisplayName }; _Olay ("REMOVE " + $ad)
        _Yaz @(@(_Oku) | Where-Object { if ($InputObject) { $_.id -ne $InputObject.Kimlik } else { $_.n -ne $DisplayName } }) } }
function New-NetFirewallRule { [CmdletBinding()] param($DisplayName, $Direction, $Program, $Action, $Protocol, $LocalPort, $Profile,
        $RemoteAddress, $Description)
    if ($YeniDuser) { throw 'RPC server unavailable' }
    _Olay ("NEW " + (@($DisplayName, $Direction, $Program, $Action, $Protocol, $LocalPort, (@($Profile) -join ','), (@($RemoteAddress) -join ',')) -join '|'))
    $t = @(_Oku); $t += [pscustomobject]@{ id = "yeni" + $t.Count; n = $DisplayName; p = "$Protocol"; port = "$LocalPort"; prog = "$Program"
        en = $(if ($YeniBozuk) { 'False' } else { 'True' }); act = "$Action"; dir = "$Direction"; prof = (@($Profile) -join ',')
        ra = @($(if ($RemoteAddress) { $RemoteAddress } else { 'Any' })) }; _Yaz $t }
function Write-Status($m, $c = 'White') { _Olay ("LOG " + $m) }
function Write-Host { param([Parameter(Position = 0)]$Object, $ForegroundColor, [switch]$NoNewline) _Olay ("HOST " + $Object) }
foreach ($g in @@GOLGELER@@) {
    if ((Get-Command $g -ErrorAction SilentlyContinue).CommandType -ne 'Function') { _Olay "GOLGE-YOK $g"; exit 99 }
}
$ErrorActionPreference = 'Stop'   # betiğin kendi tercihi (install_backend_service.ps1 başı)
@@KOD@@
"""


def surucu_kos(tmp_path: Path, kod: str, kurallar: list[dict], **bayrak) -> tuple[list[str], list[dict]]:
    """`kod`u gölgeli sürücüde koştur → (olay satırları, son kural tablosu). Sonda da kullanır (HEAD bloğu)."""
    durum, olay = tmp_path / "durum.json", tmp_path / "olay.txt"
    durum.write_text(json.dumps([dict(k, id=f"k{i}") for i, k in enumerate(kurallar)]), encoding="utf-8")
    olay.write_text("", encoding="utf-8")
    govde = _SURUCU.replace("@@DURUM@@", _ps_lit(durum)).replace("@@OLAY@@", _ps_lit(olay))
    for ad in ("SILDUSER", "YENIDUSER", "YENIBOZUK", "SORGUDUSER", "KESIFSORGUDUSER"):
        govde = govde.replace(f"@@{ad}@@", "$true" if bayrak.get(ad.lower()) else "$false")
    govde = govde.replace("@@GOLGELER@@", ", ".join(_ps_lit(g) for g in GOLGELER)).replace("@@KOD@@", kod)
    r = _pwsh_file(tmp_path, "d5h1.ps1", govde)
    satir = [s for s in olay.read_text(encoding="utf-8-sig").splitlines() if s.strip()]
    assert r.returncode == 0, (
        f"sürücü düştü (rc={r.returncode}; 99 = gölge kanıtlanamadı):\n{satir}\n{r.stdout}\n{r.stderr}"
    )
    son = json.loads(durum.read_text(encoding="utf-8-sig") or "[]")
    return satir, ([son] if isinstance(son, dict) else son)


# D5 M-1 TUR 2 (çürütücü 4. bulgu): betikten çekilen kod aparatta GERÇEKTEN koşar — ürün gerilemesi işleve / dilime gölgesiz bir dış komut
# (`netsh advfirewall …`, `Start-Process`, `Stop-Process`, `sc.exe`, `& $degisken`, `[Diagnostics.Process]::…`) eklerse test onu yönetici
# kabuğunda GERÇEKTEN çalıştırırdı. Çekilen her parça İZİN LİSTESİNE karşı denetlenir: listede olmayan komut (modül nitelikli ad ve
# değişkenle çağrı dahil) ya da yöntem çağrısı → IZIN-DISI (çıkış 5), kod KOŞTURULMAZ. Listedeki her komut sürücüde gölgelidir ya da saftır.
IZINLI_KOMUT = (
    *GOLGELER,
    "Log",
    "Where-Object",
    "Select-Object",
    "ForEach-Object",
    "Out-Null",
    "Test-PemfApiPortDegeri",
    "Get-PemfServisApiPortu",
    "Ensure-PemfBackendFirewallKurali",
)
IZINLI_UYE = ("Match", "ToCharArray", "GetNumericValue", "Split")
# D5 M-1 TUR 3b (çürütücü 3 n7r / n7v / a1r / a1v — aparat sızıntısı, DOSYA YAZIMI sınıfı): komut ve yöntem kapalıyken iki biçim hâlâ GERÇEK
# diske yazıyordu (yük IG95 / 4B35 / D5M1 aparatlarında KOŞTU, işaret dosyası yazıldı): yönlendirme (`> dosya`, `*>> dosya`, `2> dosya` —
# `FileRedirectionAst`; yalnız `$null` hedefi serbest, `2>&1` birleştirme yönlendirmesi dosya değildir) ve sürücü nitelikli değişken
# (`${C:\…} = …` FileSystem içerik sağlayıcısı, `${function:Log} = …` gölgeyi ezer; yalnız `env:` serbest — `$script:` / `$variable:`
# sürücü nitelikli SAYILMAZ, ölçüldü). Bir ürün gerilemesi (`New-NetFirewallRule … 2>> "$env:ProgramData\…\fw.log"`) artık KOŞMADAN IZIN-DISI.
IZIN_PS = r"""
function _IzinDisi($Dugum, [string[]]$Komut, [string[]]$Uye) {
    foreach ($c in @($Dugum.FindAll({ param($n) $n -is [System.Management.Automation.Language.CommandAst] }, $true))) {
        if ($Komut -notcontains "$($c.GetCommandName())") { return ("komut: " + $c.Extent.Text) }
    }
    foreach ($y in @($Dugum.FindAll({ param($n) $n -is [System.Management.Automation.Language.InvokeMemberExpressionAst] }, $true))) {
        if ($Uye -notcontains "$($y.Member.Extent.Text)") { return ("yontem: " + $y.Extent.Text) }
    }
    foreach ($r in @($Dugum.FindAll({ param($n) $n -is [System.Management.Automation.Language.FileRedirectionAst] }, $true))) {
        if (-not ($r.Location -is [System.Management.Automation.Language.VariableExpressionAst] -and $r.Location.VariablePath.UserPath -eq 'null')) {
            return ("yonlendirme: " + $r.Extent.Text) }
    }
    foreach ($v in @($Dugum.FindAll({ param($n) $n -is [System.Management.Automation.Language.VariableExpressionAst] -and
            $n.VariablePath.IsDriveQualified -and $n.VariablePath.DriveName -ne 'env' }, $true))) {
        return ("surucu nitelikli degisken: " + $v.Extent.Text)
    }
    # SON-A1.56 (22 · A1b): tür dönüşümü yapıcıyı çağırır (`[System.IO.StreamWriter]'yol'` dosyayı oluşturur / boşaltır) — yalnız kurulum
    # betiklerinin bugün kullandığı yan etkisiz dönüşümler (ayrıştırma envanteri: bool, int, long, ordered, pscustomobject, string, void).
    foreach ($d in @($Dugum.FindAll({ param($n) $n -is [System.Management.Automation.Language.ConvertExpressionAst] }, $true))) {
        if (@('bool', 'int', 'long', 'char', 'ordered', 'pscustomobject', 'string', 'void') -notcontains $d.Type.TypeName.FullName) {
            return ("donusum: " + $d.Extent.Text) }
    }
    $null
}
"""


def ps_dizi(ogeler) -> str:
    return "@(" + ", ".join(_ps_lit(o) for o in ogeler) + ")"


def izin_disi_iletisi(betik: Path, ne: str, cikti: str) -> str:
    satir = [s for s in cikti.splitlines() if s.startswith("IZIN-DISI")]
    return (
        f"{betik.name} {ne}: izin listesi DIŞINDA {satir[0][len('IZIN-DISI ') :]} — aparat onu GERÇEKTEN koşardı "
        "(gerçek güvenlik duvarı / süreç / servis / dosya sistemi); kod KOŞTURULMADI. Ürün değişikliğini gözden geçirin ya da komutu "
        "gölgeleyip listeye ekleyin."
        if satir
        else ""
    )


def aparat_surucusu(govde: str, golgeler: tuple, izinli: tuple) -> str:
    """D5 M-1 TUR 3 (çürütücü 2 A1): `scriptblock` ile koşan eski sürücülerin (IG95 / 4B35) şablonuna gölge kanıtı (`@@GOLGELER@@`) ve
    izin listesi (`@@IZIN_PS@@` + `@@IZINLI@@`; izinli üye YOK) yer tutucularını doldurur."""
    return (
        govde.replace("@@IZIN_PS@@", IZIN_PS)
        .replace("@@GOLGELER@@", ps_dizi(golgeler))
        .replace("@@IZINLI@@", ps_dizi(izinli))
    )


def aparat_sonucu_denetle(veri: dict, rc: int) -> None:
    """IG95 / 4B35 sürücüsünün çıkışı: gölge kanıtlanamadı (99) ya da çekilen kod izin dışı (5) → kod KOŞMADI, eylemli KIRMIZI."""
    assert "golge_yok" not in veri, (
        f"aparat: '{veri.get('golge_yok')}' gölgesi İŞLEV değil (rc={rc}) — çağrı gerçek cmdlet'e düşerdi; çekilen kod KOŞTURULMADI"
    )
    assert "izin_disi" not in veri, (
        f"setup_services.ps1 güvenlik duvarı dilimi / işlevi: izin listesi DIŞINDA {veri.get('izin_disi')} — aparat onu GERÇEKTEN koşardı "
        f"(gerçek güvenlik duvarı / süreç / servis / dosya sistemi); kod KOŞTURULMADI (rc={rc}). Ürün değişikliğini gözden geçirin ya da "
        "komutu gölgeleyip listeye ekleyin."
    )


def betik_fonksiyonu(
    tmp_path: Path, ad: str, betik: Path = BETIK, izinli: tuple = IZINLI_KOMUT, uye: tuple = IZINLI_UYE
) -> str:
    """Fonksiyon metnini PowerShell'in KENDİ parser'ıyla (FunctionDefinitionAst.Extent.Text) çek — regex değil. Gövde izin listesine
    karşı denetlenir (IZIN-DISI → çıkış 5, metin döndürülmez)."""
    cikti = tmp_path / f"{ad}.txt"
    govde = (
        IZIN_PS
        + f"""
$t = $null; $h = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile({_ps_lit(betik)}, [ref]$t, [ref]$h)
if ($h.Count) {{ Write-Output ("PARSE-ERROR: " + (($h | ForEach-Object {{ $_.Message }}) -join ' | ')); exit 3 }}
$f = $ast.Find({{ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq {_ps_lit(ad)} }}, $true)
if (-not $f) {{ Write-Output "NOT-FOUND"; exit 4 }}
$ihlal = _IzinDisi $f {ps_dizi(izinli)} {ps_dizi(uye)}
if ($ihlal) {{ Write-Output ("IZIN-DISI " + $ihlal); exit 5 }}
[System.IO.File]::WriteAllText({_ps_lit(cikti)}, $f.Extent.Text, [System.Text.UTF8Encoding]::new($false))
Write-Output "OK"
"""
    )
    r = _pwsh_file(tmp_path, f"cek_{ad}.ps1", govde)
    assert r.returncode != 5, izin_disi_iletisi(betik, f"'{ad}' işlevi", r.stdout)
    assert r.returncode == 0 and "OK" in r.stdout, (
        f"{betik.name} içinde '{ad}' fonksiyonu parser ile bulunamadı (rc={r.returncode}):\n{r.stdout}\n{r.stderr}"
    )
    return cikti.read_text(encoding="utf-8")


def _icerik(k: dict) -> tuple:
    ra = k["ra"] if isinstance(k["ra"], list) else [k["ra"]]
    return (k["n"], k["p"], str(k["port"]), k["prog"].lower(), k["en"], k["act"], k["dir"], k["prof"], tuple(ra))


def _uyari(satir: list[str]) -> list[str]:
    return [s for s in satir if s.startswith("LOG UYARI")]


# ── Sıra (AST): betik YUKARIDAN AŞAĞIYA koşar — üst düzeyde çağrılan her betik işlevi ilk çağrısından ÖNCE tanımlı olmalı ──
_SIRA = r"""
using namespace System.Management.Automation.Language
$t = $null; $h = $null
$ast = [Parser]::ParseFile(@@BETIK@@, [ref]$t, [ref]$h)
if ($h.Count) { Write-Output "PARSE-ERROR"; exit 3 }
$ust = @($ast.EndBlock.Statements)
$tanim = @{}
for ($i = 0; $i -lt $ust.Count; $i++) { if ($ust[$i] -is [FunctionDefinitionAst] -and -not $tanim.ContainsKey($ust[$i].Name)) { $tanim[$ust[$i].Name] = $i } }
$ihlal = [System.Collections.Generic.List[string]]::new()
$denetlenen = [System.Collections.Generic.List[string]]::new()
for ($i = 0; $i -lt $ust.Count; $i++) {
    if ($ust[$i] -is [FunctionDefinitionAst]) { continue }
    foreach ($c in @($ust[$i].FindAll({ param($n) $n -is [CommandAst] }, $true))) {
        $p = $c.Parent; $ic = $false
        while ($p -and -not [object]::ReferenceEquals($p, $ust[$i])) { if ($p -is [FunctionDefinitionAst]) { $ic = $true; break }; $p = $p.Parent }
        $ad = "$($c.GetCommandName())"
        if ($ic -or -not $tanim.ContainsKey($ad)) { continue }
        $denetlenen.Add($ad)
        if ($tanim[$ad] -gt $i) { $ihlal.Add("$ad (tanim ifadesi #$($tanim[$ad]) > cagri ifadesi #$i, satir $($c.Extent.StartLineNumber))") }
    }
}
$ic = @($ast.FindAll({ param($n) $n -is [FunctionDefinitionAst] }, $true) | Where-Object { $ust -notcontains $_ } | ForEach-Object { $_.Name })
[pscustomobject]@{ ihlal = @($ihlal); denetlenen = @($denetlenen | Sort-Object -Unique); ic_tanim = @($ic | Sort-Object -Unique) } |
    ConvertTo-Json -Compress
"""


def tanim_cagri_sirasi(tmp_path: Path, betik: Path) -> dict:
    r = _pwsh_file(tmp_path, f"sira_{betik.stem}.ps1", _SIRA.replace("@@BETIK@@", _ps_lit(betik)))
    assert r.returncode == 0, f"{r.stdout}\n{r.stderr}"
    a = json.loads(r.stdout.strip().splitlines()[-1])
    return {k: (v if isinstance(v, list) else [v]) for k, v in a.items()}


def tanim_ust_duzey_iletisi(betik: Path, eksik: list[str], a: dict) -> str:
    """Kör-denetim bekçisinin iletisi (D5 M-1 TUR 3, çürütücü 2 n3i): denetlenemeyen işlev bir ÜRÜN gerilemesidir, aparat arızası değil."""
    ic = sorted(set(eksik) & set(a.get("ic_tanim", [])))
    return (
        f"{betik.name}: {eksik} işlev tanımı ÜST DÜZEYDE değil (koşullu tanım? iç içe tanımlı: {ic or 'yok'} — `if (…) {{ function … }}` "
        "içindeyse koşul tutmayınca çağrı anında işlev YOK, kural / port adımı CommandNotFound ile düşer) ya da üst düzey çağrı yok "
        f"(adım bağlı değil): {a}"
    )
