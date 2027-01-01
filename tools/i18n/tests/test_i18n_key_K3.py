# -*- coding: utf-8 -*-
"""K-3 · KULLANILAN HER ANAHTAR KATALOGDA (T14) — statik: kaynaktaki `t("…")`, `i18n.t("…")`, `ceviri.t("…")`, `kritikMetin("…")`,
`lang::t("…")` / `t_ile("…"`, `data-i18n="…"`, NSIS `$(PEMF_…)` anahtarı o yüzeyin TR kataloğunda var (çoğul kökü `_one/_other` ile
sayılır). Dinamik: ilk argümanı DEĞİŞMEZ dizgi olmayan çeviri çağrısı yalnız `tools/i18n/dynamic-keys.json` izin listesindeyse geçer ve
listedeki önek + değerlerin HEPSİ katalogda bulunur.

Neden kapı: arayüzde tür denetimi yanlış anahtarı yakalar, ama sunucu (Python), launcher (Rust / HTML / NSIS) ve DEMA'da yakalayan YOK —
eksik anahtar üründe ekrana anahtar adını basar (ya da Türkçeye düşer). Dinamik anahtar (`t(\\`ai.deger.${x}\\`)`) hiçbir statik denetime
görünmez; izin listesi onu görünür ve sınanabilir yapar.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from pemf_testkit import kok
from pemf_testkit.shared.i18n_key_K3 import _yorumsuz
from pemf_testkit.source_strip import bicimsiz_desen

KOK = kok()

from pemf_testkit import i18n_helper as iy  # noqa: E402
from tools.i18n import common as ortak  # noqa: E402

DINAMIK = json.loads((KOK / "tools" / "i18n" / "dynamic-keys.json").read_text(encoding="utf-8"))
#: Çeviri çağrısı, ilk argüman değişmez dizgi DEĞİL (şablon / değişken / ifade). Yorum satırları önceden soyulur.
DINAMIK_CAGRI = re.compile(r"""(?:\bi18n\.t|\bceviri\.t|\bkritikMetin|\blang::t|\bt_ile|(?<![\w.])t)\(\s*(?!["'\s)])""")
#: Çevirmenin KENDİ tanımı (`def t(`, `pub fn t(`, `export function t(`) çağrı değildir — satırdan çıkarılıp öyle bakılır.
TANIM = re.compile(r"\b(?:def|fn|function)\s+(?:t|t_ile|kritikMetin)\s*\(")


def izinsiz_dinamik_cagrilar(metin: str, izinli_ifadeler: list[str]) -> list[tuple[int, str]]:
    """(satır no, satır) — metnin BÜTÜNÜNDE aranır: çağrının argümanı alt satıra bölünmüş olabilir. İzinli ifade yalnız KENDİ çağrısını düşürür
    (yerine aynı sayıda satır sonu konur → satır numarası kaymaz); aynı satırdaki ikinci dinamik çağrı yine bulunur."""
    kalan = TANIM.sub(lambda m: "\n" * m.group().count("\n"), metin)
    for ifade in izinli_ifadeler:
        kalan = bicimsiz_desen(ifade).sub(lambda m: "\n" * m.group().count("\n"), kalan)
    satirlar = metin.splitlines()
    nolar = sorted({kalan.count("\n", 0, m.start()) + 1 for m in DINAMIK_CAGRI.finditer(kalan)})
    return [(no, satirlar[no - 1].strip()[:140]) for no in nolar]


def _var(anahtar: str, duz: dict) -> bool:
    return ortak.anahtar_kullanilabilir(anahtar, duz)


@pytest.mark.parametrize("yuzey", list(ortak.YUZEYLER))
def test_K3_statik_anahtarlar_katalogda(yuzey):
    duz = ortak.duzlestir(ortak.katalog_yukle(yuzey, "tr"))
    eksik = []
    for f in ortak.yuzey_dosyalari(yuzey, KOK):
        for k in iy.kullanilan_anahtarlar(_yorumsuz((KOK / f).read_text(encoding="utf-8"), f)):
            if not _var(k, duz):
                eksik.append(f"{f}: {k}")
    assert not eksik, "katalogda olmayan anahtar(lar):\n" + "\n".join(eksik)


@pytest.mark.parametrize("yuzey", list(ortak.YUZEYLER))
def test_K3_dinamik_cagrilar_izin_listesinde_ve_degerleri_katalogda(yuzey):
    duz = ortak.duzlestir(ortak.katalog_yukle(yuzey, "tr"))
    izin = [d for d in DINAMIK["izinler"] if d["yuzey"] == yuzey]
    sorun = []
    for f in ortak.yuzey_dosyalari(yuzey, KOK):
        metin = _yorumsuz((KOK / f).read_text(encoding="utf-8"), f)
        ifadeler = [d["ifade"] for d in izin if d["dosya"] == f]
        sorun += [f"{f}: izin bayat (ifade kodda yok): {i}" for i in ifadeler if not bicimsiz_desen(i).search(metin)]
        for no, satir in izinsiz_dinamik_cagrilar(metin, ifadeler):
            sorun.append(f"{f}:{no}: izin listesinde olmayan DİNAMİK çeviri çağrısı: {satir}")
    for d in izin:
        for v in d["degerler"]:
            if not _var(d["onek"] + v, duz):
                sorun.append(f"{d['dosya']}: dinamik anahtar katalogda yok: {d['onek'] + v}")
    assert not sorun, "\n".join(sorun)


def test_K3_KARSIT_kapi_eksik_anahtari_ve_dinamik_cagriyi_YAKALAR():
    kaynak = 'const a = t("olmayan.anahtar"); const b = t(`ai.deger.${x}`); const c = ceviri.t("ayni.yok")'
    assert {"olmayan.anahtar", "ayni.yok"} <= iy.kullanilan_anahtarlar(kaynak)
    assert DINAMIK_CAGRI.search('const b = t(`ai.deger.${x}`);') and not DINAMIK_CAGRI.search('t("x.y")')
    assert not DINAMIK_CAGRI.search("setTimeout(f, 1)") and not DINAMIK_CAGRI.search("obj.t(x)")


def test_K3_dinamik_cagri_satira_BOLUNSE_de_ayni_yargi():
    """Biçimleyici uzun çağrıyı satırlara böler: değişmez anahtar dinamik SANILMAZ, izinli ifade izinli KALIR, izinsiz çağrı GÖRÜNÜR."""
    bolunmus = "a = ceviri.t(\n    'x.y',\n    dil=dil,\n)\nb = ceviri.t(\n    f'ai.engel.{k}',\n    dil=dil,\n)\nc = ceviri.t(\n    anahtar\n)\n"
    assert izinsiz_dinamik_cagrilar(bolunmus, ['ceviri.t(f"ai.engel.']) == [(9, "c = ceviri.t(")]
    assert [no for no, _ in izinsiz_dinamik_cagrilar(bolunmus, [])] == [5, 9]
    # izinli çağrının yanındaki ikinci dinamik çağrı aynı satırda gizlenemez
    assert izinsiz_dinamik_cagrilar("d = t(izinli) + t(yeni)", ["t(izinli)"]) == [(1, "d = t(izinli) + t(yeni)")]
    assert izinsiz_dinamik_cagrilar("def t(\n    anahtar,\n):\n    return 1\n", []) == []


# ── I18NI-A2.3: TABLODA SAKLANAN anahtarlar (dinamik izinlerin `degerler`i elle kopya — koddaki tablo okunmalı) ──────────────────
#: Ad alanı önekli ama katalog anahtarı OLMAYAN değişmezler (gerekçeli): denetim günlüğü olay adı.
TABLO_ISTISNA = {("sunucu", "ai.review")}
_ANAHTAR_LIT = re.compile(r"""(["'`])([a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9_]+)+)\1""")


def _py_dizgileri(metin: str) -> list[tuple[int, str]]:
    import ast

    agac = ast.parse(metin)
    belge = {
        id(n.body[0].value)
        for n in ast.walk(agac)
        if isinstance(n, (ast.Module, ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef))
        and n.body
        and isinstance(n.body[0], ast.Expr)
        and isinstance(n.body[0].value, ast.Constant)
    }
    return [
        (n.lineno, n.value)
        for n in ast.walk(agac)
        if isinstance(n, ast.Constant)
        and isinstance(n.value, str)
        and id(n) not in belge
        and re.fullmatch(r"[a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9_]+)+", n.value)
    ]


def tablo_anahtari_eksikleri(yuzey: str, kok: Path = KOK, dosyalar: list[str] | None = None) -> list[str]:
    duz = ortak.duzlestir(ortak.katalog_yukle(yuzey, "tr", kok))
    adalan = {k.split(".")[0] for k in duz}
    onekler = {".".join(k.split(".")[:i]) for k in duz for i in range(1, k.count(".") + 1)}
    sorun = []
    for f in dosyalar if dosyalar is not None else ortak.yuzey_dosyalari(yuzey, kok):
        metin = (kok / f).read_text(encoding="utf-8")
        if f.endswith(".py"):
            adaylar = _py_dizgileri(metin)
        else:
            kod = _yorumsuz(metin, f)
            adaylar = [(no, m.group(2)) for no, ln in enumerate(kod.split("\n"), 1) for m in _ANAHTAR_LIT.finditer(ln)]
        for no, a in adaylar:
            if a.split(".")[0] not in adalan or (yuzey, a) in TABLO_ISTISNA or _var(a, duz) or a in onekler:
                continue
            sorun.append(f"{f}:{no}: katalogda olmayan anahtar biçimli değişmez {a!r} (tabloda saklanan anahtar?)")
    return sorun


@pytest.mark.parametrize("yuzey", list(ortak.YUZEYLER))
def test_K3_tablodaki_anahtar_degismezleri_katalogda(yuzey):
    sorun = tablo_anahtari_eksikleri(yuzey)
    assert not sorun, "\n".join(sorun)


def test_K3_KARSIT_bozuk_tablo_anahtari_YAKALANIR(tmp_path):
    f = "frontend/ui/src/screens/Ornek.tsx"
    (tmp_path / f).parent.mkdir(parents=True)
    (tmp_path / f).write_text(
        'const ORGAN_ANAHTARI = {\n  mide: "ai.organ.ad.mide",\n  bobrek: "ai.organ.ad.bobrekk",\n};\n'
        '// yorumda sayılmaz: "ai.organ.ad.yorumda"\n',
        encoding="utf-8",
    )
    for d in ortak.DILLER:
        hedef = tmp_path / "frontend/ui/src/i18n" / d
        hedef.mkdir(parents=True, exist_ok=True)
        for p in (KOK / "frontend/ui/src/i18n" / d).glob("*.json"):
            (hedef / p.name).write_bytes(p.read_bytes())
    sorun = tablo_anahtari_eksikleri("arayuz", tmp_path, [f])
    assert [s for s in sorun if "bobrekk" in s] and not [s for s in sorun if "mide" in s or "yorumda" in s], sorun


# ── I18NI-A2.12: launcher arayüzü anahtarları `t().ad` / `x.ad` / `tf("ad")` ile okur — yukarıdaki `t("…")` deseni bunları GÖRMEZ ──
LAUNCHER_UI = KOK / "launcher" / "app" / "ui" / "index.html"
_JS_YONTEM = {"length", "map", "replace", "toString", "join", "forEach", "filter", "slice", "includes", "startsWith"}


def launcher_ui_erisimleri(ham: str) -> set[str]:
    """`t().ad` · `<takma>.ad` (`const <takma> = t();`) · `tf("ad"` — geri çağırma parametresi aynı adı gölgeliyorsa (`(x) =>`) o satır sayılmaz."""
    ham = re.sub(r"<!--.*?-->", "", ham, flags=re.S)
    ham = re.sub(r"(?m)^\s*//.*$", "", ham)  # satır başı yorum
    ham = re.sub(r"(?m)(?<=[;{}),])\s+//.*$", "", ham)  # kod sonrası yorum (URL'deki :// değil)
    adlar = set(re.findall(r"\b(?:const|let|var)\s+([A-Za-z_]\w*)\s*=\s*t\(\)\s*;", ham))
    erisim = set(re.findall(r"\bt\(\)\.([A-Za-z_]\w*)", ham))
    erisim |= set(re.findall(r"""\btf\(\s*["']([A-Za-z_]\w*)["']""", ham))
    for satir in ham.split("\n"):
        for a in adlar:
            if re.search(rf"\(\s*{re.escape(a)}\s*[,)]\s*=>|\b{re.escape(a)}\s*=>", satir):
                continue  # `(x) => …` gölgesi: katalog değil
            erisim |= set(re.findall(rf"(?<![\w.]){re.escape(a)}\.([A-Za-z_]\w*)", satir))
    return erisim - _JS_YONTEM


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_launcher_arayuzunun_eristigi_HER_anahtar_katalogda(dil):
    ui = json.loads((KOK / "launcher" / "i18n" / f"{dil}.json").read_text(encoding="utf-8"))["ui"]
    erisim = launcher_ui_erisimleri(LAUNCHER_UI.read_text(encoding="utf-8"))
    assert len(erisim) > 100, f"ayrıştırıcı kör (yalnız {len(erisim)} erişim)"
    eksik = sorted(e for e in erisim if e not in ui)
    assert not eksik, f"launcher arayüzü {dil} kataloğunda OLMAYAN anahtar okuyor (ekranda 'undefined'): {eksik}"


def test_KARSIT_bozuk_erisim_YAKALANIR():
    ornek = "const x = t();\n$('a').textContent = x.instVerifyy;\nadimlar.map((x) => [x.t, x.b]);\nconst y = tf('olmayanKalip', {});\n"
    erisim = launcher_ui_erisimleri(ornek)
    assert {"instVerifyy", "olmayanKalip"} <= erisim and not ({"t", "b"} & erisim), erisim


def test_K3_INCD31_durdurmaNedeni_defteri_KOD_TABLOLARIYLA_birebir():
    """INC-D-31 (erken inceleme D-G2a I18N-3): `seans.durdurmaNedeni.` dinamik izin kümesi 3 kodda kalmıştı; sunucu
    (`session/session_status.DURDURMA_NEDENLERI`) ve arayüz (`sessionValueTag.ts` DURDURMA_NEDENLERI) 7 kod — defter kodla BİREBİR."""
    from pemf_backend.session.session_status import DURDURMA_NEDENLERI

    ts = (KOK / "frontend/ui/src/utils/sessionValueTag.ts").read_text(encoding="utf-8")
    arayuz = set(re.findall(r"""^\s*(\w+):\s*["']seans\.durdurmaNedeni\.""", ts, re.M))
    defter = {d["yuzey"]: set(d["degerler"]) for d in DINAMIK["izinler"] if d.get("onek") == "seans.durdurmaNedeni."}
    assert len(DURDURMA_NEDENLERI) >= 7 and arayuz == set(DURDURMA_NEDENLERI), (
        "aparat: sunucu / arayüz kod tabloları ayrıştı"
    )
    assert defter.get("sunucu") == set(DURDURMA_NEDENLERI), f"sunucu defteri ≠ kod: {sorted(defter.get('sunucu', ()))}"
    assert defter.get("arayuz") == arayuz, f"arayüz defteri ≠ kod: {sorted(defter.get('arayuz', ()))}"
