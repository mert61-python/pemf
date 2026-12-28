# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""GI3 · GI2-A.4 (ORTA) KAPISI — kimliksiz (auth-muaf, sahip kararı) `/api/ai/vision/*` yüklemesi `_decode_image`te YALNIZ izinli
biçimlerin (JPEG, PNG, WEBP, BMP, TIFF; MPO JPEG eklentisiyle) ayrıştırıcısına girer; öteki her girdi (TGA / PCX / SGI / PNM … ya da bozuk bayt) PIL'in
öteki biçim eklentilerine ve cv2'ye HİÇ ulaşmadan anlamlı 415 (TR + EN katalog iletisi) ile reddedilir — 500 DEĞİL.

ÖLÇÜLDÜ (uç 3e4ae26d, önce-KIRMIZI): `PIL.Image.open(BytesIO(content))` `formats=` KISITSIZDI → pillow 12.3.0'ın (Y362: 42 bilinen
açık yayından sonraya) TGA / PCX / SGI başlık ayrıştırıcıları anahtarsız LAN yüklemesiyle koşuyor, cv2 çözemeyince yanıt 500.
⚠️ Yalnız PIL'i kısıtlamak YETMEZ: PIL'in tanımadığı girdi eskiden cv2'ye bırakılıyordu → PNM (PBM/PGM/PPM) eskiden PIL'in başlık
denetiminden (50 MP dekompresyon-bombası kapısı) geçiyordu; kısıt sonrası cv2'ye denetimsiz giderdi (25 MB PBM ≈ 200 MP). Bu yüzden
izin listesi DIŞI hiçbir girdi cv2'ye de gitmez (karşıt kol `test_..._PBM_bombasi_...`).

Sahte EN ALT katta: yalnız `PIL.Image.open` ve `cv2.imdecode` SARMALANIP çağrıları kaydedilir (davranış aynı). Girdiler bellekte üretilir.
"""

from __future__ import annotations

import asyncio
import base64
import io

import cv2
import numpy as np
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

LAN = ("192.168.137.20", 52001)


def _kos(coro):
    dongu = asyncio.SelectorEventLoop()
    try:
        return dongu.run_until_complete(coro)
    finally:
        dongu.run_until_complete(dongu.shutdown_default_executor())
        dongu.close()


def _pil_bayt(bicim: str, boyut=(64, 48), kip="RGB", **kayit) -> bytes:
    from PIL import Image

    tampon = io.BytesIO()
    renk = (120, 30, 30) if kip == "RGB" else 128
    if bicim == "MPO":  # tek kareli MPO PIL'de "JPEG" açılır; telefonların çok kareli MPO'su ikinci kareyle
        kayit = {"save_all": True, "append_images": [Image.new(kip, boyut, renk)]}
    Image.new(kip, boyut, renk).save(tampon, format=bicim, **kayit)
    return tampon.getvalue()


def _b64(veri: bytes) -> str:
    return base64.b64encode(veri).decode("ascii")


@pytest.fixture
def casus(monkeypatch):
    """`PIL.Image.open`un AÇTIĞI biçimler ve `cv2.imdecode` çağrı sayısı (gerçek işlevler çağrılır)."""
    from pemf_backend.api import ai_router as air
    from PIL import Image

    gercek_open, gercek_imdecode = Image.open, air.cv2.imdecode
    kayit = {"pil": [], "cv2": 0}

    def _open(fp, *a, **kw):
        im = gercek_open(fp, *a, **kw)
        kayit["pil"].append(im.format)
        return im

    def _imdecode(*a, **k):
        kayit["cv2"] += 1
        return gercek_imdecode(*a, **k)

    monkeypatch.setattr(Image, "open", _open)
    monkeypatch.setattr(air.cv2, "imdecode", _imdecode)
    return kayit


@pytest.fixture
def lan(monkeypatch, tmp_path):
    import pemf_backend.security.auth as auth
    from pemf_backend.api import api_server
    from pemf_backend.security import pairing as eslesme

    monkeypatch.setattr(auth, "_require", True)
    monkeypatch.setattr(eslesme, "_dosya_yolu", tmp_path / eslesme.KAYIT_ADI)
    eslesme._sifirla_test_icin()
    yield TestClient(api_server.app, client=LAN, raise_server_exceptions=False)
    eslesme._sifirla_test_icin()


@pytest.mark.parametrize("bicim", ["TGA", "PCX", "SGI"])
def test_KRITIK_GI2A4_anahtarsiz_LAN_yuklemesi_izin_DISI_bicimi_PILe_vermez_415(lan, casus, bicim):
    """MUTASYON: `formats=` kısıtını kaldırmak ya da listeye biçimi eklemek → ayrıştırıcıya ulaşır → KIRMIZI; 415 yerine 500 → KIRMIZI."""
    from pemf_backend.common import translate as ceviri

    veri = _pil_bayt(bicim)
    r = lan.post("/api/ai/vision/thermal", files={"file": (f"x.{bicim.lower()}", veri, "application/octet-stream")})
    assert bicim not in casus["pil"], (
        f"anahtarsız LAN yüklemesi {bicim} ayrıştırıcısına ulaştı (PIL açtı: {casus['pil']})"
    )
    assert casus["cv2"] == 0, "izin listesi dışı girdi cv2'ye gitti"
    assert r.status_code == 415, f"{bicim} → {r.status_code} {r.text[:200]}"
    assert r.json()["detail"] == ceviri.t("ai.hata.gorselBicimDesteklenmiyor", dil="tr", boyut=len(veri))


@pytest.mark.parametrize("bicim", ["JPEG", "PNG", "WEBP", "BMP", "TIFF", "MPO"])
def test_KARSIT_GI2A4_izinli_bicimler_AYNEN_cozulur(casus, bicim):
    from pemf_backend.api import ai_router as air

    img = _kos(air._decode_image(None, _b64(_pil_bayt(bicim)), label="landmark"))
    assert isinstance(img, np.ndarray) and img.shape == (48, 64, 3), getattr(img, "shape", img)
    assert casus["pil"] == [bicim] and casus["cv2"] == 1


def test_GI2A4_izin_listesi_YALNIZ_gecerli_PIL_ACMA_kimlikleri():
    """İzin listesindeki her ad Pillow'un AÇMA kimliği olmalı: olmayan bir ad (ör. "MPO" — MPO'yu JPEG eklentisi açar) tanınmayan
    girdide `Image.open`dan KeyError fırlatır ve listede ondan SONRA gelen biçimler hiç denenmez (S-GI2.5 önerisinde vardı; ölçüldü:
    Pillow 12.3.0'da `formats=(…, "MPO", "TGA")` TGA'yı AÇMIYOR). MUTASYON: listeye "MPO" eklemek → KIRMIZI."""
    from pemf_backend.api import ai_router as air
    from PIL import Image

    Image.init()
    assert air._IZINLI_GORSEL_BICIMLERI and all(b in Image.OPEN for b in air._IZINLI_GORSEL_BICIMLERI), (
        air._IZINLI_GORSEL_BICIMLERI
    )


def test_KARSIT_GI2A4_PNM_dekompresyon_bombasi_cv2ye_DENETIMSIZ_gitmez(casus):
    """PBM (P4) 8000×8000 = 64 MP, ~8 MB: eskiden PIL başlığından 50 MP kapısına takılıyordu. PIL kısıtlanınca cv2'ye bırakılsaydı
    denetimsiz çözülürdü (BGR ~192 MB). MUTASYON: tanınmayan girdiyi cv2'ye bırakmak → KIRMIZI."""
    from pemf_backend.api import ai_router as air

    pbm = b"P4\n8000 8000\n" + b"\x00" * (8000 * 8000 // 8)
    with pytest.raises(HTTPException) as ex:
        _kos(air._decode_image(None, _b64(pbm), label="landmark"))
    assert ex.value.status_code == 415
    assert casus["cv2"] == 0, "PIL'in tanımadığı girdi cv2'ye gitti (50 MP kapısı atlandı)"


def test_KARSIT_GI2A4_izinli_TIFF_bombasi_50MP_kapisina_YINE_takilir(casus):
    """İzinli biçimde başlık denetimi AYNEN: 8000×8000 TIFF başlığı → ValueError (50 MP), cv2 çağrılmaz."""
    from pemf_backend.api import ai_router as air

    tif = _pil_bayt("TIFF", boyut=(8000, 8000), kip="1", compression="group4")
    assert len(tif) < 500_000, "aparat: dosya küçük, çözünürlük dev olmalı"
    with pytest.raises(ValueError, match=r"8000x8000px > 50MP sınırı"):
        _kos(air._decode_image(None, _b64(tif), label="landmark"))
    assert casus["cv2"] == 0


def test_KARSIT_GI2A4_izinli_baslik_ama_COZULEMEYEN_veri_eski_GECERSIZ_iletisi(casus):
    """PIL başlığı tanır (PNG) ama piksel verisi bozuk → cv2 None → eski ValueError('Geçersiz görüntü verisi…') AYNEN."""
    from pemf_backend.api import ai_router as air

    png = bytearray(_pil_bayt("PNG"))
    idat = png.index(b"IDAT")
    png[idat + 4 : idat + 12] = b"\x00" * 8  # sıkıştırılmış veri başı bozulur (başlık sağlam)
    with pytest.raises(ValueError, match=r"^Geçersiz görüntü verisi\. Alınan boyut: \d+ bytes\.$"):
        _kos(air._decode_image(None, _b64(bytes(png)), label="landmark"))
    assert casus["pil"] == ["PNG"] and casus["cv2"] == 1


def test_GI2A4_ileti_IKI_dilde_ve_boyutu_soyler():
    from pemf_backend.common import translate as ceviri

    tr = ceviri.t("ai.hata.gorselBicimDesteklenmiyor", dil="tr", boyut=37)
    en = ceviri.t("ai.hata.gorselBicimDesteklenmiyor", dil="en", boyut=37)
    assert "37" in tr and "37" in en and tr != en
    for b in ("JPEG", "PNG", "WEBP", "BMP", "TIFF"):
        assert b in tr and b in en


def test_GI2A4_cv2_PNG_cozucu_aparati_GERCEK():
    """Aparat sağlaması: bu ortamdaki cv2 izinli biçimleri gerçekten çözüyor (karşıt kolun kör geçmemesi için)."""
    ok, buf = cv2.imencode(".png", np.zeros((4, 4, 3), dtype=np.uint8))
    assert ok and cv2.imdecode(buf, cv2.IMREAD_COLOR) is not None
