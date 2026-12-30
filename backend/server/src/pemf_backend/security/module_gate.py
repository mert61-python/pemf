# Author: mertaygn, cglrgrkn
"""MODÜL KİLİDİ — sunucu kapısı (2.4.5 · Y821–Y823).

KİLİT KAPALI DOĞAR (`KIP`): kapı ilk satırda döner; hak okunmaz, ağa çıkılmaz, dosya ve günlük yazılmaz. Hiçbir uç henüz bu kapıya bağlı
DEĞİLDİR; hangi uca hangi modülün bağlanacağı `backend/server/tests/data/module_routes.tsv`.

⚠️ TİCARİ kapıdır, güvenlik kontrolü DEĞİL. Yalnız YENİ iş başlatan uca konur. ACİL DURDUR, durdurma (0 Hz ve `start=false` dahil), süren
seansın uçları, sensör, geçmiş, PDF / CSV ve yedek bu kapıya GİRMEZ. Bobin sürenlerde `estop_latch.baslatma_engeli`nden SONRA gelir.
⚠️ YANLIŞ KİLİTLEMEK YANLIŞ AÇMAKTAN KÖTÜDÜR: kaynak ya da kapı istisna atarsa istek geçer, günlüğe yazılır.

Hakkın NEREDEN geldiğini kapı bilmez: tek arayüz `HakKaynagi` (belge, sunucu ya da başka bir yol `kaynak_tak` ile takılır; bugün takılı
kaynak yok). Kaynak YERELDEN okur: kapı olay döngüsünde koşar ve internetsiz de aynı hızda yanıt vermelidir."""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Awaitable, Callable, Mapping, Optional

from fastapi import HTTPException, Request

from pemf_backend.common import translate as ceviri

logger = logging.getLogger(__name__)

#: "kapali" → hiçbir şey yapılmaz · "yalniz_kaydet" → karar günlüğe yazılır, kimse reddedilmez · "uygula" → reddedilir.
#: KOD SABİTİDİR (Y194 kalıbı): ortam değişkeni bu sürümde kilidi açamaz.
KIP = "kapali"

#: Kısa adlar `infra/supabase/module_rights.sql` → `modules.code` ile aynıdır.
MODULLER = (
    "seans",
    "ai-pro-kedi",
    "on-degerlendirme",
    "klinik-goruntu",
    "petri-fantom",
    "bobrek",
    "yara",
    "simulasyon",
)
#: Hak bilgisi hiç okunamasa da açık olanlar (`modules.open_to_all`).
HERKESE_ACIK = frozenset({"seans"})
#: AI Pro uçları tek adrestir; modül seçilen hedef modelinden çıkar (`ai_pro_target.saglayici_al` adları).
AI_PRO_MODULU = {"kedi": "ai-pro-kedi", "petri": "petri-fantom", "fantom": "petri-fantom"}


@dataclass(frozen=True)
class Hak:
    """Bir modülün bu isteği yapan kişideki hâli; alanlar `my_module_rights()` yanıtındaki `state` / `until`."""

    durum: str  # open | not_given | expired | closed | none
    bitis: str | None = None


#: İstek → {modül: Hak}. None ya da eksik modül = BİLİNMİYOR ("alınmamış" değil).
HakKaynagi = Callable[[Request], Optional[Mapping[str, Hak]]]
_kaynak: HakKaynagi | None = None

#: durum → (neden kodu, HTTP). Tabloda olmayan her durum "okunamadi" sayılır: satın almış birine "almadınız" denmez.
_NEDENLER = {
    "none": ("satin_alinmadi", 402),
    "closed": ("satin_alinmadi", 402),
    "expired": ("suresi_bitti", 402),
    "not_given": ("size_verilmedi", 403),
}
_OKUNAMADI = ("okunamadi", 402)


def _ileti(neden: str) -> str:
    """Nedenin kullanıcı metni, isteğin dilinde."""
    return {
        "satin_alinmadi": ceviri.t("modulKilidi.satinAlinmadi"),
        "suresi_bitti": ceviri.t("modulKilidi.suresiBitti"),
        "size_verilmedi": ceviri.t("modulKilidi.sizeVerilmedi"),
        "okunamadi": ceviri.t("modulKilidi.okunamadi"),
    }[neden]


def kaynak_tak(kaynak: HakKaynagi | None) -> None:
    """Hak kaynağını takar; None söker."""
    global _kaynak
    _kaynak = kaynak


def ai_pro_modulu(model: str | None) -> str | None:
    """AI Pro hedef modelinin modülü. Tanınmayan ad → None: kapı karışmaz, ucun kendi denetimi 422 döner."""
    return AI_PRO_MODULU.get((model or "kedi").strip().lower())


def modul_engeli(modul: str | None, istek: Request) -> HTTPException | None:
    """TEK KARAR İŞLEVİ. None = geçebilir; değilse çağıranın `raise` edeceği yanıt (402 / 403)."""
    if KIP == "kapali" or modul is None or modul in HERKESE_ACIK:
        return None
    try:
        haklar = _kaynak(istek) if _kaynak else None
        hak = (haklar or {}).get(modul) or Hak("")
        if hak.durum == "open":
            return None
        neden, kod = _NEDENLER.get(hak.durum, _OKUNAMADI)
        if KIP != "uygula":
            logger.info("Modül kilidi (yalnız kayıt): %s reddedilirdi, neden %s", modul, neden)
            return None
        govde = {
            "code": "modul_kilitli",
            "reason": neden,
            "module": modul,
            "until": hak.bitis,
            "message": _ileti(neden),
        }
        return HTTPException(status_code=kod, detail=govde, headers={"X-PEMF-Neden": neden})
    except Exception:
        logger.exception("Modül kilidi karar veremedi, istek AÇIK bırakıldı: %s", modul)
        return None


def modul_kapisi(modul: str) -> Callable[[Request], Awaitable[None]]:
    """`Depends(modul_kapisi("yara"))`: red gelirse ucun işlevi hiç koşmaz. Yanlış kısa ad açılışta patlar, sahada değil."""
    if modul not in MODULLER:
        raise ValueError(modul)

    async def kapi(request: Request) -> None:
        engel = modul_engeli(modul, request)
        if engel is not None:
            raise engel

    return kapi
