# -*- coding: utf-8 -*-
"""BY1 b (istem 71 · Y346-1) — pip-audit CIRCIR KAPISI: borç listesi (`tools/ci/audit_debt.json`) YALNIZ KÜÇÜLÜR.

CT2 e'de pip tarafı `pip-yoksay` ile yalnız YOKSAYIYORDU: yükseltmeyle kapanan bir açığın satırı listede sessizce kalıyor, liste
gerçeği söylemiyordu (ve aynı kimlik ileride geri gelse de kırmızı vermezdi). Artık `tools/ci/ci_audit.py pip` pip-audit'in TAM
(yoksaymasız) JSON çıktısını borçla karşılaştırır:
  · listede OLMAYAN açık → KIRMIZI (gerçek açık listeye eklenmez — paket yükseltilir)
  · borçta olup artık BULUNMAYAN kimlik → KIRMIZI ("satırı silin")
  · okunamayan / boş / bozuk JSON → KIRMIZI (denetim KÖR)
Ayrıca çevrimdışı tutarlılık: borçtaki her paket ve sürüm sevk kilidinde AYNEN sabit (yükseltilen / çıkarılan paketin satırı bayatlamaz).
"""

from __future__ import annotations

import importlib.util
import json
import re
from pathlib import Path

import pytest
import yaml

from pemf_testkit import kok

KOK = kok()
_spec = importlib.util.spec_from_file_location("ci_audit_by1b", KOK / "tools" / "ci" / "ci_audit.py")
au = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(au)


def _borc(*satirlar: tuple[str, str, list[str]], uygulanamaz: list[dict] | None = None) -> dict:
    return {
        "pip": {
            "uygulanamaz": uygulanamaz or [],
            "bilinen_borc": [
                {"paket": p, "surum": s, "kimlikler": k, "kaynak": ["sevk_kilidi"], "gerekce": "G", "karar": "K"}
                for p, s, k in satirlar
            ],
        },
        "npm": {},
    }


def _pip_json(*paketler: tuple[str, str, list], atlanan: tuple[str, ...] = ()) -> dict:
    deps = []
    for ad, surum, acik in paketler:
        vulns = [{"id": a, "aliases": []} if isinstance(a, str) else {"id": a[0], "aliases": list(a[1:])} for a in acik]
        deps.append({"name": ad, "version": surum, "vulns": vulns or None})
    for ad in atlanan:
        deps.append({"name": ad, "skip_reason": "Dependency not found on PyPI and could not be audited"})
    return {"dependencies": deps, "fixes": []}


def _yaz(tmp_path: Path, ad: str, veri) -> Path:
    yol = tmp_path / ad
    yol.write_text(veri if isinstance(veri, str) else json.dumps(veri), encoding="utf-8")
    return yol


def _kos(tmp_path, borc: dict, *jsonlar: Path) -> int:
    b = _yaz(tmp_path, "borc.json", borc)
    return au.main(["--borc", str(b), "pip", *map(str, jsonlar)])


# ── karar ────────────────────────────────────────────────────────────────────


def test_KRITIK_borcla_BIREBIR_ayni_olcum_YESIL(tmp_path, capsys):
    borc = _borc(("onnx", "1.15.0", ["PYSEC-1", "PYSEC-2"]), ("pyjwt", "2.15.0", ["PYSEC-9"]))
    sevk = _yaz(
        tmp_path, "sevk.json", _pip_json(("onnx", "1.15.0", ["PYSEC-1", "PYSEC-2"]), ("pyjwt", "2.15.0", ["PYSEC-9"]))
    )
    test = _yaz(
        tmp_path, "test.json", _pip_json(("pyjwt", "2.15.0", ["PYSEC-9"]), ("temiz", "1.0", []), atlanan=("torch",))
    )
    assert _kos(tmp_path, borc, sevk, test) == 0
    out = capsys.readouterr().out
    assert "3 açık (2 paket)" in out and "listede olmayan 0" in out and "kapanan borç 0" in out, out


def test_KRITIK_listede_OLMAYAN_YENI_acik_KIRMIZI(tmp_path, capsys):
    borc = _borc(("onnx", "1.15.0", ["PYSEC-1"]))
    sevk = _yaz(
        tmp_path, "sevk.json", _pip_json(("onnx", "1.15.0", ["PYSEC-1"]), ("tables", "3.10.1", ["CVE-2026-134019"]))
    )
    assert _kos(tmp_path, borc, sevk) == 1
    out = capsys.readouterr().out
    assert "YENİ GÜVENLİK AÇIĞI" in out and "tables 3.10.1 CVE-2026-134019" in out, out


def test_KRITIK_KAPANMIS_ama_SILINMEMIS_borc_KIRMIZI(tmp_path, capsys):
    """Paket yükseltildi, açık kapandı ama satır listede kaldı → kırmızı (liste yalnız küçülür, sessiz bayat satır yok)."""
    borc = _borc(("onnx", "1.15.0", ["PYSEC-1"]), ("urllib3", "2.6.3", ["PYSEC-2026-141", "PYSEC-2026-142"]))
    sevk = _yaz(tmp_path, "sevk.json", _pip_json(("onnx", "1.15.0", ["PYSEC-1"]), ("urllib3", "2.8.0", [])))
    assert _kos(tmp_path, borc, sevk) == 1
    out = capsys.readouterr().out
    assert "satırı silin" in out and "urllib3 PYSEC-2026-141" in out and "urllib3 PYSEC-2026-142" in out, out
    assert "listede olmayan 0" in out and "kapanan borç 2" in out, out


def test_uygulanamaz_kimligi_de_kapaninca_KIRMIZI_bulununca_KABUL(tmp_path, capsys):
    uyg = [{"paket": "x", "kimlik": "GHSA-uygu-lana-maz1", "gerekce": "platform dışı"}]
    sevk = _yaz(tmp_path, "sevk.json", _pip_json(("x", "1.0", ["GHSA-uygu-lana-maz1"])))
    assert _kos(tmp_path, _borc(uygulanamaz=uyg), sevk) == 0
    bos = _yaz(tmp_path, "bos.json", _pip_json(("x", "1.0", [])))
    assert _kos(tmp_path, _borc(uygulanamaz=uyg), bos) == 1
    assert "x GHSA-uygu-lana-maz1" in capsys.readouterr().out


def test_takma_ad_ile_kayitli_kimlik_ESLESIR(tmp_path):
    """pip-audit kimliği değişse de (PYSEC ↔ GHSA / CVE) takma adı listedeyse aynı açıktır — iki yönde."""
    borc = _borc(("pyjwt", "2.15.0", ["GHSA-aaaa-bbbb-cccc"]))
    sevk = _yaz(tmp_path, "sevk.json", _pip_json(("pyjwt", "2.15.0", [("PYSEC-2026-1", "GHSA-aaaa-bbbb-cccc")])))
    assert _kos(tmp_path, borc, sevk) == 0
    borc2 = _borc(("pyjwt", "2.15.0", ["PYSEC-2026-1"]))
    assert _kos(tmp_path, borc2, sevk) == 0


def test_surum_farki_UYARI(tmp_path, capsys):
    borc = _borc(("pyjwt", "2.13.0", ["PYSEC-9"]))
    sevk = _yaz(tmp_path, "sevk.json", _pip_json(("pyjwt", "2.15.0", ["PYSEC-9"])))
    assert _kos(tmp_path, borc, sevk) == 0
    assert "::warning::" in capsys.readouterr().out


@pytest.mark.parametrize(
    "icerik",
    ["{bozuk", "[]", json.dumps({"fixes": []}), json.dumps({"dependencies": []}), json.dumps({"dependencies": "x"})],
    ids=["bozuk", "liste", "anahtar-yok", "bos", "tur"],
)
def test_KRITIK_KOR_girdi_KIRMIZI(tmp_path, capsys, icerik):
    """pip-audit çöküp JSON yazmadıysa ya da çıktı boş / bozuksa denetim KÖR — yeşil SAYILMAZ (çıkış 2)."""
    j = _yaz(tmp_path, "sevk.json", icerik)
    assert _kos(tmp_path, _borc(), j) == 2
    assert "KÖR" in capsys.readouterr().out


def test_KRITIK_eksik_dosya_KOR_KIRMIZI(tmp_path):
    assert _kos(tmp_path, _borc(), tmp_path / "yok.json") == 2


# ── çevrimdışı tutarlılık: borç ↔ kilit ─────────────────────────────────────


def _kilit(yol: Path) -> dict[str, str]:
    sonuc = {}
    for satir in yol.read_text(encoding="utf-8").splitlines():
        m = re.match(r"^([A-Za-z0-9][A-Za-z0-9._-]*)==([^\s#;]+)", satir)
        if m:
            sonuc[re.sub(r"[-_.]+", "-", m.group(1)).lower()] = m.group(2)
    return sonuc


def test_KRITIK_borctaki_her_paket_SEVK_KILIDINDE_ayni_surumle():
    """Yükseltilen paketin satırı eski sürümle, çıkarılan paketin satırı (ör. Y358 `tables`) listede BAYAT kalamaz."""
    sevk = _kilit(KOK / "tools" / "build" / "myenv-requirements.txt")
    test = _kilit(KOK / "tools/python/pins/requirements-test.txt")
    for k in au.borc_oku()["pip"]["bilinen_borc"]:
        ad = re.sub(r"[-_.]+", "-", k["paket"]).lower()
        assert sevk.get(ad) == k["surum"], f"borç {k['paket']} {k['surum']} ≠ sevk kilidi {sevk.get(ad)}"
        if "test_bagimliliklari" in k["kaynak"]:
            assert test.get(ad) == k["surum"], f"borç {k['paket']} test kaynağı ama requirements-test {test.get(ad)}"


def test_kilit_okuyucu_ad_ve_surum():
    sevk = _kilit(KOK / "tools" / "build" / "myenv-requirements.txt")
    assert sevk.get("pyjwt") and sevk.get("typing-extensions"), "kilit okuyucusu ad normalleştirmesini kaçırıyor"


# ── iş akışı: security.yml bu kipi kullanır, çıkış kodu YUTULMAZ ─────────────


def _pip_audit_run() -> str:
    is_ = yaml.safe_load((KOK / ".github" / "workflows" / "security.yml").read_text(encoding="utf-8"))["jobs"][
        "pip-audit"
    ]
    assert not is_.get("continue-on-error")
    adimlar = is_["steps"]
    assert not any(a.get("continue-on-error") for a in adimlar)
    return "\n".join(str(a.get("run", "")) for a in adimlar)


def test_KRITIK_security_yml_CIRCIR_kipini_kullanir_kod_YUTULMAZ():
    run = _pip_audit_run()
    assert "|| true" not in run and "pip-yoksay" not in run, "pip-audit yine yalnız yoksayıyor / kod yutuluyor"
    ciktilar = []
    for kaynak in ("tools/build/myenv-requirements.txt", "tools/python/pins/requirements-test.txt"):
        m = re.search(
            rf'rc=0; pip-audit -r {re.escape(kaynak)} --no-deps --disable-pip --desc -f json -o ("\$RUNNER_TEMP/[\w.-]+") \|\| rc=\$\?\n'
            r'\s*\[ "\$rc" -le 1 \] \|\| \{ echo "::error::[^"]+"; exit "\$rc"; \}',
            run,
        )
        assert m, f"{kaynak}: JSON çıktılı pip-audit + çıkış kodu denetimi yok"
        ciktilar.append(m.group(1))
    karar = [s.strip() for s in run.splitlines() if "tools/ci/ci_audit.py pip" in s]
    assert karar == [f"python tools/ci/ci_audit.py pip {ciktilar[0]} {ciktilar[1]}"], karar
    assert run.strip().splitlines()[-1].strip() == karar[0], "karar adımından sonra çıkış kodunu ezen satır var"
    assert "set -uo pipefail" in run
