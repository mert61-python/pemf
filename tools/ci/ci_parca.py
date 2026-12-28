# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""CI PARÇALAMA (istem 99 CH2 · Y438) — backend süitini K paralel CI işine (`backend parça N/K`) dosya düzeyinde, junit sürelerine göre
DENGELİ ve BELİRLENİMCİ böler. Bir tur ~75 dk'lık tek iş yerine K makinede ~12 dk (CH1 ölçümü: `DENETIM\\CI-HIZLANDIRMA.md`).

BİRİM = xdist zamanlama birimi (tools/testkit/src/pemf_testkit/xdist_grup.py `kapsam`): işaretsiz test → DOSYA · GERÇEK-MODEL dosyaları (CY2) TEK birim
`gercek_model` (ağırlıkları yalnız bir makinede bir işçi yükler) · `xdist_group(<ad>)` işaretli dosyalar grup adıyla tek birim. Aynı birim
aynı parçaya düşer → parça içinde `-n auto --dist loadgroup` (Y312) birim garantisini AYNEN uygular.
SÜRE: `tools/ci/ci_parca_sureleri.json` (dosya başına sn — junit eserlerinin medyanı, `sureler` alt komutu üretir); tabloda olmayan dosya
VARSAYILAN_SN. LPT: birimler süreye göre azalan (eşitlikte ada göre) sırayla en az yüklü parçaya (eşitlikte küçük indis). Girdi yalnız
hedef listesi + JSON → aynı commit'te HER ZAMAN aynı dağılım (rastgelelik / saat / ortam yok).
HEDEFLER: tam kip → test köklerindeki (pyproject `testpaths`) bütün test dosyaları (pytest varsayılan keşfi: `test_*.py` / `*_test.py`, gizli / araç dizinleri
hariç) · hızlı / hedefli kip → `--kume` dosyasındaki satırlar (dosya ya da `dosya::düğüm`). KAYBOLAN test olmasın diye birleştirme işi
parçaların junit'ini ayrı bir toplama koşusunun (`pytest --collect-only`) düğüm listesiyle karşılaştırır (tools/ci/ci_junit_birlestir.py).
ÇIKTI (CH3): `--cikti` pytest @-argüman dosyasıdır — yalnız dosya hedefleri varsa test kökleri + `--ci-parca-dosyalari=<çıktı>_dosyalar.txt`
(tools/testkit/src/pemf_testkit/ci_parca_suzgeci.py; dosya argümanları pytest'te parça açılışını ~3,5 dk yapıyordu), düğüm kimliği varsa hedefler argüman olarak.
Kullanım:
  python tools/ci/ci_parca.py bol --parca N --toplam K [--kume ci_kume.txt] --cikti ci_parca.txt [--bos-junit X.xml] [--github-env F]
  python tools/ci/ci_parca.py denetle --toplam K [--kume ci_kume.txt]
  python tools/ci/ci_parca.py sureler --junit a.xml [b.xml …] [--cikti tools/ci/ci_parca_sureleri.json]
ÇIKIŞ: 0 tamam · 1 denetim kırmızı · 2 girdi hatası. Kapı: tools/ci/tests/test_ci_parca_BELIRLENIMCI_CH2.py
"""

from __future__ import annotations

import argparse
import ast
import functools
import json
import statistics
import sys
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path

KOK = Path(__file__).resolve().parents[2]
SURELER = KOK / "tools" / "ci" / "ci_parca_sureleri.json"
#: tabloda olmayan (yeni) dosyanın tahmini süresi — CH1 ölçümünde dosya medyanı ~1 sn
VARSAYILAN_SN = 1.0
#: pytest'in varsayılan `norecursedirs`i (gizli dizinler ayrıca) + bayt kodu
_ATLANAN_DIZINLER = {"__pycache__", "node_modules", "build", "dist", "venv", "CVS", "_darcs", "{arch}"}


def _testkit():
    """`pemf_testkit` (betik pytest dışında koşar: yolu kendisi ekler) — test kökleri ve GERÇEK-MODEL listesinin TEK kaynağı."""
    yol = str(KOK / "tools" / "testkit" / "src")
    if yol not in sys.path:
        sys.path.insert(0, yol)
    import pemf_testkit
    from pemf_testkit import xdist_grup  # noqa: F401 — `_testkit().xdist_grup` (zamanlayıcıyla aynı modül)

    return pemf_testkit


def tum_testler(kok: Path = KOK) -> list[str]:
    """`pytest`in (pyproject `testpaths`) toplayacağı test dosyaları (depo köküne göre, `/` ayraçlı, sıralı)."""
    sonuc = []
    for test_koku in _testkit().suit_kokleri(kok):
        for yol in test_koku.rglob("*.py"):
            # Atlanan dizin adı KÖKÜN ALTINDA aranır: kökün kendisi pytest argümanıdır, süzülmez (`tools/build/tests`).
            ust = yol.relative_to(test_koku).parts[:-1]
            if any(p.startswith(".") or p in _ATLANAN_DIZINLER or p.endswith(".egg") for p in ust):
                continue
            if yol.name.startswith("test_") or yol.name.endswith("_test.py"):
                sonuc.append(yol.relative_to(kok).as_posix())
    return sorted(sonuc)


def kume_oku(yol: Path) -> list[str]:
    """Hızlı / hedefli küme dosyası: satır başına bir hedef (dosya ya da düğüm kimliği); boş satır ve `#` yorumu atlanır."""
    satirlar = []
    for s in yol.read_text(encoding="utf-8").splitlines():
        s = s.strip()
        if s and not s.startswith("#"):
            satirlar.append(s.replace("\\", "/"))
    return list(dict.fromkeys(satirlar))


def dosyasi(hedef: str) -> str:
    return hedef.split("::", 1)[0].replace("\\", "/")


@functools.lru_cache(maxsize=None)
def _dosya_gruplari(yol: str) -> frozenset[str]:
    """Süreç boyu önbellek (aynı koşuda dosya içeriği değişmez; tam süitte ~1 500 dosya)."""
    p = Path(yol)
    return frozenset(_grup_adlari(p.read_text(encoding="utf-8", errors="replace"))) if p.is_file() else frozenset()


def _grup_adlari(kaynak: str) -> set[str]:
    """Dosyadaki GERÇEK `xdist_group(<ad>)` çağrıları (dizge içindeki örnek kod sayılmaz — AST)."""
    try:
        agac = ast.parse(kaynak)
    except SyntaxError:
        return set()
    adlar = set()
    for d in ast.walk(agac):
        if isinstance(d, ast.Call):
            f = d.func
            ad = f.attr if isinstance(f, ast.Attribute) else f.id if isinstance(f, ast.Name) else ""
            if ad != "xdist_group":
                continue
            deger = d.args[0] if d.args else next((k.value for k in d.keywords if k.arg == "name"), None)
            if isinstance(deger, ast.Constant) and isinstance(deger.value, str):
                adlar.add(deger.value)
    return adlar


def birimler(hedefler: list[str], kok: Path = KOK) -> dict[str, list[str]]:
    """birim adı → hedefler. GERÇEK-MODEL dosyaları `gercek_model`; aynı `xdist_group` adını taşıyan dosyalar (ve bir dosyanın birden
    çok grubu) birleşim-bul ile tek birim."""
    xg = _testkit().xdist_grup
    ebeveyn: dict[str, str] = {}

    def bul(x: str) -> str:
        while ebeveyn.setdefault(x, x) != x:
            ebeveyn[x] = ebeveyn[ebeveyn[x]]
            x = ebeveyn[x]
        return x

    def birlestir(a: str, b: str) -> None:
        ra, rb = bul(a), bul(b)
        if ra != rb:
            ebeveyn[max(ra, rb)] = min(ra, rb)

    dosyalar = sorted({dosyasi(h) for h in hedefler})
    for d in dosyalar:
        bul(d)
        if d in xg.GERCEK_MODEL_DOSYALARI:
            birlestir(d, "@" + xg.GERCEK_MODEL)
        for g in sorted(_dosya_gruplari(str(kok / d))):
            birlestir(d, "@" + g)
    sonuc: dict[str, list[str]] = defaultdict(list)
    for h in hedefler:
        sonuc[bul(dosyasi(h))].append(h)
    return dict(sonuc)


def sureler_oku(yol: Path = SURELER) -> dict[str, float]:
    return {k: float(v) for k, v in json.loads(yol.read_text(encoding="utf-8"))["dosyalar"].items()}


def bol(hedefler: list[str], toplam: int, sureler: dict[str, float], kok: Path = KOK) -> list[list[str]]:
    """LPT — K parça (her biri sıralı hedef listesi; boş olabilir)."""
    if toplam < 1:
        raise ValueError("parça sayısı ≥ 1 olmalı")
    gruplar = birimler(hedefler, kok)
    agirlik = {
        ad: sum(sureler.get(d, VARSAYILAN_SN) for d in sorted({dosyasi(h) for h in hs})) for ad, hs in gruplar.items()
    }
    yuk = [0.0] * toplam
    parcalar: list[list[str]] = [[] for _ in range(toplam)]
    for ad in sorted(agirlik, key=lambda a: (-agirlik[a], a)):
        i = min(range(toplam), key=lambda j: (yuk[j], j))
        yuk[i] += agirlik[ad]
        parcalar[i].extend(gruplar[ad])
    return [sorted(p) for p in parcalar]


def denetle(hedefler: list[str], parcalar: list[list[str]]) -> list[str]:
    """Her hedef TAM BİR parçada ve birleşim = hedef listesi (KAYBOLAN / çift hedef yok)."""
    sorun = []
    sayac: dict[str, int] = defaultdict(int)
    for p in parcalar:
        for h in p:
            sayac[h] += 1
    for h in hedefler:
        if sayac.get(h, 0) != 1:
            sorun.append(f"{h}: {sayac.get(h, 0)} parçada (tam 1 olmalı)")
    fazla = sorted(set(sayac) - set(hedefler))
    sorun += [f"{h}: listede yok ama parçada" for h in fazla]
    return sorun


def _junit_dosyasi(sinif: str, kok: Path) -> str | None:
    """junit classname (`tools.ci.tests.test_x[.Sinif]`) → depo yolu (`tools/ci/tests/test_x.py`); bulunamazsa None."""
    parca = sinif.split(".")
    for n in range(len(parca), 0, -1):
        aday = "/".join(parca[:n]) + ".py"
        if (kok / aday).is_file():
            return aday
    return None


def junit_sureleri(yollar: list[Path], kok: Path = KOK) -> dict[str, float]:
    """Koşu başına dosya süresi → koşular arası MEDYAN (sn, 0,1 yuvarlı). Dosyası bulunamayan kayıt (toplama atlaması vb.) sayılmaz."""
    kosular = []
    for y in yollar:
        d: dict[str, float] = defaultdict(float)
        for tc in ET.parse(y).getroot().iter("testcase"):
            dosya = _junit_dosyasi(tc.get("classname") or "", kok)
            if dosya:
                d[dosya] += float(tc.get("time") or 0)
        kosular.append(d)
    adlar = sorted(set().union(*kosular)) if kosular else []
    return {a: round(statistics.median([k.get(a, 0.0) for k in kosular]), 1) for a in adlar}


#: CH3: dosya listesi süzgecinin seçeneği (tools/testkit/src/pemf_testkit/ci_parca_suzgeci.py — conftest)
SUZGEC_SECENEGI = "--ci-parca-dosyalari"


def arguman_satirlari(hedefler: list[str], liste: Path) -> list[str]:
    """`pytest @<çıktı>` satırları. CH3: hedeflerin HEPSİ dosyaysa test kökleri + süzgeç seçeneği (liste dosyasına yazılır) — pytest 9.1.1
    dosya ARGÜMANI başına test dizinini önbelleksiz yeniden toplar (245 argümanda açılış ~3,5 dk; tools/testkit/src/pemf_testkit/ci_parca_suzgeci.py).
    Düğüm kimliği (`dosya::test`, hedefli kip) varsa hedefler argüman olarak kalır (pytest'in kendi düğüm eşleştirmesi)."""
    if not hedefler or any("::" in h for h in hedefler):
        return list(hedefler)
    liste.write_text("".join(f"{h}\n" for h in hedefler), encoding="utf-8")
    return [*_testkit().suit_yollari(KOK), f"{SUZGEC_SECENEGI}={liste.resolve()}"]


def _hedefler(kume: Path | None) -> list[str]:
    return kume_oku(kume) if kume is not None else tum_testler()


def _bos_junit(yol: Path) -> None:
    yol.write_text(
        '<?xml version="1.0" encoding="utf-8"?><testsuites name="pytest tests">'
        '<testsuite name="pytest" errors="0" failures="0" skipped="0" tests="0" time="0.0" /></testsuites>\n',
        encoding="utf-8",
    )


def _konsol_utf8() -> None:
    for akis in (sys.stdout, sys.stderr):
        if hasattr(akis, "reconfigure"):
            akis.reconfigure(encoding="utf-8", errors="replace")


def main(argv: list[str] | None = None) -> int:
    _konsol_utf8()
    ap = argparse.ArgumentParser(description="CI backend parçalama (dosya düzeyi, belirlenimci LPT)")
    ap.add_argument("komut", choices=["bol", "denetle", "sureler"])
    ap.add_argument("--parca", type=int)
    ap.add_argument("--toplam", type=int)
    ap.add_argument("--kume", type=Path, help="hızlı / hedefli kip küme dosyası (yoksa tam süit)")
    ap.add_argument("--cikti", type=Path)
    ap.add_argument(
        "--bos-junit",
        type=Path,
        help="parça boşsa yazılacak 0 testli junit (birleştirme her parçadan bir junit bekler)",
    )
    ap.add_argument("--github-env", type=Path)
    ap.add_argument("--sureler", type=Path, default=SURELER)
    ap.add_argument("--junit", type=Path, nargs="*", default=[])
    a = ap.parse_args(argv)
    if a.komut == "sureler":
        if not a.junit:
            ap.error("sureler: --junit gerekli")
        tablo = junit_sureleri(a.junit)
        hedef = a.cikti or SURELER
        govde = {
            "aciklama": "CI parçalama süre tablosu (istem 99 CH2) — dosya başına sn, junit eserlerinin medyanı. Üretici: "
            "python tools/ci/ci_parca.py sureler --junit <birleşik junit…>. Bilinmeyen dosya VARSAYILAN_SN.",
            "kaynak": [y.name for y in a.junit],
            "dosyalar": tablo,
        }
        hedef.write_text(json.dumps(govde, ensure_ascii=False, indent=1, sort_keys=False) + "\n", encoding="utf-8")
        print(f"süre tablosu: {len(tablo)} dosya · toplam {sum(tablo.values()):.0f} sn → {hedef}")
        return 0
    if not a.toplam or a.toplam < 1:
        ap.error("--toplam ≥ 1 gerekli")
    try:
        hedefler = _hedefler(a.kume)
        sureler = sureler_oku(a.sureler)
    except (OSError, ValueError, KeyError) as e:
        print(f"!!! girdi okunamadı: {type(e).__name__}: {e}")
        return 2
    parcalar = bol(hedefler, a.toplam, sureler)
    if a.komut == "denetle":
        sorun = denetle(hedefler, parcalar)
        for i, p in enumerate(parcalar, 1):
            sn = sum(sureler.get(d, VARSAYILAN_SN) for d in {dosyasi(h) for h in p})
            print(f"parça {i}/{a.toplam}: {len(p)} hedef · tahmini {sn:.0f} sn")
        if sorun:
            print("!!! PARÇALAMA DENETİMİ KIRMIZI:\n  " + "\n  ".join(sorun[:40]))
            return 1
        print(f"parçalama denetimi: tamam ({len(hedefler)} hedef, her biri tam bir parçada)")
        return 0
    if not a.parca or not 1 <= a.parca <= a.toplam or a.cikti is None:
        ap.error("bol: 1 ≤ --parca ≤ --toplam ve --cikti gerekli")
    benim = parcalar[a.parca - 1]
    satirlar = arguman_satirlari(benim, a.cikti.with_name(f"{a.cikti.stem}_dosyalar.txt"))
    a.cikti.write_text("".join(f"{s}\n" for s in satirlar), encoding="utf-8")
    sn = sum(sureler.get(d, VARSAYILAN_SN) for d in {dosyasi(h) for h in benim})
    print(f"parça {a.parca}/{a.toplam}: {len(benim)} / {len(hedefler)} hedef · tahmini {sn:.0f} sn → {a.cikti.name}")
    if not benim and a.bos_junit is not None:
        _bos_junit(a.bos_junit)
        print(f"boş parça — pytest koşmaz, 0 testli junit: {a.bos_junit.name}")
    if a.github_env is not None:
        with a.github_env.open("a", encoding="utf-8") as f:
            f.write(f"CI_PARCA_BOS={'0' if benim else '1'}\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
