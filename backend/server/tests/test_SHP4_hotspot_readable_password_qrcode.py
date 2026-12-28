# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""SHP-4 (sahip 21-12, ÖNCELİKLİ: "bu şifre ne Allah aşkına, hiç kullanıcı dostu değil, veteriner bununla mı uğraşacak") — cihaz Wi-Fi'si.

ÖLÇÜLEN (2.4.2): parola 16 karakter rastgele (büyük / küçük / rakam), Ana Ekran › Sistem Durumu'nda SÜREKLİ yazılı; telefon elle yazıyor.
İSTENEN + KURAL:
 (1) KAREKOD — `WIFI:T:WPA;S:…;P:…;;` → telefonun kamerasıyla okutulur, parola yazılmaz. K1: OpenCV `cv2.QRCodeEncoder` (yeni bağımlılık YOK);
     uç `/api/gateway/hotspot-karekod` YALNIZ cihazın kendi ekranına (LAN / tünel 403), parola / karekod günlüğe ve önbelleğe GİRMEZ.
 (2) OKUNUR parola — küçük harf, Türkçe karaktersiz sık kelimeler + rakam; uzunluk WPA2 çevrimdışı kırma hesabıyla: 5 kelime (1024'lük
     liste) + 2 rakam = 2^56,6 (8 haneli rakam 2^26,6 YETMEZ). Kriptografik RNG, yansız seçim.
 (3) GÖÇ — 2.4.2'nin rastgele parolası BİR KEZ okunur olana çevrilir, YALNIZ hotspot bizde açık DEĞİLKEN (R4-A.1 — açıkken üretilmez) ve
     parola DOSYADAN geldiyse (parametre / ortam / elle konmuş başka biçim DOKUNULMAZ); yeni parola AYNI koşuda uygulanır.
 KALIR: cihaz başına parola (ortak parola geri GELMEZ), parola günlüğe yazılmaz. Arayüz (düğme + karekod + telefon zaten bağlı):
 `GatewayStatusPanel.SHP4.wifiJoin.test.tsx`.
GERÇEK: betik işlevleri Windows PowerShell 5.1'de (ürünün kabuğu) PARSER ile çıkarılıp koşar; tam betik sahte ağ / süreç sınırıyla; uç
TestClient + üretilen PNG cv2 `QRCodeDetector` ile GERİ ÇÖZÜLÜR. Gerçek hotspot'a / ProgramData'ya dokunulmaz (geçici dizinler).
"""

from __future__ import annotations

import base64
import json
import logging
import math
import os
import re
import stat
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
OKUNUR = re.compile(r"^[a-z]{3,8}(-[a-z]{3,8}){4}-[0-9]{2}$")
ESKI_242 = "Kx7mQ2vR9tLp4Wn8"  # 2.4.2 biçimi: 16 karakter, karışmayan harf + rakam


def _lit(s) -> str:
    return "'" + str(s).replace("'", "''") + "'"


def _kelimeler() -> list[str]:
    t = BETIK.read_text(encoding="utf-8-sig")
    m = re.search(r"function New-PemfHotspotParolasi \{\s*\$kelimeler = @\(@'\r?\n(.*?)\r?\n'@", t, re.S)
    assert m, "kelime listesi betikte bulunamadı"
    return m.group(1).split()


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
        timeout=300,
        env=ortam,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )


def _islevle(tmp: Path, govde: str, ortam_ek: dict | None = None) -> tuple[list[str], list[str]]:
    """Betikten `New-PemfHotspotParolasi` + `Get-PemfHotspotKimligi` (PARSER, PS 5.1) → govde → (SONUC= satırları, günlük)."""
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
$adlar = @('New-PemfHotspotParolasi', 'Get-PemfHotspotKimligi', 'Save-PemfHotspotGocu')
$f = @($ast.FindAll({{ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -in $adlar }}, $true))
if ($f.Count -ne 3) {{ Write-Output ('ISLEV-SAYISI=' + $f.Count); exit 4 }}
foreach ($x in $f) {{ . ([scriptblock]::Create($x.Extent.Text)) }}
function Coz([string[]]$Dosyalar, [switch]$Uret, [string]$Pass = '', [switch]$Uygula) {{
  $k = Get-PemfHotspotKimligi -Ssid '' -Pass $Pass -Dosyalar $Dosyalar -VarsayilanSsid 'PEMF-Gateway' -Uret:$Uret
  # INC-E-7: göçün yeni parolası dosyaya AP'ye uygulandıktan SONRA yazılır — `-Uygula` ana akıştaki başarılı yapılandırmayı taklit eder.
  if ($Uygula) {{ Save-PemfHotspotGocu $k }}
  Write-Output ('SONUC=' + (@{{ ssid = $k.Ssid; pass = $k.Pass; kaynak = $k.Kaynak }} | ConvertTo-Json -Compress))
}}
{govde}
""",
        ortam_ek,
    )
    assert r.returncode == 0, f"rc={r.returncode}\n{r.stdout}\n{r.stderr}"
    return [s[len("SONUC=") :] for s in r.stdout.splitlines() if s.startswith("SONUC=")], [
        s for s in log.read_text(encoding="utf-8-sig").splitlines() if s
    ]


# ── (2) okunur parola ────────────────────────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_kelime_listesi_1024_TEKIL_turkce_karaktersiz_kisa_ve_entropi_WPA2_hesabina_YETER():
    k = _kelimeler()
    assert len(k) == 1024 and len(set(k)) == 1024, (len(k), len(set(k)))
    assert all(re.fullmatch(r"[a-pr-vyz]{3,8}", w) for w in k), [
        w for w in k if not re.fullmatch(r"[a-pr-vyz]{3,8}", w)
    ]
    assert not any(set(w) & set("çğıöşüâîû") for w in k)
    bit = 5 * math.log2(len(k)) + math.log2(100)
    # WPA2 (PBKDF2-SHA1 4096 tur): üst düzey GPU ≈ 2,5e6 deneme / sn → ortalama süre (yarı uzay), GPU-yılı
    gpu_yil = 2**bit / 2 / 2.5e6 / (365 * 24 * 3600)
    assert bit >= 56 and gpu_yil > 300, (bit, gpu_yil)
    assert 5 * 8 + 5 + 2 <= 63, "WPA2 parolası en çok 63 karakter"


@ps51_gerek
def test_KRITIK_uretilen_parola_OKUNUR_bicimde_listeden_ve_her_seferinde_FARKLI(tmp_path):
    sonuc, _ = _islevle(tmp_path, "1..300 | ForEach-Object { Write-Output ('SONUC=' + (New-PemfHotspotParolasi)) }")
    kume = set(_kelimeler())
    assert len(sonuc) == 300 and len(set(sonuc)) == 300
    for p in sonuc:
        assert OKUNUR.fullmatch(p), p
        assert set(p.split("-")[:5]) <= kume, p
        assert p != p.upper() and not re.search(r"[A-Z]", p)


@ps51_gerek
def test_secim_TUM_ARALIK_kapsanir_ve_rakam_RET_ornekleme_YANSIZ(tmp_path):
    """% 1000 / ilk yarı / rakamda 10–99 gibi kesik seçim → listenin son 24 kelimesi ya da bazı rakamlar HİÇ çıkmaz (kapsama). INC-E-10:
    ad yalnız kapsamayı söylüyordu — rakamdaki RET örneklemesi (bayt < 200) kaldırılırsa (bayt % 100) 00–55 olasılığı 0,56 → 0,656 olur:
    2000 üretimde oran 0,56 ± 5σ ([0,505; 0,615]) içinde olmalı (yanlış alarm ~6e-7)."""
    sonuc, _ = _islevle(tmp_path, "1..2000 | ForEach-Object { Write-Output ('SONUC=' + (New-PemfHotspotParolasi)) }")
    k = _kelimeler()
    son = set(k[1000:])
    cikan = {w for p in sonuc for w in p.split("-")[:5]}
    assert cikan & son, "listenin son 24 kelimesi 10 000 seçimde hiç çıkmadı — seçim aralığı kesik"
    assert len(cikan) > 900, len(cikan)
    rakam = {p[-2:] for p in sonuc}
    assert rakam == {f"{i:02d}" for i in range(100)}, sorted({f"{i:02d}" for i in range(100)} - rakam)
    oran = sum(int(p[-2:]) <= 55 for p in sonuc) / len(sonuc)
    assert 0.505 <= oran <= 0.615, (
        f"rakam seçimi YANLI (00–55 oranı {oran:.3f}; yansız 0,56) — ret örneklemesi bozulmuş olabilir"
    )


def test_KRITIK_kriptografik_RNG_ve_Get_Random_YOK():
    t = BETIK.read_text(encoding="utf-8-sig")
    g = t[t.index("function New-PemfHotspotParolasi") : t.index("function Get-PemfHotspotKimligi")]
    assert "[System.Security.Cryptography.RandomNumberGenerator]::Create()" in g and "$rng.Dispose()" in g
    assert "Get-Random" not in g and "System.Random" not in g


@ps51_gerek
def test_KRITIK_ilk_acilista_OKUNUR_uretilir_KAYDEDILIR_gunlukte_YOK(tmp_path):
    a = tmp_path / "pd" / "PEMF_System" / "hotspot.json"
    sonuc, log = _islevle(tmp_path, f"Coz -Dosyalar @({_lit(a)}) -Uret")
    k = json.loads(sonuc[0])
    assert k["kaynak"] == "uretildi" and OKUNUR.fullmatch(k["pass"]), k
    assert json.loads(a.read_text(encoding="utf-8-sig")) == {"ssid": "PEMF-Gateway", "pass": k["pass"]}
    assert not [s for s in log if k["pass"] in s]


# ── (3) göç ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
def _yaz(yol: Path, veri: dict) -> None:
    yol.parent.mkdir(parents=True, exist_ok=True)
    yol.write_text(json.dumps(veri), encoding="utf-8")


@ps51_gerek
def test_KRITIK_goc_242_parolasi_BIR_KEZ_okunura_cevrilir_ad_KORUNUR_gunlukte_YOK(tmp_path):
    a = tmp_path / "pd" / "PEMF_System" / "hotspot.json"
    _yaz(a, {"ssid": "Klinik-AP", "pass": ESKI_242})
    sonuc, log = _islevle(
        tmp_path, f"Coz -Dosyalar @({_lit(a)}) -Uret -Uygula\nCoz -Dosyalar @({_lit(a)}) -Uret -Uygula"
    )
    k1, k2 = (json.loads(s) for s in sonuc)
    assert k1["kaynak"] == "goc" and OKUNUR.fullmatch(k1["pass"]) and k1["ssid"] == "Klinik-AP", k1
    assert json.loads(a.read_text(encoding="utf-8-sig")) == {"ssid": "Klinik-AP", "pass": k1["pass"]}
    assert k2 == {"ssid": "Klinik-AP", "pass": k1["pass"], "kaynak": "dosya"}, "göç İKİNCİ kez yapıldı"
    assert any("OKUNUR bicime cevrildi" in s for s in log)
    assert not [s for s in log if k1["pass"] in s or ESKI_242 in s], log


@ps51_gerek
def test_KRITIK_INCE7_goc_parolasi_AP_ye_UYGULANMADAN_dosyaya_YAZILMAZ(tmp_path):
    """INC-E-7 (G4a-2): göç kararı verilir (bu koşunun parolası yeni), ama dosya AP'ye uygulanana dek ESKİ parolada kalır — eskiden önce
    yazılıyordu; yapılandırma düşerse ekran / karekod AP'de olmayan parolayı verirdi. Uygulandıktan sonra BİR kez yazılır."""
    a = tmp_path / "hotspot.json"
    _yaz(a, {"ssid": "Klinik-AP", "pass": ESKI_242})
    sonuc, log = _islevle(tmp_path, f"Coz -Dosyalar @({_lit(a)}) -Uret")
    k = json.loads(sonuc[0])
    assert k["kaynak"] == "goc" and OKUNUR.fullmatch(k["pass"]), k
    assert json.loads(a.read_text(encoding="utf-8-sig")) == {"ssid": "Klinik-AP", "pass": ESKI_242}, (
        "AP'ye uygulanmadan YAZILDI"
    )
    assert not any("OKUNUR bicime cevrildi" in s for s in log)
    sonuc, log = _islevle(tmp_path, f"Coz -Dosyalar @({_lit(a)}) -Uret -Uygula")
    k = json.loads(sonuc[0])
    assert json.loads(a.read_text(encoding="utf-8-sig")) == {"ssid": "Klinik-AP", "pass": k["pass"]}
    assert sum("OKUNUR bicime cevrildi" in s for s in log) == 1


@ps51_gerek
def test_INCE7_goc_KAYDI_yazilamazsa_UYARI_parola_gunlukte_YOK(tmp_path):
    """Yoklamadan sonra dosya kilitlenirse (nadir): AP yeni parolada, dosya yazılamadı → uyarı; sonraki koşu göçü yeniden dener."""
    a = tmp_path / "hotspot.json"
    _yaz(a, {"ssid": "PEMF-Gateway", "pass": ESKI_242})
    sonuc, log = _islevle(
        tmp_path,
        f"$k = Get-PemfHotspotKimligi -Ssid '' -Pass '' -Dosyalar @({_lit(a)}) -VarsayilanSsid 'PEMF-Gateway' -Uret\n"
        f"Set-ItemProperty -LiteralPath {_lit(a)} -Name IsReadOnly -Value $true\n"
        "Save-PemfHotspotGocu $k\nSave-PemfHotspotGocu $k\n"
        f"Set-ItemProperty -LiteralPath {_lit(a)} -Name IsReadOnly -Value $false\n"
        "Write-Output ('SONUC=' + (@{ pass = $k.Pass } | ConvertTo-Json -Compress))",
    )
    yeni = json.loads(sonuc[0])["pass"]
    assert json.loads(a.read_text(encoding="utf-8-sig"))["pass"] == ESKI_242
    assert sum("dosyaya YAZILAMADI" in s for s in log) == 2
    assert not [s for s in log if yeni in s or ESKI_242 in s], log


@ps51_gerek
def test_KRITIK_goc_URETIM_IZNI_YOKKEN_acik_hotspot_Kapat_Kontrol_YAPILMAZ(tmp_path):
    a = tmp_path / "hotspot.json"
    _yaz(a, {"ssid": "PEMF-Gateway", "pass": ESKI_242})
    sonuc, _ = _islevle(tmp_path, f"Coz -Dosyalar @({_lit(a)})")
    assert json.loads(sonuc[0]) == {"ssid": "PEMF-Gateway", "pass": ESKI_242, "kaynak": "dosya"}
    assert json.loads(a.read_text(encoding="utf-8"))["pass"] == ESKI_242


@ps51_gerek
@pytest.mark.parametrize(
    "parola",
    [
        "kedi-limon-bulut-elma-defne-47",
        "Klinik-Parola-2024!",
        "Kx7mQ2vR9tLp4Wn",
        "Kx7mQ2vR9tLp4Wn8a",
        "Kx7mQ2vR9tLp4WnO",
        "kx7mq2vr9tlp4wl8",
    ],
)
def test_goc_YALNIZ_242_bicimine_elle_konmus_ve_okunur_parolaya_DOKUNULMAZ(tmp_path, parola):
    """O / l gibi 2.4.2 alfabesinde olmayan harf, 15 / 17 uzunluk, okunur biçim, elle konmuş parola → değişmez."""
    a = tmp_path / "hotspot.json"
    _yaz(a, {"ssid": "PEMF-Gateway", "pass": parola})
    sonuc, _ = _islevle(tmp_path, f"Coz -Dosyalar @({_lit(a)}) -Uret")
    assert json.loads(sonuc[0])["pass"] == parola and json.loads(a.read_text(encoding="utf-8"))["pass"] == parola


@ps51_gerek
def test_goc_ORTAM_ve_PARAMETRE_parolasina_DOKUNMAZ_dosya_YAZILMAZ(tmp_path):
    a = tmp_path / "hotspot.json"
    sonuc, log = _islevle(tmp_path, f"Coz -Dosyalar @({_lit(a)}) -Uret", {"PEMF_HOTSPOT_PASS": ESKI_242})
    assert json.loads(sonuc[0]) == {"ssid": "PEMF-Gateway", "pass": ESKI_242, "kaynak": "ortam"} and not a.exists()
    assert not [s for s in log if "cevril" in s.lower()], f"ortam parolasında göç DENENMEMELİ: {log}"
    sonuc, log = _islevle(tmp_path, f"Coz -Dosyalar @({_lit(a)}) -Uret -Pass {_lit(ESKI_242)}")
    assert json.loads(sonuc[0])["kaynak"] == "parametre" and not a.exists()
    assert not [s for s in log if "cevril" in s.lower()], log


@ps51_gerek
def test_goc_ORTAM_ADI_dosyaya_SIZMAZ_dosyanin_kendi_adi_korunur(tmp_path):
    a = tmp_path / "hotspot.json"
    _yaz(a, {"ssid": "Klinik-AP", "pass": ESKI_242})
    sonuc, _ = _islevle(tmp_path, f"Coz -Dosyalar @({_lit(a)}) -Uret -Uygula", {"PEMF_HOTSPOT_SSID": "Ortam-AP"})
    k = json.loads(sonuc[0])
    assert k["kaynak"] == "goc" and k["ssid"] == "Ortam-AP"
    assert json.loads(a.read_text(encoding="utf-8-sig")) == {"ssid": "Klinik-AP", "pass": k["pass"]}


@ps51_gerek
def test_goc_parolanin_BULUNDUGU_dosyaya_yazilir_adsiz_dosyada_cozulen_ad(tmp_path):
    a, b = tmp_path / "pd" / "hotspot.json", tmp_path / "lad" / "hotspot.json"
    _yaz(b, {"pass": ESKI_242})
    sonuc, _ = _islevle(tmp_path, f"Coz -Dosyalar @({_lit(a)}, {_lit(b)}) -Uret -Uygula")
    k = json.loads(sonuc[0])
    assert k["kaynak"] == "goc" and not a.exists()
    assert json.loads(b.read_text(encoding="utf-8-sig")) == {"ssid": "PEMF-Gateway", "pass": k["pass"]}


@ps51_gerek
def test_goc_YAZILAMAZSA_eski_parola_SURER_ve_UYARI(tmp_path):
    a = tmp_path / "hotspot.json"
    _yaz(a, {"ssid": "PEMF-Gateway", "pass": ESKI_242})
    os.chmod(a, stat.S_IREAD)
    try:
        sonuc, log = _islevle(tmp_path, f"Coz -Dosyalar @({_lit(a)}) -Uret")
    finally:
        os.chmod(a, stat.S_IREAD | stat.S_IWRITE)
    assert json.loads(sonuc[0]) == {"ssid": "PEMF-Gateway", "pass": ESKI_242, "kaynak": "dosya"}
    assert any("CEVRILEMEDI" in s for s in log) and not [s for s in log if ESKI_242 in s]


# ── tam betik (PS 5.1, sahte ağ / süreç sınırı): R4-A.1 ile birlikte göç sırası ────────────────────────────────────────────
_SARMAL = r"""
param([string]$Betik, [string]$Kayit, [string]$Durum, [string]$Kip)
$global:GKayit = $Kayit
function global:GYaz([string]$m) { [System.IO.File]::AppendAllText($global:GKayit, $m + "`n") }
function global:Get-NetIPAddress {
  [CmdletBinding()] param($AddressFamily)
  GYaz "durum-olcumu $Durum"
  if ($Durum -eq 'sahip') { return [pscustomobject]@{ IPAddress = '192.168.137.1'; PrefixOrigin = 'Manual'; InterfaceAlias = 'g4' } }
}
function global:Add-Type { GYaz 'winrt'; throw 'TAKLIT: WinRT yok' }
function global:netsh { GYaz ('netsh ' + ($args -join ' ')); $global:LASTEXITCODE = 0; 'taklit' }
function global:Get-Process { }
foreach ($ad in 'Get-NetIPAddress', 'Add-Type', 'netsh', 'Get-Process') {
  if (@(Get-Command $ad)[0].CommandType -ne 'Function') { Write-Output "GOLGE DEVREDE DEGIL: $ad"; exit 99 }
}
$ek = @{}
if ($Kip) { $ek[$Kip] = $true }
& $Betik @ek
exit 0
"""


def _tam_betik(tmp: Path, durum: str, kip: str = "") -> tuple[list[str], str]:
    sarmal, kayit = tmp / "sarmal.ps1", tmp / f"kayit_{durum}_{kip}.txt"
    sarmal.write_text(_SARMAL, encoding="utf-8-sig")
    kayit.write_text("", encoding="utf-8")
    gunluk = tmp / "lad" / "PEMF_System" / "hotspot.log"
    gunluk.unlink(missing_ok=True)
    ortam = {k: v for k, v in os.environ.items() if k.upper() not in ORTAM_ATLA}
    ortam.update({"ProgramData": str(tmp / "pd"), "LOCALAPPDATA": str(tmp / "lad")})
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
    return [s for s in kayit.read_text(encoding="utf-8").splitlines() if s], gunluk.read_text(
        encoding="utf-8-sig"
    ) if gunluk.is_file() else ""


@ps51_gerek
def test_KRITIK_tam_betik_ACIK_hotspotta_GOC_YOK_kapaninca_goc_ve_AYNI_kosuda_UYGULANIR(tmp_path):
    a = tmp_path / "pd" / "PEMF_System" / "hotspot.json"
    _yaz(a, {"ssid": "PEMF-Gateway", "pass": ESKI_242})
    for kip in ("", "Kontrol", "Kapat"):
        _tam_betik(tmp_path, "sahip", kip)
        assert json.loads(a.read_text(encoding="utf-8-sig"))["pass"] == ESKI_242, (
            f"açık hotspot / {kip or 'kipsiz'}: göç YAPILMAMALI"
        )
    cagri, gunluk = _tam_betik(tmp_path, "yok")
    yeni = json.loads(a.read_text(encoding="utf-8-sig"))["pass"]
    assert OKUNUR.fullmatch(yeni), yeni
    uygulanan = [m.group(1) for s in cagri if (m := re.search(r"set hostednetwork .*key=(.*)$", s))]
    assert uygulanan == [yeni], f"göçen parola AYNI koşuda uygulanmadı: {cagri}"
    assert "parola kaynagi=goc" in gunluk and yeni not in gunluk and ESKI_242 not in gunluk, gunluk


# ── (1) karekod ucu ──────────────────────────────────────────────────────────────────────────────────────────────────────
def test_wifi_karekod_dizgesi_bicimi_ve_OZEL_karakter_KACISI():
    from pemf_backend.api.system_router import _wifi_karekod_dizgesi

    assert _wifi_karekod_dizgesi("PEMF-Gateway", "kedi-limon-bulut-elma-defne-47") == (
        "WIFI:T:WPA;S:PEMF-Gateway;P:kedi-limon-bulut-elma-defne-47;;"
    )
    assert (
        _wifi_karekod_dizgesi('Kl;ni,k"A:P', "a\\b;c,d\"e:f")
        == 'WIFI:T:WPA;S:Kl\\;ni\\,k\\"A\\:P;P:a\\\\b\\;c\\,d\\"e\\:f;;'
    )


@pytest.fixture
def uc(monkeypatch, tmp_path):
    import pemf_backend.security.auth as auth
    from fastapi.testclient import TestClient
    from pemf_backend.api import api_server, system_router

    for ad in ("PEMF_HOTSPOT", "PEMF_HOTSPOT_PASS", "PEMF_HOTSPOT_SSID"):
        monkeypatch.delenv(ad, raising=False)  # koşucu (ci-esi) PEMF_HOTSPOT=0 verir
    monkeypatch.setattr(auth, "_require", True)
    d = tmp_path / "PEMF_System"
    monkeypatch.setattr(system_router, "_hotspot_dosyalari", lambda: [d / "hotspot.json"])

    def iste(adres=("127.0.0.1", 52951), **k):
        return TestClient(api_server.app, client=adres, raise_server_exceptions=False).get(
            "/api/gateway/hotspot-karekod", **k
        )

    def yaz(ad: str, veri: dict) -> None:
        d.mkdir(parents=True, exist_ok=True)
        (d / ad).write_text(json.dumps(veri), encoding="utf-8")

    return SimpleNamespace(iste=iste, yaz=yaz, mp=monkeypatch, sr=system_router)


def _coz_png(yanit) -> str:
    import cv2
    import numpy as np

    d = yanit.json()["karekod"]
    assert d.startswith("data:image/png;base64,")
    img = cv2.imdecode(np.frombuffer(base64.b64decode(d.split(",", 1)[1]), np.uint8), cv2.IMREAD_GRAYSCALE)
    assert img is not None and min(img.shape) >= 200, "karekod ekranda okunur büyüklükte değil"
    # INC-E-10: yapay kenar EKLENMEZ (eskiden 40 px eklenip çözülüyordu — sunucunun sessiz bölgesi ölçülmüyordu); bölge ≥ 4 modül.
    assert _sessiz_bolge_modul(img) >= 4, (
        f"karekod sessiz bölgesi {_sessiz_bolge_modul(img):.1f} modül (< 4) — telefon kamerası seçemeyebilir"
    )
    metin, _, _ = cv2.QRCodeDetector().detectAndDecode(img)
    return metin


def _sessiz_bolge_modul(img) -> float:
    """Dört kenarın EN DARI (modül cinsinden). Modül pikseli = sol üst bulucu desenin ilk koyu satırındaki koyu koşu / 7."""
    import numpy as np

    koyu = img < 128
    satirlar, sutunlar = np.where(koyu.any(axis=1))[0], np.where(koyu.any(axis=0))[0]
    ust, alt, sol, sag = satirlar[0], img.shape[0] - 1 - satirlar[-1], sutunlar[0], img.shape[1] - 1 - sutunlar[-1]
    ilk = koyu[ust]
    kosu = int(np.argmin(ilk[sol:])) if not ilk[sol:].all() else len(ilk) - sol
    modul = kosu / 7
    return min(ust, alt, sol, sag) / modul


def test_KRITIK_uc_cihaz_ekranina_KAREKOD_kamera_okur_ag_ve_parola_DOGRU_onbellege_GIRMEZ(uc, caplog):
    parola = "kedi-limon-bulut-elma-defne-47"
    uc.yaz("hotspot.json", {"ssid": "PEMF-Gateway", "pass": parola})
    with caplog.at_level(logging.DEBUG):
        r = uc.iste()
    # `.get`: başlık YOKSA da assert ile düşsün (KeyError çöküştür, mutantı "ölçülemedi" bırakır)
    assert r.status_code == 200 and r.headers.get("cache-control") == "no-store", (r.status_code, r.headers)
    assert _coz_png(r) == f"WIFI:T:WPA;S:PEMF-Gateway;P:{parola};;"
    assert not [x for x in caplog.records if parola in x.getMessage()], "parola günlüğe yazıldı"


def test_uc_ozel_karakterli_ad_parola_KACIRILARAK_kodlanir(uc):
    uc.yaz("hotspot.json", {"ssid": "Klinik;AP", "pass": "a:b,c;d"})
    assert _coz_png(uc.iste()) == "WIFI:T:WPA;S:Klinik\\;AP;P:a\\:b\\,c\\;d;;"


def test_KRITIK_uc_LAN_ve_TUNEL_istemcisine_403_karekod_VERILMEZ(uc):
    from pemf_backend.security import pairing as eslesme

    uc.yaz("hotspot.json", {"ssid": "PEMF-Gateway", "pass": "kedi-limon-bulut-elma-defne-47"})
    anahtar = eslesme.eslestir("t")[0]
    lan = uc.iste(("192.168.137.70", 52952), headers={"X-API-Key": anahtar})
    tunel = uc.iste(
        ("127.0.0.1", 52953), headers={"X-API-Key": anahtar, "cf-connecting-ip": "203.0.113.7", "cf-ray": "9d-IST"}
    )
    for r in (lan, tunel):
        assert r.status_code == 403 and r.json()["detail"] == {"kod": "yalnizCihazEkrani"}, (r.status_code, r.text)
        assert "karekod" not in r.json() and "kedi" not in r.text


def test_uc_parola_YOK_PEMF_acmiyor_ya_da_YABANCI_agda_404(uc):
    r = uc.iste()
    assert r.status_code == 404 and r.json()["detail"] == {"kod": "parolaYok"}
    uc.yaz("hotspot.json", {"ssid": "PEMF-Gateway", "pass": "kedi-limon-bulut-elma-defne-47"})
    uc.mp.setenv("PEMF_HOTSPOT", "0")
    assert uc.iste().status_code == 404
    uc.mp.delenv("PEMF_HOTSPOT")
    uc.yaz("hotspot_durum.json", {"yabanciSsid": "EVIM"})
    assert uc.iste().status_code == 404, "yabancı ağda PEMF karekodu yanlış ağa yönlendirir"
    uc.yaz("hotspot_durum.json", {})
    assert uc.iste().status_code == 200


def test_uc_ORTAMDAN_gelen_parolanin_karekodu(uc):
    uc.mp.setenv("PEMF_HOTSPOT_PASS", "OrtamParola77")
    assert _coz_png(uc.iste()) == "WIFI:T:WPA;S:PEMF-Gateway;P:OrtamParola77;;"


def test_uc_karekod_URETILEMEZSE_503_icerik_gunluge_YAZILMAZ(uc, caplog):
    uc.yaz("hotspot.json", {"ssid": "PEMF-Gateway", "pass": "kedi-limon-bulut-elma-defne-47"})

    def bozuk(metin):
        raise ValueError(metin)

    uc.mp.setattr(uc.sr, "_karekod_png", bozuk)
    with caplog.at_level(logging.DEBUG):
        r = uc.iste()
    assert r.status_code == 503 and r.json()["detail"] == {"kod": "karekodUretilemedi"}
    assert any("karekodu üretilemedi" in x.getMessage() for x in caplog.records)
    assert not [
        x for x in caplog.records if "kedi-limon" in x.getMessage() or (x.exc_info and "kedi" in str(x.exc_info[1]))
    ]


def test_INCE11_png_kodlayici_BASARISIZ_derse_503_bozuk_karekod_VERILMEZ(uc, caplog):
    """INC-E-11 (Y618 / Y242): `_karekod_png`'nin `cv2.imencode` başarısız kolu artık `pragma` ile değil TESTLE kapsanır. Sahte kodlayıcı
    `ok=False` ile birlikte GEÇERLİ bir arabellek döndürür → denetim silinirse uç 200 + (kodlayıcının kendisinin bozuk dediği) karekod
    verirdi; doğru kod 503 `karekodUretilemedi` der, parola günlüğe yazılmaz."""
    import cv2

    uc.yaz("hotspot.json", {"ssid": "PEMF-Gateway", "pass": "kedi-limon-bulut-elma-defne-47"})
    gercek = cv2.imencode
    cagri = []

    def basarisiz(uzanti, goruntu, *a, **k):
        cagri.append(uzanti)
        _, arabellek = gercek(uzanti, goruntu, *a, **k)
        return False, arabellek

    uc.mp.setattr(cv2, "imencode", basarisiz)
    with caplog.at_level(logging.DEBUG):
        r = uc.iste()
    assert cagri == [".png"]
    assert r.status_code == 503 and r.json()["detail"] == {"kod": "karekodUretilemedi"}
    assert "karekod" not in r.json()
    assert any("karekodu üretilemedi" in x.getMessage() for x in caplog.records)
    assert not [x for x in caplog.records if "kedi-limon" in x.getMessage()]
