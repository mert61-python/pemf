# -*- coding: utf-8 -*-
"""Gece koşuları aynı ucu İKİNCİ KEZ koşmaz (Y470 · Y877).

🔴 ÖLÇÜLEN: `nightly.yml` değişmemiş ucu her gece ~1 sa 20 dk yeniden koşuyordu; itmeyle ya da elle yeşil koşmuş ucu da (31 yinelenen koşu,
~9 saat). Sözleşme (tools/ci/ci_night_no.py):
  · zamanlanmış koşu + uçta yeşil TAM koşu var → ağır işler ATLANIR, koşu yeşil biter: «atlandı, zaten yeşil: <koşu no>»
  · uç yeni · hızlı koşu · tam süit koşturmamış yeşil koşu · sorulamadı → KOŞAR; elle tetikleme her zaman koşar
"""

from __future__ import annotations

import subprocess

import ci_night_no as ga
import ci_state
import pytest
import yaml

from pemf_testkit import kok
from pemf_testkit.shared.fake_github import biten, sahte_gh

W = kok() / ".github" / "workflows"
UC, BASKA = "a" * 40, "b" * 40
GECE, KOSULLU = "nightly.yml", "nightly-conditions.yml"


@pytest.fixture
def github(monkeypatch):
    """Koşu listesi boş GitHub; `tablo["eserler"]`: koşu no → eser adları (TAM kip: `ci-kip-tam`)."""
    tablo = {"kosular": {}, "eserler": {}}
    monkeypatch.setattr(ci_state, "_gh", sahte_gh(ci_state, tablo))
    return tablo


def _ekle(github, dosya: str, no: int, sha: str = UC, sonuc: str = "success", *, tam: bool = True, **k) -> None:
    github["kosular"].setdefault(dosya, []).append(biten(no, sha, sonuc, **k))
    github["eserler"][str(no)] = ["pytest-junit-windows-latest", "ci-kip-tam" if tam else "ci-kip-hizli"]


@pytest.mark.parametrize("dosya,olay", [(GECE, "schedule"), (GECE, "workflow_dispatch"), ("tests.yml", "push")])
def test_KRITIK_uc_yesil_tam_kosmussa_gece_ATLANIR_ve_kosu_no_yazar(github, dosya, olay):
    _ekle(github, dosya, 501, olay=olay)
    kos, neden = ga.karar("schedule", UC.upper(), "s/d", GECE)
    assert kos is False and neden == "atlandı, zaten yeşil: 501 / skipped, already green: 501"


@pytest.mark.parametrize(
    "kur",
    [
        {},  # uç yeni: hiç koşu yok
        {"sha": BASKA},  # yeşil koşu başka uçta
        {"tam": False},  # hızlı koşu
        {"olay": "pull_request"},  # birleştirme commit'ini ölçer, ucu değil
        {"sonuc": "failure"},
        {"sonuc": "cancelled"},
        {"sonuc": "timed_out"},
        {"sonuc": None},
    ],
    ids=str,
)
@pytest.mark.parametrize("dosya", ["tests.yml", GECE])
def test_KRITIK_ucta_yesil_tam_kosu_yoksa_KOSAR(github, dosya, kur):
    if kur:
        _ekle(github, dosya, 501, **kur)
    kos, neden = ga.karar("schedule", UC, "s/d", GECE)
    assert kos is True and " / " in neden, neden


def test_KRITIK_eseri_olmayan_yesil_kosu_sayilmaz_arkasindaki_tam_yesil_sayilir(github):
    """Gerçek kayıt 53056998866: `nightly.yml` başka dalda yalnız deneme işi koşup yeşil bitti. Atlanan gece de böyle görünür."""
    _ekle(github, GECE, 502, saat=5)
    github["eserler"]["502"] = []
    assert ga.karar("schedule", UC, "s/d", GECE)[0] is True
    _ekle(github, "tests.yml", 501, olay="push", saat=1)
    assert ga.karar("schedule", UC, "s/d", GECE) == (False, "atlandı, zaten yeşil: 501 / skipped, already green: 501")


@pytest.mark.parametrize(
    "dosya,olay,kos",
    [
        (KOSULLU, "schedule", False),
        (KOSULLU, "workflow_dispatch", True),  # elle verilen koşul başkaydı
        (GECE, "schedule", True),
        ("tests.yml", "push", True),
    ],
)
def test_KRITIK_kosullu_gece_yalniz_kendi_zamanlanmis_kosusunu_sayar(github, dosya, olay, kos):
    _ekle(github, dosya, 501, olay=olay)
    assert ga.karar("schedule", UC, "s/d", KOSULLU)[0] is kos


@pytest.mark.parametrize("olay", ["workflow_dispatch", "push"])
@pytest.mark.parametrize("dosya", [GECE, KOSULLU])
def test_KRITIK_elle_tetikleme_her_zaman_kosar_GitHuba_sorulmaz(github, dosya, olay):
    _ekle(github, dosya, 501)
    kos, neden = ga.karar(olay, UC, "s/d", dosya)
    assert kos is True and olay in neden and "sorulan" not in github


@pytest.mark.parametrize(
    "hata",
    [
        RuntimeError("gh api düştü (çıkış 1)"),
        ci_state.GhBulunamadi("gh yok"),
        OSError("yok"),
        subprocess.TimeoutExpired("gh", 120),
    ],
    ids=lambda h: type(h).__name__,
)
def test_KRITIK_GitHuba_sorulamazsa_KOSAR(monkeypatch, hata):
    def dus(args):
        raise hata

    monkeypatch.setattr(ci_state, "_gh", dus)
    kos, neden = ga.karar("schedule", UC, "s/d", GECE)
    assert kos is True and "sorulamadı" in neden


@pytest.mark.parametrize("yanit", ["", "{}", '{"workflow_runs": null}', '{"workflow_runs": [{"id": 1}]}', "<html>"])
def test_KRITIK_bozuk_yanitta_KOSAR(monkeypatch, yanit):
    monkeypatch.setattr(ci_state, "_gh", lambda args: yanit)
    assert ga.karar("schedule", UC, "s/d", GECE)[0] is True


def test_sorgu_yalniz_bu_ucun_biten_kosularini_ister(github):
    ga.karar("schedule", UC, "s/d", GECE)
    assert github["sorulan"] == [
        f"repos/s/d/actions/workflows/{d}/runs?head_sha={UC}&status=completed&per_page=100" for d in ("tests.yml", GECE)
    ]


def test_main_karari_github_ciktisina_gerekceyi_is_ozetine_yazar(github, tmp_path, capsys):
    _ekle(github, GECE, 501)
    cikti, ozet = tmp_path / "out.txt", tmp_path / "ozet.md"
    cikti.write_text("onceki=1\n", encoding="utf-8")
    arg = ["--sha", UC, "--depo", "s/d", "--cikti", str(cikti), "--ozet", str(ozet)]
    assert ga.main(["--olay", "schedule", *arg]) == 0
    assert cikti.read_text(encoding="utf-8") == "onceki=1\nkos=false\n"
    assert ozet.read_text(encoding="utf-8").startswith("atlandı, zaten yeşil: 501 /")
    assert capsys.readouterr().out.startswith("kos=false\natlandı, zaten yeşil: 501")
    assert ga.main(["--olay", "workflow_dispatch", *arg]) == 0
    assert cikti.read_text(encoding="utf-8").endswith("kos=true\n")


@pytest.mark.parametrize("dosya,is_adi", [(GECE, "degisti-mi"), (KOSULLU, "karar")])
def test_KRITIK_gece_isleri_karar_isine_BAGLI(dosya, is_adi):
    isler = yaml.safe_load((W / dosya).read_text(encoding="utf-8"))["jobs"]
    karar_is = isler[is_adi]
    assert karar_is["permissions"] == {"contents": "read", "actions": "read"}, "koşuları okumak actions: read ister"
    adim = [s for s in karar_is["steps"] if s.get("id") == "karar"]
    assert len(adim) == 1
    run = adim[0]["run"]
    assert run.startswith("python3 tools/ci/ci_night_no.py ") and '--cikti "$GITHUB_OUTPUT"' in run, run
    assert "${{" not in run, "bağlam değerleri run'a gömülmez (ortam değişkeninden)"
    assert adim[0]["env"] == {
        "GH_TOKEN": "${{ github.token }}",
        "OLAY": "${{ github.event_name }}",
        "UC_SHA": "${{ github.sha }}",
        "DEPO": "${{ github.repository }}",
    }
    for parca in (
        '--olay "$OLAY"',
        '--sha "$UC_SHA"',
        '--depo "$DEPO"',
        f"--dosya {dosya} ",
        '--ozet "$GITHUB_STEP_SUMMARY"',
    ):
        assert parca in run, parca
    assert karar_is["outputs"]["kos"] == "${{ steps.karar.outputs.kos }}"

    # Geri kalan her iş karara bağlı: ya koşulu doğrudan okur ya da `if`siz olarak okuyan bir işe bağlıdır (o atlanınca atlanır).
    bagli: set[str] = set()
    for ad, i in list(isler.items()) * len(isler):
        gerek = [i["needs"]] if isinstance(i.get("needs"), str) else i.get("needs", [])
        dogrudan = (
            is_adi in gerek and f"needs.{is_adi}.outputs.kos == 'true'" in i.get("if", "") and "||" not in i["if"]
        )
        if dogrudan or ("if" not in i and bagli & set(gerek)):
            bagli.add(ad)
    assert bagli == set(isler) - {is_adi}


def test_KRITIK_gece_tam_suiti_TAM_kipte_cagirir():
    tam = yaml.safe_load((W / GECE).read_text(encoding="utf-8"))["jobs"]["tam"]
    assert tam["uses"] == "./.github/workflows/tests.yml" and tam["with"]["kip"] == "tam"
