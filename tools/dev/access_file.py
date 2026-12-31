# Author: mertaygn, cglrgrkn
"""Hiç internete çıkmayan bilgisayar için imzalı hak dosyası (2.4.5 · Y839).

İnternetli kurulumda buna gerek yoktur: hak veri tabanından okunur. Dosyayı alan ekran: Ayarlar > Modüllerim (`POST /api/access/file`,
yalnız o bilgisayardan). Kabul kuralları `backend/server/src/pemf_backend/security/access_store.py:accept_file`.

ÖZEL ANAHTAR yalnız verilen dosyadan okunur; ekrana, çıktıya ve günlüğe yazılmaz. Anahtar DEPO DIŞINDA durur (depo içindeki yol
reddedilir). Bir kez üretilir: `openssl genpkey -algorithm ed25519 -out <depo dışı yol>`. Açık yarısı `access_store.PUBLIC_KEYS`e elle konur.

KULLANIM
    python tools/dev/access_file.py public --key <özel anahtar>
    python tools/dev/access_file.py sign --key <özel anahtar> --key-id k1 --id <lisans no> --machine <ekrandaki kod> --access <my_access.json> --out <dosya>
`my_access.json`: o kliniğin `my_access()` yanıtı. Çıkış kodu 0 = yazıldı · 2 = girdi hatası (hiçbir şey yazılmadı)."""

from __future__ import annotations

import argparse
import base64
import json
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend" / "server" / "src"))

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey  # noqa: E402
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat, load_pem_private_key  # noqa: E402
from pemf_backend.security.access_catalog import MODULES, PARTS, PERMISSIONS  # noqa: E402

_STATES = {"open", "expired", "closed", "none", "not_given"}


class InputError(ValueError):
    pass


def _private_key(path: Path) -> Ed25519PrivateKey:
    if path.resolve().is_relative_to(ROOT):
        raise InputError("özel anahtar depo içinde duramaz")
    try:
        key = load_pem_private_key(path.read_bytes(), password=None)
    except (OSError, ValueError, TypeError) as e:
        raise InputError(f"özel anahtar okunamadı: {type(e).__name__}") from None
    if not isinstance(key, Ed25519PrivateKey):
        raise InputError("özel anahtar Ed25519 değil")
    return key


def public_text(key: Ed25519PrivateKey) -> str:
    return base64.b64encode(key.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)).decode("ascii")


def _access(path: Path) -> dict:
    """Yanlış yazılmış kod sahada sessizce "bilinmiyor" olurdu: imzadan önce sözlükle karşılaştırılır."""
    try:
        access = json.loads(path.read_text(encoding="utf-8"))
        rows = {r["code"]: r for r in access["modules"]}
    except (OSError, ValueError, KeyError, TypeError) as e:
        raise InputError(f"hak dosyası okunamadı: {type(e).__name__}") from None
    wrong = sorted(set(rows) ^ set(MODULES))
    wrong += [f"{c}: {r.get('state')}" for c, r in rows.items() if r.get("state") not in _STATES]
    wrong += [f"{c}: {p}" for c, r in rows.items() for p in r.get("parts") or [] if PARTS.get(p) != c]
    wrong += [p for p in access.get("permissions") or [] if p not in PERMISSIONS]
    if wrong:
        raise InputError("sözlüğe uymuyor: " + ", ".join(wrong))
    return access


def sign(key: Ed25519PrivateKey, body: dict) -> bytes:
    signed = json.dumps(body, ensure_ascii=False).encode("utf-8")
    doc = {
        "v": 1,
        "body": base64.b64encode(signed).decode("ascii"),
        "signature": base64.b64encode(key.sign(signed)).decode("ascii"),
    }
    return json.dumps(doc).encode("ascii")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="İmzalı hak dosyası")
    sub = ap.add_subparsers(dest="command", required=True)
    for name in ("public", "sign"):
        sub.add_parser(name).add_argument(
            "--key", type=Path, required=True, help="özel anahtar dosyası (PEM, depo dışında)"
        )
    s = sub.choices["sign"]
    s.add_argument("--key-id", required=True, help="PUBLIC_KEYS'teki kimlik")
    s.add_argument("--id", required=True, help="lisans numarası")
    s.add_argument("--machine", required=True, help="ekranın gösterdiği bilgisayar kodu")
    s.add_argument("--access", type=Path, required=True)
    s.add_argument("--issued", type=date.fromisoformat, default=None, help="YYYY-AA-GG (varsayılan: bugün)")
    s.add_argument("--out", type=Path, required=True)
    a = ap.parse_args(argv)
    try:
        key = _private_key(a.key)
        if a.command == "public":
            print(public_text(key))
            return 0
        body = {
            "key": a.key_id,
            "id": a.id,
            "issued": (a.issued or date.today()).isoformat(),
            "machine": a.machine.strip().upper(),
            "access": _access(a.access),
        }
        a.out.write_bytes(sign(key, body))
    except (InputError, OSError) as e:
        print(f"HATA: {e}", file=sys.stderr)
        return 2
    print(f"yazıldı: {a.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
