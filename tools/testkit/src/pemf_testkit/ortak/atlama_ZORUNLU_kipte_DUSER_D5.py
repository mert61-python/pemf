# -*- coding: utf-8 -*-
"""`test_atlama_ZORUNLU_kipte_DUSER_D5` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import ast
import re
from dataclasses import dataclass

from pemf_testkit import TESTKIT_YOLU, kok

#: `golden` paketinin import kökü (pyproject `pythonpath`)
GOLDEN_KOKU = kok() / "backend" / "ai" / "tests"
#: Path yöntemleri / işlev adları — koşulda görülürse atlama ESER YOKLUĞUNA bağlıdır.
_ESER_YONTEMI = frozenset({"exists", "is_file", "is_dir", "glob", "rglob", "isfile", "isdir"})
_ESER_ISLEVI = frozenset({"which", "find_spec", "find_installed_model"})
_ESER_AD_PARCASI = ("eser_var",)
_BAGLI_AD = re.compile(r"zorunlu|required", re.I)
_ITHAL_HATASI = frozenset({"ImportError", "ModuleNotFoundError"})
#: TUR 2: `try` gövdesinde içe aktarma varken bunlar (ve çıplak `except`) da içe aktarma hatasını YAKALAR → ImportError gibi.
_GENIS_HATA = frozenset({"Exception", "BaseException"})
#: `try` gövdesinde bu çağrılar da içe aktarmadır (`import` / `from … import` deyimleri ayrıca).
_ITHAL_ISLEVI = frozenset({"import_module", "__import__", "exec_module", "run_path", "run_module", "load_module"})
#: TUR 3 (c2b): satır içi ortam denetimi YALNIZ yayın süitinin kurduğu bu bayraklarla bağlıdır (desen DEĞİL — `…_YEREL` HAM).
_ZORUNLU_ORTAM = frozenset({"PEMF_CAPRAZ_KAYNAK_ZORUNLU", "PEMF_GOLDEN_REQUIRED"})
#: TUR 3: ortamı GERÇEKTEN okuyan çağrılar (sahte sözlüğün `.get`i DEĞİL).
_ORTAM_OKUYUCU = frozenset({"os.environ.get", "environ.get", "os.getenv", "getenv"})
#: TUR 3 (c8 / c9): ZORUNLU kipte de SESSİZ geçen atlama eşdeğerleri — çağrı / `raise` adı nokta sınırında bunlardan biriyle biter
#: (`pytest.skip`, `pytest.mark.skip`, `pytest.skip.Exception`, `pytest.xfail`, `unittest.SkipTest`, `Skipped`, `self.skipTest` …).
_ATLAMA_SONEKI = (
    "skip",
    "skip.Exception",
    "xfail",
    "xfail.Exception",
    "SkipTest",
    "Skipped",
    "XFailed",
    "skipTest",
    "pytest.exit",
)
#: Bunlar istisna SINIFI — yalnız `raise` edildiğinde atlar (`hata = pytest.skip.Exception(...)` tek başına atlamaz).
_ISTISNA_SONEKI = ("skip.Exception", "xfail.Exception", "SkipTest", "Skipped", "XFailed")
#: TUR 3: eser yokluğunu istisnayla bildiren hata — `except FileNotFoundError: pytest.skip` (ikili / dosya yok) ImportError gibi HAM.
_ESER_HATASI = frozenset({"FileNotFoundError"})


@dataclass(frozen=True)
class Atlama:
    dosya: str
    satir: int
    tur: str
    neden: str


def _cagri_adi(fn: ast.AST) -> str:
    parca = []
    while isinstance(fn, ast.Attribute):
        parca.append(fn.attr)
        fn = fn.value
    if isinstance(fn, ast.Name):
        parca.append(fn.id)
    return ".".join(reversed(parca))


def _eser_sorgusu_var(dugumler) -> bool:
    for d in dugumler:
        for n in ast.walk(d):
            if not isinstance(n, ast.Call):
                continue
            ad = _cagri_adi(n.func)
            son = ad.rsplit(".", 1)[-1]
            if son in _ESER_YONTEMI or son in _ESER_ISLEVI or any(p in son for p in _ESER_AD_PARCASI):
                return True
    return False


def _cozumlu_ad(fn: ast.AST, m) -> str:
    """TUR 3b (m3b): çağrılan ad bir düzey takma addan çözülür — `from pytest import skip as _gec` → `pytest.skip`,
    `_gec = pytest.skip` → `pytest.skip`. Çözülemezse sözdizimsel ad."""
    ad = _cagri_adi(fn)
    if isinstance(fn, ast.Name) and m is not None:
        for b in m.baglama.get(fn.id, []):
            if b[0] == "ithal" and b[2] is not None:
                return f"{b[1]}.{b[2]}"
            if b[0] == "deger" and isinstance(b[1], (ast.Attribute, ast.Name)):
                return _cagri_adi(b[1])
    return ad


def _dize_kosulu(k: ast.AST) -> ast.AST:
    """TUR 3b (m3a): `skipif("PWSH is None")` → `PWSH is None` ifadesi (çözümlenemeyen dize olduğu gibi)."""
    if isinstance(k, ast.Constant) and isinstance(k.value, str):
        try:
            return ast.parse(k.value.strip(), mode="eval").body
        except SyntaxError:
            return k
    return k


def _atlama_adi_mi(ad: str) -> bool:
    """TUR 3 (c8 / c9): çağrı / `raise` adı bir atlama eşdeğeri mi (`_ATLAMA_SONEKI`, nokta sınırında)."""
    return any(ad == s or ad.endswith("." + s) for s in _ATLAMA_SONEKI)


def _atlama_istisnasi_mi(hedef: ast.AST | None, m: _Modul | None) -> bool:
    """`raise <hedef>` bir atlama mı: ad atlama eşdeğeri ya da dosyada atlama istisnasına bağlanmış ad (`hata = pytest.skip.Exception(…)`)."""
    if hedef is None:
        return False
    h = hedef.func if isinstance(hedef, ast.Call) else hedef
    if _atlama_adi_mi(_cagri_adi(h)) or _atlama_adi_mi(_cozumlu_ad(h, m)):
        return True
    if isinstance(h, ast.Name) and m is not None:
        for b in m.baglama.get(h.id, []):
            if b[0] == "deger":
                v = b[1].func if isinstance(b[1], ast.Call) else b[1]
                if _atlama_adi_mi(_cagri_adi(v)):
                    return True
    return False


def _sabit_dizge(n: ast.AST, m: _Modul | None) -> str | None:
    """Dizge sabiti ya da dosyada TEK kez dizge sabitine bağlanan ad (`_BAYRAK = "PEMF_…"`; `os.environ.get(_BAYRAK)`)."""
    if isinstance(n, ast.Constant) and isinstance(n.value, str):
        return n.value
    if isinstance(n, ast.Name) and m is not None:
        bag = m.baglama.get(n.id, [])
        if len(bag) == 1 and bag[0][0] == "deger":
            return _sabit_dizge(bag[0][1], None)
    return None


def _ortam_zorunlu_mu(n: ast.AST, m: _Modul | None) -> bool:
    """Satır içi ortam denetimi `os.environ.get("PEMF_GOLDEN_REQUIRED") == "1"` / `os.getenv(...) == "1"` (yayın süiti iki bayrağı da
    kurar). TUR 3 (c2b): ad TAM listede (`_ZORUNLU_ORTAM`, desen DEĞİL) ve okuyucu gerçek ortam (`_ORTAM_OKUYUCU`)."""
    if not (isinstance(n, ast.Compare) and len(n.ops) == 1 and isinstance(n.ops[0], ast.Eq)):
        return False
    sol, sag = n.left, n.comparators[0]
    if isinstance(sol, ast.Constant) and sol.value == "1":
        sol, sag = sag, sol
    return (
        isinstance(sag, ast.Constant)
        and sag.value == "1"
        and isinstance(sol, ast.Call)
        and _cagri_adi(sol.func) in _ORTAM_OKUYUCU
        and bool(sol.args)
        and _sabit_dizge(sol.args[0], m) in _ZORUNLU_ORTAM
    )


def _islev_zorunlu_mu(isl: ast.AST, m: _Modul, gorulen: frozenset) -> bool:
    """TUR 3: yerel / yardımcı `def zorunlu_mu(): return <…>` — son deyimi `return` ve HER `return` değeri ZORUNLU'da yapısal doğru."""
    if not isinstance(isl, (ast.FunctionDef, ast.AsyncFunctionDef)) or not isl.body:
        return False
    if not isinstance(isl.body[-1], ast.Return):
        return False  # düşerek biten yol None (yanlış) döndürür
    donusler = [r for st in isl.body for r in _islev_disi_dolas(st) if isinstance(r, ast.Return)]
    return all(r.value is not None and _zorunluda_dogru(r.value, m, gorulen) for r in donusler)


def _ad_zorunlu_mu(m: _Modul | None, ad: str, gorulen: frozenset) -> bool:
    """TUR 3 (c2): `zorunlu|required` adı yalnız TANIMI ZORUNLU'da yapısal doğruysa bağlıdır. Dosyada bağlanan adın HER bağlaması
    (atama değeri / `def` dönüşü) doğru olmalı; değeri bilinmeyen bağlama (parametre, döngü hedefi, `with … as`, demet açma …)
    BAĞLI DEĞİL. `tests/` yardımcısından içe aktarılan ad oradaki tanımıyla; dosyada hiç bağlanmamış / dışarıdan gelen ad desenle."""
    if not _BAGLI_AD.search(ad):
        return False
    if m is None:
        return True
    anahtar = (id(m), ad)
    if anahtar in gorulen:
        return False  # döngüsel tanım — bağlı SAYILMAZ (fail-closed)
    gorulen = gorulen | {anahtar}
    for b in m.baglama.get(ad, []):
        if b[0] == "deger":
            tamam = _zorunluda_dogru(b[1], m, gorulen)
        elif b[0] == "islev":
            tamam = _islev_zorunlu_mu(b[1], m, gorulen)
        elif b[0] == "ithal":
            ym = _yardimci_modul(b[1]) if b[2] is not None else None
            tamam = True if ym is None else _ad_zorunlu_mu(ym, b[2], gorulen)
        else:
            tamam = False
        if not tamam:
            return False
    return True


def _zorunlu_dugumu(n: ast.AST, m: _Modul | None = None, gorulen: frozenset = frozenset()) -> bool:
    """`ZORUNLU`, `capraz.ZORUNLU`, `zorunlu_mu()`, `golden.eser.zorunlu_mu()` (ad / öznitelik / argümansız çağrı) ya da satır içi
    ortam denetimi (`_ortam_zorunlu_mu`). TUR 3: ad TANIMIYLA çözülür (`_ad_zorunlu_mu`); `tests/` yardımcı modülünün özniteliği
    (`capraz.ZORUNLU`) o modüldeki tanımıyla."""
    if _ortam_zorunlu_mu(n, m):
        return True
    if isinstance(n, ast.Call) and not n.args and not n.keywords:
        n = n.func
    if isinstance(n, ast.Name):
        return _ad_zorunlu_mu(m, n.id, gorulen)
    if isinstance(n, ast.Attribute):
        if not _BAGLI_AD.search(n.attr):
            return False
        if m is not None and isinstance(n.value, ast.Name) and n.value.id in m.ithal:
            modad, oz = m.ithal[n.value.id]
            ym = _yardimci_modul(modad if oz is None else f"{modad}.{oz}")
            if ym is not None:
                return _ad_zorunlu_mu(ym, n.attr, gorulen)
        return True
    return False


def _zorunluda_yanlis(k: ast.AST, m: _Modul | None = None, gorulen: frozenset = frozenset()) -> bool:
    """TUR 2 (lc1 / lc13): ZORUNLU doğruyken koşul YAPISAL olarak YANLIŞ mı — `(…) and not <zorunlu>`, `not (<zorunlu> or …)`.

    Adın koşulda GEÇMESİ yetmez: `(X is None) and capraz.ZORUNLU` ZORUNLU'da atlar (ters yön), `X is None or ZORUNLU` de."""
    if isinstance(k, ast.UnaryOp) and isinstance(k.op, ast.Not):
        return _zorunluda_dogru(k.operand, m, gorulen)
    if isinstance(k, ast.BoolOp):
        alt = [_zorunluda_yanlis(v, m, gorulen) for v in k.values]
        return any(alt) if isinstance(k.op, ast.And) else all(alt)
    return False


def _zorunluda_dogru(k: ast.AST, m: _Modul | None = None, gorulen: frozenset = frozenset()) -> bool:
    """ZORUNLU doğruyken koşul YAPISAL olarak DOĞRU mu — `<zorunlu>`, `<zorunlu> or …`, `not (… and not <zorunlu>)`."""
    if _zorunlu_dugumu(k, m, gorulen):
        return True
    if isinstance(k, ast.UnaryOp) and isinstance(k.op, ast.Not):
        return _zorunluda_yanlis(k.operand, m, gorulen)
    if isinstance(k, ast.BoolOp):
        alt = [_zorunluda_dogru(v, m, gorulen) for v in k.values]
        return any(alt) if isinstance(k.op, ast.Or) else all(alt)
    return False


def _islev_disi_dolas(d: ast.AST):
    """`ast.walk` gibi — iç içe işlev / lambda / sınıf GÖVDELERİNE inmez (onların `return`ü bu yolu kesmez)."""
    yigin = [] if isinstance(d, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda, ast.ClassDef)) else [d]
    while yigin:
        n = yigin.pop()
        yield n
        yigin.extend(
            c
            for c in ast.iter_child_nodes(n)
            if not isinstance(c, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda, ast.ClassDef))
        )


def _cagri_tanimlari(m: _Modul, fn: ast.AST) -> list[tuple[_Modul, ast.AST]]:
    """TUR 3 (c4b): çağrılan işlevin tanım(lar)ı — aynı modülde `f()` (iç içe tanımlar dahil), `self.f()` / `cls.f()`, ya da `tests/`
    yardımcısından içe aktarılan `f()` / `yardimci.f()`."""
    sonuc = []
    if isinstance(fn, ast.Name):
        for b in m.baglama.get(fn.id, []):
            if b[0] == "islev":
                sonuc.append((m, b[1]))
            elif b[0] == "ithal" and b[2] is not None:
                ym = _yardimci_modul(b[1])
                if ym is not None:
                    sonuc += [(ym, x[1]) for x in ym.baglama.get(b[2], []) if x[0] == "islev"]
    elif isinstance(fn, ast.Attribute) and not (isinstance(fn.value, ast.Name) and fn.value.id in m.ithal):
        # TUR 3b (m2b): taban içe aktarılmış modül DEĞİLSE (self / cls / sınıf adı / örnek / çağrı) yerel tanım
        sonuc += [(m, x[1]) for x in m.baglama.get(fn.attr, []) if x[0] == "islev"]
    elif isinstance(fn, ast.Attribute):
        if fn.value.id in m.ithal:
            modad, oz = m.ithal[fn.value.id]
            ym = _yardimci_modul(modad if oz is None else f"{modad}.{oz}")
            if ym is not None:
                sonuc += [(ym, x[1]) for x in ym.baglama.get(fn.attr, []) if x[0] == "islev"]
    return sonuc


def _ithal_var(govde, m: _Modul | None = None, derinlik: int = 3, _gorulen: set | None = None) -> bool:
    """`try` gövdesinde içe aktarma var mı (deyim ya da `importlib.import_module` / `__import__` / `exec_module` …).

    TUR 3 (c4b): gövdedeki işlev çağrıları (`_cagri_tanimlari`) `derinlik` düzey açılır — `try: yaml = _yaml_al()` (içinde
    `import yaml`) + `except Exception: pytest.skip` da içe aktarma korumasıdır."""
    gorulen = set() if _gorulen is None else _gorulen
    for st in govde:
        for n in _islev_disi_dolas(st):
            if isinstance(n, (ast.Import, ast.ImportFrom)):
                return True
            if not isinstance(n, ast.Call):
                continue
            if _cagri_adi(n.func).rsplit(".", 1)[-1] in _ITHAL_ISLEVI:
                return True
            if m is None or derinlik <= 0:
                continue
            for hm, isl in _cagri_tanimlari(m, n.func):
                if id(isl) not in gorulen:
                    gorulen.add(id(isl))
                    if _ithal_var(isl.body, hm, derinlik - 1, gorulen):
                        return True
    return False


def _raise_dusurur(st: ast.Raise, m: _Modul | None) -> bool:
    """TUR 3 (c12): `raise` testi DÜŞÜRÜR mü — atlama / xfail istisnası (`raise pytest.skip.Exception(...)`, `raise unittest.SkipTest`,
    atlama istisnasına bağlanmış ad) DÜŞÜRMEZ; çıplak `raise` yalnız atlama istisnasını da yakalayabilen bloktaysa (`except
    pytest.skip.Exception` / `BaseException` / çıplak `except`) DÜŞÜRMEZ."""
    if st.exc is None:
        p = m.ebeveyn.get(st) if m is not None else None
        while p is not None and not isinstance(
            p, (ast.ExceptHandler, ast.FunctionDef, ast.AsyncFunctionDef, ast.Module)
        ):
            p = m.ebeveyn.get(p)
        if not isinstance(p, ast.ExceptHandler):
            return True  # yakalanan istisna yok → RuntimeError (düşer)
        if p.type is None:
            return False
        adlar = {_cagri_adi(x) for x in (p.type.elts if isinstance(p.type, ast.Tuple) else [p.type])}
        return not any(a == "BaseException" or _atlama_adi_mi(a) or a.endswith("OutcomeException") for a in adlar)
    return not _atlama_istisnasi_mi(st.exc, m)


def _dusurur(govde, m: _Modul | None = None) -> bool:
    """Blok KOŞULSUZ düşürür mü: üst düzey deyimlerinden biri `pytest.fail(...)` / `fail(...)` ya da düşüren `raise` (TUR 3:
    `_raise_dusurur` — atlama istisnası yükselten `raise` SAYILMAZ)."""
    for st in govde:
        if isinstance(st, ast.Raise) and _raise_dusurur(st, m):
            return True
        if isinstance(st, ast.Expr) and isinstance(st.value, ast.Call):
            if _cagri_adi(st.value.func).rsplit(".", 1)[-1] == "fail":
                return True
    return False


def _parametre_degerleri(isl, ad: str) -> list[ast.AST]:
    """TUR 2 (DEV_C3:141): `@pytest.mark.parametrize("ad, …", <değerler>)` ile test parametresine gelen değer düğümleri."""
    if not isinstance(isl, (ast.FunctionDef, ast.AsyncFunctionDef)):
        return []
    if ad not in {a.arg for a in (*isl.args.posonlyargs, *isl.args.args, *isl.args.kwonlyargs)}:
        return []
    sonuc = []
    for dek in isl.decorator_list:
        if not (isinstance(dek, ast.Call) and _cagri_adi(dek.func).rsplit(".", 1)[-1] == "parametrize"):
            continue
        adlar_d = dek.args[0] if dek.args else next((k.value for k in dek.keywords if k.arg == "argnames"), None)
        degerler = (
            dek.args[1] if len(dek.args) > 1 else next((k.value for k in dek.keywords if k.arg == "argvalues"), None)
        )
        if isinstance(adlar_d, ast.Constant) and isinstance(adlar_d.value, str):
            adlar = {s.strip() for s in adlar_d.value.split(",")}
        elif isinstance(adlar_d, (ast.List, ast.Tuple)):
            adlar = {e.value for e in adlar_d.elts if isinstance(e, ast.Constant)}
        else:
            adlar = set()
        if ad in adlar and degerler is not None:
            sonuc.append(degerler)
    return sonuc


def _metin(n: ast.AST | None) -> str:
    if n is None:
        return ""
    if isinstance(n, ast.Constant) and isinstance(n.value, str):
        return n.value
    try:
        return ast.unparse(n)
    except Exception:  # noqa: BLE001 — yalnız neden METNİ; çözümlenemezse boş (karar koşula dayanır)
        return ""


class _Modul:
    """Bir kaynağın AST'si + modül düzeyi atamalar / işlevler / içe aktarmalar (işlev ve sınıf GÖVDELERİ hariç her düzey)."""

    def __init__(self, kaynak: str):
        self.agac = ast.parse(kaynak)
        self.ebeveyn: dict[ast.AST, ast.AST] = {}
        for n in ast.walk(self.agac):
            for c in ast.iter_child_nodes(n):
                self.ebeveyn[c] = n
        #: TUR 3: dosyanın HER düzeyindeki ad bağlamaları — ("deger", <değer>) · ("islev", <def>) · ("ithal", <modül>, <ad|None>) ·
        #: ("bilinmez",) (parametre, döngü / `with` hedefi, demet açma, artırımlı atama, sınıf, `except … as`).
        self.baglama: dict[str, list[tuple]] = {}

        def bag(ad: str, *v) -> None:
            self.baglama.setdefault(ad, []).append(v)

        for n in ast.walk(self.agac):
            if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)):
                if not isinstance(n, ast.Lambda):
                    bag(n.name, "islev", n)
                a = n.args
                for x in (*a.posonlyargs, *a.args, *a.kwonlyargs, a.vararg, a.kwarg):
                    if x is not None:
                        bag(x.arg, "bilinmez")
            elif isinstance(n, ast.ClassDef):
                bag(n.name, "bilinmez")
            elif isinstance(n, ast.Import):
                for a in n.names:
                    bag(a.asname or a.name.split(".")[0], "ithal", a.name if a.asname else a.name.split(".")[0], None)
            elif isinstance(n, ast.ImportFrom):
                for a in n.names:
                    if n.module and not n.level:
                        bag(a.asname or a.name, "ithal", n.module, a.name)
                    else:
                        bag(a.asname or a.name, "bilinmez")
            elif isinstance(n, ast.ExceptHandler) and n.name:
                bag(n.name, "bilinmez")
            elif isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store):
                p = self.ebeveyn.get(n)
                if isinstance(p, ast.Assign) and any(t is n for t in p.targets):
                    bag(n.id, "deger", p.value)
                elif isinstance(p, (ast.AnnAssign, ast.NamedExpr)) and p.target is n:
                    if p.value is not None:
                        bag(n.id, "deger", p.value)
                else:
                    bag(n.id, "bilinmez")
        self.atama: dict[str, list[ast.AST]] = {}
        self.islev: dict[str, ast.AST] = {}
        self.ithal: dict[str, tuple[str, str | None]] = {}
        yigin = list(self.agac.body)
        while yigin:
            st = yigin.pop()
            if isinstance(st, (ast.FunctionDef, ast.AsyncFunctionDef)):
                self.islev.setdefault(st.name, st)
                continue
            if isinstance(st, ast.ClassDef):
                continue
            if isinstance(st, (ast.Assign, ast.AnnAssign)) and st.value is not None:
                for h in st.targets if isinstance(st, ast.Assign) else [st.target]:
                    if isinstance(h, ast.Name):
                        self.atama.setdefault(h.id, []).append(st.value)
            elif isinstance(st, ast.Import):
                for a in st.names:
                    self.ithal[a.asname or a.name.split(".")[0]] = (a.name if a.asname else a.name.split(".")[0], None)
            elif isinstance(st, ast.ImportFrom) and st.module and not st.level:
                for a in st.names:
                    self.ithal[a.asname or a.name] = (st.module, a.name)
            yigin.extend(c for c in ast.iter_child_nodes(st) if isinstance(c, ast.stmt))


_MODULLER: dict[str, _Modul | None] = {}


def _yardimci_modul(ad: str) -> _Modul | None:
    """Test kodundaki yardımcı modül (`pemf_testkit.<ad>` ya da `golden.<ad>`); 3. taraf ya da ürün paketi → None."""
    if ad not in _MODULLER:
        yol = next(
            (y for d in (GOLDEN_KOKU, TESTKIT_YOLU) if (y := d / (ad.replace(".", "/") + ".py")).is_file()), None
        )
        try:
            _MODULLER[ad] = _Modul(yol.read_text(encoding="utf-8")) if yol is not None else None
        except SyntaxError:
            _MODULLER[ad] = None
    return _MODULLER[ad]


def _yerel_atamalar(isl: ast.AST | None) -> dict[str, list[ast.AST]]:
    yerel: dict[str, list[ast.AST]] = {}
    if isl is not None:
        for n in ast.walk(isl):
            if isinstance(n, (ast.Assign, ast.AnnAssign)) and getattr(n, "value", None) is not None:
                for h in n.targets if isinstance(n, ast.Assign) else [n.target]:
                    if isinstance(h, ast.Name):
                        yerel.setdefault(h.id, []).append(n.value)
    return yerel


def _ac(m: _Modul, dugumler, isl, derinlik: int = 3) -> list[ast.AST]:
    """Koşuldaki adları `derinlik` düzey açar: işlev içi / modül düzeyi atamalar, modül işlevlerinin gövdesi, `tests/`
    içindeki modüllerden içe aktarılan adlar (`from aparat import PWSH`, `import mosquitto_aparat as ma` → `ma.ikili()`) ve
    `parametrize` ile gelen test parametreleri (TUR 2)."""
    sonuc = list(dugumler)
    gorulen = {id(d) for d in dugumler}
    sinir = [(m, d, isl) for d in dugumler]

    def modulden(ym: _Modul | None, oz: str):
        if ym is None:
            return []
        h = [(ym, x, None) for x in ym.atama.get(oz, [])]
        if oz in ym.islev:
            h.append((ym, ym.islev[oz], ym.islev[oz]))
        return h

    for _ in range(derinlik):
        yeni = []
        for mm, d, il in sinir:
            yerel = _yerel_atamalar(il)
            for n in ast.walk(d):
                hedef = []
                if isinstance(n, ast.Name):
                    hedef += [(mm, x, il) for x in yerel.get(n.id, [])]
                    hedef += [(mm, x, None) for x in mm.atama.get(n.id, [])]
                    if n.id in mm.islev and mm.islev[n.id] is not il:
                        hedef.append((mm, mm.islev[n.id], mm.islev[n.id]))
                    if n.id in mm.ithal and mm.ithal[n.id][1] is not None:
                        modad, oz = mm.ithal[n.id]
                        hedef += modulden(_yardimci_modul(modad), oz)
                    hedef += [(mm, x, None) for x in _parametre_degerleri(il, n.id)]
                elif isinstance(n, ast.Attribute) and isinstance(n.value, ast.Name) and n.value.id in mm.ithal:
                    modad, oz = mm.ithal[n.value.id]
                    hedef += modulden(_yardimci_modul(modad if oz is None else f"{modad}.{oz}"), n.attr)
                for hm, hx, hi in hedef:
                    if id(hx) not in gorulen:
                        gorulen.add(id(hx))
                        sonuc.append(hx)
                        yeni.append((hm, hx, hi))
        sinir = yeni
    return sonuc


def tara(kaynak: str, dosya: str) -> list[Atlama]:
    """Bir kaynak metindeki HAM eser atlamalarını döndürür (bağlı olanlar ve eser dışı atlamalar hariç)."""
    m = _Modul(kaynak)

    def islevi(n):
        p = m.ebeveyn.get(n)
        while p is not None and not isinstance(p, (ast.FunctionDef, ast.AsyncFunctionDef)):
            p = m.ebeveyn.get(p)
        return p

    def hata_adlari(tur) -> set[str]:
        """`except` türünün adları; dosyada demete / ada bağlanmış ad bir düzey açılır (`_HATALAR = (ImportError, OSError)`)."""
        if tur is None:
            return set()
        adlar = set()
        for x in tur.elts if isinstance(tur, ast.Tuple) else [tur]:
            adlar.add(_cagri_adi(x))
            if isinstance(x, ast.Name):
                for b in m.baglama.get(x.id, []):
                    if b[0] == "deger":
                        v = b[1]
                        adlar.update(_cagri_adi(y) for y in (v.elts if isinstance(v, (ast.Tuple, ast.List)) else [v]))
        return adlar

    def saran_kosullar(n):
        """Saran `if` testleri + dal yönü (True = gövde, False = `else`) + içe aktarma hatasını yakalayan `except` içinde mi.

        TUR 3: `A and skip()` / `A or skip()` kısa devresi (önceki değerler; `or`da yön False), koşullu ifade, `while` ve
        `for` / `while` … `else` (gövdedeki `if X: break` koşulları, yön False) de saran koşuldur."""
        kosul, yon, ithal = [], [], False
        cur, p = n, m.ebeveyn.get(n)
        while p is not None and not isinstance(p, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Module, ast.ClassDef)):
            if isinstance(p, (ast.If, ast.IfExp, ast.While)) and cur is not p.test:
                ic_govde = cur is p.body if isinstance(p, ast.IfExp) else any(x is cur for x in p.body)
                kosul.append(p.test)
                yon.append(ic_govde)
            if isinstance(p, (ast.For, ast.AsyncFor, ast.While)) and any(x is cur for x in p.orelse):
                for st in p.body:
                    for x in _islev_disi_dolas(st):
                        if isinstance(x, ast.If) and any(isinstance(r, ast.Break) for r in _islev_disi_dolas(x)):
                            kosul.append(x.test)
                            yon.append(False)
            elif isinstance(p, ast.BoolOp):
                i = next((i for i, v in enumerate(p.values) if v is cur), 0)
                for v in p.values[:i]:
                    kosul.append(v)
                    yon.append(isinstance(p.op, ast.And))
            elif isinstance(p, ast.ExceptHandler):
                tur = p.type
                adlar = hata_adlari(tur)
                if adlar & (_ITHAL_HATASI | _ESER_HATASI):
                    ithal = True
                elif (tur is None or adlar & _GENIS_HATA) and _ithal_var(m.ebeveyn[p].body, m):
                    ithal = True  # TUR 2 (lc5 / lc6) + TUR 3 (c4b): `try: import …` / `try: _yaml_al()` + geniş `except` = ImportError gibi
            cur, p = p, m.ebeveyn.get(p)
        return kosul, yon, ithal

    def onceki_kardesler(n):
        """n'ye giden yolda, işlev / modül gövdesine kadar her blokta n'den ÖNCE koşan deyimler (yakından uzağa)."""
        cur, p = n, m.ebeveyn.get(n)
        while p is not None:
            for alan in ("body", "orelse", "finalbody"):
                blok = getattr(p, alan, None)
                if isinstance(blok, list):
                    i = next((i for i, x in enumerate(blok) if x is cur), None)
                    if i is not None:
                        yield from reversed(blok[:i])
            if isinstance(p, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Module, ast.ClassDef)):
                return
            cur, p = p, m.ebeveyn.get(p)

    def skip_bagli(n, kosul, yon) -> bool:
        """`pytest.skip` ZORUNLU kipte YAPISAL olarak ulaşılamaz mı (saran dal ya da önceki `if <zorunlu>: fail`)."""
        if any(_zorunluda_yanlis(k, m) if govde else _zorunluda_dogru(k, m) for k, govde in zip(kosul, yon)):
            return True
        return any(
            isinstance(st, ast.If) and _zorunluda_dogru(st.test, m) and _dusurur(st.body, m)
            for st in onceki_kardesler(n)
        )

    def erken_donus_kosullari(n) -> list[ast.AST]:
        """TUR 2 (lc2 / NSIS A3_3): önceki deyimlerdeki `if <…>: return` testleri — koşulsuz atlamaya yalnız onlar YANLIŞKEN ulaşılır."""
        k = []
        for st in onceki_kardesler(n):
            for x in _islev_disi_dolas(st):
                if isinstance(x, ast.If) and any(isinstance(r, ast.Return) for r in _islev_disi_dolas(x)):
                    k.append(x.test)
        return k

    # SON-A1.57 (22 · A1b): KOŞULSUZ atlayan yerel sarmalayıcı (`def _atla(n): pytest.skip(n)` / `_atla = lambda n: pytest.skip(n)`) —
    # çağrısı atlamadır (koşulu çağrı yerinde). Kendi içinde ZORUNLU'ya bağlı olan (önceki kardeş `if <zorunlu>: fail`) sarmalayıcı DEĞİL.
    sarmalayicilar = set()
    for st in m.agac.body:
        if isinstance(st, (ast.FunctionDef, ast.AsyncFunctionDef)) and not st.name.startswith("test_"):
            s_ad, s_govde = st.name, st.body
        elif (
            isinstance(st, ast.Assign) and len(st.targets) == 1 and isinstance(st.targets[0], ast.Name)
            and isinstance(st.value, ast.Lambda)
        ):  # fmt: skip
            s_ad, s_govde = st.targets[0].id, [ast.Expr(st.value.body)]
        else:
            continue
        for i, x in enumerate(s_govde):
            if (
                isinstance(x, ast.Expr)
                and isinstance(x.value, ast.Call)
                and _atlama_adi_mi(_cozumlu_ad(x.value.func, m))
            ):
                if not any(
                    isinstance(o, ast.If) and _zorunluda_dogru(o.test, m) and _dusurur(o.body, m) for o in s_govde[:i]
                ):
                    sarmalayicilar.add(s_ad)
                break

    sonuc = []
    for n in ast.walk(m.agac):
        if isinstance(n, ast.Call):
            ad, argl, anahtar = _cozumlu_ad(n.func, m), n.args, n.keywords
            if any(ad == s or ad.endswith("." + s) for s in _ISTISNA_SONEKI) and not isinstance(
                m.ebeveyn.get(n), ast.Raise
            ):
                continue  # istisna nesnesi kuruldu ama yükseltilmedi — atlama değil (yükselten `raise` aşağıda)
            # SON-A1.57: `functools.partial(pytest.mark.skipif, <koşul>)` — işaret partial'ın İLK argümanı, koşullar kalanlar.
            if ad.rsplit(".", 1)[-1] == "partial" and argl:
                ic = _cozumlu_ad(argl[0], m)
                if (
                    ic.rsplit(".", 1)[-1] in ("skipif", "skipIf", "skipUnless")
                    or _atlama_adi_mi(ic)
                    or ic.endswith("mark.xfail")
                ):
                    ad, argl = ic, argl[1:]
            elif isinstance(n.func, ast.Name) and n.func.id in sarmalayicilar:
                ad = "pytest.skip"
        elif isinstance(n, ast.Raise) and n.exc is not None and not isinstance(n.exc, ast.Call):
            # TUR 3: çağrısız `raise unittest.SkipTest` ya da atlama istisnasına bağlanmış ad (`raise hata`)
            if not _atlama_istisnasi_mi(n.exc, m):
                continue
            ad, argl, anahtar = _cagri_adi(n.exc), [], []
            if not _atlama_adi_mi(ad):
                ad = "skip.Exception"  # ada bağlı atlama istisnası — tür adı için
        else:
            continue
        son = ad.rsplit(".", 1)[-1]
        neden_d = next((k.value for k in anahtar if k.arg == "reason"), None)
        isl = islevi(n)
        isaret_xfail = ad == "mark.xfail" or ad.endswith(".mark.xfail")
        kosullar = []
        if son in ("skipif", "skipIf", "skipUnless") or isaret_xfail:
            # TUR 3: pytest işaretinde HER konumsal argüman ve `condition=` bir koşuldur (biri doğruysa atlar); unittest biçiminde
            # yalnız ilki (ikincisi neden). Koşulsuz işaret (`skipif(reason=…)`, `mark.xfail(reason=…)`) koşulsuz atlama gibi.
            unittest_bicimi = son in ("skipIf", "skipUnless")
            kosullar = list(argl[:1] if unittest_bicimi else argl) + [k.value for k in anahtar if k.arg == "condition"]
            # SON-A1.57: `skipif(**{"condition": …})` — sözlük açılımı koşul taşıyabilir (değerleri taranır).
            kosullar += [
                k.value
                for k in anahtar
                if k.arg is None
                and not (
                    isinstance(k.value, ast.Dict)
                    and not any(isinstance(a, ast.Constant) and a.value == "condition" for a in k.value.keys)
                )
            ]
            if not unittest_bicimi:  # TUR 3b (m3a): pytest dize koşulunu modül globals'ıyla DEĞERLENDİRİR
                kosullar = [_dize_kosulu(k) for k in kosullar]
            if unittest_bicimi and neden_d is None and len(argl) > 1:
                neden_d = argl[1]
        if kosullar:
            ithal = False
            if son == "skipUnless":
                kosul = [k for k in kosullar if not _zorunluda_dogru(k, m)]
            else:
                kosul = [k for k in kosullar if not _zorunluda_yanlis(k, m)]
            bagli = not kosul
            tur = "mark.xfail" if isaret_xfail else son
        elif _atlama_adi_mi(ad) or son in ("skipif", "skipIf", "skipUnless") or isaret_xfail:
            kosul, yon, ithal = saran_kosullar(n)
            if neden_d is None and argl:
                neden_d = argl[0]
            bagli = skip_bagli(n, kosul, yon)
            if not bagli and not ithal:
                # TUR 3 (c11): saran (eser DIŞI) koşul varken de erken dönüş koşulları eklenir
                kosul = kosul + erken_donus_kosullari(n)
            tur = next((s for s in _ATLAMA_SONEKI if ad == s or ad.endswith("." + s)), son)
        elif son == "importorskip":
            paket = _metin(argl[0]) if argl else ""
            neden = _metin(neden_d)
            if not ("sqlcipher" in paket.lower() or "sqlcipher" in neden.lower()):
                sonuc.append(Atlama(dosya, n.lineno, "importorskip", f"{paket} {neden}".strip()))
            continue
        else:
            continue
        neden = _metin(neden_d)
        if "sqlcipher" in neden.lower():
            continue  # A-46 yerel kapısı: nedeninde "sqlcipher" geçen atlama her koşuda KIRMIZI
        if bagli:
            continue
        if _eser_sorgusu_var(_ac(m, kosul, isl)) or ithal:
            sonuc.append(Atlama(dosya, n.lineno, tur, neden))
    return sonuc
