# -*- coding: utf-8 -*-
"""`test_D3_07_setup_services_AT_REST_profilden_BAGIMSIZ` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

from pemf_testkit.ortak.setup_services_firewall_kaniti import _extract_function, _pwsh_file


def durum_ucu_siniflanir(tmp_path, yanit, beklenen) -> None:
    """Kapının gövdesi (aparat testi de yüklü `PS1` kopyasıyla bunu koşar)."""
    func = _extract_function(tmp_path, "Test-PemfAtRestDurumu")
    body = f"""
function Invoke-RestMethod {{ [CmdletBinding()] param($Uri, $TimeoutSec) {yanit} }}
function Start-Sleep {{ param($Seconds) }}
{func}
Write-Output ("DURUM=" + (Test-PemfAtRestDurumu 48123 -Deneme 2 -BeklemeSn 0))
"""
    r = _pwsh_file(tmp_path, "d307.ps1", body)
    assert r.returncode == 0, r.stdout + r.stderr
    assert f"DURUM={beklenen}" in r.stdout, r.stdout + r.stderr
