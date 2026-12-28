# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""ODAK modeli (istem 45 A3): KNN k = 1 + yerel alan, çıktı = doz başına genlik (a / D). ONNX (ölçekleme + uzaklık + ArgMin + Gather tek grafikte).

Öznitelikler EĞİTİMLE BİREBİR (`DENETIM\\odak\\model\\ortak.Numune.ornekle` + `a3_model.FizikOzellik`): kip temel öznitelikleri (ölçüm çerçevesi,
mm) + yerel alan M (3 × 7, CST eksenleri, kalibrasyonlu) + M / doz. Model dosyası eğitildiği kalibrasyonun kimliğini taşır; sürüşteki kalibrasyon
farklıysa `oneri` SÜRMEZ ("model eski").
"""
from __future__ import annotations

import functools
import json
import os

import numpy as np

from pemf_ai.focus.field import CIFT_YONLU_MASKE, TEMEL_FREKANS, VERI_DIZINI, model_katmani_yolu

KIPLER = ("TUM_PETRI", "KUYUCUK", "FANTOM", "KEDI_TV", "KEDI_ORGAN")
#: Yerel alanın alındığı nokta (eğitimdeki `FizikOzellik._X` ile AYNI): kip → (temel öznitelik adlarından konum kuralı)
YEREL_Y_SABIT = {"FANTOM": 15.0, "KEDI_TV": 73.7}  # taban camından mm (eğitim varsayımı) · ODK8: fantom 3 cm (sahip 13-11) → tümör 15; KD-3b ölçüsüyle güncellenir
SIVI_ORTA_PAYI = 5.0  # petri: taban + altlık + 5 mm (eğitimle aynı)


def yerel_nokta(kip: str, oz: dict, taban_y: float, ozellik_ad=None) -> np.ndarray:
    """Temel öznitelikler (ölçüm çerçevesi) → yerel alan noktası (ölçüm çerçevesi, mm). `ozellik_ad`: modelin üst verisindeki öznitelik
    adları — FK1: FANTOM modeli tümör yüksekliğiyle eğitildiyse (`tumor_y`, ölçüm çerçevesi mutlak) yerel nokta hedefin KENDİ yüksekliği
    (eğitimle aynı); yükseklik özniteliği olmayan model (ODM / tek yönlü TY1) eğitildiği sabit yükseklikte (BİREBİR eskisi)."""
    if kip == "TUM_PETRI":
        return np.array([oz["plaka_x"], taban_y + oz["altlik"] + SIVI_ORTA_PAYI, oz["plaka_z"]])
    if kip == "KUYUCUK":
        return np.array([oz["hedef_x"], taban_y + oz["altlik"] + SIVI_ORTA_PAYI, oz["hedef_z"]])
    if kip == "FANTOM":
        if ozellik_ad is not None and "tumor_y" in ozellik_ad:
            return np.array([oz["tumor_x"], oz["tumor_y"], oz["tumor_z"]])
        return np.array([oz["tumor_x"], taban_y + YEREL_Y_SABIT["FANTOM"], oz["tumor_z"]])
    if kip == "KEDI_TV":
        return np.array([oz["kedi_x"], taban_y + YEREL_Y_SABIT["KEDI_TV"], oz["kedi_z"]])
    return np.array([oz["organ_x"], oz["organ_y"], oz["organ_z"]])


def model_koku(kip: str, f_hz: float | None = None, tek: bool = False) -> str:
    """ODK8: dosya kökü — temel frekansta (100 Hz) `model_<KIP>` (eskisiyle aynı), diğerlerinde `model_<KIP>_<f>Hz`. TY2: tek yönlü sürüş
    kipinin modelleri AYRI dosyalar `model_<KIP>_tek[_<f>Hz]` (çift yönlü adlar değişmez)."""
    kok = f"model_{kip}_tek" if tek else f"model_{kip}"
    if f_hz is None or abs(float(f_hz) - TEMEL_FREKANS) < 1e-9:
        return kok
    return f"{kok}_{float(f_hz):g}Hz"


#: R1d (istem 120 · Y529-1, 2.4.2): KALİBRASYON BAŞINA MODEL SETİ. Alan kalibrasyonu değişince (TA2 V13 kazancı) ODAK modelleri yeni
#: kalibrasyonla yeniden eğitilir ve `data/kal_<kalibrasyon_kimligi>/` altına (üst veri depoda, ONNX model katmanında `ai_hub/odak/veri/kal_…` adıyla)
#: konur; düz `data/model_*` = önceki kalibrasyonun (5a248f7d) seti, BAYT BAYT aynı kalır. Kurulumdaki `alan_kalibrasyonu.json`'un
#: kimliğine ait set varsa o, yoksa düz set seçilir → yeni kalibrasyon uygulanmamış makine (LattePanda / bu PC) 2.4.2'de ESKİ modellerle
#: sürmeye devam eder, KK1 paketiyle yeni kalibrasyon uygulanınca yeni set kendiliğinden seçilir. Seçim yalnız ADAY bulur: kimlik
#: eşleşmesi `oneri._model_ve_tavan`da AYNEN denetlenir (hiçbir sete uymayan kalibrasyon `modelEski` — fail-closed).
SET_ONEKI = "kal_"


def set_dizini(kalibrasyon_seti: str | None) -> str | None:
    """Kalibrasyon dosyasının kimliği (`alan.kalibrasyon_kimligi(K)`, çift yönlü, frekanssız) → set alt dizini (`kal_<kimlik>`); boş → None."""
    return f"{SET_ONEKI}{kalibrasyon_seti}" if kalibrasyon_seti else None


def kalibrasyon_seti_var(kalibrasyon_seti: str | None, dizin: str | None = None) -> bool:
    """Bu kalibrasyon için eğitilmiş model seti dizini var mı (üst veri tarafı; model başına dosya `model_al`da ayrıca aranır)."""
    alt = set_dizini(kalibrasyon_seti)
    return bool(alt) and os.path.isdir(os.path.join(dizin or VERI_DIZINI, alt))


class OdakModeli:
    """Bir kipin ONNX KNN'i + üst verisi (`model_<KIP>.onnx` + `model_<KIP>.json`). Y282: `dizin` verilmezse üst veri depodaki
    `VERI_DIZINI`den, ONNX AI MODEL KATMANINDAN (`alan.model_katmani_yolu`; yoksa FileNotFoundError → ODAK engeli `modelYok`).
    R1d: `alt` (kalibrasyon seti, `kal_<kimlik>`) verilirse ikisi de o alt dizinden."""

    def __init__(self, kip: str, dizin: str | None = None, f_hz: float | None = None, tek: bool = False, alt: str | None = None):
        if kip not in KIPLER:
            raise ValueError(kip)
        self.kip = kip
        self.model_seti = alt
        kok = model_koku(kip, f_hz, tek)
        ad = f"{alt}/{kok}" if alt else kok
        with open(os.path.join(dizin or VERI_DIZINI, f"{ad}.json"), encoding="utf-8") as fh:
            self.meta = json.load(fh)
        self.ozellik_ad = list(self.meta["ozellik_ad"])
        self.kalibrasyon_kimligi = str(self.meta["kalibrasyon_kimligi"])
        self.sinir = float(self.meta["sinir"])
        # TY2: modelin eğitildiği sürüş kipi (eski / çift yönlü üst veride alan yok → çift yönlü); `oneri` sürüşteki kiple eşleştirir
        self.kip_maskesi = int(self.meta.get("kip_maskesi", CIFT_YONLU_MASKE))
        self._yol = os.path.join(dizin, f"{ad}.onnx") if dizin else model_katmani_yolu(f"{ad}.onnx")
        self._oturum = None

    def _sess(self):
        if self._oturum is None:
            import onnxruntime as ort

            so = ort.SessionOptions()
            so.intra_op_num_threads = 1
            self._oturum = ort.InferenceSession(self._yol, sess_options=so, providers=["CPUExecutionProvider"])
        return self._oturum

    def ozellik(self, oz: dict, M: np.ndarray, doz_mT: float) -> np.ndarray:
        """Temel öznitelikler + yerel alan (3, 7) → tam öznitelik satırı (1, F) — eğitimdeki sıra."""
        temel = np.array([float(doz_mT) if a == "doz_mT" else float(oz[a]) for a in self.ozellik_ad], dtype=np.float64)
        m = np.asarray(M, dtype=np.float64).reshape(-1)
        return np.concatenate([temel, m, m / float(doz_mT)])[None, :].astype(np.float32)

    def tahmin(self, X: np.ndarray) -> np.ndarray:
        """(n, F) → doz başına genlik (n, 7), eğitim sınırına kırpılmış."""
        s = self._sess()
        y = s.run(None, {s.get_inputs()[0].name: np.asarray(X, dtype=np.float32)})[0]
        return np.clip(np.asarray(y, dtype=np.float64), -self.sinir, self.sinir)


@functools.lru_cache(maxsize=8)
def model_al(
    kip: str, dizin: str | None = None, f_hz: float | None = None, tek: bool = False, kalibrasyon_seti: str | None = None
) -> OdakModeli:
    """R1d: `kalibrasyon_seti` (kurulumdaki kalibrasyonun kimliği) için eğitilmiş set üst verisi varsa o set, yoksa düz (önceki) set."""
    alt = set_dizini(kalibrasyon_seti)
    if alt and os.path.isfile(os.path.join(dizin or VERI_DIZINI, alt, f"{model_koku(kip, f_hz, tek)}.json")):
        return OdakModeli(kip, dizin, f_hz, tek, alt=alt)
    return OdakModeli(kip, dizin, f_hz, tek)
