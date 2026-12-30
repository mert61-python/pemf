# -*- coding: utf-8 -*-
"""R243 R3 (istem 136M · Y750, 26-12) — pillow 12.3.0 CVE-2026-137940 `tools/ci/audit_debt.json` → `pip.uygulanamaz`'da: KAPI.

22-12'de yayımlanan tavsiye (GHSA-rr9w-vmjp-9cg9) CI pip-audit'ini kırmızı yaptı (yayın ucu 5cc4f2de): `PIL.ImageMath` tam sayı bölme / mod
işleminde INT32_MIN / -1 süreci çökertir. Yamalı sürüm YOK (son etkilenen 13.0.0 = PyPI'daki son sürüm). Satır YALNIZ erişilemezlik koşulları
sürdükçe geçerli (YC1c filelock deseni); biri bozulursa KIRMIZI → satır artık "uygulanamaz" değildir:
  (1) ürün kodu (backend/server/src/pemf_backend, pemf_ai, ai, pemf_ai_service, moduller, pemf_gui) ImageMath / _imagingmath anmaz (içe aktarma, ad, metin);
  (2) Pillow'un KENDİ içinde ImageMath kullanan dosya YOK (13.0.0; 12.3.0'da GIF yazma yolu bölmesiz kullanıyordu);
  (2b) DS-15: exe ile sevk edilen ÖTEKİ dağıtımların (`package_path_base.json` dist-info'ları) hiçbiri ImageMath anmaz — bağımlılık katmanı
      yenilenince gelen paketin çağrısı da görülsün;
  (3) pillow sevk kilidinde, test bağımlılıklarında ve kurulu ortamda satırdaki sürümde (değişirse satır gözden geçirilir / silinir).
Pillow 12.3.0'ın öteki 42 kimliği 13.0.0 ile (Python 3.11 geçişi) kapandı; borç satırı kalmamalı.
Önce-KIRMIZI: 5cc4f2de'de satır yok → (A) kırmızı (CI pip-audit kırmızısının aynısı).
"""

from __future__ import annotations

import ast
import importlib.metadata as im
import json
import re
import subprocess
from pathlib import Path

import PIL

from pemf_testkit import kok

KOK = kok()
BORC = KOK / "tools" / "ci" / "audit_debt.json"
PAKET_YOL = KOK / "tools" / "ci" / "package_path_base.json"
KILITLER = (
    "tools/build/myenv-requirements.txt",
    "tools/python/pins/requirements-test.txt",
    "tools/python/pins/requirements.txt",
)
URUN_KOKLERI = (
    "backend/server/src/pemf_backend",
    "backend/ai/src/pemf_ai",
    "backend/ai/src/pemf_ai_service",
    "backend/server/modules",
)
KIMLIK, TAKMA_AD, SURUM = "CVE-2026-137940", "GHSA-rr9w-vmjp-9cg9", "13.0.0"
_ANMA = re.compile(r"ImageMath|_imagingmath")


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


def _ad(d: str) -> str:
    return re.sub(r"[-_.]+", "-", d).lower()


def sevk_dagitimlari() -> set[str]:
    metin = PAKET_YOL.read_text(encoding="utf-8")
    return {_ad(m) for m in re.findall(r'"PEMF_Backend/_internal/([^"/]+?)-\d[^"/-]*\.dist-info"', metin)}


def dagitim_anmalari(dagitimlar) -> tuple[dict[str, str], set[str]]:
    """DS-15: Pillow DIŞINDAKİ dağıtımların ImageMath geçen .py dosyaları ({dağıtım/yol: metin}) + taranan dağıtımların adları."""
    aday, taranan = {}, set()
    for d in dagitimlar:
        ad = _ad(d.metadata["Name"] or "")
        if not ad or ad == "pillow":
            continue
        taranan.add(ad)
        for f in d.files or []:
            p = Path(d.locate_file(f))
            if f.suffix == ".py" and p.is_file():
                b = p.read_bytes()
                if b"ImageMath" in b or b"_imagingmath" in b:
                    aday[f"{ad}/{f.as_posix()}"] = b.decode("utf-8", errors="replace")
    return aday, taranan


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
    assert borc == [], "pillow borç satırı 13.0.0 ile kapandı — geri gelmemeli"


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


def test_KRITIK_pillow_icinde_ImageMath_kullanan_YOK():
    dizin = Path(PIL.__file__).parent
    kaynak = {p.name: p.read_text(encoding="utf-8") for p in dizin.glob("*.py") if p.name != "ImageMath.py"}
    assert len(kaynak) > 60 and (dizin / "ImageMath.py").is_file(), f"tarayıcı kör — {len(kaynak)} dosya"
    kullanan = sorted({b.split(":", 1)[0] for b in imagemath_anmalari(kaynak)})
    assert kullanan == [], (
        f"Pillow içinde ImageMath kullanıcısı var — {KIMLIK} erişilebilirliğini yeniden değerlendirin: {kullanan}"
    )


# ---------------------------------------------------------------- (E) sevk edilen öteki dağıtımlar (DS-15)


def test_KRITIK_sevk_edilen_HICBIR_dagitim_ImageMath_KULLANMAZ():
    sevk = sevk_dagitimlari()
    aday, taranan = dagitim_anmalari(d for d in im.distributions() if _ad(d.metadata["Name"] or "") in sevk)
    eksik = sorted(sevk - taranan - {"pillow"})
    assert len(sevk) > 60 and not eksik, f"exe ile sevk edilen ama burada taranamayan dağıtım: {eksik} (kapı kör)"
    bulgu = imagemath_anmalari(aday)
    assert bulgu == [], f"{KIMLIK} ERİŞİLEBİLİR olabilir — uygulanamaz satırı GEÇERSİZ:\n" + "\n".join(bulgu)


def test_karsit_yeni_paketin_ImageMath_cagrisi_GORULUR(tmp_path):
    def _dagitim(ad: str, kod: str) -> None:
        (tmp_path / ad).mkdir()
        (tmp_path / ad / "m.py").write_text(kod, encoding="utf-8")
        bilgi = tmp_path / f"{ad}-1.0.dist-info"
        bilgi.mkdir()
        (bilgi / "METADATA").write_text(f"Metadata-Version: 2.1\nName: {ad}\nVersion: 1.0\n", encoding="utf-8")
        (bilgi / "RECORD").write_text(f"{ad}/m.py,,\n{ad}/yok.py,,\n{ad}/veri.txt,,\n", encoding="utf-8")

    _dagitim("Yeni_Paket", "from PIL import ImageMath\nImageMath.lambda_eval(lambda a: a['x'] // a['y'], x=1, y=2)\n")
    _dagitim("temiz", "# ImageMath kullanmıyoruz\n")
    _dagitim("pillow", "from . import ImageMath\n")
    aday, taranan = dagitim_anmalari(im.distributions(path=[str(tmp_path)]))
    assert taranan == {"yeni-paket", "temiz"}, "pillow'un kendisi (D)'de ölçülür"
    assert {b.split(":", 1)[0] for b in imagemath_anmalari(aday)} == {"yeni-paket/Yeni_Paket/m.py"}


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
