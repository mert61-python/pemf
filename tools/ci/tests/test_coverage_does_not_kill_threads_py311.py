# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""#TS (01-01) — kapsam ölçümü açıkken aynı anda açılan iş parçacıklarının HEPSİ çalışır (Python 3.11).

ÖLÇÜLEN KUSUR: 2.4.5 adayının GitHub koşusunda eşzamanlı iki AI Pro başlatmasından biri hiç çalışmadı; test `KeyError` ile düştü, ürün
doğruydu. Neden `pemf_testkit.coverage_trace_repair`'de. Çocuk süreç yarışı kesinleştirir: denetim kancası, izleyici kurulurken uyur."""

from __future__ import annotations

import json
import re
import sys

import pytest

from pemf_testkit import cocuk_yollari
from pemf_testkit.script_subprocess import kostur, yalitik_ortam

_HATA = "Cannot install a trace function"
_URUN = """
def is_yap(kosan, no):
    sonuc = no + 1
    kosan.append(sonuc)
"""
_KOS = """
import json, sys, threading, time
sys.path[:0] = {yollar!r}
sys.addaudithook(lambda ad, a: time.sleep(0.001) if ad == "sys.settrace" else None)
import coverage
c = coverage.Coverage(data_file=None, include=["*zz_urun*"], config_file=False, concurrency=["thread"])
c.start()
if {onar!r}:
    from pemf_testkit import coverage_trace_repair
    coverage_trace_repair.kur()
    ilk = sys.settrace
    coverage_trace_repair.kur()
    assert sys.settrace is ilk, "ikinci kurulum sarmayı katladı"
import zz_urun
kosan = []
for tur in range(25):
    isler = [threading.Thread(target=zz_urun.is_yap, args=(kosan, tur)) for _ in range(8)]
    [i.start() for i in isler]
    [i.join() for i in isler]
c.stop()
d = c.get_data()
print("SONUC=" + json.dumps({{"kosan": len(kosan), "satir": sorted(d.lines(next(iter(d.measured_files()))))}}))
"""


def _olc(tmp_path, onar: bool) -> tuple[dict, str]:
    (tmp_path / "zz_urun.py").write_text(_URUN, encoding="utf-8")
    betik = tmp_path / "olc.py"
    betik.write_text(_KOS.format(yollar=[str(tmp_path), *cocuk_yollari()], onar=onar), encoding="utf-8")
    r = kostur([str(betik)], cwd=tmp_path, env=yalitik_ortam(tmp_path / "ev"), sure=120)
    cikti = re.findall(r"^SONUC=(.*)$", r.stdout, re.M)
    assert cikti, f"ölçüm süreci sonuç vermedi (rc={r.returncode}): {r.stderr[-1200:]}"
    return json.loads(cikti[-1]), r.stderr


def test_ayni_anda_acilan_is_parcaciklarinin_HEPSI_calisir_ve_olculur(tmp_path):
    sonuc, hata = _olc(tmp_path, onar=True)
    assert sonuc["kosan"] == 200, f"{200 - sonuc['kosan']} iş parçacığı hiç çalışmadı"
    assert {3, 4} <= set(sonuc["satir"]), sonuc
    assert _HATA not in hata, "iş parçacığı çalıştı ama izleyicisi kurulamadı: satırları ölçülmez"


@pytest.mark.skipif(sys.version_info[:2] != (3, 11), reason="kusur yalnız 3.11'de")
def test_KARSIT_KANIT_onarimsiz_3_11_is_parcacigi_KAYBEDER(tmp_path):
    """Bu kırmızı olursa Python kusuru gidermiştir → `coverage_trace_repair._kurulumu_sirala` ve bu dosya SİLİNİR."""
    sonuc, hata = _olc(tmp_path, onar=False)
    assert sonuc["kosan"] < 200 and _HATA in hata, f"kusur artık yok — onarım gereksiz, silin: {sonuc}"


def test_eklenti_onarimi_KURAR():
    assert getattr(sys.settrace, "_kapsam_onarimi", False) is (sys.version_info[:2] == (3, 11))
