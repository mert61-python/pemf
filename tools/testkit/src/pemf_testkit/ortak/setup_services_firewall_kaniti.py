# -*- coding: utf-8 -*-
"""`test_setup_services_firewall_kaniti` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import re
import shutil
import subprocess
from pathlib import Path

from pemf_testkit import kok

REPO = kok()
PS1 = REPO / "backend" / "server" / "scripts" / "setup_services.ps1"
PWSH = shutil.which("pwsh")


# ─────────────────────────── yardımcılar ───────────────────────────
def _pwsh_file(tmp_path: Path, name: str, body: str) -> subprocess.CompletedProcess:
    """Geçici .ps1'i UTF-8-BOM ile yaz (Türkçe metin bozulmasın) ve pwsh -File ile koştur."""
    p = tmp_path / name
    p.write_text(body, encoding="utf-8-sig", newline="\n")
    return subprocess.run(
        [PWSH, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(p)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=120,
    )


def _ps_lit(s: str | Path) -> str:
    """Tek-tırnaklı PowerShell string literal'i (ters-bölüler ham kalır)."""
    return "'" + str(s).replace("'", "''") + "'"


# SON-A1.55 (22 · A1b): çekilen işlev aparatlarda (DEV-C4 / bu dosya / D3_07 / D3_08 / D3_32 / D3_42 / D3I / D5H1 / D5G2) gölgeyle
# KOŞTURULUR — eskiden izin listesi YOKTU: işlev gövdesine giren gölgelenmemiş cmdlet (Set-Content / Stop-Service / Remove-Item), .NET
# yöntemi (`[IO.File]::…`), dosyaya yönlendirme ve sürücü nitelikli değişken (`${C:\…}`) GERÇEKTEN koşuyordu (ölçüldü: işaret dosyaları
# yazıldı). Artık işlev ÇEKİLİRKEN bu deftere karşı denetlenir (D5 H-1 `_IzinDisi` sınıfı); defterde olmayan işlev çekilmez (fail-closed).
# (komutlar, yöntem adları, betik bloğu değişkeniyle çağrı `& $ad` izinli değişken adları)
_ISLEV_IZNI: dict[str, tuple[tuple[str, ...], tuple[str, ...], tuple[str, ...]]] = {
    "Ensure-PemfMosquittoFirewallRule": (
        (
            "Get-NetFirewallAddressFilter",
            "Get-NetFirewallPortFilter",
            "Get-NetFirewallRule",
            "Get-Service",
            "Log",
            "New-NetFirewallRule",
            "Out-Null",
            "Remove-NetFirewallRule",
            "Set-NetFirewallRule",
            "Where-Object",
        ),
        (),
        ("IcerikUygun",),
    ),  # fmt: skip
    "Test-PemfAtRestDurumu": (("Invoke-RestMethod", "Start-Sleep"), (), ()),
    "Format-PemfEnvGunluk": (("ForEach-Object",), (), ()),
    "Test-PemfEspEtkin": ((), ("Trim", "Contains"), ()),
    "Test-PemfApiPortDegeri": ((), ("GetNumericValue", "Match", "ToCharArray"), ()),
    # Yalnız `test_Log_…` koşturur ($LogDir tmp_path'e yönlendirilmiş); varsayılan ProgramData dalı orada çağrılmaz.
    "Log": (("Add-Content", "Get-Date", "Join-Path", "New-Item", "Out-Null", "Write-Host"), (), ()),
}


def _ps_dizi(ogeler) -> str:
    return "@(" + ", ".join(_ps_lit(o) for o in ogeler) + ")"


def _extract_function(tmp_path: Path, func_name: str) -> str:
    """Fonksiyon metnini PowerShell'in kendi parser'ıyla (FunctionDefinitionAst.Extent.Text) çek.

    Regex DEĞİL: iç içe süslü parantez / here-string / yorumlar parser'a bırakılır.
    SON-A1.55: çekmeden ÖNCE işlev `_ISLEV_IZNI` defterine karşı denetlenir (izin dışı → çıkış 5, metin dönmez).
    """
    assert func_name in _ISLEV_IZNI, (
        f"'{func_name}' işlev izin defterinde (_ISLEV_IZNI) yok — aparat onu gölgeyle KOŞTURUR; komut / yöntem listesini deftere yazın"
    )
    komut, uye, degisken = _ISLEV_IZNI[func_name]
    out = tmp_path / f"{func_name}.txt"
    body = f"""
$tokens = $null; $errors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile({_ps_lit(PS1)}, [ref]$tokens, [ref]$errors)
if ($errors.Count) {{ Write-Output ("PARSE-ERROR: " + ($errors | ForEach-Object {{ $_.Message }}) -join ' | '); exit 3 }}
$f = $ast.Find({{ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq {_ps_lit(func_name)} }}, $true)
if (-not $f) {{ Write-Output "NOT-FOUND"; exit 4 }}
$Komut = {_ps_dizi(komut)}; $Uye = {_ps_dizi(uye)}; $Degisken = {_ps_dizi(degisken)}
foreach ($c in @($f.FindAll({{ param($n) $n -is [System.Management.Automation.Language.CommandAst] }}, $true))) {{
    $ad = $c.GetCommandName()
    if ($ad) {{ if ($Komut -notcontains $ad) {{ Write-Output ("IZIN-DISI komut: " + $c.Extent.Text); exit 5 }}; continue }}
    $ilk = $c.CommandElements[0]
    if (-not ($ilk -is [System.Management.Automation.Language.VariableExpressionAst] -and $Degisken -contains $ilk.VariablePath.UserPath)) {{
        Write-Output ("IZIN-DISI degiskenle cagri: " + $c.Extent.Text); exit 5 }}
}}
foreach ($y in @($f.FindAll({{ param($n) $n -is [System.Management.Automation.Language.InvokeMemberExpressionAst] }}, $true))) {{
    if ($Uye -notcontains "$($y.Member.Extent.Text)") {{ Write-Output ("IZIN-DISI yontem: " + $y.Extent.Text); exit 5 }}
}}
foreach ($r in @($f.FindAll({{ param($n) $n -is [System.Management.Automation.Language.FileRedirectionAst] }}, $true))) {{
    if (-not ($r.Location -is [System.Management.Automation.Language.VariableExpressionAst] -and $r.Location.VariablePath.UserPath -eq 'null')) {{
        Write-Output ("IZIN-DISI yonlendirme: " + $r.Extent.Text); exit 5 }}
}}
foreach ($v in @($f.FindAll({{ param($n) $n -is [System.Management.Automation.Language.VariableExpressionAst] -and $n.VariablePath.IsDriveQualified -and
        $n.VariablePath.DriveName -ne 'env' }}, $true))) {{ Write-Output ("IZIN-DISI surucu nitelikli degisken: " + $v.Extent.Text); exit 5 }}
[System.IO.File]::WriteAllText({_ps_lit(out)}, $f.Extent.Text, [System.Text.UTF8Encoding]::new($false))
Write-Output "OK"
"""
    r = _pwsh_file(tmp_path, f"extract_{func_name}.ps1", body)
    izin_disi = [s for s in r.stdout.splitlines() if s.startswith("IZIN-DISI")]
    assert not izin_disi, (
        f"setup_services.ps1 '{func_name}' izin defteri DIŞINDA {izin_disi[0][len('IZIN-DISI ') :]} — aparat onu GERÇEKTEN koşardı; "
        f"KOŞTURULMADI. Ürün değişikliğini gözden geçirin ya da gölgeleyip _ISLEV_IZNI'ye ekleyin."
    )
    assert r.returncode == 0 and "OK" in r.stdout, (
        f"setup_services.ps1 icinde '{func_name}' fonksiyonu PARSER ile bulunamadi (rc={r.returncode}).\n"
        f"stdout={r.stdout}\nstderr={r.stderr}\n"
        f"-> Fonksiyon silinmis/yeniden adlandirilmis olabilir; script'i inline'a GERI DONDURME, "
        f"fonksiyonu geri getir (testler installer'i calistirmadan dot-source eder)."
    )
    return out.read_text(encoding="utf-8")


def _run_firewall_func(tmp_path: Path, *, rule_exists: bool, new_rule_fails: bool) -> tuple[str, str]:
    """Fonksiyonu mock'larla koştur → (RESULT satırı, Log dosyası içeriği)."""
    func = _extract_function(tmp_path, "Ensure-PemfMosquittoFirewallRule")
    log = tmp_path / "log.txt"
    log.write_text("", encoding="utf-8")
    get_body = (
        "[pscustomobject]@{ DisplayName = 'PEMF Mosquitto MQTT'; Enabled = 'True'; Action = 'Allow'; Direction = 'Inbound'; Profile = 'Any' }"
        if rule_exists
        else "$null"
    )
    new_body = 'Write-Error "RPC server unavailable"' if new_rule_fails else "$null"
    body = f"""
Import-Module Microsoft.PowerShell.Management, Microsoft.PowerShell.Utility
$PSModuleAutoLoadingPreference = 'None'
$ErrorActionPreference = 'Continue'   # setup_services.ps1 ile AYNI (installer akisi kesilmesin)
# ── MOCK'lar: gerçek NetSecurity cmdlet'leri YOK; -ErrorAction gibi ortak parametreler CmdletBinding ile alınır ──
function Get-NetFirewallRule {{ [CmdletBinding()] param([Parameter(ValueFromRemainingArguments=$true)]$Rest) if ($Rest -contains 'Mosquitto MQTT') {{ return }}; {get_body} }}
# D3.42: fonksiyon kuralın İÇERİĞİNİ (uzak adres), eski 'Mosquitto MQTT' kuralını ve native servisi de sorar → bunlar da SAHTE; modül
# OTOMATİK YÜKLEME KAPALI: gölgelenmemiş bir NetSecurity cmdlet'i gerçek güvenlik duvarına ULAŞAMAZ ("komut yok" ile düşer).
function Get-NetFirewallAddressFilter {{ [CmdletBinding()] param([Parameter(ValueFromPipeline=$true)]$InputObject) process {{ [pscustomobject]@{{ RemoteAddress = '192.168.137.0/24' }} }} }}
# DEV-C4: fonksiyon kuralın port / protokol / durum içeriğini de okur → gerçek kural nesnesi gibi TAM içerik + port süzgeci gölgesi.
function Get-NetFirewallPortFilter {{ [CmdletBinding()] param([Parameter(ValueFromPipeline=$true)]$InputObject) process {{ [pscustomobject]@{{ Protocol = 'TCP'; LocalPort = '1883' }} }} }}
function Set-NetFirewallRule {{ [CmdletBinding()] param([Parameter(ValueFromPipeline=$true)]$InputObject, $RemoteAddress) process {{ throw 'D3.42 aparat: Set beklenmiyor' }} }}
function Remove-NetFirewallRule {{ [CmdletBinding()] param([Parameter(ValueFromPipeline=$true)]$InputObject) process {{ throw 'D3.42 aparat: Remove beklenmiyor' }} }}
function Get-Service {{ [CmdletBinding()] param($Name) }}
function New-NetFirewallRule {{
    [CmdletBinding()] param([Parameter(ValueFromRemainingArguments=$true)]$Rest)
    Add-Content -LiteralPath {_ps_lit(log)} -Value "MOCK-NEW-CALLED" -Encoding UTF8
    {new_body}
}}
function Log($m, $c = 'White') {{ Add-Content -LiteralPath {_ps_lit(log)} -Value $m -Encoding UTF8 }}
# ── script'ten PARSER ile çekilen GERÇEK fonksiyon ──
{func}
$r = Ensure-PemfMosquittoFirewallRule
Write-Output ("RESULT=" + $r + " TYPE=" + $r.GetType().Name)
"""
    r = _pwsh_file(tmp_path, "run_fw.ps1", body)
    assert r.returncode == 0, f"fonksiyon kostururken pwsh dustu (rc={r.returncode}):\n{r.stdout}\n{r.stderr}"
    m = re.search(r"RESULT=(\S+) TYPE=(\S+)", r.stdout)
    assert m, f"RESULT satiri yok:\n{r.stdout}\n{r.stderr}"
    assert m.group(2) == "Boolean", (
        f"Ensure-PemfMosquittoFirewallRule [bool] DEGIL ({m.group(2)}) donuyor — "
        f"ozet/.install_verified 'mosqFirewall=' degeri anlamsizlasir; 'return [bool]...' yap."
    )
    return m.group(1), log.read_text(encoding="utf-8-sig")
