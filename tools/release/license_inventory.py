# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""docs/licenses/THIRD_PARTY_LICENSES.md URETECI — atif (NOTICE) envanterini yeniden uretir.

KULLANIM:
    python tools/release/license_inventory.py            # dosyayi yeniden yaz
    python tools/release/license_inventory.py --kontrol  # yalnizca FARKI bildir (cikis 1)

⚠️ NEDEN VAR (denetim 2026-09-16). Envanter 2026-08-10'da donmustu ve `shap`, `grad-cam`,
`timm`, `captum`, `celldetection` gibi sonradan eklenen bagimliliklari icermiyordu. Elle
yazilan her envanter bayatlar; `README` surum tablosu ayni tuzaga UC kez dustu. Uretec
olmadan dorduncusu kacinilmazdi.

⚠️ IKI KAYNAK BIRLESTIRILIR — ve bu BILINCLI:

  1. `tools/python/pins/requirements.txt` — SEVK EDILEN calisma-zamani bagimliliklari. Bu liste HER ZAMAN
     okunabilir (temiz checkout, CI dahil) ve dagitilan seyin BEYANIDIR.
  2. `assets/release/base-deps.zip` icindeki `dist-info/METADATA` — gercek lisans
     METINLERI. Yalniz paket varsa okunur.

⚠️ NEDEN TEK BASINA (2) YETMEZ: PyInstaller cogu paketin metadata'sini AYIKLAR. Olculdu
(2026-09-16): pakette yalniz 26 paketin METADATA'si kaldi ve cogunun lisans alani BOS
("belirtilmemis"). Oysa `numpy`, `pillow`, `opencv-python`, `fastapi` gibi paketler
GERCEKTEN sevk ediliyor. Yalniz pakete bakan bir envanter, atif yuzeyini OLDUGUNDAN
KUCUK gosterir — ticari bir urunde bu, eksik atif demektir.

⚠️ `tools/python/pins/requirements-dev.txt` DISARIDA: ruff/pytest/pre-commit sevk EDILMEZ, atif gerektirmez.
"""

from __future__ import annotations

import argparse
import json
import re
import zipfile
from pathlib import Path

KOK = Path(__file__).resolve().parents[2]
_REQ = KOK / "tools/python/pins/requirements.txt"
_PAKET = KOK / "assets" / "release" / "base-deps.zip"
_HEDEF = KOK / "docs/licenses/THIRD_PARTY_LICENSES.md"

_BASLIK_SONU = "## Dağıtılan pakette tespit edilen bileşenler"
_NPM_BASLIGI = "### Arayüz, site, DEMA ve launcher (npm)"
_YAZI_TIPI_BASLIGI = "### Site yazı tipi (Roboto)"

#: YH D3 (2026-10-22): npm envanteri TAMAM — her kilit dosyasındaki BÜTÜN çalışma-zamanı (geliştirme bağımlılığı OLMAYAN) girdiler.
#: Eskiden (I18N-0, Y157) yalnız çok dillilik kütüphaneleri listeleniyordu; react, expo … HİÇ yoktu (S-I18N kaydı) → atıf eksikti.
#: Sürüm ve lisans KİLİT DOSYASINDAN okunur (`package-lock.json` → `packages["node_modules/<ad>"]`); tahmin YAZILMAZ.
#: ⚠️ Kilitteki "çalışma-zamanı" kümesi derleme araçlarının bir kısmını da (metro, babel …) kapsar — fazla atıf güvenli taraftır.
#: Anahtar = tabloda "Kullanan" sütununa yazılan yüzey adı.
_NPM_KILITLERI = {
    "arayüz": KOK / "frontend" / "ui" / "package-lock.json",
    "site": KOK / "frontend" / "web" / "package-lock.json",
    "DEMA": KOK / "frontend" / "dema-simulator" / "package-lock.json",
    "launcher": KOK / "launcher" / "app" / "package-lock.json",
}

#: Paket adi -> lisans. `dist-info/METADATA` okunamayan paketler icin elle dogrulanmis
#: degerler. ⚠️ Her satir PyPI sayfasindan dogrulanmistir; tahmin YAZILMAZ.
_BILINEN_LISANSLAR = {
    "fastapi": "MIT",
    "uvicorn": "BSD-3-Clause",
    "starlette": "BSD-3-Clause",
    "pydantic": "MIT",
    "numpy": "BSD-3-Clause",
    "scipy": "BSD-3-Clause",
    "pandas": "BSD-3-Clause",
    "matplotlib": "PSF-based (matplotlib licence)",
    "pillow": "MIT-CMU",
    "opencv-python": "Apache-2.0",
    "opencv-python-headless": "Apache-2.0",
    "onnxruntime": "MIT",
    "scikit-learn": "BSD-3-Clause",
    "xgboost": "Apache-2.0",
    "joblib": "BSD-3-Clause",
    "shap": "MIT",
    "captum": "BSD-3-Clause",
    "timm": "Apache-2.0",
    "grad-cam": "MIT",
    "ttach": "MIT",
    "celldetection": "Apache-2.0",
    "safetensors": "Apache-2.0",
    "slicer": "MIT",
    "paho-mqtt": "EPL-2.0 / EDL-1.0",
    "pyserial": "BSD-3-Clause",
    "zeroconf": "LGPL-2.1",
    "reportlab": "BSD-3-Clause",
    "python-multipart": "Apache-2.0",
    "httpx": "BSD-3-Clause",
    "supabase": "MIT",
    "sentry-sdk": "MIT",
    "pyyaml": "MIT",
    "imageio-ffmpeg": "BSD-2-Clause",
    "ultralytics": "AGPL-3.0",
}


#: `tools/python/pins/requirements.txt`te listeli ama URUNLE SEVK EDILMEYEN araclar. Atif gerektirmezler:
#: kullanicinin eline gecen pakette bulunmazlar (olculdu — base-deps.zip'te METADATA'lari yok).
#: ⚠️ Buraya bir sey eklemek "bu paket dagitilmiyor" beyanidir; olcmeden eklemeyin.
_SEVK_EDILMEYEN = {"pyinstaller", "pytest"}


def _req_paketleri() -> list[str]:
    """`tools/python/pins/requirements.txt`teki SEVK EDILEN paket adlari (yorum/secenek satirlari haric)."""
    adlar = []
    for satir in _REQ.read_text(encoding="utf-8").splitlines():
        s = satir.strip()
        if not s or s.startswith("#") or s.startswith("-"):
            continue
        ad = re.split(r"[=<>!~\[; ]", s)[0].strip()
        if ad:
            adlar.append(ad.lower())
    return sorted(set(adlar))


def metadata_lisansi(meta: str) -> str:
    """Bir `dist-info/METADATA` metninden lisans alanini cikar.

    ⚠️ `License-Expression` ONCELIKLI (PEP 639). Bu alani okumayan bir ayristirici, modern
    paketlerin lisansini BOS gorur. Olculdu (2026-09-16, sevk edilen base-deps.zip):
    100 paketin **30'unun** lisansi eski okuyucuyla BOS cikiyordu, yeni okuyucuyla 0.

    ⚠️ BUGUN GIZLI BIR UYUMSUZLUK YOK: iki okuyucu da kopyleft kumesini AYNI buluyor
    (`{ultralytics}`). Yani bu, yasanmis bir ihlal degil, GELECEK icin acik bir delikti —
    `License-Expression: AGPL-3.0` diyen yeni bir paket kopyleft kapisina GORUNMEZ olurdu.

    ⚠️ TEK KAYNAK: `tools/build/tests/test_license_surface.py` bu fonksiyonu IMPORT eder, kendi
    kopyasini yazmaz. (Bu depo 2026-09-15'te "ayni kural iki yerde -> sessizce ayristi"
    arizasini UC ayri noktada yasadi.)

    ⚠️ D6.43 (B-11.15, 2026-10-28): oncelik `License-Expression` > LISANS ADI olan `License:` > TUM `Classifier: License ::`
    > ham `License:`. Eskiden `License:` alaninin ILK SATIRI siniflandiricidan once geliyordu ve baslik yalniz ilk 80
    satirda taraniyordu → lisans METNINI `License:` alanina koyan paketlerde (numpy, scipy, matplotlib, kiwisolver,
    scikit-image: siniflandirici 82.–981. satirda) NOTICE hucresi "Copyright (c) …" / "=====" / "Files: *" /
    "Dual License" oluyordu (7 satir, olculdu). `License:` bir lisans adiysa ve siniflandirici FARKLI bir aile
    soyluyorsa ikisi de yazilir (pi-heif: `BSD-3-Clause` + LGPLv3 siniflandiricisi — paket kendi icinde celisir; hangisinin
    baglayici oldugu hukuki sorudur, belge ikisini de gosterir). Kapi: backend/server/tests/test_notice_license_cell_license_name_D6_43.py
    """
    ifade = klasik = ""
    siniflar: list[str] = []
    for satir in _metadata_basligi(meta):
        if satir.startswith("License-Expression:"):
            ifade = satir.split(":", 1)[1].strip()
        elif satir.startswith("License:"):
            klasik = klasik or satir.split(":", 1)[1].strip()
        elif satir.startswith("Classifier: License ::"):
            s = satir.split("::")[-1].strip()
            if s and s not in siniflar:
                siniflar.append(s)
    if ifade:
        return ifade
    if lisans_adi_mi(klasik):
        farkli = [s for s in siniflar if not (_aileler(s) & _aileler(klasik))]
        return f"{klasik} (sınıflandırıcı: {' / '.join(farkli)})" if farkli else klasik
    return " / ".join(siniflar) or klasik


def _metadata_basligi(meta: str) -> list[str]:
    """METADATA BASLIK satirlari: ilk BOS satira kadar (sonrasi README govdesi). ⚠️ D6.43: eski `[:80]` siniri, `License:`
    alanina cok satirli lisans metni koyan paketlerin siniflandiricisini kesiyordu (numpy: 981. satir)."""
    out = []
    for satir in meta.splitlines():
        if (
            satir == ""
        ):  # ⚠️ YALNIZ tam boş satır: çok satırlı `License:` metnindeki boşluklu satırlar ("        ") başlıktır
            break
        out.append(satir)
    return out


#: Lisans AILESI imzalari (`lisans_adi_mi` ve aile karsilastirmasi). Sira onemli: LGPL / AGPL, GPL'den ONCE.
_AILELER = (
    ("LGPL", re.compile(r"LGPL|LESSER\s+GENERAL\s+PUBLIC")),
    ("AGPL", re.compile(r"AGPL|AFFERO")),
    ("GPL", re.compile(r"(?<![LA])GPL|(?<!LESSER )GENERAL\s+PUBLIC\s+LICEN[CS]E")),
    ("BSD", re.compile(r"BSD")),
    ("MIT", re.compile(r"\bMIT\b")),
    ("APACHE", re.compile(r"APACHE")),
    ("MPL", re.compile(r"\bMPL\b|MOZILLA")),
    ("ISC", re.compile(r"\bISC\b")),
    ("PSF", re.compile(r"\bPSF\b|PYTHON\s+SOFTWARE\s+FOUNDATION")),
    ("EPL", re.compile(r"\bEPL\b|\bEDL\b|ECLIPSE")),
    ("HPND", re.compile(r"\bHPND\b|HISTORICAL\s+PERMISSION")),
    ("UNLICENSE", re.compile(r"UNLICENSE|PUBLIC\s+DOMAIN|\bCC0\b")),
    ("ZLIB", re.compile(r"\bZLIB\b")),
)


def _aileler(lisans: str) -> set[str]:
    u = (lisans or "").upper()
    return {ad for ad, desen in _AILELER if desen.search(u)}


def lisans_adi_mi(lisans: str) -> bool:
    """Hucre bir LISANS ADI / SPDX kimligi mi (bilinen bir aile imzasi tasiyan kisa metin) — yoksa lisans metninin ilk
    satiri mi ("Copyright (c) …", "=====", "Files: *", "Dual License", "License agreement for …")?"""
    s = (lisans or "").strip()
    return bool(s) and len(s) <= 120 and not s.lower().startswith("copyright") and bool(_aileler(s))


#: LGPL biçimleri — KASITLI muaf (dinamik bağlamada kapalı kaynak ürünle dağıtılabilir; bu projede öyle kullanılır).
#: ⚠️ 4A-3.6 (A3 incelemesi): uzun adın ardındaki `[^,;()]*` KALDIRILDI — virgül/parantez görene dek açgözlü siliyor, aynı
#: cümledeki "… and GNU General Public License v3" / "and GPL-2.0" / "and GNU Affero …"yu da siliyordu (kopyleft GÖRÜNMEZDİ).
#: Sürüm/"or later" kuyruğu silinmese de GPL imzası taşımaz.
_LGPL = re.compile(
    r"\bLGPL[\w.+-]*|GNU\s+(?:LIBRARY\s+OR\s+)?LESSER\s+GENERAL\s+PUBLIC\s+LICENSE|\bLESSER\s+GENERAL\s+PUBLIC"
)
#: "GPL-compatible" (PSF / BSD türevlerinin ibaresi) kopyleft DEĞİL — LGPL gibi aramadan önce silinir (4A-3.6 yanlış pozitifi).
_GPL_UYUMLU = re.compile(r"\bGPL[-\s]+COMPATIBLE\b")
#: Kopyleft imzaları (LGPL bölümleri SİLİNDİKTEN sonra aranır): yalın `GPL`, `GPL-3.0`, `GPLv2+`, `AGPL…`, uzun adlar.
#: ⚠️ 4-A inc. S-A3.2 (Y123 önerilen, 2026-10-11): GPL ailesi DIŞINDAKİ güçlü kopyleftler de — EUPL (European Union Public
#: Licence), SSPL (Server Side Public License), OSL (Open Software License). Bugün pakette yoklar (yanlış alarm üretmez).
_KOPYLEFT = re.compile(
    r"\bA?GPL(?:\b|[-V]?\d)|\bGNU\s+(?:AFFERO\s+)?GENERAL\s+PUBLIC\b|\bAFFERO\b"
    r"|\bEUPL\b|\bEUROPEAN\s+UNION\s+PUBLIC\s+LICEN[CS]E\b|\bSSPL\b|\bSERVER\s+SIDE\s+PUBLIC\s+LICENSE\b"
    r"|\bOSL-\d|\bOPEN\s+SOFTWARE\s+LICEN[CS]E\b"
)


def kopyleft_mu(lisans: str) -> bool:
    """Lisans metni kaynak açma yükümlülüğü doğuran (AGPL/GPL) bir bileşen mi — TEK KAYNAK (`tools/build/tests/test_license_surface`).

    ⚠️ D4.08 (B-10.94, 2026-10-10): eski sınıflandırıcı alt-dize listesine bakıyordu ve metinde "LGPL" geçerse TAMAMINI
    muaf sayıyordu → yalın `License: GPL`, bileşik `LGPL-2.1 AND GPL-3.0` ve `GNU Affero General Public License v3`
    kopyleft kapısına GÖRÜNMEZDİ (ölçüldü). Artık önce yalnız LGPL BÖLÜMLERİ çıkarılır, kalan metinde GPL aranır."""
    u = _GPL_UYUMLU.sub(" ", _LGPL.sub(" ", (lisans or "").upper()))
    return bool(_KOPYLEFT.search(u))


def paket_lisanslari(paket: Path | None = None) -> dict[str, tuple[str, str]]:
    """Sevk edilen pakette (paket adi -> (surum, lisans)). Paket yoksa bos sozluk."""
    yol = paket or _PAKET
    out: dict[str, tuple[str, str]] = {}
    if not yol.exists():
        return out
    with zipfile.ZipFile(yol) as z:
        for n in z.namelist():
            m = re.match(r"PEMF_Backend/_internal/([^/]+)-([^/]+)\.dist-info/METADATA$", n)
            if not m:
                continue
            lic = metadata_lisansi(z.read(n).decode("utf-8", "replace"))
            out[m.group(1).lower().replace("_", "-")] = (m.group(2), lic)
    return out


def kopyleft_metadata_mu(meta: str) -> bool:
    """Bir `dist-info/METADATA` kopyleft mi — TÜM lisans alanlarına bakar (License-Expression, License, HER
    `Classifier: License ::`).

    ⚠️ 4A-3.7 (A3 incelemesi): kopyleft kapısı lisansı `metadata_lisansi`nin TEK alanından (NOTICE tablosunun gösterdiği
    değer: License-Expression > License > İLK sınıflandırıcı) okuyordu → `License: UNKNOWN`, serbest metin (`Dual License`,
    `Copyright (c) …`) ya da ilk sınıflandırıcısı MIT olan bir paketin GPL sınıflandırıcısı kapıya GÖRÜNMEZDİ. NOTICE metni
    değişmez (o hâlâ `metadata_lisansi`); yalnız kopyleft KARARI tüm alanlardan verilir.
    ⚠️ D6.43: başlık TAMAMI taranır (eski `[:80]` sınırı uzun `License:` metninin ardındaki sınıflandırıcıyı — numpy'de
    981. satır — kopyleft kapısına da GÖRÜNMEZ yapıyordu)."""
    for satir in _metadata_basligi(meta):
        if satir.startswith(("License-Expression:", "License:")) and kopyleft_mu(satir.split(":", 1)[1]):
            return True
        if satir.startswith("Classifier: License ::") and kopyleft_mu(satir.split("::", 1)[1]):
            return True
    return False


def paket_kopyleft(paket: Path | None = None) -> set[str]:
    """Sevk edilen pakette kopyleft olan paket adları (`kopyleft_metadata_mu`). Paket yoksa boş küme."""
    yol = paket or _PAKET
    out: set[str] = set()
    if not yol.exists():
        return out
    with zipfile.ZipFile(yol) as z:
        for n in z.namelist():
            m = re.match(r"PEMF_Backend/_internal/([^/]+)-([^/]+)\.dist-info/METADATA$", n)
            if m and kopyleft_metadata_mu(z.read(n).decode("utf-8", "replace")):
                out.add(m.group(1).lower().replace("_", "-"))
    return out


def _paket_metadata_lisanslari() -> dict[str, tuple[str, str]]:
    return paket_lisanslari()


def envanter() -> list[tuple[str, str, str]]:
    """(paket, surum, lisans) — ad sirali. Surum/lisans bilinmiyorsa '—'."""
    meta = _paket_metadata_lisanslari()
    satirlar = []
    for ad in _req_paketleri():
        if ad in _SEVK_EDILMEYEN:
            continue
        surum, lisans = meta.get(ad, ("", ""))
        if not lisans:
            lisans = _BILINEN_LISANSLAR.get(ad, "")
        lisans = _LISANS_ACIKLAMASI.get(ad, lisans)  # TA T6: iki lisanslı paketin hücresi açıklamalı
        satirlar.append((ad, surum or "—", lisans or "⚠️ doğrulanmadı"))
    # Pakette olup requirements'ta olmayanlar (dolayli bagimliliklar) da atif gerektirir.
    reqler = set(_req_paketleri())
    for ad, (surum, lisans) in sorted(meta.items()):
        if ad not in reqler:
            lisans = _LISANS_ACIKLAMASI.get(ad, lisans or _BILINEN_LISANSLAR.get(ad, "belirtilmemiş"))
            satirlar.append((ad, surum or "—", lisans))
    return sorted(satirlar, key=lambda t: t[0])


def _npm_lisansi(p: dict) -> str:
    """Kilit girdisinin lisansı: SPDX dizesi; eski biçimler (`{"type": …}` / liste) dizeye indirgenir."""
    li = p.get("license")
    if isinstance(li, dict):
        li = li.get("type")
    elif isinstance(li, list):
        li = " OR ".join(str(x.get("type") if isinstance(x, dict) else x) for x in li)
    return str(li or "").strip()


def _npm_girdileri() -> dict[tuple[str, str], tuple[str, set[str]]]:
    """(ad, sürüm) → (lisans, {kullanan yüzeyler}) — geliştirme bağımlılıkları (`dev` / `devOptional`) ve çalışma alanı bağları HARİÇ."""
    gorulen: dict[tuple[str, str], tuple[str, set[str]]] = {}
    for yuzey, kilit in _NPM_KILITLERI.items():
        if not kilit.exists():
            continue
        paketler = json.loads(kilit.read_text(encoding="utf-8")).get("packages") or {}
        for yol, p in paketler.items():
            if not yol or p.get("dev") or p.get("devOptional") or p.get("link"):
                continue
            anahtar = (yol.rsplit("node_modules/", 1)[-1], str(p.get("version") or "—"))
            _lisans, yuzeyler = gorulen.setdefault(anahtar, (_npm_lisansi(p) or "⚠️ doğrulanmadı", set()))
            yuzeyler.add(yuzey)
    return gorulen


def npm_envanteri() -> list[tuple[str, str, str]]:
    """(paket, sürüm, lisans) — bütün kilit dosyalarının çalışma-zamanı girdileri. Ad + sürüm tekil, ad sıralı."""
    return sorted((a, s, li) for (a, s), (li, _) in _npm_girdileri().items())


#: SPDX ifadesi belirteçleri: parantez ya da boşluksuz kelime (`AND` / `OR` / `WITH` / lisans kimliği).
_SPDX_BELIRTEC = re.compile(r"\(|\)|[^\s()]+")
#: YLI-A2.1: bağlaçlar SPDX'teki gibi BÜYÜK harfle eşlenir — küçük `or` / `and` serbest metindir (`GPL-3.0 or later` bir seçim DEĞİL,
#: "ya da sonraki sürüm"dür) → ifade ayrıştırılamaz → metnin tamamı (güvenli taraf).
_SPDX_BAGLACLARI = ("AND", "OR", "WITH")
#: YLI-A2.1: lisans KİMLİĞİ olmayan sözcükler — `OR` seçeneği olarak "izin veren seçenek" SAYILMAZ (`GPL-3.0 OR later`;
#: `AGPL-3.0 OR Commercial`: ticari lisans satın alınmadıkça seçilebilen tek lisans AGPL'dir) → ifade ayrıştırılamaz → güvenli taraf.
_KIMLIK_DISI = re.compile(
    r"LATER|ONLY|COMMERCIAL|PROPRIETARY|UNLICENSED|SEE|CUSTOM|OTHER|NONE|(?:LICENSE|DOCUMENT)REF-\S*", re.I
)


def lisans_belirsiz_mu(lisans: str) -> bool:
    """YLI-A2.1: kilitteki lisans dizesinden kopyleft kararı VERİLEMEZ mi — boş / "doğrulanmadı" / `UNLICENSED` (npm: kullanım izni
    verilmemiş) / `SEE LICENSE IN <dosya>` (lisans ifadede değil dosyada). Kapı bunları [SAHİBE] el ile bakılacak liste olarak ister."""
    u = (lisans or "").strip()
    return not u or "doğrulanmadı" in u or u.upper() == "UNLICENSED" or u.upper().startswith("SEE LICENSE IN")


def spdx_kopyleft_mu(ifade: str) -> bool:
    """SPDX lisans İFADESİ kaynak açma yükümlülüğü doğuruyor mu (YH D3). Yaprak kararı `kopyleft_mu` (TEK KAYNAK); bağlaçlar SPDX
    önceliğiyle: `WITH` > `AND` > `OR`. `A OR B` → seçim hakkı: YALNIZ hepsi kopyleftse kopyleft (`BSD-3-Clause OR GPL-2.0` DEĞİL);
    `A AND B` → biri kopyleftse kopyleft; `X WITH istisna` → X. Ayrıştırılamayan ifade → metnin tamamına `kopyleft_mu` (güvenli taraf)."""
    belirtecler = _SPDX_BELIRTEC.findall(ifade or "")
    konum = 0

    def bak() -> str | None:
        return belirtecler[konum] if konum < len(belirtecler) else None

    def al() -> str:
        nonlocal konum
        konum += 1
        return belirtecler[konum - 1]

    def birim() -> bool:
        if bak() == "(":
            al()
            sonuc = veya()
            if bak() != ")":
                raise ValueError("kapanmayan parantez")
            al()
            return sonuc
        if bak() in (None, ")", *_SPDX_BAGLACLARI):
            raise ValueError("lisans kimliği bekleniyordu")
        kimlik = al()
        if _KIMLIK_DISI.fullmatch(kimlik) or kimlik.upper() in _SPDX_BAGLACLARI:
            raise ValueError("lisans kimliği değil")
        sonuc = kopyleft_mu(kimlik)
        if bak() == "WITH":
            al()
            al()
        return sonuc

    def ve() -> bool:
        sonuc = birim()
        while bak() == "AND":
            al()
            sonuc = birim() or sonuc
        return sonuc

    def veya() -> bool:
        sonuc = ve()
        while bak() == "OR":
            al()
            sonuc = ve() and sonuc
        return sonuc

    try:
        sonuc = veya()
        if konum != len(belirtecler):
            raise ValueError("artık belirteç")
        return sonuc
    except (ValueError, IndexError):
        return kopyleft_mu(ifade)


def npm_kopyleft() -> list[tuple[str, str, str]]:
    """npm envanterinde kopyleft (SPDX ifadesiyle karar verilmiş) girdiler — kapı: `frontend/ui/tests/test_YH_D3_npm_license_list.py`."""
    return [(a, s, li) for a, s, li in npm_envanteri() if spdx_kopyleft_mu(li)]


#: TA T6 (S-I18N.7 + S-D67.9): BAŞLATICININ (Tauri / Rust) crate'leri. Sürüm `launcher/Cargo.lock`tan (kayıt defterinden gelen her
#: paket; çalışma alanı üyeleri — `source` satırı olmayanlar — hariç); lisans her crate'in kendi `Cargo.toml` `license` alanından
#: (`~/.cargo/registry/src/*/<ad>-<sürüm>/Cargo.toml`, ÇEVRİMDIŞI: `--rust-yenile`) → depodaki `tools/release/rust_crate_licenses.json`
#: (CI'da kayıt defteri yok; tablo bu dosyadan üretilir). Kapı: tools/build/tests/test_TA_T6_rust_crate_and_LGPL_licenses.py — Cargo.lock'ta olup
#: envanterde / NOTICE'ta olmayan crate KIRMIZI.
_CARGO_KILIDI = KOK / "launcher" / "Cargo.lock"
_RUST_ENVANTERI = KOK / "tools" / "release" / "rust_crate_licenses.json"
_RUST_BASLIGI = "### Başlatıcı (Rust crate'leri)"
_LGPL_BASLIGI = "### LGPL bileşenleri — lisans metinleri ve tam sürüm kaynakları"

#: TA T6: lisans hücresi AÇIKLAMALI yazılan paketler (paket kendi içinde iki lisans bildirir; hangisinin neye uygulandığı açık olmalı).
_LISANS_ACIKLAMASI = {
    "pi-heif": "BSD-3-Clause (kaynak) · LGPL-3.0 (ikili: libheif 1.18.1 + libde265 1.0.15, ayrı DLL; kodlayıcı / GPL bileşen YOK)",
}

#: TA T6: LGPL bileşenleri — DEĞİŞTİRİLMEDEN, AYRI paylaşımlı kitaplık olarak (dinamik) dağıtılır. Tam sürüm kaynağı + tam metin.
#: (bileşen, sürüm, lisans, kaynak bağlantıları, metin dosyaları)
LGPL_BILESENLERI = (
    ("pi-heif (Python bağlayıcısı)", "1.4.0", "BSD-3-Clause", "https://pypi.org/project/pi-heif/1.4.0/#files", ()),
    (
        "libheif (pi-heif içinde, ayrı DLL)",
        "1.18.1",
        "LGPL-3.0",
        "https://github.com/strukturag/libheif/releases/tag/v1.18.1",
        ("licenses/LGPL-3.0.txt", "licenses/GPL-3.0.txt"),
    ),
    (
        "libde265 (pi-heif içinde, ayrı DLL; yalnız HEVC ÇÖZÜCÜ)",
        "1.0.15",
        "LGPL-3.0",
        "https://github.com/strukturag/libde265/releases/tag/v1.0.15",
        ("licenses/LGPL-3.0.txt", "licenses/GPL-3.0.txt"),
    ),
    (
        "soxr (python-soxr + libsoxr)",
        "1.1.0",
        "LGPL-2.1-or-later",
        "https://pypi.org/project/soxr/1.1.0/#files",
        ("licenses/LGPL-2.1.txt",),
    ),
    (
        "zeroconf",
        "0.149.16",
        "LGPL-2.1",
        "https://pypi.org/project/zeroconf/0.149.16/#files",
        ("licenses/LGPL-2.1.txt",),
    ),
    (
        "Qt 6 (Qt6Core / Network / Qml / SerialPort / Xml — kart yazılımı yakıcısı tools/stm32prog/bin içinde, ayrı DLL)",
        "6.6.1",
        "LGPL-3.0-only",
        "https://download.qt.io/archive/qt/6.6/6.6.1/single/",
        ("licenses/LGPL-3.0.txt", "licenses/GPL-3.0.txt"),
    ),
    (
        "libusb (açık lisanslı kart yazılımı yakıcısı tools/stlink/bin/st-flash.exe + st-info.exe içinde STATİK)",
        "1.0.30",
        "LGPL-2.1-or-later",
        "https://github.com/libusb/libusb/releases/tag/v1.0.30 · st-flash kaynağı (BSD-3): https://github.com/stlink-org/stlink/releases/tag/v1.9.0",
        ("licenses/LGPL-2.1.txt",),
    ),
)

#: OF1c (istem 64) · Y347: açık lisanslı kart yazılımı yakıcısı (stlink `st-flash`) — sabit liste (sürüm + resmî zip) ve BSD-3 metni buradan.
_STLINK_LISTESI = KOK / "tools" / "build" / "stlink_dosyalari.json"
_STLINK_LISANSI = KOK / "tools" / "build" / "stlink_LICENSE.md"
_STLINK_BASLIGI = "### Kart yazılımı yakıcısı — stlink `st-flash` (`tools/stlink/`)"

#: OF1 b (istem 64) · Y321: kurulum paketindeki kart yazılımı yakıcısı (STM32CubeProgrammer CLI) — sabit dosya listesi (sürüm buradan).
_YAKICI_LISTESI = KOK / "tools" / "build" / "stm32prog_dosyalari.json"
_YAKICI_BASLIGI = "### Kart yazılımı yakıcısı — STM32CubeProgrammer (`tools/stm32prog/`)"
#: (bileşen (dosyalar), sürüm, lisans) — sürümler ikililerin sürüm bilgisinden (OF1 b ölçümü); lisanslar ST'nin ek koşulları (Annex 1) +
#: Annex 1'de satırı olmayanlar için üst kaynağın lisansı. minizip'in sürümü ST paketinde bildirilmemiş → tam sürüm kaynağı [SAHİBE] (S-OF.2).
YAKICI_BILESENLERI = (
    (
        "STM32CubeProgrammer CLI (`STM32_Programmer_CLI.exe`, `STLinkUSBDriver.dll`, `FlashLoader/`, `Data_Base/`)",
        "{surum}",
        "SLA0048 (STMicroelectronics) — `tools/stm32prog/doc/SLA0048_STM32CubeProgrammer.html`",
    ),
    ("SEGGER J-Link DLL (`JLink_x64.dll`)", "7.92o", "SEGGER Microcontroller GmbH — ST paketinin parçası (SLA0048)"),
    ("Qt 6 (`Qt6Core / Network / Qml / SerialPort / Xml.dll`)", "6.6.1", "LGPL-3.0-only (LGPL tablosu aşağıda)"),
    ("OpenSSL (`libcrypto-1_1-x64.dll`)", "1.1.1k", "OpenSSL + SSLeay çift lisansı (ST ek koşulları Annex 3)"),
    (
        "minizip-ng (`libminizip.dll`; içinde statik zlib 1.3.1.1)",
        "ST paketinde bildirilmemiş",
        "LGPL-2.1 (ST ek koşulları Annex 1) · zlib: Zlib",
    ),
    ("zlib (`libzlib.dll`)", "ST paketinde bildirilmemiş", "Zlib"),
    ("XZ Utils liblzma (`liblzma-5.dll`)", "5.4.4", "kamu malı (liblzma 5.4)"),
    ("Zstandard (`libzstd.dll`)", "ST paketinde bildirilmemiş", "BSD-3-Clause (BSD / GPL-2.0 çift lisansından)"),
    (
        "MinGW-w64 çalışma kitaplıkları (`libstdc++-6.dll`, `libgcc_s_seh-1.dll`, `libwinpthread-1.dll`)",
        "ST paketinde bildirilmemiş",
        "GPL-3.0 + GCC Runtime Library Exception (libstdc++ / libgcc) · MIT (winpthreads)",
    ),
    (
        "Microsoft Visual C++ çalışma kitaplığı (`vcruntime140.dll`)",
        "14.16.27012.6",
        "Microsoft — yeniden dağıtılabilir VC++ bileşeni",
    ),
)


def cargo_paketleri(kilit: Path | None = None) -> list[tuple[str, str]]:
    """Cargo.lock'taki kayıt defteri / git kaynaklı paketler (ad, sürüm) — çalışma alanı üyeleri (`source` yok) hariç, sıralı."""
    metin = (kilit or _CARGO_KILIDI).read_text(encoding="utf-8")
    cikti = set()
    for blok in metin.split("[[package]]")[1:]:
        ad = re.search(r'^name = "([^"]+)"', blok, re.M)
        surum = re.search(r'^version = "([^"]+)"', blok, re.M)
        if ad and surum and re.search(r"^source = ", blok, re.M):
            cikti.add((ad.group(1), surum.group(1)))
    return sorted(cikti)


def rust_envanteri(dosya: Path | None = None) -> list[tuple[str, str, str]]:
    """Depodaki Rust crate envanteri (ad, sürüm, lisans) — sıralı."""
    veri = json.loads((dosya or _RUST_ENVANTERI).read_text(encoding="utf-8"))
    return sorted((str(a), str(s), str(li)) for a, s, li in veri["crateler"])


def rust_envanteri_yenile(kayit_kok: Path | None = None, kilit: Path | None = None) -> list[tuple[str, str, str]]:
    """Cargo.lock + yerel kayıt defteri (`~/.cargo/registry/src`) → (ad, sürüm, lisans). Ağ YOK; bulunamayan "⚠️ doğrulanmadı"."""
    kok = kayit_kok or Path.home() / ".cargo" / "registry" / "src"
    satirlar = []
    for ad, surum in cargo_paketleri(kilit):
        lisans = ""
        for toml in sorted(kok.glob(f"*/{ad}-{surum}/Cargo.toml")):
            govde = toml.read_text(encoding="utf-8", errors="replace")
            m = re.search(r'^license\s*=\s*"([^"]+)"', govde, re.M)
            lisans = (
                m.group(1)
                if m
                else ("license-file (crate içi lisans dosyası)" if re.search(r"^license-file\s*=", govde, re.M) else "")
            )
            break
        satirlar.append((ad, surum, lisans or "⚠️ doğrulanmadı"))
    return satirlar


def _rust_bolumu() -> str:
    satirlar = rust_envanteri()
    return (
        f"\n{_RUST_BASLIGI}\n\n"
        "Kaynak: `launcher/Cargo.lock` (sürüm; çalışma alanı üyeleri hariç) + her crate'in `Cargo.toml` `license` alanı\n"
        "(`tools/release/rust_crate_licenses.json`; `python tools/release/license_inventory.py --rust-yenile` yerel kayıt defterinden\n"
        "yeniden üretir). Çift lisanslı girdilerde (`A OR B`) izin veren seçenek kullanılır. `MPL-2.0` crate'ler dosya düzeyinde\n"
        "kopyleft: değiştirilmeden kullanılır, kaynakları crates.io'daki aynı sürümdür.\n\n" + _tablo(satirlar)
    )


#: Y809 (2.4.5): kurulum paketi kart yazılımı imajını da taşır → imaja derlenen üçüncü taraf kod (kaynağı `firmware/stm32_pemf/Drivers`).
#: Sürümler başlık dosyalarından (`__STM32F4xx_CMSIS_VERSION_*`, `__CM_CMSIS_VERSION_*`) ve sürücü kaynağından okunmuştur.
_KART_YAZILIMI_BASLIGI = "### Kart yazılımı (`_internal/board_firmware/`)"
KART_YAZILIMI_BILESENLERI = (
    ("STM32F4xx HAL sürücüsü (STMicroelectronics)", "{hal}", "BSD-3-Clause"),
    ("CMSIS aygıt dosyaları STM32F4xx (STMicroelectronics)", "2.6.11", "Apache-2.0"),
    ("CMSIS-Core (M) (Arm Limited)", "5.6", "Apache-2.0"),
    (
        "newlib-nano (C kitaplığı, statik)",
        "araç zinciriyle gelen",
        "BSD türü izin veren lisanslar (newlib COPYING.NEWLIB)",
    ),
    ("libgcc (statik)", "araç zinciriyle gelen", "GPL-3.0 + GCC Runtime Library Exception"),
)
_HAL_KAYNAGI = KOK / "firmware" / "stm32_pemf" / "Drivers" / "STM32F4xx_HAL_Driver" / "Src" / "stm32f4xx_hal.c"


def _hal_surumu() -> str:
    """`__STM32F4xx_HAL_VERSION_MAIN / SUB1 / SUB2` (onaltılık) → noktalı sürüm."""
    metin = _HAL_KAYNAGI.read_text(encoding="utf-8", errors="replace")
    return ".".join(
        str(int(re.search(rf"__STM32F4xx_HAL_VERSION_{ad}\s+\(0x([0-9A-Fa-f]+)U\)", metin).group(1), 16))
        for ad in ("MAIN", "SUB1", "SUB2")
    )


def _kart_yazilimi_bolumu() -> str:
    satirlar = "\n".join(f"| {ad} | {s.format(hal=_hal_surumu())} | {li} |" for ad, s, li in KART_YAZILIMI_BILESENLERI)
    return (
        f"\n{_KART_YAZILIMI_BASLIGI}\n\n"
        "Kurulum paketi cihazın STM32 kartının yazılımını (`firmware-images/*.bin`) taşır; internet yokken de kart güncellenebilir.\n"
        "Yazılım bize aittir; içine derlenen üçüncü taraf bileşenler aşağıdadır.\n\n"
        "| Bileşen | Sürüm | Lisans |\n|---|---|---|\n" + satirlar + "\n\n"
        "STM32F4xx HAL lisans metni (BSD-3-Clause):\n\n```text\n"
        "Copyright (c) 2017 STMicroelectronics. All rights reserved.\n\n"
        "Redistribution and use in source and binary forms, with or without modification,\n"
        "are permitted provided that the following conditions are met:\n"
        "1. Redistributions of source code must retain the above copyright notice, this\n"
        "   list of conditions and the following disclaimer.\n"
        "2. Redistributions in binary form must reproduce the above copyright notice,\n"
        "   this list of conditions and the following disclaimer in the documentation\n"
        "   and/or other materials provided with the distribution.\n"
        "3. Neither the name of the copyright holder nor the names of its contributors\n"
        "   may be used to endorse or promote products derived from this software\n"
        "   without specific prior written permission.\n\n"
        "THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS \"AS IS\" AND\n"
        "ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED\n"
        "WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE\n"
        "DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE\n"
        "FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL\n"
        "DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR\n"
        "SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER\n"
        "CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,\n"
        "OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE\n"
        "OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.\n```\n\n"
        "Apache-2.0 metni: https://www.apache.org/licenses/LICENSE-2.0\n"
    )


def _yakici_bolumu() -> str:
    """OF1 b · Y321: kart yazılımı yakıcısının atfı — sürüm sabit listeden (`tools/build/stm32prog_dosyalari.json`)."""
    veri = json.loads(_YAKICI_LISTESI.read_text(encoding="utf-8"))
    satirlar = "\n".join(
        f"| {ad} | {surum.format(surum=veri['surum'])} | {lisans} |" for ad, surum, lisans in YAKICI_BILESENLERI
    )
    return (
        f"\n{_YAKICI_BASLIGI}\n\n"
        "Kurulum paketi STMicroelectronics'in STM32CubeProgrammer komut satırı aracını ve çalışması için gereken kitaplıkları\n"
        f"**değiştirmeden** taşır (sürüm {veri['surum']}, {len(veri['dosyalar'])} dosya; sabit liste `tools/build/stm32prog_dosyalari.json`).\n"
        "Araç yalnız cihazın STM32 kartının yazılımını güncellemek için kullanılır. Lisans metinleri kurulu uygulamada\n"
        "`PEMF_Backend/tools/stm32prog/doc/` altındadır (SLA0048 + ST ek lisans koşulları, bileşen listesi Annex 1–4).\n"
        "Bu bileşenler YALNIZ yakıcı kurulum paketine dahil edildiğinde dağıtılır (SEGGER J-Link DLL'inin yeniden dağıtımı SEGGER'in\n"
        "yazılı iznine bağlıdır); dahil edilmediğinde kart yazılımı bilgisayara ayrıca kurulan STM32CubeProgrammer ile güncellenir.\n\n"
        "| Bileşen (dosya) | Sürüm | Lisans |\n|---|---|---|\n" + satirlar + "\n"
    )


def _stlink_bolumu() -> str:
    """OF1c · Y347: açık lisanslı yakıcının atfı + BSD-3 TAM metni (ikili yeniden dağıtım koşulu 2: bildirim belgede) — sürüm sabit listeden."""
    veri = json.loads(_STLINK_LISTESI.read_text(encoding="utf-8"))
    metin = _STLINK_LISANSI.read_text(encoding="utf-8").replace("\r\n", "\n").strip()
    return (
        f"\n{_STLINK_BASLIGI}\n\n"
        "Kurulum paketi açık kaynak stlink araç takımının `st-flash` (kart yazılımını yazar / okur) ve `st-info` (ST-Link'leri seri\n"
        f"numarasıyla listeler) komut satırı araçlarını **değiştirmeden** taşır (sürüm {veri['surum']}, resmî Windows x64 sürüm eseri\n"
        f"{veri['kaynak']['url']} · SHA-256 `{veri['kaynak']['sha256']}`; sabit liste `tools/build/stlink_dosyalari.json`).\n"
        "Araçlar yalnız cihazın STM32 kartının yazılımını güncellemek için kullanılır. İkililerin içinde libusb 1.0.30 statik bağlıdır\n"
        "(LGPL-2.1-or-later — LGPL tablosu ve yazılı kaynak teklifi aşağıda). Lisans metni kurulu uygulamada ayrıca\n"
        "`PEMF_Backend/tools/stlink/doc/LICENSE-stlink.md` altındadır. Bu bileşenler YALNIZ yakıcı kurulum paketine dahil edildiğinde\n"
        "dağıtılır (tezgâh doğrulamasından sonra); dahil edilmediğinde kart yazılımı bilgisayara ayrıca kurulan STM32CubeProgrammer ile\n"
        "güncellenir.\n\n"
        "| Bileşen (dosya) | Sürüm | Lisans |\n|---|---|---|\n"
        f"| stlink (`st-flash.exe`, `st-info.exe`, `share/stlink/config/chips/F42x_F43x.chip`) | {veri['surum']} | BSD-3-Clause (stlink-org) |\n"
        "| libusb (`st-flash.exe` / `st-info.exe` içinde statik) | 1.0.30 | LGPL-2.1-or-later (LGPL tablosu aşağıda) |\n\n"
        "stlink lisans metni (BSD-3-Clause):\n\n```text\n" + metin + "\n```\n"
    )


def _lgpl_bolumu() -> str:
    satirlar = "\n".join(
        f"| `{ad}` | {surum} | {lisans} | {kaynak} | {' · '.join(f'[`{m}`]({m})' for m in metinler) or '—'} |"
        for ad, surum, lisans, kaynak, metinler in LGPL_BILESENLERI
    )
    return (
        f"\n{_LGPL_BASLIGI}\n\n"
        "Aşağıdaki LGPL bileşenleri **değiştirilmeden**, uygulamadan **ayrı paylaşımlı kitaplık** (DLL / `.pyd`) olarak dağıtılır ve\n"
        "dinamik bağlanır; kullanıcı bunları aynı arayüzle derlenmiş kendi sürümüyle değiştirebilir. Bağlantılar dağıtılan **tam\n"
        "sürümün** kaynağıdır. Tam lisans metinleri bu dosyanın yanındaki `licenses/` altındadır (kurulu üründe; depoda `docs/licenses/` — LGPL-3.0, GPL-3.0'ın ek izinleri olarak yazıldığından\n"
        "ikisi birlikte verilir). `pi-heif`in kendi kaynağı BSD-3-Clause'dur; LGPL yükümlülüğü içindeki libheif / libde265 ikililerinden\n"
        "gelir (HEVC kodlayıcı ya da GPL bileşen içermez). **Tek istisna libusb'dir:** açık lisanslı yakıcı `st-flash` / `st-info`\n"
        "ikililerine STATİK bağlıdır (ayrı DLL değildir); bu araçların (stlink, BSD-3-Clause) ve libusb'nin dağıtılan sürümlerinin tam\n"
        "kaynağı tablodaki bağlantılarda olduğundan kullanıcı araçları değiştirilmiş bir libusb ile yeniden derleyip bağlayabilir\n"
        "(LGPL-2.1 §6).\n\n"
        "| Bileşen | Sürüm | Lisans | Tam sürüm kaynağı | Lisans metni |\n|---|---|---|---|---|\n"
        + satirlar
        + "\n\n"
        + _kaynak_teklifi()
    )


#: S-OF.2 / S-OF.5 (sahip 28-11 "önerdiğinle devam"): LGPL yazılı kaynak kodu teklifi — künye `frontend/ui/src/config/company.ts` ile AYNI
#: (kapı: tests/test_OF1_LGPL_kaynak_teklifi_FIRMA_kunyesiyle_ayni.py). Teklif LGPL-2.1 §6(c) / LGPL-3.0 §4(d) ile uyumlu: kaynak, tablodaki
#: bağlantılarda; ayrıca talep üzerine en az üç yıl, gönderim maliyetini aşmayan bedelle.
TEKLIF_UNVAN = "İBİA Teknoloji Ltd. Şti."
TEKLIF_ADRES = "Yeşiltepe Mah. İsmet İnönü 2 Cad. No: 2-57, Tepebaşı / Eskişehir"
TEKLIF_EPOSTA = "ibiatechnology@gmail.com"


def _kaynak_teklifi() -> str:
    return (
        "**Yazılı kaynak kodu teklifi.** Yukarıdaki LGPL bileşenlerinin bu üründe dağıtılan sürümlerinin eksiksiz kaynak kodu\n"
        "tablodaki bağlantılardadır. Ayrıca, bu ürünün son dağıtımından başlayarak en az üç yıl süreyle, talep eden herkese bu\n"
        "kaynak kodu indirme bağlantısıyla ücretsiz ya da fiziksel ortamda yalnız gönderim maliyeti karşılığında sağlanır:\n"
        f"{TEKLIF_UNVAN} — {TEKLIF_ADRES} — {TEKLIF_EPOSTA}. Kitaplıklar değiştirilmeden ve ayrı dosya olarak dağıtıldığından\n"
        "kullanıcı onları aynı arayüzle derlenmiş kendi sürümüyle değiştirebilir; statik bağlı libusb için teklif, `st-flash` /\n"
        "`st-info`'nun (stlink) yeniden derlenip bağlanmasına yetecek tam kaynağı da kapsar.\n"
    )


def _tablo(satirlar) -> str:
    bas = "| Paket | Sürüm | Lisans |\n|---|---|---|\n"
    return bas + "\n".join(f"| `{a}` | {s} | {li} |" for a, s, li in satirlar) + "\n"


def _npm_bolumu() -> str:
    girdiler = _npm_girdileri()
    if not girdiler:
        return ""
    sira = list(_NPM_KILITLERI)
    satirlar = "\n".join(
        f"| `{a}` | {s} | {li} | {', '.join(sorted(yz, key=sira.index))} |"
        for (a, s), (li, yz) in sorted(girdiler.items())
    )
    kaynaklar = " + ".join(f"`{k.relative_to(KOK).as_posix()}`" for k in _NPM_KILITLERI.values() if k.exists())
    return (
        f"\n{_NPM_BASLIGI}\n\n"
        f"Kaynak: {kaynaklar} — her kilit dosyasındaki BÜTÜN çalışma-zamanı girdileri\n"
        "(geliştirme bağımlılıkları hariç; sürüm ve lisans kilit dosyasından). Küme derleme araçlarının bir kısmını da kapsar\n"
        "(fazla atıf güvenli taraftır). Çift lisanslı girdilerde (`A OR B`) izin veren seçenek kullanılır.\n\n"
        "| Paket | Sürüm | Lisans | Kullanan |\n|---|---|---|---|\n" + satirlar + "\n"
    )


def _yazi_tipi_bolumu() -> str:
    """Sitenin kendi sunucusundan verdiği yazı tipi (npm'den gelmez, kilit dosyasında görünmez)."""
    return (
        f"\n{_YAZI_TIPI_BASLIGI}\n\n"
        "Yalnız sitede kullanılır; kullanılan harflere indirgenip WOFF2'ye çevrilmiştir, harf çizimleri aynıdır. Lisans metni\n"
        "yazı tipinin yanındadır: `frontend/web/src/assets/fonts/LICENSE-Roboto.txt`.\n\n"
        + _tablo([("Roboto + Roboto Condensed (Google Inc.)", "2.137", "Apache-2.0")])
    )


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--kontrol", action="store_true", help="yazma; yalniz fark varsa 1 don")
    ap.add_argument(
        "--rust-yenile",
        action="store_true",
        help="TA T6: launcher/Cargo.lock + yerel ~/.cargo/registry -> tools/release/rust_crate_licenses.json (ag YOK)",
    )
    a = ap.parse_args()

    if a.rust_yenile:
        satirlar = rust_envanteri_yenile()
        veri = {
            "aciklama": "TA T6: launcher/Cargo.lock (surum) + ~/.cargo/registry Cargo.toml `license` (uretec: --rust-yenile)",
            "crateler": [list(s) for s in satirlar],
        }
        _RUST_ENVANTERI.write_text(json.dumps(veri, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        eksik = [s[0] for s in satirlar if "doğrulanmadı" in s[2]]
        print(f"[OK] {_RUST_ENVANTERI.name}: {len(satirlar)} crate" + (f" · DOGRULANMAMIS: {eksik}" if eksik else ""))
        return 1 if eksik else 0

    # ⚠️ D4.08 (B-10.94, 2026-10-10): paket YOKKEN `paket_lisanslari` boş sözlük döner ve tablo yalnız requirements'tan
    # kurulur — dolaylı bağımlılıkların atfı sessizce SİLİNİRDİ (ölçüldü: 113 → ~44 satır, "[OK]", çıkış 0). Paketsiz
    # ortamda ne yazma ne "güncel" hükmü: ikisi de yarım kaynakla verilir → çıkış 2, dosya DEĞİŞMEZ.
    if not _PAKET.exists():
        print(
            f"[HATA] {_PAKET.name} yok ({_PAKET}) — lisans METINLERI okunamaz; envanter yarim kalir. "
            f"{'Kontrol' if a.kontrol else 'Yazma'} REDDEDILDI; paketi uretip/indirip yeniden kosun."
        )
        return 2

    satirlar = envanter()
    mevcut = _HEDEF.read_text(encoding="utf-8")
    bas = mevcut.index(_BASLIK_SONU)
    ust = mevcut[:bas]
    yeni_govde = (
        f"{_BASLIK_SONU}\n\n"
        "Aşağıdaki liste **üretilmiştir** (`tools/release/license_inventory.py`); elle\n"
        "düzenlemeyin. Kaynaklar: `tools/python/pins/requirements.txt` (sevk edilen çalışma-zamanı\n"
        "bağımlılıkları) + `assets/release/base-deps.zip` içindeki `dist-info/METADATA`.\n\n"
        "⚠️ PyInstaller çoğu paketin metadata'sını ayıkladığı için sürüm/lisans alanları\n"
        "pakette bulunamayan satırlarda doğrulanmış sabit tablodan gelir.\n\n"
        + _tablo(satirlar)
        + _npm_bolumu()
        + _yazi_tipi_bolumu()
        + _rust_bolumu()
        + _kart_yazilimi_bolumu()
        + _stlink_bolumu()
        + _yakici_bolumu()
        + _lgpl_bolumu()
    )
    yeni = ust + yeni_govde

    if a.kontrol:
        if yeni.strip() != mevcut.strip():
            print(
                "[FARK] docs/licenses/THIRD_PARTY_LICENSES.md guncel DEGIL -> `python tools/release/license_inventory.py`"
            )
            return 1
        print("[OK] envanter guncel")
        return 0

    _HEDEF.write_text(yeni, encoding="utf-8")
    print(f"[OK] {_HEDEF.name} yeniden uretildi: {len(satirlar)} bilesen")
    dogrulanmamis = [a_ for a_, _, li in satirlar if "doğrulanmadı" in li]
    if dogrulanmamis:
        print(f"[!!] lisansi DOGRULANMAMIS {len(dogrulanmamis)} paket: {dogrulanmamis}")
        print("     `_BILINEN_LISANSLAR`a PyPI'dan dogrulayarak ekleyin (tahmin YAZMAYIN).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
