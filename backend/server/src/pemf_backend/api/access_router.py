# Author: mertaygn, cglrgrkn
"""Erişim uçları (2.4.5 · Y839): kişinin neye hakkı var, yenile, imzalı dosya yükle.

Kilit kapalıyken (`module_gate.KIP`) üçü de hiçbir şey okumaz, ağa çıkmaz. Bilgi kaynağı arayüzden gelen gövde DEĞİLDİR: yenileme kişinin
kendi oturumuyla veri tabanından okur, dosya imzayla doğrulanır. Ekip işlemleri buradan geçmez (arayüz doğrudan veri tabanına)."""

import asyncio
import logging

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse

from pemf_backend.common import translate as ceviri
from pemf_backend.security import access_store, module_gate
from pemf_backend.security.auth import cihazin_kendisinden_mi
from pemf_backend.security.token import _bearer_token

router = APIRouter(prefix="/api/access", tags=["access"])
logger = logging.getLogger(__name__)

#: Yetki değişince bir sonraki istek yeni değeri görmeli; yanıt kişiye özeldir.
_HEADERS = {"Cache-Control": "private, no-cache", "Vary": "Authorization"}


async def _answer(request: Request) -> JSONResponse:
    who = None
    if module_gate.KIP != "kapali":
        try:
            who = await asyncio.to_thread(access_store.snapshot, request)
        except Exception:
            # Kapı da aynı durumda isteği geçirir: ekran kilit göstermez.
            logger.exception("Erişim bilgisi okunamadı, kilit gösterilmiyor")
    return JSONResponse(module_gate.summary(who), headers=_HEADERS)


@router.get("/me")
async def access_me(request: Request):
    """Bu kişinin hakkı ve kilitleri. `clinic_modules`: satır yoksa ALINMAMIŞ; `user_modules`: null = kliniğin tamamı, [] = hiçbiri;
    `clinic_parts` / `user_parts`: null = HEPSİ açık, [] = hiçbiri (iki eksende boşun anlamı terstir)."""
    return await _answer(request)


@router.post("/refresh")
async def access_refresh(request: Request):
    """Hakkı veri tabanından yeniden okur, `/me` ile aynı yanıtı verir. İnternet yoksa eldeki bilgi döner (`source`, `as_of`)."""
    bearer = _bearer_token(request)
    if bearer and module_gate.KIP != "kapali":
        await asyncio.to_thread(access_store.refresh, bearer)
    return await _answer(request)


def _file_rejected(status: int, reason: str, machine: str) -> HTTPException:
    return HTTPException(
        status,
        {
            "ok": False,
            "code": "file_not_accepted",
            "reason": reason,
            "machine": machine,
            "message": ceviri.t("modulKilidi.dosyaKabulEdilmedi", kod=machine),
        },
    )


@router.post("/file")
async def access_file(request: Request):
    """Hiç internete çıkmayan bilgisayar için imzalı dosya (gövde = dosyanın kendisi, JSON). Yalnız bu bilgisayarın ekranından; JSON şartı,
    başka bir yerel sayfanın ön-uçuşsuz istekle dosya yüklemesini de kapatır."""
    if not cihazin_kendisinden_mi(request):
        raise HTTPException(403, ceviri.t("kimlik.hata.cihazdanYapilir"))
    machine = await asyncio.to_thread(access_store.machine_code)
    if (request.headers.get("content-type") or "").split(";")[0].strip().lower() != "application/json":
        raise _file_rejected(415, "broken", machine)
    if module_gate.KIP == "kapali":
        raise _file_rejected(422, "lock_off", machine)
    try:
        accepted = await asyncio.to_thread(access_store.accept_file, await request.body())
    except access_store.FileRejected as e:
        raise _file_rejected(422, e.args[0], machine) from None
    return {"ok": True, "machine": machine, **accepted}
