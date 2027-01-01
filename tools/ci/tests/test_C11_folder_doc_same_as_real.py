# Author: mertaygn, cglrgrkn
"""C11 (istem 91) — `docs/FOLDER-LAYOUT-PLAN.md` depodaki gerçek düzeni anlatır; klasör eklenince / taşınınca belge de değişir.

· "Düzen" ağacı: kökteki ve `backend` / `frontend` / `tools` altındaki izlenen klasörlerin TAM listesi (eksik de fazla da kırmızı)
· "Yeni dosya nereye": her satırın gösterdiği klasör var
· "Kaynak yolu ≠ paket yolu": tablo `package_paths.py` ile aynı
"""

from __future__ import annotations

import re
import subprocess

from pemf_backend.common import package_paths as py

from pemf_testkit import kok

KOK = kok()
BELGE = KOK / "docs" / "FOLDER-LAYOUT-PLAN.md"
DALLANAN = ("backend", "frontend", "tools")  # belgede bir alt düzeyi tam listelenen klasörler


def _bolum(baslik: str) -> str:
    m = re.search(rf"^## {re.escape(baslik)}\n(.*?)(?=^## |\Z)", BELGE.read_text(encoding="utf-8"), re.S | re.M)
    assert m, f"belgede '## {baslik}' bölümü yok"
    return m[1]


def _izlenen_dizinler() -> set[str]:
    r = subprocess.run(["git", "ls-files", "-z"], cwd=KOK, capture_output=True, check=True, timeout=120)
    dizinler: set[str] = set()
    for y in r.stdout.decode("utf-8").split("\0"):
        parca = y.split("/")[:-1]
        dizinler |= {"/".join(parca[:i]) for i in range(1, len(parca) + 1)}
    return dizinler


def agactaki_klasorler(metin: str) -> set[str]:
    """Ağaç çizimindeki klasörler: açıklamadan (iki boşluk) önceki adlar; kökteki satır birden çok ad taşıyabilir (`docs/ · licenses/`)."""
    sonuc, ust = set(), ""
    for satir in metin.splitlines():
        m = re.match(r"^(│  |   )?[├└]─ (.+)$", satir)
        if not m:
            continue
        adlar = [a.rstrip("/") for a in re.split(r" {2,}", m[2])[0].split(" · ") if re.fullmatch(r"[\w.\-]+/", a)]
        if m[1] is None:
            sonuc |= set(adlar)
            ust = adlar[0] if adlar else ""
        elif adlar:
            sonuc.add(f"{ust}/{adlar[0]}")
    return sonuc


def test_KRITIK_agac_depodaki_klasorlerle_AYNI():
    gercek = {d for d in _izlenen_dizinler() if "/" not in d or (d.count("/") == 1 and d.split("/")[0] in DALLANAN)}
    assert len(gercek) > 20, "KÖR TARAMA"
    belgede = agactaki_klasorler(_bolum("Düzen"))
    assert belgede == gercek, f"belgede eksik: {sorted(gercek - belgede)} · depoda yok: {sorted(belgede - gercek)}"


def test_ARAC_agac_okuyucusu():
    ornek = "guii/\n├─ a/\n│  ├─ b/   açıklama c/ · tests/\n│  └─ d/  x\n├─ e/ · .f/\n└─ setup.ps1 · g.md\n"
    assert agactaki_klasorler(ornek) == {"a", "a/b", "a/d", "e", ".f"}


def test_yeni_dosya_tablosundaki_klasorler_VAR():
    dizinler = _izlenen_dizinler()
    hedefler = []
    for satir in _bolum("Yeni dosya nereye").splitlines():
        if satir.startswith("| ") and "`" in satir:
            hucre = re.split(r"[;:(]", satir.split("|")[2])[0]
            hedefler += [y.split("<")[0].rstrip("/") for y in re.findall(r"`([^`]+/)`", hucre)]
    hedefler = [y for y in hedefler if y not in {"tests", "__tests__"}]  # «ölçtüğü kodun yanındaki `tests/`»
    assert len(hedefler) >= 8, f"KÖR TARAMA: {hedefler}"
    assert [y for y in hedefler if y not in dizinler] == []


def test_KRITIK_kaynak_paket_tablosu_paket_yollari_ile_AYNI():
    tablo: dict[str, str] = {}
    for satir in _bolum("Kaynak yolu ≠ paket yolu").splitlines():
        if not satir.startswith("| `"):
            continue
        kaynak, paket = ([*re.findall(r"`([^`]+)`", h)] for h in satir.split("|")[1:3])
        ust = kaynak[0].rsplit("/", 1)[0]
        kaynak = [k if "/" in k else f"{ust}/{k}" for k in kaynak]
        tablo |= dict(zip(kaynak, paket))
    beklenen = {v: k for k, v in {**py.KAYNAK_KARSILIGI, **py.KAYNAK_DIZINI, **py.KAYNAK_DOSYASI}.items()}
    beklenen |= {
        "backend/server/src/pemf_backend/i18n": py.I18N,
        "assets/models/ai_models": py.AI_MODELLERI,
        "infra/deploy": py.DEPLOY,
    }
    assert tablo == beklenen
