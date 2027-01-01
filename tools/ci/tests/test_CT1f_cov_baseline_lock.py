# -*- coding: utf-8 -*-
"""CT1 f / g (istem 66 · Y311 / Y325 / Y326): KAPSAM KİLİDİ — taban DEPODA (`tools/ci/cov_baseline.json`) ve CI eşikleri ONDAN.

🔴 ÖLÇÜLEN (26-11, Y325): Y311 cırcırı yalnız DENETIM istemlerinde + hafızadaydı; CI eşikleri tabanın ALTINDAYDI (jest 99/98/93/99 ↔
taban 100/99,29/94,38/100 · cargo 95 ↔ 96,04 · site 99/99/96/99 ↔ 100/100/98,21/100) → yeni kod yüzdeyi sessizce eritebiliyordu.
Kapı: (a) taban dosyası geçerli (her paket, 0–100, pemf_ai / kart yazılımı dışarıdakiler gerekçeli) · (b) pyproject `fail_under` = sunucu
tabanı · (c) jest / vitest eşikleri JSON'dan okunur (sabit sayı YOK) · (d) cargo `--fail-under-lines` = taban − ölçülmüş pay · (e) her
iş akışında fark kapsamı adımı + tam geçmiş · (f) `tools/ci/cov_baseline_gate.py`: taban altı → 1 (önce-KIRMIZI, gerçek coverage verisiyle),
%100 tabanda yuvarlama payı YOK · (g) CLAUDE.md "Test kapsamı — kalıcı kural" bölümü taban dosyasını işaret eder."""

from __future__ import annotations

import importlib.util
import json
import re
from pathlib import Path

import pytest

from pemf_testkit import kok

try:
    import tomllib as _toml
except ModuleNotFoundError:  # pragma: no cover — 3.10 (depo kilidi)
    import tomli as _toml

KOK = kok()
_spec = importlib.util.spec_from_file_location(
    "kapsam_tabani_kapisi_ct1f", KOK / "tools" / "ci" / "cov_baseline_gate.py"
)
ktk = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(ktk)
TABAN = json.loads((KOK / "tools" / "ci" / "cov_baseline.json").read_text(encoding="utf-8"))["paketler"]
WF = KOK / ".github" / "workflows"
_fk_spec = importlib.util.spec_from_file_location("fark_kapsami_ct1f_k", KOK / "tools" / "ci" / "diff_cov.py")
fk = importlib.util.module_from_spec(_fk_spec)
_fk_spec.loader.exec_module(fk)


def test_KRITIK_taban_dosyasi_GECERLI_her_paket_ve_DISARIDAKILER_gerekceli():
    assert set(TABAN) == {"sunucu", "istemci_jest", "site_vitest", "baslatici_cargo", "pemf_ai", "kart_yazilimi"}
    for ad, p in TABAN.items():
        for alan in ("satir", "deyim", "dal", "islev"):
            if alan in p:
                assert 0.0 <= float(p[alan]) <= 100.0, (ad, alan)
    for ad in ("pemf_ai", "kart_yazilimi"):
        assert TABAN[ad]["disarida"] and all(len(g) >= 20 for g in TABAN[ad]["disarida"].values()), ad


def test_KRITIK_pyproject_fail_under_SUNUCU_tabanina_esit_ai_hub_toplam_DISINDA():
    cov = _toml.loads((KOK / "pyproject.toml").read_text(encoding="utf-8"))["tool"]["coverage"]
    assert float(cov["report"]["fail_under"]) == TABAN["sunucu"]["satir"]
    assert "pemf_ai" in cov["run"]["source"] and "*/pemf_ai/*" not in cov["report"]["omit"], (
        "paketin tamamı dışarıda: sunucu toplamındaki `pemf_ai.recommendation` de ölçümden düşer"
    )
    disari_py = [k for k in TABAN["pemf_ai"]["disarida"] if k.endswith(".py")]
    assert all(any(o.endswith(k.split("pemf_ai/", 1)[1]) for o in cov["run"]["omit"]) for k in disari_py), (
        "pemf_ai dışarıdaki listesi ↔ run.omit tutarsız"
    )


@pytest.mark.parametrize(
    "yol,anahtar",
    [("frontend/ui/jest.config.js", "istemci_jest"), ("frontend/web/vite.config.ts", "site_vitest")],
)
def test_KRITIK_jest_vitest_esikleri_TABANDAN_sabit_sayi_YOK(yol, anahtar):
    t = (KOK / yol).read_text(encoding="utf-8")
    assert "tools/ci/cov_baseline.json" in t and f"paketler.{anahtar}" in t, f"{yol} eşiği tabandan okumuyor"
    for alan, ad in (("lines", "satir"), ("statements", "deyim"), ("branches", "dal"), ("functions", "islev")):
        assert re.search(rf"{alan}:\s*KAPSAM_TABANI\.{ad}\b", t), f"{yol}: {alan} tabandan değil"
        assert not re.search(rf"{alan}:\s*\d", t), f"{yol}: {alan} SABİT sayı (taban altı eşik geri gelir)"


# CY1 b (istem 70 · Y345-1): başlatıcıda İKİ taban. `satir` = YEREL taban (koşum takımıyla: sahte reg.exe + sahte PROGRAMDATA; Y311,
# yalnız yukarı, hiçbir zaman CT2 g2'nin 96,06'sının altına inmez) · `ci_satir` = GitHub koşucusunun ÖLÇÜMÜ (aynı kod koşucuda gerçek
# ortamla daha AZ kapsanıyor — CT3: 14 725 / 15 387 = %95,70; eksik satırların testi CY2'de, sonra yukarı). CI eşiği koşucu tabanından:
# `ci_esigi` = `ci_satir` − ölçülmüş pay; `ci_satir` kayıtlı bir GitHub ölçümünden (LH / LF + koşu kimliği) gelir — elle yazılmış
# "uygun" bir sayı olamaz — ve yerel tabanın ALTINDA en çok 1 puan olabilir (koşucu tabanı eşiği gizlice düşürme kapısı değil).
YEREL_TABAN_EN_AZ = 96.35  # CY2 (01-12; önce CT2 g2 96,06 · CY1 96,22) — yerel taban bunun altına İNEMEZ (Y311)


def test_KRITIK_cargo_esigi_KOSUCU_tabani_eksi_OLCULMUS_pay_ve_YEREL_taban_DUSMEZ():
    c = TABAN["baslatici_cargo"]
    assert 0 < c["oynama_payi"] <= 0.5, "pay ölçülmüş küçük oynamadan büyük — taban fiilen düşürülür"
    assert c["satir"] >= YEREL_TABAN_EN_AZ, (
        f"YEREL başlatıcı tabanı {c['satir']} < {YEREL_TABAN_EN_AZ} — Y311: taban düşmez"
    )
    assert "ci_satir" in c and "ci_olcum" in c, (
        "başlatıcı KOŞUCU tabanı (ci_satir + kayıtlı ölçüm ci_olcum: GitHub ya da CI derleyicisiyle yerel — CY2) yok — Y345-1"
    )
    o = c["ci_olcum"]
    assert o["lf"] > 0 and 0 < o["lh"] <= o["lf"] and o["kosu"] and o["commit"], f"GitHub ölçüm kaydı eksik: {o}"
    assert round(100 * o["lh"] / o["lf"], 2) == c["ci_satir"], (
        f"ci_satir {c['ci_satir']} kayıtlı GitHub ölçümünden ({o['lh']} / {o['lf']}) gelmiyor"
    )
    assert c["ci_satir"] <= c["satir"], "koşucu tabanı yerel tabanın üstünde — tek değer kullanın (ci_satir = satir)"
    assert c["satir"] - c["ci_satir"] <= 1.0, (
        f"koşucu tabanı yerelin {c['satir'] - c['ci_satir']:.2f} puan altında — 1 puandan fazla fark eşiği düşürmektir"
    )
    assert round(c["ci_satir"] - c["oynama_payi"], 2) == c["ci_esigi"], "CI eşiği = koşucu tabanı − ölçülmüş pay değil"
    yml = (WF / "tests.yml").read_text(encoding="utf-8")
    m = re.findall(r"--fail-under-lines ([0-9.]+)", yml)
    assert m == [str(c["ci_esigi"])], (m, c["ci_esigi"])


def _adim(yml: str, ad: str) -> str:
    m = re.search(rf"- name: {re.escape(ad)}[^\n]*\n(?:\s{{8}}.*\n)+", yml)
    assert m, f"adım yok: {ad}"
    return m.group(0)


def test_KRITIK_her_is_akisinda_FARK_KAPSAMI_adimi_ve_TAM_gecmis():
    tests = (WF / "tests.yml").read_text(encoding="utf-8")
    a = _adim(tests, "Kapsam kilidi (taban + fark kapsamı)")
    assert "python tools/ci/cov_baseline_gate.py --json coverage.json" in a
    assert "python tools/ci/diff_cov.py --covjson coverage.json" in a
    assert tests.index("- name: Kritik-yol testleri") < tests.index("- name: Kapsam kilidi (taban + fark kapsamı)")
    assert "--lcov launcher/lcov.info:launcher" in _adim(tests, "Fark kapsamı kapısı (başlatıcı)")
    launcher = tests[tests.index("  launcher:\n") :]
    assert "fetch-depth: 0" in launcher[: launcher.index("dtolnay/rust-toolchain")]
    for dosya, lcov in (
        ("frontend.yml", "frontend/ui/coverage/lcov.info:frontend/ui"),
        ("site.yml", "frontend/web/coverage/lcov.info:frontend/web"),
    ):
        y = (WF / dosya).read_text(encoding="utf-8")
        assert f"python3 tools/ci/diff_cov.py --lcov {lcov}" in _adim(y, "Fark kapsamı kapısı"), dosya
        assert "fetch-depth: 0" in y[: y.index("actions/setup-node")], f"{dosya}: sığ klonda fark tabanı bulunmaz (kör)"
        assert y.index("--coverage") < y.index("- name: Fark kapsamı kapısı"), dosya
    assert "'lcov'" in (KOK / "frontend" / "web" / "vite.config.ts").read_text(encoding="utf-8")


def test_KRITIK_karsilastir_TABAN_ALTI_kirmizi_yuz_tabanda_yuvarlama_PAYI_YOK():
    # Y439: karşılaştırma kapsanmayan SATIR sayısıyla — %100 tabanda izin 0 (yuvarlama payı yok); tolerans 0 = eski katı kural
    t = {"sunucu": {"satir": 100.0}, "pemf_ai": {"satir": 61.37}}
    o = ktk.Olcum
    assert ktk.karsilastir({"sunucu": o(100.0, 30000, 0), "pemf_ai": o(61.37, 10000, 3863)}, t, 0) == ([], [])
    k, _ = ktk.karsilastir({"sunucu": o(99.997, 30000, 1), "pemf_ai": o(70.0, 10000, 3000)}, t, 0)
    assert len(k) == 1 and k[0].startswith("sunucu:")
    k, _ = ktk.karsilastir({"sunucu": o(100.0, 30000, 0), "pemf_ai": o(61.36, 10000, 3864)}, t, 0)
    assert len(k) == 1 and "pemf_ai" in k[0] and "DÜŞÜRÜLMEZ" in k[0]


_OLCUM_BETIGI = """
import importlib, sys
import coverage
sys.path.insert(0, ".")
c = coverage.Coverage(data_file=".coverage", config_file="pyproject.toml")
c.start()
a = importlib.import_module("paket.a")
b = importlib.import_module("pemf_ai.b")
a.f()
b.g(True)
importlib.import_module("pemf_ai.recommendation.c").h()
if sys.argv[1] == "1":
    b.g(False)
c.stop()
c.save()
"""


def _kapsam_verisi(tmp_path: Path, kos_b: bool) -> Path:
    """Gerçek coverage verisi: `paket/a.py` + `pemf_ai/recommendation/c.py` (sunucu toplamı) + `pemf_ai/b.py`; `kos_b` False → pemf_ai'nin yarısı koşmaz.

    ⚠️ ALT SÜREÇTE (ölçüldü 27-11, CI eşi tam koşusu): süreç içinde ikinci bir `Coverage().start()` pytest-cov'un izleyici yığınını
    bozuyordu — xdist işçisi "Expected current collector …" iç hatasıyla düştü, `.coverage` birleşmedi (kapsam kapısı kör kaldı).
    pytest-cov'un alt süreç ortam değişkenleri silinir (alt süreç kendi ölçümünü kurmasın)."""
    import os
    import subprocess
    import sys

    (tmp_path / "paket").mkdir()
    (tmp_path / "pemf_ai" / "recommendation").mkdir(parents=True)
    (tmp_path / "paket" / "__init__.py").write_text("", encoding="utf-8")
    (tmp_path / "pemf_ai" / "__init__.py").write_text("", encoding="utf-8")
    (tmp_path / "pemf_ai" / "recommendation" / "__init__.py").write_text("", encoding="utf-8")
    (tmp_path / "pemf_ai" / "recommendation" / "c.py").write_text("def h():\n    return 3\n", encoding="utf-8")
    (tmp_path / "paket" / "a.py").write_text("def f():\n    return 1\n", encoding="utf-8")
    (tmp_path / "pemf_ai" / "b.py").write_text(
        "def g(x):\n    if x:\n        return 1\n    return 2\n", encoding="utf-8"
    )
    ayar = tmp_path / "pyproject.toml"
    ayar.write_text(
        '[tool.coverage.run]\nsource = ["paket", "pemf_ai"]\nrelative_files = true\n'
        '[tool.coverage.report]\nomit = ["*/pemf_ai/__init__.py", "*/pemf_ai/b.py"]\n',
        encoding="utf-8",
    )
    (tmp_path / "olc.py").write_text(_OLCUM_BETIGI, encoding="utf-8")
    ortam = {k: v for k, v in os.environ.items() if not k.startswith(("COV_CORE_", "COVERAGE_"))}
    r = subprocess.run(
        [sys.executable, "olc.py", "1" if kos_b else "0"],
        cwd=tmp_path,
        env=ortam,
        capture_output=True,
        text=True,
        timeout=120,
        encoding="utf-8",
        errors="replace",
    )
    assert r.returncode == 0 and (tmp_path / ".coverage").is_file(), r.stderr[-1500:]
    return ayar


def test_KRITIK_olc_GERCEK_veride_sunucu_ve_ai_hub_AYRI_taban_alti_KIRMIZI(tmp_path, monkeypatch):
    ayar = _kapsam_verisi(tmp_path, kos_b=False)
    monkeypatch.chdir(tmp_path)
    olcum = ktk.olc(tmp_path / ".coverage", tmp_path / "c.json", ayar)
    assert olcum["sunucu"].yuzde == 100.0 and olcum["sunucu"].eksik == 0, "pemf_ai sunucu toplamına karıştı"
    # C9: `pemf_ai.recommendation` SUNUCU toplamında (a.py 2 + c.py 2 satır), AI toplamında DEĞİL (b.py 4 satır)
    assert (olcum["sunucu"].toplam, olcum["pemf_ai"].toplam) == (4, 4), olcum
    assert 0 < olcum["pemf_ai"].yuzde < 100.0 and olcum["pemf_ai"].satirlar == ("pemf_ai/b.py:4",)
    dosyalar = {Path(k).as_posix() for k in json.loads((tmp_path / "c.json").read_text(encoding="utf-8"))["files"]}
    assert {
        "pemf_ai/__init__.py",
        "pemf_ai/b.py",
        "pemf_ai/recommendation/c.py",
        "paket/__init__.py",
        "paket/a.py",
    } <= dosyalar, f"birleşik raporda yol TEK anlamlı değil / pemf_ai yok: {dosyalar}"
    taban = {"sunucu": {"satir": 100.0}, "pemf_ai": {"satir": 100.0}}
    assert ktk.karsilastir(olcum, taban, 0)[0], "taban altı pemf_ai YEŞİL geçti"


def test_main_kor_ve_kirmizi_ve_yesil(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(ktk, "_konsol_utf8", lambda: None)
    assert ktk.main(["--veri", str(tmp_path / "yok")]) == 2
    (tmp_path / "bozuk").write_bytes(b"bozuk")
    assert ktk.main(["--veri", str(tmp_path / "bozuk")]) == 2
    monkeypatch.setattr(
        ktk, "olc", lambda v, x: {"sunucu": ktk.Olcum(100.0, 1000, 0), "pemf_ai": ktk.Olcum(50.0, 1000, 500)}
    )
    monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)
    t = tmp_path / "t.json"
    tol = {ktk.TOLERANS_ANAHTARI: {"kapsanmayan_satir": 10}}
    t.write_text(
        json.dumps({"paketler": {"sunucu": {"satir": 100}, "pemf_ai": {"satir": 60}}, **tol}), encoding="utf-8"
    )
    assert ktk.main(["--veri", str(tmp_path / "bozuk"), "--taban", str(t)]) == 1
    t.write_text(
        json.dumps({"paketler": {"sunucu": {"satir": 100}, "pemf_ai": {"satir": 50}}, **tol}), encoding="utf-8"
    )
    assert ktk.main(["--veri", str(tmp_path / "bozuk"), "--taban", str(t)]) == 0
    assert "tamam" in capsys.readouterr().out


def test_konsol_utf8():
    class _A:
        ayar = None

        def reconfigure(self, **k):
            self.ayar = k

    a = _A()
    ktk._konsol_utf8([a, object()])
    assert a.ayar == {"encoding": "utf-8", "errors": "replace"}


def test_KRITIK_CLAUDE_md_KALICI_kural_bolumu_tabani_isaret_eder():
    t = (KOK / ".claude/CLAUDE.md").read_text(encoding="utf-8")
    bas = t.index("## Test kapsamı — kalıcı kural")
    b = t[bas:]
    for ifade in (
        "Fark kapsamı %100",
        "Yeni dosya baştan %100",
        "tools/ci/cov_baseline.json",
        "pragma: no cover",
        "DÜŞÜRÜLMEZ",
        "test silinmez",
        "tools/ci/ci_skipped_ledger.json",
    ):
        assert ifade in b, ifade
    assert 5 <= len(re.findall(r"^\d\. \*\*", b, re.M)) <= 7
