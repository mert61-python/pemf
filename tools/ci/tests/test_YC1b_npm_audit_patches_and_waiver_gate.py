# -*- coding: utf-8 -*-
"""YC1b (istem 77 · Y426 "npm açıklarını kapa", 05-12) — npm yamalarının ve `npm_uygulanamaz` satırlarının KAPISI.

YC1'in CI'ında `npm-audit` kırmızıydı (01–04 Aralık tavsiyeleri). Kapatma (kilit dosyası + en dar `overrides`):
  frontend/ui  node-forge 1.5.0 · ws 7.5.14 / 8.23.x · terser 5.51.x (aralık içi) · minimatch 10.x → 11.0.10 (@expo/fingerprint +
           @typescript-eslint/typescript-estree altında) · glob 14.0.6'nın iç içe minimatch 11.0.9'u → kökteki 11.0.10'a teklendi.
  frontend/web minimatch 10.1.1 → 11.0.10 (2.4.4'te zinciriyle birlikte kalktı, aşağıda).
Yaması tüketiciyle UYUMSUZ çizgi (frontend/ui jest'in glob 7.x'i) `npm_uygulanamaz`'da — YALNIZ erişilemezlik koşulları sürdükçe geçerli: bu
kapı o koşulları kilit dosyasından / kaynaktan denetler; koşul bozulursa (ör. eski glob üretim ağacına girer) KIRMIZI → satır artık
"uygulanamaz" değildir.
2.4.4 yayını (Y797, 30-12): sitedeki `@vercel/node` yalnız iki tür için duruyor, `tar` 7.x zincirini getiriyordu; 29–30 Aralık gecesi `tar`a on
yeni kayıt yayımlandı, CI üç kez kırmızıya döndü. Türler `frontend/web/api/_types/vercel.d.ts`'e alındı, paket kalktı (137 geliştirme paketi):
sitede `tar` YOK, gerekçeli satırları da yok. Geri gelirse KIRMIZI. Aynı commit: minimatch 11.0.10 → 11.0.31 (GHSA-p9q2-3w37-w9wr, >= 11.0.0
< 11.0.25; npm denetimine düşmeden yükseltildi) — yalnız derleme aracı, web çıktısı bayt bayt aynı.
Önce-KIRMIZI: `ead8144f` kilitleri `ui_yama_hatalari` / `web_yama_hatalari`'nda 9 + 2 hata verir (rapor YC1b).
R242 R3b (istem 120, 21-12): `semver` GHSA-rfgr-cjwv-66j6 (< 6.3.2 · 7.x < 7.8.6) + `vite` GHSA-p4f5-76q4-ffq7 (4.x–6.x < 6.4.6 · 8.x < 8.1.7;
ağa açık geliştirme sunucusu — DEMA `npm run dev` `--host=0.0.0.0` ile açar) üç kilitte de yamalı. Önce-KIRMIZI: `b3ac5339` kilitleri 11 + 2 + 2 hata.
R243 R3 (istem 136M, Y740, 25-12): frontend/ui domutils 3.2.2 ×6 (css-what ile AYNI zincir) + parse5 7.3.0 (yalnız jest'in jsdom'u) `npm_uygulanamaz`'da —
satır = tek paket + tek GHSA + kurulu sürüm; izinli küme SABİT (UI_UYGULANAMAZ), yeni bir tavsiye yine KIRMIZI.
DS-19 (istem 143, 28-12): `npm audit` glob 7.x için GHSA-c6wh-w8c3-cv3g'yi artık bildirmiyor ("borç KAPANDI") → satır silindi. Kilit koşulu
KALDI: bakımı biten glob 7.x yalnız jest'in geliştirme ağacında durur, ürüne girerse yine KIRMIZI.
2.4.4 yayını (istem 146, 29-12): 28-12'de çıkan yedi `node-forge` tavsiyesi (2'si yüksek; < 1.5.0) → 1.5.0, `@expo/cli`nin `^1.3.3` aralığında. Yalnız
derleme aracında (iOS imzası), web çıktısında ve telefon paketinde yok.
2.4.5 (30-12): altı yeni kayıt → ws 7.5.16 / 8.23.4 (< 7.5.15 · 8.x < 8.23.2), js-yaml 3.15.3 / 4.3.3 (< 3.15.3 · 4.x < 4.3.3), glob 14.0.6 → 15.0.9
(GHSA-ph72: 10.4.0–15.0.4; 15'te kalkan `globStream`i Expo tek yerde, `tsconfig.json` yokken çağırır; bizde var). Önce-KIRMIZI: `c18ff20ca` kilidi.
2.4.5 (31-12): glob 15.0.9 → 15.0.14 (GHSA-w4g8: 9.2.0–15.0.13, düşük; düzeltilmiş en eski sürüm). Önce-KIRMIZI: `b1921968e` kilidi.
2.4.5 (31-12, Expo 58): geçersiz kılma tek satırda, `glob@>=10` (npm 10 dar aralığı sessizce düşürüyor), sürüm aynı; minimatch 10.x → 11.0.31 üç kullanıcısında.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from pemf_testkit import kok

KOK = kok()
UI_KILIT = KOK / "frontend" / "ui" / "package-lock.json"
WEB_KILIT = KOK / "frontend" / "web" / "package-lock.json"
DEMA_KILIT = KOK / "frontend" / "dema-simulator" / "package-lock.json"
BORC = KOK / "tools" / "ci" / "audit_debt.json"
GLOB_EBEVEYN = {"@jest/reporters", "jest-config", "jest-runtime", "test-exclude"}
# R241 (istem 110 R0): css-what 6.x (yaması yalnız ESM-only 8.1.0) → yalnız react-native-svg'nin AYRI `react-native-svg/css` alt yolu
# R243 (Y740): domutils 3.x (yaması yalnız ESM-only 4.1.x) AYNI zincirin öteki yaprağı
CSSWHAT_ZINCIR = {"css-what": {"css-select"}, "domutils": {"css-select"}, "css-select": {"react-native-svg"}}
# R243 (Y740): parse5 7.x (yaması yalnız ESM-only 8.1.1) → yalnız jest-environment-jsdom'un jsdom'u
PARSE5_TUKETICI = {"jsdom", "@types/jsdom"}
# frontend/ui `npm_uygulanamaz`'ın TAM kümesi — yeni satır ancak erişilemezlik koşulu bu dosyaya yazılarak eklenir
UI_UYGULANAMAZ = {
    ("css-what", "GHSA-2xp8-p559-r942"),
    ("css-what", "GHSA-4x64-245j-54h4"),
    ("css-what", "GHSA-9j36-46c5-8qff"),
    ("domutils", "GHSA-42h4-gpjh-8xhf"),
    ("domutils", "GHSA-5pwf-qwq7-cwxj"),
    ("domutils", "GHSA-67qx-9g9r-35qr"),
    ("domutils", "GHSA-f3vc-4w2g-4762"),
    ("domutils", "GHSA-pvqx-4ghw-x6gp"),
    ("domutils", "GHSA-qx47-vpjg-465w"),
    ("parse5", "GHSA-wp8c-jm64-5g84"),
}
_SVG_CSS = re.compile(r"""['"]react-native-svg/css(?:/[^'"]*)?['"]""")


def _surum(s: str) -> tuple[int, ...]:
    return tuple(int(x) for x in re.findall(r"\d+", s.split("-")[0])[:3])


def _ornekler(kilit: dict, ad: str) -> list[tuple[str, dict]]:
    return [
        (yol, v)
        for yol, v in kilit["packages"].items()
        if yol == f"node_modules/{ad}" or yol.endswith(f"/node_modules/{ad}")
    ]


def _ebeveyn(yol: str) -> str | None:
    """`node_modules/@jest/reporters/node_modules/glob` → `@jest/reporters`; kökteki (teklenmiş) kopya → None."""
    parca = yol.split("node_modules/")
    return parca[-2].rstrip("/") if len(parca) > 2 else None


def _tuketiciler(kilit: dict, ad: str) -> set[str]:
    out = set()
    for yol, v in kilit["packages"].items():
        for alan in ("dependencies", "optionalDependencies", "peerDependencies"):
            if ad in (v.get(alan) or {}):
                out.add(yol.rsplit("node_modules/", 1)[-1] if yol else "(kök)")
    return out


def _tuketilen(kilit: dict) -> set[str]:
    """Kökün doğrudan istediği paketler (dependencies + devDependencies)."""
    kok = kilit["packages"][""]
    return {ad for alan in ("dependencies", "devDependencies") for ad in (kok.get(alan) or {})}


def semver_vite_hatalari(kilit: dict) -> list[str]:
    """R242 R3b: tavsiye aralıkları (npm audit `range`, 21-12) — iç içe kopyalar DAHİL."""
    h = []
    for yol, v in _ornekler(kilit, "semver"):
        s = _surum(v["version"])
        if (6,) <= s < (6, 3, 2) or (7,) <= s < (7, 8, 6):
            h.append(f"semver {v['version']} yamasız ({yol}) — GHSA-rfgr")
    for yol, v in _ornekler(kilit, "vite"):
        s = _surum(v["version"])
        if (4,) <= s < (6, 4, 6) or (8,) <= s < (8, 1, 7):
            h.append(f"vite {v['version']} yamasız ({yol}) — GHSA-p4f5")
    return h


def ui_yama_hatalari(kilit: dict) -> list[str]:
    h: list[str] = []
    for yol, v in _ornekler(kilit, "node-forge"):
        if _surum(v["version"]) < (1, 5, 0):
            h.append(f"node-forge {v['version']} < 1.5.0 ({yol}) — GHSA-2g46 / GHSA-w73w / GHSA-9qhm")
    for yol, v in _ornekler(kilit, "ws"):
        s = _surum(v["version"])
        if (s[0] == 7 and s < (7, 5, 15)) or (s[0] == 8 and s < (8, 23, 2)):
            h.append(f"ws {v['version']} yamasız ({yol}) — GHSA-37g9 / GHSA-rx28 / GHSA-w7p6")
    for yol, v in _ornekler(kilit, "js-yaml"):
        s = _surum(v["version"])
        if s < (3, 15, 3) or (4,) <= s < (4, 3, 3):
            h.append(f"js-yaml {v['version']} yamasız ({yol}) — GHSA-2xrw")
    for yol, v in _ornekler(kilit, "terser"):
        if (5,) <= _surum(v["version"]) < (5, 51, 3):
            h.append(f"terser {v['version']} < 5.51.3 ({yol}) — GHSA-6jpm")
    h += _minimatch_hatalari(kilit)
    for yol, v in _ornekler(kilit, "glob"):
        if _surum(v["version"]) >= (15, 0, 14):
            continue
        if not v.get("dev") or _ebeveyn(yol) not in GLOB_EBEVEYN:
            h.append(f"glob {v['version']} ({yol}) jest dışı / üretim ağacında — eski çizgi ürüne girmez")
    return h


def _minimatch_hatalari(kilit: dict) -> list[str]:
    h = []
    for yol, v in _ornekler(kilit, "minimatch"):
        s = _surum(v["version"])
        if s >= (7,) and s < (11, 0, 25):  # 3.x açık aralıkların DIŞINDA (>=7)
            h.append(f"minimatch {v['version']} ({yol}) — GHSA-c859 / GHSA-3924 / GHSA-g3hv / GHSA-p9q2")
    return h


def web_yama_hatalari(kilit: dict) -> list[str]:
    """`tar` ve onu getiren `@vercel/node` sitenin kilidinde HİÇ yok (geliştirme bağımlılığı olarak da)."""
    h = _minimatch_hatalari(kilit)
    h += [f"tar {v['version']} ({yol}) geri geldi" for yol, v in _ornekler(kilit, "tar")]
    if _ornekler(kilit, "@vercel/node") or "@vercel/node" in _tuketilen(kilit):
        h.append("@vercel/node geri geldi — türler frontend/web/api/_types/vercel.d.ts'te")
    return h


def ui_csswhat_hatalari(kilit: dict, kaynak: dict[str, str]) -> list[str]:
    """css-what / domutils / css-select YALNIZ react-native-svg zincirinde VE uygulama `react-native-svg/css` alt yolunu (SvgCss / SvgCssUri /
    inlineStyles — css-select'i yükleyen TEK giriş) hiç içe aktarmıyor; biri bozulursa css-what / domutils npm_uygulanamaz GEÇERSİZ."""
    h = []
    for ad, izinli in CSSWHAT_ZINCIR.items():
        fazla = _tuketiciler(kilit, ad) - izinli
        if fazla:
            h.append(f"{ad}'a zincir dışı tüketici {sorted(fazla)} — css-what / domutils npm_uygulanamaz GEÇERSİZ")
    for ad, metin in kaynak.items():
        if _SVG_CSS.search(metin):
            h.append(
                f"{ad}: react-native-svg/css içe aktarımı — css-what / domutils çalışma koduna girer, npm_uygulanamaz GEÇERSİZ"
            )
    return h


def ui_parse5_hatalari(kilit: dict) -> list[str]:
    """8.1.1 altı parse5 YALNIZ dev ve YALNIZ jsdom / @types/jsdom'da; biri bozulursa parse5 npm_uygulanamaz GEÇERSİZ."""
    h = [
        f"parse5 {v['version']} ({yol}) dev DEĞİL — npm_uygulanamaz GEÇERSİZ"
        for yol, v in _ornekler(kilit, "parse5")
        if _surum(v["version"]) < (8, 1, 1) and not v.get("dev")
    ]
    fazla = _tuketiciler(kilit, "parse5") - PARSE5_TUKETICI
    if fazla:
        h.append(f"parse5'a jsdom dışı tüketici {sorted(fazla)} — npm_uygulanamaz GEÇERSİZ")
    return h


def _ui_kaynaklari() -> dict[str, str]:
    ui = KOK / "frontend" / "ui"
    out = {}
    for alt in ("src", "app"):
        for p in (ui / alt).rglob("*"):
            if p.suffix in {".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"} and "node_modules" not in p.parts:
                out[p.relative_to(ui).as_posix()] = p.read_text(encoding="utf-8")
    for p in list(ui.glob("*.js")) + list(ui.glob("*.ts")) + list(ui.glob("*.tsx")):
        out[p.name] = p.read_text(encoding="utf-8")
    return out


_VERCEL_ICE = re.compile(r"""['"]@vercel/node(?:/[^'"]*)?['"]""")


def vercel_ice_aktarimlari(dosyalar: dict[str, str]) -> list[str]:
    """Site kaynağı `@vercel/node`'u tür olarak da anmaz (paket kurulu değil → tür denetimi ve Vercel derlemesi kırılırdı)."""
    return [ad for ad, metin in dosyalar.items() if _VERCEL_ICE.search(metin)]


def _web_kaynaklari() -> dict[str, str]:
    web = KOK / "frontend" / "web"
    out = {}
    for alt in ("api", "src", "scripts"):
        for p in (web / alt).rglob("*"):
            if p.suffix in {".ts", ".tsx", ".js", ".mjs", ".cjs", ".jsx"} and "node_modules" not in p.parts:
                out[p.relative_to(web).as_posix()] = p.read_text(encoding="utf-8")
    for p in web.glob("*.ts"):
        out[p.name] = p.read_text(encoding="utf-8")
    return out


def _oku(p: Path) -> dict:
    return json.loads(p.read_text(encoding="utf-8"))


# ---------------------------------------------------------------- gerçek depo


def test_KRITIK_apps_ui_kilidi_YAMALI_ve_glob_7_yalniz_jest_dev():
    assert ui_yama_hatalari(_oku(UI_KILIT)) == []


def test_KRITIK_apps_web_kilidinde_tar_ve_vercel_node_YOK():
    assert web_yama_hatalari(_oku(WEB_KILIT)) == []


@pytest.mark.parametrize(
    ("kilit_yolu", "aranan"),
    [
        (UI_KILIT, {"semver"}),
        (WEB_KILIT, {"semver", "vite"}),
        (DEMA_KILIT, {"vite"}),
    ],  # Y812: DEMA'dan React eklentisi (babel → semver) çıktı
)
def test_KRITIK_uc_kilitte_semver_ve_vite_YAMALI(kilit_yolu, aranan):
    kilit = _oku(kilit_yolu)
    assert all(_ornekler(kilit, ad) for ad in aranan), f"tarayıcı kör — {aranan} kilitte yok ({kilit_yolu})"
    assert semver_vite_hatalari(kilit) == []


def dusen_gecersiz_kilmalar(gecersiz: dict) -> list[str]:
    """S245: npm 10 kuralı ikinci okumada HAM aralıkla değil, değiştirilmiş sürümle eşler (`OverrideSet.getEdgeRule` → `edge.spec`; npm 11 düzeltti).
    Yeni sürüm anahtarın aralığında değilse kural düşer ve eski sürüm geri gelir: `glob@^10 → 15.0.14` GitHub'da (npm 10) yamasız glob 10.5.0 kurdu."""
    h = []
    for anahtar, deger in gecersiz.items():
        ad, _, aralik = anahtar.rpartition("@")
        if not ad:
            continue  # aralıksız anahtar her sürüme uyar
        m = re.fullmatch(r"(\^|>=)(\d+)", aralik)
        assert m, f"{anahtar}: bu biçim denetlenmiyor — kapıyı güncelleyin"
        if isinstance(deger, str):
            ana = _surum(deger)[0]
            if ana != int(m[2]) if m[1] == "^" else ana < int(m[2]):
                h.append(f"{anahtar} → {deger}")
    return h


@pytest.mark.parametrize("proje", ["ui", "web", "dema-simulator"])
def test_KRITIK_gecersiz_kilma_npm_10da_da_TUTAR(proje):
    paket = _oku(KOK / "frontend" / proje / "package.json")
    assert dusen_gecersiz_kilmalar(paket.get("overrides", {})) == []


def test_KARSIT_npm_10da_dusen_gecersiz_kilma_KIRMIZI():
    g = {
        "glob@^10": "15.0.14",
        "glob@>=10": "15.0.14",
        "cross-spawn@^7": "7.1.2",
        "@a/b": {"c": "1.0.0"},
        "d@^6": {"c": "1.0.0"},
        "e@>=16": "15.0.0",
    }
    assert dusen_gecersiz_kilmalar(g) == ["glob@^10 → 15.0.14", "e@>=16 → 15.0.0"]
    with pytest.raises(AssertionError, match="denetlenmiyor"):
        dusen_gecersiz_kilmalar({"glob@10.x": "10.5.0"})


def test_KRITIK_apps_ui_css_what_YALNIZ_react_native_svg_css_alt_yolunda_ve_ALT_YOL_ICE_AKTARILMAZ():
    kaynak = _ui_kaynaklari()
    assert sum("react-native-svg" in m for m in kaynak.values()) >= 1, "tarayıcı kör — frontend/ui kaynakları okunmadı"
    assert ui_csswhat_hatalari(_oku(UI_KILIT), kaynak) == []


def test_KRITIK_apps_ui_parse5_YALNIZ_dev_ve_YALNIZ_jsdom():
    kilit = _oku(UI_KILIT)
    assert _ornekler(kilit, "parse5") and _ornekler(kilit, "domutils"), "tarayıcı kör — parse5 / domutils kilitte yok"
    assert ui_parse5_hatalari(kilit) == []


def test_KRITIK_vercel_node_HIC_ice_aktarilmaz():
    kaynak = _web_kaynaklari()
    assert sum("./_types/vercel.js" in m for m in kaynak.values()) == 5, "tarayıcı kör — api/*.ts okunmadı"
    assert vercel_ice_aktarimlari(kaynak) == []


def test_KRITIK_npm_uygulanamaz_satirlari_KANITLI_ve_kilitle_TUTARLI():
    borc = _oku(BORC)
    uyg = borc["npm_uygulanamaz"]
    assert set(uyg) <= set(borc["npm"]), uyg.keys()
    assert "npm_uygulanamaz" in borc["aciklama"] and "ERİŞİLEMEZLİK" in borc["aciklama"]
    kilitler = {"frontend/ui": _oku(UI_KILIT), "frontend/web": _oku(WEB_KILIT)}
    for proje, satirlar in uyg.items():
        borc_kimlik = {(k["paket"], k["tavsiye"]) for k in borc["npm"][proje]}
        for k in satirlar:
            for alan in ("paket", "tavsiye", "surum", "ebeveynler", "gerekce", "kanit"):
                assert k.get(alan), (proje, k.get("tavsiye"), alan)
            assert re.fullmatch(r"GHSA-[0-9a-z]{4}-[0-9a-z]{4}-[0-9a-z]{4}", k["tavsiye"]), k["tavsiye"]
            assert "ERİŞİLEMEZ" in k["kanit"] and "UYUMSUZ" in k["kanit"], k["tavsiye"]
            assert (k["paket"], k["tavsiye"]) not in borc_kimlik, f"aynı tavsiye hem borçta hem uygulanamazda: {k}"
            surumler = {v["version"] for _, v in _ornekler(kilitler[proje], k["paket"])}
            assert k["surum"] in surumler, (
                f"{proje} {k['paket']} {k['surum']} kilitte yok ({surumler}) — satırı güncelleyin / silin"
            )
    ui = [(k["paket"], k["tavsiye"]) for k in uyg.get("frontend/ui", [])]
    assert len(ui) == len(set(ui)) and set(ui) <= UI_UYGULANAMAZ, sorted(set(ui) - UI_UYGULANAMAZ)
    assert "frontend/web" not in uyg, (
        "sitede gerekçeli satır kalmadı (Y797) — yeni satır ancak koşulu bu dosyaya yazılarak eklenir"
    )


# ---------------------------------------------------------------- karşıt (sahte EN ALT katta: kilit sözlüğü)


def _kilit(**paketler) -> dict:
    p = {"": {"devDependencies": {"vite": "^8"}}}
    p.update(paketler)
    return {"packages": p}


@pytest.mark.parametrize(
    ("yol", "kayit", "beklenen"),
    [
        ("node_modules/node-forge", {"version": "1.4.0"}, "node-forge 1.4.0"),
        ("node_modules/node-forge", {"version": "1.4.6"}, "node-forge 1.4.6"),
        ("node_modules/metro/node_modules/ws", {"version": "7.5.11"}, "ws 7.5.11"),
        ("node_modules/ws", {"version": "8.21.0"}, "ws 8.21.0"),
        ("node_modules/metro/node_modules/ws", {"version": "7.5.14"}, "ws 7.5.14"),
        ("node_modules/ws", {"version": "8.23.1"}, "ws 8.23.1"),
        ("node_modules/js-yaml", {"version": "4.3.2"}, "js-yaml 4.3.2"),
        ("node_modules/@istanbuljs/load-nyc-config/node_modules/js-yaml", {"version": "3.15.2"}, "js-yaml 3.15.2"),
        ("node_modules/terser", {"version": "5.48.0"}, "terser 5.48.0"),
        ("node_modules/minimatch", {"version": "10.2.6"}, "minimatch 10.2.6"),
        ("node_modules/glob/node_modules/minimatch", {"version": "11.0.9"}, "minimatch 11.0.9"),
        ("node_modules/glob", {"version": "7.2.3", "dev": True}, "jest dışı"),
        ("node_modules/jest-config/node_modules/glob", {"version": "7.2.3"}, "jest dışı"),
        ("node_modules/expo/node_modules/glob", {"version": "13.0.6", "dev": True}, "jest dışı"),
        ("node_modules/glob", {"version": "14.0.9"}, "glob 14.0.9"),
        ("node_modules/glob", {"version": "15.0.13"}, "glob 15.0.13"),
    ],
)
def test_KARSIT_ui_yamasiz_ya_da_kosul_disi_KIRMIZI(yol, kayit, beklenen):
    h = ui_yama_hatalari(_kilit(**{yol: kayit}))
    assert len(h) == 1 and beklenen in h[0], h


def test_KARSIT_ui_yamali_ve_kosul_ici_YESIL():
    k = _kilit(
        **{
            "node_modules/node-forge": {"version": "1.5.0"},
            "node_modules/ws": {"version": "8.23.2"},
            "node_modules/metro/node_modules/ws": {"version": "7.5.15"},
            "node_modules/js-yaml": {"version": "4.3.3"},
            "node_modules/@istanbuljs/load-nyc-config/node_modules/js-yaml": {"version": "3.15.3"},
            "node_modules/terser": {"version": "5.51.4"},
            "node_modules/minimatch": {"version": "11.0.31"},
            "node_modules/eslint/node_modules/minimatch": {"version": "3.1.5", "dev": True},
            "node_modules/glob": {"version": "15.0.14"},
            "node_modules/test-exclude/node_modules/glob": {"version": "7.2.3", "dev": True},
        }
    )
    assert ui_yama_hatalari(k) == []


@pytest.mark.parametrize(
    ("ad", "surum", "kirmizi"),
    [
        ("semver", "6.3.1", True),
        ("semver", "6.3.2", False),
        ("semver", "7.8.5", True),
        ("semver", "7.8.6", False),
        ("vite", "6.4.5", True),
        ("vite", "6.4.6", False),
        ("vite", "8.1.6", True),
        ("vite", "8.1.7", False),
    ],
)
def test_KARSIT_semver_vite_yama_siniri(ad, surum, kirmizi):
    """Kökteki ve İÇ İÇE kopya aynı kurala girer (10 iç içe semver kopyası gözden kaçmasın)."""
    for yol in (f"node_modules/{ad}", f"node_modules/@babel/core/node_modules/{ad}"):
        h = semver_vite_hatalari(_kilit(**{yol: {"version": surum}}))
        assert (len(h) == 1 and f"{ad} {surum}" in h[0]) if kirmizi else h == [], (yol, h)


def test_KARSIT_web_zincirsiz_YESIL():
    assert web_yama_hatalari(_kilit(**{"node_modules/minimatch": {"version": "11.0.25", "dev": True}})) == []


@pytest.mark.parametrize(
    ("ek", "beklenen"),
    [
        ({"node_modules/tar": {"version": "7.5.20", "dev": True}}, "tar 7.5.20"),
        ({"node_modules/x/node_modules/tar": {"version": "8.2.3"}}, "tar 8.2.3"),
        ({"node_modules/@vercel/node": {"version": "5.8.24", "dev": True}}, "@vercel/node geri geldi"),
        ({"": {"devDependencies": {"@vercel/node": "^5"}}}, "@vercel/node geri geldi"),
        ({"": {"dependencies": {"@vercel/node": "^5"}}}, "@vercel/node geri geldi"),
        ({"node_modules/minimatch": {"version": "10.1.1", "dev": True}}, "minimatch 10.1.1"),
        ({"node_modules/minimatch": {"version": "11.0.24", "dev": True}}, "minimatch 11.0.24"),
    ],
)
def test_KARSIT_web_kosul_bozulursa_KIRMIZI(ek, beklenen):
    h = web_yama_hatalari(_kilit(**ek))
    assert len(h) == 1 and beklenen in h[0], h


@pytest.mark.parametrize(
    ("metin", "kirmizi"),
    [
        ("import type { VercelRequest } from './_types/vercel.js'\n", False),
        ("import type { VercelRequest } from '@vercel/node'\n", True),
        ('const vn = require("@vercel/node")\n', True),
        ("// @vercel/node yorum\nconst a = 1\n", False),
    ],
)
def test_KARSIT_vercel_ice_aktarimi(metin, kirmizi):
    assert bool(vercel_ice_aktarimlari({"api/x.ts": metin})) is kirmizi


# ---------------------------------------------------------------- R241: css-what (frontend/ui)


def _ui_svg_zinciri(**ek) -> dict:
    return _kilit(
        **{
            "node_modules/css-what": {"version": "6.2.2"},
            "node_modules/domutils": {"version": "3.2.2"},
            "node_modules/css-select": {
                "version": "5.2.2",
                "dependencies": {"css-what": "^6.1.0", "domutils": "^3.0.1"},
            },
            "node_modules/react-native-svg": {"version": "15.15.4", "dependencies": {"css-select": "^5.1.0"}},
            **ek,
        }
    )


def test_KARSIT_css_what_zincir_ici_ve_ana_giris_YESIL():
    kaynak = {"src/x.tsx": 'import Svg, { Circle, Rect } from "react-native-svg";\n'}
    assert ui_csswhat_hatalari(_ui_svg_zinciri(), kaynak) == []


@pytest.mark.parametrize(
    ("ek", "kaynak", "beklenen"),
    [
        (
            {"node_modules/cheerio": {"version": "1.0.0", "dependencies": {"css-select": "^5"}}},
            {},
            "css-select'a zincir dışı",
        ),
        ({"node_modules/svgo": {"version": "3.0.0", "dependencies": {"css-what": "^6"}}}, {}, "css-what'a zincir dışı"),
        (
            {"node_modules/htmlparser2": {"version": "8.0.2", "dependencies": {"domutils": "^3"}}},
            {},
            "domutils'a zincir dışı",
        ),
        ({}, {"src/a.tsx": 'import { SvgCss } from "react-native-svg/css";'}, "react-native-svg/css içe aktarımı"),
        ({}, {"app/b.js": "const c = require('react-native-svg/css/index');"}, "react-native-svg/css içe aktarımı"),
    ],
)
def test_KARSIT_css_what_kosul_bozulursa_KIRMIZI(ek, kaynak, beklenen):
    h = ui_csswhat_hatalari(_ui_svg_zinciri(**ek), kaynak)
    assert len(h) == 1 and beklenen in h[0], h


# ---------------------------------------------------------------- R243: parse5 (frontend/ui)


def _ui_jsdom_zinciri(**ek) -> dict:
    return _kilit(
        **{
            "node_modules/parse5": {"version": "7.3.0", "dev": True},
            "node_modules/jsdom": {"version": "20.0.3", "dev": True, "dependencies": {"parse5": "^7.1.1"}},
            "node_modules/@types/jsdom": {"version": "20.0.1", "dev": True, "dependencies": {"parse5": "^7.0.0"}},
            **ek,
        }
    )


def test_KARSIT_parse5_yalniz_jsdom_dev_YESIL_ve_yamali_kopya_serbest():
    assert ui_parse5_hatalari(_ui_jsdom_zinciri()) == []
    assert ui_parse5_hatalari(_ui_jsdom_zinciri(**{"node_modules/x/node_modules/parse5": {"version": "8.1.1"}})) == []


@pytest.mark.parametrize(
    ("ek", "beklenen"),
    [
        ({"node_modules/parse5": {"version": "7.3.0"}}, "dev DEĞİL"),
        ({"node_modules/x/node_modules/parse5": {"version": "8.1.0"}}, "dev DEĞİL"),
        (
            {"node_modules/cheerio": {"version": "1.0.0", "dependencies": {"parse5": "^7"}}},
            "jsdom dışı tüketici ['cheerio']",
        ),
    ],
)
def test_KARSIT_parse5_kosul_bozulursa_KIRMIZI(ek, beklenen):
    h = ui_parse5_hatalari(_ui_jsdom_zinciri(**ek))
    assert len(h) == 1 and beklenen in h[0], h
