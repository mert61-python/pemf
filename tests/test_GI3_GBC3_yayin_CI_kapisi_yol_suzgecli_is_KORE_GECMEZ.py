# -*- coding: utf-8 -*-
"""GI3 · GB-C3 = GI2-C.5 (YÜKSEK): yayın CI kapısı yol süzgeçli frontend-ci / site-ci'yi KÖRE geçirmez.

Önce: (1) uç commit'te koşmamış yol süzgeçli iş yalnız UYARI veriyordu → arayüzü değiştiren ÖNCEKİ commit'te kırmızı kalan jest / vitest
yayına geçebiliyordu; (2) işlerin OKUDUĞU `tests/kapsam_tabani.json` + `tools/ci/fark_kapsami.py` push süzgecinde yoktu → yalnız onları
değiştiren commit (ör. kapsam tabanı yükseltmesi) jest / vitest eşiğini CI'da hiç ölçtürmüyordu.
Şimdi: uçta koşmayan iş için daldaki SON tamamlanmış koşu sorulur — yok / kırmızı / ondan sonra alanı değişmişse DUR (fail-closed);
yeşil ve alan o koşudan beri aynıysa geçer. Süzgeç ↔ sözleşme `yollar` ↔ işin okuduğu dosyalar kapıyla eşit.
Ağ YOK: gh / git çağrıları sahte (`subprocess.run` en alt katta).
"""

from __future__ import annotations

import importlib.util
import json
import re
import subprocess
from pathlib import Path

import pytest
import yaml

KOK = Path(__file__).resolve().parents[1]
W = KOK / ".github" / "workflows"
_spec = importlib.util.spec_from_file_location("ci_durum_gi3_gbc3", KOK / "tools" / "ci" / "ci_durum.py")
cd = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(cd)
SOZ = cd.sozlesme_oku()
GECE = {"conclusion": "success", "html_url": "g", "created_at": "t"}
KOSULLU = [g["ad"] for g in SOZ["kosulluysa_gerekli"]]


#: CH2 · S-CH1.1 (R241 birleşimi): tam kip işaretine tabi işlerin yeşili yalnız `ci-kip-tam` eserli koşudan sayılır — GI3 senaryoları
#: TAM koşu üstünde kurulur (eser `degerlendir`e doğrudan, `main`de ise check-run'ın koşusundan sahte `artifacts` yanıtıyla gelir).
TAM_ISLER = cd.tam_kip_isleri(SOZ)
TAM_ESER = SOZ["tam_kip_isareti"]["eser"]


def _gerekli_yesil(eserli: bool = True) -> list[dict]:
    return [
        {"id": 10 + i, "name": g["ad"], "status": "completed", "conclusion": "success", "html_url": f"u{i}"}
        | ({"details_url": "https://github.com/x/y/actions/runs/777/job/1"} if g["ad"] in TAM_ISLER else {})
        | ({"eserler": [TAM_ESER]} if eserli and g["ad"] in TAM_ISLER else {})
        for i, g in enumerate(SOZ["gerekli_isler"])
    ]


def _onceki(sonuc="success", degisti=False):
    return {ad: {"conclusion": sonuc, "html_url": "r", "head_sha": "e" * 40, "alan_degisti": degisti} for ad in KOSULLU}


def test_KRITIK_uc_committe_KOSMAYAN_yol_suzgecli_is_bilgisizken_yayini_DURDURUR():
    dur, uyari, _ = cd.degerlendir(SOZ, _gerekli_yesil(), GECE)
    assert all(any(ad in d for d in dur) for ad in KOSULLU), f"yalnız uyardı, durmadı: dur={dur} uyari={uyari}"


@pytest.mark.parametrize(
    "onceki,durmali",
    [
        ({}, True),  # dalda tamamlanmış koşu yok
        (_onceki("failure"), True),  # alanı aynı olan son koşu KIRMIZI (bulgunun senaryosu)
        (_onceki("cancelled"), True),
        (_onceki("success", degisti=True), True),  # son yeşilden SONRA alan değişti, yeni koşu bitmedi
        (_onceki("success"), False),  # son koşu yeşil + alan o günden beri aynı → geçer
    ],
)
def test_KRITIK_ucta_kosmayan_is_icin_SON_KOSU_karari(onceki, durmali):
    dur, _, yesil = cd.degerlendir(SOZ, _gerekli_yesil(), GECE, onceki)
    for ad in KOSULLU:
        assert any(ad in d for d in dur) is durmali, (ad, dur)
        assert any(ad in y for y in yesil) is (not durmali), (ad, yesil)


def test_KARSIT_ucta_KOSTUYSA_son_kosu_sorulmaz():
    ek = [
        {"id": 90 + i, "name": ad, "status": "completed", "conclusion": "success", "html_url": "x"}
        for i, ad in enumerate(KOSULLU)
    ]
    dur, _, yesil = cd.degerlendir(SOZ, _gerekli_yesil() + ek, GECE, {})
    assert not dur and all(ad in yesil for ad in KOSULLU)


def _sahte_run(gh_cikti: dict, git_dosyalar: str, cagri: list):
    def run(args, **k):
        cagri.append(list(args))
        if args[0] == "git":
            return subprocess.CompletedProcess(args, 0, git_dosyalar, "")
        if "check-runs" in " ".join(args):
            return subprocess.CompletedProcess(
                args, 0, "\n".join(json.dumps(x) for x in _gerekli_yesil(eserli=False)) + "\n", ""
            )
        if "actions/runs/777/artifacts" in " ".join(args):
            return subprocess.CompletedProcess(args, 0, f"{TAM_ESER}\npytest-junit-windows-latest\n", "")
        anahtar = next((d for d in gh_cikti if f"/workflows/{d}/" in " ".join(args)), None)
        return subprocess.CompletedProcess(args, 0, json.dumps(gh_cikti[anahtar]) if anahtar else "null", "")

    return run


def _gh_ciktisi(sonuc="success"):
    c = {"conclusion": sonuc, "html_url": "r", "head_sha": "f" * 40, "created_at": "t"}
    return {"gece.yml": GECE, **{g["dosya"]: c for g in SOZ["kosulluysa_gerekli"]}}


def test_KRITIK_main_DALDAKI_son_kosuyu_sorar_alan_FARKINI_git_ile_olcer(monkeypatch, capsys):
    cagri: list = []
    monkeypatch.setattr(cd.shutil, "which", lambda ad: "gh")
    monkeypatch.setattr(cd.subprocess, "run", _sahte_run(_gh_ciktisi("success"), "", cagri))
    assert cd.main(["--sha", "c" * 40, "--dal", "yayin/1.9.54"]) == 0, capsys.readouterr().out
    gh = [" ".join(a) for a in cagri if a[0] != "git"]
    for g in SOZ["kosulluysa_gerekli"]:
        assert any(
            f"actions/workflows/{g['dosya']}/runs?branch=yayin%2F1.9.54&per_page=1&status=completed" in s for s in gh
        ), gh
    git = [a for a in cagri if a[0] == "git"]
    assert git and all(a[1:4] == ["diff", "--name-only", "f" * 40] and a[4] == "c" * 40 for a in git), git
    assert all(":(glob)frontend/" in " ".join(a) for a in git), git

    # alan son koşudan SONRA değişti → DUR
    monkeypatch.setattr(cd.subprocess, "run", _sahte_run(_gh_ciktisi("success"), "frontend/ui/x.ts\n", []))
    assert cd.main(["--sha", "c" * 40, "--dal", "yayin/1.9.54"]) == 1
    # son koşu kırmızı → DUR
    monkeypatch.setattr(cd.subprocess, "run", _sahte_run(_gh_ciktisi("failure"), "", []))
    assert cd.main(["--sha", "c" * 40, "--dal", "yayin/1.9.54"]) == 1
    # dalda hiç tamamlanmış koşu yok (gh `null`) → git sorulmaz, DUR
    yok: list = []
    monkeypatch.setattr(cd.subprocess, "run", _sahte_run({"gece.yml": GECE}, "", yok))
    assert cd.main(["--sha", "c" * 40, "--dal", "yayin/1.9.54"]) == 1
    assert not [a for a in yok if a[0] == "git"], yok
    assert "YAYIN DURDU" in capsys.readouterr().out


def test_KRITIK_main_dal_YOKSA_dal_suzgecsiz_sorar_git_HATASI_fail_closed(monkeypatch, capsys):
    cagri: list = []
    monkeypatch.setattr(cd.shutil, "which", lambda ad: "gh")
    monkeypatch.setattr(cd, "_git", lambda *a: "HEAD")  # ayrık HEAD
    monkeypatch.setattr(cd.subprocess, "run", _sahte_run(_gh_ciktisi("success"), "", cagri))
    assert cd.main(["--sha", "c" * 40]) == 0
    assert any("/runs?per_page=1&status=completed" in " ".join(a) for a in cagri if a[0] != "git")

    def git_bozuk(args, **k):
        if args[0] == "git":
            return subprocess.CompletedProcess(args, 128, "", "fatal: bad object")
        return _sahte_run(_gh_ciktisi("success"), "", [])(args, **k)

    monkeypatch.setattr(cd.subprocess, "run", git_bozuk)
    assert cd.main(["--sha", "c" * 40, "--dal", "d"]) == 2
    assert "OKUNAMADI" in capsys.readouterr().out


def test_KRITIK_main_test_kipinde_onceki_json_yoksa_AGA_CIKMADAN_durur(monkeypatch, tmp_path):
    monkeypatch.setattr(cd.shutil, "which", lambda ad: pytest.fail("test kipinde gh çağrıldı"))
    c = tmp_path / "c.json"
    c.write_text(json.dumps(_gerekli_yesil()), encoding="utf-8")
    g = tmp_path / "g.json"
    g.write_text(json.dumps(GECE), encoding="utf-8")
    assert cd.main(["--sha", "a" * 40, "--checks-json", str(c), "--gece-json", str(g)]) == 1
    o = tmp_path / "o.json"
    o.write_text(json.dumps(_onceki("success")), encoding="utf-8")
    assert cd.main(["--sha", "a" * 40, "--checks-json", str(c), "--gece-json", str(g), "--onceki-json", str(o)]) == 0


# ── süzgeç ↔ sözleşme ↔ işin okuduğu dosyalar ────────────────────────────────


def _akis(dosya: str) -> dict:
    return yaml.safe_load((W / dosya).read_text(encoding="utf-8"))


def _tetik(d: dict) -> dict:
    return d.get("on") or d.get(True)  # PyYAML "on" anahtarını True okur


@pytest.mark.parametrize("g", SOZ["kosulluysa_gerekli"], ids=lambda g: g.get("dosya", g["ad"]))
def test_KRITIK_sozlesme_yollari_ile_IS_AKISI_suzgeci_AYNI(g):
    t = _tetik(_akis(g["dosya"]))
    assert t["push"]["paths"] == g["yollar"] == t["pull_request"]["paths"], (t["push"]["paths"], g["yollar"])
    assert "workflow_dispatch" in t, "uçta elle koşturma yolu (DUR iletisi bunu söylüyor) yok"


@pytest.mark.parametrize("g", SOZ["kosulluysa_gerekli"], ids=lambda g: g.get("dosya", g["ad"]))
def test_KRITIK_isin_OKUDUGU_depo_dosyalari_suzgecte(g):
    """İşin `run:` adımlarında koşturduğu `tools/` / `tests/` dosyaları + uygulama yapılandırmasının `../../` ile okuduğu depo dosyaları."""
    d = _akis(g["dosya"])
    okunan: set[str] = set()
    for is_ in d["jobs"].values():
        for adim in is_.get("steps", []):
            okunan |= set(re.findall(r"\b((?:tools|tests)/[\w./-]+\.(?:py|json))", str(adim.get("run", ""))))
    uygulama = {"frontend.yml": "frontend/ui/jest.config.js", "site.yml": "frontend/web/vite.config.ts"}[g["dosya"]]
    okunan |= set(
        re.findall(r"\.\./\.\./((?:tools|tests)/[\w./-]+\.(?:py|json))", (KOK / uygulama).read_text(encoding="utf-8"))
    )
    assert {"tests/kapsam_tabani.json", "tools/ci/fark_kapsami.py"} <= okunan, okunan  # sonda geçerli
    suzgec = g["yollar"]
    eksik = {
        f for f in okunan if f not in suzgec and not any(s.endswith("/**") and f.startswith(s[:-2]) for s in suzgec)
    }
    assert not eksik, (
        f"{g['dosya']}: işin okuduğu dosya push süzgecinde YOK → yalnız onu değiştiren commit işi tetiklemez: {eksik}"
    )
