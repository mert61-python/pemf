# Author: mertaygn, cglrgrkn
"""ERİŞİM BİLGİSİNİN BU BİLGİSAYARDAKİ KOPYASI (2.4.5 · Y839) — kim, neye haklı; internetsiz de aynı hızda.

KAYNAK veri tabanıdır (`my_access()`, kişinin kendi oturumuyla); yanıt kişi başına bu bilgisayara mühürlenir ve istekler YALNIZ mühürlü
kopyayı okur, ağ beklemez. Yenileme arka plandadır: hesap ilk görüldüğünde (açılış, giriş, hesap değişimi), saatte bir ve ret alınınca;
`POST /api/access/refresh` beklemeli yeniler. Kilit kapalıyken (`module_gate.KIP`) bu dosyadan yalnız `forget` çağrılır.

KİMLİK istekteki beyandan alınmaz: belirtecin imzası projenin anahtarıyla doğrulanır (anahtarın mühürlü kopyası internetsiz de durur). Süresi
geçmiş belirteç kabul edilir, çünkü internetsiz yenilenemez. Belirteçsiz tek yol bu bilgisayarın kendi ekranındaki internetsiz oturumdur
(başlatıcı şifreyi eşleştirmiştir, Y57).

SAAT: görülen en ileri gün geçerlidir (geri alınan saat süreyi uzatmaz). Birden ileri atlayan saat ancak sonraki açılışta kabul edilir.
Sunucudan gelen gün ikisini de düzeltir."""

from __future__ import annotations

import base64
import json
import logging
import os
import threading
import time
import uuid
from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

from pemf_backend.security import secrets_manager, token
from pemf_backend.security.module_gate import GRACE_DAYS, Snapshot, parse_day

logger = logging.getLogger(__name__)

#: İmzalı dosyanın açık anahtarları: kimlik → Ed25519 açık anahtarı (base64). BOŞ = hiçbir dosya kabul edilmez. Özel anahtar depoya girmez.
PUBLIC_KEYS: dict[str, str] = {}

REFRESH_SECONDS = 3600.0
RETRY_SECONDS = 60.0
#: Bundan uzun bir sıçrama "saat ileri atladı" sayılır; bilgisayar gerçekten uzun kapalı kaldıysa bir açılış sonra kabul edilir.
JUMP_DAYS = 7

_RUN = uuid.uuid4().hex
_DEVICE, _FILE = "device", "file"
_lock = threading.RLock()
_records: dict[str, dict] | None = None
_tried: dict[str, float] = {}
_fresh: dict[str, float] = {}
#: E-posta özeti → kaç kez unutuldu (`forget`): o sırada süren yenileme kaydı geri yazmasın.
_forgotten: dict[str, int] = {}


def _now() -> datetime:
    return datetime.now(timezone.utc)


# ── Mühür ────────────────────────────────────────────────────────────────────
def _folder() -> Path:
    from pemf_backend.common.path_utils import get_app_data_directory

    return get_app_data_directory() / "access"


def _open(path: Path) -> dict | None:
    """Mührü bu bilgisayarda açılan kayıt; yok, bozuk, mühürsüz, başka bilgisayarın ya da başka kişinin dosyasıysa None."""
    try:
        stored = path.read_bytes()
    except FileNotFoundError:
        return None
    try:
        text = stored.decode("ascii")
        if not secrets_manager.is_sealed(text):
            raise ValueError("mühür yok")
        record = json.loads(secrets_manager._dec(text))
        if record["name"] != path.stem:
            raise ValueError("başka kaydın dosyası")
        return record
    except Exception as e:
        logger.warning("Erişim bilgisi dosyası kullanılmıyor (%s): %s", path.name, e)
        return None


def _all() -> dict[str, dict]:
    """Bütün kayıtlar; dosyalar süreçte bir kez okunur. Okuma hatası (erişim reddi) yükselir: kapı o isteği açık bırakır, sonraki yeniden
    dener."""
    global _records
    with _lock:
        if _records is None:
            folder = _folder()
            names = {p.stem for p in folder.iterdir() if p.suffix in (".seal", ".copy")} if folder.is_dir() else set()
            found = {n: _open(folder / f"{n}.seal") or _open(folder / f"{n}.copy") for n in names}
            _records = {n: r for n, r in found.items() if r}
        return _records


def _save(name: str, record: dict) -> None:
    """Belleğe ve iki kopya hâlinde diske (biri yarım kalırsa öteki okunur). Yazılamazsa bilgi bu çalışma boyunca bellekte geçerlidir."""
    record = {"name": name, **record}
    with _lock:
        _all()[name] = record
        try:
            sealed = secrets_manager._enc(json.dumps(record, ensure_ascii=False), critical=True).encode("ascii")
            folder = _folder()
            folder.mkdir(exist_ok=True)
            for suffix in (".seal", ".copy"):
                temp = folder / f"{name}{suffix}.tmp"
                temp.write_bytes(sealed)
                os.replace(temp, folder / f"{name}{suffix}")
        except Exception:
            logger.warning("Erişim bilgisi bu bilgisayara yazılamadı", exc_info=True)


def forget(email: str) -> None:
    """Bu bilgisayardan çıkan, şifresi değişen ya da hesabını silen kişinin kaydı diskten silinir (hesap numarası, klinik adı, rol taşır).

    Bellekteki hak program kapanana dek kalır, yalnız e-posta bağı kopar: aynı hesapla bağlı telefon işin ortasında kilitlenmez, internetsiz
    giriş ise onu artık bulamaz. Kayıt yoksa hiçbir şey yapmaz."""
    if not email.strip():
        return
    mail = token.kimlik_ozeti(email.strip().lower())
    with _lock:
        _forgotten[mail] = _forgotten.get(mail, 0) + 1
        try:
            for name in [n for n, r in _all().items() if r.get("mail") == mail]:
                _all()[name] = {**_all()[name], "mail": None}
                _fresh.pop(name, None)
                for suffix in (".seal", ".copy"):
                    (_folder() / f"{name}{suffix}").unlink(missing_ok=True)
        except OSError as e:
            logger.warning("Çıkan kişinin erişim bilgisi silinemedi (%s)", type(e).__name__)


# ── Gün ──────────────────────────────────────────────────────────────────────
def _today() -> date:
    now = _now().date()
    with _lock:
        device = _all().get(_DEVICE, {})
        days = [parse_day(device.get("day"))] + [parse_day(r.get("as_of")) for r in _all().values()]
        seen = max((d for d in days if d), default=None)
        jump = parse_day(device.get("jump"))
        if seen is None or now <= seen + timedelta(days=JUMP_DAYS):
            today = max(now, seen or now)
            jump = None
        elif jump and now >= jump and device.get("jump_run") != _RUN:
            today, jump = now, None
        else:
            today = seen
            if not jump or now < jump:
                jump = now
        changed = {"day": today.isoformat(), "jump": jump.isoformat() if jump else None}
        if any(device.get(k) != v for k, v in changed.items()):
            _save(_DEVICE, {**device, **changed, "jump_run": _RUN if jump else None})
        return today


# ── Kimlik ───────────────────────────────────────────────────────────────────
def _local_keys(zorla: bool = False) -> dict:
    """İmza anahtarları; ağa ÇIKMADAN (bellekteki, yoksa mühürlü kopya)."""
    return token._jwks_onbellek["anahtarlar"] or token._jwks_coz(_all().get(_DEVICE, {}).get("jwks"))


def _signed_in_person(bearer: str) -> str:
    claims = token.jwt_imzali_govde(bearer, _local_keys)
    return token.kimlik_ozeti(claims["sub"]) if claims else ""


def _offline_person(request) -> str:
    from pemf_backend.api.auth_router import offline_account
    from pemf_backend.security.auth import cihazin_kendisinden_mi

    mail = offline_account() if cihazin_kendisinden_mi(request) else ""
    if not mail:
        return ""
    mail = token.kimlik_ozeti(mail)
    return next((n for n, r in _all().items() if r.get("mail") == mail), mail)


def snapshot(request) -> Snapshot:
    """İsteği yapan kişi ve hakkı. Ağa çıkmaz; bilgi eskiyse yenilemeyi arka planda başlatır."""
    bearer = token._bearer_token(request)
    person = _signed_in_person(bearer) if bearer else ""
    if bearer:
        refresh_soon(bearer, person)
    # Bu bilgisayarda imza anahtarı henüz hiç yoksa belirteç doğrulanamaz: "giriş yapın" denmez, hakkı okunamamış kişi sayılır.
    unproven = bool(bearer) and not _local_keys()
    person = person or _offline_person(request)
    today = _today()
    record = _all().get(person) if person else None
    if record is None:
        record = _all().get(_FILE)
        limit = parse_day((record or {}).get("limit"))
        if limit and today > limit:
            record = None
    record = record or {}
    access = record.get("access")
    lock = (access or _all().get(_DEVICE, {})).get("lock")
    return Snapshot(
        signed_in=bool(person or access or unproven),
        access=access,
        source=record.get("source", "none"),
        as_of=record.get("as_of"),
        today=today,
        lock_off=lock is False,
        person=person,
    )


# ── Yenileme ─────────────────────────────────────────────────────────────────
def refresh_soon(bearer: str, person: str = "", older_than: float = REFRESH_SECONDS) -> None:
    """Arka planda yeniler: bu çalışmada hiç yenilenmemiş ya da `older_than`dan eskiyse; aynı kişi için dakikada en çok bir deneme.
    Tanınmayan belirteçlerin hepsi tek kişi sayılır (uydurma belirteçle ağ yorulmasın)."""
    now = time.monotonic()
    with _lock:
        if (
            now - _fresh.get(person, -REFRESH_SECONDS) < older_than
            or now - _tried.get(person, -REFRESH_SECONDS) < RETRY_SECONDS
        ):
            return
        _tried[person] = now
    threading.Thread(target=refresh, args=(bearer,), name="access-refresh", daemon=True).start()


def recheck(request) -> None:
    """Ret alan kişinin hakkı az önce açılmış olabilir: bilgi bir dakikadan eskiyse arka planda yeniden okunur."""
    bearer = token._bearer_token(request)
    if bearer:
        refresh_soon(bearer, _signed_in_person(bearer), older_than=RETRY_SECONDS)


def _fetch(bearer: str) -> tuple[object, date]:
    """`my_access()` yanıtı ve sunucunun günü. Hata → raise."""
    import requests

    base = (secrets_manager.get_secret("supabase_url", generate=False) or "").rstrip("/")
    anon = (secrets_manager.get_secret("supabase_anon_key", generate=False) or "").strip()
    r = requests.post(
        base + "/rest/v1/rpc/my_access",
        json={},
        headers={"apikey": anon, "Authorization": "Bearer " + bearer, "Content-Type": "application/json"},
        timeout=token._SUPABASE_TIMEOUT,
    )
    r.raise_for_status()
    sent = r.headers.get("Date")
    return r.json(), (parsedate_to_datetime(sent) if sent else _now()).date()


def refresh(bearer: str) -> bool:
    """Kişinin hakkını kendi oturumuyla okur ve mühürler (BLOKLAR; iş parçacığında çağır). Okunamazsa eldeki bilgi olduğu gibi kalır."""
    claims = token.jwt_dogrulanmis_govde(bearer)
    if claims is None:
        return False
    mail = str(claims.get("email") or "").strip().lower()
    mail = token.kimlik_ozeti(mail) if mail else None
    forgotten = _forgotten.get(mail)
    try:
        access, day = _fetch(bearer)
        if (
            not isinstance(access, dict)
            or access.get("user_id") != claims["sub"]
            or not isinstance(access.get("modules"), list)
        ):
            raise ValueError("beklenmeyen yanıt")
    except Exception:
        logger.warning("Erişim bilgisi okunamadı, eldeki bilgi geçerli", exc_info=True)
        return False
    person = token.kimlik_ozeti(claims["sub"])
    as_of = datetime.combine(day, _now().time(), timezone.utc).isoformat(timespec="seconds")
    with _lock:
        if _forgotten.get(mail) != forgotten:
            return False
        _save(person, {"mail": mail, "source": "online", "as_of": as_of, "access": access})
        _save(_DEVICE, {"day": day.isoformat(), "lock": access.get("lock"), "jwks": token._jwks_onbellek.get("ham")})
        _fresh[person] = time.monotonic()
    return True


# ── Hiç internete çıkmayan bilgisayar: imzalı dosya ──────────────────────────
class FileRejected(ValueError):
    """`args[0]`: no_key | broken | bad_signature | older."""


def machine_code() -> str:
    """Dosyanın bağlandığı bilgisayar kodu (cihaz kimliğinin özeti; kimliğin kendisi değil)."""
    return token.kimlik_ozeti("access:" + secrets_manager.get_secret("device_id")).upper()


def accept_file(raw: bytes) -> dict:
    """İmzalı dosyayı denetleyip mühürler → {"moved", "limit"}; kabul edilmezse `FileRejected`.

    Biçim: {"v": 1, "body": "<b64 json>", "signature": "<b64>"}; imza gövdenin ham baytları üstünde. Gövde: {"key", "id", "issued", "machine",
    "access": <my_access() biçimi>}. Başka bilgisayarın dosyası reddedilmez, yüklendiği günden sonra ek süre kadar açar (bilgisayar değişmiş
    olabilir)."""
    from cryptography.exceptions import InvalidSignature
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

    if not PUBLIC_KEYS:
        raise FileRejected("no_key")
    try:
        doc = json.loads(raw)
        signed, signature = (
            base64.b64decode(doc["body"], validate=True),
            base64.b64decode(doc["signature"], validate=True),
        )
        body = json.loads(signed)
        key = PUBLIC_KEYS.get(body["key"])
    except (ValueError, KeyError, TypeError) as e:
        raise FileRejected("broken") from e
    if key is None:
        raise FileRejected("no_key")
    try:
        Ed25519PublicKey.from_public_bytes(base64.b64decode(key)).verify(signature, signed)
    except InvalidSignature as e:
        raise FileRejected("bad_signature") from e
    today = _today()
    with _lock:
        old = _all().get(_FILE, {})
        if old and body["issued"] < old["as_of"]:
            raise FileRejected("older")
        moved = body["machine"] != machine_code()
        limit = None
        if moved:
            limit = old.get("limit") if old.get("id") == body["id"] else None
            limit = limit or (today + timedelta(days=GRACE_DAYS)).isoformat()
        _save(
            _FILE,
            {"source": "file", "id": body["id"], "as_of": body["issued"], "limit": limit, "access": body["access"]},
        )
    return {"moved": moved, "limit": limit}
