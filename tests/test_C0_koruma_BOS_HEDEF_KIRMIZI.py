# -*- coding: utf-8 -*-
"""C0 (istem 91 · Y364 · PLAN-C §b C0-3) — KOD KORUMA ZİNCİRİ: `KORUMALI_PAKET` tek sabit + 5 kapı BOŞ HEDEFTE KIRMIZI.

ARIZA (PLAN-C §b spec notu, ölçüldü): koruma kapılarının hepsi "korumalı dizinde düz .py kaldı mı" diye soruyordu. Dizin YOKSA ya da
boşsa (yanlış ad, taşınmış hedef, spec'in paketlemediği kaynak) cevap "hayır" → kapı YEŞİL. C'de ad `pemf_ai`ye dönerken bir kopyası
unutulsa koruma sessizce ölürdü. Düzeltme: beş kapı (compile_pyd, encrypt_sources, build_backend_exe.ps1, pyz_koruma_kapisi,
make_base_zip) adı `tools/build/paket_sozlesmesi.KORUMALI_PAKET`'ten okur ve hedef dizin VAR + korumalı modül > 0 iddia eder.
"""

from __future__ import annotations

import importlib.util
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from pemf_testkit import kok

KOK = kok()

import pyz_koruma_kapisi as pk  # noqa: E402
import sevk_agaci_ai_hub_kapisi as sk  # noqa: E402

from pemf_testkit import capraz  # noqa: E402
from tools.build import paket_sozlesmesi as ps  # noqa: E402


def _modul(ad: str, yol: Path):
    tanim = importlib.util.spec_from_file_location(ad, yol)
    m = importlib.util.module_from_spec(tanim)
    tanim.loader.exec_module(m)
    return m


def _dist(tmp: Path, *, hedef: bool = True, pyd: bool = True, duz: bool = False) -> Path:
    d = tmp / "dist" / "PEMF_Backend"
    (d / "_internal").mkdir(parents=True)
    if hedef:
        t = d / "_internal" / ps.KORUMALI_PAKET
        (t / "alt").mkdir(parents=True)
        (t / "__init__.py").write_text("", encoding="utf-8")
        if pyd:
            (t / "alt" / "modul.cp310-win_amd64.pyd").write_bytes(b"PYD")
        if duz:
            (t / "alt" / "acik.py").write_text("x = 1\n", encoding="utf-8")
    return d


# ── 1) compile_pyd ──────────────────────────────────────────────────────────────────────────────────────────────────────────
@pytest.fixture
def cpyd():
    capraz.paket_yoksa_atla("Cython", sebep="compile_pyd Cython ister (requirements-build, Y365)")
    return _modul("_c0_compile_pyd", KOK / "tools" / "build" / "compile_pyd.py")


def test_KRITIK_compile_pyd_hedef_YOKSA_KIRMIZI(cpyd, tmp_path, monkeypatch, capsys):
    d = _dist(tmp_path, hedef=False)
    monkeypatch.setattr(sys, "argv", ["compile_pyd.py", "--dist", str(d)])
    assert cpyd.main() == 2
    assert "korumalı paket hedefi YOK" in capsys.readouterr().out


def test_KRITIK_compile_pyd_hedef_BOSSA_KIRMIZI(cpyd, tmp_path, monkeypatch, capsys):
    d = _dist(tmp_path, pyd=False)
    monkeypatch.setattr(sys, "argv", ["compile_pyd.py", "--dist", str(d)])
    assert cpyd.main() == 2
    assert "hedef korumalı da değil" in capsys.readouterr().out


def test_KARSIT_compile_pyd_hedef_ZATEN_korumali_ise_GECER(cpyd, tmp_path, monkeypatch, capsys):
    d = _dist(tmp_path)
    monkeypatch.setattr(sys, "argv", ["compile_pyd.py", "--dist", str(d)])
    assert cpyd.main() == 0 and "Derlenecek modül yok" in capsys.readouterr().out
    monkeypatch.setattr(
        sys, "argv", ["compile_pyd.py", "--dist", str(_dist(tmp_path / "b", pyd=False)), "--only", "yok"]
    )
    assert cpyd.main() == 0, "--only süzgeci boş kalınca (bilinçli daraltma) kırmızı olmamalı"
    assert cpyd.hedefler(tmp_path / "olmayan") == []


# ── 2) encrypt_sources ──────────────────────────────────────────────────────────────────────────────────────────────────────
@pytest.fixture
def es(monkeypatch):
    monkeypatch.setenv("PEMF_SOURCE_KEY", "c0-test-parolasi")
    from tools.build import encrypt_sources

    return encrypt_sources


def test_KRITIK_encrypt_sources_hedef_YOKSA_KIRMIZI(es, tmp_path, monkeypatch, capsys):
    d = _dist(tmp_path, hedef=False)
    monkeypatch.setattr(sys, "argv", ["encrypt_sources.py", "--dist", str(d)])
    assert es.main() == 2
    assert "şifreleme hedefi YOK" in capsys.readouterr().out
    assert es.DEFAULT_TARGETS == [f"_internal/{ps.KORUMALI_PAKET}"]


def test_KRITIK_encrypt_sources_hedef_BOSSA_KIRMIZI(es, tmp_path, monkeypatch, capsys):
    d = _dist(tmp_path, pyd=False)
    monkeypatch.setattr(sys, "argv", ["encrypt_sources.py", "--dist", str(d)])
    assert es.main() == 2
    assert "hedef korumalı da değil" in capsys.readouterr().out


def test_KARSIT_encrypt_sources_hedef_ZATEN_korumali_ise_GECER(es, tmp_path, monkeypatch, capsys):
    d = _dist(tmp_path)
    monkeypatch.setattr(sys, "argv", ["encrypt_sources.py", "--dist", str(d)])
    assert es.main() == 0 and "Şifrelenecek dosya bulunamadı" in capsys.readouterr().out


# ── 3) pyz_koruma_kapisi (düz .py ölçütü) ───────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_pyz_kapisi_duz_py_olcutu_BOS_HEDEFTE_KIRMIZI(tmp_path, monkeypatch, capsys):
    assert pk.hedef_bos_mu(_dist(tmp_path / "a", hedef=False), ps.KORUMALI_PAKET).startswith("sevk agacinda")
    assert "BOS" in pk.hedef_bos_mu(_dist(tmp_path / "b", pyd=False), ps.KORUMALI_PAKET)
    assert (
        pk.hedef_bos_mu(_dist(tmp_path / "c", pyd=False, duz=True), ps.KORUMALI_PAKET) is None
    )  # düz .py ölçütü kırmızı verir
    assert pk.hedef_bos_mu(_dist(tmp_path / "d"), ps.KORUMALI_PAKET) is None
    for ad, d, rc in (("bos", _dist(tmp_path / "e", pyd=False), 1), ("dolu", _dist(tmp_path / "f"), 0)):
        monkeypatch.setattr(sys, "argv", ["pyz_koruma_kapisi.py", "--yalniz-duz-py", str(d)])
        assert pk.main() == rc, ad
    assert "BOS" in capsys.readouterr().out


def test_KRITIK_pyz_kapisi_varsayilan_paket_TEK_SABITTEN(monkeypatch, tmp_path, capsys):
    exe = tmp_path / "x.exe"
    exe.write_bytes(b"EXE")
    monkeypatch.setattr(pk, "pyz_toc", lambda _e: {"servers.api": 1})
    monkeypatch.setattr(
        sys, "argv", ["pyz_koruma_kapisi.py", str(exe), "--duz-py-de-kontrol", str(_dist(tmp_path, pyd=False))]
    )
    assert pk.main() == 1 and "BOS" in capsys.readouterr().out, "--duz-py-de-kontrol boş hedefte yeşil kaldı"
    monkeypatch.setattr(pk, "pyz_toc", lambda _e: {f"{ps.KORUMALI_PAKET}.gizli": 1})
    monkeypatch.setattr(sys, "argv", ["pyz_koruma_kapisi.py", str(exe)])
    assert pk.main() == 1 and f"'{ps.KORUMALI_PAKET}' girisi VAR" in capsys.readouterr().out


# ── 4) sevk ağacı kapısı (kaynak ↔ sevk, adlar tek sabitten) ────────────────────────────────────────────────────────────────
def test_sevk_kapisi_adlari_TEK_SABITTEN(tmp_path, monkeypatch, capsys):
    kaynak = tmp_path / "kok" / ps.KORUMALI_KAYNAK / "alt"
    kaynak.mkdir(parents=True)
    (kaynak / "modul.py").write_text("x = 1\n", encoding="utf-8")
    d = _dist(tmp_path)
    monkeypatch.setattr(sys, "argv", ["sevk", str(d), "--kok", str(tmp_path / "kok")])
    assert sk.main() == 0 and "hepsi sevk agacinda var" in capsys.readouterr().out
    monkeypatch.setattr(sys, "argv", ["sevk", str(_dist(tmp_path / "b", hedef=False)), "--kok", str(tmp_path / "kok")])
    assert sk.main() == 1 and f"sevk agacinda {ps.KORUMALI_PAKET} yok" in capsys.readouterr().out
    monkeypatch.setattr(sys, "argv", ["sevk", str(d), "--kok", str(tmp_path / "bos_kok")])
    assert sk.main() == 1 and f"kaynak {ps.KORUMALI_KAYNAK} bos okundu" in capsys.readouterr().out


def test_KRITIK_sevk_kapisi_PAKETE_GIRMEYEN_modulu_YOLUYLA_KIRMIZI(tmp_path, monkeypatch, capsys):
    """Kapının asıl işi: kaynakta olup sevk ağacında olmayan modül (geç içe aktarılan özellik sahada SESSİZCE ölürdü)."""
    kaynak = tmp_path / "kok" / ps.KORUMALI_KAYNAK / "alt"
    kaynak.mkdir(parents=True)
    for ad in ("modul", *(f"dusen_{i:02d}" for i in range(16))):
        (kaynak / f"{ad}.py").write_text("x = 1\n", encoding="utf-8")
    monkeypatch.setattr(sys, "argv", ["sevk", str(_dist(tmp_path)), "--kok", str(tmp_path / "kok")])
    assert sk.main() == 1
    cikti = capsys.readouterr().out
    assert f"OLMAYAN 16 {ps.KORUMALI_PAKET} modulu" in cikti and "... (+1)" in cikti
    assert f"{ps.KORUMALI_KAYNAK}/alt/dusen_00.py" in cikti and "alt/modul.py" not in cikti


# ── 5) make_base_zip (paket kapısı) ─────────────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_make_base_zip_korumali_hedef_BOSSA_PAKETLEMEZ(tmp_path):
    from pemf_testkit.ortak import make_base_zip_single_truth as mbz

    dist = mbz._sahte_dist(tmp_path)
    (
        dist / "_internal" / "pemf_ai" / "model.pyd"
    ).unlink()  # yalnız __init__.py kalır → düz .py YOK ama korumalı modül de YOK
    r = mbz._calistir(dist, cikti=tmp_path / "out")
    assert r.returncode == 1, f"boş korumalı hedefle paketleme GEÇTİ:\n{r.stdout[-1500:]}"
    assert "korumali paket BOS DEGIL" in r.stdout and "FAIL" in r.stdout
    dist2 = mbz._sahte_dist(tmp_path / "karsit")
    r2 = mbz._calistir(dist2, cikti=tmp_path / "out2")
    assert r2.returncode == 0, r2.stdout[-1500:]


# ── build_backend_exe.ps1: yeni kapı çağrısı + çıkış denetimi (D428 sürücü deseni) ────────────────────────────────────────
_SURUCU = r"""
param([string]$Betik, [string]$Cikti)
$ErrorActionPreference = 'Stop'
$tokens = $null; $errs = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($Betik, [ref]$tokens, [ref]$errs)
if ($errs) { throw "ayrıştırılamadı: $($errs | Out-String)" }
function Info { }
function Warn { }
function Die($m) { throw "DIE: $m" }
function SahtePy { $global:LASTEXITCODE = $global:KOD }
$PY = 'SahtePy'; $GuiRoot = 'C:\yok_kok'; $dist = 'C:\yok_kok\dist'; $kp = 'pemf_ai'
$cagri = @($ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.CommandAst] -and
    $n.InvocationOperator -eq 'Ampersand' -and $n.CommandElements[0].Extent.Text -eq '$PY' -and
    $n.Extent.Text -match 'paket_sozlesmesi\.py.*koruma-denetle' }, $true))
$k = [ordered]@{ cagri = $cagri.Count; sonraki = $null; die = [ordered]@{}; bos_hedef_die = $false }
if ($cagri.Count -eq 1) {
    $deyim = $cagri[0].Parent; $liste = @($deyim.Parent.Statements); $i = [array]::IndexOf($liste, $deyim)
    $sonraki = $liste[$i + 1]; $k.sonraki = $sonraki.GetType().Name
    $sb = [scriptblock]::Create($deyim.Extent.Text + "`n" + $sonraki.Extent.Text)
    foreach ($kod in 0, 1, 2, -1073741819) {
        $global:KOD = $kod; $global:LASTEXITCODE = 0
        try { & $sb; $k.die["$kod"] = 'gecti' } catch { $k.die["$kod"] = if ("$_" -like 'DIE:*') { 'die' } else { "hata: $_" } }
    }
}
$hedef = @($ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.IfStatementAst] -and
    $n.Clauses[0].Item1.Extent.Text -match 'Test-Path -LiteralPath "\$dist\\PEMF_Backend\\_internal\\\$kp" -PathType Container' }, $true))
if ($hedef.Count -eq 1) {
    try { & ([scriptblock]::Create($hedef[0].Extent.Text)); $k.bos_hedef_die = $false } catch { $k.bos_hedef_die = ("$_" -like 'DIE:*') }
}
$k | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $Cikti -Encoding UTF8
"""


@pytest.mark.skipif(sys.platform != "win32", reason="pwsh derleme betiği yalnız Windows")
def test_KRITIK_build_betigi_koruma_denetle_SIFIR_DISI_cikista_DURUR_ve_bos_hedefte_DURUR(tmp_path):
    from pemf_testkit.ortak.build_AI_kapisi_KENDI_SURECINE_bagli_ve_kapi_kosullari_D428 import _pwsh

    surucu, cikti = tmp_path / "s.ps1", tmp_path / "k.json"
    surucu.write_text(_SURUCU, encoding="utf-8-sig")
    r = _pwsh(surucu, str(KOK / "tools" / "build" / "build_backend_exe.ps1"), str(cikti))
    assert r.returncode == 0 and cikti.exists(), f"sürücü koşmadı:\n{r.stdout[-1200:]}\n{r.stderr[-1200:]}"
    k = json.loads(cikti.read_text(encoding="utf-8-sig"))
    assert k["cagri"] == 1 and k["sonraki"] == "IfStatementAst", k
    assert k["die"] == {"0": "gecti", "1": "die", "2": "die", "-1073741819": "die"}, k["die"]
    assert k["bos_hedef_die"] is True, "korumalı paket hedefi yokken build betiği DURMADI"


def test_koruma_uzantilari_ve_sayim(tmp_path):
    assert ps.KORUMALI_UZANTILAR == (".pyd", ".pyenc", ".so")
    d = _dist(tmp_path, pyd=True, duz=True)
    sorun = ps.koruma_denetle(d)
    assert len(sorun) == 1 and "korumasız düz .py 1" in sorun[0]
    assert os.path.basename(str(ps.korumali_hedef(d))) == ps.KORUMALI_PAKET


@pytest.mark.parametrize(
    "dosya",
    ["tools/build/compile_pyd.py", "tools/build/pyz_koruma_kapisi.py", "tools/build/sevk_agaci_ai_hub_kapisi.py"],
)
def test_betik_DOGRUDAN_kosulunca_depo_kokunu_yola_ekler_ve_sozlesmeyi_bulur(dosya, monkeypatch):
    """`python tools/build/compile_pyd.py` (PYTHONPATH'siz) → depo kökü sys.path'te değil: betik kendisi ekler, sözleşme bulunur."""
    if dosya.endswith("compile_pyd.py"):
        capraz.paket_yoksa_atla("Cython", sebep="compile_pyd Cython ister (requirements-build, Y365)")
    temiz = [p for p in sys.path if Path(p or ".").resolve() != KOK]
    monkeypatch.setattr(sys, "path", temiz)
    monkeypatch.delitem(sys.modules, "tools.build.paket_sozlesmesi", raising=False)
    monkeypatch.delitem(sys.modules, "tools.build", raising=False)
    m = _modul("_c0_dogrudan_" + Path(dosya).stem, KOK / dosya)
    assert m.KORUMALI_PAKET == ps.KORUMALI_PAKET and str(KOK) in sys.path


def test_KARSIT_pyz_kapisi_PYZ_temiz_duz_py_istenmezse_GECER(monkeypatch, tmp_path, capsys):
    exe = tmp_path / "x.exe"
    exe.write_bytes(b"EXE")
    monkeypatch.setattr(pk, "pyz_toc", lambda _e: {"servers.api": 1})
    monkeypatch.setattr(sys, "argv", ["pyz_koruma_kapisi.py", str(exe)])
    assert pk.main() == 0 and "PYZ temiz" in capsys.readouterr().out


def test_KARSIT_pyz_kapisi_DOLU_hedefte_duz_py_olcutune_GECER(monkeypatch, tmp_path, capsys):
    exe = tmp_path / "x.exe"
    exe.write_bytes(b"EXE")
    monkeypatch.setattr(pk, "pyz_toc", lambda _e: {"servers.api": 1})
    for ad, d, rc, metin in (
        ("dolu", _dist(tmp_path / "a"), 0, "koruma GERCEKTEN etkin"),
        ("dolu+duz", _dist(tmp_path / "b", duz=True), 1, "korumasiz duz .py var"),
    ):
        monkeypatch.setattr(sys, "argv", ["pyz_koruma_kapisi.py", str(exe), "--duz-py-de-kontrol", str(d)])
        assert pk.main() == rc, ad
        assert metin in capsys.readouterr().out, ad


def test_KRITIK_compile_pyd_hedef_YOKKEN_only_suzgeci_de_KIRMIZI(cpyd, tmp_path, monkeypatch, capsys):
    """`--only` daraltması boş listeyi meşru sayar (yukarıdaki KARŞIT) — ama hedef dizin HİÇ yoksa daraltma onu örtmemeli."""
    d = _dist(tmp_path, hedef=False)
    monkeypatch.setattr(sys, "argv", ["compile_pyd.py", "--dist", str(d), "--only", "yok"])
    assert cpyd.main() == 2
    assert "korumalı paket hedefi YOK" in capsys.readouterr().out
