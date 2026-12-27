# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""INC-A-51 (1) (Y693 · erken inceleme E:G5b-5c BI-2) — jest kapıları frontend/ui DIŞINDAKİ depo dosyalarını da okuyor; frontend-ci yol süzgeci görmüyordu.

Örnek: INC-E-34 / INC-E-38 kapıları (`i18n/__tests__/ayarlarYolu.ts`) sunucu kataloğunu (`backend/server/src/pemf_backend/i18n`), site kataloğunu (`frontend/web/src/i18n`)
ve destek belgelerini (`docs/RUNBOOK.md`, `backend/server/moduller/README.md`) okur; K-2 / kritik anahtar kapıları kök `i18n/` ve `tools/i18n/` okur. Bu dosyaları
YALNIZ değiştiren commit frontend-ci'yi tetiklemiyordu ve `tools/ci/ci_durum.py alan_degisti()` yalnız sözleşmedeki `yollar`a baktığı için yayın CI
kapısı eski yeşili geçerli sayıyordu → uçta jest kırmızıyken "yeşil". GI3 kapısı (`test_GI3_GBC3_…`) yalnız iş adımlarını ve jest.config.js'i görür.
KAPI: jest test / yardımcı dosyalarının (yorumlar atılmış KOD içinde, dosya okuyan dosyalarda) andığı her depo yolu frontend.yml push + pull_request
`paths` süzgecinde VE `tools/ci/ci_sozlesmesi.json` frontend `yollar` listesinde kapsanır; üç liste aynı.
"""

from __future__ import annotations

import json
import posixpath
import re

from pemf_testkit import kok

KOK = kok()
UI_SRC = KOK / "frontend" / "ui" / "src"
IS_AKISI = KOK / ".github" / "workflows" / "frontend.yml"
SOZLESME = KOK / "tools" / "ci" / "ci_sozlesmesi.json"

_YORUM = re.compile(r"/\*.*?\*/|//[^\n]*", re.S)
_OKUR = re.compile(r"readFileSync|readdirSync|existsSync")
_DEPO_YOLU = re.compile(
    r"""["'`]((?:\.\./)*(?:backend/server/src/pemf_backend|frontend/web|backend/server/moduller|docs|tools|tests|launcher|backend/ai|firmware)(?:/[^"'`\s]*)?)["'`]"""
)
#: INC-A-63 (TD-11): dosyanın KENDİ klasörüne göreli yol (`require("../../../../../backend/server/src/pemf_backend/i18n/tr.json")` — `readFileSync` de yok).
_GORELI_YOL = re.compile(r"""["'`]((?:\.\./)+[^"'`\s]+)["'`]""")


def _paths(anahtar: str) -> list[str]:
    metin = IS_AKISI.read_text(encoding="utf-8")
    blok = metin.split(f"\n  {anahtar}:", 1)[1]
    m = re.search(r"paths:\s*\[(.*?)\]", blok, re.S)
    assert m, f"frontend.yml {anahtar}: paths süzgeci bulunamadı"
    return re.findall(r'"([^"]+)"', m.group(1))


def _sozlesme_yollari() -> list[str]:
    d = json.loads(SOZLESME.read_text(encoding="utf-8"))
    return next(i for i in d["kosulluysa_gerekli"] if i["dosya"] == "frontend.yml")["yollar"]


def _kapsar(desen: str, yol: str) -> bool:
    if desen.endswith("/**"):
        on = desen[:-3]
        return yol == on or yol.startswith(on + "/")
    return yol == desen


def jest_okudugu_depo_yollari(kaynaklar: dict[str, str]) -> dict[str, set[str]]:
    """`{göreli dosya: kaynak}` → `{depo yolu: {okuyan dosyalar}}` (yorumlar atılır; depo köküne göre yazılan yol yalnız dosya okuyan
    dosyalarda, dosyanın kendi klasörüne göreli yol — `require` / `import` / `path.resolve(__dirname, …)` — her dosyada)."""
    sonuc: dict[str, set[str]] = {}
    for ad, kaynak in kaynaklar.items():
        kod = _YORUM.sub("", kaynak)
        for m in _GORELI_YOL.finditer(kod):  # "." = yalnız depo kökü (asıl yollar aşağıdaki desenle bulunur)
            yol = posixpath.normpath(posixpath.join(posixpath.dirname(ad), m.group(1)))
            if ad.startswith("frontend/ui/") and not yol.startswith(("frontend/ui/", "../")) and yol != ".":
                sonuc.setdefault(yol, set()).add(ad)
        if not _OKUR.search(kaynak):
            continue
        for m in _DEPO_YOLU.finditer(kod):
            yol = re.sub(r"^(?:\.\./)+", "", m.group(1)).rstrip("/")
            sonuc.setdefault(yol, set()).add(ad)
    return sonuc


def _jest_kaynaklari() -> dict[str, str]:
    return {
        p.relative_to(KOK).as_posix(): p.read_text(encoding="utf-8")
        for p in UI_SRC.rglob("*")
        if p.suffix in (".ts", ".tsx", ".js") and "__tests__" in p.parts
    }


def test_tarayici_kendi_ornekleri():
    ornek = {
        "a.test.ts": 'const K = path.join(KOK, "backend/server/src/pemf_backend/i18n", "tr.json"); fs.readFileSync(K);',
        "b.test.ts": '// "docs/YORUMDA.md" sayılmaz\nfs.readFileSync(path.resolve(__dirname, "../../../../../tools/i18n/x.cjs"));',
        "c.test.ts": 'expect("docs/OKUMAYAN.md").toBeTruthy();',
    }
    assert jest_okudugu_depo_yollari(ornek) == {
        "backend/server/src/pemf_backend/i18n": {"a.test.ts"},
        "tools/i18n/x.cjs": {"b.test.ts"},
    }
    # INC-A-63 (TD-11): klasöre göreli `require` / `import` / `path.resolve` — `readFileSync` olmasa da.
    d = "frontend/ui/src/hooks/__tests__/"
    goreli = {
        d
        + "e.test.ts": 'const k = require("../../../../../backend/server/src/pemf_backend/config/x.json"); jest.mock("../../services/apiClient");',
        d + "f.test.ts": 'import kritik from "../../../../../tools/i18n/kritik-anahtarlar.json";',
    }
    assert jest_okudugu_depo_yollari(goreli) == {
        "backend/server/src/pemf_backend/config/x.json": {d + "e.test.ts"},
        "tools/i18n/kritik-anahtarlar.json": {d + "f.test.ts"},
    }
    assert (
        _kapsar("tools/i18n/**", "tools/i18n")
        and _kapsar("tools/i18n/**", "tools/i18n/kapsam.json")
        and not _kapsar("tools/i18n/**", "tools/i18nx")
    )
    assert _kapsar("docs/RUNBOOK.md", "docs/RUNBOOK.md") and not _kapsar("docs/RUNBOOK.md", "docs")


def test_push_pr_ve_sozlesme_ayni_liste():
    assert _paths("push") == _paths("pull_request") == _sozlesme_yollari()


def test_KRITIK_jest_okudugu_depo_dosyalari_suzgecte():
    desenler = _paths("push")
    eksik = {
        yol: sorted(okuyan)
        for yol, okuyan in jest_okudugu_depo_yollari(_jest_kaynaklari()).items()
        if not any(_kapsar(d, yol) for d in desenler)
    }
    assert eksik == {}, f"frontend.yml paths + ci_sozlesmesi yollar bu depo yollarını kapsamıyor (jest okuyor): {eksik}"


def test_INC_A51_yollari_acikca_listede():
    # E:G5b-5c kapıları (ayarlarYolu.ts) bu dal ucunda henüz yoksa da süzgeç onları kapsar — birleşince sessiz açık kalmaz.
    yollar = set(_sozlesme_yollari())
    for y in (
        "backend/server/src/pemf_backend/i18n/**",
        "frontend/web/src/i18n/**",
        "docs/RUNBOOK.md",
        "backend/server/moduller/README.md",
        "tools/i18n/**",
    ):
        assert y in yollar, y
