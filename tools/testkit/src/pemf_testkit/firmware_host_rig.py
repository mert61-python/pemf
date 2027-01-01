# Author: mertaygn, cglrgrkn
"""ANA MAKİNE ISR KOŞUM TAKIMI — Python tarafı. ⚠️ pytest TOPLAMAZ (`test_` ön eki yok; `topology.py` deseni).

GERÇEK `firmware/stm32_pemf/Core/Src/main.c` `firmware/tests/host/isr_run.c` ile aynı çeviri biriminde derlenir;
TIM1 ISR'ı tick tick koşar, her BSRR yazımı (port, değer, öncesindeki NOP sayısı) sırayla kaydedilir (Dalga 1 · 1-B:
D1.21, D1.25–D1.28). Kaynağın iki satır biçimi derlemeden önce değiştirilir (anlam aynı):
    `X->BSRR = v;`              → `pemf_host_bsrr(X, v);`
    `__asm volatile("nop");`    → `pemf_host_nop();`
Dönüşüm sayıları DOĞRULANIR (sıfır dönüşüm = aparat kör → hata).

⚠️ DERLEYİCİ YOKSA KAPI SKIP ETMEZ, FAIL EDER (plan 4A-2 SKIP→FAIL; D1.26 orkestratör notu). Bulma sırası:
`PEMF_CC` ortam değişkeni (`gcc`/`cc`/`clang` ya da `cl`) → Windows: `PEMF_VCVARS` / VS Build Tools `vcvars64.bat`
(vswhere) → PATH'te gcc/cc/clang. CI'daki ubuntu gcc aynı kaynağı derler (yalnız standart C11).
"""

from __future__ import annotations

import functools
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from pemf_testkit import kok

KOK = kok()
MAIN_C = KOK / "firmware" / "stm32_pemf" / "Core" / "Src" / "main.c"
INC = KOK / "firmware" / "stm32_pemf" / "Core" / "Inc"
TAKIM = kok() / "firmware" / "tests" / "host"

_VCVARS_ADAYLARI = [
    Path(r"C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools\VC\Auxiliary\Build\vcvars64.bat"),
    Path(r"C:\Program Files\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat"),
    Path(r"C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat"),
]


def _vswhere_vcvars() -> Path | None:
    vswhere = Path(r"C:\Program Files (x86)\Microsoft Visual Studio\Installer\vswhere.exe")
    if not vswhere.is_file():
        return None
    try:
        r = subprocess.run(
            [str(vswhere), "-latest", "-products", "*", "-find", r"VC\Auxiliary\Build\vcvars64.bat"],
            capture_output=True,
            text=True,
            timeout=30,
            encoding="utf-8",
            errors="replace",
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    yol = (r.stdout or "").strip().splitlines()
    return Path(yol[0]) if yol and Path(yol[0]).is_file() else None


def derleyici() -> tuple[str, str] | None:
    """('msvc', vcvars64.bat) | ('gcc', çalıştırılabilir) | None."""
    istek = os.environ.get("PEMF_CC", "").strip()
    if istek:
        if istek.lower() in ("cl", "msvc"):
            v = (
                os.environ.get("PEMF_VCVARS")
                or _vswhere_vcvars()
                or next((p for p in _VCVARS_ADAYLARI if p.is_file()), None)
            )
            return ("msvc", str(v)) if v else None
        yol = shutil.which(istek)
        return ("gcc", yol) if yol else None
    if sys.platform == "win32":
        v = os.environ.get("PEMF_VCVARS")
        v = Path(v) if v else (_vswhere_vcvars() or next((p for p in _VCVARS_ADAYLARI if p.is_file()), None))
        if v and Path(v).is_file():
            return ("msvc", str(v))
    for ad in ("gcc", "cc", "clang"):
        yol = shutil.which(ad)
        if yol:
            return ("gcc", yol)
    return None


def derleyici_gerekli() -> tuple[str, str]:
    import pytest

    d = derleyici()
    if d is None:
        pytest.fail(
            "C derleyicisi YOK — firmware ISR kapısı SKIP EDİLMEZ (plan 4A-2: sessiz atlama kapıyı kör bırakır). "
            "MSVC Build Tools (vcvars64.bat; PEMF_VCVARS ile yol verilebilir) ya da gcc kurun / PEMF_CC ayarlayın.",
            pytrace=False,
        )
    return d


_BSRR = re.compile(r"([A-Za-z_][\w\.\[\]]*)->BSRR\s*=\s*([^;]+);")
_NOP = '__asm volatile("nop");'


@functools.lru_cache(maxsize=None)
def msvc_ortami(vcvars: str) -> dict[str, str]:
    """`vcvars64.bat`ın kurduğu ortam, süreç başına BİR kez. Betik yüzlerce satırdır ve her satırda diske gidip işlemci sırası bekler: dolu
    GitHub koşucusunda 1,4 sn'lik derleme 270-300 sn sürüyor, bu sürede yalnız 0,3 sn işlemci alıyordu (koşu 53056998866) ve her derleme
    betiği yeniden koşuyordu. Sınır yalnız takılma sigortasıdır. Kullanım ölçümü gönderen PowerShell kapatılır."""
    with tempfile.TemporaryDirectory(prefix="pemf_vcvars_", ignore_cleanup_errors=True) as d:
        bat = Path(d) / "ortam.bat"
        bat.write_text(f'@echo off\r\ncall "{vcvars}" >nul || exit /b 91\r\nset\r\n', encoding="oem", newline="")
        # `/u`: `set` çıktısı UTF-16'dır; Türkçe kullanıcı adı taşıyan yol makinenin kod sayfasından geçmez. Kendi gizli konsolunda koşar:
        # ortak konsolun kod sayfasını yan yana koşan bir PowerShell testi UTF-8'e çevirebilir, o an dosyadaki Türkçe harfli yol bulunamaz.
        r = subprocess.run(
            ["cmd", "/u", "/c", str(bat)],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            timeout=900,
            env={**os.environ, "VSCMD_SKIP_SENDTELEMETRY": "1"},
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    assert r.returncode == 0, f"vcvars64.bat ortamı kuramadı (rc={r.returncode}): {vcvars}"
    satirlar = r.stdout.decode("utf-16-le").splitlines()
    return {ad.upper(): deger for ad, _, deger in (s.partition("=") for s in satirlar) if ad}


def msvc_kos(vcvars: str, argumanlar: list[str], dizin: Path) -> subprocess.CompletedProcess:
    """`cl <argümanlar>` — derleyicinin bütün çıktısı `stdout`ta. Çıktı boruya değil dosyaya yazılır: cl.exe'nin geride bıraktığı
    `vctip.exe` boruyu devralsa `subprocess.run` biten derlemeyi beklerdi."""
    ortam = msvc_ortami(vcvars)
    cl = shutil.which("cl", path=ortam["PATH"])
    assert cl, f"vcvars64.bat koştu ama cl.exe yolda yok: {vcvars}"
    return derleyici_kos([cl, "/nologo", *argumanlar], dizin, ortam)


def derleyici_kos(
    komut: list[str], dizin: Path, ortam: dict[str, str] | None = None, sinir_sn: float = 300
) -> subprocess.CompletedProcess:
    gunluk = dizin / "derleyici.log"
    with gunluk.open("wb") as cikis:
        r = subprocess.run(
            komut,
            cwd=str(dizin),
            stdin=subprocess.DEVNULL,
            stdout=cikis,
            stderr=subprocess.STDOUT,
            timeout=sinir_sn,
            env=ortam,
        )
    return subprocess.CompletedProcess(komut, r.returncode, gunluk.read_text(encoding="utf-8", errors="replace"), "")


def donustur(kaynak: str) -> tuple[str, int, int]:
    """(dönüştürülmüş metin, BSRR yazımı sayısı, NOP sayısı)."""
    nop = kaynak.count(_NOP)
    metin = kaynak.replace(_NOP, "pemf_host_nop();")
    metin, bsrr = _BSRR.subn(r"pemf_host_bsrr(\1, \2);", metin)
    return metin, bsrr, nop


def derle(kaynak: str, dizin: Path) -> Path:
    """`kaynak` (main.c METNİ) için koşum takımını `dizin`de derle → exe yolu."""
    tur, arac = derleyici_gerekli()
    metin, bsrr, nop = donustur(kaynak)
    assert bsrr >= 10, f"aparat: main.c'de yalnız {bsrr} BSRR yazımı dönüştürüldü (biçim değişmiş — kenar günlüğü KÖR)"
    dizin.mkdir(parents=True, exist_ok=True)
    (dizin / "main_host.c").write_text(metin, encoding="utf-8")
    (dizin / "tu.c").write_text(
        '#define KAYNAK "main_host.c"\n#include "' + (TAKIM / "isr_run.c").as_posix() + '"\n', encoding="utf-8"
    )
    exe = dizin / ("isr_kosum.exe" if sys.platform == "win32" else "isr_kosum")
    stub, inc = (TAKIM / "stub").as_posix(), INC.as_posix()
    if tur == "msvc":
        bayrak = ["/std:c11", "/W3", "/utf-8", "/wd4996", "/wd4267", "/wd4244", "/wd4305"]
        yollar = ["/I", str(dizin), "/I", stub, "/I", inc]
        r = msvc_kos(arac, [*bayrak, *yollar, "tu.c", f"/Fe:{exe.name}", "/Fo:tu.obj"], dizin)
    else:
        # CT1 g (istem 66 · Y326): `PEMF_FW_KAPSAM=1` → gcov ölçümü (`tools/ci/firmware_cov.py` .gcda'ları okur). Yalnız gcc kolu.
        kapsam = ["--coverage"] if os.environ.get("PEMF_FW_KAPSAM") == "1" else []
        r = derleyici_kos(
            [
                arac,
                "-std=c11",
                "-O0",
                "-w",
                *kapsam,
                f"-I{dizin}",
                f"-I{stub}",
                f"-I{inc}",
                "tu.c",
                "-o",
                exe.name,
                "-lm",
            ],
            dizin,
        )
    assert r.returncode == 0 and exe.is_file(), f"derleme başarısız ({tur}):\n{r.stdout[-4000:]}"
    return exe


#: Tek koşunun süre sınırları (sn), sırayla. Olağan koşu 1 sn'nin altındadır. Program yalnız girdisine bağlıdır: takılan tek süreç öldürülüp
#: bir kez yinelenir, kaynaktaki gerçek sonsuz döngü iki sınırı da doldurur ve kırmızı kalır.
KOSUM_SINIRLARI_SN = (60, 300)


def kos(
    exe: Path, *args, gunluk_bas: int | None = None, kip_bas: int | None = None, kip: tuple[int, int] | None = None
) -> list[str]:
    """`gunluk_bas`: "B" günlüğü bu tick'ten başlar (isr kipi; ISR yine baştan koşar — isr_run.c ISR_GUNLUK_BAS).
    `kip_bas`: sürüş kipi isteği (unipolar maskesi) döngüden önce · `kip=(tick, maske)`: çalışırken kip değişimi."""
    ek = {}
    if gunluk_bas is not None:
        ek["ISR_GUNLUK_BAS"] = str(int(gunluk_bas))
    if kip_bas is not None:
        ek["ISR_KIP_BAS"] = str(int(kip_bas))
    if kip is not None:
        ek["ISR_KIP_TICK"], ek["ISR_KIP_MASKE"] = str(int(kip[0])), str(int(kip[1]))
    env = {**os.environ, **ek} if ek else None
    r = None
    for sinir in KOSUM_SINIRLARI_SN:
        try:
            r = subprocess.run(
                [str(exe), *map(str, args)],
                capture_output=True,
                text=True,
                timeout=sinir,
                env=env,
                encoding="utf-8",
                errors="replace",
            )
            break
        except subprocess.TimeoutExpired:
            continue
    assert r is not None, f"koşum takımı yanıt vermedi (sınırlar {KOSUM_SINIRLARI_SN} sn): {' '.join(map(str, args))}"
    assert r.returncode == 0, f"koşum takımı rc={r.returncode}: {r.stderr[-800:]}"
    return r.stdout.splitlines()


def harita(exe: Path) -> tuple[dict[int, tuple[str, int, str, int]], dict[int, bool]]:
    pinler, uni = {}, {}
    for s in kos(exe, "harita"):
        p = s.split()
        if p[0] == "H":
            pinler[int(p[1])] = (p[2], int(p[3]), p[4], int(p[5]))
        elif p[0] == "K":
            uni[int(p[1])] = p[2] == "1"
    return pinler, uni


def bsrr_olaylari(satirlar: list[str]) -> list[tuple[int, str, int, int]]:
    return [(int(p[1]), p[2], int(p[3], 16), int(p[4])) for p in (s.split() for s in satirlar) if p and p[0] == "B"]


def durumlar(satirlar: list[str]) -> list[tuple[int, int, int, int, int]]:
    return [tuple(int(x) for x in p[1:6]) for p in (s.split() for s in satirlar) if p and p[0] == "S"]


def sabit(ad: str, kaynak: str | None = None) -> int:
    """main.c'deki `#define <ad> <sayı>[U]` — YORUMU SOYULMUŞ metinden (yorumdaki kopya sayılmaz)."""
    from pemf_testkit.c_strip import c_soy

    m = re.search(
        rf"^\s*#define\s+{ad}\s+(\d+)U?\b",
        c_soy(kaynak if kaynak is not None else MAIN_C.read_text(encoding="utf-8")),
        re.M,
    )
    assert m, f"main.c'de (yorum dışı) #define {ad} yok"
    return int(m.group(1))


def bacak_analizi(olaylar, pinler, bobinler, baslangic_tick: int = 0):
    """Her BSRR yazımından sonra bobin bacaklarının seviyesi → ihlaller ve kenarlar.

    Dönüş: {bobin: {"cakisma": [tick], "kenarlar": [(tick, bacak, yeni_seviye, onceki_nop, onceki_olay)]}}
    `onceki_olay`: aynı tick'te bu yazımdan hemen önceki yazım (port, değer) ya da None."""
    seviye = {(port, pin): 0 for (pa, ia, pb, ib) in pinler.values() for (port, pin) in ((pa, ia), (pb, ib))}
    sonuc = {i: {"cakisma": [], "kenarlar": []} for i in bobinler}
    onceki = None
    for tick, port, deger, nop in olaylar:
        set_, reset = deger & 0xFFFF, (deger >> 16) & 0xFFFF
        degisen = []
        for (p, pin), sv in list(seviye.items()):
            if p != port:
                continue
            yeni = 1 if (set_ & pin) else (0 if (reset & pin) else sv)
            if yeni != sv:
                seviye[(p, pin)] = yeni
                degisen.append((pin, yeni))
        for i in bobinler:
            pa, ia, pb, ib = pinler[i]
            for pin, yeni in degisen:
                bacak = "A" if (port, pin) == (pa, ia) else ("B" if (port, pin) == (pb, ib) else None)
                if bacak and tick >= baslangic_tick:
                    sonuc[i]["kenarlar"].append(
                        (tick, bacak, yeni, nop, onceki if onceki and onceki[0] == tick else None)
                    )
            if seviye[(pa, ia)] and seviye[(pb, ib)] and tick >= baslangic_tick:
                sonuc[i]["cakisma"].append(tick)
        onceki = (tick, port, deger)
    return sonuc
