# Author: mertaygn, cglrgrkn
"""YAYIN MUTASYON KAPISI (istem 67 MT2 c · Y326) — güvenlik modüllerinin mutasyon skoru TABANIN altındaysa yayın DURUR.

Mutasyon testi kodu bilerek bozar (mutant) ve testlerin bozulmayı yakalayıp yakalamadığını ölçer. Liste dört güvenlik başlığıdır:
ACİL DURDUR · güvenlik sınırları · sürüm uyumu · AI Pro durdurma kararları (Python / TS / Rust / kart yazılımı). Koşucu depo
DIŞINDADIR (`DENETIM\\araclar\\mutasyon\\kos.sh` — her yayından ÖNCE, Y30 tam süitinden SONRA); bu betik yalnız koşu SONUÇLARINI
okur, ağa çıkmaz, hiçbir şey değiştirmez.

Taban `tools/ci/mutasyon_tabani.json` (makinece okunur; insan okur tablo `DENETIM\\MUTASYON-TABANI.md`) — YALNIZ YUKARI gider
(`gecmis` artmayan dizi olamaz: tools/ci/tests/test_MT2c_yayin_mutasyon_kapisi.py). Kurallar (hepsi fail-closed):
  1. Her taban modülünün bir sonucu var, bekleyen mutantı yok ve skoru tabana EŞİT ya da üstünde.
     R243 (ARAC-MUTASYON-KAPISI): HATA ile biten mutant (koşucu koşamadı — içe aktarma / derleme / araç hatası; skora KATILMAZ) da
     yok: `hata > 0` engel (ölçülmemiş mutantla skor %100 görünüp "geçti" denmez).
  2. ARTIMLI KİP: modülün en yeni sonucu yayın commit'inde değilse, o sonucun commit'inden yayın commit'ine kadar modülün KAYNAK
     dosyalarından (`dosyalar`) hiçbiri değişmemiş olmalı — değiştiyse "yeniden koş" (yalnız o modül; kos.sh --*-moduller).
  3. TAM KOŞU AYDA BİR: tüm modülleri içeren son sonuç dizini `tam_kosu_azami_gun` günden eski olamaz (testlerin zayıflaması —
     kaynak değişmese de — ancak tam koşuda görünür).
Sonuç kökü: `--sonuc` > `PEMF_MUTASYON_SONUC` > `%USERPROFILE%\\Desktop\\DENETIM\\araclar\\mutasyon\\sonuc` (her alt dizin bir koşu:
`sonuc-py.json` · `sonuc-ts.json` · `sonuc-rs.json` · `sonuc-c.json`). Çıkış: 0 = geçti · 1 = DUR (neden + modül + komut).
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import subprocess
import sys
from pathlib import Path

KOK = Path(__file__).resolve().parents[2]
TABAN = KOK / "tools" / "ci" / "mutasyon_tabani.json"
SONUC_DOSYALARI = ("sonuc-py.json", "sonuc-ts.json", "sonuc-rs.json", "sonuc-c.json")
KOMUT = r"bash %USERPROFILE%\Desktop\DENETIM\araclar\mutasyon\kos.sh <yayın ağacı>"


def varsayilan_sonuc_koku() -> Path:
    return Path(
        os.environ.get("PEMF_MUTASYON_SONUC") or Path.home() / "Desktop" / "DENETIM" / "araclar" / "mutasyon" / "sonuc"
    )


def taban_oku(yol: Path = TABAN) -> dict:
    return json.loads(yol.read_text(encoding="utf-8"))


def _zaman(metin: str) -> dt.datetime:
    return dt.datetime.strptime(metin, "%Y-%m-%d %H:%M:%S")


def sonuclari_topla(kok: Path) -> tuple[dict[str, dict], list[tuple[dt.datetime, set[str], str]]]:
    """Kök altındaki koşular → (modül → EN YENİ sonuç satırı {skor, uc, bekleyen, hata, zaman, dizin}, [(koşu zamanı, modül kümesi,
    dizin)])."""
    en_yeni: dict[str, dict] = {}
    kosular = []
    if not kok.is_dir():
        return en_yeni, kosular
    for d in sorted(p for p in kok.iterdir() if p.is_dir()):
        moduller: set[str] = set()
        zamanlar = []
        for ad in SONUC_DOSYALARI:
            yol = d / ad
            if not yol.is_file():
                continue
            try:
                veri = json.loads(yol.read_text(encoding="utf-8"))
                z = _zaman(veri["zaman"])
                tablo = veri["tablo"]
            except (ValueError, KeyError, TypeError):
                continue  # bozuk sonuç dosyası sayılmaz (fail-closed: modül sonuçsuz kalır)
            zamanlar.append(z)
            for t in tablo:
                moduller.add(t["modul"])
                satir = {
                    "skor": t.get("skor"),
                    "uc": t.get("uc"),
                    "bekleyen": t.get("bekleyen", 0),
                    "hata": t.get("hata") or 0,
                    "zaman": z,
                    "dizin": d.name,
                }
                if t["modul"] not in en_yeni or z >= en_yeni[t["modul"]]["zaman"]:
                    en_yeni[t["modul"]] = satir
        if zamanlar:
            kosular.append((min(zamanlar), moduller, d.name))
    return en_yeni, kosular


def _git(depo: Path, *arg: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["git", "-C", str(depo), *arg], capture_output=True, text=True, encoding="utf-8", errors="replace"
    )


def kaynak_degisti_mi(depo: Path, uc: str, hedef: str, dosyalar: list[str]) -> bool | None:
    """uc → hedef arasında `dosyalar`dan biri değişti mi? None = uç bilinmiyor (fail-closed)."""
    if not uc or _git(depo, "cat-file", "-e", f"{uc}^{{commit}}").returncode != 0:
        return None
    r = _git(depo, "diff", "--quiet", uc, hedef, "--", *dosyalar)
    if r.returncode not in (0, 1):
        return None
    return r.returncode == 1


def degerlendir(taban: dict, en_yeni: dict, kosular: list, depo: Path, hedef: str, simdi: dt.datetime) -> list[str]:
    """→ engel listesi (boş = geçti)."""
    engel = []
    tum = set(taban["moduller"])
    for ad, t in taban["moduller"].items():
        s = en_yeni.get(ad)
        if s is None:
            engel.append(f"{ad}: mutasyon sonucu YOK — koşu yapılmamış")
            continue
        if s["bekleyen"]:
            engel.append(f"{ad}: koşu YARIM ({s['bekleyen']} bekleyen mutant; {s['dizin']}) — `--surdur` ile bitir")
            continue
        if s["hata"]:
            engel.append(
                f"{ad}: {s['hata']} mutant HATA ile bitti — ölçülmedi, skora katılmadı ({s['dizin']}); hatanın nedenini gider, "
                "modülü yeniden koş"
            )
            continue
        if s["skor"] is None or s["skor"] < t["skor"]:
            engel.append(
                f"{ad}: skor {s['skor']} < taban {t['skor']} ({s['dizin']}) — hayatta kalan mutantı TEST ekleyerek öldür "
                "(taban DÜŞÜRÜLMEZ)"
            )
            continue
        degisti = kaynak_degisti_mi(depo, s["uc"], hedef, t["dosyalar"])
        if degisti is None:
            engel.append(f"{ad}: sonucun commit'i ({s['uc']}) bu depoda yok — yayın ağacında yeniden koş")
        elif degisti:
            engel.append(
                f"{ad}: kaynak {s['uc']} → yayın commit'i arasında DEĞİŞTİ — bu modülü yeniden koş (artımlı kip)"
            )
    tamlar = [z for z, m, _ in kosular if tum <= m]
    azami = dt.timedelta(days=taban["tam_kosu_azami_gun"])
    if not tamlar:
        engel.append("TAM koşu yok (tüm modüller tek koşuda) — ayda bir tam koşu zorunlu")
    elif simdi - max(tamlar) > azami:
        engel.append(
            f"son TAM koşu {max(tamlar):%Y-%m-%d} — {taban['tam_kosu_azami_gun']} günden eski (ayda bir tam koşu zorunlu)"
        )
    return engel


def main(argv: list[str] | None = None) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description="Yayın mutasyon kapısı (istem 67 MT2 c)")
    ap.add_argument("--sonuc", help="mutasyon sonuç kökü (varsayılan PEMF_MUTASYON_SONUC ya da DENETIM yolu)")
    ap.add_argument("--taban", default=str(TABAN))
    ap.add_argument("--depo", default=str(KOK))
    ap.add_argument("--hedef", default="HEAD", help="yayınlanacak commit (varsayılan HEAD)")
    ap.add_argument("--simdi", help="test içindir: 'YYYY-MM-DD HH:MM:SS'")
    a = ap.parse_args(argv)
    kok = Path(a.sonuc) if a.sonuc else varsayilan_sonuc_koku()
    taban = taban_oku(Path(a.taban))
    en_yeni, kosular = sonuclari_topla(kok)
    simdi = _zaman(a.simdi) if a.simdi else dt.datetime.now()
    engel = degerlendir(taban, en_yeni, kosular, Path(a.depo), a.hedef, simdi)
    if engel:
        print(f"MUTASYON KAPISI: YAYIN DURUR ({len(engel)} engel; sonuç kökü {kok}):")
        for e in engel:
            print(f"  - {e}")
        print(f"Koşu: {KOMUT}  (bkz. DENETIM\\araclar\\mutasyon\\README.md)")
        return 1
    print(f"MUTASYON KAPISI: tamam — {len(taban['moduller'])} modül tabanda ya da üstünde (sonuç kökü {kok})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
