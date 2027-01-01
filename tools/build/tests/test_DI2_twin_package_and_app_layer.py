# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""DI2 (istem 98 · Y436) — dijital ikiz paketinin ürüne girişi.

SÖZLEŞME:
  * `tools/build/twin_package_check.denetle(dist)`: index.html + `ikiz-paketi.json` (zorunlu alanlar) · bildirim klasörle BİREBİR (eksik /
    fazla / özet) · ≤ 20 MB · HTML'de satır içi `<script>` yok, dış adres yok, kök-mutlak yol yok → sorun listesi; spec sorun varsa DURUR.
  * Spec ikizi YALNIZ `frontend/digital-twin/dist/index.html` varsa ve denetimden geçerse tablodaki APP hedefine (`IKIZ_DIST`) gömer; DEMA'nın DEPS yolu
    DEĞİŞMEZ. `_internal/ikiz` APP sınırında (Python + Rust tatbikat kopyası). Öğrencinin V0.8'i / herhangi bir `dist` depoda YOK.
"""

from __future__ import annotations

import importlib.util
import json
import os
import subprocess

import pytest

from pemf_testkit import kok

KOK = str(kok())


def _yukle(ad: str, yol: str):
    tanim = importlib.util.spec_from_file_location(ad, os.path.join(KOK, *yol.split("/")))
    m = importlib.util.module_from_spec(tanim)
    tanim.loader.exec_module(m)
    return m


@pytest.fixture
def pd():
    return _yukle("_di2_ikiz_paketi_denetimi", "tools/build/twin_package_check.py")


@pytest.fixture
def dist(tmp_path, pd):
    d = tmp_path / "dist"
    (d / "assets").mkdir(parents=True)
    (d / "index.html").write_text(
        '<!doctype html><html><head><link rel="stylesheet" href="./assets/a.css">'
        '<script type="module" crossorigin src="./assets/a.js"></script></head><body><a href="#x">x</a></body></html>',
        encoding="utf-8",
    )
    (d / "assets" / "a.js").write_text("console.log('http://www.w3.org/2000/svg')", encoding="utf-8")
    (d / "assets" / "a.css").write_text("body{}", encoding="utf-8")
    (d / "model.glb").write_bytes(b"\x00" * 128)
    pd.bildirim_yaz(str(d), "v2.0.0", "https://ornek/depo", "a" * 40, "2026-12-31", ["three (MIT)"])
    return d


def test_KRITIK_DI2_gecerli_paket_GECER_bildirim_BIREBIR(pd, dist):
    assert pd.denetle(str(dist)) == []
    bil = json.loads((dist / "ikiz-paketi.json").read_text(encoding="utf-8"))
    assert sorted(bil["dosyalar"]) == ["assets/a.css", "assets/a.js", "index.html", "model.glb"]
    assert bil["surum"] == "v2.0.0" and bil["lisanslar"] == ["three (MIT)"]
    assert pd.main([str(dist)]) == 0 and pd.main([]) == 2


def test_KRITIK_DI2_bildirim_FARKI_ve_BOZUK_bildirim_REDDEDILIR(pd, dist):
    (dist / "assets" / "a.js").write_text("console.log(2)", encoding="utf-8")
    (dist / "fazla.txt").write_text("x", encoding="utf-8")
    bil = json.loads((dist / "ikiz-paketi.json").read_text(encoding="utf-8"))
    bil["dosyalar"]["yok.bin"] = "0" * 64
    (dist / "ikiz-paketi.json").write_text(json.dumps(bil), encoding="utf-8")
    assert pd.denetle(str(dist)) == [
        "bildirimde olmayan dosya: fazla.txt",
        "bildirimdeki dosya yok: yok.bin",
        "özet tutmuyor: assets/a.js",
    ]
    assert pd.main([str(dist)]) == 1
    (dist / "ikiz-paketi.json").write_text('{"surum": "x"}', encoding="utf-8")
    assert pd.denetle(str(dist))[0].startswith("ikiz-paketi.json eksik alan")
    (dist / "ikiz-paketi.json").write_text(
        '{"surum": 1, "kaynakDepo": 1, "kaynakCommit": 1, "tarih": 1, "lisanslar": 1, "dosyalar": []}', encoding="utf-8"
    )
    assert pd.denetle(str(dist))[0].startswith("ikiz-paketi.json eksik alan")
    (dist / "ikiz-paketi.json").write_text("{bozuk", encoding="utf-8")
    assert pd.denetle(str(dist))[0].startswith("ikiz-paketi.json okunamadı")
    (dist / "index.html").unlink()
    assert pd.denetle(str(dist)) == ["index.html yok"]


def test_KRITIK_DI2_satir_ici_betik_DIS_adres_KOK_mutlak_yol_ve_BOYUT(pd, dist, monkeypatch):
    sorun = pd.html_sorunlari(
        "index.html",
        '<script>alert(1)</script><SCRIPT type="module" SRC="./a.js"></SCRIPT><script src="https://cdn.ornek/three.js"></script>'
        '<img src=//ornek/x.png><link href="/assets/b.css"><a href="http://ornek">x</a><img src="data:image/png;base64,AA">',
    )
    assert sorun == [
        "index.html: satır içi <script> (CSP çalıştırmaz — betiği dosyaya taşıyın)",
        "index.html: dış adres https://cdn.ornek/three.js (internetsiz çalışmalı)",
        "index.html: dış adres //ornek/x.png (internetsiz çalışmalı)",
        'index.html: kök-mutlak yol /assets/b.css (göreli olmalı — Vite `base: "./"`)',
        "index.html: dış adres http://ornek (internetsiz çalışmalı)",
    ]
    (dist / "alt.htm").write_text("<script>x()</script>", encoding="utf-8")
    pd.bildirim_yaz(str(dist), "v", "d", "c", "t", [])
    assert pd.denetle(str(dist)) == ["alt.htm: satır içi <script> (CSP çalıştırmaz — betiği dosyaya taşıyın)"]
    monkeypatch.setattr(pd, "AZAMI_BAYT", 100)
    assert any(s.startswith("toplam ") and s.endswith("> 100") for s in pd.denetle(str(dist)))


def test_KRITIK_DI2_spec_ikizi_YALNIZ_denetimden_gecerse_APP_hedefine_gomer():
    spec = open(os.path.join(KOK, "tools", "build", "PEMF_Backend_onedir.spec"), encoding="utf-8").read()
    blok = spec[spec.index("ikiz_dir = os.path.join(project_path, 'frontend', 'digital-twin', 'dist')") :]
    blok = blok[: blok.index("datas.append((ikiz_dir, _ps.hedef(_ps.PY.IKIZ_DIST)))") + 60]
    assert "if os.path.isfile(os.path.join(ikiz_dir, 'index.html')):" in blok
    assert "from tools.build.twin_package_check import denetle as _ikiz_denetle" in blok
    assert blok.index("raise SystemExit(") < blok.index("datas.append((ikiz_dir")
    assert "datas.append((sim_dir, _ps.hedef(_ps.PY.DEMA_DIST)))" in spec


def test_KRITIK_DI2_tablo_IKIZ_ve_DEMA_APP_sinirinda():
    py = _yukle("_di2_paket_yollari", "backend/server/src/pemf_backend/common/package_paths.py")
    assert py.IKIZ_DIST == "ikiz/dist" and py.DEMA_DIST == "dema-simulator/dist"

    from pemf_testkit.shared.C0_app_roots_next_root_Y1 import _app_roots

    kokler = _app_roots()
    assert "PEMF_Backend/_internal/ikiz" in kokler
    # DEPS'te kalsaydı simülatördeki her düzeltme sahada ~1,49 GB indirtirdi
    assert "PEMF_Backend/_internal/" + py.DEMA_DIST.split("/")[0] in kokler
    rs = open(os.path.join(KOK, "launcher", "core", "tests", "upgrade_drill.rs"), encoding="utf-8").read()
    assert '"PEMF_Backend/_internal/ikiz",' in rs


def test_KRITIK_DI2_teslim_edilen_ikiz_derlemesi_IZLENIR_diger_dist_ciktilari_YUTULUR():
    # `-z` + bayt (Windows metin kipi `\r` ekler → hiçbir yol eşleşmez; C0 gitignore kapısındaki ders). Ölçü çalışma ağacının .gitignore'u.
    yollar = [
        "frontend/digital-twin/dist/index.html",
        "frontend/digital-twin/dist/assets/a.js",
        "frontend/ui/dist/index.html",
        "frontend/web/dist/index.html",
        "frontend/dema-simulator/dist/index.html",
        "dist/x.js",
    ]
    r = subprocess.run(
        ["git", "-C", KOK, "check-ignore", "--no-index", "--stdin", "-z"],
        input=b"".join(y.encode("utf-8") + b"\0" for y in yollar),
        capture_output=True,
        timeout=120,
    )
    assert r.returncode in (0, 1), r.stderr.decode("utf-8", "replace")
    yutulan = {s for s in r.stdout.decode("utf-8").split("\0") if s}
    assert yutulan == set(yollar[2:]), yutulan


def test_KRITIK_DI2_depoda_IKIZ_DERLEMESI_yok():
    izlenen = subprocess.run(
        ["git", "-C", KOK, "ls-files", "frontend/digital-twin"],
        capture_output=True,
        text=True,
        check=True,
        encoding="utf-8",
        errors="replace",
    ).stdout.split()
    assert (
        sorted(izlenen) == ["frontend/digital-twin/README.md", "frontend/digital-twin/twin-pack.example.json"]
        or izlenen == []
    )
    assert not os.path.exists(os.path.join(KOK, "frontend", "digital-twin", "dist", "index.html")), (
        "V0.8 / ikiz derlemesi ürün dalına KONMAZ (S-DI.2)"
    )
