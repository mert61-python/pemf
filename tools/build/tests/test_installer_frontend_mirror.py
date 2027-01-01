# Author: mertaygn, cglrgrkn
r"""Web dışa aktarımı TEK yerde kalır (`frontend/ui/dist`): iki derleme betiği de kaynağını silmez, kök `frontend\dist` AYNASI doğmaz.

DENETİM BULGUSU (2026-08-17). `build_installer.ps1`, 2026-08-15 "tek kaynak" değişikliğinden beri kaynağı ve hedefi AYNI olan bir
aynalama adımı taşıyordu: `Remove-Item` taze dışa aktarımı SİLİYOR, `Copy-Item` kaynağı bulamıyor, `$ErrorActionPreference = "Stop"`
yüzünden Inno kurucusu varsayılan yolda hiç derlenemiyordu. O gün "kaynak == hedef ise atla" istisnasıyla kapatıldı.

C6 (istem 91, 2026-12-26): ayna TAMAMEN kalktı. `PEMF_Backend_onedir.spec` ve kaynaktan koşan sunucu `frontend/ui/dist`'i okur;
`build_backend_exe.ps1 -SkipWeb` de orayı denetler. İkinci kopya kalsaydı bayatladığında kaynaktan koşan sunucu ESKİ arayüzü sunardı.
`dist\version.json` da yazılmaz: okuyanı yoktu ve spec `dist`'i olduğu gibi paketlediği için pakete fazladan dosya girerdi.

⚠️ NEDEN GREP DEĞİL: test bloğu METİN olarak denetlemiyor, iki betikten çıkarıp **gerçekten çalıştırıyor** (npm sahte: `export:web`
örnek bir dışa aktarım yazar) ve sonucu diskte ölçüyor. Kaynak-metin denetimleri bu depoda bir kez "kâğıttan kaplan" çıktı
(`test_treatment_persistence.py` `-wal` grep'i TypeError'lı kodu geçiriyordu).
"""

import os
import shutil
import subprocess
from pathlib import Path

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok

KOK = kok()
BACKEND = KOK / "tools" / "build" / "build_backend_exe.ps1"
KURUCU = KOK / "tools" / "build" / "build_installer.ps1"

# ⚠️ Neden açık çıpa: bloklar `if/else` içeriyor; örtük bir son bloğu YARIDA keserdi. Çıpa taşınırsa test AÇIKÇA kırılır.
BAS_CIPA = "=== PEMF-WEB-CIKTISI-BASI ==="
SON_CIPA = "=== PEMF-WEB-CIKTISI-SONU ==="

_SURUCU = r"""
$ErrorActionPreference = "Stop"
function Info($m) { Write-Host "BILGI: $m" }
function Warn($m) { Write-Host "UYARI: $m" }
function Die($m) { Write-Host "DUR: $m"; exit 3 }
function Write-OK($m) { Write-Host "OK: $m" }
function Write-Fail($m) { Write-Host "DUR: $m"; exit 3 }
function Invoke-NpmCleanInstall { param($Label) }
function npx { }
function npm {
    $global:LASTEXITCODE = 0
    if ("$args" -eq "run export:web") {
        New-Item -ItemType Directory -Force "dist\_expo\static\js\web" | Out-Null
        Set-Content "dist\index.html" "<html>YENI</html>"
        Set-Content "dist\_expo\static\js\web\entry-1.js" "yeni"
    }
}
"""


def _powershell():
    return next((shutil.which(a) for a in ("pwsh", "powershell") if shutil.which(a)), None)


gerekli = pytest.mark.skipif((_powershell() is None) and not capraz.ZORUNLU, reason="PowerShell bulunamadi")


def _blok(betik: Path) -> str:
    satirlar = betik.read_text(encoding="utf-8-sig", errors="replace").splitlines()
    bas = [i for i, s in enumerate(satirlar) if BAS_CIPA in s]
    son = [i for i, s in enumerate(satirlar) if SON_CIPA in s]
    assert len(bas) == len(son) == 1 and bas < son, f"{betik.name}: web çıktısı çıpaları bozuk ({bas}, {son})"
    return "\n".join(satirlar[bas[0] : son[0] + 1])


def _kos(kok: Path, betik: Path, *, atla: bool) -> subprocess.CompletedProcess:
    (kok / "frontend" / "ui").mkdir(parents=True, exist_ok=True)
    (kok / "frontend" / "ui" / "package.json").write_text("{}", encoding="utf-8")
    (kok / "frontend" / "ui" / "package-lock.json").write_text("{}", encoding="utf-8")
    (kok / "tools" / "version").mkdir(parents=True, exist_ok=True)
    (kok / "tools" / "version" / "VERSION").write_text("9.9.9\n", encoding="utf-8")
    girdi = f"$GuiRoot = $ProjectRoot = '{kok}'\n$AppVersion = '9.9.9'\n$SkipWeb = ${str(atla).lower()}\n"
    surucu = kok / "surucu.ps1"
    surucu.write_text(_SURUCU + girdi + _blok(betik) + "\nexit 0\n", encoding="utf-8-sig")
    ortam = {k: v for k, v in os.environ.items() if k != "PEMF_SKIP_FRONTEND"}
    if atla:
        ortam["PEMF_SKIP_FRONTEND"] = "1"
    return subprocess.run(
        [_powershell(), "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(surucu)],
        capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120, env=ortam,
    )  # fmt: skip


def _dist_agaci(kok: Path) -> set[str]:
    d = kok / "frontend" / "ui" / "dist"
    return {p.relative_to(d).as_posix() for p in d.rglob("*") if p.is_file()}


@gerekli
@pytest.mark.parametrize("betik", [BACKEND, KURUCU], ids=["backend", "kurucu"])
def test_KRITIK_taze_disa_aktarim_frontend_ui_dist_te_KALIR_kokte_AYNA_DOGMAZ(tmp_path, betik):
    eski = tmp_path / "frontend" / "ui" / "dist"
    eski.mkdir(parents=True)
    (eski / "bayat.js").write_text("eski", encoding="utf-8")
    r = _kos(tmp_path, betik, atla=False)
    assert r.returncode == 0, f"web adımı durdu:\n{r.stdout}\n{r.stderr}"
    # Yalnız dışa aktarımın kendi dosyaları: bayat dosya gitti, `version.json` gibi pakete girecek bir ek YOK
    assert _dist_agaci(tmp_path) == {"index.html", "_expo/static/js/web/entry-1.js"}
    assert not (tmp_path / "frontend" / "dist").exists(), "kök ayna geri geldi → bayatlayabilen ikinci arayüz kopyası"


@gerekli
@pytest.mark.parametrize("betik", [BACKEND, KURUCU], ids=["backend", "kurucu"])
def test_KRITIK_atlama_kipi_frontend_ui_dist_i_denetler_ESKI_AYNAYA_kanmaz(tmp_path, betik):
    """-SkipWeb / PEMF_SKIP_FRONTEND: hazır çıktı yoksa DUR; kökte kalmış eski `frontend\\dist` onu "var" saydıramaz (paket arayüzsüz çıkardı)."""
    ayna = tmp_path / "frontend" / "dist" / "_expo" / "static" / "js" / "web"
    ayna.mkdir(parents=True)
    (ayna / "entry-0.js").write_text("eski", encoding="utf-8")
    (tmp_path / "frontend" / "dist" / "index.html").write_text("<html>ESKI</html>", encoding="utf-8")
    r = _kos(tmp_path, betik, atla=True)
    assert r.returncode == 3 and "DUR:" in r.stdout, f"eski aynaya kandı:\n{r.stdout}\n{r.stderr}"

    ui = tmp_path / "frontend" / "ui" / "dist" / "_expo" / "static" / "js" / "web"
    ui.mkdir(parents=True)
    (ui / "entry-1.js").write_text("yeni", encoding="utf-8")
    (tmp_path / "frontend" / "ui" / "dist" / "index.html").write_text("<html>YENI</html>", encoding="utf-8")
    r = _kos(tmp_path, betik, atla=True)
    assert r.returncode == 0, f"hazır çıktı varken durdu:\n{r.stdout}\n{r.stderr}"
    assert _dist_agaci(tmp_path) == {"index.html", "_expo/static/js/web/entry-1.js"}


if __name__ == "__main__":
    raise SystemExit(pytest.main([os.path.abspath(__file__), "-v"]))
