# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""GÖMÜLÜ DEĞER KAPISI (GK6 YENİ-A1) — derlenen arayüzün içine gömülen değerler kaynakla aynı mı; değilse derleme DURUR.

ÖLÇÜLEN (29-12): sürüm 2.4.4'e yükseltildikten sonra `expo export` ortak Metro önbelleğiyle hâlâ 2.4.3 gömüyordu (`app.json` önbellek
anahtarında yok). Dosya doğru, paket yanlış; paket kendini eski sürüm sanıyordu.

Denetlenen: `tools/version/versions.json` (mobil sürüm, Android sürüm kodu) · `app.json`'un kalanı · `EXPO_PUBLIC_*` (ortam değişkeni → .env dosyası → koddaki
varsayılan). `EXPO_PUBLIC_*` değerleri YAZDIRILMAZ, yalnız eşit / FARKLI.

Kullanım (çıkış 0 = eşit, 1 = farklı ya da okunamadı):
    python tools/build/embedded_values_gate.py web   --dist frontend/ui/dist
    python tools/build/embedded_values_gate.py paket --zip assets/release/base-app.zip      # zip'in İÇİNDEN okur
    python tools/build/embedded_values_gate.py apk   --apk assets/release/PEMF_Vet_Mobil.apk
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import zipfile
from pathlib import Path

KOK = Path(__file__).resolve().parents[2]
WEB_JS = "_expo/static/js/web/"
PAKET_WEB_JS = "PEMF_Backend/_internal/frontend/dist/" + WEB_JS
#: Expo'nun web çıktısına koymadığı bölümler (yalnız telefon derlemesi okur).
WEBDE_YOK = ("ios", "android", "plugins")

_DIZGE = re.compile(r"""(["'`])(\{(?:\\.|(?!\1)[^\\])*\})\1""", re.S)
_KACIS = re.compile(r"\\(?:u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|(.))", re.S)
_ORTAM = re.compile(r"""process\.env\.(EXPO_PUBLIC_\w+)(?:\s*\?\?\s*"([^"]*)")?""")
_ENV_SATIRI = re.compile(r"""^\s*(EXPO_PUBLIC_\w+)\s*=\s*(["']?)(.*?)\2\s*$""", re.M)


class Okunamadi(Exception):
    """Denetlenecek çıktı yok / bozuk: kapı bir şey ölçmeden yeşil vermez."""


def web_metinleri(dist: Path) -> dict[str, str]:
    m = {f.name: f.read_text(encoding="utf-8") for f in sorted((Path(dist) / WEB_JS).glob("*.js"))}
    if not m:
        raise Okunamadi(f"web çıktısında betik bulunamadı: {Path(dist) / WEB_JS}")
    return m


def paket_metinleri(yol: Path) -> dict[str, str]:
    with zipfile.ZipFile(yol) as z:
        adlar = [n for n in z.namelist() if n.startswith(PAKET_WEB_JS) and n.endswith(".js")]
        m = {n[len(PAKET_WEB_JS) :]: z.read(n).decode("utf-8") for n in adlar}
    if not m:
        raise Okunamadi(f"pakette web betiği bulunamadı: {Path(yol).name} · {PAKET_WEB_JS}")
    return m


def _coz(govde: str) -> str:
    """JS dizge gövdesini düz metne çevir."""
    ozel = {"n": "\n", "r": "\r", "t": "\t", "b": "\b", "f": "\f"}
    return _KACIS.sub(lambda k: chr(int(k[1] or k[2], 16)) if k[1] or k[2] else ozel.get(k[3], k[3]), govde)


def gomulu_app(metinler: dict[str, str]) -> list[dict]:
    """Betiklerin içindeki `app.json` kopyaları (expo-constants `manifest`)."""
    bulunan = []
    for metin in metinler.values():
        for k in _DIZGE.finditer(metin):
            if "sdkVersion" not in k[2]:
                continue
            try:
                v = json.loads(_coz(k[2]))
            except ValueError:
                continue
            if "slug" in v:
                bulunan.append(v)
    return bulunan


def ortam_degerleri(kok: Path) -> dict[str, str | None]:
    """Kaynağın okuduğu her `EXPO_PUBLIC_*` → derlemede beklenen değer (None: verilmemiş, çalışma anında hesaplanır)."""
    ui = Path(kok) / "frontend" / "ui"
    d: dict[str, str | None] = {}
    for f in sorted((ui / "src").rglob("*.ts*")):
        if "__tests__" in f.parts:
            continue
        for ad, varsayilan in _ORTAM.findall(f.read_text(encoding="utf-8")):
            d[ad] = d.get(ad) or varsayilan or None
    for ad in (
        ".env",
        ".env.production",
        ".env.local",
        ".env.production.local",
    ):  # Expo'nun önceliği: sonraki öndekini ezer
        if (ui / ad).is_file():
            for k in _ENV_SATIRI.finditer((ui / ad).read_text(encoding="utf-8")):
                if k[1] in d:
                    d[k[1]] = k[3] or None
    return {ad: os.environ.get(ad) or v for ad, v in d.items()}


def _farklar(beklenen, bulunan, yol: str = "") -> list[str]:
    """Kaynakta olup çıktıda aynı olmayan alanların yolu. Çıktının fazlası (Expo'nun eklediği alan / izin) fark sayılmaz."""
    if isinstance(beklenen, dict) and isinstance(bulunan, dict):
        return [y for k, v in beklenen.items() for y in _farklar(v, bulunan.get(k), f"{yol}.{k}" if yol else k)]
    if isinstance(beklenen, list) and isinstance(bulunan, list):
        return [] if all(x in bulunan for x in beklenen) else [yol]
    return [] if beklenen == bulunan else [yol]


def _app_denetle(kopyalar: list[dict], kok: Path, atla: tuple[str, ...]) -> list[tuple[str, bool, str]]:
    kaynak = json.loads((Path(kok) / "frontend" / "ui" / "app.json").read_text(encoding="utf-8"))["expo"]
    surum = json.loads((Path(kok) / "tools" / "version" / "versions.json").read_text(encoding="utf-8"))["mobile"]
    if not kopyalar:
        raise Okunamadi("çıktıda gömülü app.json kopyası bulunamadı (Expo biçimi değiştiyse kapıyı güncelleyin)")
    s = []
    for m in kopyalar:
        ok = m.get("version") == surum["name"]
        s.append(
            (
                "version",
                ok,
                f"({m.get('version')})" if ok else f"çıktıda {m.get('version')}, versions.json'da {surum['name']}",
            )
        )
        if "android" not in atla:
            kod = (m.get("android") or {}).get("versionCode")
            ok = kod == surum["androidVersionCode"]
            s.append(
                (
                    "android.versionCode",
                    ok,
                    f"({kod})" if ok else f"çıktıda {kod}, versions.json'da {surum['androidVersionCode']}",
                )
            )
        kalan = {k: v for k, v in kaynak.items() if k not in atla and k != "version"}
        fark = [y for y in _farklar(kalan, m) if y != "android.versionCode"]
        s += [(y, False, "app.json'dan farklı") for y in fark] or [
            ("app.json'un kalanı", True, f"({len(kalan)} bölüm)")
        ]
    return s


def _ortam_denetle(var_mi, kok: Path) -> list[tuple[str, bool, str]]:
    return [
        (ad, True, "(verilmemiş)") if not v else (ad, var_mi(v), "" if var_mi(v) else "beklenen değer çıktıda yok")
        for ad, v in sorted(ortam_degerleri(kok).items())
    ]


def denetle(metinler: dict[str, str], kok: Path = KOK) -> list[tuple[str, bool, str]]:
    """Web betikleri → [(ad, eşit mi, not)]."""
    hepsi = "\n".join(metinler.values())
    return _app_denetle(gomulu_app(metinler), kok, WEBDE_YOK) + _ortam_denetle(lambda v: v in hepsi, kok)


def denetle_apk(yol: Path, kok: Path = KOK) -> list[tuple[str, bool, str]]:
    """APK: `assets/app.config` (uygulamanın okuduğu app.json kopyası) + JS paketinin (Hermes) dizge tablosu."""
    with zipfile.ZipFile(yol) as z:
        ayar = json.loads(z.read("assets/app.config").decode("utf-8"))
        js = z.read("assets/index.android.bundle")
    return _app_denetle([ayar], kok, ()) + _ortam_denetle(lambda v: v.encode("utf-8") in js, kok)


def main(argv: list[str] | None = None) -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser(description="Gömülü değer kapısı")
    alt = p.add_subparsers(dest="tur", required=True)
    alt.add_parser("web").add_argument("--dist", required=True)
    alt.add_parser("paket").add_argument("--zip", required=True)
    alt.add_parser("apk").add_argument("--apk", required=True)
    a = p.parse_args(argv)
    try:
        if a.tur == "web":
            s = denetle(web_metinleri(Path(a.dist)))
        elif a.tur == "paket":
            s = denetle(paket_metinleri(Path(a.zip)))
        else:
            s = denetle_apk(Path(a.apk))
    except (Okunamadi, OSError, KeyError, ValueError, zipfile.BadZipFile) as h:
        print(f"GÖMÜLÜ DEĞER KAPISI: KIRMIZI — okunamadı: {type(h).__name__}: {h}")
        return 1
    for ad, ok, ek in s:
        print(f"  [{'eşit' if ok else 'FARKLI'}] {ad} {ek}".rstrip())
    kotu = sum(not ok for _, ok, _ in s)
    print(f"GÖMÜLÜ DEĞER KAPISI: {'KIRMIZI — ' + str(kotu) + ' değer kaynaktan farklı' if kotu else 'eşit'}")
    return 1 if kotu else 0


if __name__ == "__main__":
    raise SystemExit(main())
