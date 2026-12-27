# -*- coding: utf-8 -*-
"""R243 R3 (istem 136M · Y750, 26-12) — pillow 12.3.0 CVE-2026-137940 `tools/ci/audit_borcu.json` → `pip.uygulanamaz`'da: KAPI.

22-12'de yayımlanan tavsiye (GHSA-rr9w-vmjp-9cg9) CI pip-audit'ini kırmızı yaptı (yayın ucu 5cc4f2de): `PIL.ImageMath` tam sayı bölme / mod
işleminde INT32_MIN / -1 süreci çökertir. Yamalı sürüm YOK (son etkilenen 13.0.0 = PyPI'daki son sürüm). Satır YALNIZ erişilemezlik koşulları
sürdükçe geçerli (YC1c filelock deseni); biri bozulursa KIRMIZI → satır artık "uygulanamaz" değildir:
  (1) ürün kodu (backend/server/src/pemf_backend, pemf_ai, ai, pemf_ai_service, moduller, pemf_gui) ImageMath / _imagingmath anmaz (içe aktarma, ad, metin);
  (2) Pillow'un KENDİ içinde ImageMath kullanan tek dosya GifImagePlugin; çağrıları yalnız max / convert / çarpma — bölme ve mod yok;
  (3) pillow sevk kilidinde, test bağımlılıklarında ve kurulu ortamda satırdaki sürümde (değişirse satır gözden geçirilir / silinir).
Pillow 12.3.0'ın öteki 42 kimliği AYRI satırdır (`bilinen_borc`, Python 3.11 kararı) ve bu kapıyla birleştirilmez.
Önce-KIRMIZI: 5cc4f2de'de satır yok → (A) kırmızı (CI pip-audit kırmızısının aynısı).
"""

from __future__ import annotations

import ast
import json
import re
import subprocess
from pathlib import Path

import PIL

from pemf_testkit import kok

KOK = kok()
BORC = KOK / "tools" / "ci" / "audit_borcu.json"
KILITLER = ("tools/build/myenv-requirements.txt", "requirements-test.txt", "requirements.txt")
URUN_KOKLERI = (
    "backend/server/src/pemf_backend",
    "backend/ai/src/pemf_ai",
    "backend/ai/src/pemf_ai_service",
    "backend/server/moduller",
)
KIMLIK, TAKMA_AD, SURUM = "CVE-2026-137940", "GHSA-rr9w-vmjp-9cg9", "12.3.0"
_ANMA = re.compile(r"ImageMath|_imagingmath")
IZINLI_PIL_KULLANICI = {"GifImagePlugin.py"}
IZINLI_ISLEV = {"max", "convert"}


def imagemath_anmalari(kaynaklar: dict[str, str]) -> list[str]:
    """{yol: metin} → ImageMath'i içe aktaran / adıyla ya da metin sabitiyle anan yerler (yorum sayılmaz). Ayrıştırılamayan dosya da bulgudur."""
    bulgu = []
    for yol, metin in sorted(kaynaklar.items()):
        try:
            agac = ast.parse(metin, filename=yol)
        except SyntaxError as e:
            bulgu.append(f"{yol}: ayrıştırılamadı ({e.msg}) — kapı kör")
            continue
        for d in ast.walk(agac):
            if isinstance(d, ast.alias):
                ad = d.name
            elif isinstance(d, ast.ImportFrom):
                ad = d.module or ""
            elif isinstance(d, ast.Name):
                ad = d.id
            elif isinstance(d, ast.Attribute):
                ad = d.attr
            elif isinstance(d, ast.Constant) and isinstance(d.value, str):
                ad = d.value
            else:
                continue
            if _ANMA.search(ad):
                bulgu.append(f"{yol}:{getattr(d, 'lineno', '?')} {ad[:60]}")
    return bulgu


def imagemath_cagrilari(metin: str) -> tuple[int, list[str]]:
    """→ (ImageMath çağrısı sayısı, izin dışı işlem / işlev). İzin LİSTESİ: yalnız `lambda_eval`, içinde yalnız çarpma + max / convert."""
    sayi, ihlal = 0, []
    for d in ast.walk(ast.parse(metin)):
        if not (isinstance(d, ast.Call) and isinstance(d.func, ast.Attribute)):
            continue
        if not (isinstance(d.func.value, ast.Name) and d.func.value.id == "ImageMath"):
            continue
        sayi += 1
        if d.func.attr != "lambda_eval":
            ihlal.append(f"{d.lineno}: ImageMath.{d.func.attr}")
        for ic in ast.walk(d):
            if isinstance(ic, ast.BinOp) and not isinstance(ic.op, ast.Mult):
                ihlal.append(f"{ic.lineno}: {type(ic.op).__name__}")
            elif isinstance(ic, ast.Call) and ic is not d:
                f = ic.func
                ad = f.slice.value if isinstance(f, ast.Subscript) and isinstance(f.slice, ast.Constant) else None
                if ad not in IZINLI_ISLEV:
                    ihlal.append(f"{ic.lineno}: çağrı {ast.dump(f)[:60]}")
    return sayi, ihlal


def _urun_kaynaklari() -> dict[str, str]:
    cikti = subprocess.run(
        ["git", "ls-files", "-z", "--", *URUN_KOKLERI], cwd=KOK, capture_output=True, check=True
    ).stdout.decode("utf-8")
    yollar = [
        y
        for y in cikti.split("\0")
        if y.endswith(".py") and "/tests/" not in f"/{y}" and not Path(y).name.startswith("test_")
    ]
    return {y: (KOK / y).read_text(encoding="utf-8", errors="replace") for y in yollar}


# ---------------------------------------------------------------- (A) satır


def test_KRITIK_pillow_uygulanamaz_satiri_TEK_KANITLI_ve_borctan_AYRI():
    pip = json.loads(BORC.read_text(encoding="utf-8"))["pip"]
    satirlar = [k for k in pip["uygulanamaz"] if k.get("paket") == "pillow"]
    assert [(k["kimlik"], k["takma_ad"], k["surum"]) for k in satirlar] == [(KIMLIK, TAKMA_AD, SURUM)], (
        "pillow uygulanamaz satırı yok ya da tek tavsiyeden fazlasını örtüyor (Y750: tek paket + tek tavsiye + sürüm)"
    )
    k = satirlar[0]
    assert k["yamali"] == [], "yamalı sürüm çıktıysa yükseltin ve satırı SİLİN"
    assert k["gerekce"] and "ERİŞİLEMEZ" in k["kanit"] and "YAMALI SÜRÜM YOK" in k["kanit"]
    assert Path(__file__).name in k["kanit"], "satır kapısını adıyla anmalı"
    borc = [s for s in pip["bilinen_borc"] if s["paket"] == "pillow"]
    assert len(borc) == 1 and not {KIMLIK, TAKMA_AD} & set(borc[0]["kimlikler"]), "aynı tavsiye hem borçta hem burada"


# ---------------------------------------------------------------- (B) sürüm


def test_KRITIK_pillow_surumu_DEGISIRSE_satir_gozden_gecirilir():
    surumler = {"kurulu": PIL.__version__}
    for yol in KILITLER:
        m = re.search(r"(?im)^pillow==([^\s;#]+)", (KOK / yol).read_text(encoding="utf-8"))
        surumler[yol] = m.group(1) if m else None
    assert set(surumler.values()) == {SURUM}, (
        f"pillow sürümü {SURUM} değil: {surumler} — {KIMLIK} satırını yeni sürümde yeniden değerlendirin (yamalıysa SİLİN)"
    )


# ---------------------------------------------------------------- (C) ürün kodu


def test_KRITIK_urun_kodu_ImageMath_KULLANMAZ():
    kaynak = _urun_kaynaklari()
    assert len(kaynak) > 150, f"tarayıcı kör — {len(kaynak)} ürün dosyası"
    assert any("PIL" in m for m in kaynak.values()), "ürün PIL kullanmıyor görünüyor — tarayıcı kör"
    bulgu = imagemath_anmalari(kaynak)
    assert bulgu == [], f"{KIMLIK} ERİŞİLEBİLİR olabilir — uygulanamaz satırı GEÇERSİZ:\n" + "\n".join(bulgu)


# ---------------------------------------------------------------- (D) Pillow'un kendi içi


def test_KRITIK_pillow_icinde_ImageMath_YALNIZ_gif_yolunda_ve_bolme_mod_YOK():
    dizin = Path(PIL.__file__).parent
    kaynak = {p.name: p.read_text(encoding="utf-8") for p in dizin.glob("*.py") if p.name != "ImageMath.py"}
    kullanan = {b.split(":", 1)[0] for b in imagemath_anmalari(kaynak)}
    assert kullanan == IZINLI_PIL_KULLANICI, f"Pillow içinde ImageMath kullanıcıları değişti: {sorted(kullanan)}"
    sayi, ihlal = imagemath_cagrilari(kaynak["GifImagePlugin.py"])
    assert sayi >= 1, "GIF yolunda ImageMath çağrısı görülmedi — tarayıcı kör"
    assert ihlal == [], f"GIF yolunda izin dışı ImageMath işlemi — {KIMLIK} erişilebilir olabilir: {ihlal}"


# ---------------------------------------------------------------- karşıt (sahte EN ALT katta: kaynak metni)


def test_karsit_anma_tarayicisi_YAKALAR_yorumu_GECIRIR():
    assert imagemath_anmalari({"a.py": "from PIL import Image\n# ImageMath kullanmıyoruz\n"}) == []
    kirli = {
        "b.py": "from PIL import ImageMath\n",
        "c.py": "import PIL.ImageMath\n",
        "d.py": "from PIL.ImageMath import lambda_eval\n",
        "e.py": "import PIL\nPIL.ImageMath.lambda_eval(None)\n",
        "f.py": "import importlib\nimportlib.import_module('PIL.ImageMath')\n",
        "g.py": "from PIL import _imagingmath\n",
        "h.py": "def f(:\n",
    }
    bulgu = imagemath_anmalari(kirli)
    for ad in kirli:
        assert any(b.startswith(f"{ad}:") for b in bulgu), (ad, bulgu)


def test_karsit_cagri_tarayicisi_bolme_modu_ve_bilinmeyeni_YAKALAR():
    temiz = "ImageMath.lambda_eval(lambda a: a['convert'](a['max'](a['r'], a['g']) * 255, '1'), r=r, g=g)\n"
    assert imagemath_cagrilari(temiz) == (1, [])
    for kirli in (
        "ImageMath.lambda_eval(lambda a: a['x'] / a['y'], x=x, y=y)\n",
        "ImageMath.lambda_eval(lambda a: a['x'] // a['y'], x=x, y=y)\n",
        "ImageMath.lambda_eval(lambda a: a['x'] % a['y'], x=x, y=y)\n",
        "ImageMath.unsafe_eval('a / b', a=x, b=y)\n",
        "ImageMath.lambda_eval(lambda a: a['float'](a['x']), x=x)\n",
        "ImageMath.lambda_eval(lambda a: bol(a['x'], a['y']), x=x, y=y)\n",
    ):
        sayi, ihlal = imagemath_cagrilari(kirli)
        assert sayi == 1 and ihlal, kirli
