# Author: mertaygn, cglrgrkn
"""ERİŞİM KAPISI — üç eksen (izin, modül, parça) TEK karar işlevinde (2.4.5 · Y821–Y823, Y839).

KİLİT KAPALI DOĞAR (`KIP`): kapı ilk satırda döner; hak okunmaz, ağa çıkılmaz, dosya ve günlük yazılmaz.

⚠️ TİCARİ kapıdır, güvenlik kontrolü DEĞİL. Yalnız YENİ iş başlatan ve hasta kaydı yazan / silen uçlara konur (hangisine ne:
`backend/server/tests/data/module_routes.tsv`). ACİL DURDUR, durdurma (0 Hz ve `start=false` dahil), süren seansın uçları, sensör, geçmiş,
PDF / CSV ve yedek bu kapıya GİRMEZ. Bobin sürenlerde `estop_latch.baslatma_engeli`nden SONRA gelir.
⚠️ YANLIŞ KİLİTLEMEK YANLIŞ AÇMAKTAN KÖTÜDÜR: kapı ya da hak kaynağı istisna atarsa istek geçer, günlüğe yazılır.

SIRA: 1 kimsin (401) · 2 kliniğin etkin mi (403; herkese açık modülde sorulmaz) · 3 iznin var mı (403) · 4 modül açık mı (402) · 5 kayıt senin mi (404, ucun kendi işi) ·
6 parça açık mı (402). Hakkın nereden geldiğini kapı bilmez: `access_store.snapshot`."""

from __future__ import annotations

import asyncio
import logging
import threading
import time
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any, Mapping

from fastapi import HTTPException, Request

from pemf_backend.common import translate as ceviri
from pemf_backend.security.access_catalog import (
    MODULES,
    OPEN_TO_ALL,
    PARTS,
    PERMISSIONS,
    ai_pro_target,
)

logger = logging.getLogger(__name__)

#: "kapali" → hiçbir şey yapılmaz · "yalniz_kaydet" → karar günlüğe yazılır, kimse reddedilmez · "uygula" → reddedilir.
#: KOD SABİTİDİR (Y194 kalıbı): ortam değişkeni bu sürümde kilidi açamaz.
KIP = "kapali"

#: Bitişten sonra modülün açık kaldığı ek süre (gün). Veri tabanı `grace_days` gönderirse o geçerlidir.
GRACE_DAYS = 30
#: `access_required(module=AI_PRO)`: modül ve parça ucun içinde, seçilen hedeften çıkar.
AI_PRO = "ai-pro"


@dataclass(frozen=True)
class Snapshot:
    """İsteği yapan kişinin bu bilgisayardaki hâli (`access_store.snapshot`)."""

    signed_in: bool = False
    #: `my_access()` alanları. None = hiç okunamadı: "alınmamış" DEĞİL, "bilinmiyor".
    access: Mapping[str, Any] | None = None
    source: str = "none"  # none | online | file
    as_of: str | None = None
    #: Saat geri alınsa da görülen en ileri gün.
    today: date = date.min
    #: Veri tabanındaki genel düğme kapalı: herkeste her şey açık.
    lock_off: bool = False
    #: Kişinin özeti (denetim kaydı için; e-posta değil).
    person: str = ""


@dataclass(frozen=True)
class Denial:
    status: int
    code: str
    reason: str | None = None
    module: str | None = None
    part: str | None = None
    permission: str | None = None
    until: str | None = None
    read_only: bool | None = None

    def body(self) -> dict:
        return {
            "code": self.code,
            "reason": self.reason,
            "module": self.module,
            "part": self.part,
            "permission": self.permission,
            "until": self.until,
            "read_only": self.read_only,
            "message": _message(self.code, self.reason),
        }

    def error(self) -> HTTPException:
        why = f"{self.code}:{self.reason}" if self.reason else self.code
        return HTTPException(self.status, self.body(), headers={"X-PEMF-Neden": why})


#: `modules[].state` → neden. Tabloda olmayan her durum "unknown" sayılır: satın almış birine "almadınız" denmez.
_REASONS = {
    "none": "clinic_not_licensed",
    "closed": "clinic_not_licensed",
    "expired": "expired",
    "not_given": "user_not_granted",
}


def _message(code: str, reason: str | None) -> str:
    """Reddin kullanıcı metni, isteğin dilinde. Hiçbiri satış sözü taşımaz (telefonda da aynı metin çıkar)."""
    if code == "sign_in_required":
        return ceviri.t("modulKilidi.girisGerekli")
    if code == "clinic_inactive":
        return ceviri.t("modulKilidi.klinikKapali")
    if code == "forbidden":
        return ceviri.t("modulKilidi.izinYok")
    if code == "part_not_licensed":
        if reason == "user_not_granted":
            return ceviri.t("modulKilidi.parcaSizeVerilmedi")
        return ceviri.t("modulKilidi.parcaKlinikteYok")
    return {
        "clinic_not_licensed": ceviri.t("modulKilidi.satinAlinmadi"),
        "expired": ceviri.t("modulKilidi.suresiBitti"),
        "user_not_granted": ceviri.t("modulKilidi.sizeVerilmedi"),
    }.get(reason or "", ceviri.t("modulKilidi.okunamadi"))


def parse_day(value: object) -> date | None:
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def module_rows(who: Snapshot) -> dict[str, dict]:
    """Kişinin modül satırları, süresi BUGÜN yeniden hesaplanmış: bilgi günler önce okunmuş olabilir."""
    access = who.access or {}
    grace = access.get("grace_days")
    if not isinstance(grace, int):
        grace = GRACE_DAYS
    out = {}
    for row in access.get("modules") or []:
        last = parse_day(row.get("until"))
        if row.get("state") == "open" and last and who.today > last + timedelta(days=grace):
            row = {**row, "state": "expired"}
        out[row.get("code")] = row
    return out


def decide(
    who: Snapshot, *, module: str | None = None, part: str | None = None, permission: str | None = None
) -> Denial | None:
    """TEK KARAR İŞLEVİ (saf). None = geçebilir.

    İzin yalnız klinik üyesinde sorulur. Kliniği olmayan kişinin (ev sahibi) rolü yoktur: kendi hastasını kaydeder, herkese açık modülü
    kullanır, ötekilerde neden "klinikte yok"tur. Hakkı hiç okunamamış kişide de izin sorulmaz; modülde neden `unknown`. Kapatılmış kliniğin
    çalışanı herkese açık modülde girişsiz kişi gibidir: çıkış yapınca başlatabildiği seansı girişliyken de başlatır."""

    def no(status: int, code: str, reason: str | None = None, until=None, read_only=None) -> Denial:
        return Denial(status, code, reason, module, part, permission, until, read_only)

    if who.lock_off:
        return None
    free = module in OPEN_TO_ALL
    if not who.signed_in:
        return None if free else no(401, "sign_in_required")
    access = who.access
    if access is None:
        return None if free or module is None else no(402, "module_not_licensed", "unknown")
    clinic = access.get("clinic")
    if clinic and clinic.get("active") is False:
        return None if free else no(403, "clinic_inactive")
    if permission and clinic and permission not in (access.get("permissions") or []):
        return no(403, "forbidden")
    if free or module is None:
        return None
    row = module_rows(who).get(module) or {}
    if row.get("state") != "open":
        return no(402, "module_not_licensed", _REASONS.get(row.get("state"), "unknown"), row.get("until"))
    parts = row.get("parts")
    if part and parts is not None and part not in parts:
        in_clinic = (access.get("clinic_parts") or {}).get(module)
        given = in_clinic is None or part in in_clinic
        reason = "user_not_granted" if given else "clinic_not_licensed"
        return no(402, "part_not_licensed", reason, row.get("until"), read_only=True)
    return None


# ── Uca bağlama ──────────────────────────────────────────────────────────────
class AccessGate:
    """Bir ucun kapısı. `deferred`: karar ucun İÇİNDE verilir (durdurma ayrımından ya da hedef seçiminden sonra); bağımlılık yalnız
    kapıyı isteğe bırakır, uç `check` / `check_async` çağırır."""

    def __init__(self, module: str | None, part: str | None, permission: str | None, deferred: bool):
        self.module, self.part, self.permission, self.deferred = module, part, permission, deferred

    async def __call__(self, request: Request) -> None:
        if KIP == "kapali":
            return
        if self.deferred:
            request.state.access_gate = self
        else:
            await asyncio.to_thread(_apply, request, self.module, self.part, self.permission)


def access_required(
    *, module: str | None = None, part: str | None = None, permission: str | None = None, deferred: bool = False
) -> AccessGate:
    """`Depends(access_required(module="yara", part="cell_scratch", permission="analysis.run"))`. Yanlış ad açılışta patlar, sahada değil."""
    known = (
        (module is None or module in MODULES or (module == AI_PRO and deferred))
        and (part is None or PARTS.get(part) == module)
        and (permission in PERMISSIONS if permission is not None else module is not None)
    )
    if not known:
        raise ValueError(f"erişim kapısı: module={module!r} part={part!r} permission={permission!r}")
    return AccessGate(module, part, permission, deferred)


def check(request: Request, ai_pro_model: str | None = None) -> None:
    """Ucun içinden: `deferred` kapının kararı. AI Pro'da modül ve parça seçilen hedeften çıkar. İmza doğrular, dosya okuyabilir: yalnız
    iş parçacığında koşan (`def`) uçtan çağrılır, `async` uç `check_async` kullanır."""
    if KIP == "kapali":
        return
    gate: AccessGate | None = getattr(request.state, "access_gate", None) if request else None
    if gate is None:
        logger.error("Erişim kapısı bu uca takılmamış, istek AÇIK bırakıldı: %s", request and request.url.path)
        return
    module, part = ai_pro_target(ai_pro_model) if gate.module == AI_PRO else (gate.module, gate.part)
    _apply(request, module, part, gate.permission)


async def check_async(request: Request) -> None:
    """`check`, olay döngüsünün DIŞINDA (ACİL DURDUR beklemesin)."""
    if KIP != "kapali":
        await asyncio.to_thread(check, request)


def _apply(request: Request, module: str | None, part: str | None, permission: str | None) -> None:
    from pemf_backend.security import access_store

    try:
        who = access_store.snapshot(request)
        denial = decide(who, module=module, part=part, permission=permission)
        if denial is not None:
            _record(request, who, denial)
            access_store.recheck(request)
    except Exception:
        logger.exception("Erişim kapısı karar veremedi, istek AÇIK bırakıldı: %s %s %s", module, part, permission)
        return
    if denial is not None and KIP == "uygula":
        raise denial.error()


_REPEAT_SECONDS = 60.0
_recorded: dict[tuple, float] = {}
_recorded_lock = threading.Lock()


def _record(request: Request, who: Snapshot, denial: Denial) -> None:
    """Ret kaydı (hasta bilgisi yazılmaz); aynı ret dakikada bir kez."""
    path = getattr(request.scope.get("route"), "path", "") or ""
    key = (who.person, path, denial)
    now = time.monotonic()
    with _recorded_lock:
        for old in [k for k, t in _recorded.items() if now - t >= _REPEAT_SECONDS]:
            del _recorded[old]
        if key in _recorded:
            return
        _recorded[key] = now
    if KIP != "uygula":
        logger.info("Erişim kapısı (yalnız kayıt): %s reddedilirdi, %s %s", path, denial.code, denial.reason or "")
        return
    from pemf_backend.security import audit_log

    detail = {k: v for k, v in denial.body().items() if v is not None and k != "message"}
    audit_log.kimlikli_yaz(
        request, "authz.denied", scope=path, outcome="denied", detail={**detail, "person": who.person}
    )


# ── Arayüzün okuduğu özet ────────────────────────────────────────────────────
_EMPTY = {
    "v": 1,
    "user_id": None,
    "is_platform_admin": False,
    "clinic": None,
    "role": None,
    "role_name": None,
    "permissions": [],
    "clinic_modules": [],
    "user_modules": None,
    "enabled_modules": [],
    "clinic_parts": None,
    "user_parts": None,
    "modules": [],
    "catalog": None,
}


def lock_state() -> str:
    return {"kapali": "off", "uygula": "on"}.get(KIP, "log")


def summary(who: Snapshot | None) -> dict:
    """`GET /api/access/me` gövdesi. Kilitler `decide` ile üretilir; arayüz hiçbirini kendisi hesaplamaz."""
    lock = lock_state()
    out = {"lock": lock, "signed_in": False, "source": "none", "as_of": None, **_EMPTY}
    out |= {"locks": {}, "part_locks": {}, "denied": []}
    if who is None or lock == "off" or who.lock_off:
        return out | {"lock": "off"}
    access = who.access or {}
    out |= {k: access[k] for k in _EMPTY if k in access}
    out |= {"signed_in": who.signed_in, "source": who.source, "as_of": who.as_of}

    def short(denial: Denial) -> dict:
        return {"code": denial.code, "reason": denial.reason, "until": denial.until}

    modules = {m: decide(who, module=m) for m in MODULES}
    parts = {p: decide(who, module=m, part=p) for p, m in PARTS.items()}
    asked = {p: decide(who, module=m, permission=p) for p, m in PERMISSIONS.items()}
    if who.access is not None:
        out["modules"] = list(module_rows(who).values())
        out["enabled_modules"] = [m for m in MODULES if modules[m] is None]
    out["locks"] = {m: short(d) for m, d in modules.items() if d}
    out["part_locks"] = {p: short(d) for p, d in parts.items() if d}
    out["denied"] = [p for p, d in asked.items() if d and d.status != 402]
    return out
