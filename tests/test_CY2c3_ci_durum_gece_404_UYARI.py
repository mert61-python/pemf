# -*- coding: utf-8 -*-
"""CY2 c3 (Y353-8, sahip 30-11: "404 = uyarı, yayını durdurmasın") — yayın CI kapısında gece iş akışı 404'ü UYARI.

ARIZA (CY1, uç ab60d17e ölçümü): `tools/ci/ci_durum.py` gece tam koşusunu `actions/workflows/gece.yml/runs` ile soruyor; gece.yml
varsayılan dalda (production-hardening) kayıtlı olmadığı için GitHub 404 veriyor → `_gh` RuntimeError → "CI durumu OKUNAMADI —
yayın DURDU (fail-closed)". Belge "gece hiç koşmadı = UYARI" diyordu ama 404 ele alınmıyordu → CT2'den beri İLK yayın kendi CI
kapısında duruyordu (gerekli 7 işin 7'si yeşilken).

DÜZELTME: YALNIZ gece sorgusunun 404'ü (iş akışı varsayılan dalda yok) → UYARI, yayın DURMAZ; gece kırmızısı zaten UYARI.
Gerekli 7 işin yeşil şartı AYNEN: biri kırmızı / eksikse yine DUR (1); check-run sorgusunun 404'ü ve gecenin 404 DIŞI hataları
yine fail-closed (2). Gece uyarıları TR + EN.

SAHTE EN ALT KATTA: `gh` alt süreci (`ci_durum.subprocess.run` + `shutil.which`) — gerçek `gh api` 404'ünü (çıkış 1, stderr
"gh: Not Found (HTTP 404)") taklit eder; `_gh` / `gece_son_kosu` / `degerlendir` / `main` GERÇEK.
MUTASYON (≥ 2): 404 yine DURDU · her 404 (check-run dahil) uyarı · gece kırmızısı ya da 404'te gerekli iş kırmızısı yok sayılır.
"""

from __future__ import annotations

import importlib.util
import json
import subprocess
from pathlib import Path

import pytest

KOK = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("ci_durum_cy2c3", KOK / "tools" / "ci" / "ci_durum.py")
cd = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(cd)
SOZ = cd.sozlesme_oku()
SHA = "d" * 40
GH_404 = "gh: Not Found (HTTP 404)"


def _kayitlar(kirmizi: str | None = None) -> list[dict]:
    return [
        {
            "id": 100 + i,
            "name": g["ad"],
            "status": "completed",
            "conclusion": "failure" if g["ad"] == kirmizi else "success",
            "html_url": f"u{i}",
            # CH2 · S-CH1.1: koşu kimliği → eser listesi (tam kip işareti `ci-kip-tam`)
            "details_url": f"https://github.com/o/r/actions/runs/{500 + i}/job/{i}",
        }
        # GI3 · GB-C3: yol süzgeçli işler de uçta koştu → son-koşu sorgusu yapılmaz (bu dosya yalnız gece 404'ünü ölçer)
        for i, g in enumerate(SOZ["gerekli_isler"] + SOZ["kosulluysa_gerekli"])
    ]


def _sahte_gh(
    monkeypatch, *, kayitlar: list[dict], gece: dict | None = None, gece_hata: str = "", checks_hata: str = ""
):
    """`gh api` alt süreci: check-run sorgusu JSON satırları, gece sorgusu ya `gece` ya da `gece_hata` (çıkış 1)."""
    cagri: list[str] = []

    def run(args, **k):
        komut = " ".join(args)
        cagri.append(komut)
        if "check-runs" in komut:
            if checks_hata:
                return subprocess.CompletedProcess(args, 1, "", checks_hata)
            return subprocess.CompletedProcess(args, 0, "\n".join(json.dumps(x) for x in kayitlar) + "\n", "")
        if "/artifacts" in komut and "actions/runs/" in komut:
            return subprocess.CompletedProcess(args, 0, "ci-kip-tam\npytest-junit-windows-latest\n", "")
        if "actions/workflows/" in komut:
            if gece_hata:
                return subprocess.CompletedProcess(args, 1, '{"message":"Not Found","status":"404"}', gece_hata)
            return subprocess.CompletedProcess(args, 0, (json.dumps(gece) if gece else "null") + "\n", "")
        raise AssertionError(f"beklenmeyen gh çağrısı: {komut}")

    monkeypatch.setattr(cd.shutil, "which", lambda ad: "gh")
    monkeypatch.setattr(cd.subprocess, "run", run)
    return cagri


def test_KRITIK_gece_is_akisi_404_UYARI_yayin_DURMAZ_TR_EN(monkeypatch, capsys):
    cagri = _sahte_gh(monkeypatch, kayitlar=_kayitlar(), gece_hata=GH_404)
    rc = cd.main(["--sha", SHA])
    cikti = capsys.readouterr().out
    assert rc == 0, f"gece.yml 404 (varsayılan dalda kayıtlı değil) yayını DURDURDU (rc={rc}):\n{cikti}"
    assert any("actions/workflows/gece.yml/runs" in c for c in cagri), "gece sorgusu hiç yapılmadı (kapı kör)"
    uyarilar = [s for s in cikti.splitlines() if "UYARI" in s and "gece" in s.lower()]
    assert uyarilar, f"404 için gece UYARISI yazılmadı:\n{cikti}"
    assert any("404" in s for s in uyarilar), uyarilar
    assert any("WARNING" in s and "nightly" in s.lower() for s in uyarilar), (
        f"gece uyarısı İngilizce değil (TR + EN):\n{cikti}"
    )
    assert "DURDU" not in cikti and "CI kapısı: tamam" in cikti, cikti


@pytest.mark.parametrize("kirmizi", [g["ad"] for g in SOZ["gerekli_isler"]])
def test_KRITIK_gece_404_iken_GEREKLI_is_kirmiziysa_yine_DURDU(monkeypatch, capsys, kirmizi):
    _sahte_gh(monkeypatch, kayitlar=_kayitlar(kirmizi), gece_hata=GH_404)
    rc = cd.main(["--sha", SHA])
    cikti = capsys.readouterr().out
    assert rc == 1, f"'{kirmizi}' kırmızıyken yayın durmadı (rc={rc}):\n{cikti}"
    assert "YAYIN DURDU" in cikti and kirmizi in cikti, cikti


def test_KRITIK_gece_404_iken_GEREKLI_is_EKSIKSE_yine_DURDU(monkeypatch, capsys):
    _sahte_gh(monkeypatch, kayitlar=_kayitlar()[1:], gece_hata=GH_404)
    assert cd.main(["--sha", SHA]) == 1
    assert "KOŞMADI" in capsys.readouterr().out


def test_KRITIK_gece_KIRMIZI_UYARI_TR_EN_yayin_DURMAZ(monkeypatch, capsys):
    _sahte_gh(
        monkeypatch,
        kayitlar=_kayitlar(),
        gece={"conclusion": "failure", "html_url": "https://g/1", "head_sha": SHA, "created_at": "t"},
    )
    assert cd.main(["--sha", SHA]) == 0
    cikti = capsys.readouterr().out
    satir = [s for s in cikti.splitlines() if "KIRMIZI" in s]
    assert satir and "WARNING" in satir[0] and "nightly" in satir[0].lower(), cikti


def test_gece_HIC_bitmedi_UYARI_TR_EN(monkeypatch, capsys):
    _sahte_gh(monkeypatch, kayitlar=_kayitlar(), gece=None)
    assert cd.main(["--sha", SHA]) == 0
    cikti = capsys.readouterr().out
    satir = [s for s in cikti.splitlines() if "hiç bitmedi" in s]
    assert satir and "WARNING" in satir[0] and "nightly" in satir[0].lower(), cikti


@pytest.mark.parametrize(
    "hata", ["gh: Server Error (HTTP 500)", "HTTP 401: Bad credentials", "error connecting to api.github.com"]
)
def test_KARSIT_gece_sorgusunun_404_DISI_hatasi_yine_FAIL_CLOSED(monkeypatch, capsys, hata):
    _sahte_gh(monkeypatch, kayitlar=_kayitlar(), gece_hata=hata)
    assert cd.main(["--sha", SHA]) == 2
    assert "OKUNAMADI" in capsys.readouterr().out


def test_KARSIT_check_run_sorgusunun_404_u_UYARI_DEGIL_FAIL_CLOSED(monkeypatch, capsys):
    """404 gevşemesi YALNIZ gece iş akışı içindir: uç commit GitHub'da yoksa (check-run 404) yayın yine durur."""
    _sahte_gh(monkeypatch, kayitlar=[], checks_hata=GH_404, gece={"conclusion": "success", "html_url": "g"})
    assert cd.main(["--sha", SHA]) == 2
    assert "OKUNAMADI" in capsys.readouterr().out
