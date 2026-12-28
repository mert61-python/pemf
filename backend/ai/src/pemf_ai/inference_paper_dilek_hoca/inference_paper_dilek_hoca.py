#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""inference_paper_dilek_hoca.py — CPN hucre segmentasyonu + scratch analizi (PEMF calismasi).

Model: **CPN — Contour Proposal Network** (celldetection paketi)
    Backbone: ResNeXt-101 + UNet decoder
    Agirlik: ginoro_CpnResNeXt101UNet-fbe875f1a3e5ce2c.pt (~872 MB, assets/models tek-kaynak)
    Kaynak: https://github.com/FZJ-INM1-BDA/celldetection (Apache-2.0 — dogrulandi 2026-08-26)

Task: PEMF calismasinin mikroskop hucre goruntulerinde tekil hucre instance
      segmentation + TScratch-benzeri wound-closure metrikleri (primary endpoint:
      closure_pct, mean/max gap um, gap area mm2).

VENDOR NOTU (2026-08-26 — guii sertlestirmeleri, plan: docs/scratch-entegrasyon-plani.md):
  * Gelen kod `torch.load`'u GLOBAL monkey-patch'liyordu (weights_only=False surec
    geneli!) — Audit P3 sinifi regresyon. Patch `_cpn_yukleme_kapsami()`
    contextmanager'ina DARALTILDI: yalniz CPN ckpt yuklemesi sirasinda gecerli,
    finally ile geri alinir. ckpt assets/models tek-kaynagindan gelir.
  * `sys.path.insert(0, parent)` KALDIRILDI — "cell"/"xai_utils" gibi jenerik adlar
    ana servisin import uzayini kirletiyordu. Importlar paket-nitelikli.
  * PT cozumu tek yol: modul dizini -> pemf_ai.xai_utils.pt_yolu.pt_coz
    (PEMF_AI_MODELS_DIR mount -> model_downloader -> acik hata).
  * Servis yuzu `scratch_analiz()`: TEK girdiden COKLU gorsel cikti bellek-ici
    base64 (disk yok) + tek-is kilidi (CPN thread-safe degil, 872 MB). OLCULDU:
    ham ornek PNG'ler 3-7 MB -> her cikti gorseli maks ~1280px + JPEG q85
    kucultulur (3-panel 1920px) — 6 gorselli yanit toplami ~<1.5 MB kalir.
  * `torch` importu fonksiyon-ici (modul importu hafif; postproc fonksiyonlari
    yalniz numpy/cv2 ile cell'siz calisir ve CI'da test edilir). Modul top-level'i
    BILEREK yalniz stdlib+numpy+cv2 import eder (bagimlilik-bekcisi pemf_ai'yi
    taramaz; AST testi backend/ai/tests/test_scratch_postproc.py bunu kilitler).

⚠️ `cell/` alt paketi teslimde KIRIK symlink'ti — bkz. __init__.py. Predictor,
paket gelene kadar acik RuntimeError verir; endpoint bunu 503'e cevirir.
"""
from __future__ import annotations

import base64
import contextlib
import logging
import os
import threading
from pathlib import Path

import cv2
import numpy as np

_LOG = logging.getLogger("pemf.scratch")

_DIR = Path(__file__).resolve().parent
_PT_REL = "ai_hub/inference_paper_dilek_hoca/ginoro_CpnResNeXt101UNet-fbe875f1a3e5ce2c.pt"
DEFAULT_MODEL = _DIR / "ginoro_CpnResNeXt101UNet-fbe875f1a3e5ce2c.pt"

# Inference varsayilan parametreleri (v4 script ile birebir)
SCORE_THRESH = 0.3
NMS_THRESH = float(np.round(np.pi / 10, 4))     # 0.3142
SAMPLES = 16
TILE_SIZE = 1664
OVERLAP = 384

# --- Cizim parametreleri (v4 script'ten) ---
FONT = cv2.FONT_HERSHEY_SIMPLEX
FONT_SCALE = 0.6
FONT_THICK = 2
TEXT_COLOR = (0, 0, 255)                          # BGR — kirmizi
LINE_SPACE = 24

# --- ROI kusagi (analysis fonksiyonu icin) ---
# ⚠️ D6.19 (B-5.20 · Y19): "Analiz" paneli (`draw_analysis`) bu YARI-bandla cizer: [orta - max(50, 0.10*eksen),
# orta + max(50, 0.10*eksen)) → eksenin ~%20'si. "Kapanma" paneli ve closure METRIKLERI (`compute_closure_metrics`) ise
# SCRATCH_ROI_RATIO (%30) bandini kullanir — IKI BANT BILEREK AYRI (sahip karari Y19: yalniz etiket / yorum duzelir,
# hesaplanan metrikler degismez; gecmis analizlerle kiyaslanabilirlik korunur). Ornek 1600 px: analiz [640, 960),
# closure [560, 1040). Analiz panelindeki "ROI cells / ROI bg/cell ratio / Gap distance" sayilari %20 bandindandir.
HALF_BAND_RATIO = 0.10                            # yari-bant: toplam ~%20 ROI (yalniz Analiz paneli; min 2x50 px)
BLOB_MAX_DEVIATION = 300                          # sari marker mesafe limiti (px)

# --- Closure analizi (quantitative scratch wound healing) ---
SCRATCH_ROI_RATIO = 0.30                          # ROI genisligi = %30 eksen (closure metrikleri + Kapanma paneli; Analiz paneli DEGIL)
SMOOTH_KERNEL = np.ones((5, 5), np.uint8)
SMOOTH_ITERS = 3                                   # gap-width olcumu icin morfoloji

# --- Kalibrasyon (mm / pixel) ---
# 4x objektif ~1.6 um/px = 0.0016 mm/px (default) | 10x 0.00065 | 20x 0.00033 | 40x 0.00016
PIXEL_TO_MM_DEFAULT = 0.0016


# ============================================================
# torch.load compat — KAPSAMLI (gelen koddaki GLOBAL patch'in guvenli hali)
# ============================================================
@contextlib.contextmanager
def _cpn_yukleme_kapsami():
    """CPN ckpt yuklemesi SIRASINDA weights_only=False'a izin ver, sonra GERI AL.

    PyTorch >=2.6 default'u weights_only=True; CPN ckpt icinde celldetection'in
    Config sinifi pickle'li -> once add_safe_globals denenir. Gelen kod torch.load'u
    surec-geneli patch'liyordu (Audit P3: ayni surecteki TUM model yuklemeleri
    pickle'a acilirdi) — burada patch bu with-blogu ile sinirli ve finally'de
    kosulsuz geri alinir.
    """
    import torch

    try:
        import celldetection.util.schedule as _sched
        torch.serialization.add_safe_globals([_sched.Config])
    except Exception:
        pass
    _orig = torch.load

    def _wrap(*a, **kw):
        kw.setdefault("weights_only", False)
        return _orig(*a, **kw)

    torch.load = _wrap
    try:
        yield
    finally:
        torch.load = _orig


def _goruntu_oku(image_path) -> np.ndarray:
    """BGR uint8 goruntu (UTF-8/bosluklu yollar icin np.frombuffer ile oku)."""
    with open(str(image_path), "rb") as f:
        buf = np.frombuffer(f.read(), dtype=np.uint8)
    img = cv2.imdecode(buf, cv2.IMREAD_COLOR)
    if img is None:
        raise FileNotFoundError(f"Goruntu okunamadi: {image_path}")
    return img


class ModelKurulumEksik(RuntimeError):
    """cell/ paketi ya da 872MB PT bu kurulumda yok — 503'e esler.

    DUSMAN-DOGRULAMA DERSI (2026-08-26): 'except RuntimeError -> 503' cok genisti —
    CUDA OOM ve JPG-encode hatalari da RuntimeError'dir ve kullaniciya YANLIS
    'model paketi gerekli' teshisi gosterirdi. Kurulum eksigi artik BU tip."""


class ScratchMesgul(RuntimeError):
    """Tek-is kilidi zaman asiminda alinamadi — 429'a esler.

    DUSMAN-DOGRULAMA DERSI (YUKSEK): auth-muaf ucta dakikalarca kilit bekleyen
    to_thread thread'leri event-loop'un TEK default executor'unu doldurur; ayni
    executor'u kullanan _emergency_stop_all (E-STOP!) bile kuyruga girerdi.
    Kilit artik KISA timeout'la denenir; mesgulse istek aninda 429 alir."""


_KILIT_BEKLEME_SN = 5.0


def _agir_kilit():
    """A9 — backend'in surec-geneli import kilidi; YOKSA hicbir sey yapmayan baglam.

    ⚠️ pemf_ai BAGIMSIZ kalmali (GPU mikroservisinde backend olmadan kosuyor), bu yuzden
    kilit ZORUNLU degil, VARSA kullanilir. Backend altinda kosarken `scratch-warmup`
    thread'i ile istek yolundaki import ayni kilitten gecer.
    """
    try:
        from pemf_backend.ai.agir_import import _KILIT
        return _KILIT
    except Exception:
        # modul top-level'i zaten contextlib import ediyor (satir 39)
        return contextlib.nullcontext()


def _sakli_yigin_izlerini_birak(paket: str = "celldetection") -> None:
    """INC-B-36 (GUV-1 olcumu): `paket` modullerinin SAKLADIGI hatalarin yigin izini birak.

    OLCULDU (24-12, gercek model): `celldetection.mpi.mpi` mpi4py yokken ModuleNotFoundError'i modul genelinde tutar; yigin izi
    ilk ice aktarmayi yapan cerceveleri — dolayisiyla `CellSegmentationPredictor.__init__`in `self`ini — sonsuza dek yasatir.
    `birak()` onbellegi bosaltiyor ama surec 3,9 GB'ta KALIYORDU. Hatanin kendisi (iletisi) durur, yalniz iz gider."""
    import sys

    for ad, modul in list(sys.modules.items()):
        if ad == paket or ad.startswith(paket + "."):
            for deger in list(vars(modul).values()):
                if isinstance(deger, BaseException):
                    deger.__traceback__ = None


def _cell_import():
    """cell paketini paket-nitelikli yoldan getir; yoksa ACIK hata (sessiz degil).

    ⚠️ A9: import SUREC-GENELI kilit altinda. Olculen yigin izinin tepesi tam buydu —
    `scratch-warmup` daemon'i ile ilk AI istegi ayni yari-kurulu torch'u paylasiyordu.
    """
    try:
        with _agir_kilit():
            from pemf_ai.inference_paper_dilek_hoca.cell.cpn import CpnInterface
            from pemf_ai.inference_paper_dilek_hoca.cell.prep import multi_norm
        _sakli_yigin_izlerini_birak()
        return CpnInterface, multi_norm
    except ImportError as e:
        raise ModelKurulumEksik(
            "cell/ paketi eksik: CpnInterface + multi_norm sahibin "
            "training/paper_dilek_hoca/cell paketinden gelmeli (teslimdeki symlink "
            "kirikti). backend/ai/src/pemf_ai/inference_paper_dilek_hoca/cell/ olarak ekleyin."
        ) from e


# ============================================================
# PREDICTOR
# ============================================================
class CellSegmentationPredictor:
    """CPN (ResNeXt-101 UNet) tabanli hucre instance segmentation.

    Args:
        model_path: .pt yolu. None ise modul dizini -> pt_coz sirasiyla cozulur.
        device: "cuda:0" / "cpu" / None (auto).
        score_thresh, nms_thresh, samples: CPN inference parametreleri.
    """

    def __init__(self,
                 model_path: str | os.PathLike | None = None,
                 device: str | None = None,
                 score_thresh: float = SCORE_THRESH,
                 nms_thresh: float = NMS_THRESH,
                 samples: int = SAMPLES):
        CpnInterface, _ = _cell_import()
        import torch

        if model_path is None:
            if DEFAULT_MODEL.exists():
                model_path = DEFAULT_MODEL
            else:
                from pemf_ai.xai_utils.pt_yolu import pt_coz

                try:
                    model_path = pt_coz(_PT_REL)
                except FileNotFoundError as e:
                    # Kurulum eksigi (503) — CUDA/inference RuntimeError'lariyla KARISMAZ
                    raise ModelKurulumEksik(str(e)) from e
        self.model_path = Path(model_path)
        if not self.model_path.exists():
            raise ModelKurulumEksik(f"CPN model bulunamadi: {self.model_path}")

        if device is None:
            device = "cuda:0" if torch.cuda.is_available() else "cpu"
        self.device = device

        with _cpn_yukleme_kapsami():
            self.cpn = CpnInterface(
                str(self.model_path),
                device=device,
                score_thresh=score_thresh,
                nms_thresh=nms_thresh,
                samples=samples,
            )
        # tile parametrelerini sabitle
        self.cpn.tile_size = TILE_SIZE
        self.cpn.overlap = OVERLAP
        self.score_thresh = score_thresh
        self.nms_thresh = nms_thresh

    # ------------------------------------------------------------
    def _read_image(self, image_path) -> np.ndarray:
        return _goruntu_oku(image_path)

    # ------------------------------------------------------------
    def predict(self, image_path: str | os.PathLike,
                *, return_contours: bool = False,
                compute_closure: bool = True,
                pixel_mm: float = PIXEL_TO_MM_DEFAULT,
                scratch_yonu: str = "dikey") -> dict:
        """Tek goruntude hucre segmentasyonu + closure metrikleri (opsiyonel).

        Donen dict'te "_labels" (H,W int) ve "_binary" (0/255) INTERNAL numpy
        alanlari vardir (cizimler icin); JSON'a basmadan once '_' alanlari ayikla.
        """
        _, multi_norm = _cell_import()

        img_bgr = self._read_image(image_path)
        img_norm = multi_norm(img_bgr, "cstm-mix")

        result = self.cpn(img_norm, reduce_labels=True,
                          return_labels=True,
                          return_viewable_contours=False)

        contours = result["contours"]
        labels = result["labels"]                        # (H, W) int
        boxes = result["boxes"]                          # (N, 4)
        scores = result["scores"]                        # (N,)

        n_cells = int(labels.max()) if labels is not None else int(len(contours))

        areas = []
        if labels is not None and n_cells:
            for lid in range(1, n_cells + 1):
                a = int((labels == lid).sum())
                if a > 0:
                    areas.append(a)
        area_mean = float(np.mean(areas)) if areas else 0.0
        area_median = float(np.median(areas)) if areas else 0.0
        coverage = float((labels > 0).mean()) if labels is not None else 0.0

        out = {
            "image_path": str(image_path),
            "image_shape": [int(img_bgr.shape[0]), int(img_bgr.shape[1])],
            "n_cells": n_cells,
            "cell_area_mean": round(area_mean, 2),
            "cell_area_median": round(area_median, 2),
            "coverage_ratio": round(coverage, 4),
            "score_mean": round(float(np.mean(scores)) if len(scores) else 0.0, 4),
            "score_min": round(float(np.min(scores)) if len(scores) else 0.0, 4),
            "boxes": [[int(v) for v in b] for b in boxes],
            "labels_max": n_cells,
        }
        binary = None
        if labels is not None:
            binary = (labels > 0).astype(np.uint8) * 255

        if compute_closure and binary is not None:
            # ⚠️ YON TASINIR: 2026-09-09'a kadar burada yon HIC gecilmiyordu -> kullanicinin
            # "yatay" secimi metriklerde OLU kaliyordu (gap her zaman kolon-bazli olculuyordu).
            cm = compute_closure_metrics(binary, pixel_mm=pixel_mm, scratch_yonu=scratch_yonu)
            cm["pixel_mm"] = pixel_mm
            out["closure"] = cm

        if return_contours:
            out["contours"] = [c.astype(int).tolist() for c in contours]
        out["_labels"] = labels
        out["_binary"] = binary
        return out

    # ------------------------------------------------------------
    def seg_gorselleri(self, image_path, result: dict) -> tuple[np.ndarray, np.ndarray]:
        """(seg_rgb, overlay_rgb) — renkli label haritasi + orijinalle karisimi.

        BELLEK-ICI (disk yok): servis yuzu base64 doner (karar #3 anlik gosterim).
        """
        from celldetection import label_cmap

        labels = result.get("_labels")
        if labels is None:
            raise ValueError("seg_gorselleri icin predict() sonucu gerekli (_labels).")

        vis = label_cmap(labels)
        if vis.dtype != np.uint8:
            vis = (vis * 255).astype(np.uint8) if vis.max() <= 1.0 else vis.astype(np.uint8)
        if vis.ndim == 3 and vis.shape[2] == 4:
            vis = vis[..., :3]

        img_bgr = self._read_image(image_path)
        img_rgb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB)
        if vis.shape[:2] != img_rgb.shape[:2]:
            vis = cv2.resize(vis, (img_rgb.shape[1], img_rgb.shape[0]),
                             interpolation=cv2.INTER_NEAREST)
        overlay = np.clip(img_rgb.astype(np.float32) * 0.55
                          + vis.astype(np.float32) * 0.45, 0, 255).astype(np.uint8)
        return vis, overlay


def _en_uzun_run(hat: np.ndarray) -> int:
    """Bir hat (satir ya da kolon) boyunca en uzun kesintisiz 1 dizisinin uzunlugu."""
    if hat.sum() == 0:
        return 0
    padded = np.concatenate([[0], hat, [0]])
    diff = np.diff(padded)
    runs = np.where(diff == -1)[0] - np.where(diff == 1)[0]
    return int(runs.max()) if runs.size else 0


def compute_closure_metrics(binary: np.ndarray,
                            pixel_mm: float = PIXEL_TO_MM_DEFAULT,
                            scratch_yonu: str = "dikey") -> dict:
    """Scratch-wound closure metrikleri (goruntu uretmez, hizli).

    YON SOZLESMESI (2026-09-09 duzeltmesi):
      · "dikey" yara (yara YUKARI-ASAGI akar): ROI = ortada KOLON bandi (yarayi icine alir),
        gap HER SATIR icin YATAY run olarak olculur. Hat ekseni = y (satir).
      · "yatay" yara: ROI = ortada SATIR bandi, gap HER KOLON icin DIKEY run. Hat ekseni = x.

    ⚠️ ESKI DAVRANIS HATALIYDI (olculdu): ROI dikey-yara icin dogru seciliyor ama gap KOLON
    basina DIKEY run olarak olculuyordu -> dikey yarada yaranin GENISLIGI degil UZUNLUGU
    olculuyordu. 40 px genisliginde sentetik dikey yara max_gap'i tam yukseklik (400 px)
    veriyordu; dogrusu 40 px. Yatay yarada tesadufen dogru cikiyordu (yara tum kolonlari
    kestigi icin). Bu yuzden "metrikler her zaman dikey varsayimiyla hesaplanir" notu ve
    yatay icin verilen closure_uyari da yanlisti; ikisi de kaldirildi.
    """
    h, w = binary.shape
    dikey = str(scratch_yonu).strip().lower() != "yatay"

    # ROI yarayi ICINE alir: bant, yaraya DIK eksende secilir.
    if dikey:
        eksen_uzunluk, roi_eksen, hat_eksen = w, "x", "y"
    else:
        eksen_uzunluk, roi_eksen, hat_eksen = h, "y", "x"
    band = max(int(0.10 * eksen_uzunluk), int(SCRATCH_ROI_RATIO * eksen_uzunluk))
    orta = eksen_uzunluk // 2
    bas = max(0, orta - band // 2)
    son = min(eksen_uzunluk, orta + band // 2)
    roi = binary[:, bas:son] if dikey else binary[bas:son, :]

    # Smoothing (yalnizca gap-width hesabi icin)
    roi_smooth = cv2.dilate(roi, SMOOTH_KERNEL, iterations=SMOOTH_ITERS)
    roi_smooth = cv2.erode(roi_smooth, SMOOTH_KERNEL, iterations=SMOOTH_ITERS)

    cell_px = int(np.sum(roi > 0))
    total_px = int(roi.size)
    bg_px = total_px - cell_px
    closure_pct = 100.0 * cell_px / total_px if total_px > 0 else 0.0
    gap_area_mm2 = bg_px * (pixel_mm * pixel_mm)

    # Gap YARAYA DIK olculur: dikey yarada satir basina yatay run, yatay yarada kolon basina
    # dikey run. `inv.T` ile ikinci durum da satir-bazli tek dongude islenir.
    inv = (roi_smooth == 0).astype(np.uint8)
    hatlar = inv if dikey else inv.T
    gap_widths_px = np.array([_en_uzun_run(hatlar[i]) for i in range(hatlar.shape[0])],
                             dtype=np.int32)

    mean_gap_um = float(np.mean(gap_widths_px)) * pixel_mm * 1000.0
    max_gap_um = float(np.max(gap_widths_px)) * pixel_mm * 1000.0

    max_hat = int(np.argmax(gap_widths_px))
    mean_val = float(np.mean(gap_widths_px))
    mean_hat = int(np.argmin(np.abs(gap_widths_px.astype(np.float64) - mean_val)))

    sonuc = {
        "closure_pct": round(closure_pct, 2),
        "mean_gap_um": round(mean_gap_um, 1),
        "max_gap_um": round(max_gap_um, 1),
        "gap_area_mm2": round(gap_area_mm2, 4),
        "scratch_yonu": "dikey" if dikey else "yatay",
        # ROI bandi: [roi_bas, roi_son) — roi_eksen uzerinde. Cizimler BU alanlardan cizer.
        "roi_eksen": roi_eksen,
        "roi_bas": int(bas),
        "roi_son": int(son),
        # Maks/ort. gap'in bulundugu HAT: hat_eksen uzerinde MUTLAK indeks (ROI bu ekseni kirpmaz).
        "gap_hat_eksen": hat_eksen,
        "max_gap_hat": max_hat,
        "mean_gap_hat": mean_hat,
    }
    # Geriye-uyum: dikey yara (varsayilan) icin eski anahtar adlari LITERAL DOGRU (x ekseni) —
    # kayitli analizlerin ve arayuz dokumunun okunurlugu korunur. Yatay yarada bu adlar YALAN
    # olacagi icin YAZILMAZ (yerine roi_ust/roi_alt).
    if dikey:
        sonuc["roi_left"] = int(bas)
        sonuc["roi_right"] = int(son)
    else:
        sonuc["roi_ust"] = int(bas)
        sonuc["roi_alt"] = int(son)
    return sonuc


#: BG71: secilen yonun kusagi cevresinden belirgin SEYREK degilken obur yonunki oyleyse yara o yondedir. OLCULDU (28-12, gercek model,
#: 12a / 12b): dogru yonde ic / dis hucre orani 0,33 / 0,54, yanlis yonde 1,04 / 0,91; yarasiz dokuda 0,73-1,24.
YON_SEYREK_ORANI = 0.70
YON_FARKI = 0.25


def _kusak_orani(binary: np.ndarray, dikey: bool) -> float:
    """Yara kusagindaki hucre yogunlugu / kusak disindaki yogunluk (ayni ROI payi). Kusak disi bossa 1.0 (karar verilemez)."""
    profil = (binary > 0).mean(axis=0 if dikey else 1)
    n = len(profil)
    band = int(SCRATCH_ROI_RATIO * n)
    bas, son = max(0, n // 2 - band // 2), min(n, n // 2 + band // 2)
    dis = np.concatenate([profil[:bas], profil[son:]])
    if son <= bas or not dis.size or dis.mean() <= 0:
        return 1.0
    return float(profil[bas:son].mean() / dis.mean())


def yon_supheli(binary: np.ndarray, scratch_yonu: str) -> bool:
    """«Yara yonu» goruntudeki yarayla uyusmuyor mu? Kapanan ya da belirsiz yarada False (yanlis uyari yerine susar)."""
    dikey = scratch_yonu != "yatay"
    secilen, obur = _kusak_orani(binary, dikey), _kusak_orani(binary, not dikey)
    return obur < YON_SEYREK_ORANI and secilen > obur + YON_FARKI


def draw_closure(binary: np.ndarray,
                 metrics: dict | None = None,
                 pixel_mm: float = PIXEL_TO_MM_DEFAULT) -> np.ndarray:
    """v4.closure() gorsellemesi — RGB uint8 doner (metrics=None ise hesaplar)."""
    if metrics is None:
        metrics = compute_closure_metrics(binary, pixel_mm)
    h, w = binary.shape
    # ⚠️ EKSEN METRIKLERDEN: elle "kolon" varsaymak dikey/yatay yarada cizgileri 90 derece
    # yanlis cizerdi (2026-09-09 arizasinin ikinci yarisi). Eski kayitlarda alan yoksa x.
    roi_eksen = str(metrics.get("roi_eksen") or "x")
    bas = int(metrics.get("roi_bas", metrics.get("roi_left", 0)))
    son = int(metrics.get("roi_son", metrics.get("roi_right", w)))

    result = cv2.cvtColor(binary, cv2.COLOR_GRAY2BGR)
    overlay = result.copy()
    if roi_eksen == "x":
        cv2.rectangle(overlay, (bas, 0), (son, h), (0, 255, 255), -1)
    else:
        cv2.rectangle(overlay, (0, bas), (w, son), (0, 255, 255), -1)
    result = cv2.addWeighted(overlay, 0.08, result, 0.92, 0)
    if roi_eksen == "x":
        cv2.line(result, (bas, 0), (bas, h - 1), (0, 255, 255), 2)
        cv2.line(result, (son - 1, 0), (son - 1, h - 1), (0, 255, 255), 2)
    else:
        cv2.line(result, (0, bas), (w - 1, bas), (0, 255, 255), 2)
        cv2.line(result, (0, son - 1), (w - 1, son - 1), (0, 255, 255), 2)

    # Maks/ort. gap HATTI: hat ekseni ROI ekseninin DIKI. Dikey yarada hat bir SATIR (yatay cizgi).
    hat_eksen = str(metrics.get("gap_hat_eksen") or ("y" if roi_eksen == "x" else "x"))
    max_hat = int(metrics.get("max_gap_hat", metrics.get("max_gap_col", 0)))
    mean_hat = int(metrics.get("mean_gap_hat", metrics.get("mean_gap_col", 0)))
    for hat, renk in ((max_hat, (0, 0, 255)), (mean_hat, (255, 0, 0))):
        if hat_eksen == "y":
            cv2.line(result, (0, hat), (w - 1, hat), renk, 3)
        else:
            cv2.line(result, (hat, 0), (hat, h - 1), renk, 3)

    y = LINE_SPACE
    cv2.putText(result, f"ROI closure: {metrics['closure_pct']:.1f}%",
                (10, y), FONT, FONT_SCALE, TEXT_COLOR, FONT_THICK)
    cv2.putText(result, f"Mean gap width: {metrics['mean_gap_um']:.0f} um (blue line)",
                (10, y + LINE_SPACE), FONT, FONT_SCALE, (255, 0, 0), FONT_THICK)
    cv2.putText(result, f"Max gap width: {metrics['max_gap_um']:.0f} um (red line)",
                (10, y + 2 * LINE_SPACE), FONT, FONT_SCALE, TEXT_COLOR, FONT_THICK)
    cv2.putText(result, f"Gap area: {metrics['gap_area_mm2']:.3f} mm^2",
                (10, y + 3 * LINE_SPACE), FONT, FONT_SCALE, TEXT_COLOR, FONT_THICK)
    return cv2.cvtColor(result, cv2.COLOR_BGR2RGB)


def draw_analysis(binary: np.ndarray, dikey_kusak: bool = True) -> np.ndarray:
    """v4.analysis() gorsellemesi — RGB uint8 doner.

    KUSAK YARAYI ICINE ALIR (yaraya DIK DEGIL):
      dikey_kusak=True  : DIKEY ROI kusagi — scratch DIKEY ise (varsayilan)
      dikey_kusak=False : YATAY ROI kusagi — scratch YATAY ise

    ⚠️ 2026-09-09'a kadar bu esleme TERSTI (`vertical_box=(scratch_yonu == "yatay")`): kullanici
    "dikey" secmesine ragmen YATAY cizgiler ciziliyor, hem sahip bildirimi hem de Kapanma paneli
    ile celisiyordu (o panel kolon bandi ciziyor). Kusagin isi yarayi ICINE almaktir.

    ⚠️ BANT GENISLIGI FARKLI (D6.19 · Y19): bu panel HALF_BAND_RATIO ile ~%20'lik bant cizer (yari-bant
    max(50 px, %10)); closure metrikleri ve Kapanma paneli SCRATCH_ROI_RATIO ile %30'luk bandi kullanir
    (`compute_closure_metrics` `roi_bas`/`roi_son`). Eski "closure metrikleri de ayni bandi kullanir"
    cumlesi YANLISTI. Bant bilerek esitlenmedi (Y19: metrikler degismez); bu panelin ROI sayilari kendi
    %20 bandina aittir.
    """
    vis_bgr = cv2.cvtColor(binary, cv2.COLOR_GRAY2BGR)
    height, width = binary.shape

    half_band_v = max(50, int(HALF_BAND_RATIO * width))
    half_band_h = max(50, int(HALF_BAND_RATIO * height))

    contours, _ = cv2.findContours(binary, cv2.RETR_EXTERNAL,
                                   cv2.CHAIN_APPROX_SIMPLE)
    white = int(np.sum(binary > 0))
    black = int(binary.size - white)
    overall_ratio = (black // white) if white > 0 else "No cancer"

    if not dikey_kusak:
        cy = height // 2
        top, bot = max(0, cy - half_band_h), min(height, cy + half_band_h)
        roi = binary[top:bot, :]
        cnts_roi, _ = cv2.findContours(roi, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        roi_count = len(cnts_roi)
        roi_white = int(np.sum(roi > 0))
        roi_black = int(roi.size - roi_white)
        roi_ratio = (roi_black // roi_white) if roi_white > 0 else "No cancer"

        top_y = top_x = bot_y = bot_x = None
        for y in range(top - 1, -1, -1):
            if np.any(binary[y, :] > 0):
                top_y = y
                top_x = int(np.where(binary[y, :] > 0)[0][0])
                break
        for y in range(bot + 1, height):
            if np.any(binary[y, :] > 0):
                bot_y = y
                bot_x = int(np.where(binary[y, :] > 0)[0][0])
                break

        distance = None
        if top_y is not None and bot_y is not None:
            distance = bot_y - top_y
            if (top - top_y) <= BLOB_MAX_DEVIATION:
                cv2.circle(vis_bgr, (top_x, top_y), 10, (0, 255, 255), -1)
            if (bot_y - bot) <= BLOB_MAX_DEVIATION:
                cv2.circle(vis_bgr, (bot_x, bot_y), 10, (0, 255, 255), -1)

        cv2.line(vis_bgr, (0, top), (width - 1, top), (0, 0, 255), 3)
        cv2.line(vis_bgr, (0, bot - 1), (width - 1, bot - 1), (0, 0, 255), 3)
    else:
        cx = width // 2
        left, right = max(0, cx - half_band_v), min(width, cx + half_band_v)
        roi = binary[:, left:right]
        cnts_roi, _ = cv2.findContours(roi, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        roi_count = len(cnts_roi)
        roi_white = int(np.sum(roi > 0))
        roi_black = int(roi.size - roi_white)
        roi_ratio = (roi_black // roi_white) if roi_white > 0 else "No cancer"

        left_x = left_y = right_x = right_y = None
        for x in range(left - 1, -1, -1):
            if np.any(binary[:, x] > 0):
                left_x = x
                left_y = int(np.where(binary[:, x] > 0)[0][0])
                break
        for x in range(right + 1, width):
            if np.any(binary[:, x] > 0):
                right_x = x
                right_y = int(np.where(binary[:, x] > 0)[0][0])
                break

        distance = None
        if left_x is not None and right_x is not None:
            distance = right_x - left_x
            if (left - left_x) <= BLOB_MAX_DEVIATION:
                cv2.circle(vis_bgr, (left_x, left_y), 10, (0, 255, 255), -1)
            if (right_x - right) <= BLOB_MAX_DEVIATION:
                cv2.circle(vis_bgr, (right_x, right_y), 10, (0, 255, 255), -1)

        cv2.line(vis_bgr, (left, 0), (left, height - 1), (0, 0, 255), 3)
        cv2.line(vis_bgr, (right - 1, 0), (right - 1, height - 1), (0, 0, 255), 3)

    y0 = LINE_SPACE
    cv2.putText(vis_bgr, f"Total cells: {len(contours)}",
                (10, y0), FONT, FONT_SCALE, TEXT_COLOR, FONT_THICK)
    cv2.putText(vis_bgr, f"Bg/Cell area ratio: {overall_ratio}",
                (10, y0 + LINE_SPACE), FONT, FONT_SCALE, TEXT_COLOR, FONT_THICK)
    rx = max(width - 360, 10)
    cv2.putText(vis_bgr, f"ROI cells: {roi_count}",
                (rx, y0), FONT, FONT_SCALE, TEXT_COLOR, FONT_THICK)
    cv2.putText(vis_bgr, f"ROI bg/cell ratio: {roi_ratio}",
                (rx, y0 + LINE_SPACE), FONT, FONT_SCALE, TEXT_COLOR, FONT_THICK)
    cv2.putText(vis_bgr, f"Gap distance (px): {distance}",
                (rx, y0 + 2 * LINE_SPACE), FONT, FONT_SCALE, TEXT_COLOR, FONT_THICK)

    return cv2.cvtColor(vis_bgr, cv2.COLOR_BGR2RGB)


# ============================================================
# XAI — tespit hedefli CAM @ CPN score_fuse (BELLEK-ICI; AI1.X5)
# ============================================================
def _xai_cpn_bellekte(predictor: CellSegmentationPredictor,
                      image_path: str,
                      *, method: str = "hirescam", labels=None) -> dict:
    """CPN uzerinde TESPIT HEDEFLI CAM — overlay + 3-panel side-by-side, base64 (disk yok).

    AI1.X5 (hoca XAI v3 `inference_paper_dilek_hoca/xai_dilek_v2.py`): hedef = CPN'in TESPIT ETTIGI hucre skorlari
    toplami, katman = skor basini besleyen `core.score_fuse`, varsayilan HiRes-CAM. OLCULDU (gercek CPN, 12a/12b):
    eski hedef (backbone son katmani GAP'inin 0. kanali) Grad-CAM / Grad-CAM++'ta TAMAMEN BOS harita uretip
    "basarili" donuyordu; EigenCAM bos degildi ama hucrelerde degildi (lift 0,99 / 1,15). Yeni: lift 2,73 / 1,40.
    labels (CPN etiketleri) verilirse hucre basina katki: kenara degen hucreler (ag kenar dolgusu yapay etkisi —
    olculdu: sinirsiz ilk-10'un 8/10 ve 10/10'u) "en etkili hucre" siralamasina ALINMAZ; ilk 10 overlay'de
    numarali mavi kutuyla isaretlenir. Bos harita "basarili" DONMEZ (hucre_cam_haritasi RuntimeError → zarif dusus).
    """
    from pemf_ai.xai_utils.overlay import blend_to_array, heatmap_to_rgb

    heatmap_orig = hucre_cam_haritasi(predictor, image_path, method=method)
    img_bgr = predictor._read_image(image_path)
    img_rgb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB)
    overlay = blend_to_array(img_rgb, heatmap_orig, alpha=0.5)
    yanit: dict = {}
    if labels is not None and getattr(labels, "shape", None) == heatmap_orig.shape:
        sira, kenara_degen = hucre_katkilari(heatmap_orig, labels)
        overlay = _en_etkili_hucreleri_ciz(overlay, sira)
        yanit["xai_en_etkili_hucreler"] = sira
        yanit["xai_kenara_degen_hucre"] = kenara_degen
    hm_rgb = heatmap_to_rgb(heatmap_orig)
    sep = np.full((img_rgb.shape[0], 8, 3), 255, dtype=np.uint8)
    panel = np.concatenate([img_rgb, sep, hm_rgb, sep, overlay], axis=1)
    yanit.update({
        "xai_image_base64": _jpg64(overlay),
        "xai_side_by_side_base64": _jpg64(panel, maks_w=PANEL_MAKS_GENISLIK),
        "xai_method": method,
    })
    return yanit


def _cpn_skor_katmani(lit_cpn_model):
    """(CPN cekirdegi, skor basini besleyen `core.score_fuse` katmani) — celldetection 0.4.x yapisi."""
    core = getattr(lit_cpn_model, "model", None)
    katman = getattr(getattr(core, "core", None), "score_fuse", None)
    if core is None or katman is None:
        raise RuntimeError("CPN skor katmani (core.score_fuse) bulunamadi — celldetection surumu degismis olabilir")
    return core, katman


def hucre_cam_haritasi(predictor: CellSegmentationPredictor, image_path: str, *, method: str = "hirescam"):
    """(H0, W0) [0, 1] CAM — hedef = tespit edilen hucre skorlari toplami (AI1.X5). Bos haritada RuntimeError."""
    import torch

    from pemf_ai.xai_utils.grad_cam import GradCAMExplainer

    _, multi_norm = _cell_import()
    core, skor_katmani = _cpn_skor_katmani(predictor.cpn.model)

    class _HucreSkoruToplami(torch.nn.Module):
        def __init__(self, m):
            super().__init__()
            self.m = m

        def forward(self, x):
            return torch.stack([s.sum() for s in self.m(x)["scores"]]).unsqueeze(1)

    wrap = _HucreSkoruToplami(core).to(predictor.device).eval()
    # DUSMAN-DOGRULAMA DERSI (2026-08-26, hakem-onayli): predictor KALICI cache'te
    # yasar; bayraklar geri alinmazsa ilk explain'den SONRAKI HER normal analiz
    # grad-etkin kosar (1664px tile autograd -> VRAM sismesi) ve backward'in .grad
    # tensorleri (~355MB) cache'li modelde kalici kalirdi. finally ile RESTORE edilir.
    _eski_bayraklar = [(p, p.requires_grad) for p in wrap.parameters()]
    for p, _ in _eski_bayraklar:
        p.requires_grad_(True)
    try:
        img_norm = multi_norm(predictor._read_image(image_path), "cstm-mix")
        if img_norm.ndim == 2:
            img_norm = cv2.cvtColor(img_norm, cv2.COLOR_GRAY2RGB)
        H0, W0 = img_norm.shape[:2]
        max_side = 512                                   # GPU bellek korumasi
        if max(H0, W0) > max_side:
            scale = max_side / max(H0, W0)
            img_small = cv2.resize(img_norm, (int(W0 * scale), int(H0 * scale)),
                                   interpolation=cv2.INTER_AREA)
        else:
            img_small = img_norm
        arr = (img_small.astype(np.float32) / 255.0).transpose(2, 0, 1)[None]
        x_t = torch.from_numpy(arr).to(predictor.device)

        expl = GradCAMExplainer(wrap, target_layer=skor_katmani, method=method,
                                device=predictor.device)
        heatmap = expl.explain(x_t, class_idx=0)        # tek cikti: hucre skorlari toplami
        heatmap_orig = cv2.resize(heatmap.astype(np.float32), (W0, H0),
                                  interpolation=cv2.INTER_LINEAR)
    finally:
        for p, eski in _eski_bayraklar:
            p.requires_grad_(eski)
            p.grad = None                                # backward artigi VRAM'i birak
    if not np.isfinite(heatmap_orig).all() or float(heatmap_orig.max()) <= 0.0 or float(heatmap_orig.std()) < 1e-6:
        raise RuntimeError(f"Hucre isi haritasi BOS cikti (yontem {method}) — aciklama gosterilmedi")
    return heatmap_orig


def hucre_katkilari(heatmap: np.ndarray, labels: np.ndarray, *, kenar_orani: float = 0.02,
                    ilk_n: int = 10) -> tuple[list, int]:
    """Hucre basina katki = etiket ici ortalama harita degeri. Goruntu kenarinin `kenar_orani` bandina DEGEN hucreler
    siralamaya ALINMAZ (ag kenar dolgusu yapay etkisi — hocanin notu, olculdu). Doner: (ilk_n sira listesi, kenara degen sayisi)."""
    H, W = labels.shape
    mrg = max(1, int(kenar_orani * max(H, W)))
    kenar = np.zeros((H, W), bool)
    kenar[:mrg] = kenar[-mrg:] = True
    kenar[:, :mrg] = kenar[:, -mrg:] = True
    n = int(labels.max())
    if n <= 0:
        return [], 0
    lab = labels.ravel()
    toplam = np.bincount(lab, weights=heatmap.ravel().astype(np.float64), minlength=n + 1)
    adet = np.bincount(lab, minlength=n + 1)
    degen = set(int(i) for i in np.unique(labels[kenar & (labels > 0)]))
    katki = toplam / np.maximum(adet, 1)
    adaylar = [i for i in range(1, n + 1) if adet[i] > 0 and i not in degen]
    sira = []
    for r, i in enumerate(sorted(adaylar, key=lambda j: -katki[j])[: int(ilk_n)], 1):
        ys, xs = np.nonzero(labels == i)
        sira.append({"sira": r, "hucre": int(i), "katki": round(float(katki[i]), 4),
                     "kutu": [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())]})
    return sira, len(degen)


def _en_etkili_hucreleri_ciz(rgb: np.ndarray, sira: list) -> np.ndarray:
    """En etkili hucreleri numarali mavi kutuyla isaretle (hocanin v3 gorseliyle ayni dil)."""
    out = rgb.copy()
    H, W = out.shape[:2]
    kalinlik = max(2, int(round(max(H, W) / 600)))
    pad = int(0.006 * max(H, W))
    olcek = max(0.6, max(H, W) / 1600)
    for s in sira:
        x0, y0, x1, y1 = s["kutu"]
        cv2.rectangle(out, (x0 - pad, y0 - pad), (x1 + pad, y1 + pad), (34, 211, 238), kalinlik)
        cv2.putText(out, str(s["sira"]), (x0 - pad, max(12, y0 - pad - 4)), cv2.FONT_HERSHEY_SIMPLEX, olcek,
                    (34, 211, 238), kalinlik, cv2.LINE_AA)
    return out


# ============================================================
# SERVIS YUZU — tek girdi -> coklu gorsel cikti (base64, disk yok)
# ============================================================
_KILIT = threading.Lock()          # CPN thread-safe degil + 872 MB model: TEK IS
_PREDICTOR_CACHE: dict = {}

GECERLI_SCRATCH_YONLERI = ("dikey", "yatay")

# OLCULDU (plan v2 §2/10): ham ornek ciktilar 3-7 MB PNG; 4-6 gorselli JSON yanit
# ~15-20 MB olurdu (tunel/OOM). Cikti gorselleri kucultulur: standart 1280px,
# 3-panel (uc gorsel yan yana) 1920px. Toplam yanit ~<1.5 MB (bekci testi var).
CIKTI_MAKS_GENISLIK = 1280
PANEL_MAKS_GENISLIK = 1920


def _kucult(rgb: np.ndarray, maks_w: int = CIKTI_MAKS_GENISLIK) -> np.ndarray:
    h, w = rgb.shape[:2]
    if w <= maks_w:
        return rgb
    nh = max(1, int(h * maks_w / w))
    return cv2.resize(rgb, (maks_w, nh), interpolation=cv2.INTER_AREA)


def _jpg64(rgb: np.ndarray, quality: int = 85,
           maks_w: int = CIKTI_MAKS_GENISLIK) -> str:
    rgb = _kucult(rgb, maks_w)
    ok, buf = cv2.imencode(".jpg", cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR),
                           [cv2.IMWRITE_JPEG_QUALITY, quality])
    if not ok:
        raise RuntimeError("JPG encode basarisiz")
    return base64.b64encode(buf.tobytes()).decode("ascii")


def scratch_analiz(image_path: str,
                   *, scratch_yonu: str = "dikey",
                   pixel_mm: float = PIXEL_TO_MM_DEFAULT,
                   explain: bool = False,
                   xai_method: str = "hirescam") -> dict:
    """TEK mikroskop goruntusunden coklu gorsel AI ciktisi (UI sozlesmesi).

    TEK-KAYNAK: router in-process + pemf_ai_service ayni fonksiyonu cagirir (kapi-paritesi).

    Args:
        scratch_yonu: "dikey" (default) | "yatay" — yaranin YONU. ROI kusagi yarayi
            ICINE alir (dikey yara -> DIKEY kusak) ve gap yaraya DIK olculur; closure
            metrikleri de ayni ekseni kullanir. ⚠️ 2026-09-09'a kadar hem esleme TERSTI
            hem de gap her zaman kolon-bazli (yatay-yara) olculuyordu -> dikey yarada
            (VARSAYILAN) sayilar sessizce yanlisti.
        pixel_mm: objektif kalibrasyonu (4x 0.0016 | 10x 0.00065 | 20x 0.00033 | 40x 0.00016)
        explain: True ise CAM overlay + 3-panel (XAI hatasi analizi DUSURMEZ —
            cagiran zarif dusus uygular).

    Returns: metrikler + seg/overlay/analysis/closure base64 gorselleri
        (+ explain'de xai_image_base64 / xai_side_by_side_base64 / xai_method).
    """
    if scratch_yonu not in GECERLI_SCRATCH_YONLERI:
        raise ValueError(f"scratch_yonu 'dikey' ya da 'yatay' olmali: {scratch_yonu!r}")
    # pixel_mm dogrulamasi TEK-KAYNAK burada (dusman-dogrulama: yalniz router'da
    # sinirlamak :8100'e dogrudan negatif deger + NEGATIF um sonucu birakiyordu)
    if not (0.00001 <= float(pixel_mm) <= 0.01):
        raise ValueError(f"pixel_mm 0.00001-0.01 araliginda olmali (mm/px): {pixel_mm}")

    # Orijinal girdi UI'da yalniz buradan gosterilebilir (TIF taraycida/RN'de
    # render EDILEMEZ — plan v2 §2/11): her yanitta input_image_base64 doner.
    girdi_rgb = cv2.cvtColor(_goruntu_oku(image_path), cv2.COLOR_BGR2RGB)

    # Cok kucuk goruntu: closure ROI'si dejenere olur (w<8'de bos-dizi istisnasi
    # olculdu) — karar 0.3 sozlesmesi geregi jenerik 500 degil yapilandirilmis uyari.
    if min(girdi_rgb.shape[:2]) < 32:
        return {
            "n_cells": 0, "closure": None,
            "uyari": "Goruntu cok kucuk (min 32px) — mikroskop karesini kontrol edin.",
            "scratch_yonu": scratch_yonu, "pixel_mm": pixel_mm,
            "input_image_base64": _jpg64(girdi_rgb),
        }

    # TEK-IS kilidi KISA timeout'la: dakikalarca kilitte bekleyen to_thread
    # thread'leri default executor'u doldurup E-STOP'un to_thread cagrisini bile
    # geciktirebilirdi (hakem-onayli YUKSEK bulgu). Mesgulse aninda ScratchMesgul.
    if not _KILIT.acquire(timeout=_KILIT_BEKLEME_SN):
        raise ScratchMesgul(
            "Su anda baska bir yara-kapanma analizi suruyor — birazdan yeniden deneyin.")
    try:
        pred = _PREDICTOR_CACHE.get("cpn")
        if pred is None:
            from pemf_ai import loading_gc

            with loading_gc.quiet():  # ACIL DURDUR yaniti yukleme sirasinda duraklamasin
                pred = CellSegmentationPredictor()
            _PREDICTOR_CACHE["cpn"] = pred

        res = pred.predict(image_path, compute_closure=True, pixel_mm=pixel_mm,
                           scratch_yonu=scratch_yonu)

        yanit = {
            "n_cells": res["n_cells"],
            "coverage_ratio": res["coverage_ratio"],
            "cell_area_mean": res["cell_area_mean"],
            "cell_area_median": res["cell_area_median"],
            "score_mean": res["score_mean"],
            "score_min": res["score_min"],
            "image_shape": res["image_shape"],
            "scratch_yonu": scratch_yonu,
            "pixel_mm": pixel_mm,
            "device": str(pred.device),
            "input_image_base64": _jpg64(girdi_rgb),
        }

        # Modalite kapisi YOK (karar 0.3) — bos/yanlis goruntu bu yapilandirilmis
        # uyariyla yakalanir; closure/cizimler dejenere olacagi icin uretilmez.
        if res["n_cells"] == 0:
            yanit["closure"] = None
            yanit["uyari"] = ("Hucre tespit edilemedi — goruntuyu ve objektif "
                              "secimini kontrol edin.")
            return yanit

        seg_rgb, overlay_rgb = pred.seg_gorselleri(image_path, res)
        binary = res["_binary"]

        # ROI kusagi yarayi ICINE alir: dikey yara -> DIKEY kusak.
        analysis_rgb = draw_analysis(binary, dikey_kusak=(scratch_yonu == "dikey"))
        closure_rgb = draw_closure(binary, metrics=res.get("closure"),
                                   pixel_mm=pixel_mm)

        yanit.update({
            "closure": res.get("closure"),
            "seg_image_base64": _jpg64(seg_rgb),
            "overlay_image_base64": _jpg64(overlay_rgb),
            "analysis_image_base64": _jpg64(analysis_rgb),
            "closure_image_base64": _jpg64(closure_rgb),
        })
        # ⚠️ ESKI `closure_uyari` KALDIRILDI (2026-09-09): "metrikler dikey varsayimiyla
        # hesaplanir, yatayda yaklasiktir" diyordu; olcum TERSINI gosterdi (gap yatay-yara
        # konvansiyonuyla olculuyordu) ve dikey yarada SESSIZCE yanlis sayi uretiliyordu.
        # Artik iki yon de kendi ekseninde DOGRU hesaplanir -> uyaracak bir yaklasiklik yok.

        if yon_supheli(binary, scratch_yonu):
            # Metin yaprak modulde Turkce (mikroservis katalogsuz); gomulu ucta router istek diline cevirir.
            yanit["yon_supheli"] = True
            yanit["closure_uyari"] = ("Yara, seçilen yönde görünmüyor: 'Yara yönü' ayarını değiştirip yeniden analiz edin. "
                                      "Bu yönle ölçülen kapanma yaranın değil, çevresinin ölçüsüdür.")

        if explain:
            # XAI İKİNCİLDİR (kapi-paritesi: zarif düşüş TEK-KAYNAK burada —
            # router da pemf_ai_service de aynı davranışı alır): hata analizi DÜŞÜRMEZ.
            try:
                yanit.update(_xai_cpn_bellekte(pred, image_path, method=xai_method, labels=res.get("_labels")))
            except Exception as e:
                _LOG.warning("Scratch XAI üretilemedi (analiz etkilenmedi): %s",
                             e, exc_info=True)
                yanit["xai_error"] = "Açıklama üretilemedi"
        return yanit
    finally:
        _KILIT.release()


# AI1.X5: yalniz hucre tespitlerini ACIKLADIGI olculen yontemler (gercek CPN, 12a/12b, hedef = hucre skorlari toplami):
# hirescam lift 2,73/1,40 (varsayilan; hocanin v2si) · gradcam 2,90/1,44. CIKARILAN: gradcam++ 0,32/1,00 ve eigencam
# 0,06/0,51 (eski backbone hedefinde 0,99/1,15) hucreleri aciklamiyor; eski hedefte gradcam/gradcam++ BOS harita veriyordu.
GECERLI_XAI_YONTEMLERI = ("hirescam", "gradcam")


def isit() -> "str | None":
    """Modeli arka planda önceden yükle (soğuk-başlatma UX'i — plan v2 bulgu 12:
    872 MB'lik ilk yükleme istek anına bırakılırsa diğer uçları da bekletir).

    cell/ paketi ya da PT eksikse None döner ve loglar — servis çalışmaya devam eder.
    """
    try:
        with _KILIT:
            if "cpn" not in _PREDICTOR_CACHE:
                from pemf_ai import loading_gc

                with loading_gc.quiet():
                    _PREDICTOR_CACHE["cpn"] = CellSegmentationPredictor()
            return str(_PREDICTOR_CACHE["cpn"].device)
    except Exception as e:
        _LOG.info("scratch warmup atlandı (model/cell hazır değil): %s", e)
        return None


def durum() -> str:
    """INC-D-20 (SHP-15 bellek kolu): model belleğe yüklü mü — ``"hazir"`` · ``"hazirlaniyor"`` · ``"yok"``.

    "hazirlaniyor" = model henüz önbellekte DEĞİL ama tek-iş kilidi tutuluyor (ısıtma ya da ilk analiz modeli yüklüyor).
    Kilit BEKLENMEZ (yalnız okunur) — istek yolunu bloklamaz."""
    if "cpn" in _PREDICTOR_CACHE:
        return "hazir"
    return "hazirlaniyor" if _KILIT.locked() else "yok"


#: INC-B-36: bırakılan modelin belleğini işletim sistemine geri verdiren tur sayısı / bekleme / tetik boyu (float32 öğe).
_AYIRICI_TUR = 4
_AYIRICI_BEKLEME_SN = 1.0
_AYIRICI_BOY = 20_000_000


def _ayiriciyi_bosalt(torch) -> None:
    """Bırakılan modelin belleğini işletim sistemine geri verdir (torch CPU ayırıcısı).

    ÖLÇÜLDÜ (24-12, torch 2.1.2 CPU, Windows): ayırıcı (mimalloc) serbest bloğu kısa bir gecikmeden sonra, ancak SONRAKİ büyük ayırmada
    geri verir ve her seferinde bir bölümünü — model bırakılınca süreç 3901 MB'ta kalıyor, bekle + ayır turlarıyla 1540 MB'a iniyordu.
    Analiz / ısıtma başlarsa (tek-iş kilidi) durur: bellek zaten yeniden kullanılacak."""
    import time

    ayir = getattr(torch, "empty", None)
    if ayir is None:
        return
    for _ in range(_AYIRICI_TUR):
        time.sleep(_AYIRICI_BEKLEME_SN)
        if _KILIT.locked():
            return
        ayir(_AYIRICI_BOY)


def birak() -> bool:
    """INC-D-20 (SHP-15 bellek kolu, K-d13 (1)): yara modelini (CPN, ~2,5 GB özel bellek) bellekten BIRAK.

    Analiz ya da ısıtma sürüyorsa (tek-iş kilidi tutuluyor) HİÇBİR ŞEY yapmaz ve False döner — kilit BEKLENMEZ (çağıran
    boşta-bırakma zamanlayıcısı sonra yeniden dener). Model yüklü değilse False. Bırakınca önbellek boşalır, ``gc`` koşar
    (ŞART — ölçüldü: model başvuru döngüsü taşır, yalnız sayaçla bellekten çıkmaz; ~0,2 sn, bu yüzden çağıran sürüş sürerken
    ERTELER) ve torch zaten yüklüyse CUDA önbelleği boşaltılır, CPU ayırıcısı belleği geri verir (`_ayiriciyi_bosalt`, kilit
    dışında). torch burada İÇE AKTARILMAZ — A9: yeni ağır içe aktarma yok.
    Sonraki analiz / ısıtma modeli yeniden yükler (davranış bugünkü soğuk ilk analizle aynı)."""
    if not _KILIT.acquire(blocking=False):
        return False
    try:
        if _PREDICTOR_CACHE.pop("cpn", None) is None:
            return False
        import sys

        from pemf_ai import loading_gc

        loading_gc.collect()  # yuklemede dondurulan nesneler DAHIL (yoksa model bellekten cikmaz)
        torch = sys.modules.get("torch")
        if torch is not None:
            try:
                if torch.cuda.is_available():
                    torch.cuda.empty_cache()
            except Exception as e:  # bırakma bir KOLAYLIK — CUDA hatası analiz yolunu etkilemez
                _LOG.warning("Yara modeli bırakıldı ama CUDA önbelleği boşaltılamadı: %s", e)
        _LOG.info("Yara-kapanma modeli boşta kaldığı için bellekten bırakıldı.")
    finally:
        _KILIT.release()
    _ayiriciyi_bosalt(torch)
    return True
