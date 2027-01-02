# -*- coding: utf-8 -*-
"""Y877 (hız) — yayın kapıları yan yana koşar (`tools/release/run_gates.ps1`) ama hiçbiri gevşemez: biri bile düşerse çağıran DURUR.

Gerçek kabukta (pwsh 7 VE Windows PowerShell 5.1 — publish_release.ps1 ikisinde de koşar) gerçek alt süreçlerle ölçülür. Kapıların yayın
betiklerine bağlı olduğunu kendi testleri ölçer (`pemf_testkit.shared.release_chain`).
"""

from __future__ import annotations

import contextlib
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

import psutil
import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok

BETIK = kok() / "tools" / "release" / "run_gates.ps1"
KABUKLAR = {"pwsh7": shutil.which("pwsh"), "ps51": shutil.which("powershell.exe")}
SARMAL = r"""param([string]$Betik, [string]$Kapilar)
$ErrorActionPreference = 'Stop'
. $Betik
$liste = @(foreach ($k in (Get-Content -LiteralPath $Kapilar -Raw -Encoding UTF8 | ConvertFrom-Json)) {
  if (-not $k.Bekle) { @{ Ad = $k.Ad; Program = $k.Program; Argumanlar = @($k.Argumanlar); Hata = $k.Hata }; continue }
  # Argumanlari sorulunca (= tam baslatilacakken) o dosyanin yazilmasini bekleyen kapi
  $betikMetni = "while (-not (Test-Path -LiteralPath '$($k.Bekle)')) { Start-Sleep -Milliseconds 20 }; 'x'"
  [pscustomobject]@{ Ad = $k.Ad; Program = $k.Program; Hata = $k.Hata } |
    Add-Member ScriptProperty Argumanlar ([scriptblock]::Create($betikMetni)) -PassThru })
try { Invoke-KapilarYanYana -Kapilar $liste -Dizin (Get-Location).Path; Write-Host 'HEPSI-GECTI'; exit 0 }
catch { Write-Host ('DURDU: ' + $_.Exception.Message); exit 9 }
"""


@pytest.fixture(params=list(KABUKLAR))
def kos(request, tmp_path):
    kabuk = KABUKLAR[request.param]
    if kabuk is None:
        capraz.atla(f"{request.param} yok (yayın makinesi kabuğu)")
    (tmp_path / "sarmal.ps1").write_bytes(b"\xef\xbb\xbf" + SARMAL.encode("utf-8"))

    def _kos(*kapilar: dict) -> tuple[int, str]:
        (tmp_path / "kapilar.json").write_text(json.dumps(kapilar), encoding="utf-8")
        env = {k: v for k, v in os.environ.items() if k.upper() != "PSMODULEPATH"} | {"PYTHONIOENCODING": "utf-8"}
        r = subprocess.run(
            [kabuk, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(tmp_path / "sarmal.ps1"),
             "-Betik", str(BETIK), "-Kapilar", str(tmp_path / "kapilar.json")],
            cwd=tmp_path, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120,
        )  # fmt: skip
        return r.returncode, r.stdout + r.stderr

    return _kos


def _kapi(ad: str, kod: str, *arg: str) -> dict:
    return {"Ad": ad, "Program": sys.executable, "Argumanlar": ["-c", kod, *arg], "Hata": f"{ad} GECMEDI (cikis={{0}})"}


_BULUSMA = """import pathlib, sys, time
ben, oteki = map(pathlib.Path, sys.argv[1:])
ben.touch()
son = time.monotonic() + 30
while not oteki.exists():
    if time.monotonic() > son:
        sys.exit('oteki kapi baslamadi: kapilar SIRAYLA kosuyor')
    time.sleep(0.05)
"""


def test_kapilar_YAN_YANA_kosar(kos, tmp_path):
    """İki kapı birbirinin başladığını görmeden bitmez: sırayla koşan bir dizi burada düşer."""
    a, b = str(tmp_path / "a"), str(tmp_path / "b")
    rc, cikti = kos(_kapi("bir", _BULUSMA, a, b), _kapi("iki", _BULUSMA, b, a))
    assert rc == 0 and "HEPSI-GECTI" in cikti, cikti[-1500:]


def test_KRITIK_dusen_kapilarin_HEPSI_bildirilir_ve_DURUR(kos):
    rc, cikti = kos(
        _kapi("bir", "raise SystemExit(3)"), _kapi("iki", "print('iki tamam')"), _kapi("uc", "raise SystemExit(1)")
    )
    assert rc == 9 and "HEPSI-GECTI" not in cikti, cikti[-1500:]
    neden = cikti[cikti.index("DURDU: ") :]
    assert "bir GECMEDI (cikis=3)" in neden and "uc GECMEDI (cikis=1)" in neden and "iki GECMEDI" not in neden, neden


def test_KRITIK_cokme_kodu_da_KIRMIZI(kos):
    """Erişim ihlaliyle ölen süreç eksi bir çıkış kodu taşır; yalnız `> 0` diye bakan bir kapı onu geçmiş sayardı."""
    rc, cikti = kos(_kapi("cokme", "import os; os._exit(-1073741819)"))
    assert rc == 9 and "cokme GECMEDI (cikis=-1073741819)" in cikti, cikti[-1500:]


def test_cikti_KAPI_SIRASIYLA_ve_bozulmadan_basilir(kos):
    """Büyük çıktı boruyu doldurup kapıyı kilitlemez; Türkçe harf ve stderr korunur; bloklar birbirine karışmaz."""
    buyuk = "import sys; print('x' * 300000); sys.stderr.write('y' * 300000); print('SON-' + sys.argv[1])"
    rc, cikti = kos(_kapi("ilk", buyuk, "ğüşİ"), _kapi("ikinci", "import sys; sys.stderr.write('HATA-AKISI')"))
    assert rc == 0, cikti[-600:]
    assert "y" * 1000 in cikti and "HATA-AKISI" in cikti
    assert (
        cikti.index("----- ilk -----")
        < cikti.index("SON-")
        < cikti.index("----- ikinci -----")
        < cikti.index("HATA-AK")
    )


def test_argumanlar_bosluk_tirnak_ters_bolu_bozulmadan_gecer(kos):
    argumanlar = ["düz", "iki kelime", 'tir"nak', "C:\\bosluklu dizin\\", 'son\\"', "", "a\\\\b c\\\\"]
    rc, cikti = kos(_kapi("arg", "import json, sys; print('ARG=' + json.dumps(sys.argv[1:]))", *argumanlar))
    assert rc == 0, cikti[-800:]
    satir = next(s for s in cikti.splitlines() if s.startswith("ARG="))
    assert json.loads(satir[4:]) == argumanlar


_BEKLEYEN = """import os, pathlib, subprocess, sys, time
torun = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(120)'])
yol = pathlib.Path(sys.argv[1])
yol.with_suffix('.yeni').write_text(f'{os.getpid()} {torun.pid}')
os.replace(yol.with_suffix('.yeni'), yol)
time.sleep(120)
"""

#: Durmadan çocuk açan süreç: kapatma hangi anda gelirse gelsin, o sırada doğan bir torun vardır. Çocuk küçük bir Windows programıdır.
_DOGURAN = """import os, pathlib, subprocess, sys, time
yol, derinlik = pathlib.Path(sys.argv[1]), int(sys.argv[2])
if derinlik:
    subprocess.Popen([sys.executable, sys.argv[3], str(yol), str(derinlik - 1), sys.argv[3]])
    time.sleep(120)
son = time.monotonic() + 30
for n in range(400):
    subprocess.Popen(['ping.exe', '-n', '60', '127.0.0.1'], stdout=subprocess.DEVNULL, creationflags=subprocess.DETACHED_PROCESS)
    if n == 3:
        yol.write_text(str(os.getpid()))
    if time.monotonic() > son:
        break
    time.sleep(0.01)
time.sleep(120)
"""


def _baslatilamayan(tmp_path: Path, bekle: Path) -> dict:
    """İkinci kapı: ilki süreç kimliğini yazdıktan SONRA denenir ve başlatılamaz."""
    return {
        "Ad": "yok",
        "Program": str(tmp_path / "olmayan.exe"),
        "Hata": "yok",
        "Bekle": str(bekle),
    }


def _yasayan(pid: int) -> bool:
    return psutil.pid_exists(pid) and psutil.Process(pid).status() != psutil.STATUS_ZOMBIE


def test_KRITIK_baslatilamayan_kapi_DURDURUR_ve_kosan_kapiyi_YETIM_birakmaz(kos, tmp_path):
    pid = tmp_path / "pid"
    rc, cikti = kos(_kapi("bekleyen", _BEKLEYEN, str(pid)), _baslatilamayan(tmp_path, pid))
    assert rc == 9 and "BASLATILAMADI: yok" in cikti and "HEPSI-GECTI" not in cikti, cikti[-1500:]
    # sağlam: kaynak-metni — testin kendi süreç kimliği dosyası, ürün kodu değil
    pidler = [int(p) for p in pid.read_text(encoding="utf-8").split()]
    assert len(pidler) == 2 and not [p for p in pidler if _yasayan(p)], f"yetim süreç: {pidler}"


@pytest.mark.parametrize("derinlik", [0, 1], ids=["kapinin_cocugu", "torununun_cocugu"])
def test_KRITIK_tam_KAPATILIRKEN_dogan_surec_de_yasamaz(kos, tmp_path, derinlik):
    """Kapatma ağacın resmini önce çekip sonra öldürürse, arada doğan süreç resme girmez ve sahipsiz kalır."""
    pid, betik = tmp_path / "pid", tmp_path / "doguran.py"
    betik.write_text(_DOGURAN, encoding="utf-8")
    kapi = {**_kapi("doguran", ""), "Argumanlar": [str(betik), str(pid), str(derinlik), str(betik)]}
    bas = time.time()
    rc, cikti = kos(kapi, _baslatilamayan(tmp_path, pid))
    # sağlam: kaynak-metni — testin kendi süreç kimliği dosyası, ürün kodu değil
    doguran = int(pid.read_text(encoding="utf-8"))
    # Ölen sürecin numarası çocuklarının kaydında kalır; saat, numarayı daha önce taşımış yabancı bir sürecin çocuğunu ayırır.
    kalan = [s for s in psutil.process_iter(["ppid", "create_time"]) if s.info["ppid"] == doguran]
    kalan = [s for s in kalan if s.info["create_time"] >= bas]
    for s in kalan:
        with contextlib.suppress(psutil.NoSuchProcess):
            s.kill()
    assert rc == 9 and not _yasayan(doguran), cikti[-1500:]
    assert not kalan, f"{len(kalan)} yetim süreç"


def test_KRITIK_bos_kapi_listesi_DURDURUR(kos):
    rc, cikti = kos()
    assert rc == 9 and "listesi BOS" in cikti, cikti[-800:]


def test_betik_YALNIZ_ASCII():
    """publish_release.ps1 bu dosyayı PS 5.1'de yükler: BOM'suz betiği ANSI okur (4A-1.6)."""
    assert BETIK.read_bytes().isascii()
