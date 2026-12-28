# Author: mertaygn, cglrgrkn
"""D3.32 (B-10.14) — `setup_services.ps1` 1883 güvenlik duvarı kuralı HOTSPOT alt ağına (192.168.137.0/24) DAR: ARGÜMANLARI kaydeden kapı.

ÖLÇÜLEN KÖR KAPI: `test_setup_services_firewall_proof` kuralın VAR olup olmadığını ve hata yolunu ölçüyor; sahte `New-NetFirewallRule`
argümanları YUTUYOR → `-RemoteAddress Any` mutantında 9 / 9 YEŞİL (plan). Anonim broker (A-04: ESP dönünce kimlikli olur) klinik LAN'ına
açılmamalı.
SÖZLEŞME (ESP KAPALI kurulum — HEAD varsayılanı `PEMF_ESP_ENABLED=0`): kural TCP 1883, Inbound, Allow, `-RemoteAddress 192.168.137.0/24`.
ESP ETKİN kolu (daraltma yalnız ESP'nin alt ağda olduğu kanıtlanınca; değilse uyarı + eski kural — orkestratör notu, Y3 "1883'ü LAN'a
kapatmak bobin 8'in STOP yolunu keser") A-04'e bağlı ve ESP dönüşüyle yapılır → TEZGÂH-2 / ESP dönüşü listesinde.
Gerçek NetSecurity cmdlet'i YOK: fonksiyon PowerShell parser'ıyla çekilir, cmdlet'ler sahte (argüman kaydı).
"""

from __future__ import annotations

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit.shared.setup_services_firewall_proof import (  # noqa: F401 — aparat
    PWSH,
    _extract_function,
    _ps_lit,
    _pwsh_file,
)

pytestmark = pytest.mark.skipif(
    (PWSH is None) and not capraz.ZORUNLU, reason="pwsh (PowerShell 7) yok — PS fonksiyonu koşturulamaz"
)


def _kos(tmp_path, *, kural_var: bool):
    func = _extract_function(tmp_path, "Ensure-PemfMosquittoFirewallRule")
    kayit = tmp_path / "arg.txt"
    kayit.write_text("", encoding="utf-8")
    durum = tmp_path / "durum.txt"
    durum.write_text("var" if kural_var else "", encoding="utf-8")
    body = f"""
Import-Module Microsoft.PowerShell.Management, Microsoft.PowerShell.Utility
$PSModuleAutoLoadingPreference = 'None'
$ErrorActionPreference = 'Continue'
function Get-NetFirewallRule {{ [CmdletBinding()] param([Parameter(ValueFromRemainingArguments=$true)]$Rest)
    if ($Rest -contains 'Mosquitto MQTT') {{ return }}
    if ((Get-Content -LiteralPath {_ps_lit(durum)} -Raw) -match 'var') {{ [pscustomobject]@{{ DisplayName = 'PEMF Mosquitto MQTT'; Enabled = 'True'; Action = 'Allow'; Direction = 'Inbound'; Profile = 'Any' }} }} }}
# D3.42: fonksiyon kuralın İÇERİĞİNİ (uzak adres), eski 'Mosquitto MQTT' kuralını ve native servisi de sorar → bunlar da SAHTE; modül
# OTOMATİK YÜKLEME KAPALI: gölgelenmemiş bir NetSecurity cmdlet'i gerçek güvenlik duvarına ULAŞAMAZ ("komut yok" ile düşer).
function Get-NetFirewallAddressFilter {{ [CmdletBinding()] param([Parameter(ValueFromPipeline=$true)]$InputObject) process {{ [pscustomobject]@{{ RemoteAddress = '192.168.137.0/24' }} }} }}
# DEV-C4: fonksiyon kuralın port / protokol / durum içeriğini de okur → gerçek kural nesnesi gibi TAM içerik + port süzgeci gölgesi.
function Get-NetFirewallPortFilter {{ [CmdletBinding()] param([Parameter(ValueFromPipeline=$true)]$InputObject) process {{ [pscustomobject]@{{ Protocol = 'TCP'; LocalPort = '1883' }} }} }}
function Set-NetFirewallRule {{ [CmdletBinding()] param([Parameter(ValueFromPipeline=$true)]$InputObject, $RemoteAddress) process {{ throw 'D3.42 aparat: Set beklenmiyor' }} }}
function Remove-NetFirewallRule {{ [CmdletBinding()] param([Parameter(ValueFromPipeline=$true)]$InputObject) process {{ throw 'D3.42 aparat: Remove beklenmiyor' }} }}
function Get-Service {{ [CmdletBinding()] param($Name) }}
function New-NetFirewallRule {{
    [CmdletBinding()] param($DisplayName, $Direction, $Protocol, $LocalPort, $RemoteAddress, $Action, $Profile, $Program)
    foreach ($k in 'DisplayName','Direction','Protocol','LocalPort','RemoteAddress','Action','Profile','Program') {{
        if ($PSBoundParameters.ContainsKey($k)) {{ Add-Content -LiteralPath {_ps_lit(kayit)} -Value ("$k=" + (Get-Variable $k -ValueOnly)) -Encoding UTF8 }}
    }}
    Set-Content -LiteralPath {_ps_lit(durum)} -Value 'var' -Encoding UTF8
}}
function Log($m, $c = 'White') {{ }}
{func}
$null = Ensure-PemfMosquittoFirewallRule
"""
    r = _pwsh_file(tmp_path, "d332.ps1", body)
    assert r.returncode == 0, r.stdout + r.stderr
    satirlar = [s.strip() for s in kayit.read_text(encoding="utf-8-sig").splitlines() if s.strip()]
    return dict(s.split("=", 1) for s in satirlar)


def test_KRITIK_D3_32_yeni_1883_kurali_YALNIZ_hotspot_alt_agindan(tmp_path):
    a = _kos(tmp_path, kural_var=False)
    assert a, "kural yokken New-NetFirewallRule çağrılmadı"
    assert a.get("RemoteAddress") == "192.168.137.0/24", (
        f"1883 hotspot alt ağına DAR değil (anonim broker LAN'a açılır): {a}"
    )
    assert a.get("LocalPort") == "1883" and a.get("Protocol") == "TCP", a
    assert a.get("Direction") == "Inbound" and a.get("Action") == "Allow", a
    assert "Program" not in a, "kural program kapsamlı — port kuralı olmalı"


def test_KARSIT_D3_32_kural_varken_yeniden_YARATILMAZ(tmp_path):
    assert _kos(tmp_path, kural_var=True) == {}
