# -*- coding: utf-8 -*-
"""`test_setup_services_API_PORT_Y44` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

from pemf_testkit import kok

KOK = kok()
SETUP = KOK / "backend" / "server" / "scripts" / "setup_services.ps1"
_PWSH = shutil.which("pwsh")
_APARAT = r"""
param([string]$Setup, [string]$Kok, [string]$Senaryo, [string]$Girdi, [string]$Cikti)
$ErrorActionPreference = 'Stop'
$script:Kayit = [System.Collections.Generic.List[string]]::new()
function Log { param($m, $c) $script:Kayit.Add([string]$m) }
$t = $null; $e = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($Setup, [ref]$t, [ref]$e)
if ($e) { [Console]::Out.WriteLine("APARAT_HATASI parse"); exit 3 }
$izinli = 'Log','Join-Path','Split-Path','Test-Path','Where-Object','Select-Object','Get-Content',
          'Test-PemfApiPortDegeri','Get-PemfProfilEnvDosyasi','Read-PemfProfilEnv'
$izinliUye = 'Match','ToCharArray','GetNumericValue','Trim','StartsWith','Contains','Split'
function Denetle($agac) {
    foreach ($c in $agac.FindAll({ param($n) $n -is [System.Management.Automation.Language.CommandAst] }, $true)) {
        $ad = $c.GetCommandName()
        if (-not $ad -or $izinli -notcontains $ad) { [Console]::Out.WriteLine("APARAT_HATASI izin disi komut: " + $c.Extent.Text); exit 3 }
    }
    # SON-A1.55 (22 · A1b; D5 §5 AÇIK — D5 H-1 `_IzinDisi` sınıfı): komutsuz yazım da izin dışı — .NET yöntemi (yalnız ayrıştırma
    # yöntemleri), dosyaya yönlendirme ($null dışı) ve sürücü nitelikli değişken (env: dışı). Eskiden üçü de GERÇEKTEN koşuyordu (ölçüldü).
    foreach ($y in $agac.FindAll({ param($n) $n -is [System.Management.Automation.Language.InvokeMemberExpressionAst] }, $true)) {
        if ($izinliUye -notcontains "$($y.Member.Extent.Text)") { [Console]::Out.WriteLine("APARAT_HATASI izin disi yontem: " + $y.Extent.Text); exit 3 }
    }
    foreach ($r in $agac.FindAll({ param($n) $n -is [System.Management.Automation.Language.FileRedirectionAst] }, $true)) {
        if (-not ($r.Location -is [System.Management.Automation.Language.VariableExpressionAst] -and $r.Location.VariablePath.UserPath -eq 'null')) {
            [Console]::Out.WriteLine("APARAT_HATASI izin disi yonlendirme: " + $r.Extent.Text); exit 3 }
    }
    foreach ($v in $agac.FindAll({ param($n) $n -is [System.Management.Automation.Language.VariableExpressionAst] -and $n.VariablePath.IsDriveQualified -and
            $n.VariablePath.DriveName -ne 'env' }, $true)) { [Console]::Out.WriteLine("APARAT_HATASI izin disi surucu degiskeni: " + $v.Extent.Text); exit 3 }
}
function Yukle([string[]]$Adlar, [switch]$Varsa) {
    foreach ($ad in $Adlar) {
        $f = $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $ad }, $true) | Select-Object -First 1
        if (-not $f -and $Varsa) { continue }
        if (-not $f) { [Console]::Out.WriteLine("YOK_ISLEV " + $ad); exit 4 }
        Denetle $f
        . ([ScriptBlock]::Create($f.Extent.Text))
    }
}
$ifadeler = @($ast.EndBlock.Statements)
switch ($Senaryo) {
    'kural' {
        . Yukle @('Test-PemfApiPortDegeri')
        $tablo = Get-Content -LiteralPath $Girdi -Raw -Encoding UTF8 | ConvertFrom-Json
        $sonuc = @(foreach ($h in $tablo) { $r = Test-PemfApiPortDegeri ([string]$h); [pscustomobject]@{ ham = [string]$h; port = $r.Port; hata = $r.Hata } })
        ConvertTo-Json -InputObject $sonuc -Depth 3 | Set-Content -LiteralPath $Cikti -Encoding UTF8
    }
    'sonda' {
        . Yukle @('Test-PemfApiPortDegeri') -Varsa  # sondanın kendisi ölçülür (işlevi kullanmasa da koşar)
        $s = @($ifadeler | Where-Object { $_.Extent.Text -match '^\$probePort\s*=' })
        if ($s.Count -ne 1) { [Console]::Out.WriteLine("YOK_SONDA " + $s.Count); exit 4 }
        Denetle $s[0]
        $tablo = Get-Content -LiteralPath $Girdi -Raw -Encoding UTF8 | ConvertFrom-Json
        $sonuc = @(foreach ($h in $tablo) {
            $EnvMap = [ordered]@{ "PYTHONUNBUFFERED" = "1" }
            if ($null -ne $h) { $EnvMap["PEMF_API_PORT"] = [string]$h }
            . ([ScriptBlock]::Create($s[0].Extent.Text))
            [pscustomobject]@{ ham = $h; sonda = [string]$probePort }
        })
        ConvertTo-Json -InputObject $sonuc -Depth 3 | Set-Content -LiteralPath $Cikti -Encoding UTF8
    }
    'kurulum' {
        # Kaldırma dalından SONRAKİ ilk üst-düzey ifadeler: Y44 ön doğrulaması (port denetimine dek). Gerçek kurulum
        # adımı (New-Item, nssm, servis, güvenlik duvarı) bu dilime GİREMEZ — izin listesi engeller.
        $u = -1
        for ($i = 0; $i -lt $ifadeler.Count; $i++) {
            if ($ifadeler[$i] -is [System.Management.Automation.Language.IfStatementAst] -and $ifadeler[$i].Clauses[0].Item1.Extent.Text -eq '$Uninstall') { $u = $i }
        }
        $son = -1
        for ($i = $u + 1; $i -lt $ifadeler.Count; $i++) {
            if ($ifadeler[$i].Extent.Text -match 'Test-PemfApiPortDegeri') { $son = $i; break }
        }
        if ($u -lt 0 -or $son -lt 0) { [Console]::Out.WriteLine("YOK_ON_DOGRULAMA u=$u son=$son"); exit 4 }
        $dilim = $ifadeler[($u + 1)..$son]
        foreach ($x in $dilim) { Denetle $x }
        . Yukle @('Test-PemfApiPortDegeri', 'Get-PemfProfilEnvDosyasi', 'Read-PemfProfilEnv')
        $AppDir = Join-Path $Kok 'app'; $Mode = 'device'
        $blok = Join-Path $Kok 'backend\server\scripts\on_dogrulama.ps1'
        Set-Content -LiteralPath $blok -Value (($dilim | ForEach-Object { $_.Extent.Text }) -join "`n") -Encoding UTF8
        # Dot-source edilen dosyadaki `exit N` yalnız o dosyayı bitirir ve $LASTEXITCODE'u N yapar (gerçek betikte
        # `-File` ile koşulduğunda kurulumun TAMAMI N ile biter) — ölçüldü 2026-10-03.
        $global:LASTEXITCODE = 0
        . $blok
        if ($LASTEXITCODE -ne 0) { $script:Kayit.Add("CIKIS $LASTEXITCODE") } else { $script:Kayit.Add("DEVAM") }
        @{ kayit = @($script:Kayit); dilim = $dilim.Count } | ConvertTo-Json -Depth 3 | Set-Content -LiteralPath $Cikti -Encoding UTF8
    }
}
exit 0
"""


def _kos(tmp_path: Path, senaryo: str, girdi=None) -> tuple[subprocess.CompletedProcess, object]:
    aparat = tmp_path / "aparat.ps1"
    aparat.write_text(_APARAT, encoding="utf-8-sig")
    (tmp_path / "kok" / "backend" / "server" / "scripts").mkdir(parents=True, exist_ok=True)
    gp = tmp_path / "girdi.json"
    gp.write_text(json.dumps(girdi if girdi is not None else [], ensure_ascii=False), encoding="utf-8")
    cikti = tmp_path / "cikti.json"
    p = subprocess.run(
        [
            _PWSH,
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
            str(aparat),
            "-Setup",
            str(SETUP),
            "-Kok",
            str(tmp_path / "kok"),
            "-Senaryo",
            senaryo,
            "-Girdi",
            str(gp),
            "-Cikti",
            str(cikti),
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=120,
    )
    assert "APARAT_HATASI" not in p.stdout, p.stdout + p.stderr
    veri = json.loads(cikti.read_text(encoding="utf-8-sig")) if cikti.exists() else None
    return p, veri


def _profil(tmp_path: Path, satir: str | None) -> None:
    d = tmp_path / "kok" / "app" / "deploy"
    d.mkdir(parents=True, exist_ok=True)
    govde = "# profil\nPEMF_API_HOST=0.0.0.0\n" + (f"{satir}\n" if satir is not None else "") + "PEMF_HEADLESS=1\n"
    (d / "device.env").write_text(govde, encoding="utf-8")
