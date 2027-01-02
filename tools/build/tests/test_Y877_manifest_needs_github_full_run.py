# -*- coding: utf-8 -*-
"""Y877 (Y176'nın yerine) — yayın dizinine manifest yazımı aday ucun GITHUB'DAKİ YEŞİL TAM KOŞUSUNU ister; tek istisna "acil fren".

GEÇMİŞ: Y176 / GI3 (2026-10 … 12) yerelde koşan tam süitin git dizinine bıraktığı damgayı isterdi (HEAD + izlenen ağacın özeti + 24 saat).
Aynı testler GitHub'da zaten koştuğu için Y877 (2027-01-01) kaynağı değiştirdi: soru `tools/ci/ci_state.py` → `aday_sor`. Damganın
yakaladığı her hâl burada yeniden ölçülür: koşu yok · koşu kırmızı / sürüyor · tam değil · başka uç · yanıt yok (değişen ağaç:
test_GI3_GI2C1_manifest_tied_to_worktree.py). Damganın 24 saat sınırı kalktı: yeşil koşu saate değil uca bağlıdır, uç değişmeden
sonucu eskimez.

İSTİSNA: yalnız `--rollout` / `--launcher-rollout` DÜŞÜREN (paket / sha değişmeyen) "acil fren" sorulmadan geçer ve bunu yüksek sesle yazar.

ÖLÇÜM (davranış, GERÇEK yayın dizinine DOKUNMADAN): betik geçici git deposuna kopyalanır, gerçek git ile HEAD / atalar / kirlilik okunur,
GitHub yanıtı tablodan gelir (`pemf_testkit.shared.Y877_manifest_needs_github_full_run`). Aday uç kuralının kendisi:
tools/ci/tests/test_Y877_release_asks_github_full_run.py.
"""

from __future__ import annotations

import json
import shutil
import zipfile
from pathlib import Path

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok
from pemf_testkit.shared.Y877_manifest_needs_github_full_run import (  # noqa: F401
    GitHub,
    commit,
    depo,
    github,
    manifest_kos,
)

KOK = kok()
YAYINDAKI = KOK / "assets" / "release" / "manifest.json"
BACKEND = "backend (windows-latest)"
RED = "GitHub'in yesil TAM kosusu yok"


def _zipler(dizin: Path, isaret: bytes = b"APP") -> None:
    sabit = (1980, 1, 1, 0, 0, 0)
    with zipfile.ZipFile(dizin / "base-app.zip", "w", zipfile.ZIP_STORED) as z:
        z.writestr(zipfile.ZipInfo("PEMF_Backend/PEMF_Backend.exe", date_time=sabit), isaret * 50)
        z.writestr(zipfile.ZipInfo("PEMF_Backend/_app_roots.json", date_time=sabit), b'{"roots": []}')
    with zipfile.ZipFile(dizin / "base-deps.zip", "w", zipfile.ZIP_STORED) as z:
        z.writestr(zipfile.ZipInfo("PEMF_Backend/_internal/deps.bin", date_time=sabit), b"DEPS" * 50)


def _manifest(g: GitHub, *ek: str, dizin: Path | None = None, surum: str = "1.9.0", etiket: str = "client-app-v1.9.0"):
    hedef = dizin or (g.depo / "assets" / "release")
    zorunlu = ["--dir", str(hedef), "--version", surum, "--tag", etiket, "--repo", "mert61-python/pemf-update"]
    return manifest_kos(g, *zorunlu, *ek)


ONCEKI = {
    "schema": 2,
    "version": "1.9.0",
    "tag": "client-app-v1.9.0",
    "launcher": {
        "version": "1.9.51",
        "installer_url": "https://x/setup.exe",
        "sha256": "a" * 64,
        "size": 1,
        "rollout": 100,
    },
    "layers": {
        "win-x64": {
            "rollout": 100,
            "app": {"url": "https://x/base-app.zip", "sha256": "c" * 64, "size": 3, "kind": "zip"},
            "deps": {"url": "https://x/base-deps.zip", "sha256": "d" * 64, "size": 4, "kind": "zip"},
        }
    },
    "runtimes": {},
    "models": {},
    "profiles": {},
}


def _yol(g: GitHub) -> Path:
    return g.depo / "assets" / "release" / "manifest.json"


def _onceki_yaz(g: GitHub, katman_rollout: int = 100, launcher_rollout: int = 100) -> bytes:
    """Yayındaki manifest commit'lenmiş hâlde (gerçekte olduğu gibi) → ağaç temiz başlar."""
    m = json.loads(json.dumps(ONCEKI))
    m["layers"]["win-x64"]["rollout"] = katman_rollout
    m["launcher"]["rollout"] = launcher_rollout
    _yol(g).write_text(json.dumps(m), encoding="utf-8")
    commit(g.depo, "onceki yayin")
    return _yol(g).read_bytes()  # sağlam: kaynak-metni — testin kendi yazdığı manifest, ürün kodu değil


# ── yayın dizinine yazım GitHub'ın yeşil tam koşusunu ister ─────────────────


def test_KARSIT_yesil_TAM_kosuyla_YAZAR_ve_hangi_ucu_kullandigini_soyler(github):
    _onceki_yaz(github)
    github.kostu()
    _zipler(github.depo / "assets" / "release")
    r = _manifest(github, "--dal", "feature/yayin-1.9.0-aday")
    assert r.returncode == 0, r.stderr[-800:]
    m = json.loads(_yol(github).read_text(encoding="utf-8"))
    assert m["layers"]["win-x64"]["app"]["sha256"] != "c" * 64, "yeni paket manifeste girmedi"
    assert "GitHub tam koşusu yeşil: aday uç" in r.stdout, r.stdout[-400:]


def test_verilen_dal_adi_yol_suzgecli_isin_son_kosusunu_aramada_kullanilir(github):
    """Aday GitHub'a başka adla itilir (`--dal`); uçta koşmayan site işinin son koşusu yerel dalda değil orada aranır."""
    _onceki_yaz(github)
    github.kostu(yalniz=[g["ad"] for g in github.sozlesme["gerekli_isler"]] + ["frontend (lint + tsc + jest)"])
    _zipler(github.depo / "assets" / "release")
    r = _manifest(github, "--dal", "feature/yayin-1.9.0-aday")
    assert r.returncode == 1 and "'site (lint" in r.stderr, r.stderr[-800:]
    assert [a for a in github.sorulan() if "site.yml" in a and "branch=feature%2Fyayin-1.9.0-aday&" in a], (
        github.sorulan()
    )


def test_KRITIK_kosu_YOKSA_yazilmaz_ve_ne_yapilacagini_soyler(github):
    once = _onceki_yaz(github)
    _zipler(github.depo / "assets" / "release")
    r = _manifest(github)
    assert r.returncode == 1, f"GitHub görmeden yayın dizinine YAZDI: rc={r.returncode}\n{r.stderr[-800:]}"
    assert RED in r.stderr and "kip=tam" in r.stderr and "--dal" in r.stderr, r.stderr[-800:]
    assert _yol(github).read_bytes() == once, "red YAZDIKTAN SONRA geldi"


@pytest.mark.parametrize(
    "k, neden",
    [
        ({"tam": False}, "TAM KİPTE KOŞMADI"),
        ({"isler": {BACKEND: {"conclusion": "failure"}}}, "YEŞİL DEĞİL"),
        ({"isler": {"ruff": {"conclusion": "failure"}}}, "YEŞİL DEĞİL"),
        ({"isler": {BACKEND: {"status": "in_progress", "conclusion": None}}}, "SÜRÜYOR"),
    ],
    ids=["tam_degil", "backend_kirmizi", "ruff_kirmizi", "suruyor"],
)
def test_KRITIK_gecersiz_kosu_RED(github, k, neden):
    once = _onceki_yaz(github)
    _zipler(github.depo / "assets" / "release")
    github.kostu(**k)
    r = _manifest(github)
    assert r.returncode == 1 and RED in r.stderr and neden in r.stderr, f"rc={r.returncode}\n{r.stderr[-900:]}"
    assert _yol(github).read_bytes() == once, "geçersiz koşuyla YAZDI"


@pytest.mark.parametrize("hata", ["gh api düştü (çıkış 1): dial tcp: no such host", "HTTP 401: Bad credentials"])
def test_KRITIK_ag_ya_da_yanit_YOKSA_RED(github, hata):
    once = _onceki_yaz(github)
    github.kostu()
    github.dustu(hata)
    _zipler(github.depo / "assets" / "release")
    r = _manifest(github)
    assert r.returncode == 1 and "OKUNAMADI" in r.stderr and hata in r.stderr, r.stderr[-800:]
    assert _yol(github).read_bytes() == once


def test_KRITIK_yesil_kosudan_SONRA_kod_commiti_RED(github):
    _onceki_yaz(github)
    github.kostu()
    _zipler(github.depo / "assets" / "release")
    (github.depo / "yeni.py").write_text("x = 1\n", encoding="utf-8")
    commit(github.depo, "sonra")
    r = _manifest(github)
    assert r.returncode == 1 and RED in r.stderr, r.stderr[-800:]


def test_yalniz_yayin_kimligi_commiti_yeni_tam_kosu_ISTEMEZ(github):
    """Paketler aynı sürümde yeniden derlenince (2.4.5'te altı kez) manifest + CHANGELOG commit'inin ardından yazım sürer."""
    github.kostu()
    _onceki_yaz(github)
    _zipler(github.depo / "assets" / "release")
    r = _manifest(github)
    assert r.returncode == 0, r.stderr[-800:]


def test_KARSIT_yayin_dizini_DISINA_GitHub_SORULMAZ(github, tmp_path):
    baska = tmp_path / "baska"
    baska.mkdir()
    (baska / "manifest.json").write_text(json.dumps(ONCEKI), encoding="utf-8")
    _zipler(baska)
    r = _manifest(github, dizin=baska)
    assert r.returncode == 0, r.stderr[-800:]
    assert github.sorulan() == []


# ── acil fren istisnası ─────────────────────────────────────────────────────


@pytest.mark.parametrize("bayrak", ["--rollout", "--launcher-rollout"])
def test_KRITIK_ACIL_FREN_rollout_dusurme_SORULMADAN_gecer_ve_YUKSEK_SESLE_yazar(github, bayrak):
    _onceki_yaz(github)
    github.dustu("ağ yok")
    (github.depo / "kirli.py").write_text("x = 1\n", encoding="utf-8")  # kirli ağaç + ağsız makine freni DURDURMAZ
    r = _manifest(github, bayrak, "0")
    assert r.returncode == 0, f"acil fren GitHub'ı beklemeden geçmeliydi: {r.stderr[-800:]}"
    assert "[ACIL FREN]" in r.stderr and github.sorulan() == [], r.stderr[-800:]
    m = json.loads(_yol(github).read_text(encoding="utf-8"))
    katman = m["layers"]["win-x64"]
    assert (katman["rollout"], m["launcher"]["rollout"]) == ((0, 100) if bayrak == "--rollout" else (100, 0))
    assert katman["app"] == ONCEKI["layers"]["win-x64"]["app"], "fren paketi DEĞİŞTİRDİ"


def test_KRITIK_rollout_YUKSELTME_fren_DEGIL(github):
    _onceki_yaz(github, katman_rollout=0)
    r = _manifest(github, "--rollout", "100")
    assert r.returncode == 1 and RED in r.stderr, f"geri çekilmiş yayını sormadan AÇTI: {r.stderr[-800:]}"


def test_KRITIK_biri_DUSER_oteki_YUKSELIRSE_fren_DEGIL(github):
    # YLI mutant y176_m2: `r > o` denetimi silinince yalnız-yükseltme vakası yine yeşildi (hiçbir rollout düşmediği için); karışık
    # çağrıda (katman 50 → 0, launcher 50 → 100) yükseltme "fren" kılığında sorulmadan geçerdi.
    once = _onceki_yaz(github, katman_rollout=50, launcher_rollout=50)
    r = _manifest(github, "--rollout", "0", "--launcher-rollout", "100")
    assert r.returncode == 1 and RED in r.stderr, f"karışık çağrıda yükseltme sorulmadan geçti: {r.stderr[-800:]}"
    assert _yol(github).read_bytes() == once


def test_KRITIK_YENI_PAKETLE_rollout_dusurme_fren_DEGIL(github):
    _onceki_yaz(github)
    _zipler(github.depo / "assets" / "release", b"YENI")
    r = _manifest(github, "--rollout", "0")
    assert r.returncode == 1 and RED in r.stderr, f"yeni paketi 'fren' diye sormadan yazdı: {r.stderr[-800:]}"


def test_KRITIK_surum_degisirse_fren_DEGIL(github):
    _onceki_yaz(github)
    r = _manifest(github, "--rollout", "0", surum="1.9.1", etiket="client-app-v1.9.1")
    assert r.returncode == 1 and RED in r.stderr, r.stderr[-800:]


def test_KRITIK_rollout_VERILMEDEN_fren_DEGIL(github):
    _onceki_yaz(github)
    r = _manifest(github)
    assert r.returncode == 1 and RED in r.stderr, r.stderr[-800:]


def test_KARSIT_GERCEK_yayin_manifestiyle_launcher_FRENI_gecer(github):
    """docs/BUILD.md "Bozuk bir yayını geri çekmek": yayındaki manifestin kopyası + paketsiz dizin + `--launcher-rollout 0` → sorulmadan
    geçmeli (paket kimliği yayınla AYNI kalmalı — betiğin ürettiği yapı yayındakiyle uyumlu)."""
    # D5-F: eski düz skipif — `assets/release/manifest.json` İZLENİR, ZORUNLU kipte DÜŞER
    capraz.atla_yoksa("assets/release/manifest.json", izlenen=True)
    shutil.copy2(YAYINDAKI, _yol(github))
    m = json.loads(_yol(github).read_text(encoding="utf-8"))
    r = _manifest(github, "--launcher-rollout", "0", surum=m["version"], etiket=m["tag"])
    assert r.returncode == 0 and "[ACIL FREN]" in r.stderr, f"gerçek manifestle acil fren DÜŞTÜ:\n{r.stderr[-1200:]}"


# ── atlama yolu yok ─────────────────────────────────────────────────────────


BAYRAKLAR = {
    *(
        "--dir",
        "--out",
        "--version",
        "--tag",
        "--repo",
        "--dal",
        "--rollout",
        "--launcher-rollout",
        "--min-supported-version",
    ),
    *("--drop-missing", "--drop-platform", "--allow-missing-launcher", "--allow-missing-mobile"),
}


def test_KRITIK_kapiyi_atlatan_bayrak_ya_da_ortam_degiskeni_YOK(github):
    """Komut satırının tam listesi: yeni bir bayrak eklemek bu testi de değiştirir (kapıyı atlatmadığı gözle doğrulanır)."""
    yardim = manifest_kos(github, "--help")
    bayraklar = {s.strip().split()[0].rstrip(",") for s in yardim.stdout.splitlines() if s.strip().startswith("--")}
    assert bayraklar == BAYRAKLAR, sorted(bayraklar ^ BAYRAKLAR)
    for betik in ("tools/release/make_manifest.py", "tools/ci/ci_state.py"):
        metin = (KOK / betik).read_text(encoding="utf-8")
        assert "environ" not in metin and "getenv" not in metin, f"{betik} ortam değişkeni okuyor"
