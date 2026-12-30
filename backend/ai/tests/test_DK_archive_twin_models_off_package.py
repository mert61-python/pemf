# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""DK (istem 61) [SAHİBE] a / b — sahip 28-11: "karar gerekenlerde önerdiğinle devam".

(a) Araştırma paketi `ai_hub/petri_dish/yolo11m-seg.onnx`'i (89 662 211 B) `ai_hub/inference_petri_dish/yolo11m-seg.onnx` ile BAYT BAYT
    aynı ikinci kopya olarak taşıyordu; kodun okuduğu yalnız ikizi (`ai_router` · petri dedektörü · `petri_frame_get`).
(b) Veteriner paketi `em_kedi_legacy` (ResNet_kedi_v2 + 3 ölçekleyici, ~47 MB) taşıyordu; hiçbir kod okumuyor ("eski model, arşiv").
İkisi de paketlerden çıktı ve `tools/build/make_model_zip.py::PAKET_DISI`'ye gerekçeyle girdi (arşivde — `assets/models` — kalır).
Bu kapı listenin GERÇEKTEN güvenli olduğunu ölçer: pakette YOK · arşiv kaydında (izlenen `assets/models/ai_models_sha256.json`) VAR ·
ürün kodu OKUMAZ · ikiz paketteyse bayt aynı ve aynı profilde · paketleyici paket dışı yolu pakete KOYMAZ. Kayıt dosyası izlendiği için
kapı worktree / CI'da da kör değildir (gitignore'lu `assets/models/ai_models` ağırlıklarına bakmaz).
Y369 (sahip 01-12 / 04-12): hocanın EM doz modelleri (em_kedi + em_kedi_legacy · em_petri · em_phantom · inference_em_fantom ·
inference_em_petri) paketlerden ÇIKTI ve projeden silinir; diskteki kopyalar (KU2b / CI model paketi yenilenince) kalkana dek PAKET_DISI'de
`Y369:` türüyle durur (arşiv DEĞİL — geri dönüşsüz silinecek).
"""

from __future__ import annotations

import json
import subprocess

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok, suit_yollari

KOK = kok()
KAYIT = KOK / "assets" / "models" / "ai_models_sha256.json"
# Yol geçebilecek (ürün OLMAYAN) yerler: paketleyici + launcher eski-kurulum tablosu + tarihli ölçüm yorumu + belge + arşiv / CI
# model listeleri + eğitim arşivi + testler.
IZINLI = (
    "tools/build/make_model_zip.py",
    "launcher/core/src/install.rs",
    "launcher/core/src/retired_models.json",  # 2.4.5 #56: diskten SİLİNECEK eski dosyaların tablosu; model buradan yüklenmez
    "launcher/app/ui/index.html",
    "backend/ai/src/pemf_ai/__init__.py",
    "assets/models/ai_models_sha256.json",
    "tools/ci/ci_models_list.json",
    "CHANGELOG.md",
)
IZINLI_ONEK = (*(f"{y}/" for y in suit_yollari()), "docs/", "training_archive/")


@pytest.fixture(scope="module")
def mmz():
    capraz.atla_yoksa("tools/build/make_model_zip.py", izlenen=True)
    import make_model_zip

    return make_model_zip


@pytest.fixture(scope="module")
def kayit() -> dict:
    return json.loads(KAYIT.read_text(encoding="utf-8"))["dosyalar"]


def _paketli(mmz) -> dict[str, str]:
    """paketlenen yol → profil (parça `research-2` → research)."""
    sonuc = {}
    for tablo in (mmz.PROFILLER, mmz.PARCALAR):
        for ad, yollar in tablo.items():
            for y in yollar:
                sonuc[y] = ad.split("-")[0]
    return sonuc


_Y369_DIZINLERI = (
    "ai_hub/em_kedi/",
    "ai_hub/em_kedi_legacy/",
    "ai_hub/em_petri/",
    "ai_hub/em_phantom/",
    "ai_hub/inference_em_fantom/",
    "ai_hub/inference_em_petri/",
)


def test_KRITIK_sahip_karari_IKI_madde_de_paket_disinda(mmz):
    beklenen = {"ai_hub/petri_dish/yolo11m-seg.onnx"}
    y369 = {y for y, (_p, g) in mmz.PAKET_DISI.items() if g.startswith("Y369:")}
    assert set(mmz.PAKET_DISI) == beklenen | y369, sorted(mmz.PAKET_DISI)
    # Y369: yalnız EM doz modeli dizinleri; 26 ağırlık / ölçekleyici (vet 8 · research 18) — eski em_kedi_legacy arşivi de bunların içinde
    assert all(y.startswith(_Y369_DIZINLERI) for y in y369), sorted(y369)
    assert len(y369) == 26 and "ai_hub/em_kedi_legacy/ResNet_kedi_v2.onnx" in y369, sorted(y369)
    beklenen |= y369
    paketli = _paketli(mmz)
    assert not beklenen & set(paketli), f"paket dışı yol hâlâ pakette: {sorted(beklenen & set(paketli))}"
    # karşıt kanıt: aynı profillerin ASIL modelleri pakette KALDI
    assert paketli["ai_hub/inference_petri_dish/yolo11m-seg.onnx"] == "research"
    assert paketli["ai_hub/cat_thermal/GhostNetV2.onnx"] == "vet"


def test_KRITIK_paket_disi_ARSIV_kaydinda_VAR_ve_gerekceli(mmz, kayit):
    for yol, (profil, gerekce) in mmz.PAKET_DISI.items():
        assert yol in kayit and kayit[yol]["bayt"] > 0, (
            f"{yol} arşiv kaydında yok — paketten çıkan ağırlık arşivden de kayboldu"
        )
        assert profil in mmz.PROFILLER, f"{yol}: bilinmeyen profil {profil!r}"
        assert len(gerekce) >= 20 and gerekce.split(":")[0] in ("ARSIV", "IKIZ", "Y369"), (
            f"{yol}: gerekçe yok / türsüz: {gerekce!r}"
        )


def test_KRITIK_ikiz_PAKETTE_ayni_profilde_ve_BAYT_AYNI(mmz, kayit):
    paketli = _paketli(mmz)
    assert mmz.PAKET_DISI_IKIZ, "ikiz tablosu boş"
    for yol, ikiz in mmz.PAKET_DISI_IKIZ.items():
        assert yol in mmz.PAKET_DISI and mmz.PAKET_DISI[yol][1].startswith("IKIZ:")
        assert paketli.get(ikiz) == mmz.PAKET_DISI[yol][0], f"{yol}: ikiz {ikiz} aynı profilin paketinde değil"
        assert (kayit[yol]["sha256"], kayit[yol]["bayt"]) == (kayit[ikiz]["sha256"], kayit[ikiz]["bayt"]), (
            f"{yol} ile ikizi {ikiz} bayt bayt AYNI değil — kopya sanılan dosya farklı bir model"
        )
    for yol, (_p, gerekce) in mmz.PAKET_DISI.items():
        if gerekce.startswith("IKIZ:"):
            assert yol in mmz.PAKET_DISI_IKIZ, f"{yol} İKİZ diyor ama ikizi tanımlı değil"


def test_KRITIK_paket_disi_yolu_URUN_KODU_okumaz(mmz):
    desen = r"(^|[^_[:alnum:]])petri_dish[/\\\"']|em_kedi_legacy"
    r = subprocess.run(
        ["git", "-C", str(KOK), "grep", "-l", "-I", "-E", desen],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=120,
    )
    assert r.returncode in (0, 1), r.stderr
    dosyalar = [s.strip() for s in r.stdout.splitlines() if s.strip()]
    assert "tools/build/make_model_zip.py" in dosyalar, "arama kör: paketleyicideki kayıt bile bulunamadı"
    urun = [f for f in dosyalar if f not in IZINLI and not f.startswith(IZINLI_ONEK) and not f.endswith(".md")]
    assert urun == [], f"paket dışı model yolunu OKUYAN ürün dosyası var — paketten çıkarmak onu sahada kırar: {urun}"


def test_KRITIK_paketleyici_paket_disi_yolu_PAKETE_KOYMAZ(mmz):
    for yol in mmz.PAKET_DISI:
        with pytest.raises(SystemExit, match="BILINCLI PAKET DISI"):
            mmz.dosyalari_topla("deneme", {"deneme": (yol,)})
