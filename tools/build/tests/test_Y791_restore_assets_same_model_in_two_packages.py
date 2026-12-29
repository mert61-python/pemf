# -*- coding: utf-8 -*-
"""Y791: `tools/release/restore_assets.ps1` aynı model iki profil paketinde de varken takılmaz.

ARIZA (ölçüldü): her profil paketi kendi ekranının BÜTÜN modellerini taşıdığı için bir dosya iki pakette de bulunur (vet ↔ home yüz /
hastalık, vet ↔ research retikülosit + ODAK). Betik paketleri `Expand-Archive` ile art arda açıyordu; `-Force` verilmezse ikinci paket
"already exists" ile düşer ve boş makinede kurulum yarıda kalırdı.

KURAL: içerik AYNIYSA geçilir · FARKLIYSA hiçbir şey yazmadan durur ve dosyayı söyler · `-Force` üzerine yazar.
Ölçüm ağsız: `Invoke-WebRequest` gölgesi D4.16 testiyle ortaktır (`pemf_testkit.shared.restore_assets_model_parts_D416`).
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import zipfile
from pathlib import Path

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit.shared.restore_assets_model_parts_D416 import _SARMAL, BETIK, MANIFEST_URL

_PS51 = shutil.which("powershell.exe") if os.name == "nt" else None
_KABUKLAR = [
    pytest.param("pwsh", marks=pytest.mark.skipif(not shutil.which("pwsh") and not capraz.ZORUNLU, reason="pwsh yok")),
    pytest.param(
        _PS51 or "powershell.exe",
        id="ps51",
        marks=pytest.mark.skipif(not _PS51 and not capraz.ZORUNLU, reason="Windows PowerShell 5.1 yalnız Windows'ta"),
    ),
]
ORTAK = "ai_models/ai_hub/feline_reticulocytes/yolov8s.onnx"
YALNIZ_VET = "ai_models/ai_hub/cat_thermal/termal.onnx"
YALNIZ_RESEARCH = "ai_models/ai_hub/em_petri/PetriNet_v3.onnx"


def _kos(tmp_path: Path, kabuk: str, *, research_ortak: bytes = b"ORTAK", force: bool = False):
    paket = tmp_path / "paket"
    paket.mkdir()
    icerikler = {
        "vet": {YALNIZ_VET: b"VET", ORTAK: b"ORTAK"},
        "research": {YALNIZ_RESEARCH: b"RESEARCH", ORTAK: research_ortak},
    }
    harita, profiller = {MANIFEST_URL: str(paket / "manifest.json")}, {}
    for ad, girdiler in icerikler.items():
        yol = paket / f"{ad}.zip"
        with zipfile.ZipFile(yol, "w") as z:
            for girdi, veri in girdiler.items():
                z.writestr(girdi, veri)
        url = f"https://paket.invalid/{ad}.zip"
        harita[url] = str(yol)
        profiller[ad] = {"url": url, "sha256": hashlib.sha256(yol.read_bytes()).hexdigest(), "size": 1}
    deps = paket / "base-deps.zip"
    with zipfile.ZipFile(deps, "w") as z:
        z.writestr("PEMF_Backend/_internal/ai_models/ai_hub/inference_cat_organ/models/c.onnx", b"ORGAN")
    katman = {"win-x64": {"deps": {"url": "https://paket.invalid/base-deps.zip", "sha256": "0" * 64, "size": 1}}}
    (paket / "manifest.json").write_text(json.dumps({"profiles": profiller, "layers": katman}), encoding="utf-8")
    (tmp_path / "harita.json").write_text(json.dumps(harita), encoding="utf-8")
    # Ortak sarmalayıcı yalnız "ad değer" çiftleri geçirir; liste (-Profiller) ve anahtar (-Force) için çağrı satırı burada yazılır.
    golge, ayrac, _ = _SARMAL.partition("$ad = @{}")
    assert ayrac, "ortak sarmalayıcının biçimi değişti"
    cagri = (
        "try { & $Betik -Profiller vet,research -DepsZipYolu $env:Y791_DEPS -KokOverride $env:Y791_KOK "
        f"-Force:${str(force).lower()}; exit 0 }} "
        'catch { Write-Output ("BETIK HATASI: " + $_.Exception.Message); exit 1 }\n'
    )
    sarmal = tmp_path / "sarmal.ps1"
    sarmal.write_text(golge + cagri, encoding="utf-8-sig")
    temp, kok = tmp_path / "temp", tmp_path / "kok"
    temp.mkdir()
    env = {**os.environ, "SAHTE_IWR_GUNLUK": str(tmp_path / "iwr.log"), "TEMP": str(temp), "TMP": str(temp)}
    env.update(Y791_DEPS=str(deps), Y791_KOK=str(kok))
    if kabuk != "pwsh":  # pwsh 7 → python → 5.1 zincirinde PSModulePath 5.1'in modül otomatik yüklemesini bozar
        env = {k: v for k, v in env.items() if k.upper() != "PSMODULEPATH"}
    komut = [kabuk, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(sarmal)]
    r = subprocess.run(
        [*komut, str(BETIK), str(tmp_path / "harita.json")],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
        timeout=180,
    )
    assert "GOLGE DEVREDE DEGIL" not in r.stdout, "Invoke-WebRequest gölgesi devreye girmedi (ağ koruması)"
    return r, kok / "assets" / "models"


@pytest.mark.parametrize("kabuk", _KABUKLAR)
def test_KRITIK_iki_pakette_de_olan_AYNI_dosya_kurulumu_DUSURMEZ(tmp_path, kabuk):
    r, modeller = _kos(tmp_path, kabuk)
    assert r.returncode == 0, f"ortak model dosyasında betik düştü:\n{r.stdout[-1200:]}\n{r.stderr[-600:]}"
    assert {ad: (modeller / ad).read_bytes() for ad in (YALNIZ_VET, YALNIZ_RESEARCH, ORTAK)} == {
        YALNIZ_VET: b"VET",
        YALNIZ_RESEARCH: b"RESEARCH",
        ORTAK: b"ORTAK",
    }
    assert "Geri yuklendi" in r.stdout


@pytest.mark.parametrize("kabuk", _KABUKLAR)
def test_KRITIK_ayni_yolda_FARKLI_icerik_hicbir_sey_yazmadan_DURDURUR(tmp_path, kabuk):
    r, modeller = _kos(tmp_path, kabuk, research_ortak=b"BASKA")
    assert r.returncode != 0, f"iki pakette farklı içerikli dosya sessizce geçti:\n{r.stdout[-1200:]}"
    assert "[research]" in r.stdout and "feline_reticulocytes/yolov8s.onnx" in r.stdout, r.stdout[-1200:]
    assert (modeller / ORTAK).read_bytes() == b"ORTAK", "var olan dosya -Force verilmeden değişti"
    assert not (modeller / YALNIZ_RESEARCH).exists(), "çakışan paketin öteki dosyaları yine de açıldı"


@pytest.mark.parametrize("kabuk", _KABUKLAR)
def test_Force_farkli_icerigin_UZERINE_yazar(tmp_path, kabuk):
    r, modeller = _kos(tmp_path, kabuk, research_ortak=b"BASKA", force=True)
    assert r.returncode == 0, f"{r.stdout[-1200:]}\n{r.stderr[-600:]}"
    assert (modeller / ORTAK).read_bytes() == b"BASKA" and (modeller / YALNIZ_RESEARCH).is_file()
