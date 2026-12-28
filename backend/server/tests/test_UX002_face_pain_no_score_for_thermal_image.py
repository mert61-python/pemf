# Author: mertaygn, cglrgrkn
"""UX-002 (B6 sonuç kartı tek kalıp, istem 136B G5b-4a) — yüz ağrısı (FGS) ucu TERMAL görüntüye skor VERMEZ.

ÖLÇÜLEN (yayin bcccefbe, UX3 karşıt denetim §11): kedinin yan yatmış termal fotoğrafına "Şiddetli ağrı 9/10 — vakit
kaybetmeden veterinere" deniyordu. Kök neden: `ai/image_domain.EXPECTED["landmark"] = {COLOR}` ve renk paletli termal
kare (inferno / iron / jet …) modalite denetiminde "renkli fotoğraf" sayılıyor → landmark modeli çalışıp puan uyduruyordu.
SÖZLEŞME: landmark ucunda mevcut termal palet tanıyıcı (`termal_analiz`, SG.G4) termal paleti DOĞRULARSA 422 + eylem
("renkli, karşıdan çekilmiş fotoğraf"); model ÇAĞRILMAZ. Kararsız / akromatik görüntü bu kapıda GEÇER (yanlış pozitifle meşru
fotoğrafı bloklamamak — SG.G4 muhafazakârlık ilkesi). KARŞIT: gerçek kedi fotoğrafı AYNEN geçer. Metin TR + EN katalogdan.
"""

from __future__ import annotations

from pathlib import Path

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from pemf_testkit import kok

KOK = kok()
TERMAL = KOK / "backend" / "ai" / "tests" / "xai_data" / "thermal_well_03a_224.png"  # gerçek termal (inferno paleti)
KEDI_FOTO = (
    KOK / "backend/ai/src/pemf_ai" / "cat_landmark" / "results" / "00000005_020.jpg"
)  # gerçek kedi yüzü fotoğrafı
RET_TR = (
    "Bu bir termal (ısı) kamera görüntüsü — yüz ağrısı değerlendirmesi renkli fotoğrafla yapılır. Kedinin yüzünü karşıdan, "
    "renkli bir fotoğrafla çekin."
)


def _oku(p: Path) -> np.ndarray:
    img = cv2.imdecode(np.fromfile(str(p), np.uint8), cv2.IMREAD_COLOR)
    assert img is not None, p
    return img


def _jpg(img: np.ndarray) -> bytes:
    ok, b = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 90])
    assert ok
    return b.tobytes()


def test_KRITIK_termal_goruntu_landmark_kapisinda_REDDEDILIR(monkeypatch):
    from pemf_backend.ai import image_domain as dom

    monkeypatch.delenv("PEMF_AI_DOMAIN_GUARD", raising=False)
    with pytest.raises(dom.DomainMismatch) as e:
        dom.check(_oku(TERMAL), "landmark")
    assert isinstance(e.value, dom.YuzIcinTermal)
    assert e.value.user_message() == RET_TR


def test_KARSIT_gercek_kedi_fotografi_landmark_kapisindan_GECER(monkeypatch):
    from pemf_backend.ai import image_domain as dom

    monkeypatch.delenv("PEMF_AI_DOMAIN_GUARD", raising=False)
    try:
        dom.check(_oku(KEDI_FOTO), "landmark")
    except dom.DomainMismatch as e:  # ret = gerçek fotoğrafa yanlış pozitif → ASSERT kırmızısı (çöküş değil)
        raise AssertionError(f"gerçek kedi fotoğrafı reddedildi: {e}") from e


def test_KARSIT_kararsiz_ya_da_akromatik_goruntu_bu_kapida_GECER(monkeypatch):
    """Yalnız DOĞRULANMIŞ termal palet reddedilir — gri (akromatik) yüz fotoğrafı landmark'ın KENDİ renk kapısına kalır."""
    from pemf_backend.ai import image_domain as dom

    monkeypatch.delenv("PEMF_AI_DOMAIN_GUARD", raising=False)
    monkeypatch.setattr(dom, "termal_analiz", lambda img: (dom.TERMAL_KARARSIZ, {}))
    try:
        dom.check(_oku(TERMAL), "landmark")  # kararsız → geçer
    except dom.DomainMismatch as e:
        raise AssertionError(f"kararsız görüntü reddedildi: {e}") from e


def test_KRITIK_A24_termal_denetimi_IC_HATADA_landmark_REDDEDER(monkeypatch):
    from pemf_backend.ai import image_domain as dom

    monkeypatch.delenv("PEMF_AI_DOMAIN_GUARD", raising=False)

    def _bozuk(img):
        raise RuntimeError("palet tablosu bozuk")

    monkeypatch.setattr(dom, "termal_analiz", _bozuk)
    with pytest.raises(dom.DomainCheckError):
        dom.check(_oku(KEDI_FOTO), "landmark")


@pytest.fixture()
def istemci(monkeypatch):
    from pemf_backend.api import ai_router as air
    from pemf_backend.api import api_server

    cagri = {"n": 0}
    gercek = air._get_or_load_model

    def _yukle(ad, yukleyici):
        if ad == "landmark":
            cagri["n"] += 1
        return gercek(ad, yukleyici)

    monkeypatch.setattr(air, "ai_service_enabled", lambda: False)
    monkeypatch.setattr(air, "_get_or_load_model", _yukle)
    monkeypatch.delenv("PEMF_AI_DOMAIN_GUARD", raising=False)
    return TestClient(api_server.app, client=("127.0.0.1", 51235)), cagri


@pytest.mark.parametrize("dil, beklenen", [("tr", RET_TR), ("en", None)])
def test_KRITIK_uc_termal_goruntuye_422_ve_model_CAGRILMAZ(istemci, dil, beklenen):
    from pemf_backend.common import translate as ceviri

    client, cagri = istemci
    r = client.post(
        "/api/ai/vision/landmark",
        files={"file": ("kare.jpg", _jpg(_oku(TERMAL)), "image/jpeg")},
        headers={"X-PEMF-Dil": dil},
    )
    assert r.status_code == 422, r.text
    metin = r.json()["detail"]
    assert metin == (beklenen or ceviri.t("ai.alan.yuzTermal", dil="en"))
    assert "thermal" in metin.lower() if dil == "en" else "termal" in metin
    assert cagri["n"] == 0  # landmark modeli yüklenmedi / çalışmadı
