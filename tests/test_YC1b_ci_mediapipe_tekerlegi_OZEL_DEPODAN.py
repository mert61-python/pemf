# -*- coding: utf-8 -*-
"""S-YC1.1 (istem 77 YC1b · Y429, 05-12) — PyPI'den KALDIRILAN ürün tekerleği CI'da özel depodan, SHA-256 doğrulamalı kurulur.

YC1'in CI'ında (`ead8144f`) backend + firmware işleri kırmızıydı: `pip install --no-deps -r tools/build/myenv-requirements.txt`
"No matching distribution found for mediapipe==0.10.9" → dosyanın TAMAMI kurulmuyor → `No module named 'cv2'`. Önceden yalnız DAL
KAPSAMLI pip önbelleği kurtarıyordu (yeni dal / ph ileri sarımı → yine kırmızı). Çözüm: ORİJİNAL tekerlek (C1 çevrimdışı paketi, sha
= C1 `tools/python/requirements-lock.txt`) özel depo `mert61-python/pemf-ci-modelleri` sürüm `ci-tekerlekler-2026-12-05`'te; iki iş
kurulumdan ÖNCE gizli anahtarla indirir, `sha256sum -c` ile doğrular (tutmazsa iş KIRMIZI) ve pip `--find-links` ile oradan kurar.
Ürün bağımlılık paketi değişmez. Önce-KIRMIZI: `ead8144f` tests.yml'inde `tekerlek_hatalari` iki iş için de hata verir (rapor YC1b).
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest
import yaml

KOK = Path(__file__).resolve().parents[1]
WF = KOK / ".github" / "workflows" / "tests.yml"
KILIT = KOK / "tools" / "build" / "myenv-requirements.txt"
ISLER = ("backend-parca", "firmware")  # CH2 (istem 99): backend kurulumu parça işinde
KURULUM = "pip install --no-deps -r tools/build/myenv-requirements.txt"
FIND_LINKS = '--find-links "$env:RUNNER_TEMP/ci-tekerlek"'
_VARLIK = re.compile(r"https://api\.github\.com/repos/mert61-python/pemf-ci-modelleri/releases/assets/(\d+)(\s|$)")
_SHA = re.compile(r'echo "([0-9a-f]{64})  \$f" \| sha256sum -c -')
_DOSYA = re.compile(r'f="\$d/(mediapipe-([\d.]+)-cp(\d)(\d+)-cp\d+-win_amd64\.whl)"')


def _yukle(p: Path = WF) -> dict:
    return yaml.safe_load(p.read_text(encoding="utf-8"))


def tekerlek_hatalari(wf: dict, kilit_metni: str, urun_python: str) -> list[str]:
    h: list[str] = []
    pin = re.search(r"^mediapipe==([\d.]+)\s*$", kilit_metni, re.M)
    if not pin:
        return ["kilitte mediapipe sabiti yok — kapı kör"]
    runlar = []
    for ad in ISLER:
        adimlar = wf["jobs"][ad]["steps"]
        kur = [i for i, a in enumerate(adimlar) if KURULUM in str(a.get("run", ""))]
        if len(kur) != 1:
            h.append(f"{ad}: ürün kilidi kurulum adımı {len(kur)} (1 bekleniyor)")
            continue
        ki = kur[0]
        if FIND_LINKS not in str(adimlar[ki]["run"]):
            h.append(f"{ad}: kurulum `{FIND_LINKS}` olmadan — PyPI'de olmayan tekerlek bulunamaz")
        tek = [
            i
            for i, a in enumerate(adimlar)
            if "ci-tekerlek" in str(a.get("run", "")) and "curl" in str(a.get("run", ""))
        ]
        if not tek or tek[0] > ki:
            h.append(f"{ad}: tekerlek indirme adımı kurulumdan ÖNCE yok")
            continue
        a = adimlar[tek[0]]
        run = str(a["run"])
        runlar.append(run)
        if a.get("shell") != "bash" or "set -euo pipefail" not in run:
            h.append(f"{ad}: indirme adımı bash + `set -euo pipefail` değil — hata yutulur")
        if (a.get("env") or {}).get("PEMF_CI_MODEL_ANAHTARI") != "${{ secrets.PEMF_CI_MODEL_ANAHTARI }}":
            h.append(f"{ad}: anahtar gizli değerden gelmiyor")
        if 'Authorization: Bearer $PEMF_CI_MODEL_ANAHTARI' not in run or "Accept: application/octet-stream" not in run:
            h.append(f"{ad}: özel depo varlığı yetkili / ikili indirilmiyor")
        if "curl -fsSL" not in run or not _VARLIK.search(run):
            h.append(f"{ad}: indirme özel depo varlık adresinden değil / hata kodunu yutar")
        if not _SHA.search(run):
            h.append(f"{ad}: SHA-256 doğrulaması (`sha256sum -c -`) yok")
        d = _DOSYA.search(run)
        if not d:
            h.append(f"{ad}: tekerlek dosya adı okunamadı")
        else:
            if d.group(2) != pin.group(1):
                h.append(f"{ad}: tekerlek {d.group(2)} ≠ kilit mediapipe=={pin.group(1)}")
            if f"{d.group(3)}.{d.group(4)}" != ".".join(urun_python.split(".")[:2]):
                h.append(f"{ad}: tekerlek cp{d.group(3)}{d.group(4)} ≠ ürün Python {urun_python}")
        if str(a.get("if", "")) != str(adimlar[ki].get("if", "")):
            h.append(
                f"{ad}: indirme adımının koşulu kurulumunkiyle aynı değil (`{a.get('if')}` ≠ `{adimlar[ki].get('if')}`)"
            )
    if len(runlar) == 2 and runlar[0] != runlar[1]:
        h.append("backend ve firmware indirme adımları FARKLI — tek kaynak / tek özet olmalı")
    return h


def _urun_python() -> str:
    return json.loads((KOK / "tools" / "ci" / "ci_sozlesmesi.json").read_text(encoding="utf-8"))["urun_python"]


def test_KRITIK_iki_is_tekerlegi_OZEL_DEPODAN_SHA256_ile_kurar():
    assert tekerlek_hatalari(_yukle(), KILIT.read_text(encoding="utf-8"), _urun_python()) == []


def test_KRITIK_SHA_C1_hashli_kilidiyle_AYNI():
    """C1 (`tools/python/requirements-lock.txt`, hash'li kilit) bu dala girmişse özet ORAYLA birebir; girmemişse sabit özet."""
    run = next(
        str(a["run"])
        for a in _yukle()["jobs"]["backend-parca"]["steps"]
        if "ci-tekerlek" in str(a.get("run", "")) and "curl" in str(a.get("run", ""))
    )
    sha = _SHA.search(run).group(1)
    c1 = KOK / "tools" / "python" / "requirements-lock.txt"
    beklenen = {"fcf2ff891171c1c704a28cad16e9af31121d85468f87c46c277aa5ac86f96bcf"}
    if c1.exists():
        m = re.search(
            r"^mediapipe==[\d.]+ \\\s*\n\s*--hash=sha256:([0-9a-f]{64})", c1.read_text(encoding="utf-8"), re.M
        )
        beklenen = {m.group(1)} if m else set()
    assert sha in beklenen, (sha, beklenen)


# ---------------------------------------------------------------- karşıt (sahte EN ALT katta: iş akışı sözlüğü)

_IYI = _yukle()
_KILIT_METNI = KILIT.read_text(encoding="utf-8")


def _bozuk(is_ad: str, degistir) -> dict:
    wf = yaml.safe_load(yaml.safe_dump(_IYI, allow_unicode=True))
    degistir(wf["jobs"][is_ad]["steps"])
    return wf


def _adim(steps, parca):
    return next(
        a for a in steps if parca in str(a.get("run", "")) and ("curl" in str(a.get("run", "")) or parca == KURULUM)
    )


@pytest.mark.parametrize("is_ad", ISLER)
@pytest.mark.parametrize(
    ("ad", "degistir", "beklenen"),
    [
        (
            "find-links yok",
            lambda s: _adim(s, KURULUM).update(run=_adim(s, KURULUM)["run"].replace(" " + FIND_LINKS, "")),
            "olmadan",
        ),
        (
            "sha yok",
            lambda s: _adim(s, "ci-tekerlek").update(run=_SHA.sub("true", _adim(s, "ci-tekerlek")["run"])),
            "SHA-256",
        ),
        ("adım sonra", lambda s: s.append(s.pop(s.index(_adim(s, "ci-tekerlek")))), "ÖNCE yok"),
        ("açık anahtar", lambda s: _adim(s, "ci-tekerlek")["env"].update(PEMF_CI_MODEL_ANAHTARI="ghp_x"), "gizli"),
        (
            "pipefail yok",
            lambda s: _adim(s, "ci-tekerlek").update(
                run=_adim(s, "ci-tekerlek")["run"].replace("set -euo pipefail", "")
            ),
            "pipefail",
        ),
        (
            "PyPI adresi",
            lambda s: _adim(s, "ci-tekerlek").update(
                run=_VARLIK.sub("https://files.pythonhosted.org/x ", _adim(s, "ci-tekerlek")["run"])
            ),
            "varlık adresinden",
        ),
        (
            "sürüm",
            lambda s: _adim(s, "ci-tekerlek").update(
                run=_adim(s, "ci-tekerlek")["run"].replace("mediapipe-0.10.9-", "mediapipe-0.10.8-")
            ),
            "≠ kilit",
        ),
        (
            "python",
            lambda s: _adim(s, "ci-tekerlek").update(
                run=_adim(s, "ci-tekerlek")["run"].replace("-cp310-cp310-", "-cp311-cp311-")
            ),
            "≠ ürün Python",
        ),
    ],
)
def test_KARSIT_bozuk_adim_KIRMIZI(is_ad, ad, degistir, beklenen):
    h = tekerlek_hatalari(_bozuk(is_ad, degistir), _KILIT_METNI, _urun_python())
    assert any(beklenen in x for x in h), (ad, h)


def test_KARSIT_kosul_farki_ve_kilit_kor():
    wf = _bozuk("firmware", lambda s: _adim(s, "ci-tekerlek").pop("if"))
    assert any("koşulu" in x for x in tekerlek_hatalari(wf, _KILIT_METNI, _urun_python()))
    assert tekerlek_hatalari(_IYI, "numpy==1.0\n", _urun_python()) == ["kilitte mediapipe sabiti yok — kapı kör"]
