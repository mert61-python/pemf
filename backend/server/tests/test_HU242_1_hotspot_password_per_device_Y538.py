# -*- coding: utf-8 -*-
"""HU-242.1 · Y538 (sahip 17-12, güvenlik) — PC hotspot (PEMF-Gateway) parolası CİHAZ BAŞINA; ürün kodunda / depoda açık değer YOK.

ÖLÇÜLEN (2.4.1, kullanım haritası `DENETIM\\HARITA` + grep): parola `backend/server/scripts/start_hotspot.ps1` varsayılanında açık ve HER kurulumda AYNI
(2026-08-04 kararı: ESP bobinleri 6-8 firmware'lerinde aynısını taşıyordu); ayrıca `setup_gateway.ps1` varsayılanı, `setup_services.ps1` /
`backend_service.py` / `auth.py` yorumları ve 3 testte aynı değer. Depo açık → kodu gören herkes kliniğin cihaz Wi-Fi'sine girebilir
(LAN'dan ACİL DURDUR uçları anahtarsız — tasarım gereği; eşleşmesiz LAN veri uçları LE1 ile kapalı).
KURAL: parola ilk açılışta KRİPTOGRAFİK rastgele üretilir (SHP-4: okunur — 5 kelime + 2 rakam; 2.4.2'de 16 karakter) ve hotspot.json'a yazılır (ProgramData,
yazılamazsa kullanıcının LOCALAPPDATA'sı); sonraki açılışlar dosyadan okur; parametre / ortam değişkeni önceliği AYNEN; Kapat / Kontrol
kipleri parola ÜRETMEZ; parola günlüğe ASLA yazılmaz. Cihaz ekranı (`/api/gateway/status`, YALNIZ loopback) SSID + parolayı gösterir —
telefon bu ağa onu girerek bağlanır. ESP firmware / telefon tarafı → TEZGÂH (ESP KAPALI; kodu silinmedi).
GERÇEK: betiğin işlevleri PARSER ile çıkarılıp pwsh'de koşar (sahte dosya kökleri — gerçek ProgramData'ya DOKUNULMAZ); uç TestClient.
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from pemf_testkit import cross as capraz
from pemf_testkit import kok

REPO = kok()
PS1 = REPO / "backend" / "server" / "scripts" / "start_hotspot.ps1"
PWSH = shutil.which("pwsh")
ESKI = "pemf" + "1234"  # 2.4.1'e dek kodda açık duran değer — kaynakta parçalı tutulur (bu testin kendisi de taşımaz)
# SHP-4 (2.4.3): okunur biçim — 5 sık Türkçe kelime + 2 rakam (ayrıntı: test_SHP4_hotspot_readable_password_qrcode.py)
OKUNUR = re.compile(r"^[a-z]{3,8}(-[a-z]{3,8}){4}-[0-9]{2}$")

pwsh_gerek = pytest.mark.skipif(
    (PWSH is None) and not capraz.ZORUNLU, reason="pwsh (PowerShell 7) yok — PS parçaları koşturulamaz"
)


def _ps_lit(s) -> str:
    return "'" + str(s).replace("'", "''") + "'"


def _pwsh(tmp_path: Path, govde: str, env: dict | None = None) -> subprocess.CompletedProcess:
    import os

    p = tmp_path / "kos.ps1"
    p.write_text(govde, encoding="utf-8-sig", newline="\n")
    ortam = {k: v for k, v in os.environ.items() if not k.startswith("PEMF_HOTSPOT_")}
    ortam.update(env or {})
    return subprocess.run(
        [PWSH, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(p)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=120,
        env=ortam,
    )


def _islevler(tmp_path: Path) -> str:
    """start_hotspot.ps1'den PARSER ile `New-PemfHotspotParolasi` + `Get-PemfHotspotKimligi` tanımları."""
    cikti = tmp_path / "islevler.txt"
    govde = f"""
$tokens = $null; $errors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile({_ps_lit(PS1)}, [ref]$tokens, [ref]$errors)
if ($errors.Count) {{ Write-Output ("PARSE-ERROR: " + (($errors | ForEach-Object {{ $_.Message }}) -join ' | ')); exit 3 }}
$f = @($ast.FindAll({{ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
    $n.Name -in @('New-PemfHotspotParolasi', 'Get-PemfHotspotKimligi') }}, $true))
if ($f.Count -ne 2) {{ Write-Output ("ISLEV-SAYISI=" + $f.Count); exit 4 }}
[System.IO.File]::WriteAllText({_ps_lit(cikti)}, (($f | ForEach-Object {{ $_.Extent.Text }}) -join "`n"), [System.Text.UTF8Encoding]::new($false))
Write-Output "OK"
"""
    r = _pwsh(tmp_path, govde)
    assert r.returncode == 0 and "OK" in r.stdout, f"işlevler çıkarılamadı (rc={r.returncode})\n{r.stdout}\n{r.stderr}"
    return cikti.read_text(encoding="utf-8")


def _coz(
    tmp_path: Path, dosyalar: list, *, uret: bool = True, ssid: str = "", parola: str = "", env: dict | None = None
):
    """Gerçek işlevlerle bir çözüm → (sonuç sözlüğü, günlük satırları)."""
    log = tmp_path / "hotspot.log"
    log.write_text("", encoding="utf-8")
    govde = f"""
$ErrorActionPreference = 'Continue'
function Log([string]$m) {{ Add-Content -LiteralPath {_ps_lit(log)} -Value $m -Encoding UTF8 }}
{_islevler(tmp_path)}
$k = Get-PemfHotspotKimligi -Ssid {_ps_lit(ssid)} -Pass {_ps_lit(parola)} -Dosyalar @({", ".join(_ps_lit(d) for d in dosyalar)}) `
    -VarsayilanSsid 'PEMF-Gateway' -Uret:${"true" if uret else "false"}
Write-Output ("SONUC=" + (@{{ ssid = $k.Ssid; pass = $k.Pass; kaynak = $k.Kaynak }} | ConvertTo-Json -Compress))
"""
    r = _pwsh(tmp_path, govde, env)
    assert r.returncode == 0, f"rc={r.returncode}\n{r.stdout}\n{r.stderr}"
    satir = [s for s in r.stdout.splitlines() if s.startswith("SONUC=")]
    assert satir, r.stdout
    return json.loads(satir[-1][len("SONUC=") :]), [s for s in log.read_text(encoding="utf-8-sig").splitlines() if s]


@pwsh_gerek
def test_KRITIK_ilk_acilista_RASTGELE_uretilir_KAYDEDILIR_sonra_dosyadan_okunur_gunlukte_YOK(tmp_path):
    a = tmp_path / "pd" / "PEMF_System" / "hotspot.json"
    b = tmp_path / "lad" / "PEMF_System" / "hotspot.json"
    k1, log1 = _coz(tmp_path, [a, b])
    assert k1["kaynak"] == "uretildi" and k1["ssid"] == "PEMF-Gateway", k1
    assert OKUNUR.fullmatch(k1["pass"]) and k1["pass"] != ESKI, k1
    assert a.is_file(), "üretilen parola hotspot.json'a KAYDEDİLMEDİ (her açılışta değişirdi)"
    assert (
        json.loads(a.read_text(encoding="utf-8-sig")) == {"ssid": "PEMF-Gateway", "pass": k1["pass"]} and not b.exists()
    )
    k2, log2 = _coz(tmp_path, [a, b])
    assert k2 == {"ssid": "PEMF-Gateway", "pass": k1["pass"], "kaynak": "dosya"}, "ikinci açılış parolayı DEĞİŞTİRDİ"
    assert not [s for s in log1 + log2 if k1["pass"] in s], "parola günlüğe yazıldı"
    assert any("URETILDI" in s for s in log1)


@pwsh_gerek
def test_KRITIK_her_cihazda_FARKLI_parola(tmp_path):
    parolalar = set()
    for i in range(4):
        d = tmp_path / f"cihaz{i}" / "hotspot.json"
        k, _ = _coz(tmp_path, [d])
        parolalar.add(k["pass"])
    assert len(parolalar) == 4, parolalar


@pwsh_gerek
def test_ProgramData_YAZILAMAZSA_kullanici_dosyasina_ikisi_de_yazilamazsa_GECICI_ve_UYARI(tmp_path):
    engel = tmp_path / "dosya_klasor_degil"
    engel.write_text("x", encoding="utf-8")
    yazilamaz = engel / "PEMF_System" / "hotspot.json"
    b = tmp_path / "lad" / "PEMF_System" / "hotspot.json"
    k, _ = _coz(tmp_path, [yazilamaz, b])
    assert k["kaynak"] == "uretildi" and b.is_file(), (k, "ikinci dosyaya KAYDEDİLMEDİ")
    assert json.loads(b.read_text(encoding="utf-8-sig"))["pass"] == k["pass"]
    k2, log = _coz(tmp_path, [yazilamaz, engel / "baska" / "hotspot.json"])
    assert k2["kaynak"] == "uretildi-kaydedilemedi" and OKUNUR.fullmatch(k2["pass"])
    assert any("KAYDEDILEMEDI" in s for s in log) and not [s for s in log if k2["pass"] in s]


@pwsh_gerek
def test_KAPAT_KONTROL_kipi_parola_URETMEZ_dosya_YAZMAZ_parametre_ortam_onceligi_AYNEN(tmp_path):
    a = tmp_path / "pd" / "hotspot.json"
    k, _ = _coz(tmp_path, [a], uret=False)
    assert not k["pass"] and k["kaynak"] == "yok" and k["ssid"] == "PEMF-Gateway" and not a.exists()
    k, _ = _coz(tmp_path, [a], parola="ParametreParola9", ssid="Klinik-AP")
    assert k == {"ssid": "Klinik-AP", "pass": "ParametreParola9", "kaynak": "parametre"} and not a.exists()
    k, _ = _coz(tmp_path, [a], env={"PEMF_HOTSPOT_PASS": "OrtamParola77", "PEMF_HOTSPOT_SSID": "Ortam-AP"})
    assert k == {"ssid": "Ortam-AP", "pass": "OrtamParola77", "kaynak": "ortam"} and not a.exists()
    a.parent.mkdir(parents=True, exist_ok=True)
    a.write_text("{bozuk", encoding="utf-8")
    k, log = _coz(tmp_path, [a], uret=False)
    assert not k["pass"] and any("okunamadi" in s for s in log)


def test_KRITIK_betik_ana_akisi_ISLEVI_kullanir_KAPAT_KONTROLde_uretmez_ve_eski_sabit_YOK():
    t = PS1.read_text(encoding="utf-8-sig")
    assert "LegacyPass" not in t and ESKI not in t
    assert re.search(r"\$kimlik = Get-PemfHotspotKimligi .*-Uret:\$parolaUret\n", t.replace("`\n", " ")), (
        "ana akış kimlik işlevini kullanmıyor"
    )
    # R4-A.1: açık hotspot'ta da üretilmez (davranış: test_R242R4_A1_open_hotspot_no_password_made_PS51.py)
    assert "$parolaUret = -not ($Kapat -or $Kontrol) -and $durum.Durum -ne 'sahip'\n" in t, (
        "ana akış Kapat / Kontrol kipinde ya da açık hotspot'ta parola ÜRETİYOR"
    )
    assert "$Pass = $kimlik.Pass" in t and "RandomNumberGenerator" in t


def test_KRITIK_depoda_eski_ACIK_parola_YOK_yalniz_CHANGELOG_tarihcesi():
    """Ürün kodu / betik / test / belge — izlenen HİÇBİR dosyada eski açık değer yok (CHANGELOG yalnız geçmiş sürümün notu)."""
    dosyalar = subprocess.run(
        ["git", "ls-files"], cwd=REPO, capture_output=True, text=True, encoding="utf-8"
    ).stdout.split("\n")
    bulunan = []
    for d in filter(None, dosyalar):
        p = REPO / d
        if d == "docs/CHANGELOG.md" or not p.is_file() or p.stat().st_size > 5_000_000:
            continue
        try:
            if ESKI.encode() in p.read_bytes():
                bulunan.append(d)
        except OSError:
            continue
    assert bulunan == [], bulunan


# ── cihaz ekranı (uç) ──────────────────────────────────────────────────────────────────────────────────────────────────────
@pytest.fixture
def uc(monkeypatch, tmp_path):
    import pemf_backend.security.auth as auth
    from pemf_backend.api import api_server, system_router

    monkeypatch.setattr(auth, "_require", True)
    for ad in (
        "PEMF_HOTSPOT",
        "PEMF_HOTSPOT_PASS",
        "PEMF_HOTSPOT_SSID",
    ):  # R4b-F.1: koşucu (ci-esi) PEMF_HOTSPOT=0 verir → (b) kolu
        monkeypatch.delenv(ad, raising=False)
    dosya = tmp_path / "PEMF_System" / "hotspot.json"
    monkeypatch.setattr(system_router, "_hotspot_dosyalari", lambda: [tmp_path / "yok" / "hotspot.json", dosya])
    return type("U", (), {"c": staticmethod(lambda adres: TestClient(api_server.app, client=adres)), "dosya": dosya})


def test_KRITIK_cihaz_EKRANI_ssid_ve_parolayi_gorur_LAN_ve_tunel_GORMEZ(uc):
    from pemf_backend.security import pairing as eslesme

    uc.dosya.parent.mkdir(parents=True)
    uc.dosya.write_text(json.dumps({"ssid": "PEMF-Gateway", "pass": "Kx7mQ2vR9tLp4Wn8"}), encoding="utf-8-sig")
    yerel = uc.c(("127.0.0.1", 52701)).get("/api/gateway/status").json()
    assert yerel["hotspotSsid"] == "PEMF-Gateway" and yerel["hotspotParola"] == "Kx7mQ2vR9tLp4Wn8"
    anahtar, _ = eslesme.eslestir("t")
    lan = uc.c(("192.168.137.70", 52702)).get("/api/gateway/status", headers={"X-API-Key": anahtar})
    assert lan.status_code == 200 and lan.json()["hotspotParola"] is None and lan.json()["hotspotSsid"] is None
    tunel = uc.c(("127.0.0.1", 52703)).get(
        "/api/gateway/status", headers={"X-API-Key": anahtar, "cf-connecting-ip": "203.0.113.7", "cf-ray": "9d-IST"}
    )
    assert tunel.status_code == 200 and tunel.json()["hotspotParola"] is None


def test_cihaz_ekrani_dosya_YOK_ya_da_BOZUK_ya_da_parolasiz_alanlar_None(uc, caplog):
    import logging

    y = uc.c(("127.0.0.1", 52704))
    assert y.get("/api/gateway/status").json()["hotspotParola"] is None
    uc.dosya.parent.mkdir(parents=True)
    uc.dosya.write_text("{bozuk", encoding="utf-8")
    with caplog.at_level(logging.WARNING, logger="system_router"):
        assert y.get("/api/gateway/status").json()["hotspotParola"] is None
    assert any("okunamadı" in r.getMessage() for r in caplog.records)
    uc.dosya.write_text(json.dumps({"ssid": "X"}), encoding="utf-8")
    assert y.get("/api/gateway/status").json()["hotspotParola"] is None


def test_hotspot_dosyalari_BETIKLE_AYNI_sira(monkeypatch, tmp_path):
    from pemf_backend.api import system_router

    monkeypatch.setenv("ProgramData", str(tmp_path / "pd"))
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "lad"))
    assert system_router._hotspot_dosyalari() == [
        tmp_path / "pd" / "PEMF_System" / "hotspot.json",
        tmp_path / "lad" / "PEMF_System" / "hotspot.json",
    ]
    t = PS1.read_text(encoding="utf-8-sig")
    assert "Join-Path $env:ProgramData 'PEMF_System\\hotspot.json'" in t
    assert "Join-Path $env:LOCALAPPDATA 'PEMF_System\\hotspot.json'" in t
