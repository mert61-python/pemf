# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""DY (28-12) — kapsam ölçümü `await request.json()`'dan sonraki satırları GÖRÜR (Python 3.11).

ÖLÇÜLEN KUSUR: 3.11'de tam süit 17 949 / 0 iken kapsam kapısı 33 satırı "koşmadı" saydı (`kapanis_durdur`, `estop_mandalini_sifirla` …).
Testleri vardı ve geçiyordu; iç içe ara katmanların iptali coverage'ın çağrı defterini kaydırıyordu (`pemf_testkit.coverage_trace_repair`).
Ölçüm ayrı süreçte: bu süitin kendi kapsam izleyicisi sonucu etkilemesin."""

from __future__ import annotations

import json
import sys

import pytest

from pemf_testkit import cocuk_yollari, coverage_trace_repair
from pemf_testkit.script_subprocess import kostur, yalitik_ortam

_URUN = '''
from fastapi import FastAPI, Request
app = FastAPI()
@app.post("/dene")
async def dene(request: Request):
    try:
        govde = await request.json()
    except Exception:
        govde = None
    a = 1  # ILK
    b = a + 1
    return {"b": b, "govde": govde}  # SON
def ara():
    @app.middleware("http")
    async def _ara(request, call_next):
        return await call_next(request)
ara()
ara()
'''

_KOS = """
import json, sys
sys.path[:0] = {yollar!r}
import coverage
c = coverage.Coverage(data_file=None, include=["*zz_urun*"], config_file=False, concurrency=["thread"])
c.start()
import zz_urun
if {onar!r}:
    from pemf_testkit import coverage_trace_repair
    coverage_trace_repair.kur()
    coverage_trace_repair.kur()
from fastapi.testclient import TestClient
with TestClient(zz_urun.app) as k:
    yanit = k.post("/dene", json={{"x": 1}}).json()
c.stop()
d = c.get_data()
print("SONUC=" + json.dumps({{"yanit": yanit, "satir": sorted(d.lines(next(iter(d.measured_files()))))}}))
"""


def _olc(tmp_path, onar: bool) -> tuple[dict, set[int]]:
    (tmp_path / "zz_urun.py").write_text(_URUN, encoding="utf-8")
    betik = tmp_path / "olc.py"
    betik.write_text(_KOS.format(yollar=[str(tmp_path), *cocuk_yollari()], onar=onar), encoding="utf-8")
    r = kostur([str(betik)], cwd=tmp_path, env=yalitik_ortam(tmp_path / "ev"), sure=120)
    cikti = [s for s in r.stdout.splitlines() if s.startswith("SONUC=")]
    assert cikti, f"ölçüm süreci sonuç vermedi (rc={r.returncode}): {r.stderr[-1200:]}"
    sonuc = json.loads(cikti[-1][len("SONUC=") :])
    return sonuc["yanit"], set(sonuc["satir"])


def _govde_satirlari() -> set[int]:
    satirlar = _URUN.splitlines()
    ilk, son = (next(i for i, s in enumerate(satirlar, 1) if s.endswith(f"# {ad}")) for ad in ("ILK", "SON"))
    return set(range(ilk, son + 1))


def test_govde_okunduktan_sonraki_satirlar_KAPSAMDA_gorunur(tmp_path):
    yanit, satir = _olc(tmp_path, onar=True)
    assert yanit == {"b": 2, "govde": {"x": 1}}, yanit
    assert _govde_satirlari() <= satir, f"kapsam görmedi: {sorted(_govde_satirlari() - satir)}"


@pytest.mark.skipif(sys.version_info[:2] != (3, 11), reason="kusur yalnız 3.11'de")
def test_KARSIT_KANIT_onarimsiz_3_11_ayni_satirlari_KACIRIR(tmp_path):
    """Bu kırmızı olursa coverage / Python kusuru gidermiştir → `coverage_trace_repair.py`, eklentideki çağrısı ve bu dosya SİLİNİR."""
    yanit, satir = _olc(tmp_path, onar=False)
    assert yanit == {"b": 2, "govde": {"x": 1}}, yanit
    assert _govde_satirlari().isdisjoint(satir), "kusur artık yok — onarım gereksiz, silin"


def test_eklenti_onarimi_KURAR_ve_izleme_kapaliyken_ek_tur_YOK(monkeypatch):
    """Süitte onarım kurulu (3.11); izleme kapalıyken döngüye ek tur bırakılmaz (davranış aynı kalır)."""
    import asyncio

    from starlette.requests import Request

    if sys.version_info[:2] != (3, 11):
        assert not hasattr(Request.json, "_kapsam_onarimi")
        return
    assert getattr(Request.json, "_kapsam_onarimi", False), "eklenti onarımı kurmadı"
    onceki = Request.json
    coverage_trace_repair.kur()
    assert Request.json is onceki, "ikinci kurulum sarmayı katladı (her katman bir tur daha bırakır)"
    with monkeypatch.context() as m:
        m.setitem(sys.modules, "starlette.requests", None)
        coverage_trace_repair.kur()  # sunucu paketi olmayan CI işinde eklenti düşmez

    async def al():
        return {"type": "http.request", "body": b'{"x": 1}', "more_body": False}

    turlar: list = []
    asil_uyku = asyncio.sleep

    async def uyku(sure, *a):
        turlar.append(sure)
        return await asil_uyku(sure, *a)

    monkeypatch.setattr(asyncio, "sleep", uyku)
    for izleyici, beklenen in ((None, []), (lambda *a: None, [0])):
        turlar.clear()
        monkeypatch.setattr(sys, "gettrace", lambda izleyici=izleyici: izleyici)
        assert asyncio.run(Request({"type": "http", "headers": []}, al).json()) == {"x": 1}
        assert turlar == beklenen, (izleyici, turlar)
