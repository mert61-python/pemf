# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""XAI VENDORING SERTLEŞTİRMESİ — Faz 1.1 (docs/xai-integration-plan.md, 2026-08-26).

ÖLÇÜLEN DURUM: `inference (1)` teslimatındaki xai_utils/xai_tabular paketleri "CLI-script"
kalitesinde: (a) overlay.heatmap_to_rgb matplotlib'in 3.11'de KALDIRILACAK `cm.get_cmap`'ini
kullanıyor (3.10.9'da deprecation ölçüldü); (b) report_html hasta adı/etiket/serbest metni
HİÇ escape etmeden HTML'e basıyor (PII/XSS) ve embed boyut tavanı yok; (c) EM sensitivity/SHAP
tek-örnekte (N=1) DEJENERE — std ve background verilen X'ten türetildiği için canlı seans
açıklaması sessizce "her şey 0" olur; (d) kernel-SHAP koalisyon örneklemesi seed'siz →
aynı girdiye farklı açıklama (klinik tekrarlanabilirlik yok).

DÜZELTME (backend/ai/src/pemf_ai/xai_utils + backend/ai/src/pemf_ai/xai_tabular vendored kopyasında):
  - colormaps[] API'si; report_html html.escape + max_embed_bytes tavanı;
  - sensitivity_analysis(ref_std=), shap_kernel_em(background=), run_em_xai(ref_stats=)
    + N=1 ve referans YOKSA açık ValueError (sessiz-sıfır yerine);
  - kernel-SHAP çağrıları np.random state save/seed(0)/restore ile deterministik.
"""

from __future__ import annotations

import re
import warnings
from pathlib import Path

import numpy as np
import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok

KOK = kok()


def _kucuk_png(tmp_path: Path, ad: str) -> Path:
    import cv2

    p = tmp_path / ad
    img = np.zeros((8, 8, 3), dtype=np.uint8)
    img[:4, :4] = 255
    p.write_bytes(cv2.imencode(".png", img)[1])  # `imwrite` Türkçe harfli klasöre sessizce yazmaz
    return p


# ── (a) matplotlib gelecek-koruması ───────────────────────────────────────────
def test_KRITIK_heatmap_to_rgb_deprecation_URETMEZ():
    """3.11'de kaldırılacak cm.get_cmap kullanılmamalı — deprecation'ı hataya çevirip çağır."""
    import matplotlib
    from pemf_ai.xai_utils.overlay import heatmap_to_rgb

    hm = np.linspace(0, 1, 64, dtype=np.float32).reshape(8, 8)
    with warnings.catch_warnings():
        warnings.simplefilter("error", matplotlib.MatplotlibDeprecationWarning)
        rgb = heatmap_to_rgb(hm)
    assert rgb.shape == (8, 8, 3) and rgb.dtype == np.uint8
    assert rgb.max() > rgb.min(), "colormap düz çıktı — dönüşüm bozuk"


# ── (b) report_html: PII/XSS escape + boyut tavanı ────────────────────────────
def test_KRITIK_report_html_kullanici_metnini_ESCAPE_eder(tmp_path):
    from pemf_ai.xai_utils.report_html import build_report

    kotu = "<script>alert('pii')</script>"
    img = _kucuk_png(tmp_path, "in.png")
    cam = _kucuk_png(tmp_path, "cam.png")
    out = build_report(
        tmp_path / "r.html",
        title=f"Hasta {kotu}",
        input_image=img,
        prediction={"top_1_class": kotu, "top_1_prob": 0.9, "top_k": [{"class": kotu, "prob": 0.9}]},
        cam_images={f"CAM {kotu}": cam},
        extra_info={"not": kotu},
    )
    html = Path(out).read_text(encoding="utf-8")
    assert "<script>" not in html, "kullanıcı metni escape edilmeden HTML'e basıldı (PII/XSS)"
    assert "&lt;script&gt;" in html, "escape edilmiş içerik raporda görünmüyor"


def test_KARSIT_KANIT_report_html_boyut_tavani(tmp_path):
    """Dev gömme şişmesine açık uç bırakma: tavan aşılırsa AÇIK hata (sessiz dev blob değil)."""
    from pemf_ai.xai_utils.report_html import build_report

    img = _kucuk_png(tmp_path, "in.png")
    with pytest.raises(ValueError):
        build_report(
            tmp_path / "r.html",
            title="t",
            input_image=img,
            prediction={"top_1_class": "a", "top_1_prob": 1.0},
            cam_images={"c": img},
            max_embed_bytes=10,  # kasıtlı küçük tavan
        )


# ── (e') torch'suz ortam dayanikliligi ───────────────────────────────────────
def test_KRITIK_xai_utils_TORCHSUZ_ortamda_import_edilir():
    """CI dersi (koşu 32948xxx): grad_cam.py torch'u modül-seviyesinde ister; koşulsuz paket
    import'u torch'suz ortamda (CI test seti, ağır-AI'sız kurulum) overlay/report_html'i DE
    kilitliyordu. Torch'u BLOKLAYAN alt-süreçte paket import edilmeli, overlay çalışmalı."""
    import subprocess
    import sys

    kod = (
        "import sys\n"
        "class _Blok:\n"
        "    def find_module(self, name, path=None):\n"
        "        if name == 'torch' or name.startswith('torch.'):\n"
        "            return self\n"
        "    def load_module(self, name):\n"
        "        raise ImportError('torch BLOKLANDI (test)')\n"
        "sys.meta_path.insert(0, _Blok())\n"
        f"sys.path.insert(0, {str(KOK / 'backend' / 'ai' / 'src')!r})\n"
        "import pemf_ai.xai_utils as xu\n"
        "assert xu.TORCH_XAI_AVAILABLE is False, 'bayrak torch-yok durumunu soylemiyor'\n"
        "assert xu.GradCAMExplainer is None\n"
        "import numpy as np\n"
        "rgb = xu.heatmap_to_rgb(np.linspace(0, 1, 16).reshape(4, 4))\n"
        "assert rgb.shape == (4, 4, 3)\n"
        "print('TORCHSUZ-OK')\n"
    )
    r = subprocess.run(
        [sys.executable, "-c", kod], capture_output=True, text=True, timeout=120, encoding="utf-8", errors="replace"
    )
    assert r.returncode == 0 and "TORCHSUZ-OK" in r.stdout, f"torch'suz ortamda xai_utils kırık:\n{r.stderr[-800:]}"


# ── (e) paket hijyeni ────────────────────────────────────────────────────────
def _sys_path_mutasyonlari(kaynak: str) -> list[str]:
    """D5.34 (B-10.264): `sys.path` DEĞİŞTİREN her biçim (AST): `.insert/.append/.extend/.remove/.pop/.clear` çağrısı, `sys.path = …`,
    `sys.path += …`, `sys.path[…] = …` (dilim atama dahil). Yalnız `"sys.path.insert"` metni aranırken `append` ve `[0:0] =` görünmezdi."""
    import ast

    agac = ast.parse(kaynak)
    # takma adlar: `import sys as s` → s.path · `from sys import path as p` → p
    sys_adlari, yol_adlari = {"sys"}, set()
    for d in ast.walk(agac):
        if isinstance(d, ast.Import):
            sys_adlari |= {a.asname or a.name for a in d.names if a.name == "sys"}
        elif isinstance(d, ast.ImportFrom) and d.module == "sys":
            yol_adlari |= {a.asname or a.name for a in d.names if a.name == "path"}

    def _sys_path_mi(d) -> bool:
        if isinstance(d, ast.Name):
            return d.id in yol_adlari
        return (
            isinstance(d, ast.Attribute)
            and d.attr == "path"
            and isinstance(d.value, ast.Name)
            and d.value.id in sys_adlari
        )

    bulgu = []
    for d in ast.walk(agac):
        if isinstance(d, ast.Call) and isinstance(d.func, ast.Attribute) and _sys_path_mi(d.func.value):
            if d.func.attr in {"insert", "append", "extend", "remove", "pop", "clear"}:
                bulgu.append(f"satir {d.lineno}: sys.path.{d.func.attr}(...)")
        hedefler = d.targets if isinstance(d, ast.Assign) else [d.target] if isinstance(d, ast.AugAssign) else []
        for h in hedefler:
            if _sys_path_mi(h) or (isinstance(h, ast.Subscript) and _sys_path_mi(h.value)):
                bulgu.append(f"satir {d.lineno}: sys.path atamasi")
    return bulgu


def test_YAPISAL_vendored_paketlerde_sys_path_insert_YOK():
    """pemf_ai kopyaları paket-göreli çalışır; sys.path.insert kalıntısı (docstring dahil) kalmamalı — ve D5.34: HİÇBİR sys.path
    mutasyonu (AST) kalmamalı; tarama boş dönerse (paket taşındı) KIRMIZI."""
    taranan = 0
    for pkg in ("xai_tabular", "xai_utils"):
        dosyalar = sorted((KOK / "backend/ai/src/pemf_ai" / pkg).glob("*.py"))
        assert dosyalar, f"pemf_ai/{pkg} altında .py YOK — hijyen taraması BOŞ (paket taşınmış olabilir)"
        for py in dosyalar:
            taranan += 1
            src = py.read_text(encoding="utf-8", errors="replace")
            assert "sys.path.insert" not in src, f"{py.name} hâlâ sys.path.insert içeriyor"
            assert not _sys_path_mutasyonlari(src), f"{py.name} sys.path DEĞİŞTİRİYOR: {_sys_path_mutasyonlari(src)}"
    assert taranan >= 4, f"VAKUM: yalnız {taranan} vendored dosya tarandı"


@pytest.mark.parametrize(
    ("kaynak", "beklenen"),
    [
        ("import sys\nsys.path.append('x')\n", 1),
        ("import sys\nsys.path[0:0] = ['x']\n", 1),
        ("import sys\nsys.path += ['x']\n", 1),
        ("import sys\nsys.path = ['x'] + sys.path\n", 1),
        ("import sys\nsys.path.extend(['x'])\n", 1),
        ("import sys as s\ns.path.append('x')\n", 1),
        ("from sys import path as p\np.insert(0, 'x')\n", 1),
        ("import sys\nyollar = list(sys.path)\nprint(sys.path[0])\n", 0),
        ('"""sys.path.append(x) anlatimi"""\n', 0),
    ],
    ids=["append", "dilim", "artirma", "atama", "extend", "takma_ad", "from_path", "okuma", "docstring"],
)
def test_KARSIT_KANIT_D5_34_sys_path_tarayicisi(kaynak, beklenen):
    assert len(_sys_path_mutasyonlari(kaynak)) == beklenen


def test_YAPISAL_kernel_predict_proba_dususu_LOGLANIR():
    """shap_wrapper kernel yolundaki sessiz predict_proba→predict düşüşü artık loglu olmalı."""
    src = (KOK / "backend/ai/src/pemf_ai" / "xai_tabular" / "shap_wrapper.py").read_text(encoding="utf-8")
    i = src.index("def _predict(")
    govde = src[i : i + 700]
    assert "logging" in src and ("warning" in govde or "debug" in govde), (
        "kernel _predict fallback'i hâlâ sessiz (bare except, log yok)"
    )


def test_ig_internal_batch_size_parametresi():
    """Captum IG bellek zarfı: internal_batch_size passthrough (captum yoksa atla)."""
    capraz.paket_yoksa_atla("captum")
    import inspect

    from pemf_ai.xai_tabular.ig_torch import integrated_gradients

    assert "internal_batch_size" in inspect.signature(integrated_gradients).parameters
