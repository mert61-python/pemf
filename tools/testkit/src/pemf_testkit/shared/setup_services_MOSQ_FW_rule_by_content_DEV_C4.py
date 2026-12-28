# -*- coding: utf-8 -*-
"""`test_setup_services_MOSQ_FW_rule_by_content_DEV_C4` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import json

from pemf_testkit.shared.setup_services_firewall_proof import _extract_function, _ps_lit, _pwsh_file

_SURUCU = r"""
Import-Module Microsoft.PowerShell.Management, Microsoft.PowerShell.Utility
$PSModuleAutoLoadingPreference = 'None'
$ErrorActionPreference = 'Continue'
$Durum = @@DURUM@@; $Olay = @@OLAY@@; $SilDuser = @@SILDUSER@@; $YeniDuser = @@YENIDUSER@@; $YeniBozuk = @@YENIBOZUK@@
function _Oku { @(Get-Content -LiteralPath $Durum -Raw | ConvertFrom-Json) | Where-Object { $_ } }
function _Yaz($t) { Set-Content -LiteralPath $Durum -Value (ConvertTo-Json -InputObject @($t) -Depth 5) -Encoding UTF8 }
function _Olay($m) { Add-Content -LiteralPath $Olay -Value $m -Encoding UTF8 }
function _Nesne($k, $i) { [pscustomobject]@{ DisplayName = $k.n; Enabled = $k.en; Action = $k.act; Direction = $k.dir; Profile = $k.prof; Kimlik = $i } }
function Get-NetFirewallRule { [CmdletBinding()] param($DisplayName)
    $t = @(_Oku); for ($i = 0; $i -lt $t.Count; $i++) { if ($t[$i].n -eq $DisplayName) { _Nesne $t[$i] $t[$i].id } } }
function Get-NetFirewallAddressFilter { [CmdletBinding()] param([Parameter(ValueFromPipeline = $true)]$InputObject)
    process { $k = @(_Oku) | Where-Object { $_.id -eq $InputObject.Kimlik }; [pscustomobject]@{ RemoteAddress = @($k.ra) } } }
function Get-NetFirewallPortFilter { [CmdletBinding()] param([Parameter(ValueFromPipeline = $true)]$InputObject)
    process { $k = @(_Oku) | Where-Object { $_.id -eq $InputObject.Kimlik }; [pscustomobject]@{ Protocol = $k.p; LocalPort = $k.port } } }
function Set-NetFirewallRule { [CmdletBinding()] param([Parameter(ValueFromPipeline = $true)]$InputObject, $RemoteAddress)
    process { _Olay ("SET " + $InputObject.DisplayName + " " + $RemoteAddress)
        $t = @(_Oku); foreach ($k in $t) { if ($k.id -eq $InputObject.Kimlik) { $k.ra = @($RemoteAddress) } }; _Yaz $t } }
function Remove-NetFirewallRule { [CmdletBinding()] param([Parameter(ValueFromPipeline = $true)]$InputObject, $DisplayName)
    process { if ($SilDuser) { throw 'Erişim reddedildi' }
        $ad = if ($InputObject) { $InputObject.DisplayName } else { $DisplayName }; _Olay ("REMOVE " + $ad)
        _Yaz @(@(_Oku) | Where-Object { if ($InputObject) { $_.id -ne $InputObject.Kimlik } else { $_.n -ne $DisplayName } }) } }
function New-NetFirewallRule { [CmdletBinding()] param($DisplayName, $Direction, $Protocol, $LocalPort, $RemoteAddress, $Action, $Profile)
    if ($YeniDuser) { throw 'RPC server unavailable' }
    _Olay ("NEW " + $DisplayName + " " + $Protocol + " " + $LocalPort + " " + $RemoteAddress)
    $t = @(_Oku); $t += [pscustomobject]@{ id = "yeni" + $t.Count; n = $DisplayName; ra = @($RemoteAddress); p = $Protocol; port = "$LocalPort"
        en = $(if ($YeniBozuk) { 'False' } else { 'True' }); act = $Action; dir = $Direction; prof = $Profile }; _Yaz $t }
function Get-Service { [CmdletBinding()] param($Name) }
function Log($m, $c = 'White') { _Olay ("LOG " + $m) }
foreach ($g in 'Get-NetFirewallRule', 'Get-NetFirewallAddressFilter', 'Get-NetFirewallPortFilter', 'Set-NetFirewallRule', 'Remove-NetFirewallRule',
               'New-NetFirewallRule', 'Get-Service') {
    if ((Get-Command $g).CommandType -ne 'Function') { _Olay "GOLGE-YOK $g"; exit 99 }
}
$ServiceMosq = 'PemfMosquitto'
@@FUNC@@
$r = Ensure-PemfMosquittoFirewallRule -EspEtkin @@ESP@@
_Olay ("SONUC " + $r + " " + $r.GetType().Name)
"""


def _kos(
    tmp_path,
    kurallar: list[dict],
    *,
    esp: bool = False,
    sil_duser: bool = False,
    yeni_duser: bool = False,
    yeni_bozuk: bool = False,
):
    func = _extract_function(tmp_path, "Ensure-PemfMosquittoFirewallRule")
    durum, olay = tmp_path / "durum.json", tmp_path / "olay.txt"
    durum.write_text(json.dumps([dict(k, id=f"k{i}") for i, k in enumerate(kurallar)]), encoding="utf-8")
    olay.write_text("", encoding="utf-8")
    govde = (
        _SURUCU.replace("@@DURUM@@", _ps_lit(durum))
        .replace("@@OLAY@@", _ps_lit(olay))
        .replace("@@SILDUSER@@", "$true" if sil_duser else "$false")
        .replace("@@YENIDUSER@@", "$true" if yeni_duser else "$false")
        .replace("@@YENIBOZUK@@", "$true" if yeni_bozuk else "$false")
        .replace("@@ESP@@", "$true" if esp else "$false")
        .replace("@@FUNC@@", func)
    )
    r = _pwsh_file(tmp_path, "devc4.ps1", govde)
    satir = [s for s in olay.read_text(encoding="utf-8-sig").splitlines() if s.strip()]
    assert r.returncode == 0, (
        f"sürücü düştü (rc={r.returncode}; 99 = gölge kanıtlanamadı):\n{satir}\n{r.stdout}\n{r.stderr}"
    )
    son = json.loads(durum.read_text(encoding="utf-8-sig") or "[]")
    son = [son] if isinstance(son, dict) else son
    sonuc = [s for s in satir if s.startswith("SONUC ")]
    assert sonuc and sonuc[-1].endswith("Boolean"), satir
    return sonuc[-1].split()[1], satir, son
