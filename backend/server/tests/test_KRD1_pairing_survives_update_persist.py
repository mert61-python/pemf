# -*- coding: utf-8 -*-
"""KRD-1 KALICI KAPI (istem 136 G1; sahip 21-12: "her güncellemede böyle mi olacak, kullanıcı dostu değil") — uygulama / paket
güncellemesinden sonra EŞLEŞME SÜRER. Yayın öncesi koşar (her tam süit; CI).

Backend yarısı (telefon yarısı: frontend/ui `discovery.R4A4_KRD1.keyRing.test.ts` — halka / anahtar / kimlik depolama adları + eski
tek yuvanın göçü):
- eşleştirme kaydı (`eslesmis_cihazlar.json`) ve cihaz Wi-Fi'si (`hotspot.json`) VERİ KÖKÜNDE / ProgramData'da durur, güncellemenin
  değiştirdiği paket köklerinde (kurulum kökünün `runtime` ağacı — takasla değişir; `make_base_zip.APP_ROOTS` + `ADD_SCRIPTS` onun içinde)
  DEĞİL. INC-G1-10 (G1 erken incelemesi G1-KRD1-T1): bu yarı METİN arıyordu (`_dosya() == get_app_data_directory()/…` totolojisi + ps1
  düzenli ifadesi + sabitlerde yasak kelime) → veri kökünü kurulum altına çözen bir değişiklik kapıyı kırmızıya çevirmiyordu, aynı yolun
  başka yazımı ise yanlış kırmızı veriyordu. Artık yollar GERÇEKTEN çözülür: temiz alt süreçte `get_app_data_directory()` +
  `eslesme._dosya()` (başlatıcının iki kipi: `PEMF_DATA_DIR` yok / `%PROGRAMDATA%/PEMF_System` — `launcher/core/src/install.rs`
  `machine_data_dir`), betiğin `$HotspotConf` ataması PowerShell sözdizimi ağacından alınıp sahte ProgramData ile DEĞERLENDİRİLİR;
- güncelleme sonrası açılış (önbellek boş, açılış geçişi `_lan_erisim_gecisi` İKİ kez — güncelleme + sonraki açılış) eşleşmiş telefonun
  anahtarını geçersiz KILMAZ; genel anahtar en çok BİR kez yenilenir (işaret kayıtta kalır).
GERÇEK: `pemf_backend.security.pairing` (geçici veri kökü), `pemf_backend.security.auth.check_token`, `backend_service._lan_erisim_gecisi`, uygulama (TestClient).
Sahte EN ALT: eşleştirme kodu değeri + sır deposu yazımı (gerçek kasa AÇILMAZ).
"""

from __future__ import annotations

import ast
import json
import logging
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from pemf_testkit import kok

KOK = kok()
KOD = "K7M2Q9XA"
LAN = ("192.168.137.20", 52001)


@pytest.fixture
def o(monkeypatch, tmp_path):
    import pemf_backend.security.auth as auth
    from pemf_backend.api import api_server
    from pemf_backend.common import path_utils
    from pemf_backend.security import pairing as eslesme
    from pemf_backend.security import secrets_manager as sm

    monkeypatch.delenv("PEMF_API_TOKEN", raising=False)
    monkeypatch.setattr(auth, "_require", True)
    monkeypatch.setattr(auth, "_loopback_only_bind", lambda: False)
    monkeypatch.setattr(eslesme, "_dosya_yolu", tmp_path / eslesme.KAYIT_ADI)
    eslesme._sifirla_test_icin()
    sirlar = {"pairing_code": KOD, "api_token": "genel-eski"}
    monkeypatch.setattr(sm, "get_secret", lambda k, *a, **kw: sirlar.get(k))
    monkeypatch.setattr(sm, "set_secret", lambda k, v, *a, **kw: sirlar.__setitem__(k, v))
    monkeypatch.setattr(auth, "_token", "genel-eski", raising=False)
    monkeypatch.setattr(path_utils, "get_pairing_code", lambda: KOD)
    try:
        yield type("O", (), {"api": api_server, "es": eslesme, "auth": auth, "sirlar": sirlar, "tmp": tmp_path})
    finally:
        eslesme._sifirla_test_icin()


def _liste_degeri(dosya: Path, ad: str) -> list:
    for dugum in ast.parse(dosya.read_text(encoding="utf-8")).body:
        if isinstance(dugum, ast.Assign) and any(isinstance(h, ast.Name) and h.id == ad for h in dugum.targets):
            # Liste yalnız sabitlerden oluşmuyor (ifadeler var) → içindeki TÜM metin sabitleri (kök yolları).
            return [n.value for n in ast.walk(dugum.value) if isinstance(n, ast.Constant) and isinstance(n.value, str)]
    raise AssertionError(f"{ad} bulunamadı: {dosya}")


def test_KRITIK_guncelleme_sonrasi_acilis_ESLESMIS_telefonun_anahtarini_gecersiz_KILMAZ(o):
    from pemf_backend.backend_service import _lan_erisim_gecisi

    r = TestClient(o.api.app, client=LAN).post("/api/auth/exchange", json={"code": KOD, "ad": "Telefon A"})
    assert r.status_code == 200, r.text[:200]
    anahtar = r.json()["token"]
    log = logging.getLogger("krd1")
    for _ in range(2):  # güncellemeden sonraki ilk açılış + bir sonraki açılış
        o.es._sifirla_test_icin()  # süreç yeniden başladı: bellek önbelleği boş, kayıt diskten okunur
        _lan_erisim_gecisi(log)
        assert o.auth.check_token(anahtar), "güncelleme sonrası açılış eşleşmiş telefonun anahtarını geçersiz kıldı"
        r = TestClient(o.api.app, client=LAN).get("/api/system/info", headers={"X-API-Key": anahtar})
        assert r.status_code == 200, (r.status_code, r.text[:200])  # telefonun anahtar sınadığı uç (kimlik ister)
    assert o.es.genel_anahtari_bir_kez_yenile() == "atlandi:yapildi"  # genel anahtar en çok BİR kez yenilendi


_VERI_TURU = """
import json, os, sys
sys.path.insert(0, os.path.join(sys.argv[1], "backend", "server", "src"))
from pemf_backend.common import path_utils
from pemf_backend.security import pairing as eslesme
print(json.dumps({"veri": str(path_utils.get_app_data_directory()), "eslesme": str(eslesme._dosya())}))
"""


def _sahte_makine(tmp: Path) -> dict:
    """Sahte kullanıcı + makine kökleri (gerçek APPDATA / ProgramData'ya DOKUNULMAZ) ve başlatıcının kurulum kökü."""
    ev = tmp / "ev"
    kokler = {
        "USERPROFILE": ev,
        "HOME": ev,
        "APPDATA": ev / "AppData" / "Roaming",
        "LOCALAPPDATA": ev / "AppData" / "Local",
        "PROGRAMDATA": tmp / "ProgramData",
    }
    for k in kokler.values():
        k.mkdir(parents=True, exist_ok=True)
    kokler["KURULUM"] = ev / "AppData" / "Local" / "PEMF Vet Client"  # install.rs default_install_root
    return kokler


def _cozulen_veri_yollari(kokler: dict, veri_dizini: Path | None) -> dict:
    ortam = {k: v for k, v in os.environ.items() if not k.startswith("PEMF_")}
    ortam.update({k: str(v) for k, v in kokler.items() if k != "KURULUM"})
    ortam["ProgramData"] = str(kokler["PROGRAMDATA"])
    if veri_dizini is not None:
        ortam["PEMF_DATA_DIR"] = str(veri_dizini)
    r = subprocess.run(
        [sys.executable, "-X", "utf8", "-c", _VERI_TURU, str(KOK)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=120,
        env=ortam,
    )
    assert r.returncode == 0, r.stderr[-800:]
    return {k: Path(v) for k, v in json.loads(r.stdout.strip().splitlines()[-1]).items()}


def _guncellemenin_degistirdigi_kokler(kurulum: Path) -> list[Path]:
    """Güncelleme `runtime`ı takaslar (`runtime.new` → `runtime`, eski `runtime.old`); paket kökleri onun içinde."""
    paket = KOK / "tools" / "build" / "make_base_zip.py"
    runtime = kurulum / "runtime"
    kokler = [runtime, kurulum / "runtime.new", kurulum / "runtime.old", kurulum / "cache"]
    kokler += [runtime / k for k in _liste_degeri(paket, "APP_ROOTS")]
    kokler += [runtime / "PEMF_Backend" / k for k in _liste_degeri(paket, "ADD_SCRIPTS")]
    return kokler


def _icinde_mi(yol: Path, kok: Path) -> bool:
    try:
        yol.resolve().relative_to(kok.resolve())
        return True
    except ValueError:
        return False


@pytest.mark.parametrize("kip", ["PEMF_DATA_DIR_yok", "makine_geneli_ProgramData"])
def test_KRITIK_eslesme_kaydi_VERI_KOKUNDE_cozulur_guncellemenin_degistirdigi_koklerde_DEGIL(tmp_path, kip):
    kokler = _sahte_makine(tmp_path)
    veri_dizini = kokler["PROGRAMDATA"] / "PEMF_System" if kip == "makine_geneli_ProgramData" else None
    yollar = _cozulen_veri_yollari(kokler, veri_dizini)
    assert yollar["eslesme"] == yollar["veri"] / "eslesmis_cihazlar.json"
    beklenen_kok = veri_dizini if veri_dizini is not None else kokler["APPDATA"]
    assert _icinde_mi(yollar["veri"], beklenen_kok), (kip, yollar["veri"])
    sizan = [
        str(k)
        for k in _guncellemenin_degistirdigi_kokler(kokler["KURULUM"])
        for y in yollar.values()
        if _icinde_mi(y, k)
    ]
    assert not sizan, (
        f"eşleşme kaydı güncellemenin değiştirdiği kökte ({kip}): {sizan} — güncelleme telefonların eşleşmesini siler"
    )


def test_KRITIK_dagitim_ortam_dosyalarinin_veri_koku_kurulum_kokunun_DISINDA():
    """Servis (Inno) dağıtımı veri kökünü `infra/deploy/{device,server}.env`'den alır (backend .env yüklemez — NSSM verir); değer makine geneli
    ProgramData kökü olmalı, kurulum (`runtime`) ağacı değil. Yol SALT karşılaştırılır (gerçek ProgramData'ya yazılmaz)."""
    for ad in ("device.env", "server.env"):
        satirlar = (KOK / "infra" / "deploy" / ad).read_text(encoding="utf-8").splitlines()
        deger = [s.split("=", 1)[1].strip() for s in satirlar if s.startswith("PEMF_DATA_DIR=")]
        assert len(deger) == 1, (ad, deger)
        parcalar = [p.lower() for p in deger[0].replace("/", "\\").split("\\") if p]
        assert parcalar[1:] == ["programdata", "pemf_system"], (ad, deger[0])


_HOTSPOT_YOLU = r"""
$tokens = $null; $errors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($env:KRD1_PS1, [ref]$tokens, [ref]$errors)
if ($errors.Count) { Write-Output 'PARSE-ERROR'; exit 3 }
$atama = @($ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.AssignmentStatementAst] -and
    $n.Left.Extent.Text -eq '$HotspotConf' }, $false))
if ($atama.Count -ne 1) { Write-Output ('ATAMA-SAYISI=' + $atama.Count); exit 4 }
$deger = Invoke-Expression $atama[0].Right.Extent.Text
Write-Output ('YOL=' + $deger)
"""


@pytest.mark.skipif(
    os.name != "nt", reason="Windows yok"
)  # platform atlaması (D5: eser yokluğuna bağlı ham atlama YASAK)
def test_KRITIK_hotspot_json_yolu_GERCEKTEN_ProgramData_altina_cozulur_kurulum_kokune_DEGIL(tmp_path):
    kokler = _sahte_makine(tmp_path)
    betik = tmp_path / "yol.ps1"
    betik.write_text(_HOTSPOT_YOLU, encoding="utf-8-sig", newline="\n")
    ortam = {k: v for k, v in os.environ.items() if not k.startswith("PEMF_")}
    ortam.update({k: str(v) for k, v in kokler.items() if k != "KURULUM"})
    ortam.update(
        {
            "ProgramData": str(kokler["PROGRAMDATA"]),
            "KRD1_PS1": str(KOK / "backend" / "server" / "scripts" / "start_hotspot.ps1"),
        }
    )
    kabuk = shutil.which("pwsh") or shutil.which("powershell")
    r = subprocess.run(
        [kabuk, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(betik)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=120,
        env=ortam,
    )
    satir = [s for s in r.stdout.splitlines() if s.startswith("YOL=")]
    assert r.returncode == 0 and satir, (r.returncode, r.stdout[-400:], r.stderr[-400:])
    yol = Path(satir[0][4:])
    assert yol.name == "hotspot.json"
    assert _icinde_mi(yol, kokler["PROGRAMDATA"]), (
        f"hotspot.json ProgramData'dan taşındı ({yol}) — güncelleme cihaz Wi-Fi parolasını (telefonların bağlantısını) sıfırlayabilir"
    )
    sizan = [str(k) for k in _guncellemenin_degistirdigi_kokler(kokler["KURULUM"]) if _icinde_mi(yol, k)]
    assert not sizan, sizan
