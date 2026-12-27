# -*- coding: utf-8 -*-
"""`test_restore_assets_MODEL_PARCALARI_D416` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

from pemf_testkit import kok

KOK = kok()
BETIK = KOK / "tools" / "release" / "restore_assets.ps1"
MANIFEST_URL = "https://github.com/mert61-python/pemf-update/releases/download/client-app-v1.8.0/manifest.json"
_SARMAL = r"""
param([string]$Betik, [string]$Harita, [Parameter(ValueFromRemainingArguments = $true)][string[]]$Kalan)
$ErrorActionPreference = 'Stop'
$global:SAHTE_HARITA = @{}
(Get-Content -Raw -LiteralPath $Harita | ConvertFrom-Json).psobject.Properties | ForEach-Object { $global:SAHTE_HARITA[$_.Name] = $_.Value }
function global:Invoke-WebRequest {
  param([string]$Uri, [string]$OutFile, [switch]$UseBasicParsing, [int]$TimeoutSec)
  Add-Content -LiteralPath $env:SAHTE_IWR_GUNLUK -Value ("IWR " + $Uri + " -> " + $OutFile)
  if (-not $global:SAHTE_HARITA.ContainsKey($Uri)) { throw "SAHTE IWR: haritada olmayan adres (ag YOK): $Uri" }
  $yerel = $global:SAHTE_HARITA[$Uri]
  if ($OutFile) { Copy-Item -LiteralPath $yerel -Destination $OutFile -Force; return }
  return [pscustomobject]@{ Content = (Get-Content -Raw -LiteralPath $yerel) }
}
if ((Get-Command Invoke-WebRequest).CommandType -ne 'Function') { Write-Output 'GOLGE DEVREDE DEGIL'; exit 99 }
$ad = @{}
for ($i = 0; $i -lt $Kalan.Count; $i += 2) { $ad[$Kalan[$i].TrimStart('-')] = $Kalan[$i + 1] }  # dizi yayması adları konumsal geçirir
try { & $Betik @ad; exit 0 } catch { Write-Output ("BETIK HATASI: " + $_.Exception.Message); exit 1 }
"""
