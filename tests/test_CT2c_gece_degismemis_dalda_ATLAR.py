# -*- coding: utf-8 -*-
"""S-CI0912b (Y470, istem 110 R0) — gece-tam-suit DEĞİŞMEMİŞ varsayılan dalda tam süiti yeniden koşmaz.

🔴 ÖLÇÜLEN (koordinatör 09-12): `gece.yml` her gece varsayılan dalın ucunda ~1 sa 20 dk tam süit koşuyordu — dal günlerce aynı uçta
kalsa da (07/08/09-12 aynı `e8393169`). Sözleşme (tools/ci/ci_gece_atla.py):
  · zamanlanmış koşu + uç == son BAŞARILI gece koşusunun sha'sı → `tam` işi ATLANIR (koşu yeşil biter)
  · elle tetikleme her zaman koşar · son başarılı koşu yok / sorulamadı → KOŞAR (fail-safe) · son koşu kırmızıysa yeniden koşar
"""

from __future__ import annotations

import importlib.util
import subprocess
from pathlib import Path

import pytest
import yaml

KOK = Path(__file__).resolve().parents[1]
W = KOK / ".github" / "workflows"
_spec = importlib.util.spec_from_file_location("ci_gece_atla_ct2c", KOK / "tools" / "ci" / "ci_gece_atla.py")
ga = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(ga)

UC = "a" * 40
BASKA = "b" * 40


@pytest.mark.parametrize(
    "olay,son,kos",
    [
        ("schedule", UC, False),  # değişmemiş dal → atla
        ("schedule", UC.upper(), False),  # büyük / küçük harf aynı sha
        ("schedule", BASKA, True),  # dal ilerledi → koş
        ("schedule", None, True),  # son başarılı yok / sorulamadı → koş (fail-safe)
        ("schedule", "", True),
        ("workflow_dispatch", UC, True),  # elle tetikleme her zaman koşar
        ("push", UC, True),
    ],
)
def test_KRITIK_karar_yalniz_zamanlanmis_ve_AYNI_ucta_atlar(olay, son, kos):
    # R4-E.2: son tamamlanan koşu yeşil (atlama için ŞART — kırmızı / bilinmiyor kolu test_R4E2_*)
    k, neden = ga.karar(olay, UC, son, (UC, "success"))
    assert k is kos, (olay, son, neden)
    assert neden and " / " in neden, "gerekçe TR + EN olmalı"


class _Sonuc:
    def __init__(self, rc: int, out: str):
        self.returncode, self.stdout = rc, out


def _sahte_gh(monkeypatch, *, var=True, sonuc=None, hata=None):
    cagri = []
    monkeypatch.setattr(ga.shutil, "which", lambda ad: "C:/gh/gh.exe" if var else None)

    def calistir(args, **kw):
        cagri.append(args)
        if hata:
            raise hata
        return sonuc

    monkeypatch.setattr(ga.subprocess, "run", calistir)
    return cagri


def test_son_basarili_sha_gh_yanitindan_ve_sorgu_YALNIZ_basarili_kosular(monkeypatch):
    cagri = _sahte_gh(monkeypatch, sonuc=_Sonuc(0, f"{UC}\n"))
    assert ga.son_basarili_sha("sahip/depo", "gece.yml") == UC
    assert cagri[0][1:3] == ["api", "repos/sahip/depo/actions/workflows/gece.yml/runs?status=success&per_page=1"]


@pytest.mark.parametrize(
    "kur",
    [
        {"var": False},  # gh yok
        {"sonuc": _Sonuc(1, UC)},  # gh hata (yetki / ağ)
        {"sonuc": _Sonuc(0, "\n")},  # hiç başarılı koşu yok
        {"sonuc": _Sonuc(0, None)},
        {"hata": OSError("yok")},
        {"hata": subprocess.TimeoutExpired("gh", 120)},
    ],
)
def test_son_basarili_sha_sorulamazsa_None_ve_karar_KOSAR(monkeypatch, kur):
    _sahte_gh(monkeypatch, **kur)
    son = ga.son_basarili_sha("sahip/depo", "gece.yml")
    assert son is None
    assert ga.karar("schedule", UC, son, (UC, "success"))[0] is True


def test_main_ATLA_kararini_github_ciktisina_yazar(monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(ga, "son_basarili_sha", lambda depo, dosya: UC)
    monkeypatch.setattr(ga, "son_tamamlanan", lambda depo, dosya: (UC, "success"))  # R4-E.2
    cikti = tmp_path / "out.txt"
    cikti.write_text("onceki=1\n", encoding="utf-8")
    assert ga.main(["--olay", "schedule", "--sha", UC, "--depo", "s/d", "--cikti", str(cikti)]) == 0
    assert cikti.read_text(encoding="utf-8") == "onceki=1\nkos=false\n"
    assert capsys.readouterr().out.startswith("kos=false\n")


def test_main_elle_tetiklemede_gh_SORULMAZ_ve_koşar(monkeypatch, capsys):
    def sorma(depo, dosya):
        raise AssertionError("elle tetiklemede son koşu sorulmamalı")

    monkeypatch.setattr(ga, "son_basarili_sha", sorma)
    assert ga.main(["--olay", "workflow_dispatch", "--sha", UC, "--depo", "s/d"]) == 0
    assert capsys.readouterr().out.startswith("kos=true\n")


def test_KRITIK_gece_yml_tam_isi_karar_isine_BAGLI():
    gece = yaml.safe_load((W / "gece.yml").read_text(encoding="utf-8"))
    karar_is = gece["jobs"]["degisti-mi"]
    assert karar_is["permissions"] == {"contents": "read", "actions": "read"}, "son koşuyu okumak actions: read ister"
    adim = [s for s in karar_is["steps"] if s.get("id") == "karar"]
    assert len(adim) == 1
    run = adim[0]["run"]
    assert run.startswith("python3 tools/ci/ci_gece_atla.py ") and '--cikti "$GITHUB_OUTPUT"' in run, run
    assert "${{" not in run, "bağlam değerleri run'a gömülmez (ortam değişkeninden)"
    env = adim[0]["env"]
    assert env["GH_TOKEN"] == "${{ github.token }}" and env["OLAY"] == "${{ github.event_name }}"
    assert env["UC_SHA"] == "${{ github.sha }}" and env["DEPO"] == "${{ github.repository }}"
    for parca in ('--olay "$OLAY"', '--sha "$UC_SHA"', '--depo "$DEPO"', "--dosya gece.yml"):
        assert parca in run, parca
    assert karar_is["outputs"]["kos"] == "${{ steps.karar.outputs.kos }}"
    tam = gece["jobs"]["tam"]
    assert tam["needs"] == "degisti-mi" and tam["if"] == "needs.degisti-mi.outputs.kos == 'true'"
    assert tam["uses"] == "./.github/workflows/tests.yml" and tam["with"]["kip"] == "tam"
