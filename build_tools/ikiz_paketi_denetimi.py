# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""DI2 (istem 98 · Y436) — DİJİTAL İKİZ PAKETİ DENETİMİ (öğrencinin çevrimdışı derlemesi `apps/ikiz/dist` → paket `_internal/ikiz/dist`).

Spec (`PEMF_Backend_onedir.spec`) gömmeden ÖNCE çağırır; sorun varsa derleme DURUR. Kurallar (sözleşme v2 §2 + kabul 15 / 22):
  * `index.html` + `ikiz-paketi.json` var; bildirim `{surum, kaynakDepo, kaynakCommit, tarih, lisanslar, dosyalar: {göreli yol: sha256}}`
  * `dosyalar` klasörle BİREBİR (eksik / fazla / özet farkı yok) — kabul edilen etiketli sürüm sessizce değişemez
  * toplam ≤ 20 MB
  * HTML'de satır içi `<script>` yok (CSP), `src` / `href` dış adres (`http:` / `https:` / `//`) ya da kök-mutlak (`/…`) değil — göreli yol şartı
    (ikiz `/ikiz/` altında sunulur; Vite varsayılanı `/assets/…` orada 404 verir → `base: "./"`).
Bağımlılık yok (stdlib) — spec ürün paketini içe aktarmadan yükler.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import sys

BILDIRIM = "ikiz-paketi.json"
AZAMI_BAYT = 20 * 1024 * 1024
ZORUNLU = ("surum", "kaynakDepo", "kaynakCommit", "tarih", "lisanslar", "dosyalar")
_SCRIPT = re.compile(r"<script\b([^>]*)>", re.I)
_ADRES = re.compile(r"""\b(?:src|href)\s*=\s*["']?([^"'\s>]+)""", re.I)


def _sha256(yol: str) -> str:
    h = hashlib.sha256()
    with open(yol, "rb") as fh:
        for parca in iter(lambda: fh.read(1 << 20), b""):
            h.update(parca)
    return h.hexdigest()


def dosyalar(dist: str) -> dict[str, str]:
    """Klasördeki dosyalar (bildirim hariç) → {göreli '/' yol: sha256}."""
    out = {}
    for kok, _, adlar in os.walk(dist):
        for ad in adlar:
            tam = os.path.join(kok, ad)
            rel = os.path.relpath(tam, dist).replace(os.sep, "/")
            if rel != BILDIRIM:
                out[rel] = _sha256(tam)
    return out


def html_sorunlari(ad: str, metin: str) -> list[str]:
    sorun = []
    for m in _SCRIPT.finditer(metin):
        if not re.search(r"\bsrc\s*=", m.group(1), re.I):
            sorun.append(f"{ad}: satır içi <script> (CSP çalıştırmaz — betiği dosyaya taşıyın)")
    for m in _ADRES.finditer(metin):
        a = m.group(1)
        if re.match(r"(?i)(https?:)?//", a):
            sorun.append(f"{ad}: dış adres {a} (internetsiz çalışmalı)")
        elif a.startswith("/"):
            sorun.append(f"{ad}: kök-mutlak yol {a} (göreli olmalı — Vite `base: \"./\"`)")
    return sorun


def denetle(dist: str) -> list[str]:
    """Sorun listesi (boş = geçti)."""
    if not os.path.isfile(os.path.join(dist, "index.html")):
        return ["index.html yok"]
    try:
        with open(os.path.join(dist, BILDIRIM), encoding="utf-8") as fh:
            bil = json.load(fh)
    except (OSError, ValueError) as e:
        return [f"{BILDIRIM} okunamadı: {e}"]
    if not isinstance(bil, dict) or any(k not in bil for k in ZORUNLU) or not isinstance(bil["dosyalar"], dict):
        return [f"{BILDIRIM} eksik alan (zorunlu: {', '.join(ZORUNLU)})"]
    sorun = []
    gercek = dosyalar(dist)
    beyan = {str(k): str(v).lower() for k, v in bil["dosyalar"].items()}
    for y in sorted(set(gercek) - set(beyan)):
        sorun.append(f"bildirimde olmayan dosya: {y}")
    for y in sorted(set(beyan) - set(gercek)):
        sorun.append(f"bildirimdeki dosya yok: {y}")
    for y in sorted(set(gercek) & set(beyan)):
        if gercek[y] != beyan[y]:
            sorun.append(f"özet tutmuyor: {y}")
    toplam = sum(os.path.getsize(os.path.join(dist, *y.split("/"))) for y in gercek)
    if toplam > AZAMI_BAYT:
        sorun.append(f"toplam {toplam} bayt > {AZAMI_BAYT}")
    for y in sorted(gercek):
        if y.lower().endswith((".html", ".htm")):
            with open(os.path.join(dist, *y.split("/")), encoding="utf-8", errors="replace") as fh:
                sorun.extend(html_sorunlari(y, fh.read()))
    return sorun


def bildirim_yaz(dist: str, surum: str, kaynak_depo: str, kaynak_commit: str, tarih: str, lisanslar: list) -> dict:
    """Koordinatör yardımcısı: kabul edilen derlemenin bildirimini yazar (özetler klasörden)."""
    bil = {
        "surum": surum,
        "kaynakDepo": kaynak_depo,
        "kaynakCommit": kaynak_commit,
        "tarih": tarih,
        "lisanslar": list(lisanslar),
        "dosyalar": dict(sorted(dosyalar(dist).items())),
    }
    with open(os.path.join(dist, BILDIRIM), "w", encoding="utf-8", newline="\n") as fh:
        json.dump(bil, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    return bil


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if len(argv) != 1:
        print("kullanım: python build_tools/ikiz_paketi_denetimi.py <dist klasörü>")
        return 2
    sorun = denetle(argv[0])
    for s in sorun:
        print("SORUN:", s)
    print("GEÇTİ" if not sorun else f"{len(sorun)} sorun")
    return 1 if sorun else 0


if __name__ == "__main__":  # pragma: no cover — komut satırı girişi
    sys.exit(main())
