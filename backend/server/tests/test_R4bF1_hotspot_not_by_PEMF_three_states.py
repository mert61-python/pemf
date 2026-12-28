# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""R4b-F.1 (R242 R4b bağımsız inceleme, DÜŞÜK → 2.4.3 E:G4a): hotspot'u PEMF AÇMADIYSA cihaz ekranı "Bu Wi-Fi hâlâ önceki parolasıyla
açık … PEMF Vet Client'ı kapatıp yeniden açın" diyordu — bu yol SONUÇ VERMEZ. R242 `F_sonda` ölçümü: üç durumun üçünde de
`hotspotParolaBekliyor: true`. Üç durum AYRI AYRI:
 (a) kullanıcı Windows'ta KENDİ adıyla hotspot açmış: betik "zaten aktif" deyip çıkar, `-Kapat` "baska SSID — dokunulmadi" der → betik açık
     AP'nin adını YALNIZ OKUR, PEMF'in değilse `hotspot_durum.json`a yazar; uç `hotspotYabanciSsid` verir — PEMF parolası ve "bekliyor" YOK.
 (b) `PEMF_HOTSPOT=0` (yalnız ev sahibi kurulumu / operatör kapattı): betik hiç koşmaz → uç `hotspotPemfAcmiyor`, parola / bekliyor YOK.
 (c) parola `PEMF_HOTSPOT_PASS`tan: betik hotspot.json YAZMAZ → uç betikle AYNI öncelikle (ortam → dosya) okur, UYGULANAN parolayı gösterir.
LAN / tünel istemcisi hiçbirini görmez (yalnız cihazın kendi ekranı). Arayüz: `GatewayStatusPanel.R4bF1.states3.test.tsx`.
GERÇEK: betik işlevleri Windows PowerShell 5.1'de (ürünün kabuğu) PARSER ile çıkarılıp koşar; tam betik sahte ağ / süreç sınırıyla koşar
(WinRT yok → ad okunamaz → dosyaya DOKUNULMAZ); GERÇEK hotspot'a / ProgramData'ya dokunulmaz (geçici dizinler).
"""

from __future__ import annotations

import json
import logging
import os
import re
import subprocess
from pathlib import Path
from types import SimpleNamespace

import pytest

from pemf_testkit import kok

KOK = kok()
BETIK = KOK / "backend" / "server" / "scripts" / "start_hotspot.ps1"
PS51 = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32" / "WindowsPowerShell" / "v1.0" / "powershell.exe"
ps51_gerek = pytest.mark.skipif(os.name != "nt", reason="Windows yok")
ORTAM_ATLA = ("PROGRAMDATA", "LOCALAPPDATA", "PSMODULEPATH", "PEMF_HOTSPOT_PASS", "PEMF_HOTSPOT_SSID", "PEMF_HOTSPOT")


def _lit(s) -> str:
    return "'" + str(s).replace("'", "''") + "'"


def _ps51(tmp: Path, govde: str, ortam_ek: dict | None = None) -> subprocess.CompletedProcess:
    p = tmp / f"kos{len(list(tmp.glob('kos*.ps1')))}.ps1"
    p.write_text(govde, encoding="utf-8-sig", newline="\n")
    ortam = {k: v for k, v in os.environ.items() if k.upper() not in ORTAM_ATLA}
    ortam.update(ortam_ek or {})
    return subprocess.run(
        [str(PS51), "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(p)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=120,
        env=ortam,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )


def _islevle(tmp: Path, govde: str) -> tuple[list[str], list[str]]:
    """Betikten `Get-PemfAcikSsid` + `Set-PemfAcikAgDurumu` (PARSER) → govde → (SONUC= satırları, günlük satırları)."""
    log = tmp / "hotspot.log"
    log.write_text("", encoding="utf-8")
    r = _ps51(
        tmp,
        f"""
$ErrorActionPreference = 'Continue'
function Log([string]$m) {{ Add-Content -LiteralPath {_lit(log)} -Value $m -Encoding UTF8 }}
$t = $null; $e = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile({_lit(BETIK)}, [ref]$t, [ref]$e)
if ($e.Count) {{ Write-Output 'PARSE-ERROR'; exit 3 }}
$adlar = @('Get-PemfAcikSsid', 'Set-PemfAcikAgDurumu')
$f = @($ast.FindAll({{ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -in $adlar }}, $true))
if ($f.Count -ne 2) {{ Write-Output ('ISLEV-SAYISI=' + $f.Count); exit 4 }}
foreach ($x in $f) {{ . ([scriptblock]::Create($x.Extent.Text)) }}
function Yonetici([scriptblock]$Govde) {{
  $y = New-Object psobject
  $y | Add-Member -MemberType ScriptMethod -Name GetCurrentAccessPointConfiguration -Value $Govde
  return $y
}}
{govde}
""",
    )
    assert r.returncode == 0, f"rc={r.returncode}\n{r.stdout}\n{r.stderr}"
    return [s[len("SONUC=") :] for s in r.stdout.splitlines() if s.startswith("SONUC=")], [
        s for s in log.read_text(encoding="utf-8-sig").splitlines() if s
    ]


# ── (a) betik: açık AP'nin adı ────────────────────────────────────────────────────────────────────────────────────────────
@ps51_gerek
def test_a_acik_ad_YALNIZ_okunur_yonetici_yok_ya_da_hata_BOS(tmp_path):
    sonuc, _ = _islevle(
        tmp_path,
        """
Write-Output ('SONUC=' + (Get-PemfAcikSsid (Yonetici { [pscustomobject]@{ Ssid = 'EVIM' } })))
Write-Output ('SONUC=[' + (Get-PemfAcikSsid (Yonetici { throw 'okunamadi' })) + ']')
Write-Output ('SONUC=[' + (Get-PemfAcikSsid $null) + ']')
""",
    )
    assert sonuc == ["EVIM", "[]", "[]"], sonuc


@ps51_gerek
def test_KRITIK_a_yabanci_ad_DOSYAYA_pemf_adi_SILER_okunamayan_ad_DOKUNMAZ(tmp_path):
    a, b = (
        tmp_path / "pd" / "PEMF_System" / "hotspot_durum.json",
        tmp_path / "lad" / "PEMF_System" / "hotspot_durum.json",
    )
    d = f"@({_lit(a)}, {_lit(b)})"
    sonuc, log = _islevle(
        tmp_path,
        f"Write-Output ('SONUC=' + (Set-PemfAcikAgDurumu -AcikSsid 'EVIM' -Ssid 'PEMF-Gateway' -Dosyalar {d}))",
    )
    assert (
        sonuc == ["yabanci"]
        and json.loads(a.read_text(encoding="utf-8-sig")) == {"yabanciSsid": "EVIM"}
        and not b.exists()
    )
    assert "pass" not in a.read_text(encoding="utf-8-sig") and log == []
    sonuc, _ = _islevle(
        tmp_path, f"Write-Output ('SONUC=' + (Set-PemfAcikAgDurumu -AcikSsid '' -Ssid 'PEMF-Gateway' -Dosyalar {d}))"
    )
    assert sonuc == ["bilinmiyor"] and a.is_file(), "ad okunamadıysa önceki kayıt SİLİNMEMELİ (sonuç bilinmiyor)"
    b.parent.mkdir(parents=True)
    b.write_text('{"yabanciSsid":"ESKI"}', encoding="utf-8")
    sonuc, _ = _islevle(
        tmp_path,
        f"Write-Output ('SONUC=' + (Set-PemfAcikAgDurumu -AcikSsid 'PEMF-Gateway' -Ssid 'PEMF-Gateway' -Dosyalar {d}))",
    )
    assert sonuc == ["pemf"] and not a.exists() and not b.exists(), "PEMF'in kendi ağı: İKİ kayıt da silinmeli"


@ps51_gerek
def test_a_ad_karsilastirmasi_BUYUK_KUCUK_harfe_duyarli_ve_yazilamazsa_ikinci_dosya_sonra_UYARI(tmp_path):
    engel = tmp_path / "engel"
    engel.write_text("x", encoding="utf-8")
    yazilamaz = engel / "PEMF_System" / "hotspot_durum.json"
    b = tmp_path / "lad" / "PEMF_System" / "hotspot_durum.json"
    sonuc, _ = _islevle(
        tmp_path,
        f"Write-Output ('SONUC=' + (Set-PemfAcikAgDurumu -AcikSsid 'pemf-gateway' -Ssid 'PEMF-Gateway' -Dosyalar @({_lit(yazilamaz)}, {_lit(b)})))",
    )
    assert sonuc == ["yabanci"] and json.loads(b.read_text(encoding="utf-8-sig")) == {"yabanciSsid": "pemf-gateway"}
    sonuc, log = _islevle(
        tmp_path,
        f"Write-Output ('SONUC=' + (Set-PemfAcikAgDurumu -AcikSsid 'EVIM' -Ssid 'PEMF-Gateway' -Dosyalar @({_lit(yazilamaz)})))",
    )
    assert sonuc == ["yabanci-yazilamadi"] and any("hotspot_durum.json yazilamadi" in s for s in log), log


@ps51_gerek
def test_a_PS51_yazdigi_kayit_TURKCE_ad_ile_ucun_okuyucusuna_AYNEN_ulasir(tmp_path, monkeypatch):
    from pemf_backend.api import system_router

    a = tmp_path / "PEMF_System" / "hotspot_durum.json"
    _islevle(
        tmp_path,
        f"[void](Set-PemfAcikAgDurumu -AcikSsid 'Ayşe''nin Wi-Fi' -Ssid 'PEMF-Gateway' -Dosyalar @({_lit(a)}))",
    )
    assert a.read_bytes().startswith(b"\xef\xbb\xbf"), "PS 5.1 UTF8 = BOM'lu (okuyucu utf-8-sig)"
    monkeypatch.setattr(system_router, "_hotspot_dosyalari", lambda: [tmp_path / "PEMF_System" / "hotspot.json"])
    assert system_router._hotspot_yabanci_ssid() == "Ayşe'nin Wi-Fi"


# ── (a) tam betik, PS 5.1, sahte ağ / süreç sınırı ─────────────────────────────────────────────────────────────────────────
_SARMAL = r"""
param([string]$Betik, [string]$Kayit, [string]$Durum, [string]$Kip)
$global:FKayit = $Kayit
function global:FYaz([string]$m) { [System.IO.File]::AppendAllText($global:FKayit, $m + "`n") }
function global:Get-NetIPAddress {
  [CmdletBinding()] param($AddressFamily)
  FYaz "durum-olcumu $Durum"
  if ($Durum -eq 'sahip') { return [pscustomobject]@{ IPAddress = '192.168.137.1'; PrefixOrigin = 'Manual'; InterfaceAlias = 'f1' } }
}
function global:Add-Type { FYaz 'winrt'; throw 'TAKLIT: WinRT yok' }
function global:netsh { FYaz ('netsh ' + (($args -join ' ') -replace 'key=\S+', 'key=<P>')); $global:LASTEXITCODE = 0; 'taklit' }
function global:Get-Process { }
foreach ($ad in 'Get-NetIPAddress', 'Add-Type', 'netsh', 'Get-Process') {
  if (@(Get-Command $ad)[0].CommandType -ne 'Function') { Write-Output "GOLGE DEVREDE DEGIL: $ad"; exit 99 }
}
$ek = @{}
if ($Kip) { $ek[$Kip] = $true }
& $Betik @ek
exit 0
"""


class _Pc:
    def __init__(self, tmp: Path):
        self.tmp = tmp
        self.pd, self.lad = tmp / "pd", tmp / "lad"
        self.durum = self.pd / "PEMF_System" / "hotspot_durum.json"
        self.no = 0

    def kos(self, durum: str, kip: str = "") -> tuple[list[str], str]:
        self.no += 1
        sarmal, kayit = self.tmp / "sarmal.ps1", self.tmp / f"kayit{self.no}.txt"
        sarmal.write_text(_SARMAL, encoding="utf-8-sig")
        kayit.write_text("", encoding="utf-8")
        gunluk = self.lad / "PEMF_System" / "hotspot.log"
        gunluk.unlink(missing_ok=True)
        ortam = {k: v for k, v in os.environ.items() if k.upper() not in ORTAM_ATLA}
        ortam.update({"ProgramData": str(self.pd), "LOCALAPPDATA": str(self.lad)})
        r = subprocess.run(
            [
                str(PS51),
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                str(sarmal),
                str(BETIK),
                str(kayit),
                durum,
            ]
            + ([kip] if kip else []),
            env=ortam,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=120,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        assert "GOLGE DEVREDE DEGIL" not in r.stdout and r.returncode == 0, f"{r.returncode}\n{r.stdout}\n{r.stderr}"
        cagri = [s for s in kayit.read_text(encoding="utf-8").splitlines() if s]
        return cagri, gunluk.read_text(encoding="utf-8-sig") if gunluk.is_file() else ""

    def yabanci_yaz(self):
        self.durum.parent.mkdir(parents=True, exist_ok=True)
        self.durum.write_text('{"yabanciSsid":"EVIM"}', encoding="utf-8")


@ps51_gerek
def test_KRITIK_a_tam_betik_ACIK_hotspotta_adi_YALNIZ_okumayi_dener_aga_DOKUNMAZ_okuyamazsa_kayda_DOKUNMAZ(tmp_path):
    pc = _Pc(tmp_path)
    pc.yabanci_yaz()
    cagri, gunluk = pc.kos("sahip")
    assert cagri == ["durum-olcumu sahip", "winrt"], (
        f"açık hotspot'ta yalnız ad OKUNMALI (yapılandırma / netsh YOK): {cagri}"
    )
    assert json.loads(pc.durum.read_text(encoding="utf-8")) == {"yabanciSsid": "EVIM"}, (
        "ad okunamadı → kayıt DEĞİŞMEMELİ"
    )
    assert "Acik erisim noktasi: bilinmiyor" in gunluk and "zaten aktif" in gunluk, gunluk


@ps51_gerek
def test_a_KONTROL_kipi_adi_OKUMAZ_KAPAT_kipi_kayda_DOKUNMAZ(tmp_path):
    pc = _Pc(tmp_path)
    pc.yabanci_yaz()
    cagri, _ = pc.kos("sahip", "Kontrol")
    assert cagri == ["durum-olcumu sahip"], cagri
    cagri, _ = pc.kos("sahip", "Kapat")
    assert "netsh wlan stop hostednetwork" in cagri and pc.durum.is_file()


@ps51_gerek
def test_KRITIK_a_PEMF_kendi_agini_ACINCA_eski_yabanci_kaydi_KALKAR(tmp_path):
    """Kullanıcı kendi hotspot'unu kapatıp PEMF'i yeniden açtı → PEMF-Gateway açılır (netsh kolu) → ekran yeniden PEMF parolasını gösterir."""
    pc = _Pc(tmp_path)
    pc.yabanci_yaz()
    cagri, gunluk = pc.kos("yok")
    assert "netsh wlan start hostednetwork" in cagri and not pc.durum.exists(), (cagri, gunluk)


def test_a_cagrilar_dogru_YERDE_ana_akis_ve_WinRT_kolu():
    t = BETIK.read_text(encoding="utf-8-sig").replace("\r\n", "\n")
    sahip = t[t.index("if ($durum.Durum -eq 'sahip') {") :]
    sahip = sahip[: sahip.index("\n}\n")]
    assert re.search(
        r"if \(-not \$Kontrol\) \{\n\s+\$acikYonetici = Get-PemfHotspotYoneticisi\n\s+\$acikSsid = Get-PemfAcikSsid \$acikYonetici\n"
        r"\s+\$agDurumu = Set-PemfAcikAgDurumu -AcikSsid \$acikSsid -Ssid \$Ssid -Dosyalar \$HotspotDurumDosyalari\n",
        sahip,
    ), "açık hotspot kolu adı okuyup kaydetmiyor"
    assert (
        "if (-not $useNetsh) { Log \"Acik erisim noktasi: $(Set-PemfAcikAgDurumu -AcikSsid (Get-PemfAcikSsid $mgr) -Ssid $Ssid"
        in t
    )
    kapat = t[t.index("if ($Kapat) {\n    if (Test-PemfBackendCalisiyor)") :]
    kapat = kapat[: kapat.index("\n    exit 0\n}\n")]
    assert "PemfAcikAgDurumu" not in kapat and "Get-PemfHotspotYoneticisi" not in kapat


def test_a_kayit_dosyalari_hotspot_json_ile_AYNI_klasorler_betik_ve_uc_AYNI(monkeypatch, tmp_path):
    from pemf_backend.api import system_router

    monkeypatch.setenv("ProgramData", str(tmp_path / "pd"))
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "lad"))
    assert system_router._hotspot_durum_dosyalari() == [
        tmp_path / "pd" / "PEMF_System" / "hotspot_durum.json",
        tmp_path / "lad" / "PEMF_System" / "hotspot_durum.json",
    ]
    t = BETIK.read_text(encoding="utf-8-sig")
    assert (
        "$HotspotDurumDosyalari = @((Join-Path $env:ProgramData 'PEMF_System\\hotspot_durum.json'), "
        "(Join-Path $env:LOCALAPPDATA 'PEMF_System\\hotspot_durum.json'))" in t
    )


# ── uç (cihaz ekranı) ───────────────────────────────────────────────────────────────────────────────────────────────────────
@pytest.fixture
def uc(monkeypatch, tmp_path):
    import pemf_backend.security.auth as auth
    from fastapi.testclient import TestClient
    from pemf_backend.api import api_server, system_router

    for ad in ("PEMF_HOTSPOT", "PEMF_HOTSPOT_PASS", "PEMF_HOTSPOT_SSID"):
        monkeypatch.delenv(ad, raising=False)  # koşucu (ci-esi) PEMF_HOTSPOT=0 verir
    monkeypatch.setattr(auth, "_require", True)
    pd, lad = tmp_path / "pd" / "PEMF_System", tmp_path / "lad" / "PEMF_System"
    monkeypatch.setattr(system_router, "_hotspot_dosyalari", lambda: [pd / "hotspot.json", lad / "hotspot.json"])
    ag = {"hotspot_active": True, "internet_connected": True}
    monkeypatch.setattr(
        api_server.state, "core", SimpleNamespace(get_service_status=lambda: {"network": ag}), raising=False
    )

    def yaz(yol: Path, veri) -> None:
        yol.parent.mkdir(parents=True, exist_ok=True)
        yol.write_text(veri if isinstance(veri, str) else json.dumps(veri), encoding="utf-8")

    def durum(adres=("127.0.0.1", 52901), **k):
        return TestClient(api_server.app, client=adres).get("/api/gateway/status", **k).json()

    return SimpleNamespace(durum=durum, yaz=yaz, ag=ag, pd=pd, lad=lad, mp=monkeypatch)


PAROLA = {"ssid": "PEMF-Gateway", "pass": "Kx7mQ2vR9tLp4Wn8"}


def _anahtar() -> str:
    from pemf_backend.security import pairing as eslesme

    return eslesme.eslestir("t")[0]


def test_KRITIK_a_uc_yabanci_ag_ADI_verir_PEMF_parolasi_ve_BEKLIYOR_yok(uc):
    uc.yaz(uc.pd / "hotspot.json", PAROLA)
    uc.yaz(uc.pd / "hotspot_durum.json", {"yabanciSsid": "EVIM"})
    d = uc.durum()
    assert d["hotspotYabanciSsid"] == "EVIM", d
    assert d["hotspotParola"] is None and d["hotspotSsid"] is None, "yabancı ağda PEMF parolası GEÇMEZ — gösterilmemeli"
    assert d["hotspotParolaBekliyor"] is False and d["hotspotPemfAcmiyor"] is False
    uc.ag["hotspot_active"] = False  # kullanıcı kendi hotspot'unu kapattı → kayıt bayat; ekran bir şey iddia etmez
    d = uc.durum()
    assert d["hotspotYabanciSsid"] is None and d["hotspotParola"] == PAROLA["pass"]


def test_a_uc_kayit_ikinci_klasorde_bozuk_ya_da_adsiz(uc, caplog):
    uc.yaz(uc.lad / "hotspot_durum.json", {"yabanciSsid": "EVIM"})
    assert uc.durum()["hotspotYabanciSsid"] == "EVIM"
    uc.yaz(uc.pd / "hotspot_durum.json", {"baska": 1})
    assert uc.durum()["hotspotYabanciSsid"] is None, "ilk klasördeki kayıt önce gelir (betikle aynı sıra)"
    uc.yaz(uc.pd / "hotspot_durum.json", "{bozuk")
    with caplog.at_level(logging.WARNING, logger="system_router"):
        assert uc.durum()["hotspotYabanciSsid"] == "EVIM"
    assert any("hotspot durum dosyası okunamadı" in r.getMessage() for r in caplog.records)


def test_a_b_c_LAN_ve_tunel_istemcisi_HICBIRINI_gormez(uc):
    uc.yaz(uc.pd / "hotspot_durum.json", {"yabanciSsid": "EVIM"})
    uc.mp.setenv("PEMF_HOTSPOT_PASS", "OrtamParola77")
    anahtar = _anahtar()
    lan = uc.durum(("192.168.137.70", 52902), headers={"X-API-Key": anahtar})
    tunel = uc.durum(
        ("127.0.0.1", 52903), headers={"X-API-Key": anahtar, "cf-connecting-ip": "203.0.113.7", "cf-ray": "9d-IST"}
    )
    for d in (lan, tunel):
        assert d["hotspotYabanciSsid"] is None and d["hotspotParola"] is None and d["hotspotPemfAcmiyor"] is False, d
        assert d["hotspotParolaBekliyor"] is False
    uc.mp.setenv("PEMF_HOTSPOT", "0")
    assert uc.durum(("192.168.137.70", 52904), headers={"X-API-Key": anahtar})["hotspotPemfAcmiyor"] is False


@pytest.mark.parametrize("deger", ["0", "false", "False", " 0 "])
def test_KRITIK_b_uc_PEMF_HOTSPOT_0_iken_PEMF_ACMIYOR_der_parola_ve_BEKLIYOR_yok(uc, deger):
    uc.yaz(uc.pd / "hotspot.json", PAROLA)
    uc.mp.setenv("PEMF_HOTSPOT", deger)
    d = uc.durum()
    assert d["hotspotPemfAcmiyor"] is True and d["hotspotParolaBekliyor"] is False, d
    assert d["hotspotParola"] is None and d["hotspotSsid"] is None, "PEMF açmadığı ağın parolasını bilmez"
    uc.ag["hotspot_active"] = False
    d = uc.durum()
    assert d["hotspotPemfAcmiyor"] is False and d["hotspotParola"] is None


@pytest.mark.parametrize("deger", ["1", "", "true", "evet"])
def test_b_KARSIT_PEMF_HOTSPOT_acik_degerlerde_davranis_AYNEN(uc, deger):
    uc.mp.setenv("PEMF_HOTSPOT", deger)
    d = uc.durum()
    assert d["hotspotPemfAcmiyor"] is False and d["hotspotParolaBekliyor"] is True  # R4-A.1 metni yerinde (parola yok)


@pytest.mark.parametrize("deger", ["0", "false", "False", " 0 ", "1", "", "true", "evet", "FALSE"])
def test_b_kural_backend_servisinin_BASLATMAMA_kuraliyla_AYNI(monkeypatch, deger):
    import pemf_backend.backend_service as backend_service
    from pemf_backend.api import system_router

    monkeypatch.setenv("PEMF_HOTSPOT", deger)
    monkeypatch.setattr(backend_service.os, "name", "nt")
    monkeypatch.setattr(backend_service, "_oturum_var_mi", lambda: False)
    iletiler: list[str] = []
    backend_service._start_hotspot_safe(SimpleNamespace(info=lambda m, *a: iletiler.append(m), warning=lambda *a: None))
    assert system_router._hotspot_pemf_acmiyor() is ("KAPALI" in iletiler[0]), (deger, iletiler)


def test_KRITIK_c_uc_parola_ORTAMDAN_ise_UYGULANAN_parolayi_gosterir_BEKLIYOR_yok(uc):
    uc.mp.setenv("PEMF_HOTSPOT_PASS", "OrtamParola77")
    d = uc.durum()
    assert d["hotspotParola"] == "OrtamParola77" and d["hotspotSsid"] == "PEMF-Gateway", d
    assert d["hotspotParolaBekliyor"] is False
    uc.yaz(uc.pd / "hotspot.json", {"ssid": "Dosya-AP", "pass": "DosyaParolasi1"})
    d = uc.durum()
    assert (d["hotspotSsid"], d["hotspotParola"]) == ("Dosya-AP", "OrtamParola77"), (
        "betikle AYNI: parola ortamdan, ad dosyadan"
    )
    uc.mp.setenv("PEMF_HOTSPOT_SSID", "Ortam-AP")
    d = uc.durum()
    assert (d["hotspotSsid"], d["hotspotParola"]) == ("Ortam-AP", "OrtamParola77")


def test_c_ortam_ADI_dosya_PAROLASI_ve_bos_ortam_degeri_YOK_sayilir(uc):
    uc.mp.setenv("PEMF_HOTSPOT_SSID", "Ortam-AP")
    uc.mp.setenv("PEMF_HOTSPOT_PASS", "")
    uc.yaz(uc.lad / "hotspot.json", {"ssid": "Dosya-AP", "pass": "DosyaParolasi1"})
    d = uc.durum()
    assert (d["hotspotSsid"], d["hotspotParola"]) == ("Ortam-AP", "DosyaParolasi1"), d
    uc.mp.delenv("PEMF_HOTSPOT_SSID")
    uc.yaz(
        uc.pd / "hotspot.json", {"ssid": "Ilk-AP"}
    )  # parolasız ilk dosya: ad oradan, parola ikinciden (betik döngüsü)
    d = uc.durum()
    assert (d["hotspotSsid"], d["hotspotParola"]) == ("Ilk-AP", "DosyaParolasi1"), d
    uc.yaz(
        uc.pd / "hotspot.json", '["sozluk", "degil"]'
    )  # JSON ama sözlük değil → yok sayılır, sonraki dosyaya geçilir
    d = uc.durum()
    assert (d["hotspotSsid"], d["hotspotParola"]) == ("Dosya-AP", "DosyaParolasi1"), d
