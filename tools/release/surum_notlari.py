# -*- coding: utf-8 -*-
"""Kullanıcıya görünen sürüm notları — iki dil, TEK KAYNAK `docs/surum_notlari.json` (YH D1).

NEDEN VAR: telefon uygulaması güncelleme notunu manifest'in `mobile.android` bloğundan okur ve İngilizce arayüzde Türkçe `notes`u
GÖSTERMEZ (`frontend/ui/src/services/mobileUpdate.ts` — `notes_en` yoksa katalog metnine düşer, I18NI-A3.5). Blok yayında ELLE yazıldığı
için `notes_en`in bir kaynağı yoktu; ayrıca `publish_release.ps1` yalnız Türkçe not taşıyordu. İki metin artık tek dosyada durur:

    python tools/release/surum_notlari.py goster <app|launcher|mobile> <sürüm> <tr|en>   # metni yazdırır (publish_release.ps1 -Notes / -NotesEn)
    python tools/release/surum_notlari.py mobil <manifest.json>                           # mobile.android.notes + notes_en'i yazar
    python tools/release/surum_notlari.py baslatici <manifest.json>                       # launcher.notes + notes_en'i yazar (GK · Y254 a)
    python tools/release/surum_notlari.py uygulama <manifest.json>                        # KÖK notes + notes_en'i KISA nottan yazar (K7)

`mobil` komutu bloğun KENDİ sürümünün notunu yazar (APK dosyası yüklenip blok elle güncellendikten SONRA çalıştırılır); o sürümün
notu yoksa hiçbir şey yazmadan durur — eski sürümün notu yeni APK'nın üstüne yazılmaz. Ağ yok; yalnız verilen dosyaya dokunur.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

KOK = Path(__file__).resolve().parents[2]
NOTLAR = KOK / "docs" / "surum_notlari.json"
KANALLAR = ("app", "launcher", "mobile")
DILLER = {"tr": "notes", "en": "notes_en"}
#: K7 (2.4.2 incelemesi): başlatıcı onay kartının UYGULAMA notu = `app.<sürüm>.kart` / `kart_en` (KISA). Tam `notes` KULLANILMAZ: 880 × 600
#: pencerede "Güncelle" / "Şimdi değil" düğmelerini alt çubuğun arkasına itti (R242 C_sonda: kısa not → düğme alt kenarı 545 px; tam not EN → 576).
KART_ALANLARI = {"notes": "kart", "notes_en": "kart_en"}
#: Sığma bütçesi (karakter) — 2.4.2'de ÖLÇÜLEN sığan notlar: kök TR 286 / EN 279; başlatıcı notu + kök TR 391 / EN 442 (kartta alt alta).
#: Bütçe bir vekildir; kesin karar başsız tarayıcı ölçümü (880 × 600, düğme alt kenarı < alt çubuk) — R3 / GERÇEK EKRAN.
KART_AZAMI = 300
KART_TOPLAM_AZAMI = 445


class NotYok(LookupError):
    """İstenen kanal / sürüm için iki dilli not yok (ya da biri boş)."""


def notlari_oku(kanal: str, surum: str, yol: Path = NOTLAR) -> dict[str, str]:
    """`{"notes": <tr>, "notes_en": <en>}` — ikisi de dolu olmak zorunda."""
    if kanal not in KANALLAR:
        raise NotYok(f"bilinmeyen kanal: {kanal!r} (geçerli: {', '.join(KANALLAR)})")
    kayit = (json.loads(yol.read_text(encoding="utf-8")).get(kanal) or {}).get(surum)
    if not isinstance(kayit, dict):
        raise NotYok(f"{yol.name}: {kanal} {surum} için not yok")
    notlar = {alan: str(kayit.get(alan) or "").strip() for alan in DILLER.values()}
    bos = [alan for alan, metin in notlar.items() if not metin]
    if bos:
        raise NotYok(f"{yol.name}: {kanal} {surum} notu eksik: {', '.join(bos)}")
    return notlar


def kart_notlari_oku(surum: str, yol: Path = NOTLAR) -> dict[str, str]:
    """K7: uygulama sürümünün KISA kart notu `{"notes": <kart>, "notes_en": <kart_en>}` — ikisi de dolu olmak zorunda; tam nota DÜŞMEZ."""
    kayit = (json.loads(yol.read_text(encoding="utf-8")).get("app") or {}).get(surum)
    if not isinstance(kayit, dict):
        raise NotYok(f"{yol.name}: app {surum} için not yok")
    notlar = {alan: str(kayit.get(kart) or "").strip() for alan, kart in KART_ALANLARI.items()}
    bos = [KART_ALANLARI[alan] for alan, metin in notlar.items() if not metin]
    if bos:
        raise NotYok(
            f"{yol.name}: app {surum} kısa kart notu eksik: {', '.join(bos)} (tam not karta SIĞMAZ — kullanılmaz)"
        )
    return notlar


def kart_sigmazliklari(surum: str, yol: Path = NOTLAR) -> list[str]:
    """K7 sığma kapısı: kısa not tek başına ≤ KART_AZAMI; aynı sürümün başlatıcı notuyla (varsa) toplam ≤ KART_TOPLAM_AZAMI. Boş liste = sığar."""
    kart = kart_notlari_oku(surum, yol)
    try:
        baslatici = notlari_oku("launcher", surum, yol)
    except NotYok:
        baslatici = {alan: "" for alan in DILLER.values()}
    sorun = []
    for alan, metin in kart.items():
        if len(metin) > KART_AZAMI:
            sorun.append(f"{KART_ALANLARI[alan]} {len(metin)} > {KART_AZAMI} karakter")
        toplam = len(metin) + len(baslatici[alan])
        if toplam > KART_TOPLAM_AZAMI:
            sorun.append(f"başlatıcı {alan} + {KART_ALANLARI[alan]} {toplam} > {KART_TOPLAM_AZAMI} karakter")
    return sorun


def uygulama_notlarini_yaz(manifest_yolu: Path, yol: Path = NOTLAR) -> str:
    """K7: manifest KÖKÜNE (`notes` / `notes_en` — `launcher/core/src/guncelleme_onayi.rs` `ozet()` uygulama notu) KENDİ sürümünün KISA kart
    notunu yazar. Kısa not yoksa ya da karta sığmazsa hiçbir şey yazmadan durur (2.4.2'de bu alan elle yazılmıştı). Yazılan sürümü döndürür.
    ⚠️ Sıra: `make_manifest.py` kök notu taşımaz → bu komut make_manifest'TEN SONRA koşar (`mobil` / `baslatici` gibi)."""
    manifest = json.loads(manifest_yolu.read_text(encoding="utf-8"))
    surum = str(manifest.get("version") or "")
    if not surum:
        raise NotYok(f"{manifest_yolu.name}: version yok")
    notlar = kart_notlari_oku(surum, yol)
    sorun = kart_sigmazliklari(surum, yol)
    if sorun:
        raise NotYok(f"{yol.name}: app {surum} kısa notu başlatıcı kartına sığmaz: {'; '.join(sorun)}")
    manifest.update(notlar)
    manifest_yolu.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return surum


def mobil_notlarini_yaz(manifest_yolu: Path, yol: Path = NOTLAR) -> str:
    """Manifest'in `mobile.android` bloğuna kendi sürümünün iki notunu yazar; yazılan sürümü döndürür."""
    manifest = json.loads(manifest_yolu.read_text(encoding="utf-8"))
    android = (manifest.get("mobile") or {}).get("android")
    if not isinstance(android, dict) or not android.get("version"):
        raise NotYok(f"{manifest_yolu.name}: mobile.android.version yok")
    surum = str(android["version"])
    android.update(notlari_oku("mobile", surum, yol))
    # make_manifest.py ile AYNI biçim (girinti 2, Türkçe karakter kaçışsız, sonda satır sonu).
    manifest_yolu.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return surum


def baslatici_notlarini_yaz(manifest_yolu: Path, yol: Path = NOTLAR) -> str:
    """GK (istem 41 · Y254 a): başlatıcının onay penceresi kısa sürüm notunu manifest'in `launcher` bloğundan okur
    (`launcher/core/src/manifest.rs` `LauncherInfo.notes` / `notes_en`). Bloğun KENDİ sürümünün iki notunu yazar; not yoksa
    hiçbir şey yazmadan durur (eski sürümün notu yeni başlatıcının üstüne yazılmaz). Yazılan sürümü döndürür."""
    manifest = json.loads(manifest_yolu.read_text(encoding="utf-8"))
    blok = manifest.get("launcher")
    if not isinstance(blok, dict) or not blok.get("version"):
        raise NotYok(f"{manifest_yolu.name}: launcher.version yok")
    surum = str(blok["version"])
    blok.update(notlari_oku("launcher", surum, yol))
    manifest_yolu.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return surum


def main(argv: list[str]) -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")  # gömülü Python'un cp1254 konsolu Türkçe karakterde düşmesin
    except (AttributeError, ValueError):
        pass
    try:
        if len(argv) == 4 and argv[0] == "goster" and argv[3] in DILLER:
            print(notlari_oku(argv[1], argv[2])[DILLER[argv[3]]])
            return 0
        if len(argv) == 2 and argv[0] == "mobil":
            surum = mobil_notlarini_yaz(Path(argv[1]))
            print(f"[surum_notlari] mobile.android {surum}: notes + notes_en yazıldı → {argv[1]}")
            return 0
        if len(argv) == 2 and argv[0] == "uygulama":
            surum = uygulama_notlarini_yaz(Path(argv[1]))
            print(f"[surum_notlari] uygulama {surum}: kök notes + notes_en (kısa kart notu) yazıldı → {argv[1]}")
            return 0
        if len(argv) == 2 and argv[0] == "baslatici":
            surum = baslatici_notlarini_yaz(Path(argv[1]))
            print(f"[surum_notlari] launcher {surum}: notes + notes_en yazıldı → {argv[1]}")
            return 0
    except NotYok as e:
        print(f"[surum_notlari] HATA: {e}", file=sys.stderr)
        return 1
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
