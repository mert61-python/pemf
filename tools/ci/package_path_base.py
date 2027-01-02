# -*- coding: utf-8 -*-
"""PAKET YOL TABANI — paket içi yol listelerinin birebir kapısı (C0 · Y364 · PLAN-C §b C0-1 / C0-6).

NEDEN: C planı kaynak klasörlerini taşıyacak. Taşımada sessizce kırılan şey paketin İÇİ: bir kaynak spec'ten düşer, bir hedef yolu kayar,
bir dosya app katmanından deps katmanına geçer (sahada ~1,49 GB yeniden indirme) — derleme yeşil kalır. Bu kapı yayın paketinin yol
listesini (base-app / base-deps zip'leri + model zip'lerinin tarifi) `package_path_base.json` ile BİREBİR karşılaştırır; beklenen fark
YALNIZ izin listesiyle (ör. C9'da `_internal/ai_hub/**` → `_internal/pemf_ai/**`) kabul edilir. Taban, başlatıcının (sahadaki derlenmiş
Rust) baktığı sabit yolları da taşır (`baslatici_sozlesmesi`): biri tabanda yoksa ya da Rust kaynağında artık o yol yoksa KIRMIZI.

KULLANIM
    python tools/ci/package_path_base.py denetle --paket-dizini assets/release      # 0 = birebir · 1 = fark (EYLEM yazar)
    python tools/ci/package_path_base.py guncelle --paket-dizini assets/release --kaynak "<commit / derleme notu>"
    python tools/ci/package_path_base.py modeller                                       # yalnız model zip tarifleri (zip gerekmez)

Bağımlılık yok (stdlib). Taban yalnız `guncelle` ile ve BİLİNÇLİ yazılır (fark commit'te görünür). Kapılar:
tools/ci/tests/test_C0_package_path_base_exact.py · tools/ci/tests/test_C0_launcher_contract_list.py · tools/release/layered_release_prep.ps1 (adım 0d).
"""

from __future__ import annotations

import argparse
import fnmatch
import importlib.util
import json
import re
import sys
import zipfile
from pathlib import Path

TABAN = Path(__file__).resolve().with_name("package_path_base.json")
KATMAN_ZIPLERI = {"app": "base-app.zip", "deps": "base-deps.zip"}


def _depo_koku(bas: Path) -> Path:
    for aday in (bas, *bas.parents):
        if (aday / "pyproject.toml").is_file() and (aday / "tools" / "build" / "make_model_zip.py").is_file():
            return aday
    raise RuntimeError(f"depo kökü bulunamadı ({bas}): pyproject.toml + tools/build/make_model_zip.py işareti yok")


KOK = _depo_koku(Path(__file__).resolve())


# ── yol listeleri ────────────────────────────────────────────────────────────────────────────────────────────────────────────
def zip_yollari(zip_yolu: Path) -> list[str]:
    """Zip'teki DOSYA yolları ('/' ayırıcı, dizin girdileri hariç), sıralı."""
    with zipfile.ZipFile(zip_yolu) as z:
        return sorted({n.replace("\\", "/") for n in z.namelist() if not n.endswith("/")})


def katmanlari_oku(paket_dizini: Path) -> dict[str, list[str]]:
    eksik = [ad for ad in KATMAN_ZIPLERI.values() if not (paket_dizini / ad).is_file()]
    if eksik:
        raise FileNotFoundError(f"paket dizininde {eksik} yok ({paket_dizini}) — önce tools/build/make_base_zip.py")
    return {k: zip_yollari(paket_dizini / ad) for k, ad in KATMAN_ZIPLERI.items()}


def model_tarifleri(kok: Path = KOK) -> dict[str, list[str]]:
    """Model zip'lerinin yol listesi — tek kaynak `make_model_zip.py` tabloları (`ai_models/<rel>`; zip'i üreten aynı eşleme)."""
    tanim = importlib.util.spec_from_file_location("_c0_make_model_zip", kok / "tools" / "build" / "make_model_zip.py")
    mmz = importlib.util.module_from_spec(tanim)
    tanim.loader.exec_module(mmz)
    return {
        p: sorted(f"ai_models/{rel}" for rel in liste) for t in (mmz.PROFILLER, mmz.PARCALAR) for p, liste in t.items()
    }


def grupla(yollar: list[str]) -> dict[str, list[str]]:
    """Okunur / küçük taban: ilk üç bölüm (`PEMF_Backend/_internal/<paket>`) anahtar, kalan göreli yol değer."""
    out: dict[str, list[str]] = {}
    for y in sorted(yollar):
        b = y.split("/")
        n = 3 if len(b) > 3 else len(b) - 1
        out.setdefault("/".join(b[:n]), []).append("/".join(b[n:]))
    return out


def ac(gruplu: dict[str, list[str]]) -> list[str]:
    return sorted(f"{k}/{r}" if k else r for k, liste in gruplu.items() for r in liste)


# ── karşılaştırma ────────────────────────────────────────────────────────────────────────────────────────────────────────────
def _istege_bagli_mi(yol: str, desenler: list[str]) -> bool:
    return any(fnmatch.fnmatchcase(yol, d) for d in desenler)


#: İçerik özeti taşıyan ad parçası (web paketi: `index-<32 hex>.js`, `icon.<32 hex>.png`, `close-icon.<32 hex>@2x.png`). Özet her arayüz
#: değişikliğinde değişir; YOL değişimi sayılmaz (yoksa kapı her yayında boşuna kırmızı olur, taban körlemesine yenilenmeye alışılırdı).
#: Dosyanın kendisi (ekran / varlık adı, dizini, sayısı) karşılaştırmada KALIR.
_ICERIK_OZETI = re.compile(r"([-.])[0-9a-f]{32}(?=[.@])")


def ozetsiz(yol: str) -> str:
    return _ICERIK_OZETI.sub(r"\1<ozet>", yol)


#: pip'in "kullanıcı bu paketi AÇIKÇA istedi" işareti (0 bayt, çalışma anında okunmaz). `pip install --no-deps -r <kilit>` (setup.ps1 / CI)
#: HER pakete yazar, bağımlılık çözerek kurulmuş ortam yalnız üst düzeydekilere → aynı ürün iki ortamda farklı yol listesi verir
#: (C1 temiz-oda provası: 61 fark, başka hiçbir dosya değil). Karşılaştırmada iki yönde de sayılmaz; dist-info'nun kendisi (METADATA,
#: RECORD …) karşılaştırmada KALIR (S-C1.4).
_KURULUM_ISARETI = re.compile(r"\.dist-info/REQUESTED$")


def _sayilir(yol: str) -> bool:
    return not _KURULUM_ISARETI.search(yol)


def karsilastir(
    beklenen: list[str], gercek: list[str], istege_bagli: list[str], izinler: list[dict]
) -> dict[str, list[str]]:
    """Eksik / fazla yollar (içerik özeti normalleştirilmiş — `ozetsiz`). İsteğe bağlı desenler iki yönde de fark sayılmaz; izin
    listesi (`eski_onek` → `yeni_onek`) eşleşen eksik / fazla ÇİFTİNİ kabul eder (yalnız biri varsa — ör. yeni ad var ama eski yok
    değil de taşınan dosya düştüyse — KIRMIZI kalır)."""
    b, g = {ozetsiz(y) for y in beklenen if _sayilir(y)}, {ozetsiz(y) for y in gercek if _sayilir(y)}
    eksik = {y for y in b - g if not _istege_bagli_mi(y, istege_bagli)}
    fazla = {y for y in g - b if not _istege_bagli_mi(y, istege_bagli)}
    for iz in izinler:
        eski, yeni = iz["eski_onek"], iz["yeni_onek"]
        for y in sorted(eksik):
            if y.startswith(eski) and (yeni + y[len(eski) :]) in fazla:
                eksik.discard(y)
                fazla.discard(yeni + y[len(eski) :])
    return {"eksik": sorted(eksik), "fazla": sorted(fazla)}


def taban_oku(yol: Path = TABAN) -> dict:
    return json.loads(yol.read_text(encoding="utf-8"))


def denetle(taban: dict, katmanlar: dict[str, list[str]] | None, modeller: dict[str, list[str]]) -> list[str]:
    """Sorun satırları (boş = birebir). `katmanlar` None → yalnız model tarifleri ve başlatıcı sözleşmesi."""
    sorunlar: list[str] = []
    istege, izin = taban.get("istege_bagli_desenler", []), taban.get("izin_listesi", [])
    if katmanlar is not None:
        for k in KATMAN_ZIPLERI:
            f = karsilastir(ac(taban["katmanlar"][k]), katmanlar[k], istege, izin)
            # aynı yol iki katmanda yer değiştirdiyse ayrıca söyle (app → deps = sahada her yayında ~1,49 GB)
            for y in f["eksik"]:
                sorunlar.append(f"{k}: EKSIK {y}")
            for y in f["fazla"]:
                sorunlar.append(f"{k}: FAZLA {y}")
        oz = {k: {ozetsiz(y) for y in katmanlar[k]} for k in KATMAN_ZIPLERI}
        tb = {k: {ozetsiz(y) for y in ac(taban["katmanlar"][k])} for k in KATMAN_ZIPLERI}
        gecen = oz["app"] & tb["deps"] | oz["deps"] & tb["app"]
        for y in sorted(gecen):
            sorunlar.append(
                f"KATMAN DEGISTI {y} (app <-> deps; deps'e gecen app dosyasi sahada her yayinda ~1,49 GB indirtir)"
            )
    tm = taban["modeller"]
    for p in sorted(set(tm) | set(modeller)):
        f = karsilastir(tm.get(p, []), modeller.get(p, []), istege, izin)
        if p not in modeller:
            sorunlar.append(f"model paketi '{p}' tarifte YOK (tabanda var)")
        elif p not in tm:
            sorunlar.append(f"model paketi '{p}' tabanda YOK (tarifte yeni)")
        sorunlar += [f"model '{p}': EKSIK {y}" for y in f["eksik"]] + [f"model '{p}': FAZLA {y}" for y in f["fazla"]]
    sorunlar += sozlesme_denetle(taban)
    return sorunlar


# ── başlatıcı sözleşmesi (PLAN-C §b tablo #1–#5, #10) ────────────────────────────────────────────────────────────────────────────
def rust_yorumsuz(metin: str) -> str:
    """Tam satır yorumlarını (`//`, `///`, `//!`) at: belge yorumları yolu anlatır ama başlatıcı onu KOD olarak aramalı. Satır sonu
    yorumu bırakılır (dize içi `//` ayrıştırması gerekmesin); desenler kod parçasıdır (`.join("…")`, tırnaklı yol) — yorumla eşleşmez."""
    return "\n".join(s for s in metin.splitlines() if not s.lstrip().startswith("//"))


def sozlesme_denetle(taban: dict, kok: Path = KOK) -> list[str]:
    sorunlar: list[str] = []
    sozlesme = taban.get("baslatici_sozlesmesi", [])
    if not sozlesme:
        return ["baslatici_sozlesmesi BOS — sahadaki baslaticinin baktigi yollar denetlenmiyor"]
    tum = {k: set(ac(taban["katmanlar"][k])) for k in KATMAN_ZIPLERI}
    for girdi in sozlesme:
        yol, katman = girdi.get("yol"), girdi.get("katman")
        if yol is not None and yol not in tum.get(katman, set()):
            sorunlar.append(
                f"sozlesme #{girdi['plan']}: '{yol}' tabanin {katman} katmaninda YOK (sahadaki baslatici bunu arar)"
            )
        for kaynak, desen in girdi["kaynak"]:
            dosya = kok / kaynak
            if not dosya.is_file():
                sorunlar.append(f"sozlesme #{girdi['plan']}: kaynak yok {kaynak}")
                continue
            metin = dosya.read_text(encoding="utf-8")
            if kaynak.endswith(".rs"):
                metin = rust_yorumsuz(metin)
            # boşluk ve satır sonu atılır: `rustfmt` / `ruff format` uzun zinciri satırlara bölünce sözleşme aynıdır (desenler boşluksuz yazılır)
            if not re.search(desen, "".join(metin.split())):
                sorunlar.append(f"sozlesme #{girdi['plan']}: {kaynak} icinde desen YOK: {desen}")
    return sorunlar


# ── komut satırı ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
def _yaz(taban: dict, yol: Path) -> None:
    yol.write_text(json.dumps(taban, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="paket yol tabanı (C0)")
    alt = ap.add_subparsers(dest="komut", required=True)
    d = alt.add_parser("denetle")
    d.add_argument("--paket-dizini", type=Path, required=True)
    d.add_argument("--taban", type=Path, default=TABAN)
    m = alt.add_parser("modeller")
    m.add_argument("--taban", type=Path, default=TABAN)
    g = alt.add_parser("guncelle")
    g.add_argument("--paket-dizini", type=Path, required=True)
    g.add_argument("--taban", type=Path, default=TABAN)
    g.add_argument("--kaynak", required=True, help="tabanın kaynağı (commit + derleme notu) — tabana yazılır")
    a = ap.parse_args(argv)

    taban = taban_oku(a.taban)
    if a.komut == "guncelle":
        katmanlar = katmanlari_oku(a.paket_dizini)
        taban["kaynak"] = a.kaynak
        taban["katmanlar"] = {k: grupla(v) for k, v in katmanlar.items()}
        taban["modeller"] = model_tarifleri()
        _yaz(taban, a.taban)
        print(
            f"[paket-yol-tabani] yazildi: app {len(katmanlar['app'])} · deps {len(katmanlar['deps'])} · model paketi {len(taban['modeller'])}"
        )
        return 0
    katmanlar = katmanlari_oku(a.paket_dizini) if a.komut == "denetle" else None
    sorunlar = denetle(taban, katmanlar, model_tarifleri())
    if sorunlar:
        print(f"[paket-yol-tabani] KIRMIZI: {len(sorunlar)} fark (taban: {a.taban.name})")
        for s in sorunlar[:60]:
            print(f"    - {s}")
        if len(sorunlar) > 60:
            print(f"    ... (+{len(sorunlar) - 60})")
        print(
            "[paket-yol-tabani] EYLEM: fark BEKLENMIYORSA paketi / spec'i duzeltin (kaynak dustu, hedef kaydi, katman degisti). "
            "BEKLENIYORSA (yeni modul, bagimlilik guncellemesi): `python tools/ci/package_path_base.py guncelle --paket-dizini <dizin> "
            "--kaynak \"<commit + derleme>\"` ile tabani yenileyip farki commit'te gosterin; ad degisimi (Y2) icin izin_listesi'ne ekleyin."
        )
        return 1
    n = "" if katmanlar is None else f"app {len(katmanlar['app'])} · deps {len(katmanlar['deps'])} · "
    print(
        f"[paket-yol-tabani] BIREBIR: {n}model paketi {len(taban['modeller'])} · baslatici sozlesmesi {len(taban['baslatici_sozlesmesi'])}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
