# -*- coding: utf-8 -*-
"""YC1c · Y439 (sahip 05-12 21:5x: "Değişende %100, toplamda tolerans") — Python paket TOPLAMINDA ölçüm gürültüsü payı.

🔴 ÖLÇÜLEN (05-12, CI run 47540778725 @ 1ee58ff1): backend 14 511 geçti / 0 kırmızı, ama sunucu toplamı %99,99 (30 476 satırdan 2'si —
`backend/server/src/pemf_backend/api/api_server.py` — o koşuda koşmadı; önceki iki turda %100, testler aynı) → pyproject `fail_under = 100` pytest
ADIMINI düşürdü, kapsam kilidi adımı hiç koşmadı (satır numarası da yazılmadı). Sıraya / ortama bağlı 2 satır bütün yayını kilitliyordu.
Kural (tek kaynak `tools/ci/cov_baseline.json` → `python_tolerans`):
  · pytest adımı kapsam yüzünden DÜŞMEZ (iki kipte `--cov-fail-under=0`); paket toplamını `tools/ci/cov_baseline_gate.py` karşılaştırır.
  · kayıtlı tabana göre kapsanmayan satır ARTIŞI ≤ 10 → GEÇER + UYARI (GitHub uyarı satırı + iş özetinde kapsanmayan satırlar);
    > 10 → KIRMIZI. Taban (yüzde) DÜŞÜRÜLMEZ (Y311) — tolerans gürültü payıdır, tabanı indirmez.
  · DEĞİŞEN satırlar (fark kapsamı, `tools/ci/diff_cov.py`) %100 AYNEN, toleranssız.
"""

from __future__ import annotations

import importlib.util
import json
import os
import subprocess
import sys
from pathlib import Path

import yaml

from pemf_testkit import kok

KOK = kok()
_spec = importlib.util.spec_from_file_location(
    "kapsam_tabani_kapisi_y439", KOK / "tools" / "ci" / "cov_baseline_gate.py"
)
ktk = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(ktk)
JSON_TABAN = json.loads((KOK / "tools" / "ci" / "cov_baseline.json").read_text(encoding="utf-8"))

#: Test sabitleri (mutant kaynaktan OKUNMAZ): sahip kararı Y439 "10 satır"; tabanlar Y311 gereği yalnız yukarı.
_TOLERANS_Y439 = 10
_SUNUCU_TABANI_EN_AZ = 100.0
_AI_HUB_TABANI_EN_AZ = 73.78

_T = {"sunucu": {"satir": 100.0}, "pemf_ai": {"satir": 73.78}}


def _o(eksik: int, toplam: int = 30476, satirlar: tuple[str, ...] = ()) -> object:
    return ktk.Olcum(round(100.0 * (toplam - eksik) / toplam, 4), toplam, eksik, satirlar)


def _ai(eksik: int) -> object:
    # 1000 satırda %73,78 taban → en çok 262 kapsanmayan satır (262,2 aşağı)
    return _o(eksik, 1000)


def test_KRITIK_Y439_sunucu_CI_nin_2_satiri_TOLERANS_ICINDE_gecer_UYARI_ile():
    satirlar = ("api/api_server.py:10", "api/api_server.py:11")
    kirmizi, uyari = ktk.karsilastir({"sunucu": _o(2, satirlar=satirlar), "pemf_ai": _ai(262)}, _T, _TOLERANS_Y439)
    assert kirmizi == [], kirmizi
    assert len(uyari) == 1 and uyari[0].startswith("sunucu:") and "+2" in uyari[0] and "GEÇER" in uyari[0], uyari


def test_KRITIK_Y439_sinir_10_GECER_11_KIRMIZI_ve_TABANDA_sessiz():
    assert ktk.karsilastir({"sunucu": _o(0), "pemf_ai": _ai(262)}, _T, _TOLERANS_Y439) == ([], [])
    k, u = ktk.karsilastir({"sunucu": _o(10), "pemf_ai": _ai(272)}, _T, _TOLERANS_Y439)
    assert k == [] and len(u) == 2, (k, u)
    k, u = ktk.karsilastir({"sunucu": _o(11), "pemf_ai": _ai(273)}, _T, _TOLERANS_Y439)
    assert len(k) == 2 and u == [], (k, u)
    assert all("DÜŞÜRÜLMEZ" in s and "+11" in s for s in k), k


def test_KRITIK_Y439_izin_TABANDAN_hesaplanir_yuzde_100_tabanda_izin_SIFIR():
    assert ktk.izin_verilen(30476, 100.0) == 0
    assert ktk.izin_verilen(1000, 73.78) == 262
    assert ktk.izin_verilen(0, 73.78) == 0
    # kayan nokta: 100 × (100 − 99) / 100 = 1 tam (0,999… aşağı yuvarlanıp 0 olmamalı)
    assert ktk.izin_verilen(100, 99.0) == 1


def test_KRITIK_Y439_tolerans_TEK_KAYNAK_JSON_10_ve_tabanlar_DUSMEDI():
    assert ktk.tolerans_oku() == _TOLERANS_Y439
    blok = JSON_TABAN[ktk.TOLERANS_ANAHTARI]
    assert "Y439" in blok["kaynak"] and "DÜŞÜRÜLMEZ" in blok["kaynak"]
    p = JSON_TABAN["paketler"]
    assert float(p["sunucu"]["satir"]) >= _SUNUCU_TABANI_EN_AZ
    assert float(p["pemf_ai"]["satir"]) >= _AI_HUB_TABANI_EN_AZ


def test_KRITIK_Y439_tolerans_YOKSA_kapi_KOR_rc2(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(ktk, "_konsol_utf8", lambda: None)
    monkeypatch.setattr(ktk, "olc", lambda v, x: {"sunucu": _o(0), "pemf_ai": _ai(0)})
    (tmp_path / "v").write_bytes(b"x")
    t = tmp_path / "t.json"
    t.write_text(json.dumps({"paketler": _T}), encoding="utf-8")
    assert ktk.main(["--veri", str(tmp_path / "v"), "--taban", str(t)]) == 2
    assert "okunamadı" in capsys.readouterr().out


def _taban(tmp_path: Path) -> Path:
    t = tmp_path / "t.json"
    t.write_text(
        json.dumps({"paketler": _T, ktk.TOLERANS_ANAHTARI: {"kapsanmayan_satir": _TOLERANS_Y439, "kaynak": "test"}}),
        encoding="utf-8",
    )
    (tmp_path / "v").write_bytes(b"x")
    return t


def test_KRITIK_Y439_main_UYARI_rc0_GitHub_uyari_satiri_ve_IS_OZETINDE_satirlar(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(ktk, "_konsol_utf8", lambda: None)
    satirlar = ("api/api_server.py:4816", "api/api_server.py:4817")
    monkeypatch.setattr(ktk, "olc", lambda v, x: {"sunucu": _o(2, satirlar=satirlar), "pemf_ai": _ai(262)})
    ozet = tmp_path / "ozet.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(ozet))
    assert ktk.main(["--veri", str(tmp_path / "v"), "--taban", str(_taban(tmp_path))]) == 0
    out = capsys.readouterr().out
    assert "::warning" in out and "api/api_server.py:4816" in out, out
    metin = ozet.read_text(encoding="utf-8")
    assert "UYARI" in metin and "api/api_server.py:4816" in metin and "api/api_server.py:4817" in metin, metin


def test_KRITIK_Y439_main_KIRMIZI_rc1_ve_ozet(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(ktk, "_konsol_utf8", lambda: None)
    monkeypatch.setattr(ktk, "olc", lambda v, x: {"sunucu": _o(11), "pemf_ai": _ai(262)})
    ozet = tmp_path / "ozet.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(ozet))
    assert ktk.main(["--veri", str(tmp_path / "v"), "--taban", str(_taban(tmp_path))]) == 1
    assert "KIRMIZI" in capsys.readouterr().out
    assert "KIRMIZI" in ozet.read_text(encoding="utf-8")


def test_Y439_main_TABANDA_rc0_ozet_ortam_yoksa_dosya_YAZILMAZ(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(ktk, "_konsol_utf8", lambda: None)
    monkeypatch.setattr(ktk, "olc", lambda v, x: {"sunucu": _o(0), "pemf_ai": _ai(100)})
    monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)
    assert ktk.main(["--veri", str(tmp_path / "v"), "--taban", str(_taban(tmp_path))]) == 0
    out = capsys.readouterr().out
    assert "tamam" in out and "::warning" not in out
    assert not (tmp_path / "ozet.md").exists()


def test_Y439_ozet_UZUN_listeyi_KISALTIR(tmp_path):
    ozet = tmp_path / "o.md"
    cok = tuple(f"pemf_ai/x.py:{i}" for i in range(ktk.OZET_LISTE_EN_COK + 5))
    ktk.ozet_yaz(
        ozet,
        {"pemf_ai": ktk.Olcum(93.5, 1000, len(cok), cok)},
        {"pemf_ai": {"satir": 100.0}},
        _TOLERANS_Y439,
        ["k"],
        [],
    )
    metin = ozet.read_text(encoding="utf-8")
    assert f"pemf_ai/x.py:{ktk.OZET_LISTE_EN_COK - 1}" not in metin and "coverage.json" in metin


_OLCUM = """
import importlib, sys
import coverage
sys.path.insert(0, ".")
c = coverage.Coverage(data_file=".coverage", config_file="pyproject.toml")
c.start()
a = importlib.import_module("paket.a")
importlib.import_module("pemf_ai.b").g(True)
a.f(True)
c.stop()
c.save()
"""


def test_KRITIK_Y439_olc_GERCEK_veride_KAPSANMAYAN_satir_SAYISI_ve_YERI(tmp_path, monkeypatch):
    """Gerçek coverage verisi (ALT SÜREÇTE — süreç içi ikinci Coverage pytest-cov izleyicisini bozar, CT1f notu)."""
    for d in ("paket", "pemf_ai"):
        (tmp_path / d).mkdir()
        (tmp_path / d / "__init__.py").write_text("", encoding="utf-8")
    (tmp_path / "paket" / "a.py").write_text(
        "def f(x):\n    if x:\n        return 1\n    y = 2\n    return y\n", encoding="utf-8"
    )
    (tmp_path / "pemf_ai" / "b.py").write_text(
        "def g(x):\n    if x:\n        return 1\n    return 2\n", encoding="utf-8"
    )
    ayar = tmp_path / "pyproject.toml"
    ayar.write_text(
        '[tool.coverage.run]\nsource = ["paket", "pemf_ai"]\nrelative_files = true\n'
        '[tool.coverage.report]\nomit = ["*/pemf_ai/*"]\n',
        encoding="utf-8",
    )
    (tmp_path / "olc.py").write_text(_OLCUM, encoding="utf-8")
    ortam = {k: v for k, v in os.environ.items() if not k.startswith(("COV_CORE_", "COVERAGE_"))}
    r = subprocess.run(
        [sys.executable, "olc.py"],
        cwd=tmp_path,
        env=ortam,
        capture_output=True,
        text=True,
        timeout=120,
        encoding="utf-8",
        errors="replace",
    )
    assert r.returncode == 0, r.stderr[-1500:]
    monkeypatch.chdir(tmp_path)
    olcum = ktk.olc(tmp_path / ".coverage", None, ayar)
    s, a = olcum["sunucu"], olcum["pemf_ai"]
    assert (s.eksik, s.satirlar) == (2, ("paket/a.py:4", "paket/a.py:5")), s
    assert s.toplam == 5 and 0 < s.yuzde < 100.0
    assert (a.eksik, a.satirlar) == (1, ("pemf_ai/b.py:4",)), a
    k, u = ktk.karsilastir(olcum, {"sunucu": {"satir": 100.0}, "pemf_ai": {"satir": 100.0}}, _TOLERANS_Y439)
    assert k == [] and len(u) == 2
    k, _ = ktk.karsilastir(olcum, {"sunucu": {"satir": 100.0}, "pemf_ai": {"satir": 100.0}}, 1)
    assert len(k) == 1 and k[0].startswith("sunucu:")


def _is_adimlari(is_adi: str) -> list[dict]:
    return yaml.safe_load((KOK / ".github" / "workflows" / "tests.yml").read_text(encoding="utf-8"))["jobs"][is_adi][
        "steps"
    ]


def test_KRITIK_Y439_CI_pytest_adimi_kapsam_yuzunden_DUSMEZ_kilit_TAM_kipte_KARSILASTIRIR():
    # R241 (istem 110 R0): CH2 parçalı düzen — süit adımı `backend-parca` işinde TEK (her kip aynı adım), toplam birleştirme işinde
    # (`backend`: `coverage combine` + rapor → kapsam kilidi). Y439 iki yerde: parça adımı ve birleştirme raporu kapsam yüzünden DÜŞMEZ.
    test = {s.get("name"): s for s in _is_adimlari("backend-parca")}["Kritik-yol testleri (parça)"]
    assert "--cov-fail-under=0" in test["run"] and "--cov " in test["run"], test["name"]
    adim = {s.get("name"): s for s in _is_adimlari("backend")}
    rapor = adim["Kapsam birleştirme + rapor (toplam kapsam kilidinde — Y439)"]
    rapor_satir = [x.strip() for x in rapor["run"].splitlines() if x.strip()]
    raporlar = [x for x in rapor_satir if "coverage report" in x]
    assert raporlar == ["python -m coverage report --fail-under=0"], (
        f"birleştirme raporu kapsam yüzünden düşebilir (Y439): {raporlar}"
    )
    kilit = adim["Kapsam kilidi (taban + fark kapsamı)"]
    assert "continue-on-error" not in kilit and kilit.get("if", "${{ !cancelled() }}") == "${{ !cancelled() }}", (
        "kapsam kilidi koşulsuz (yalnız iptalde atlanır) / kırmızıyı yutmadan koşmalı"
    )
    satirlar = [x.strip() for x in kilit["run"].splitlines() if x.strip()]
    tam_kol = 'if [ "$CI_KIP" = tam ]; then python tools/ci/cov_baseline_gate.py --json coverage.json; else'
    assert satirlar[0].startswith(tam_kol), satirlar[0]
    fark = [x for x in satirlar if x.startswith("python tools/ci/diff_cov.py --covjson coverage.json")]
    assert len(fark) == 1, "fark kapsamı (toleranssız) adımdan çıkmış"
    yutma = fark[0].partition("||")[2].strip()
    assert yutma in (
        "",
        '{ [ "$CI_KIP" = hedefli ] && echo "hedefli kip: fark kapsamı yalnız rapor (engellemez)"; }',
    ), f"fark kapsamı kırmızısı tam / hızlı kipte yutuluyor: {fark[0]}"
    sira = list(adim)
    assert sira.index(rapor["name"]) < sira.index(kilit["name"])
