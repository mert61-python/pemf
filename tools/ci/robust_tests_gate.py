# Author: mertaygn, cglrgrkn
"""Sağlam test kapısı (Y847): ürün doğruyken kırılan ya da bozukken yeşil kalan testin bilinen kalıpları yeni teste girmesin.

    python tools/ci/robust_tests_gate.py          çıkış 0 taban tutuyor · 1 yeni kalıp ya da küçülen taban yazılmamış · 2 ölçülemedi
    python tools/ci/robust_tests_gate.py --yaz    tabanı küçültür; bir kuralın toplamı büyüyorsa YAZMAZ

Bugünkü artıklar `robust_tests_base.json`da dosya dosya sayılıdır ve yalnız azalır. Kalıp gerçekten gerekiyorsa o satıra ya da bir üstüne nedeni
yazılır: `sağlam: <kural> — <neden>`. Ölçülemeyen kalıplar (sıra, tarih, saat dilimi) gece koşusundadır: `nightly-conditions.yml`; hiçbir şey
ölçmeyen testi koşarken `pemf_testkit/measured.py` yakalar. Anlatım: `tools/testkit/README.md` «Sağlam test».
"""

from __future__ import annotations

import ast
import json
import re
import subprocess
import sys
from collections import Counter
from pathlib import Path

KOK = Path(__file__).resolve().parents[2]
TABAN = Path(__file__).with_name("robust_tests_base.json")
#: Depoda ~3 400 test dosyası var. Çok daha azı görülüyorsa liste eksiktir; boş küme "temiz" sayılmaz.
EN_AZ_DOSYA = 2500

KURALLAR = {
    "sabit-bekleme": "sabit uyku yavaş makinede yetmez, hızlıda boşa geçer. Olayı bekleyin: `pemf_testkit.time_limit.bekle(koşul)`, arayüzde `waitFor` ya da sahte saat, Rust'ta kanal + `recv_timeout`",
    "sure-siniri": "süre sınırı dolu makinede kırılır. Önce sırayı ölçün (yanıt, takılan iş bırakılmadan geldi mi); söz gerçekten süreyse `time_limit.en_kisa` ve neden yazın",
    "kodlama": 'çıktı makinenin kod sayfasıyla okunuyor. `encoding="utf-8"` verin',
    "rastgele": "tohumsuz rastgele: kırmızı yinelenemez. Tohum verin (`random.Random(7)`, `np.random.default_rng(7)`)",
    "sabit-port": "port başka süreçte olabilir. 0 verin, açılan portu okuyun",
    "kullanici-yolu": "kullanıcının gerçek klasörü. `tmp_path` ya da `temp_app_data` kullanın",
    "ortam": "ortam değişkeni sonraki teste sızar. `monkeypatch.setenv`, arayüzde `jest.replaceProperty(process, \"env\", …)`",
    "modul-hali": "modül kaydı sonraki teste sızar. `monkeypatch.setitem(sys.modules, …)` ya da alt süreç",
    "gercek-gun": "bugünün tarihine bağlı, yıl dönünce kırılır. Günü sabitleyin: `pinDay(…)`, `jest.setSystemTime(…)`; Python'da günü bir kez okuyun",
    "bicim-dili": "sonuç bilgisayarın diline bağlı. Dili verin: `toLocaleString(\"tr-TR\")`",
    "kaynak-metni": "ürün kodunu metin olarak okuyor: davranış aynıyken kırılır, davranış bozukken yeşil kalabilir. Davranışı ölçün",
}
_MUAF = re.compile(r"sağlam:\s*([\w-]+)\s*[—-]\s*\S.{9,}")
_URUN_KODU = re.compile(r"\.(py|tsx?|rs|kt|java|c|h|cpp|ino|ps1|nsi|nsh)[\"'`]")
_DEPO_OKUR = re.compile(r"\bkok\(\)|__file__")  # geçici klasöre kendi yazdığını okuyan test ürün kodu okumuyor
_SIMDI = {"now", "utcnow", "today"}
_SAAT = re.compile(r"(monotonic|perf_counter|time\.time)\(\)")
_SURE_ADI = re.compile(r"\b(sure|gecen|elapsed|gecikme|bekleme)\b")
_RASTGELE = re.compile(
    r"(random\.(random|randint|choice|shuffle|uniform|sample)|(np|numpy)\.random\.(rand|randn|randint|random|normal|uniform|choice))"
)

Bulgu = tuple[str, int]  # (kural, satır)


def _ad(d: ast.AST) -> str:
    """`a.b.c` yazımı; başında çağrı ya da dizin varsa `?` ile başlar (`f().open` ≠ `open`)."""
    if isinstance(d, ast.Name):
        return d.id
    return f"{_ad(d.value)}.{d.attr}" if isinstance(d, ast.Attribute) else "?"


def _sayi(d: ast.AST | None) -> float | None:
    return float(d.value) if isinstance(d, ast.Constant) and type(d.value) in (int, float) else None


def _cagri(d: ast.Call, islevde: bool) -> str | None:
    ad, kw = _ad(d.func), {k.arg: k.value for k in d.keywords}
    son = ad.rsplit(".", 1)[-1]
    if ad in ("time.sleep", "sleep") and d.args:
        sn = _sayi(d.args[0])
        return "sabit-bekleme" if sn is None or sn >= 0.05 else None
    if None not in kw and "encoding" not in kw:
        if ad in ("subprocess.run", "subprocess.check_output", "subprocess.Popen") and kw.keys() & {
            "text",
            "universal_newlines",
        }:
            return "kodlama"
        if (son == "read_text" and not d.args) or (son == "write_text" and len(d.args) == 1):
            return "kodlama"
        if ad == "open" and len(d.args) < 3:
            kip = d.args[1] if len(d.args) > 1 else kw.get("mode")
            return None if isinstance(kip, ast.Constant) and "b" in str(kip.value) else "kodlama"
    if _RASTGELE.fullmatch(ad) or (ad in ("random.Random", "np.random.default_rng") and not d.args):
        return "rastgele"
    if ad in ("Path.home", "os.path.expanduser", "getpass.getuser", "os.getlogin"):
        return "kullanici-yolu"
    if (
        son in ("bind", "HTTPServer", "ThreadingHTTPServer", "create_server")
        and d.args
        and isinstance(d.args[0], ast.Tuple)
    ):
        return "sabit-port" if len(d.args[0].elts) == 2 and _sayi(d.args[0].elts[1]) else None
    if islevde and ad in ("os.environ.setdefault", "os.environ.update", "os.environ.pop", "os.putenv"):
        return "ortam"
    return "modul-hali" if ad in ("sys.modules.pop", "importlib.reload") else None


def python_bulgulari(kaynak: str) -> list[Bulgu]:
    cikti: list[Bulgu] = []

    def gez(d: ast.AST, islevde: bool) -> None:
        kural = None
        if isinstance(d, ast.Call):
            kural = _cagri(d, islevde)
        elif (
            isinstance(d, ast.Compare)
            and isinstance(d.ops[-1], (ast.Lt, ast.LtE))
            and _sayi(d.comparators[-1]) is not None
        ):
            sol = ast.unparse(d.left)
            kural = "sure-siniri" if _SAAT.search(sol) or _SURE_ADI.search(sol) else None
        elif isinstance(d, ast.Assign) and isinstance(d.targets[0], ast.Subscript):
            hedef = _ad(d.targets[0].value)
            kural = "ortam" if hedef == "os.environ" and islevde else "modul-hali" if hedef == "sys.modules" else None
        elif isinstance(d, (ast.FunctionDef, ast.AsyncFunctionDef)):
            gunler = [
                c
                for c in ast.walk(d)
                if isinstance(c, ast.Call)
                and not c.args
                and not c.keywords
                and _ad(c.func).rsplit(".", 1)[-1] in _SIMDI
                and re.search(r"date", _ad(c.func))
            ]
            if len(gunler) > 1:
                cikti.append(("gercek-gun", gunler[1].lineno))
            islevde = True
        if kural:
            cikti.append((kural, d.lineno))
        for alt in ast.iter_child_nodes(d):
            gez(alt, islevde)

    agac = ast.parse(kaynak)
    gez(agac, False)
    if (
        (okuma := re.search(r"read_text\(|read_bytes\(", kaynak))
        and _DEPO_OKUR.search(kaynak)
        and _URUN_KODU.search(kaynak)
    ):
        cikti.append(("kaynak-metni", kaynak.count("\n", 0, okuma.start()) + 1))
    return cikti


#: Arayüz ve Rust: (kural, desen). Yorum satırları önceden boşaltılır.
_TS = [
    ("rastgele", re.compile(r"\bMath\.random\(")),
    ("ortam", re.compile(r"\bprocess\.env(\.\w+|\[[^\]]+\])\s*=[^=]|\bdelete process\.env")),
    ("bicim-dili", re.compile(r"\.toLocale(Date|Time)?String\(\)|\bIntl\.\w+\(\)|\.localeCompare\([^,()]*\)")),
    ("sure-siniri", re.compile(r"expect\([^;\n]*(performance\.now\(\)|Date\.now\(\)\s*-|elapsed)[^;\n]*\.toBeLess")),
]
_TS_SAATLI = [
    ("gercek-gun", re.compile(r"\bnew Date\(\)|\bDate\.now\(\)")),
    ("sabit-bekleme", re.compile(r"\bsetTimeout\([^;\n]*,\s*([5-9]\d|\d{3,})\)")),
]
_TS_SABIT_SAAT = re.compile(r"useFakeTimers\(|setSystemTime\(|pinDay\(|spyOn\(Date,\s*.now.")
_TS_OKUMA = re.compile(r"\breadFileSync\(")
_RS = [
    ("sabit-bekleme", re.compile(r"\bthread::sleep\(")),
    ("ortam", re.compile(r"\benv::(set|remove)_var\(")),
    ("sure-siniri", re.compile(r"\.elapsed\(\)[^;\n]*<")),
]


def metin_bulgulari(kaynak: str, rust: bool) -> list[Bulgu]:
    satirlar = ["" if s.lstrip().startswith(("//", "*", "/*")) else s for s in kaynak.splitlines()]
    govde = "\n".join(satirlar)
    desenler = _RS if rust else _TS + ([] if _TS_SABIT_SAAT.search(govde) else _TS_SAATLI)
    cikti = [(kural, govde.count("\n", 0, m.start()) + 1) for kural, desen in desenler for m in desen.finditer(govde)]
    if not rust and (m := _TS_OKUMA.search(govde)) and _URUN_KODU.search(govde):
        cikti.append(("kaynak-metni", govde.count("\n", 0, m.start()) + 1))
    return cikti


def bulgular(yol: str, kaynak: str) -> list[Bulgu]:
    """Nedeni yazılmış satırlar çıkarılmış hâliyle."""
    satirlar = kaynak.splitlines()

    def muaf(kural: str, no: int) -> bool:
        return any((m := _MUAF.search(s)) and m[1] == kural for s in satirlar[max(0, no - 2) : no])

    ham = python_bulgulari(kaynak) if yol.endswith(".py") else metin_bulgulari(kaynak, yol.endswith(".rs"))
    return sorted({b for b in ham if not muaf(*b)}, key=lambda b: (b[1], b[0]))


def test_dosyalari(kok: Path) -> list[str]:
    r = subprocess.run(
        ["git", "ls-files", "-z", "-co", "--exclude-standard"], cwd=kok, capture_output=True, timeout=180
    )
    if r.returncode:
        raise RuntimeError(r.stderr.decode("utf-8", "replace")[-300:])
    test = re.compile(
        r"(^|/)tests/(.+/)?test_[^/]+\.py$|^tools/testkit/src/.+\.py$|(^|/)__tests__/.+\.tsx?$|\.test\.tsx?$|^launcher/.+/tests/.+\.rs$"
    )
    yollar = {y for y in r.stdout.decode("utf-8").split("\0") if test.search(y) and "/upstream/" not in y}
    return sorted(y for y in yollar if (kok / y).is_file())


def say(kok: Path, yollar: list[str]) -> tuple[dict[str, dict[str, int]], dict[tuple[str, str], list[int]]]:
    sayim: dict[str, dict[str, int]] = {k: {} for k in KURALLAR}
    yerler: dict[tuple[str, str], list[int]] = {}
    for yol in yollar:
        bulunan = bulgular(yol, (kok / yol).read_text(encoding="utf-8-sig"))
        for kural, n in Counter(k for k, _ in bulunan).items():
            sayim[kural][yol] = n
            yerler[kural, yol] = [no for k, no in bulunan if k == kural]
    return sayim, yerler


def farklar(taban: dict, sayim: dict, yerler: dict) -> tuple[list[str], list[str]]:
    """(yeni kalıplar, tabana yazılmamış azalmalar)."""
    yeni, azalan = [], []
    for kural, neden in KURALLAR.items():
        eski, simdi = taban.get(kural, {}), sayim[kural]
        for yol in sorted(eski.keys() | simdi.keys()):
            once, n = eski.get(yol, 0), simdi.get(yol, 0)
            if n > once:
                satirlar = ", ".join(map(str, yerler[kural, yol][:8]))
                yeni.append(f"{yol}:{yerler[kural, yol][-1]} · {kural} ({once} → {n}; satır {satirlar})\n    {neden}.")
            elif n < once:
                azalan.append(f"{yol} · {kural} ({once} → {n})")
    return yeni, azalan


def main(argv: list[str] | None = None, kok: Path = KOK, taban_yolu: Path = TABAN, en_az: int = EN_AZ_DOSYA) -> int:
    for akis in (sys.stdout, sys.stderr):
        if hasattr(akis, "reconfigure"):
            akis.reconfigure(encoding="utf-8", errors="replace")
    try:
        yollar = test_dosyalari(kok)
    except (OSError, RuntimeError, subprocess.SubprocessError) as e:
        print(f"[HATA] dosya listesi alınamadı: {e}")
        return 2
    if len(yollar) < en_az:
        print(f"[HATA] yalnız {len(yollar)} test dosyası görüldü (en az {en_az} beklenir)")
        return 2
    sayim, yerler = say(kok, yollar)
    taban = json.loads(taban_yolu.read_text(encoding="utf-8")) if taban_yolu.exists() else None
    if "--yaz" in (sys.argv[1:] if argv is None else argv):
        buyuyen = [k for k in KURALLAR if taban is not None and sum(sayim[k].values()) > sum(taban.get(k, {}).values())]
        if buyuyen:
            print(f"[KIRMIZI] taban yalnız küçülür; büyüyen: {', '.join(buyuyen)}")
            return 1
        taban_yolu.write_text(json.dumps(sayim, ensure_ascii=False, indent=1, sort_keys=True) + "\n", encoding="utf-8")
        print("taban yazıldı: " + " · ".join(f"{k} {sum(v.values())}" for k, v in sayim.items()))
        return 0
    yeni, azalan = farklar(taban or {}, sayim, yerler)
    if yeni:
        print("[KIRMIZI] kırılgan test kalıbı eklendi:\n" + "\n".join(yeni))
        print("Gerçekten gerekiyorsa o satıra nedeni yazın: `sağlam: <kural> — <neden>`.")
    if azalan:
        print(
            "[KIRMIZI] kalıp azaldı, tabanı küçültün (dosya taşındıysa da): python tools/ci/robust_tests_gate.py --yaz\n"
            + "\n".join(azalan)
        )
    if not yeni and not azalan:
        print(f"[YEŞİL] {len(yollar)} test dosyası, yeni kırılgan kalıp yok")
    return 1 if yeni or azalan else 0


if __name__ == "__main__":
    sys.exit(main())
