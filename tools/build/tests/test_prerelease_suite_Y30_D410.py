# -*- coding: utf-8 -*-
"""Y30 · D4.10 · B-10.3 — yayın öncesi ZORUNLU süit yayın betiğine BAĞLI; CI atlamaları nedeniyle listeler.

🔴 ÖLÇÜLEN DURUM (2026-10-10, 4-A): `tests.yml`'in pytest satırlarında `-rs` yoktu (≥193 atlama nedensiz "yeşil"
okunuyordu); `PEMF_CAPRAZ_KAYNAK_ZORUNLU` / `PEMF_GOLDEN_REQUIRED` hiçbir `.ps1`/`.yml`de ayarlanmıyordu — "yayın makinesi
bayrağı ayarlar" güvencesinin karşılığı YOKTU. Sahip kararı Y30: zorunlu süit YAYIN BETİĞİNE BAĞLI adımdır, süit
geçmeden betik ilerlemez (bu kapı betiği GÖLGELİ koşumla ölçer). Y877: süit, yalnız bu bilgisayarın koşabildiği kümedir; kalanı GitHub koşar.

KAPI (davranış):
  · `publish_release.ps1` gerçek pwsh'ta, geçici bir kopyada koşulur; `prerelease_suite.ps1` yerine kayıtçı taslak,
    `git` / `gh` / `Invoke-RestMethod` / `Invoke-WebRequest` kayıtçı GÖLGE fonksiyonlar. ⚠️ Çifte emniyet: alt sürecin
    PATH'i BOŞ bir dizindir — gölge düşse bile gerçek `git` (kimlik deposu) bulunamaz; ağ çağrısı gölgede `throw` eder.
    Süit düşünce: git/ağ YOK, çıkış ≠ 0. KARŞIT: süit geçince betik ilerler (bütün kapılar BİTTİKTEN sonra `GIT …`).
  · Gerçek `prerelease_suite.ps1` geçici bir test dizinine karşı koşulur: dış ortamda iki bayrak bilerek "0" iken
    (koşucu maskelemesin) süreçte ikisi de "1", `-rs` atlama nedenini basar, kırmızı test çıkış kodunu TAŞIR.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok
from pemf_testkit.shared.prerelease_suite_Y30_D410 import BETIKLER, _publish_golge, _pwsh_gerekli, _yaz_bom

KOK = kok()


# ── 1) CI: atlama nedenleri görünür ─────────────────────────────────────────


def test_KRITIK_CI_pytest_satirlari_ATLAMA_NEDENINI_listeler():
    yaml = capraz.paket_yoksa_atla("yaml", sebep="pyyaml yok")
    # CH2 (istem 99): süit parça işinde (`pytest @ci_parca.txt`)
    adimlar = yaml.safe_load((KOK / ".github" / "workflows" / "tests.yml").read_text(encoding="utf-8"))["jobs"][
        "backend-parca"
    ]
    pytestli = [str(a.get("run", "")) for a in adimlar["steps"] if "pytest @ci_parca.txt" in str(a.get("run", ""))]
    # YS1b · Y320: backend matrisi yalnız windows-latest — Linux pytest adımı kalktı (2 → 1).
    assert len(pytestli) == 1, f"tek (Windows) pytest adımı bekleniyordu (Y320): {pytestli}"
    eksik = [r for r in pytestli if not re.search(r"(^|\s)-r[a-zA-Z]*s", r)]
    assert not eksik, f"`-rs` YOK — CI atlamaları nedensiz yeşil okunur: {eksik}"
    ozetsiz = [r for r in pytestli if not _rapor_harfleri_kirmiziyi_da_listeler(r)]
    assert not ozetsiz, (
        f"pytest `-r` harfleri kırmızıları listelemiyor: {ozetsiz} — `-r<harfler>` varsayılan `fE`nin YERİNE geçer; `-rs` tek "
        "başına kısa özetteki FAILED/ERROR satırlarını SİLER (4A-4.1). `-rfEs` (ya da `-ra`) kullanın."
    )


def _rapor_harfleri_kirmiziyi_da_listeler(komut: str) -> bool:
    """4A-4.1 (4-A incelemesi, ölçüldü pytest 9.1.1): `-r` seçeneği varsayılanı (`fE`) EKLEMEZ, DEĞİŞTİRİR. Komuttaki bütün
    `-r<harfler>` birleşimi `a`/`A` içermeli ya da `f`, `E` ve `s`'nin üçünü de içermeli."""
    harfler = "".join(re.findall(r"(?:^|\s)-r([a-zA-Z]+)", komut))
    return bool(set("aA") & set(harfler)) or set("fEs") <= set(harfler)


# ── 2) publish_release.ps1: süit geçmeden İLERLEMEZ ─────────────────────────


def test_KRITIK_publish_SUIT_GECMEZSE_kimlik_ve_aga_DOKUNMADAN_durur(tmp_path):
    rc, kayit, cikti = _publish_golge(tmp_path, suit_rc=3)
    assert kayit == ["CI", "MT", "SUIT"], (
        f"süit düştüğü hâlde publish ilerledi ya da süiti hiç çağırmadı: {kayit}\n{cikti[-800:]}"
    )
    assert rc == 9 and "Y30" in cikti and "PUBLISH-BITTI" not in cikti, f"rc={rc}\n{cikti[-800:]}"


def test_KARSIT_KANIT_publish_SUIT_GECERSE_ILERLER(tmp_path):
    """Ölçücü kör değil: süit geçince publish kimlik adımına GEÇER (kapılar → GIT); gölge git boş döner → token yok."""
    rc, kayit, cikti = _publish_golge(tmp_path, suit_rc=0)
    assert kayit[:3] == ["CI", "MT", "SUIT"] and kayit[3:] == ["GIT credential fill .CI.MT.SUIT"], (
        f"{kayit}\n{cikti[-800:]}"
    )
    assert "IRM" not in kayit and rc == 9 and "token bulunamadi" in cikti, f"rc={rc} {kayit}\n{cikti[-800:]}"


# ── 3) prerelease_suite.ps1: ZORUNLU kip + -rs + çıkış kodu ────────────────

_ORNEK_TEST = """import os
import pytest


def test_bayraklar():
    assert os.environ.get("PEMF_CAPRAZ_KAYNAK_ZORUNLU") == "1"
    assert os.environ.get("PEMF_GOLDEN_REQUIRED") == "1"


def test_atlanan():
    pytest.skip("Y30-ATLAMA-NEDENI")
"""


def _suit_kos(tmp_path: Path, kirmizi: bool) -> tuple[int, str]:
    pwsh = _pwsh_gerekli()
    hedef = tmp_path / ("kirmizi" if kirmizi else "yesil")
    hedef.mkdir()
    (hedef / "pytest.ini").write_text("[pytest]\n", encoding="utf-8")
    ek = "\n\ndef test_kirmizi():\n    assert False, 'Y30-KIRMIZI'\n" if kirmizi else ""
    (hedef / "test_y30_ornek.py").write_text(_ORNEK_TEST + ek, encoding="utf-8")
    env = dict(os.environ, PEMF_CAPRAZ_KAYNAK_ZORUNLU="0", PEMF_GOLDEN_REQUIRED="0", PYTHONDONTWRITEBYTECODE="1")
    komut = [pwsh, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"]
    komut += [
        str(BETIKLER / "prerelease_suite.ps1"),
        "-PytestOnek",
        f"{sys.executable},-m,pytest",
        "-Hedef",
        str(hedef),
    ]
    r = subprocess.run(
        komut, cwd=tmp_path, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=300
    )
    return r.returncode, r.stdout + r.stderr


def test_KRITIK_yayin_oncesi_suit_ZORUNLU_kipte_kosar_ve_ATLAMA_nedenini_listeler(tmp_path):
    rc, cikti = _suit_kos(tmp_path, kirmizi=False)
    assert rc == 0, f"bayraklar süreçte '1' değil ya da süit düştü (rc={rc}):\n{cikti[-1500:]}"
    assert "1 passed, 1 skipped" in cikti, cikti[-1500:]
    assert "Y30-ATLAMA-NEDENI" in cikti, f"-rs yok: atlama nedeni listelenmedi\n{cikti[-1500:]}"


def test_KRITIK_yayin_oncesi_suit_KIRMIZIYI_cikis_koduyla_TASIR(tmp_path):
    rc, cikti = _suit_kos(tmp_path, kirmizi=True)
    assert rc == 1, f"kırmızı süit çıkış kodu taşınmadı (rc={rc}) — publish bunu GEÇTİ sanardı\n{cikti[-1500:]}"
    assert "1 failed" in cikti and "YAYIN DURDU" in cikti, cikti[-1500:]
    # 4A-4.1: betiğin "kırmızıları ve atlama nedenlerini okuyun" iletisi kısa özete yönlendirir — kırmızı orada ADIYLA görünmeli
    # (4-A'nın ZORUNLU tam süit çıktısında 22 kırmızıya karşı FAILED/ERROR satırı 0, SKIPPED satırı 116'ydı).
    assert re.search(r"^FAILED \S*test_y30_ornek\.py::test_kirmizi\b", cikti, re.M), (
        f"kırmızı test kısa özette ADIYLA listelenmedi (`-rs` varsayılan `-rfE`yi siler):\n{cikti[-1500:]}"
    )


def test_KRITIK_yayin_oncesi_suit_HEDEFSIZ_cagrida_YEREL_KUMEYI_kosar(tmp_path):
    """Y877: hedef verilmezse pytest depo kökünde `local_suite.py`'nin verdiği hedeflerin HEPSİYLE koşar; tek dosyaya daralan varsayılan
    kümeyi yeşil bitirir, geri kalanı hiç koşmadan yayın geçerdi."""
    pwsh = _pwsh_gerekli()
    kayit = tmp_path / "kayit.json"
    sarmal = (
        tmp_path / "sarmal.py"
    )  # `<python> sarmal.py …` pytest yerine; küme betiği `<python> local_suite.py` ile gerçek koşar
    sarmal.write_text(
        f"import json, os, sys\nopen({str(kayit)!r}, 'w', encoding='utf-8').write(json.dumps([os.getcwd(), sys.argv[1:]]))\n",
        encoding="utf-8",
    )
    komut = [pwsh, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"]
    komut += [str(BETIKLER / "prerelease_suite.ps1"), "-PytestOnek", f"{sys.executable},{sarmal}"]
    r = subprocess.run(
        komut, cwd=tmp_path, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=300
    )
    assert r.returncode == 0 and kayit.is_file(), f"rc={r.returncode}\n{(r.stdout + r.stderr)[-1500:]}"
    dizin, argumanlar = json.loads(kayit.read_text(encoding="utf-8"))
    assert Path(dizin).resolve() == KOK.resolve(), f"pytest depo kökünde koşmuyor: {dizin}"
    kume = subprocess.run(
        [sys.executable, str(BETIKLER / "local_suite.py")], capture_output=True, text=True, encoding="utf-8", timeout=60
    ).stdout.split()
    assert len(kume) > 40 and argumanlar == ["-q", "-rfEs", "-p", "no:cacheprovider", *kume], argumanlar


@pytest.mark.parametrize("govde", ["import sys; sys.exit(2)", "pass"], ids=["hata", "bos"])
def test_KRITIK_yerel_kume_KURULAMAZSA_pytest_HIC_kosmaz_ve_DURUR(tmp_path, govde):
    """Hedefsiz kalan pytest bütün süiti (ya da bir yapılandırma hatasında hiçbir şeyi) koşardı; ikisi de yayın kapısı değildir."""
    d = tmp_path / "depo" / "tools" / "release"
    d.mkdir(parents=True)
    shutil.copy2(BETIKLER / "prerelease_suite.ps1", d / "prerelease_suite.ps1")
    (d / "local_suite.py").write_text(govde + "\n", encoding="utf-8")
    (tmp_path / "sarmal.py").write_text("print('PYTEST-KOSTU')\n", encoding="utf-8")
    komut = [_pwsh_gerekli(), "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"]
    komut += [str(d / "prerelease_suite.ps1"), "-PytestOnek", f"{sys.executable},{tmp_path / 'sarmal.py'}"]
    r = subprocess.run(
        komut, cwd=tmp_path, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=300
    )
    cikti = r.stdout + r.stderr
    assert r.returncode == 2 and "KURULAMADI" in cikti and "PYTEST-KOSTU" not in cikti, f"rc={r.returncode}\n{cikti}"


# ── 4) pwsh 7'nin modül yolu pytest'in açtığı Windows PowerShell 5.1'e SIZMAZ ──
# ⚠️ ÖLÇÜLDÜ (4-A ZORUNLU koşusu, 2026-10-10): betik pwsh 7'de koşar; pwsh kendi modül dizinlerini süreç `PSModulePath`ine
# ekler, pytest → `powershell.exe` (5.1) bunu MİRAS alır ve `Microsoft.PowerShell.Security`nin 7 sürümünü yükleyemez →
# "Get-Acl … module could not be loaded" → 9 ACL testi (D2.79/D2.81/Y96) YALANCI KIRMIZI, Y30 her yayını durdururdu.
# (pwsh `powershell.exe`yi DOĞRUDAN açınca yolu kendisi ayıklar; araya python girince ayıklama YOK.)

_ACL_TEST = """import os
import subprocess


def test_alt_powershell51_get_acl():
    r = subprocess.run(
        ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", f"(Get-Acl -LiteralPath '{os.getcwd()}').Sddl"],
        capture_output=True, text=True, timeout=120,
    )
    assert r.returncode == 0 and "D:" in r.stdout, "Y30-GETACL-DUSTU " + (r.stdout + r.stderr)[-300:]
"""
_ACL_SARMAL = """param([string]$Betik, [string]$Onek, [string]$Hedef)
$once = $env:PSModulePath
& $Betik -PytestOnek $Onek -Hedef $Hedef
$rc = $LASTEXITCODE
if ($env:PSModulePath -ne $once) { Write-Host 'Y30-PSMODULEPATH-GERI-YUKLENMEDI'; exit 97 }
exit $rc
"""


def test_KRITIK_yayin_oncesi_suit_pwsh7_modul_yolunu_alt_PowerShell51e_SIZDIRMAZ_ve_GERI_yukler(tmp_path):
    pwsh = _pwsh_gerekli()
    if os.name != "nt" or not shutil.which("powershell.exe"):
        capraz.atla("Windows PowerShell 5.1 yalnız Windows'ta")
    hedef = tmp_path / "acl"
    hedef.mkdir()
    (hedef / "pytest.ini").write_text("[pytest]\n", encoding="utf-8")
    (hedef / "test_y30_acl.py").write_text(_ACL_TEST, encoding="utf-8")
    _yaz_bom(tmp_path / "sarmal.ps1", _ACL_SARMAL)
    komut = [pwsh, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(tmp_path / "sarmal.ps1")]
    komut += ["-Betik", str(BETIKLER / "prerelease_suite.ps1"), "-Onek", f"{sys.executable},-m,pytest"]
    komut += ["-Hedef", str(hedef)]
    r = subprocess.run(
        komut, cwd=hedef, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=300
    )
    cikti = r.stdout + r.stderr
    assert "Y30-GETACL-DUSTU" not in cikti and r.returncode == 0, f"rc={r.returncode}\n{cikti[-1500:]}"
    assert "1 passed" in cikti, cikti[-1500:]
