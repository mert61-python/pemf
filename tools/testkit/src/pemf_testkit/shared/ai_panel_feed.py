# -*- coding: utf-8 -*-
"""`test_ai_panel_feed` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

from types import SimpleNamespace

from pemf_testkit import cross as capraz

np = capraz.paket_yoksa_atla("numpy")
cv2 = capraz.paket_yoksa_atla("cv2")


def _panel(w: int, h: int):
    """Gürültülü BGR kare — düz renk JPEG'de aldatıcıdır (her kalitede küçük çıkar)."""
    rng = np.random.default_rng(w * 1000 + h)
    return rng.integers(0, 255, (h, w, 3), dtype=np.uint8)


_OLCULER = [(640, 480), (800, 600), (320, 240), (1024, 768), (500, 900), (1200, 400), (1920, 2880)]


def _sahte_panel_seti(anahtarlar) -> dict:
    """⚠️ HER PANEL FARKLI SHAPE — aynı olsalardı "hepsine aynı boyutu yaz" hatası geçerdi.

    ⚠️ EKLEME SIRASI DA TERS: boru hattı sözlüğü doğal sırada verseydi, sırayı `dict`ten okuyan
    bir gerileme telde de fark edilmezdi.
    """
    esli = list(zip(list(anahtarlar), _OLCULER))
    return {k: _panel(w, h) for k, (w, h) in reversed(esli)}


def _jpeg(w: int = 256, h: int = 192, renkli: bool = False) -> bytes:
    """Yükleme için küçük gerçek JPEG — test varlığına bağımlılık YOK (CI'da hep koşar).

    ⚠️ ALAN KAPISI (`pemf_backend.ai.image_domain`) GİRDİYİ DENETLİYOR — rastgele renk gürültüsü
    "boyalı patoloji preparatı (H&E)" sayılıp 422 ile reddediliyor (ölçüldü: stain_ratio 0,23 ·
    sat_mean 0,30). Bu yüzden kare modüle göre üretilir:
      · `em_petri`  → {COLOR, GRAYSCALE}: üç kanalı eşit gradyan `grayscale` olarak geçer.
      · `em_fantom` → {COLOR} YALNIZ: gri reddedilir, bu yüzden YEŞİL gradyan (OpenCV H≈60,
        boyama aralığı 125-178 mor→pembe'nin UZAĞINDA) → `color`.
    """
    g = np.tile(np.linspace(0, 255, w, dtype=np.uint8), (h, 1))
    sifir = np.zeros_like(g)
    ok, buf = cv2.imencode(".jpg", cv2.merge([sifir, g, sifir] if renkli else [g, g, g]))
    assert ok
    return buf.tobytes()


class _SahtePetriSonuc:
    def __init__(self):
        self.success = True
        self.error = None
        self.n_wells = 2
        self.n_cancer = 1
        self.n_healthy = 1
        self.method = "sahte"
        self.mm_per_px = 0.5
        self.wells = []
        self.timing_ms = {}
        self.plausibility = {}
        self.yolo_ayar = {}
        self.resize = {}

    def to_dict(self):
        # AI-2: petri ucu kuyucukları/plaka alanlarını gerçek PetriResult gibi `to_dict()`ten okur.
        return {"wells": [], "plausibility": {}}


class _SahteFantomSonuc:
    def __init__(self):
        self.success = True
        self.tumor_regions = [SimpleNamespace(bbox_px=(10, 12, 20, 16), centroid_px=(20.0, 20.0))]
        self.healthy_regions = [SimpleNamespace(bbox_px=(40, 12, 20, 16), centroid_px=(50.0, 20.0))]
        self.error = None
        self.n_tumor = 1
        self.n_healthy = 1
        self.method = "sahte"
        self.mm_per_px = 0.5
        self.timing_ms = {}

    def to_dict(self):
        return {"tumor_regions": [], "healthy_regions": []}
