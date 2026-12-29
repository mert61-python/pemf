# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""GA (istem 53) B1 — `/api/moduller/...` uçları (Kontrol sekmesi modül seçicisi + `useModul` araç takımı).

Yetki `/api/hardware/*` ile AYNI (auth MUAF DEĞİL). Modüller varsayılan GİZLİ (Y299): görünürlük kapalıyken seçim / komut REDDEDİLİR
(liste boş döner); ACİL DURDUR yayılımı görünürlükten BAĞIMSIZDIR (`api_server._emergency_stop_all`). Hata gövdesi `{"kod", "alan"}` —
arayüz `kontrol.modul.hata.<kod>` ile iki dilde eylem söyler. Senkron uçlar FastAPI iş parçacığı havuzunda koşar (olay döngüsünü
bloklamaz); her sürücü çağrısı zaman aşımlıdır.
D5 basit-POST envanteri (OYZ, zincir 56 AŞAMA 3): modülü SEÇEN / BAŞLATAN uçlar yalnız `application/json` isteği yürütür (Sıfırla emsali;
415 `jsonGerekli`) — LAN'da / cihazda açılan çapraz kökenli bir sayfa basit POST'la modül kartını sürdüremez. Arayüz `apiPost(…, {})` ile
JSON gönderir. `durdur` / `birak` (modülü DURDURUR) basit POST'la da çalışır: STOP yalnız güvenliği artırır (Ö.4-Y8).
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from pemf_backend.common import translate as ceviri
from pemf_backend.modules import module_registry, module_manager
from pemf_backend.modules.module_registry import ModulHatasi

router = APIRouter(prefix="/api/moduller", tags=["moduller"])
logger = logging.getLogger("ModulRouter")

_DURUM_KODU = {
    "gizli": 403,
    "modulYok": 404,
    "etkinModulYok": 409,
    "baglanamadi": 502,
    "surucuOldu": 502,
    "surucuYanitsiz": 504,
    "surucuHatasi": 502,
}


def surucu_nedeni(kod: str) -> str:
    """BG29: sürücünün / kart kabuğunun hata kodu → istek dilinde neden. Arayüz bunu ayraç içinde gösterir ("Modül kartına bağlanılamadı (kart
    bulunamadı)"). Geliştiricinin kendi kodu tanınmaz: kod olduğu, adıyla söylenir."""
    if kod == "kartBulunamadi":
        return ceviri.t("modulHatasi.surucuNedeni.kartBulunamadi")
    if kod == "bagliDegil":
        return ceviri.t("modulHatasi.surucuNedeni.bagliDegil")
    if kod == "baglantiKoptu":
        return ceviri.t("modulHatasi.surucuNedeni.baglantiKoptu")
    if kod in ("kartYanitsiz", "yanitYok"):
        return ceviri.t("modulHatasi.surucuNedeni.kartYanitsiz")
    if kod == "kartSinirDisi":
        return ceviri.t("modulHatasi.surucuNedeni.kartSinirDisi")
    if kod == "ayarYok":
        return ceviri.t("modulHatasi.surucuNedeni.ayarYok")
    if kod.startswith("yuklenemedi:"):
        logger.warning("Modül sürücüsü yüklenemedi: %s", kod)
        return ceviri.t("modulHatasi.surucuNedeni.surucuAcilmadi")
    return ceviri.t("modulHatasi.surucuNedeni.diger", kod=kod or "?")


def _hata(e: ModulHatasi) -> HTTPException:
    alan = surucu_nedeni(e.alan) if e.kod in ("baglanamadi", "surucuHatasi") else e.alan
    return HTTPException(status_code=_DURUM_KODU.get(e.kod, 400), detail={"kod": e.kod, "alan": alan})


class GorunurlukModel(BaseModel):
    gorunur: bool


class AyarModel(BaseModel):
    ayar: dict


@router.get("")
def moduller_listesi():
    gorunur = module_registry.gorunur_mu()
    y = module_manager.varsa()
    return {
        "gorunur": gorunur,
        "moduller": module_registry.liste() if gorunur else [],
        **(y.ozet() if y is not None else {"etkin": None, "canli": False, "hata": None}),
    }


@router.post("/gorunurluk")
def gorunurluk(govde: GorunurlukModel):
    """Ayarlar → "Geliştirici modülleri". Kapatınca etkin modül BIRAKILIR (sürücü durdurulur, süreç kapanır)."""
    try:
        g = module_registry.gorunur_yaz(govde.gorunur)
    except OSError:
        raise HTTPException(status_code=503, detail={"kod": "ayarYazilamadi", "alan": ""}) from None
    if not g and module_manager.varsa() is not None:
        module_manager.yonetici().birak()
    return {"gorunur": g}


def _calistir(islev, *a):
    try:
        return islev(*a)
    except ModulHatasi as e:
        raise _hata(e) from None


@router.post("/birak")
def birak():
    return _calistir(module_manager.yonetici().birak)


@router.post("/uygula")
def uygula(govde: AyarModel):
    if not module_registry.gorunur_mu():
        raise _hata(ModulHatasi("gizli"))
    return _calistir(module_manager.yonetici().uygula, govde.ayar)


@router.post("/baslat")
def baslat(request: Request):
    if (request.headers.get("content-type") or "").split(";")[0].strip().lower() != "application/json":
        raise HTTPException(status_code=415, detail={"kod": "jsonGerekli", "alan": ""})
    if not module_registry.gorunur_mu():
        raise _hata(ModulHatasi("gizli"))
    # GI3 · GI2-A.3 (Y4 / Ö.4-Y8): ACİL DURDUR mandalı (ya da kapanış mandalı) kuruluyken modül bobini de Sıfırla'sız BAŞLAMAZ — HC'nin
    # START kapısıyla (`hardware_command`) aynı karar. STOP / durdur / bırak kapılanmaz. Kapı: backend/server/tests/test_GI3_A3_module_start_estop_latch.py
    from pemf_backend.device import estop_latch

    if estop_latch.baslatma_engeli(estop_latch.niyet_nesli()):
        # Mandal / kapanış → "önce Sıfırla"; yalnız bayat niyet (istek uçuştayken STOP geldi) → "başlatma iptal edildi".
        kod = "acilDurdurMandali" if estop_latch.mandalli_mi() else "baslatmaIptal"
        raise HTTPException(status_code=409, detail={"kod": kod, "alan": ""})
    return _calistir(module_manager.yonetici().baslat)


@router.post("/durdur")
def durdur():
    """Görünürlükten BAĞIMSIZ (durdurma hiçbir koşula bağlanmaz)."""
    return _calistir(module_manager.yonetici().durdur)


@router.get("/durum")
def durum():
    return _calistir(module_manager.yonetici().durum)


@router.post("/{kimlik}/sec")
def sec(kimlik: str, request: Request):
    if (request.headers.get("content-type") or "").split(";")[0].strip().lower() != "application/json":
        raise HTTPException(status_code=415, detail={"kod": "jsonGerekli", "alan": ""})
    return _calistir(module_manager.yonetici().sec, kimlik)
