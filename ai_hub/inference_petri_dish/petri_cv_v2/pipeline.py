# Author: mertaygn, cglrgrkn
"""pipeline.py — Petri Kuyucuk CV v2 (hocanin 2026-10-02 surumu; AI-2 2026-10-12 guii'ye YAMA olarak alindi).

v2 (hoca): 24'luk plaka IZGARA kipi (A1..D6, YOLO yalniz ipucu), goreli renk + kontrol kuyucuklu kanser siniflama,
`coord_frame` / `pemf_valid` / `warnings`. guii sertlestirmesi (v1'den 3 yollu birlestirme, taban = ata 2026-08-26):
makullik denetimi (tekil kip v1 kurali + plaka kipi kurali), YOLO oncesi kucultme + K olcekleme, cagri basina YOLO
esikleri, D1.100 gecersiz kesisim -> konum yok, D1.E07 piksel kipinde doz/mm2 yok, ONNX 640 aday uyarlamasi.

Kedi `inference_cat_organ` paterniyle birebir:
    - Kedi: YOLO + RTMPose -> 10 organ x,y,z cabin frame
    - Petri: YOLO11m-seg -> N kuyucuk x,y,z cabin frame (her biri!)

7 adim:
    1. cv2.undistort (kalibrasyon varsa)
    2. ArUco PnP -> CabinPose (varsa)
    3. YOLO11m-seg -> list[PetriDetection] (N kuyucuk)
    4. Kalibrasyon mm/px:
         A) ArUco varsa -> ray-plane intersection
         B) --petri-diameter-cm verilirse -> cap * 10 / bbox_max
         C) Default -> piksel mod (referans: en buyuk kuyucuk merkezi)
    5. Her kuyucuk icin organ_id (HSV mavi varsa kanser, yoksa saglikli)
    6. (Y369, sahip 04-12: hocanin EM doz modeli PetriPredictor SILINDI — D / P / E alanlari BOS kalir)
    7. JSON + 7-panel TR/EN overlay (her kuyucuk numarali: W1, W2, ...)
"""
from __future__ import annotations
import json
import os
import sys
import time
from dataclasses import dataclass, field, asdict
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from .cabin_config import CabinConfig, load_cabin_config
from .coord_transform import (
    CameraIntrinsics, CabinPose,
    detect_aruco_marker, solve_cabin_pose, pixel_to_cabin_mm, KesisimGecersiz,
    undistort_image, approx_intrinsics_from_marker, isaret_ters_mi, olcekli_intrinsics,
)
from ...cv_ortak.pemf_kapisi import ISARET_TERS_METNI
from ...cv_ortak import sabit_duzlem as _sd
from .petri_detector import PetriYoloDetector, PetriDetection
from .color_segment import (segment_cancer_in_petri, classify_plate_wells,
                            Region, TUMOR, HEALTHY)
from .plate_grid import PLATE_SPECS, detect_plate_wells, detect_plate_wells_kademeli
from . import render as rd
# MAKULLIK DENETIMI (2026-08-06, sahip bildirimi): fantom fotografi bu boru hattinda sessizce
# "2 kuyucuk, 1 kanser" uretiyordu. Denetim ROUTER'da DEGIL burada durmali; cunku
# PEMF_AI_SERVICE_URL tanimliyken istek GPU mikroservisine gider ve apps/backend/servers/ai_router.py hic
# calismaz (bkz. ..plausibility docstring).
from .. import plausibility as _plaus




def _json_safe(o):
    """JSON-uyumlu: NaN/inf -> None, numpy -> Python (FastAPI/strict JSON icin)."""
    import math
    if isinstance(o, dict):
        return {str(k): _json_safe(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [_json_safe(v) for v in o]
    if isinstance(o, np.ndarray):
        return _json_safe(o.tolist())
    if isinstance(o, (np.floating, float)):
        f = float(o)
        return None if (math.isnan(f) or math.isinf(f)) else f
    if isinstance(o, (np.integer,)):
        return int(o)
    if isinstance(o, np.bool_):
        return bool(o)
    return o


@dataclass
class WellPrediction:
    """Tek bir kuyucuk + tahmin sonuclari (kedi'deki organ_pred gibi)."""
    well_id: str                                  # "W1", ... / plaka: "A1".."D6"
    organ_id: int                                 # 0=saglikli, 1=kanserli
    label: str                                    # "healthy" / "cancer"
    conf: float                                   # YOLO conf
    reliability: float                            # solidity * conf (kedi gibi)
    centroid_px: tuple[float, float]
    # D1.100 (B-5.16 · İG-5.72): ArUco kipinde geçersiz kesişim → konum ÜRETİLMEZ (None + `konum_hatasi`), doz yok.
    centroid_cabin_mm: tuple[float, float, float] | None
    centroid_cabin_cm: tuple[float, float, float] | None
    bbox_px: tuple[int, int, int, int]            # x, y, w, h
    area_px: int
    # D1.E07 (İG-5.76): PİKSEL kipinde (ölçek yok) None — eskiden px² "mm²" diye yazılıyordu.
    area_mm2: float | None
    n_cancer_pixels: int = 0                      # HSV mavi piksel sayisi
    # Kontur (simplifie, kedi `segmentation.mask_xy` gibi):
    mask_xy: list[list[float]] = field(default_factory=list)
    D: list[float] = field(default_factory=list)
    P: list[float] = field(default_factory=list)
    # Y369: EM doz modeli silindi → D / P / E HİÇ hesaplanmaz (boş / None; 0.0 "hesaplandı, sıfır" diye okunurdu — Y6).
    E_healthy: float | None = None
    E_cancer: float | None = None
    E_avg: float | None = None
    konum_hatasi: str | None = None
    source: str = "yolo"                          # plaka: yolo / hough / grid
    # Plaka modu (goreli renk siniflandirma + plaka cercevesi):
    plate_mm: tuple[float, float] | None = None   # A1 = (0,0), ArUco modunda da dolu
    blue_frac: float | None = None                # maske icinde mavi HSV orani
    lab_b: float | None = None                    # medyan Lab b* (negatif = mavi)
    delta_b: float | None = None                  # lab_b - plaka medyani
    cancer_reasons: list[str] = field(default_factory=list)


@dataclass
class PipelineResult:
    schema_version: str = "v3.3"           # +coord_frame, pemf_valid, classification, warnings
    success: bool = False
    timestamp: float = 0.0
    cabin_id: str = ""
    image_name: str = ""
    n_wells: int = 0
    n_cancer: int = 0
    n_healthy: int = 0
    method: str = ""                       # "aruco_pnp" / "plate_grid" / "petri_diameter" / "pixel"
    mm_per_px: float = 1.0
    cabin_pose: dict[str, Any] = field(default_factory=dict)
    camera_calib: dict[str, Any] = field(default_factory=dict)
    # Kedi paterninden yeni alanlar:
    R_matrix: list[list[float]] = field(default_factory=list)        # cabin <- marker rotation
    pnp_fit: dict[str, Any] = field(default_factory=dict)            # yaw/pitch/roll/residual
    plate: dict[str, Any] = field(default_factory=dict)              # plate_grid ozeti
    # v2: koordinat cercevesi + PEMF gecerliligi + siniflandirma + toplu uyarilar
    coord_frame: str = ""                  # cabin_aruco / cabin_placement / plate / pixel
    pemf_valid: bool = False               # tahmin girdisi gercek kabin koordinati mi
    classification: dict[str, Any] = field(default_factory=dict)
    warnings: list[str] = field(default_factory=list)
    wells: list[WellPrediction] = field(default_factory=list)
    timing_ms: dict[str, float] = field(default_factory=dict)
    error: str | None = None
    # Makullik olcumleri (dairesellik/conf/alan-orani + oy). YENI ALAN, geriye-uyumlu: mevcut
    # JSON tuketicileri (frontend, ai_service) bilmedigi alani yok sayar. Reddedilen istekte
    # ayrica "message" tasir → ai_router bunu 422 govdesinde kullaniciya aynen gosterir.
    plausibility: dict[str, Any] = field(default_factory=dict)
    #: Kucultme uygulandiysa {"from":[w,h],"to":[w,h],"max":N} — uygulanmadiysa BOS.
    resize: dict[str, Any] = field(default_factory=dict)
    #: Bu sonucu ureten ETKIN YOLO ayarlari (arayuzden ayarlanabilir) — denetim izi.
    yolo_ayar: dict[str, Any] = field(default_factory=dict)
    #: T3 · Y189: KOSULSUZ kip (analizi kesen engeller uyariya dondu; `kosulsuz_*` uyarilari ne atlandigini soyler).
    kosulsuz: bool = False
    #: KD · Y258: SABIT DUZLEM kalibrasyonu ozeti (kip, gecerli, engeller, sahne / kuyu araligi olcumleri) — kalibrasyon dosyasi
    #: yoksa BOS (ArUco kipi). YALNIZ EK alan.
    kalibrasyon: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict:
        d = {k: v for k, v in self.__dict__.items() if k != "wells"}
        d["wells"] = [asdict(w) for w in self.wells]
        return _json_safe(d)


class PetriCvPipeline:
    """YOLO11m-seg ile N kuyucuk + cabin-frame x,y,z (kedi paterni).

    Kedi organ tahminine paralel: her organa x,y,z, her kuyucuga x,y,z.
    """

    def __init__(self, cfg: CabinConfig | str | os.PathLike | None = None,
                 *, petri_diameter_cm: float | None = None,
                 yolo_model_path: str | os.PathLike | None = None,
                 yolo_conf: float = 0.6,  # T3 · Y191 (sahip 2026-10-24): 0.25 → 0.6 — TEK KAYNAK (petri_ayar okur)
                 yolo_iou: float = 0.7,
                 yolo_imgsz: int = 640,
                 yolo_device: str = "auto",
                 cancer_pixel_threshold: int = 30,
                 resize_max: int | None = None,
                 plaus_esikler: dict | None = None,
                 plaus_guard: bool | None = None,
                 plate_type: int | None = None,
                 cancer_frac: float | None = None,
                 cancer_db: float | None = None,
                 a1_corner: str | None = None,
                 control_healthy: list[str] | None = None,
                 control_cancer: list[str] | None = None,
                 a1_cabin_mm: list[float] | None = None,
                 kosulsuz: bool = False,
                 kuyu_skor_esigi: float = 0.6,  # T3 · Y191b — TEK KAYNAK (petri_ayar okur); 0 = kapali
                 duzlem=None,
                 kamera_indeksi: int | None = None):
        """Plaka parametreleri None ise YAML `multiwell:` bolumunden alinir
        (CLI > YAML > varsayilan). plate_type=0 -> plaka modu kapali (tekil petri / YOLO).
        kosulsuz (T3 · Y189, sahip + Cağlar Hoca): analizi KESEN iki engel uyariya doner — plaka izgarasi kurulamazsa
        (`plate_not_found`) modelin HAM YOLO kuyucuk tespiti gosterilir, makullik reddi (`not_a_petri_plate`) analizi
        bitirmez. Varsayilan False = davranis AYNI. YALNIZ gercek True acar (dogruluk degeri tasiyan baska nesne acmaz).
        duzlem (KD · Y258): `cv_ortak.sabit_duzlem.yukle(veri_koku)` ciktisi (kal, hata). Dosya VARSA (ya da bozuksa) ArUco ARANMAZ,
        konum sabit duzlem kalibrasyonundan; None ya da (None, None) = bugunku ArUco kipi. kamera_indeksi: karenin geldigi kabin
        kamerasi (kalibrasyon kamerasiyla karsilastirilir; None = bilinmiyor, karsilastirilmaz)."""
        self.kosulsuz = kosulsuz is True
        self.kuyu_skor_esigi = float(kuyu_skor_esigi)
        self.duzlem = duzlem
        self.kamera_indeksi = kamera_indeksi
        #: OTB T-7: seansta sabit numune referansi varken Hough kuyu araligi sapmasi ENGEL degil UYARI (saglayici acar; varsayilan AYNEN).
        self.kuyu_araligi_uyari = False
        #: Y306: saglayicinin kuyu araligi ORTANCA penceresi (`sabit_duzlem.kuyu_araligi_ortancasi`); None = karar bu karenin olcumuyle (AYNEN).
        self.kuyu_araligi_penceresi = None
        #: KD-2: karenin geldiği kabin kamerasının KİMLİĞİ (ad + VID/PID + aygıt yolu) — bilinirse indeks yerine bu karşılaştırılır.
        self.kamera_kimligi = None
        if isinstance(cfg, CabinConfig):
            self.cfg = cfg
        else:
            self.cfg = load_cabin_config(cfg)
        mw = self.cfg.multiwell
        self.petri_diameter_cm = petri_diameter_cm
        # Cok kuyucuklu plaka (24/12/48/96): izgara tabanli tespit
        self.plate_type = (mw.plate_type if plate_type is None else plate_type) or None
        self.a1_corner = a1_corner or mw.a1_corner
        # Plaka modu kanser esikleri (goreli; bkz. color_segment.classify_plate_wells)
        self.cancer_frac = mw.cancer_frac if cancer_frac is None else cancer_frac
        self.cancer_db = mw.cancer_db if cancer_db is None else cancer_db
        self.cancer_abs_b = mw.cancer_abs_b
        self.control_healthy = [w.upper() for w in (control_healthy if control_healthy
                                                     is not None else mw.control_healthy)]
        self.control_cancer = [w.upper() for w in (control_cancer if control_cancer
                                                   is not None else mw.control_cancer)]
        # PEMF icin plakanin kabin konumu (ArUco yoksa)
        self.a1_cabin_mm = a1_cabin_mm if a1_cabin_mm is not None else mw.a1_cabin_mm
        self.col_axis = np.asarray(mw.col_axis_cabin, dtype=np.float64)
        self.row_axis = np.asarray(mw.row_axis_cabin, dtype=np.float64)
        # Kuyucuk icinde >= bu kadar mavi piksel varsa kanser
        self.cancer_pixel_threshold = cancer_pixel_threshold
        # ISTEK BASINA ayarlar (arayuzden gelir). Dedektor onbellekte PAYLASILDIGI icin
        # conf/iou nesneye YAZILMAZ, `detect()`e cagri basina gecirilir.
        self._yolo_conf = float(yolo_conf)
        self._yolo_iou = float(yolo_iou)
        #: Uzun kenar bu degeri asarsa goruntu KUCULTULUR (0/None = kapali).
        self.resize_max = int(resize_max) if resize_max else None
        self._plaus_esikler = dict(plaus_esikler) if plaus_esikler else None
        self._plaus_guard = plaus_guard

        self.intrinsics: CameraIntrinsics | None = None
        self._approx_intrinsics = False
        if self.cfg.has_intrinsics():
            self.intrinsics = CameraIntrinsics.from_npz(
                str(self.cfg.intrinsics_path()))

        # YOLO detector (ZORUNLU, kedi paterni)
        self.yolo = PetriYoloDetector(
            model_path=yolo_model_path,
            conf=yolo_conf, iou=yolo_iou,
            imgsz=yolo_imgsz, device=yolo_device,
        )

    def _olcekli_intrinsics(self, w: int, h: int) -> None:
        """Yuklenen K matrisini goruntu cozunurlugune OLCEKLE.

        ⚠️ ZORUNLU (2026-09-09): `intrinsics_npz` bir dosyadan gelirse K, KALIBRASYON
        cozunurlugune aittir (fx, fy, cx, cy piksel birimindedir). Goruntu baska bir
        cozunurlukteyse — resize eklendigi icin ARTIK SIK — olceklenmemis K ile solvePnP
        SESSIZCE yanlis 3B koordinat uretir. Yakin-tespit: `approx_intrinsics_from_marker`
        yolu K'yi goruntuden turettigi icin bu sorundan etkilenmez; bu yuzden ariza yalniz
        gercek kalibrasyon dosyasi konuldugunda ortaya cikardi.
        """
        if self.intrinsics is None:
            return
        # TD4: kural ortak işlevde (fantom v3 de kullanır — orada eksikti). T2D-2: kenar oranı farklıysa None → yaklaşık K.
        self.intrinsics = olcekli_intrinsics(self.intrinsics, w, h)

    def _ensure_intrinsics(self, image_bgr: np.ndarray) -> bool:
        if self.intrinsics is not None:
            h, w = image_bgr.shape[:2]
            self._olcekli_intrinsics(w, h)
            if self.intrinsics is not None:
                return True
        approx = approx_intrinsics_from_marker(image_bgr, self.cfg)
        if approx is None:
            h, w = image_bgr.shape[:2]
            f = float(max(h, w))
            K = np.array([[f, 0, w / 2.0], [0, f, h / 2.0], [0, 0, 1.0]],
                         dtype=np.float64)
            D = np.zeros(5, dtype=np.float64)
            self.intrinsics = CameraIntrinsics(K, D, (w, h), float("nan"))
            self._approx_intrinsics = True
            return True
        self.intrinsics = approx
        self._approx_intrinsics = True
        return True

    def _count_cancer_pixels(self, image_bgr: np.ndarray,
                             mask: np.ndarray) -> int:
        """Kuyucuk mask icinde mavi piksel sayisi (HSV cancer_blue)."""
        hsv = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2HSV)
        lo, hi = self.cfg.segmentation.cancer_blue.as_lower_upper()
        m_blue = cv2.inRange(hsv, lo, hi)
        m_blue = cv2.bitwise_and(m_blue, mask)
        return int((m_blue > 0).sum())

    @staticmethod
    def _rvec_to_euler_deg(rvec: np.ndarray) -> tuple[float, float, float]:
        """Rodrigues rvec -> yaw, pitch, roll (deg). Kedi pnp_fit gibi."""
        R, _ = cv2.Rodrigues(rvec)
        # ZYX intrinsic (yaw=Z, pitch=Y, roll=X)
        sy = float(np.sqrt(R[0, 0] ** 2 + R[1, 0] ** 2))
        if sy > 1e-6:
            yaw = float(np.degrees(np.arctan2(R[1, 0], R[0, 0])))
            pitch = float(np.degrees(np.arctan2(-R[2, 0], sy)))
            roll = float(np.degrees(np.arctan2(R[2, 1], R[2, 2])))
        else:
            yaw = float(np.degrees(np.arctan2(-R[1, 2], R[1, 1])))
            pitch = float(np.degrees(np.arctan2(-R[2, 0], sy)))
            roll = 0.0
        return yaw, pitch, roll

    @staticmethod
    def _contour_simplify(contour: np.ndarray, *,
                          max_pts: int = 80,
                          epsilon_frac: float = 0.003,
                          ) -> list[list[float]]:
        """Contour'u kedi `mask_xy` formati gibi sade nokta listesine cevir.

        approxPolyDP ile dusur; sonra hala fazlaysa downsample.
        """
        if len(contour) == 0:
            return []
        peri = float(cv2.arcLength(contour, True))
        if peri <= 0:
            return []
        approx = cv2.approxPolyDP(contour, epsilon_frac * peri, True)
        pts = approx.reshape(-1, 2)
        if len(pts) > max_pts:
            step = max(1, len(pts) // max_pts)
            pts = pts[::step]
        return [[float(p[0]), float(p[1])] for p in pts]

    def process_image(self, image_bgr: np.ndarray,
                      *, image_name: str = "",
                      ) -> tuple[PipelineResult, dict]:
        t0 = time.perf_counter()
        result = PipelineResult(success=False, timestamp=time.time(),
                                cabin_id=self.cfg.cabin_id,
                                image_name=image_name, kosulsuz=self.kosulsuz)
        timings: dict[str, float] = {}
        ctx: dict = {"img_und": None, "detections": None,
                     "cabin_pose": None, "marker": None}

        # KD: sabit duzlem kalibrasyonu ORIJINAL kare boyutuna gore yapilir (kucultme oncesi).
        orijinal_wh = (int(image_bgr.shape[1]), int(image_bgr.shape[0]))
        # 0) RESIZE — YOLO girdisi 640x640'a SABIT export edilmis; 4032 px'lik bir telefon
        # fotografinda kuyucuklar o boyuta inince tespit edilemiyor (olculdu). Kucultme
        # OLCEK-GUVENLIDIR cunku petri olcegi GORUNTUNUN ICINDEN gelir (kuyu capi ya da
        # kabin isareti) ve kalibrasyon K'si `_olcekli_intrinsics` ile birlikte olceklenir.
        if self.resize_max:
            h0, w0 = image_bgr.shape[:2]
            if max(h0, w0) > self.resize_max:
                o = float(self.resize_max) / float(max(h0, w0))
                image_bgr = cv2.resize(image_bgr, (max(1, int(round(w0 * o))), max(1, int(round(h0 * o)))),
                                       interpolation=cv2.INTER_AREA)
                result.resize = {"from": [w0, h0], "to": [image_bgr.shape[1], image_bgr.shape[0]],
                                 "max": int(self.resize_max)}

        # 1a) KD · SABIT DUZLEM kipi: kalibrasyon dosyasi VARSA (bozuk olsa bile) ArUco ARANMAZ — kamera durusu kalibrasyondan.
        # Bozuk / kamera farkli → konum URETILMEZ (fail-closed; ArUco'ya sessiz dusus YOK). Kare, kalibrasyonun K / D'siyle duzeltilir.
        kd = self._duzlem_hazirla(orijinal_wh)
        if kd is not None and kd.harita is not None:
            self.intrinsics = CameraIntrinsics(kd.harita.K, kd.harita.D, kd.harita.boyut, float("nan"))
            self._approx_intrinsics = False
        self._ensure_intrinsics(image_bgr)
        result.camera_calib = {
            "K": self.intrinsics.K.tolist(),
            "D": self.intrinsics.D.tolist(),
            "image_size": list(self.intrinsics.image_size),
            "rms": self.intrinsics.rms,
            "approx": self._approx_intrinsics,
        }

        # 1) Undistort
        t1 = time.perf_counter()
        img_und = undistort_image(image_bgr, self.intrinsics)
        timings["undistort"] = (time.perf_counter() - t1) * 1000
        ctx["img_und"] = img_und

        olcek = float(img_und.shape[1]) / float(orijinal_wh[0]) if orijinal_wh[0] else 1.0

        # 2) ArUco PnP
        t1 = time.perf_counter()
        marker_det = detect_aruco_marker(img_und, self.cfg.aruco) if kd is None else None
        cabin_pose = None
        if marker_det is not None:
            cabin_pose = solve_cabin_pose(
                img_und, self.intrinsics,
                self.cfg.aruco, self.cfg.geometry, self.cfg.pnp,
            )
            if cabin_pose is not None:
                # Kedi paterni: tvec + R_matrix + Euler aci + reproj
                yaw, pitch, roll = self._rvec_to_euler_deg(cabin_pose.rvec)
                result.cabin_pose = {
                    "marker_id": cabin_pose.marker_id,
                    "tvec_mm": cabin_pose.tvec.flatten().tolist(),
                    "reproj_error_px": cabin_pose.reproj_error_px,
                }
                # Kedi `R_matrix` + `pnp_fit` alanlari
                result.R_matrix = cabin_pose.R.tolist()
                # TD4: ters takılı işaret (kâğıt 180°) → kabin X / Y aynalanır; uyarı pemf kapısında ENGELLEYİCİ.
                if isaret_ters_mi(cabin_pose, self.cfg):
                    result.warnings.append(f"marker_upside_down: {ISARET_TERS_METNI}")
                result.pnp_fit = {
                    "yaw_deg": yaw,
                    "pitch_deg": pitch,
                    "roll_deg": roll,
                    "residual_px": cabin_pose.reproj_error_px,
                    "marker_id": cabin_pose.marker_id,
                    "marker_pos_cabin_mm": cabin_pose.marker_pos_cabin_mm.tolist(),
                    "rvec": cabin_pose.rvec.flatten().tolist(),
                }
                ctx["cabin_pose"] = cabin_pose
                ctx["marker"] = {
                    "marker_id": cabin_pose.marker_id,
                    "corners_px": marker_det.corners_px.tolist(),
                }
        timings["aruco"] = (time.perf_counter() - t1) * 1000

        # 3) YOLO11m-seg — TUM kuyucuklar
        t1 = time.perf_counter()
        grid = None
        if self.plate_type:
            # Plaka modu: pembe bolge + YOLO/Hough adaylari + izgara homografisi
            izgara_kw = dict(yolo=self.yolo, a1_corner=self._a1_kosesi(kd),
                             izgara_denetimi=self._izgara_olcek_denetimi(kd, olcek))
            if kd is not None and kd.harita is not None and kd.gecerli:
                # TE-6b (istem 120 R3): fazla isikta besiyeri maskesi plakanin bir parcasina iner → varsayilan maskeli izgara geometri
                # kapisindan (KA KP1) gecmezse gevsek maskeyle yeniden kurulur; kabul YALNIZ ayni kapidan gecen izgara (kapi AYNEN).
                # Gevsek kademe ilk homografisi plaka olcusune makul degilse pahali izgarayi kurmaz (tur suresi — 8 sn tolerans STOP'u).
                grid = detect_plate_wells_kademeli(
                    img_und, self.plate_type,
                    kabul=lambda g: self._plaka_geometri_denetimi(kd, g, olcek)["gecti"],
                    on_kabul=lambda H, kuyu: self._plaka_on_olcusu(kd, H, kuyu, olcek), **izgara_kw)
            else:
                grid = detect_plate_wells(img_und, self.plate_type, **izgara_kw)
            geometri = self._plaka_geometri_denetimi(kd, grid, olcek)
            if geometri is not None and not geometri["gecti"]:
                # KA KP1: dis dortgen 24'luk plaka olcusunde degil → izgara KURULMAMIS sayilir (kuyu / hedef URETILMEZ)
                grid.success, grid.error, grid.detections = False, "plate_geometry", []
            result.plate = grid.to_dict()
            result.plate["geometri"] = geometri
            dets = grid.detections
            timings["plate_grid"] = (time.perf_counter() - t1) * 1000
        else:
            # ⚠️ conf/iou CAGRI BASINA: paylasilan onbellekli dedektorun alanini yazmak
            # es-zamanli ikinci analizin esigini degistirirdi.
            dets = self.yolo.detect(img_und, conf=self._yolo_conf, iou=self._yolo_iou)
            timings["yolo_detect"] = (time.perf_counter() - t1) * 1000
        if not dets and grid is not None and self.kosulsuz and grid.error != "plate_geometry":
            # KA KP1: geometri reddi KOSULSUZDA da kesin — ham YOLO'ya dusulmez (yanlis olcekli plakada kuyu araligi denetimi de kaybolurdu)
            # T3 · Y189 KOSULSUZ: plaka izgarasi kurulamadi (pembe bolge yok vb.) → modelin HAM kuyucuk tespiti (tekil kip yolu).
            result.warnings.append(f"kosulsuz_plaka_yok: {grid.error} - plaka izgarasi kurulamadi, ham YOLO kuyucuk tespiti")
            grid = None
            dets = self.yolo.detect(img_und, conf=self._yolo_conf, iou=self._yolo_iou)
            timings["yolo_detect"] = (time.perf_counter() - t1) * 1000
        if not dets:
            result.error = (grid.error if grid is not None
                            else "yolo_no_well_detected")
            result.timing_ms = timings
            result.timing_ms["total"] = (time.perf_counter() - t0) * 1000
            return result, ctx

        # 3b) MAKULLIK DENETIMI — "tespit VAR" ile "PETRI tespiti var" ayni sey degil.
        # YOLO fantom fotografinda da 2 nesne buluyordu; bu kod olmadan boru hatti onlar icin
        # PetriPredictor'i calistirip E_cancer/D/P uretiyor ve success=True donuyordu. Karar
        # RESIM DUZEYINDE (medyan + 2-of-3 oy); kuyu listesi BUDANMAZ — mesru kuyucuklarin
        # bireysel conf'u 0.42'ye kadar dusebiliyor, tek tek eleme gercek kuyulari sessizce yutar.
        # AI-2: PLAKA kipinde kuyucuklar cizilen izgaradir (dairesellik ~1) -> tekil kipin uc sinyali anlamsiz; ayri kural
        # (ECC + dogrulanmis aday; olculdu, bkz. plausibility.analyze_plate). Tekil kip v1 kuralini aynen kullanir.
        t1 = time.perf_counter()
        h_img, w_img = img_und.shape[:2]
        if grid is not None:
            ok_plaus, plaus_metrics = _plaus.evaluate_plate(result.plate, self._plaus_guard)
        else:
            ok_plaus, plaus_metrics = _plaus.evaluate(
                [d.contour for d in dets], [d.conf for d in dets],
                float(h_img) * float(w_img),
                self._plaus_esikler, self._plaus_guard)
        timings["plausibility"] = (time.perf_counter() - t1) * 1000
        result.plausibility = plaus_metrics
        result.yolo_ayar = {"conf": self._yolo_conf, "iou": self._yolo_iou,
                            "imgsz": int(getattr(self.yolo, "imgsz", 0) or 0),
                            "plate_type": int(self.plate_type or 0)}
        if grid is not None:
            # Plaka kipinde YOLO yalniz IPUCU: aday kirpintisi boyutu ve sayisi (ONNX 640 uyarlamasi GIZLENMEZ).
            from .plate_grid import aday_imgsz as _aday_imgsz

            result.yolo_ayar["aday_imgsz"] = _aday_imgsz(self.yolo)
            result.yolo_ayar["n_yolo_candidates"] = result.plate.get("n_yolo_candidates")
        if not ok_plaus and self.kosulsuz:
            # T3 · Y189 KOSULSUZ: makullik reddi analizi BITIRMEZ — uyari olarak tasinir (olcumler `plausibility`de).
            result.warnings.append(f"kosulsuz_makullik: {_plaus.PETRI_REJECT} - makullik denetimi reddetti, analiz surduruldu")
        elif not ok_plaus:
            # Mevcut erken-cikis deseni (yolo_no_well_detected gibi); ai_router bu hatayi
            # 200/"no_detection" YERINE 422 + anlasilir Turkce mesaja cevirir.
            result.error = _plaus.PETRI_REJECT
            result.timing_ms = timings
            result.timing_ms["total"] = (time.perf_counter() - t0) * 1000
            return result, ctx
        if grid is not None:
            # T3 · Y191b: esik alti izgara hucresi kuyu SAYILMAZ (makullik karari izgara duzeyinde, bundan ONCE verildi).
            dets = self._kuyu_skoru_suz(grid, result)
            if not dets:
                result.error = "plate_wells_below_score"
                result.timing_ms = timings
                result.timing_ms["total"] = (time.perf_counter() - t0) * 1000
                return result, ctx
        # Sirali kopyayi ctx'e ekle (render sirasinda wells ile esle)
        # Not: sirali alti _sorted, asagida atanir

        # 3c) KD · SABIT DUZLEM denetimleri (fail-closed): sabit sahne kaymasi (plaka maskeli) + kuyu araligi 19,3 mm (%3).
        if kd is not None:
            t1 = time.perf_counter()
            self._duzlem_denetle(kd, img_und, grid, dets, olcek)
            timings["sabit_duzlem"] = (time.perf_counter() - t1) * 1000

        # 4) Kalibrasyon mm/px (en buyuk kuyucuk referans)
        primary = max(dets, key=lambda d: d.area_px)
        x1, y1, x2, y2 = primary.bbox_xyxy
        bbox_max = max(x2 - x1, y2 - y1)
        if kd is not None:
            # KD: perspektif-dogru kabin konumu sabit duzlem kalibrasyonundan (tek bir mm/px yok — ArUco gibi).
            result.method = "sabit_duzlem"
            result.mm_per_px = 0.0
        elif cabin_pose is not None:
            result.method = "aruco_pnp"
            result.mm_per_px = 0.0
        elif grid is not None:
            # Bilinen kuyucuk araligindan (19.3 mm @24'luk) -> perspektif-dogru
            result.method = "plate_grid"
            result.mm_per_px = grid.mm_per_px
        elif self.petri_diameter_cm is not None:
            result.method = "petri_diameter"
            result.mm_per_px = (self.petri_diameter_cm * 10.0) / max(bbox_max, 1.0)
        else:
            result.method = "pixel"
            result.mm_per_px = 1.0

        # Referans nokta (piksel modunda): en buyuk kuyucuk merkezi
        # = "origin" sayilir (cabin frame'de 0,0)
        ref_cx, ref_cy = primary.centroid_px

        H_inv = (np.linalg.inv(grid.H_img_from_plate)
                 if grid is not None and cabin_pose is None and kd is None else None)
        placement = (np.asarray(self.a1_cabin_mm, dtype=np.float64)
                     if H_inv is not None and self.a1_cabin_mm is not None else None)

        # Koordinat cercevesi: PEMF modeli KABIN cercevesinde egitildi
        # (egitim x,y,z ort ~ (37,-2,-45) mm, std ~ (141,176,111)). Plaka ya da
        # piksel cercevesindeki koordinatla tahmin fiziksel olarak anlamsizdir.
        if kd is not None:
            # KD: `pemf_valid` YALNIZ denetimler gecince (kalibrasyon saglam, ayni kamera / cozunurluk, sahne ve kuyu araligi).
            result.coord_frame, result.pemf_valid = "cabin_plane", kd.gecerli
            result.warnings.extend(kd.engeller + kd.uyarilar)
            result.kalibrasyon = kd.ozet()
        elif cabin_pose is not None:
            result.coord_frame, result.pemf_valid = "cabin_aruco", True
        elif placement is not None:
            result.coord_frame, result.pemf_valid = "cabin_placement", True
        elif H_inv is not None:
            result.coord_frame, result.pemf_valid = "plate", False
        else:
            result.coord_frame, result.pemf_valid = result.method, False
        if not result.pemf_valid and kd is None:
            result.warnings.append(
                "pemf_frame_unknown: kabin konumu yok (ArUco veya multiwell.placement."
                "a1_cabin_mm) - D/P/E tahminleri fiziksel olarak gecersiz")
        hedef_y = self._petri_hedef_y_mm(kd)

        def _to_mm(px: tuple[float, float]) -> tuple[float, float, float]:
            if kd is not None:
                # KD: izgara KUYU AGZINI (plaka ust yuzu) gosterir — X / Z o duzlemden, hedef Y = kuyu tabani (hucreler; dikey kuyu).
                if not kd.gecerli:
                    raise KesisimGecersiz(kd.engeller[0] if kd.engeller else "sabit duzlem kalibrasyonu gecersiz")
                q = kd.harita.kabin_noktasi((px[0] / olcek, px[1] / olcek), kd.harita.numune_y_mm)
                v = (float(q[0]), float(hedef_y), float(q[2]))
                if not _sd.kabin_icinde_mi(v, kd.harita.ext_cm):
                    raise KesisimGecersiz(f"hedef kabin DISINDA {tuple(round(a, 1) for a in v)} mm")
                return v
            if cabin_pose is not None:
                v = pixel_to_cabin_mm(px, cabin_pose, self.intrinsics, self.cfg)
                return float(v[0]), float(v[1]), float(v[2])
            if H_inv is not None:
                q = cv2.perspectiveTransform(
                    np.array([[px]], dtype=np.float64), H_inv)[0, 0]
                if placement is not None:
                    # Sabit tutucu: A1 kabin konumu + plaka eksenleri (y = satir yonu)
                    v = placement + q[0] * self.col_axis + q[1] * self.row_axis
                    return float(v[0]), float(v[1]), float(v[2])
                # Plaka cercevesi: A1 = origin, x = sutun yonu, y yukari (Y flip)
                return float(q[0]), float(-q[1]), 0.0
            dx = (px[0] - ref_cx) * result.mm_per_px
            dy = (ref_cy - px[1]) * result.mm_per_px        # Y flip
            return float(dx), float(dy), 0.0

        def _contour_area_mm2(contour: np.ndarray) -> float:
            """Contour noktalarini cabin frame'e cevir, mm^2 alan hesapla.

            ArUco modunda: ray-plane intersection ile her nokta dogru cabin mm
            Diger modlarda: area_px * mm_per_px^2 (sabit oran)
            """
            if cabin_pose is None and H_inv is None and kd is None:
                # Sabit mm/px: hızlı formul
                area_px = float(cv2.contourArea(contour))
                return area_px * (result.mm_per_px ** 2)
            # ArUco / plaka: contour'u alt-orneklemden mm cercevesine cevir
            n_pts = len(contour)
            step = max(1, n_pts // 40)        # ~40 nokta yeter
            pts_cabin = []
            for i in range(0, n_pts, step):
                p = contour[i][0]
                x_mm, y_mm, z_mm = _to_mm((float(p[0]), float(p[1])))
                # KD: yatay duzlemde alan X-Z'de (Y sabit).
                pts_cabin.append([x_mm, z_mm] if kd is not None else [x_mm, y_mm])
            if len(pts_cabin) < 3:
                return 0.0
            arr = np.array(pts_cabin, dtype=np.float32)
            return float(abs(cv2.contourArea(arr)))

        # 5+6) HER KUYUCUK icin: HSV kanser kontrol (Y369: doz modeli yok)
        t1 = time.perf_counter()
        # ⚠️ D1.E07 (İG-5.76): PİKSEL kipinde (ölçek yok) koordinat piksel farkıdır — alan mm² sayılmaz. ArUco ve petri
        # çapı kipleri fiziksel ölçek taşır.
        _fiziksel_olcek = result.method != "pixel"

        # YOLO sonuclari sol-ust -> sag-alt sirala (well_id atamasi icin)
        if grid is not None:
            dets_sorted = dets          # izgara sirasi: A1, A2, ..., D6
        else:
            dets_sorted = sorted(dets, key=lambda d: (d.centroid_px[1] // 50,
                                                      d.centroid_px[0]))
        ctx["detections"] = dets_sorted   # render icin wells ile ayni sirada

        colors = None
        if grid is not None:
            colors, cls_info = classify_plate_wells(
                img_und, self.cfg.segmentation, [d.mask for d in dets_sorted],
                well_ids=grid.well_ids,
                frac_thr=self.cancer_frac, db_thr=self.cancer_db,
                abs_b_thr=self.cancer_abs_b,
                control_healthy=self.control_healthy,
                control_cancer=self.control_cancer)
            result.classification = cls_info
            result.warnings.extend(cls_info["qc"])

        for i, det in enumerate(dets_sorted, 1):
            well_id = grid.well_ids[i - 1] if grid is not None else f"W{i}"
            # Kanser tespiti: HSV mavi piksel sayisi (plaka modunda goreli renk)
            n_cancer = self._count_cancer_pixels(img_und, det.mask)
            if colors is not None:
                organ_id = TUMOR if colors[i - 1].is_cancer else HEALTHY
            else:
                organ_id = TUMOR if n_cancer >= self.cancer_pixel_threshold else HEALTHY
            label = "cancer" if organ_id == TUMOR else "healthy"

            # D1.100: ArUco kipinde geçersiz kesişim (kameranın arkası / paralel / kabin dışı) → konum ve alan YOK.
            konum_hatasi = None
            try:
                xyz = tuple(round(v, 3) + 0.0 for v in _to_mm(det.centroid_px))
            except KesisimGecersiz as e:
                xyz, konum_hatasi = None, str(e)
            # Alan: ArUco modunda contour cabin-frame integration,
            #       diger modlarda area_px * mm_per_px^2
            try:
                area_mm2 = _contour_area_mm2(det.contour) if (_fiziksel_olcek and xyz is not None) else None
            except KesisimGecersiz:
                area_mm2 = None

            x1, y1, x2, y2 = det.bbox_xyxy
            # Reliability: kedi `reliability` analoji — solidity (mask kalitesi) * YOLO conf
            hull = cv2.convexHull(det.contour)
            hull_area = max(cv2.contourArea(hull), 1.0)
            solidity = float(cv2.contourArea(det.contour) / hull_area)
            reliability = float(det.conf * solidity)
            # Kontur (kedi `mask_xy` formati)
            mask_xy = self._contour_simplify(det.contour)

            wp = WellPrediction(
                well_id=well_id,
                organ_id=organ_id, label=label,
                conf=det.conf,
                reliability=reliability,
                centroid_px=det.centroid_px,
                centroid_cabin_mm=xyz,
                centroid_cabin_cm=(xyz[0] / 10, xyz[1] / 10, xyz[2] / 10) if xyz is not None else None,
                konum_hatasi=konum_hatasi,
                bbox_px=(int(x1), int(y1), int(x2 - x1), int(y2 - y1)),
                area_px=det.area_px, area_mm2=area_mm2,
                n_cancer_pixels=n_cancer,
                mask_xy=mask_xy,
                source=grid.sources[i - 1] if grid is not None else "yolo",
            )
            if grid is not None:
                wp.plate_mm = grid.wells_plate_mm[i - 1]
                c = colors[i - 1]
                wp.blue_frac, wp.lab_b, wp.delta_b = c.blue_frac, c.lab_b, c.delta_b
                wp.cancer_reasons = c.reasons
            result.wells.append(wp)

        timings["predict_all"] = (time.perf_counter() - t1) * 1000
        result.n_wells = len(result.wells)
        result.n_cancer = sum(1 for w in result.wells if w.organ_id == TUMOR)
        result.n_healthy = sum(1 for w in result.wells if w.organ_id == HEALTHY)
        if grid is not None:
            result.warnings = list(grid.warnings) + result.warnings
        result.success = True
        timings["total"] = (time.perf_counter() - t0) * 1000
        result.timing_ms = timings
        return result, ctx

    # ------------------------------------------------------------------ KD · sabit duzlem
    def _duzlem_hazirla(self, orijinal_wh):
        """Kalibrasyon dosyasi YOKSA None (ArUco kipi); varsa (bozuk dahil) `KareDurumu` — denetimler `cv_ortak.sabit_duzlem`de."""
        d = self.duzlem
        if d is None or (d[0] is None and d[1] is None):
            return None
        npz = None
        if self.cfg.has_intrinsics():
            npz = _sd.npz_sha256(self.cfg.intrinsics_path())
        return _sd.kare_hazirla(d, kare_boyutu=orijinal_wh, kamera_indeksi=self.kamera_indeksi, npz_sha=npz,
                                 kamera_kimligi=self.kamera_kimligi)

    def _duzlem_denetle(self, kd, img_und, grid, dets, olcek: float) -> None:
        """Sabit sahne kaymasi (plaka bolgesi DISLANIR) + 24'luk izgarada kuyu araligi (19,3 mm, %3). Engel `kd`ye yazilir."""
        if kd.harita is None:
            return
        cokgenler = []
        if grid is not None and grid.plate_quad_px:
            cokgenler.append(np.asarray(grid.plate_quad_px, dtype=np.float64))
        for d in dets:
            x1, y1, x2, y2 = d.bbox_xyxy
            cokgenler.append(np.array([[x1, y1], [x2, y1], [x2, y2], [x1, y2]], dtype=np.float64))
        _sd.sahne_denetle(kd, img_und, cokgenler, genislet_px=max(8, int(round(60 * olcek))))
        if grid is not None and grid.plate_quad_px:
            # KD-2 (sahip): plaka görüş alanının kenarına değiyorsa (kör bölgede, kısmen görünüyor) hedef YOK + hangi yöne kaydırılacağı.
            hh, ww = img_und.shape[:2]
            q = np.asarray(grid.plate_quad_px, dtype=np.float64)
            for kosul, yon in ((q[:, 1].max() > hh - 4, "on"), (q[:, 1].min() < 3, "arka"),
                               (q[:, 0].min() < 3, "sol"), (q[:, 0].max() > ww - 4, "sag")):
                if kosul:
                    kd.engel(f"kor_bolge_{yon}", f"plaka goruntunun {yon} kenarina degiyor (kor bolge, kismen gorunuyor)")
        aralik_olculdu = False
        if grid is not None and grid.spec is not None and getattr(grid, "H_ransac", None) is not None:
            # Aralik Hough kuyu MERKEZLERINDEN (RANSAC) olculur — secilen ECC hipotezi izgarayi sistematik genisletir (plate_grid).
            S = np.diag([1.0 / olcek, 1.0 / olcek, 1.0])
            ka = _sd.kuyu_araligi(kd.harita, S @ np.asarray(grid.H_ransac, dtype=np.float64),
                                  grid.spec.rows, grid.spec.cols, grid.spec.pitch_mm, kd.harita.numune_y_mm,
                                  tolerans=kd.kuyu_araligi_toleransi)
            if self.kuyu_araligi_penceresi is not None:
                # Y306: karar saglayicinin penceresindeki son olcumlerin ORTANCASIYLA (tek gurultulu olcum engel vermez).
                ka = _sd.kuyu_araligi_ortancasi(ka, self.kuyu_araligi_penceresi)
            kd.olcum["kuyu_araligi"] = ka
            aralik_olculdu = True
            if not ka["gecti"]:
                neden = (f"eslenen kuyu araligi {ka['sutun_mm']:.2f} / {ka['satir_mm']:.2f} mm, beklenen "
                         f"{ka['beklenen_mm']:g} mm (sapma %{100 * ka['sapma']:.1f} > %{100 * ka['tolerans']:g})")
                if "pencere" in ka:
                    neden += f" - son {ka['pencere']} olcumun ortancasi"
                if self.kuyu_araligi_uyari:
                    # OTB T-7: seansta SABIT NUMUNE referansi varken kamera / plaka yerinde mi sorusunu referans ortusmesi (mm) yanitlar;
                    # Hough araligi bu kabinde plaka oynamadan %0,2-7,4 saliniyor (olculdu) -> engel degil uyari.
                    kd.uyarilar.append("kuyu_araligi_sapti: " + neden + " - sabit numune referansi denetliyor")
                elif float(ka["sapma"]) <= max(_sd.KUYU_ARALIGI_ENGEL_TOLERANSI, float(ka["tolerans"])):
                    # KA KP6: %3-%8 arasi yalniz UYARI (dogru plakada %16 karede %3 asiliyor, %8 asilmiyor — KA1)
                    kd.uyarilar.append("kuyu_araligi_sapti: " + neden)
                else:
                    # KA KP6: kendi kodu (eskiden `kamera_oynamis` — yaniltici: neden plaka egik / numune tabani ayari)
                    kd.engel("kuyu_araligi_sapti", neden)
        elif grid is not None:
            kd.uyarilar.append("kuyu_araligi_olculemedi: izgarada yeterli Hough kuyu merkezi yok - kamera kaymasi yalniz sabit sahneden")
        if not aralik_olculdu and "sahne" not in kd.olcum:
            # Ne sahne ne kuyu araligi olculebildi → kameranin yerinde oldugu DOGRULANAMAZ (fail-closed).
            kd.engel("kamera_oynamis", "kamera konumu dogrulanamadi (sabit sahne ve kuyu araligi olculemedi)")

    def _izgara_olcek_denetimi(self, kd, olcek: float):
        """OTB T-8: sabit duzlem kipinde izgara varsayiminin (plaka mm -> duzeltilmis kare px) kabin mm'deki ortalama sutun / satir araligi
        plakanin araligindan `IZGARA_OLCEK_TOLERANSI`ndan fazla sapmiyor mu. Kalibrasyon yok / gecersiz -> None (denetim yok, AYNEN)."""
        if kd is None or kd.harita is None or not kd.gecerli or self.plate_type not in PLATE_SPECS:
            return None
        spec = PLATE_SPECS[self.plate_type]
        ideal = np.array([[c * spec.pitch_mm, r * spec.pitch_mm] for r in range(spec.rows) for c in range(spec.cols)], np.float64)

        def denetle(H) -> bool:
            try:
                q = cv2.perspectiveTransform(ideal.reshape(1, -1, 2), np.asarray(H, np.float64))[0] / olcek
                M = np.array([kd.harita.kabin_noktasi((float(u), float(v)), kd.harita.numune_y_mm, kabin_siniri=False)[[0, 2]]
                              for u, v in q]).reshape(spec.rows, spec.cols, 2)
            except (KesisimGecersiz, ValueError, cv2.error):
                return False
            sutun = float(np.linalg.norm(np.diff(M, axis=1), axis=2).mean())
            satir = float(np.linalg.norm(np.diff(M, axis=0), axis=2).mean())
            t = _sd.IZGARA_OLCEK_TOLERANSI * spec.pitch_mm
            return abs(sutun - spec.pitch_mm) <= t and abs(satir - spec.pitch_mm) <= t

        return denetle

    def _plaka_geometri_denetimi(self, kd, grid, olcek: float):
        """KA KP1 (istem 112): sabit duzlem kalibrasyonu gecerliyken kurulan izgaranin SECILEN homografisiyle plakanin dis dortgeni
        numune duzleminde 24'luk plaka olcusunde mi (`sabit_duzlem.plaka_geometrisi`, skor = izgara sivi skoru). Kalibrasyon yok /
        gecersiz ya da izgara kurulmadi → None (denetim yok, AYNEN). → olcum sozlugu (`gecti`, `neden`, `uzun_mm`, `kisa_mm` …)."""
        if kd is None or kd.harita is None or not kd.gecerli or not grid.success or not grid.wells_plate_mm:
            return None
        konum = _sd.konum_hazirla(grid.H_img_from_plate, grid.wells_plate_mm, _sd.PLAKA_DIS_MM[self.plate_type])
        kose = np.asarray(konum["kose_px"], np.float64) / olcek
        return _sd.plaka_geometrisi(kd.harita, kose, kd.harita.numune_y_mm, skor=grid.fit_score)

    def _plaka_on_olcusu(self, kd, H, kuyu_plaka_mm, olcek: float) -> bool:
        """TE-6b on denetim: gevsek kademede maskenin ILK homografisinden dis dortgen numune duzleminde plaka olcusune makul mu
        (`_sd.plaka_on_olcusu_makul`) — degilse o kademede pahali izgara KURULMAZ. Karar degil maliyet suzgeci; kabul `_plaka_geometri_denetimi`."""
        konum = _sd.konum_hazirla(H, kuyu_plaka_mm, _sd.PLAKA_DIS_MM[self.plate_type])
        kose = np.asarray(konum["kose_px"], np.float64) / olcek
        return _sd.plaka_on_olcusu_makul(_sd.plaka_geometrisi(kd.harita, kose, kd.harita.numune_y_mm), _sd.PLAKA_DIS_MM[self.plate_type])

    def _a1_kosesi(self, kd):
        """KD-2: A1'in goruntu kosesi — YAML `auto` iken sabit duzlem kalibrasyonundan (kabinin arka-sol yonu); acik YAML degeri ya da
        kalibrasyonsuz kip AYNEN (bugunku davranis)."""
        if kd is None or kd.harita is None or str(self.a1_corner or "auto").lower() != "auto":
            return self.a1_corner
        return _sd.a1_kosesi(kd.harita, kd.harita.numune_y_mm) or self.a1_corner

    def _petri_hedef_y_mm(self, kd) -> float:
        """KD: petri hedef yuksekligi = YAML hedef duzlemi (kuyu tabani, hucreler) eksen "Y" ise; degilse plaka ust yuzu."""
        if kd is None or kd.harita is None:
            return 0.0
        pp = self.cfg.phantom_plate
        # KD-2: numune tabanı yükseltmesi (sahip) hedefi de aynı kadar yukarı alır.
        yuk = float(kd.harita.yukseltme_mm)
        return (float(pp.hedef_duzlem_mm) + yuk) if pp.hedef_duzlem_indeksi == 1 else float(kd.harita.numune_y_mm)

    def _kuyu_skoru_suz(self, grid, result: PipelineResult) -> list:
        """T3 · Y191b (sahip + Caglar Hoca 2026-10-24): PLAKA kipinde izgara hucresinin SKORU — `plate_grid` destek skoru (hucre
        maskesinde besiyeri / boya kaplayan alan orani; 02 panelinde "A1 0.70" diye yazilan sayi, YOLO guveni DEGIL) —
        `kuyu_skor_esigi`nin ALTINDAYSA hucre kuyu SAYILMAZ: izgara plakadan tasinca kagida / masaya dusen ya da bos kalan
        hucreler (olculdu: deneme.png D1 0.00 · D2 0.00 · D3 0.195 · D5 0.051 · D6 0.247; iyi kabin karelerinde en dusuk >= 0.785).
        Izgaranin paralel listeleri (tespit / kuyu adi / plaka mm / kaynak) BIRLIKTE suzulur; elenenler `plate.elenen_kuyular`
        ve `kuyu_skor_esigi:` uyarisinda (PEMF kapisi: kosulluda yeniden cekim, kosulsuzda uyari). Esik 0 = kapali."""
        esik = self.kuyu_skor_esigi
        tut = [i for i, d in enumerate(grid.detections) if float(d.conf) >= esik]
        tutulan = set(tut)
        elenen = [
            {"well_id": grid.well_ids[i], "skor": round(float(grid.detections[i].conf), 3)}
            for i in range(len(grid.detections)) if i not in tutulan
        ]
        result.plate["kuyu_skor_esigi"] = esik
        result.plate["elenen_kuyular"] = elenen
        if elenen:
            result.warnings.append(
                f"kuyu_skor_esigi: {len(elenen)} hucrenin skoru {esik:g} altinda - kuyu sayilmadi: "
                + ", ".join(e["well_id"] for e in elenen))
            for ad in ("detections", "well_ids", "wells_plate_mm", "sources"):
                liste = getattr(grid, ad)
                setattr(grid, ad, [liste[i] for i in tut])
        return grid.detections

    def render_panels(self, ctx: dict, result: PipelineResult,
                      *, lang: str = "tr") -> dict[str, np.ndarray]:
        return rd.render_all_panels(
            ctx["img_und"],
            detections=ctx.get("detections") or [],
            marker=ctx.get("marker"),
            wells=result.wells,
            method=result.method,
            mm_per_px=result.mm_per_px,
            lang=lang,
        )

    def process_file(self, image_path, **kwargs):
        # imdecode: Unicode yol (orn. 'guncel' -> 'güncel') her platformda okunur
        try:
            img = cv2.imdecode(np.fromfile(str(image_path), dtype=np.uint8),
                               cv2.IMREAD_COLOR)
        except (OSError, ValueError):
            img = None
        if img is None:
            return PipelineResult(success=False, timestamp=time.time(),
                                  cabin_id=self.cfg.cabin_id,
                                  error=f"image_read_fail: {image_path}"), {}
        kwargs.setdefault("image_name", Path(image_path).name)
        return self.process_image(img, **kwargs)

    def write_results(self, image_path, result: PipelineResult, ctx: dict,
                      out_root: str | os.PathLike = "results") -> Path:
        stem = Path(image_path).stem
        out_dir = Path(out_root) / stem
        out_dir.mkdir(parents=True, exist_ok=True)
        with open(out_dir / "result.json", "w", encoding="utf-8") as fh:
            json.dump(result.to_dict(), fh, indent=2, default=str,
                      ensure_ascii=False)
        if result.success and ctx.get("img_und") is not None:
            for lang in ("tr", "en"):
                panels = self.render_panels(ctx, result, lang=lang)
                rd.save_all_panels(panels, out_dir / lang, fmt="jpg",
                                   quality=88)
        return out_dir
