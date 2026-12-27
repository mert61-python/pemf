# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""UX-022 (istem 136B G5-AI): termal ısı haritası termal görüntünün KENDİ renkleriyle karışıyordu.

ÖNCE: CAM haritası `jet` paletiyle termal görüntünün üstüne %50 karıştırılıyordu (`blend_to_array`) → haritanın kırmızısı
("modelin baktığı yer") ile termal görüntünün kırmızı-sarısı ("sıcak") ayırt edilemiyordu; ölçek de yoktu.
SONRA: termalde harita TEK RENK (camgöbeği — termal paletlerde olmayan renk) KONTUR çizgileriyle çizilir; görüntünün kendisi
karıştırılmaz (kontur dışındaki her piksel AYNEN); iç kontur daha kalın (çok etkili) → arayüz "ince = az ↔ kalın = çok etkili"
ölçeğini gösterir. Yanıt `gosterim: "kontur"` taşır; router ve GPU servisi bunu `xai_gosterim` olarak geçirir (arayüz ölçeği
YALNIZ konturlu haritada gösterir — eski sunucunun jet haritasına yanlış ölçek yazılmaz). Öbür modüllerin (ses / CT / patoloji)
haritası DEĞİŞMEZ (blend_to_array AYNEN).
"""

from __future__ import annotations

import base64

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from pemf_testkit import kok

KOK = kok()
HASTA = KOK / "backend" / "ai" / "tests" / "xai_veri" / "termal_hasta_03b_224.png"
KONTUR_RENGI = (0, 255, 255)


def _gauss(h: int = 224, w: int = 224) -> np.ndarray:
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    return np.exp(-(((yy - h / 2) ** 2 + (xx - w / 2) ** 2) / (2 * (h / 6) ** 2)))


def test_kontur_GORUNTUYU_KARISTIRMAZ_ve_TEK_RENK():
    from pemf_ai.xai_utils.overlay import kontur_to_array

    img = np.full((224, 224, 3), 100, np.uint8)
    out = kontur_to_array(img, _gauss())
    assert out.shape == img.shape and out.dtype == np.uint8
    degisen = np.any(out != img, axis=-1)
    assert degisen.sum() > 50, "kontur çizilmedi"
    # değişen her piksel TEK renk (karışım yok)
    assert np.all(out[degisen] == np.array(KONTUR_RENGI, np.uint8)), "kontur tek renk değil / görüntü karıştırıldı"
    # köşe (harita ~0) ve merkez (harita ~1, kontur içi) AYNEN görüntü
    assert np.all(out[0:20, 0:20] == 100) and np.all(out[110:114, 110:114] == 100)
    assert np.all(img == 100), "girdi görüntü yerinde değiştirildi"


def test_kontur_IC_SEVIYE_DAHA_KALIN():
    """Ölçek: dış (az etkili) çizgi ince, iç (çok etkili) çizgi kalın — merkezden geçen yatay satırda çizgi genişlikleri artar."""
    from pemf_ai.xai_utils.overlay import kontur_to_array

    img = np.zeros((224, 224, 3), np.uint8)
    out = kontur_to_array(img, _gauss())
    satir = np.any(out[112] != 0, axis=-1).astype(np.int8)
    # sol yarıdaki ardışık boyalı parçaların genişlikleri (dıştan içe)
    sol = satir[:112]
    genislik, n = [], 0
    for v in sol:
        if v:
            n += 1
        elif n:
            genislik.append(n)
            n = 0
    if n:
        genislik.append(n)
    assert len(genislik) == 3, f"3 seviye bekleniyordu: {genislik}"
    assert genislik[0] < genislik[1] < genislik[2], f"içe doğru kalınlaşmıyor: {genislik}"


def test_kontur_FARKLI_BOYUTLU_haritayi_olcekler():
    from pemf_ai.xai_utils.overlay import kontur_to_array

    img = np.zeros((300, 400, 3), np.uint8)
    out = kontur_to_array(img, _gauss(56, 56))
    assert out.shape == (300, 400, 3)
    ys, xs = np.nonzero(np.any(out != 0, axis=-1))
    assert ys.size and 100 < ys.mean() < 200 and 150 < xs.mean() < 250, "harita görüntü boyutuna ölçeklenmedi"


def test_KRITIK_termal_xai_KONTUR_cizer_ve_gosterim_bildirir(monkeypatch, tmp_path):
    import pemf_ai.cat_thermal.inference_cat_thermal as ict

    img = np.full((224, 224, 3), 100, np.uint8)
    monkeypatch.setattr(ict, "termal_cam_haritasi", lambda *a, **k: (img, _gauss(), "Sick"))
    r = ict.xai_termal_isi_haritasi("yok.png")
    assert r["gosterim"] == "kontur" and r["hedef"] == "Sick" and r["method"] == "hirescam"
    ov = cv2.cvtColor(
        cv2.imdecode(np.frombuffer(base64.b64decode(r["xai_image_base64"]), np.uint8), 1), cv2.COLOR_BGR2RGB
    )
    # jet karışımında köşe (harita 0 → koyu mavi) ~(50, 50, 113) olurdu; konturda görüntü AYNEN (JPEG payı ±8)
    assert np.abs(ov[0:20, 0:20].astype(int) - 100).max() <= 8, "köşe karıştırılmış (jet blend)"
    assert np.abs(ov[108:116, 108:116].astype(int) - 100).max() <= 8, "kontur içi karıştırılmış"
    # konturun kendisi camgöbeği (R düşük, G / B yüksek)
    renkli = (ov[..., 0] < 80) & (ov[..., 1] > 180) & (ov[..., 2] > 180)
    assert renkli.sum() > 50


def test_sinif_ayirmayan_yontemde_hedef_iddia_ETMEZ_ama_kontur_KALIR(monkeypatch):
    import pemf_ai.cat_thermal.inference_cat_thermal as ict

    img = np.full((224, 224, 3), 100, np.uint8)
    monkeypatch.setattr(ict, "termal_cam_haritasi", lambda *a, **k: (img, _gauss(), "Healthy"))
    r = ict.xai_termal_isi_haritasi("yok.png", method="gradcam++")
    assert r["hedef"] is None and r["gosterim"] == "kontur"


@pytest.fixture()
def istemci(monkeypatch):
    import pemf_backend.api.ai_router as air
    import pemf_backend.api.api_server as apis

    monkeypatch.setattr(air, "ai_service_enabled", lambda: False)
    return TestClient(apis.app, client=("127.0.0.1", 51234)), air


def test_KRITIK_router_xai_gosterim_GECIRIR(istemci, monkeypatch):
    client, air = istemci
    import pemf_ai.cat_thermal.inference_cat_thermal as ict

    class _P:
        def predict(self, image_path, threshold=0.5):
            return {"label": "Sick", "confidence": 0.9, "prob_sick": 0.9}

    monkeypatch.setattr(air, "_get_or_load_model", lambda ad, yukleyici: _P())
    monkeypatch.delenv("PEMF_AI_DOMAIN_GUARD", raising=False)
    sahte = {
        "xai_image_base64": base64.b64encode(b"x").decode(),
        "method": "hirescam",
        "hedef": "Sick",
        "gosterim": "kontur",
    }
    monkeypatch.setattr(ict, "xai_termal_isi_haritasi", lambda *a, **k: sahte)
    b64 = base64.b64encode(HASTA.read_bytes()).decode()
    body = client.post("/api/ai/vision/thermal", data={"image_base64": b64, "explain": "true"}).json()
    assert body.get("xai_gosterim") == "kontur" and body.get("xai_hedef") == "Sick", body.keys()
    # gosterim bildirmeyen (eski) üretici → alan None (arayüz ölçek göstermez)
    monkeypatch.setattr(
        ict, "xai_termal_isi_haritasi", lambda *a, **k: {k2: v for k2, v in sahte.items() if k2 != "gosterim"}
    )
    body2 = client.post("/api/ai/vision/thermal", data={"image_base64": b64, "explain": "true"}).json()
    assert body2.get("xai_gosterim") is None


def test_KRITIK_GPU_servisi_PARITE_xai_gosterim(monkeypatch):
    import pemf_ai.cat_thermal.inference_cat_thermal as ict
    from pemf_ai_service import app as svc

    class _P:
        session = type("S", (), {"get_providers": lambda self: ["CPUExecutionProvider"]})()

        def predict(self, yol, threshold=0.5):
            return {"label": "Sick", "confidence": 0.953, "probability": 0.953, "model": "sahte"}

    monkeypatch.setattr(svc.predictors, "get", lambda ad: _P())
    monkeypatch.delenv("PEMF_AI_DOMAIN_GUARD", raising=False)
    sahte = {"xai_image_base64": "eA==", "method": "hirescam", "hedef": "Sick", "gosterim": "kontur"}
    monkeypatch.setattr(ict, "xai_termal_isi_haritasi", lambda *a, **k: sahte)
    c = TestClient(svc.app)
    r = c.post("/infer/thermal", files={"file": ("k.png", HASTA.read_bytes(), "image/png")}, data={"explain": "true"})
    assert r.status_code == 200, r.text[:200]
    assert r.json().get("xai_gosterim") == "kontur" and r.json().get("xai_hedef") == "Sick"
