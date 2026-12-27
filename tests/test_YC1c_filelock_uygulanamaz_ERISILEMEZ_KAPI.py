# -*- coding: utf-8 -*-
"""YC1c (istem 77 · Y442, 06-12) — filelock 3.29.0'ın 27 YENİ tavsiyesi `tools/ci/audit_borcu.json` → `pip.uygulanamaz`'da: KAPI.

05-12'de yayımlanan 27 filelock tavsiyesi CI pip-audit'ini kırmızı yaptı (yayın ucu 39022955). Yamaları filelock 4.2.12 / 4.3.0'da; 4.1.1 ve
sonrası `Requires-Python >=3.11`, ürünün yorumlayıcısı CPython 3.10 → YAMALI SÜRÜM UYUMSUZ. Satırlar YALNIZ erişilemezlik koşulları
sürdükçe geçerli (YC1b `npm_uygulanamaz` deseni); bu kapı koşulları denetler, biri bozulursa KIRMIZI → satır artık "uygulanamaz" değildir:
  (1) ürün kodu (backend/server/src/pemf_backend, pemf_ai, ai, pemf_ai_service, moduller, pemf_gui) filelock / huggingface_hub / torch Inductor / torch.hub /
      cpp_extension içe aktarmaz, hf_hub_download / snapshot_download / torch.compile çağırmaz; timm.create_model hep `pretrained=False`;
  (2) sevk ağacındaki (tools/ci/paket_yol_tabani.json dist-info'ları) dağıtımlardan filelock'u içe aktaran YALNIZ huggingface_hub
      `utils/_fixes.py` (kilit nesnesi yalnız indirme yolunda) ve torch `_inductor/codecache.py` (işlev içinde, yalnız torch.compile);
  (3) yorumlayıcı < 3.11 ve sevk kilidinde filelock satırdaki sürümde (yükseltilebilir olunca satırlar silinir).
Önce-KIRMIZI: 39022955'te `pip.uygulanamaz` boş → (A) kırmızı (CI pip-audit kırmızısının aynısı).
"""

from __future__ import annotations

import ast
import importlib.metadata as im
import json
import re
import subprocess
import sys
from pathlib import Path

from pemf_testkit import kok

KOK = kok()
BORC = KOK / "tools" / "ci" / "audit_borcu.json"
SEVK_KILIDI = KOK / "tools" / "build" / "myenv-requirements.txt"
PAKET_YOL = KOK / "tools" / "ci" / "paket_yol_tabani.json"
URUN_KOKLERI = (
    "backend/server/src/pemf_backend",
    "backend/ai/src/pemf_ai",
    "backend/ai/src/pemf_ai_service",
    "backend/server/moduller",
)
YENI_27 = frozenset(
    f"CVE-2026-{n}"
    for n in (
        144333,
        144334,
        144335,
        144336,
        144338,
        144339,
        144340,
        144342,
        144352,
        144353,
        144381,
        144382,
        144383,
        144384,
        144385,
        144386,
        144387,
        144388,
        144389,
        144391,
        144392,
        144393,
        144394,
        144395,
        144403,
        144404,
        144405,
    )
)
IZINLI_KULLANICI = frozenset(
    {("huggingface_hub", "huggingface_hub/utils/_fixes.py"), ("torch", "torch/_inductor/codecache.py")}
)
YASAK_MODUL = ("filelock", "huggingface_hub", "torch._inductor", "torch.utils.cpp_extension", "torch.hub")
YASAK_CAGRI = frozenset({"hf_hub_download", "snapshot_download", "load_inline"})
_FILELOCK_ICE = re.compile(rb"^[ \t]*(?:import[ \t]+filelock\b|from[ \t]+filelock\b)", re.M)


def _ad(d: str) -> str:
    return re.sub(r"[-_.]+", "-", d).lower()


def _nokta(dugum: ast.AST) -> str:
    parca = []
    while isinstance(dugum, ast.Attribute):
        parca.append(dugum.attr)
        dugum = dugum.value
    if isinstance(dugum, ast.Name):
        parca.append(dugum.id)
    return ".".join(reversed(parca))


def _yasak_modul(m: str) -> bool:
    return any(m == y or m.startswith(y + ".") for y in YASAK_MODUL)


def urun_ihlalleri(kaynaklar: dict[str, str]) -> tuple[list[str], int]:
    """→ (ihlaller, görülen timm.create_model sayısı). Ayrıştırılamayan dosya da ihlal (kapı kör kalmasın)."""
    ihlal, timm = [], 0
    for yol, metin in sorted(kaynaklar.items()):
        try:
            agac = ast.parse(metin, filename=yol)
        except SyntaxError as e:
            ihlal.append(f"{yol}: ayrıştırılamadı ({e.msg}) — kapı kör")
            continue
        for d in ast.walk(agac):
            if isinstance(d, ast.Import):
                ihlal += [f"{yol}:{d.lineno} import {a.name}" for a in d.names if _yasak_modul(a.name)]
            elif isinstance(d, ast.ImportFrom) and d.module and d.level == 0:
                if _yasak_modul(d.module) or any(_yasak_modul(f"{d.module}.{a.name}") for a in d.names):
                    ihlal.append(f"{yol}:{d.lineno} from {d.module} import …")
            elif isinstance(d, ast.Call):
                ad = _nokta(d.func)
                son = ad.rsplit(".", 1)[-1]
                if son in YASAK_CAGRI or ad in ("torch.compile", "torch.hub.load") or ad.startswith("torch.hub."):
                    ihlal.append(f"{yol}:{d.lineno} {ad}(…)")
                elif ad.endswith("create_model") and ad.split(".")[0] == "timm":
                    timm += 1
                    pre = [k for k in d.keywords if k.arg == "pretrained"]
                    if not (pre and isinstance(pre[0].value, ast.Constant) and pre[0].value.value is False):
                        ihlal.append(
                            f"{yol}:{d.lineno} {ad}(…) pretrained=False DEĞİL (huggingface_hub indirmesi → FileLock)"
                        )
    return ihlal, timm


def urun_kaynaklari() -> dict[str, str]:
    cikti = subprocess.run(
        ["git", "ls-files", "-z", "--", *URUN_KOKLERI], cwd=KOK, capture_output=True, check=True
    ).stdout.decode("utf-8")
    yollar = [
        y
        for y in cikti.split("\0")
        if y.endswith(".py") and "/tests/" not in f"/{y}" and not Path(y).name.startswith("test_")
    ]
    return {y: (KOK / y).read_text(encoding="utf-8", errors="replace") for y in yollar}


def sevk_dagitimlari() -> set[str]:
    metin = PAKET_YOL.read_text(encoding="utf-8")
    return {_ad(m) for m in re.findall(r'"PEMF_Backend/_internal/([^"/]+?)-\d[^"/-]*\.dist-info"', metin)}


def filelock_ice_aktaranlar(dosyalar: dict[tuple[str, str], bytes]) -> set[tuple[str, str]]:
    """{(dağıtım, göreli yol): içerik} → filelock'u içe aktaran (dağıtım, yol) kümesi (filelock'un kendisi hariç)."""
    return {(d, y) for (d, y), b in dosyalar.items() if _ad(d) != "filelock" and _FILELOCK_ICE.search(b)}


def _kurulu_sevk_dosyalari(sevk: set[str]) -> tuple[dict[tuple[str, str], bytes], set[str]]:
    kurulu = {_ad(d.metadata["Name"]): d for d in im.distributions() if d.metadata["Name"]}
    dosyalar, taranan = {}, set()
    for ad in sorted(sevk & set(kurulu)):
        d = kurulu[ad]
        taranan.add(ad)
        for f in d.files or []:
            if f.suffix == ".py":
                p = Path(d.locate_file(f))
                if p.is_file():
                    b = p.read_bytes()
                    if b"filelock" in b:
                        dosyalar[(d.metadata["Name"].replace("-", "_").lower(), f.as_posix())] = b
    return dosyalar, taranan


def _borc() -> dict:
    return json.loads(BORC.read_text(encoding="utf-8"))


# ---------------------------------------------------------------- (A) satırlar


def test_KRITIK_filelock_uygulanamaz_satirlari_KANITLI_ve_kilitle_TUTARLI():
    borc = _borc()
    fl = [k for k in borc["pip"]["uygulanamaz"] if k.get("paket") == "filelock"]
    assert {k["kimlik"] for k in fl} == YENI_27, "filelock uygulanamaz kümesi 27 YC1c tavsiyesi değil"
    assert len(fl) == len(YENI_27), "yinelenen satır"
    kilit = re.search(r"(?im)^filelock==([^\s;#]+)", SEVK_KILIDI.read_text(encoding="utf-8"))
    assert kilit, "sevk kilidinde filelock yok — satırları silin"
    borc_kim = {k for s in borc["pip"]["bilinen_borc"] for k in s["kimlikler"]}
    for k in fl:
        for alan in ("kimlik", "takma_ad", "paket", "surum", "yamali", "gerekce", "kanit"):
            assert k.get(alan), (k.get("kimlik"), alan)
        assert re.fullmatch(r"GHSA-[0-9a-z]{4}-[0-9a-z]{4}-[0-9a-z]{4}", k["takma_ad"]), k["takma_ad"]
        assert "ERİŞİLEMEZ" in k["kanit"] and "UYUMSUZ" in k["kanit"], k["kimlik"]
        assert k["surum"] == kilit.group(1), (
            f"{k['kimlik']} sürümü {k['surum']} ≠ kilit {kilit.group(1)} — satırı güncelleyin / silin"
        )
        assert k["kimlik"] not in borc_kim, f"aynı tavsiye hem borçta hem uygulanamazda: {k['kimlik']}"
        assert all(tuple(int(x) for x in y.split(".")[:2]) >= (4, 2) for y in k["yamali"]), (k["kimlik"], k["yamali"])


# ---------------------------------------------------------------- (B) yamalı sürüm uyumsuzluğu sürüyor mu


def test_KRITIK_yamali_surum_UYUMSUZ_kosulu_yorumlayici_3_10():
    assert sys.version_info < (3, 11), (
        "yorumlayıcı ≥ 3.11 — filelock 4.3.0+ artık kurulabilir: yükseltin ve filelock `pip.uygulanamaz` satırlarını SİLİN"
    )


# ---------------------------------------------------------------- (C) ürün kodu


def test_KRITIK_urun_kodu_filelock_yollarini_CAGIRMAZ():
    kaynak = urun_kaynaklari()
    assert len(kaynak) > 150, f"tarayıcı kör — {len(kaynak)} ürün dosyası"
    assert any(y.startswith("backend/server/src/pemf_backend/") for y in kaynak) and any(
        y.startswith("backend/ai/src/pemf_ai/") for y in kaynak
    )
    ihlal, timm = urun_ihlalleri(kaynak)
    assert ihlal == [], "filelock tavsiyeleri ERİŞİLEBİLİR oldu — uygulanamaz satırları GEÇERSİZ:\n" + "\n".join(ihlal)
    assert timm >= 2, f"timm.create_model çağrıları görülmedi ({timm}) — tarayıcı kör"


# ---------------------------------------------------------------- (D) sevk bağımlılıkları


def test_KRITIK_sevk_bagimliliklarinda_filelock_kullanan_YALNIZ_hub_ve_inductor():
    sevk = sevk_dagitimlari()
    assert {"filelock", "huggingface-hub", "torch", "timm"} <= sevk, (
        "paket yol tabanında beklenen dist-info'lar yok — kapı kör"
    )
    dosyalar, taranan = _kurulu_sevk_dosyalari(sevk)
    assert {"huggingface-hub", "torch", "filelock"} <= taranan, (
        f"sevk dağıtımları bu ortamda kurulu değil: {sorted(taranan)[:10]}"
    )
    bulunan = filelock_ice_aktaranlar(dosyalar)
    fazla = bulunan - IZINLI_KULLANICI
    assert not fazla, (
        f"sevk ağacında filelock'un YENİ kullanıcısı {sorted(fazla)} — erişilebilirliği yeniden değerlendirin"
    )
    kod = dosyalar.get(("torch", "torch/_inductor/codecache.py"), b"")
    assert kod and not re.search(rb"^(?:import|from)[ \t]+filelock", kod, re.M), (
        "torch Inductor filelock'u modül düzeyinde içe aktarıyor"
    )


# ---------------------------------------------------------------- karşıt (sahte EN ALT katta: kaynak / dosya sözlüğü)


def test_karsit_urun_tarayicisi_yasak_yollari_YAKALAR_temizi_GECIRIR():
    temiz = {
        "a.py": "import timm\nm = timm.create_model('r', pretrained=False, num_classes=0)\n# torch.compile artefakti — yorum\n",
        "b.py": '"""huggingface_hub bağımlılığı YOKTUR."""\nimport torch\nx = torch.load("m.pt")\n',
    }
    assert urun_ihlalleri(temiz) == ([], 1)
    kirli = {
        "c.py": "from huggingface_hub import hf_hub_download\n",
        "d.py": "import filelock\n",
        "e.py": "import timm\ntimm.create_model('r', pretrained=True)\n",
        "f.py": "import timm\ntimm.create_model('r')\n",
        "g.py": "import torch\nm = torch.compile(m)\n",
        "h.py": "import torch\ntorch.hub.load('a', 'b')\n",
        "i.py": "from torch.utils import cpp_extension\n",
        "j.py": "from torch._inductor import codecache\n",
        "k.py": "def f(:\n",
        "l.py": "import huggingface_hub as h\nh.snapshot_download('x')\n",
    }
    ihlal, _ = urun_ihlalleri(kirli)
    for ad in kirli:
        assert any(i.startswith(f"{ad}:") for i in ihlal), (ad, ihlal)


def test_karsit_bagimlilik_tarayicisi_YENI_kullaniciyi_YAKALAR():
    dosyalar = {
        ("huggingface_hub", "huggingface_hub/utils/_fixes.py"): b"from filelock import BaseFileLock, FileLock\n",
        ("torch", "torch/_inductor/codecache.py"): b"def f():\n    from filelock import FileLock\n",
        ("filelock", "filelock/__init__.py"): b"from filelock._api import x\n",
        ("ornek", "ornek/yorum.py"): b"# filelock kullanmiyoruz\n",
    }
    assert filelock_ice_aktaranlar(dosyalar) == IZINLI_KULLANICI
    dosyalar[("yeni_paket", "yeni_paket/kilit.py")] = b"import filelock\n"
    assert ("yeni_paket", "yeni_paket/kilit.py") in filelock_ice_aktaranlar(dosyalar) - IZINLI_KULLANICI
