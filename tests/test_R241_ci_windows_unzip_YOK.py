# -*- coding: utf-8 -*-
"""R241 R3 (istem 110) — CI Windows işlerinde arşiv açma `unzip`e DAYANMAZ.

NE OLDU (10-12, koşu 48613047517 @ f943cf7d): GitHub `windows-latest` koşucuları yeni imaja (`win25-vs2026`) geçerken backend parça 4/6
ve 6/6 "NSIS (Tauri kurucu derleyicisi)" adımında `unzip: command not found` (çıkış 127) ile düştü — imajın Git Bash'inde `unzip`
YOK; aynı koşunun eski imaja düşen parçaları geçti (karışık geçiş). `unzip` aynı iş akışında Arm GNU araç zinciri ve winlibs GCC
adımlarında da (kart yazılımı işi) vardı → o iş de yeni imaja düştüğünde aynı biçimde düşerdi.

Kural: Windows'ta koşan işlerin bash adımları arşivi `python -m zipfile -e` ile açar (setup-python her işte önce kurulur; ek araç /
indirme gerekmez, SHA-256 doğrulaması aynen önce yapılır). Kapı: bu dosya — `unzip` geri gelirse ya da arşiv adımı Python'la
açmazsa KIRMIZI.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest
import yaml

KOK = Path(__file__).resolve().parents[1]
IS_AKISLARI = sorted((KOK / ".github" / "workflows").glob("*.yml"))
_UNZIP = re.compile(r"(?<![\w.-])unzip(?![\w.-])")
_YORUM = re.compile(r"^\s*#")

#: Arşiv indirip açan üç adım (tests.yml): adı → indirilen zip'in dosya adı parçası.
ARSIV_ADIMLARI = {
    "NSIS (Tauri kurucu derleyicisi, sabit özet)": "nsis-3.11.zip",
    "Arm GNU araç zinciri (12.3.rel1, sabit özet)": "arm-gnu-12.3.rel1.zip",
    "winlibs GCC (bilgisayar koşum takımı + gcov, sabit özet)": "winlibs-gcc-16.2.0.zip",
}


def _windows_isleri(belge: dict) -> list[tuple[str, dict]]:
    isler = []
    for ad, tanim in (belge.get("jobs") or {}).items():
        runs = str(tanim.get("runs-on", ""))
        matris = str((tanim.get("strategy") or {}).get("matrix", ""))
        if "windows" in runs or ("matrix.os" in runs and "windows" in matris):
            isler.append((ad, tanim))
    return isler


def _kod_satirlari(run: str) -> list[str]:
    return [s for s in run.splitlines() if s.strip() and not _YORUM.match(s)]


def unzip_kullanimlari(belgeler: dict[str, dict]) -> list[str]:
    """Windows işlerinin `run:` gövdelerinde (yorum dışı) `unzip` çağrıları: `dosya:iş:adım:satır`."""
    bulgu = []
    for dosya, belge in belgeler.items():
        for is_ad, tanim in _windows_isleri(belge):
            for adim in tanim.get("steps") or []:
                for satir in _kod_satirlari(str(adim.get("run") or "")):
                    if _UNZIP.search(satir):
                        bulgu.append(f"{dosya}:{is_ad}:{adim.get('name', '?')}:{satir.strip()[:80]}")
    return bulgu


def _belgeler() -> dict[str, dict]:
    return {p.name: yaml.safe_load(p.read_text(encoding="utf-8")) for p in IS_AKISLARI}


def test_on_kosul_is_akislari_okundu_ve_windows_isi_var():
    belgeler = _belgeler()
    assert "tests.yml" in belgeler, IS_AKISLARI
    assert len(_windows_isleri(belgeler["tests.yml"])) >= 2, "Windows işi bulunamadı — kapı boş dönüyor olabilir"


def test_KRITIK_windows_islerinde_unzip_YOK():
    assert unzip_kullanimlari(_belgeler()) == []


@pytest.mark.parametrize("adim_ad", sorted(ARSIV_ADIMLARI))
def test_KRITIK_arsiv_adimi_ozet_dogrulamasindan_SONRA_python_zipfile_ile_acar(adim_ad):
    belge = yaml.safe_load((KOK / ".github" / "workflows" / "tests.yml").read_text(encoding="utf-8"))
    adimlar = [a for _, t in _windows_isleri(belge) for a in (t.get("steps") or []) if a.get("name") == adim_ad]
    assert len(adimlar) == 1, f"adım bulunamadı / birden çok: {adim_ad}"
    kod = _kod_satirlari(str(adimlar[0].get("run") or ""))
    ac = [i for i, s in enumerate(kod) if "python -m zipfile -e" in s and '"$z"' in s]
    ozet = [i for i, s in enumerate(kod) if "sha256sum -c -" in s]
    assert ac, f"{adim_ad}: arşiv `python -m zipfile -e \"$z\" …` ile açılmıyor"
    assert ozet and ozet[0] < ac[0], f"{adim_ad}: SHA-256 doğrulaması açmadan ÖNCE değil"
    assert ARSIV_ADIMLARI[adim_ad] in "\n".join(kod)


def test_desen_yalin_unzipi_yakalar_ama_benzer_adlari_ve_yorumu_ACMAZ():
    sahte = {
        "x.yml": {
            "jobs": {
                "w": {
                    "runs-on": "windows-latest",
                    "steps": [
                        {"name": "a", "run": 'set -e\nmkdir d && unzip -q "$z" -d d'},
                        {
                            "name": "b",
                            "run": "# unzip artık yok\npython -m zipfile -e a.zip d\necho gunzip.exe unzip_x",
                        },
                    ],
                },
                "u": {"runs-on": "ubuntu-latest", "steps": [{"name": "c", "run": "unzip a.zip"}]},
                "m": {
                    "runs-on": "${{ matrix.os }}",
                    "strategy": {"matrix": {"os": ["windows-latest"]}},
                    "steps": [{"run": "unzip b.zip"}],
                },
            }
        }
    }
    bulgu = unzip_kullanimlari(sahte)
    assert len(bulgu) == 2, bulgu
    assert bulgu[0].startswith("x.yml:w:a:") and bulgu[1].startswith("x.yml:m:?:")
