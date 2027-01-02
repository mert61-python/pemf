# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""Y791 (sahip): başlatıcıda tek bölüm kurulunca o profilin ekranındaki BÜTÜN yapay zekâ modülleri çalışır.

ARIZA (YENİ-C1, sürülen kurulum): yalnız Veteriner Hekim kurulunca Yüz Ağrısı, Hastalık, Kedi Sesi ve Retikülosit 503 veriyordu; modelleri
yalnız home / research paketindeydi.

Liste elle yazılmaz, koddan zincirlenir:
  ekran modülü (`AiHubScreen.modulTablosu` + ev sahibinin soruları) → bileşenin çağırdığı uç → `ai_router` işlevi + kullandığı `pemf_ai`
  modülleri → `ai_hub/…` dosya adları;  AI Pro: `aiProProfiles.ts` → `odak_kipi` → ODAK modelleri + alan tabloları.
Yeni modül eklenip paketi unutulursa ya da ucu bulunamazsa KIRMIZI."""

from __future__ import annotations

import ast
import fnmatch
import functools
import importlib.util
import json
import re
import subprocess
from pathlib import Path, PurePosixPath
from types import SimpleNamespace

import pytest

from pemf_testkit import kok

KOK = kok()
UI = KOK / "frontend" / "ui" / "src"
AI_SRC = KOK / "backend" / "ai" / "src"
ROUTER = KOK / "backend" / "server" / "src" / "pemf_backend" / "api" / "ai_router.py"
MODEL_UZANTILARI = (".onnx", ".pt", ".pkl", ".npz", ".json")
_UC = re.compile(r'["`]((?:/ai)?/(?:vision|sound|disease|rna)(?:/[a-z_]+)*)["`]')


# ── arayüz: profil → uçlar ───────────────────────────────────────────────────────────────────────────────────────────
def _hub_metni() -> str:
    return (UI / "screens" / "AiHubScreen.tsx").read_text(encoding="utf-8")


def _duz(metin: str) -> str:
    """Yorumsuz, tek boşluklu, çift tırnaklı metin: biçimleyici satırı ya da tırnağı değiştirince okunan modül tablosu aynı kalır."""
    # `audio/*` yorum başı değil
    yorumsuz = re.sub(r"(?m)(?<!:)//.*$", "", re.sub(r"(?<!\w)/\*.*?\*/", "", metin, flags=re.S))
    return " ".join(yorumsuz.split()).replace("'", '"')


def _bilesenler(metin: str) -> dict[str, str]:
    """Üst düzey işlev / sabit → yorumsuz gövdesi (`_duz`)."""
    govde = {}
    for parca in re.split(r"(?m)^(?=(?:export )?(?:(?:async )?function |const |let ))", metin):
        m = re.match(r"(?:export )?(?:(?:async )?function|const|let) (\w+)", parca)
        if m:
            govde[m[1]] = _duz(parca)
    return govde


def _bilesenin_uclari(ad: str, govde: dict[str, str]) -> set[str]:
    """Bileşenin kendi uçları; yoksa doğrudan çağırdığı işlevlerinki."""
    kendi = set(_UC.findall(govde[ad]))
    if kendi:
        return kendi
    cagrilan = set(re.findall(r"\b(\w+)\(", govde[ad])) & set(govde) - {ad}
    return {u for f in cagrilan for u in _UC.findall(govde[f])}


def _api(uc: str) -> str:
    return "/api" + (uc if uc.startswith("/ai/") else "/ai" + uc)


def ekran_modulleri(metin: str) -> dict[str, dict[str, set[str]]]:
    """Profil kipi → {modül: sunucu uçları}."""
    govde = _bilesenler(metin)
    duz = _duz(metin)
    tablo = re.findall(r'\{ id: "(\w+)",[^{}]*?modes: \[([^\]]*)\]', govde["modulTablosu"])
    tur = re.search(r"\btype AiModule = ([^;]+);", duz)
    assert tur and {i for i, _ in tablo} == set(re.findall(r'"(\w+)"', tur[1])), "modül tablosu eksik okundu"
    cizim = dict(re.findall(r'case "(\w+)": return (?:\( )?<(\w+[^<>]*?)/>(?: \))?;', duz))
    sonuc: dict[str, dict[str, set[str]]] = {"pet_owner": {}}
    for kimlik, kipler in tablo:
        bilesen = cizim[kimlik]
        uclar = set(_UC.findall(bilesen)) or _bilesenin_uclari(bilesen.split()[0], govde)
        assert uclar, f"{kimlik}: hangi uca gittiği bulunamadı"
        for kip in re.findall(r'"(\w+)"', kipler):
            sonuc.setdefault(kip, {})[kimlik] = {_api(u) for u in uclar}
    # ev sahibinin ekranı ayrı: her soru kendi bileşeni (bölüm kapsayıcıları uç çağırmaz)
    ev = govde["PetOwnerAiScreen"]
    sorular = re.findall(r'\{ key: "(\w+)"', ev)
    for ad in sorted(set(re.findall(r"<(\w+) />", ev)) & set(govde)):
        uclar = _bilesenin_uclari(ad, govde)
        assert uclar, f"ev sahibi {ad}: hangi uca gittiği bulunamadı"
        sonuc["pet_owner"][ad] = {_api(u) for u in uclar}
    assert len(sonuc["pet_owner"]) == len(sorular) >= 3, (sorular, sonuc["pet_owner"])
    return sonuc


# ── sunucu: uç → model dosyaları ──────────────────────────────────────────────────────────────────────────────────────
def _adlar(dugum: ast.AST) -> set[str]:
    """Düğümdeki `ai_hub/<modül>/<dosya>` adları; biçimlenen parça `*`."""
    ham = set()
    for x in ast.walk(dugum):
        if isinstance(x, ast.JoinedStr):
            ham.add("".join(v.value if isinstance(v, ast.Constant) else "*" for v in x.values))
        elif isinstance(x, ast.Constant) and isinstance(x.value, str):
            ham.add(x.value)
    return {
        v
        for v in ham
        if re.fullmatch(r"ai_hub/[\w*]+/[\w*./-]+", v) and (v.endswith("*") or v.endswith(MODEL_UZANTILARI))
    }


def _py(modul: str) -> Path | None:
    p = AI_SRC.joinpath(*modul.split("."))
    return next((y for y in (p.with_suffix(".py"), p / "__init__.py") if y.is_file()), None)


def _ice_aktarimlar(dugum: ast.AST, dosya: Path | None = None) -> set[Path]:
    adlar = set()
    for x in ast.walk(dugum):
        if isinstance(x, ast.Import):
            adlar |= {a.name for a in x.names}
        elif isinstance(x, ast.ImportFrom):
            on = x.module or ""
            if x.level:
                if dosya is None:
                    continue
                on = ".".join([*dosya.parents[x.level - 1].relative_to(AI_SRC).parts, *([on] if on else [])])
            adlar |= {on, *(f"{on}.{a.name}" for a in x.names)}
    return {y for a in adlar if a.startswith("pemf_ai.") and (y := _py(a))}


def _sunucu() -> tuple[dict[str, ast.AST], dict[str, ast.AST], list[tuple[str, str, str]]]:
    agac = ast.parse(ROUTER.read_text(encoding="utf-8"))
    islev = {n.name: n for n in agac.body if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))}
    uclar = {
        d.args[0].value: n
        for n in islev.values()
        for d in n.decorator_list
        if isinstance(d, ast.Call) and getattr(d.func, "attr", "") == "post"
    }
    envanter = next(
        ast.literal_eval(d.value)
        for d in agac.body
        if isinstance(d, ast.Assign) and getattr(d.targets[0], "id", "") == "_AI_MODUL_ENVANTERI"
    )
    return islev, uclar, envanter


@functools.lru_cache(maxsize=1)
def _bilinen_agirliklar() -> set[str]:
    man = json.loads((KOK / "assets" / "models" / "ai_models_sha256.json").read_text(encoding="utf-8"))["dosyalar"]
    return set(man) | _app_katmani()


def ucun_dosyalari(uc: str, islev: dict[str, ast.AST], uclar: dict[str, ast.AST]) -> set[str]:
    assert uc in uclar, f"arayüzün çağırdığı {uc} sunucuda yok"
    kuyruk, gorulen, adlar, dosyalar = [uclar[uc]], {uclar[uc].name}, set(), set()
    while kuyruk:
        n = kuyruk.pop()
        adlar |= _adlar(n)
        dosyalar |= _ice_aktarimlar(n)
        for x in ast.walk(n):
            if isinstance(x, ast.Name) and x.id in islev and x.id not in gorulen:
                gorulen.add(x.id)
                kuyruk.append(islev[x.id])
    bakilan: set[Path] = set()
    while dosyalar - bakilan:
        y = (dosyalar - bakilan).pop()
        bakilan.add(y)
        agac = ast.parse(y.read_text(encoding="utf-8"))
        adlar |= _adlar(agac)
        dosyalar |= _ice_aktarimlar(agac, y)
    sonuc = set()
    for ad in adlar:
        bulunan = fnmatch.filter(_bilinen_agirliklar(), ad) if "*" in ad else [ad]
        assert bulunan, f"{uc}: {ad} hiçbir ağırlıkla eşleşmedi"
        sonuc |= set(bulunan)
    return sonuc


# ── AI Pro: model → ODAK dosyaları ────────────────────────────────────────────────────────────────────────────────────
def _ts_tablosu(metin: str, ad: str) -> dict[str, list[str]]:
    m = re.search(rf"export const {ad}: [^=]+= \{{(.*?)\}};", _duz(metin))
    assert m, f"{ad} okunamadı"
    return {k: re.findall(r'"(\w+)"', v) for k, v in re.findall(r"(\w+): \[([^\]]*)\]", m[1])}


def odak_dosyalari(hedef_modeli: str) -> set[str]:
    from pemf_ai.focus import field, model, recommend
    from pemf_backend.ai import ai_pro_target

    kipler = {
        ai_pro_target.odak_kipi(SimpleNamespace(ad=hedef_modeli), i, k) for i in range(40) for k in ("", *model.KIPLER)
    }
    kokler = {model.model_koku(k, f, tek) for k in kipler for f in field.FREKANSLAR for tek in (False, True)}
    veri = Path(field.VERI_DIZINI)
    adlar = {field.ALAN_TABLOSU, *(field.frekans_tablosu_adi(f) for f in field.TABLO_FREKANSLARI)}
    if kipler - set(recommend.KUYU_E_KIPLERI):
        adlar.add(field.E_TABLOSU)
    for ust in sorted(veri.rglob("model_*.json")):  # düz set + kalibrasyon setleri (`kal_<kimlik>/`)
        if ust.stem in kokler:
            adlar.add(ust.relative_to(veri).with_suffix(".onnx").as_posix())
    return {f"{field.MODEL_GORELI}/{a}" for a in adlar}


# ── paket ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
@functools.lru_cache(maxsize=1)
def _mmz():
    s = importlib.util.spec_from_file_location("_mmz_y791", KOK / "tools" / "build" / "make_model_zip.py")
    m = importlib.util.module_from_spec(s)
    s.loader.exec_module(m)
    return m


@functools.lru_cache(maxsize=1)
def _app_katmani() -> set[str]:
    """Depoda izlenen küçük modeller uygulama katmanıyla her kuruluma gider (D4.27)."""
    on = "assets/models/ai_models/"
    ham = subprocess.run(["git", "ls-files", "-z", "--", on], cwd=KOK, capture_output=True, timeout=120).stdout
    return {x.decode("utf-8")[len(on) :] for x in ham.split(b"\0") if x}


def paket(profil: str) -> set[str]:
    mmz = _mmz()
    return {*mmz.PROFILLER[profil], *(r for ad, t in mmz.PARCALAR.items() if ad.split("-")[0] == profil for r in t)}


def _her_kurulumda(yol: str) -> bool:
    mmz = _mmz()
    return yol in _app_katmani() or yol.startswith(mmz.CEKIRDEK_HARIC)


@functools.lru_cache(maxsize=None)
def gereken(profil: str) -> dict[str, set[str]]:
    """Profil → {ekran modülü: okuduğu model dosyaları}."""
    kip = dict(
        re.findall(r'(\w+): "(\w+)"', _duz((UI / "services" / "installedProfiles.ts").read_text(encoding="utf-8"))),
    )[profil]
    islev, uclar, envanter = _sunucu()
    sonuc = {
        m: {d for u in u_ler for d in ucun_dosyalari(u, islev, uclar)}
        for m, u_ler in ekran_modulleri(_hub_metni())[kip].items()
    }
    pro = (UI / "components" / "domain" / "aiProProfiles.ts").read_text(encoding="utf-8")
    ana = {ad: yol for ad, _imp, yol in envanter}
    for model in _ts_tablosu(pro, "MODELLER_PROFILE_GORE")[kip]:
        moduller = _ts_tablosu(pro, "MODUL_GEREKSINIMI")[model]
        sonuc[f"AI Pro {model}"] = odak_dosyalari(model) | {ana[m] for m in moduller}
    return sonuc


# ── kapılar ───────────────────────────────────────────────────────────────────────────────────────────────────────────
@pytest.mark.parametrize("profil", ["home", "vet", "research"])
def test_KRITIK_profilin_ekranindaki_HER_modulun_modeli_KENDI_paketinde(profil):
    icerik = paket(profil)
    eksik = {
        modul: sorted(d for d in dosyalar if d not in icerik and not _her_kurulumda(d))
        for modul, dosyalar in gereken(profil).items()
    }
    eksik = {m: d for m, d in eksik.items() if d}
    assert not eksik, (
        f"yalnız '{profil}' kurulu bilgisayarda bu modüller çalışmaz (tools/build/make_model_zip.py PROFILLER): {eksik}"
    )


def test_vet_paketinde_vet_ekraninin_OKUMADIGI_dosya_yok():
    """home ve research'teki okunmayan dosyalar paketleri başka nedenle değişince çıkar (yalnız bunun için herkese yeniden indirtilmez)."""
    okunan = set().union(*gereken("vet").values())
    assert not sorted(paket("vet") - okunan)


def test_arayuzde_baska_dosya_yapay_zeka_ucu_CAGIRMAZ():
    """Modül listesi `AiHubScreen`den okunur; başka ekran analiz ucu çağırmaya başlarsa bu kapı onu görmez."""
    kotu = [
        y.relative_to(UI).as_posix()
        for y in UI.rglob("*.ts*")
        if "__tests__" not in y.parts and y.name != "AiHubScreen.tsx"
        if re.search(r"""["'`][^"'`\n]*/ai/(?:vision|sound|disease|rna)/?""", y.read_text(encoding="utf-8"))
    ]
    assert not kotu


def test_KARSIT_olcum_kor_degil():
    vet, ev, arastirma = (gereken(p) for p in ("vet", "home", "research"))
    assert "ai_hub/cat_thermal/GhostNetV2.pt" in vet["thermal"] and len(vet["cat_organ"]) == 3
    assert all(vet[m] for m in vet) and all(ev[m] for m in ev)
    assert len(vet["AI Pro kedi"]) == 32 + 5 + 1 and not any("FANTOM" in d or "PETRI" in d for d in vet["AI Pro kedi"])
    # fantom tespiti klasik görüntü işleme (ağırlıksız)
    assert [m for m in arastirma if not arastirma[m]] == ["em_fantom"]
    metin = _hub_metni()
    yeni, n = re.subn(r"\btype AiModule =", 'type AiModule = "yeni" |', metin)
    assert n == 1
    with pytest.raises(AssertionError, match="modül tablosu"):
        ekran_modulleri(yeni)
    assert PurePosixPath("ai_hub/x/y.onnx").suffix in MODEL_UZANTILARI
