# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""AI MODEL AĞIRLIKLARININ HEPSİ GERİ GETİRİLEBİLİR OLMALI (denetim 2026-08-18).

Sahip şunu istedi: *"guii klasörü taşınabilir bir PEMF projesi olsun; makineye bir şey olursa
git yedek olsun — build çıktıları lazım değil, kaynaklar lazım."*

Ölçüldü: `assets/models/ai_models` altındaki 51 model dosyasından **40'ı** yayınlanmış
paketlerde yedekli (`home.zip` 8 + `vet.zip` 9 + `research.zip` 20 + çekirdek `base-deps` 3),
ama **11'i hiçbir yerde yoktu** — bu makine ölse geri getirilemezlerdi. On biri de küçük
(toplam 6 MB), yani git'in 100 MiB sert sınırının çok altında → depoya alındılar.

⚠️ BÜYÜK AĞIRLIKLAR GİT'E ALINMAZ. `v22_kmc_classictrio_kmc.onnx` tek başına 857 MB; git'te
yeri yok (100 MiB sert sınır) ve LFS ücretli (public muafiyeti yok). Onlar Releases'te durur.

⚠️ BU KAPININ ASIL İŞİ: `.gitignore`da `*.onnx`/`*.pkl` gibi GENEL kurallar var ve git SON eşleşen
kuralı uygular. Bu yüzden istisnalar dosyanın SONUNDA olmak zorunda — ölçüldü: yukarı konulduğunda
11 dosyadan yalnız 1'i görünüyordu. Biri istisnaları yukarı taşırsa ya da yeni bir genel kural
eklerse yedek SESSİZCE kaybolur; bu test onu yakalar.
"""

import subprocess

import pytest

import pemf_testkit
from pemf_testkit import cross as capraz

_KOK = pemf_testkit.kok()
_MODELLER = _KOK / "assets" / "models" / "ai_models"

#: Yayınlanmış paketlerde YEDEĞİ OLMAYAN, bu yüzden depoda DURMASI ŞART olan dosyalar.
_DEPODA_DURMALI = (
    "ai_hub/inference_human_kidney_disease/CatBoost.onnx",
    "ai_hub/inference_human_kidney_disease/ExtraTrees.onnx",
    "ai_hub/inference_human_kidney_disease/LogisticRegression.onnx",
    "ai_hub/inference_human_kidney_disease/RandomForest.onnx",
    "ai_hub/inference_human_kidney_disease/best_model.txt",
    "ai_hub/inference_human_kidney_disease/preprocessor.pkl",
    "ai_hub/inference_human_kidney_rna/mlp_medium_kirc.onnx",
    "ai_hub/inference_human_kidney_rna/scaler.pkl",
    # Y369 (sahip 04-12): inference_em_petri ölçekleyicileri ×3 hocanın EM doz modeliyle birlikte SİLİNDİ (arşivsiz).
)

#: Git'e ASLA girmemesi gereken (100 MiB üstü) örnekler — karşıt-kanıt.
_DEPODA_DURMAMALI = (
    "ai_hub/inference_renal_histopath_kmc/v22_kmc_classictrio_kmc.onnx",
    # Y369: eski ikinci örnek `inference_em_petri/BaggingRegressor.onnx` silindi → aynı sınıftan (>100 MiB, Releases'te) ikizi:
    "ai_hub/inference_paper_dilek_hoca/ginoro_CpnResNeXt101UNet-fbe875f1a3e5ce2c.pt",
)

_SERT_SINIR = 100 * 1024 * 1024


def _izleniyor_mu(rel: str) -> bool:
    """Git INDEX'inde mi? (`ls-files --error-unmatch` çıkış 0 = izleniyor).

    ⚠️ D4.06 (B-10.52, 2026-10-10): eski sürüm burada `check-ignore -q` soruyordu. `check-ignore` İZLENEN bir dosya için
    kuralları HİÇ değerlendirmez (`--no-index` olmadan) → `.gitignore` sonuna `*.onnx` eklemek ya da istisna satırını
    silmek bu kapıyı YEŞİL bırakıyordu; `git rm --cached` sonrası dosya diskte durduğu için yine yeşildi (ölçüldü)."""
    r = subprocess.run(
        ["git", "ls-files", "--error-unmatch", "--", f"assets/models/ai_models/{rel}"],
        cwd=_KOK,
        capture_output=True,
    )
    return r.returncode == 0


def _kural_disliyor_mu(rel: str) -> bool:
    """`.gitignore` kuralları bu yolu dışlıyor mu — index'e BAKMADAN (`--no-index`): bir sonraki `git add` onu alır mı.

    ⚠️ 4-A inc. 4A-2.10: yalnız DEPONUN `.gitignore`'u sayılır — `.git/info/exclude` / `core.excludesFile` makineye özgüdür
    (kural yalnız oradaysa kapı yerelde yeşil, CI'da/başka makinede kırmızı ya da 857 MB'lık ağırlık `git add -A` ile girer)."""
    return _gitignore_disliyor_mu(f"assets/models/ai_models/{rel}")


def _gitignore_disliyor_mu(yol: str) -> bool:
    import re

    r = subprocess.run(
        ["git", "check-ignore", "--no-index", "-v", yol],
        cwd=_KOK,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    m = re.match(r"^(.*):(\d+):(.*)\t", r.stdout)
    if r.returncode != 0 or not m:
        return False
    kaynak, desen = m.group(1).strip('"').replace("\\", "/"), m.group(3)
    # `-v` NEGASYON (`!`) eşleşmesinde de çıkış 0 verir (ölçüldü) — o yol dışlanmıyor demektir.
    return (
        (kaynak == ".gitignore" or kaynak.endswith("/.gitignore"))
        and not kaynak.startswith((".git/", "/"))
        and (":" not in kaynak)
        and not desen.startswith("!")
    )


@pytest.mark.parametrize("rel", _DEPODA_DURMALI)
def test_KRITIK_yedegi_olmayan_model_DEPODA(rel):
    """Yayında kopyası olmayan model dosyası git'te DURMALI — yoksa makineyle birlikte kaybolur.

    D4.06 (B-10.52 · B-10.53): dosya yoksa SKIP DEĞİL FAIL (izlenen dosya her checkout'ta vardır; yokluğu silinmesidir);
    üç ayrı iddia: index'te · kural dışlamıyor · diskte ve 100 MiB altında."""
    assert _izleniyor_mu(rel), (
        f"{rel} git index'inde YOK (git rm --cached?). Bu dosyanin yayinlanmis hicbir pakette kopyasi YOK -> makine "
        f"kaybinda geri getirilemez."
    )
    assert not _kural_disliyor_mu(rel), (
        f"{rel} .gitignore tarafindan DISLANIYOR (--no-index). Muhtemel sebep: istisnalar dosyanin SONUNDAN yukari "
        f"tasindi ya da yeni bir genel kural (*.onnx/*.pkl) eklendi — sonraki `git add` onu almaz."
    )
    p = _MODELLER / rel
    assert p.is_file(), f"{rel} izleniyor ama diskte YOK — calisma agacindan silinmis"
    assert p.stat().st_size < _SERT_SINIR, (
        f"{rel} 100 MiB'i asmis ({p.stat().st_size / 2**20:.0f} MB) — git'e giremez, "
        f"Releases'e tasinmali ve bu listeden cikarilmali"
    )


@pytest.mark.parametrize("rel", _DEPODA_DURMAMALI)
def test_KARSIT_KANIT_buyuk_agirliklar_depoya_ALINMAZ(rel):
    """Karşıt-kanıt: "hepsini ekleyelim" biçimindeki bir yama depoyu kırar (100 MiB sert sınır).

    D4.06: index/kural iddiaları dosya diskte OLMASA da ölçülür (temiz klonda büyük ağırlık yoktur)."""
    assert not _izleniyor_mu(rel), f"{rel} git'e alinmis — GitHub 100 MiB ustunu SERT olarak reddeder, push kirilir"
    assert _kural_disliyor_mu(rel), f"{rel} .gitignore'da DISLANMIYOR — bir sonraki `git add -A` onu depoya alir"
    p = _MODELLER / rel
    # D5-F: eski düz pytest.skip — büyük ağırlık İZLENMEZ (Releases'te durur); ZORUNLU kipte DÜŞER
    capraz.atla_yoksa(f"assets/models/ai_models/{rel}")
    assert p.stat().st_size > _SERT_SINIR, f"{rel} artik kucuk — bu karsit-kanit guncellenmeli"


# ── training_archive/ + eski klasörler — YALNIZ SSD (KU2 · Y364-2 / Y364-4, sahip 01-12) ──────────
# Eskiden (2026-08-18) `esp` dalından kurtarılan eğitim arşivi depodaydı ve bu bölüm onun depoda KALDIĞINI kilitliyordu. Sahip
# Y364-4: arşiv YALNIZ SSD'de (ayrı özel depo YOK) — KU2 arşivi (+ `docs/arsiv`, `pemf_vet_landing`, `website`, `data`'nın bayat
# dosyaları) SSD'ye dosya başına SHA-256 doğrulamasıyla kopyalayıp depodan kaldırdı; geri dönüş git geçmişi + SSD. Kalıcı kanıt
# depoda: `docs/SSD-ARCHIVE-OLD-Y364.tsv` (yol · bayt · sha256). Y369: hoca EM eğitim dosyaları ARŞİVSİZ silindi — manifestte YOK.
_MANIFEST = _KOK / "docs" / "SSD-ARCHIVE-OLD-Y364.tsv"


def _izlenen_dosyalar(dizin: str) -> list[str]:
    r = subprocess.run(
        ["git", "ls-files", "-z", "--", dizin],
        cwd=_KOK,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    return [a for a in r.stdout.split(chr(0)) if a]


def _manifest() -> list[tuple[str, int, str]]:
    satirlar = []
    for s in _MANIFEST.read_text(encoding="utf-8").splitlines():
        if not s.strip() or s.startswith("#"):
            continue
        yol, bayt, ozet = s.split("\t")
        satirlar.append((yol, int(bayt), ozet))
    return satirlar


def test_KRITIK_egitim_arsivi_YALNIZ_SSD_ve_MANIFESTI_DEPODA():
    """Y364-4: arşiv depoda DEĞİL (geri eklenirse yine 300 MB blob) ama SSD kopyasının manifesti depoda — makine / SSD kaybında neyin
    nerede olduğu bilinir. MUTASYON: manifesti silmek / kırpmak ya da arşivi geri eklemek → KIRMIZI."""
    assert _izlenen_dosyalar("training_archive") == [], "training_archive yeniden depoya girmiş (Y364-4: YALNIZ SSD)"
    m = _manifest()
    arsiv = [y for y, _b, _s in m if y.startswith("training_archive/")]
    assert len(arsiv) >= 250, f"SSD manifestinde yalnız {len(arsiv)} training_archive dosyası (≥ 250 bekleniyor)"
    for kok in ("docs/arsiv/", "pemf_vet_landing/", "website/", "data/"):
        assert any(y.startswith(kok) for y, _b, _s in m), f"{kok} SSD manifestinde yok"
        assert _izlenen_dosyalar(kok.rstrip("/")) == [], f"{kok} yeniden depoya girmiş (Y364-2)"
    assert all(b > 0 and len(s) == 64 and all(c in "0123456789abcdef" for c in s) for _y, b, s in m), (
        "bozuk manifest satırı"
    )
    assert len({y for y, _b, _s in m}) == len(m), "manifestte yinelenen yol"


def test_KRITIK_Y369_EM_egitim_dosyalari_ARSIVSIZ_manifestte_YOK():
    """Y369 (sahip 01-12): hocanın EM doz modelleri ve eğitim çıktıları ARŞİVSİZ silindi — SSD manifestine girmemeli."""
    em = [y for y, _b, _s in _manifest() if "em_kedi" in y or "/em_" in y or "_em_" in y.lower()]
    assert em == [], f"Y369 EM dosyası SSD arşivine alınmış: {em[:5]}"


if __name__ == "__main__":
    import os

    raise SystemExit(pytest.main([os.path.abspath(__file__), "-v"]))
