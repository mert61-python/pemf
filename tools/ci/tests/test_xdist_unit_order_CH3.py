# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""CH3 (istem 99 · Y438) — Y312 zamanlayıcısı birimleri süre tablosuna göre AZALAN verir (parça içi LPT; birimler aynı).

ÖLÇÜLEN: xdist 3.8 `loadscope` birimleri TEST SAYISINA göre dizer → 3–4 testlik 180–265 sn'lik dosyalar sona kalıp tek işçide kuyruk
yapıyordu (koşu 47605079598 parça 5: işçiler 808 / 713 sn; benzetim aynı koşuda en yüklü işçi 769 → 696 sn).
SÖZLEŞME: ilk atamadan önce iş kuyruğu `tools/ci/ci_part_times.json`'a göre azalan; eşitlikte xdist'in sırası (kararlı); tablo
okunamazsa sıra DEĞİŞMEZ (koşu düşmez); birim (dosya / `@grup` / gerçek model) ve düğüm kimliği aynı; sıralama bir kez.
"""

from __future__ import annotations

import json
from collections import OrderedDict

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import xdist_group


class _Config:
    def getvalue(self, ad):
        return {"dist": "loadgroup", "tx": ["2*popen"]}[ad]


class _Dugum:
    """Sahte işçi (xdist `WorkerController` yerine; sözlük anahtarı olur)."""

    shutting_down = False

    def __init__(self) -> None:
        self.gonderilen: list = []

    def send_runtest_some(self, indeksler) -> None:
        self.gonderilen.append(indeksler)


def _zamanlayici(workqueue: OrderedDict):
    capraz.paket_yoksa_atla("xdist", sebep="pytest-xdist (tools/python/pins/requirements-test.txt) — paralel Y30")
    z = xdist_group.zamanlayici(_Config(), None)
    dugum = _Dugum()
    z.workqueue = workqueue
    z.registered_collections[dugum] = [n for birim in workqueue.values() for n in birim]
    return z, dugum


def _kuyruk() -> OrderedDict:
    # xdist'in kendi sırası (test SAYISINA göre azalan): a (3 test) · seri grubu (2) · b (1) · d (1)
    return OrderedDict(
        [
            ("tests/test_a.py", {f"tests/test_a.py::t{i}": False for i in range(3)}),
            ("seri", {"tests/test_c.py::t@seri": False, "tests/test_a2.py::t@seri": False}),
            ("tests/test_b.py", {"tests/test_b.py::t": False}),
            ("tests/test_d.py", {"tests/test_d.py::t[x@y]": False}),
        ]
    )


def test_KRITIK_birimler_SURE_TABLOSUNA_gore_AZALAN_ve_bir_kez(monkeypatch):
    sureler = {"tests/test_a.py": 2.0, "tests/test_b.py": 50.0, "tests/test_c.py": 7.0, "tests/test_a2.py": 4.0}
    cagri = []
    monkeypatch.setattr(xdist_group, "sure_tablosu", lambda: cagri.append(1) or sureler)
    z, dugum = _zamanlayici(_kuyruk())
    for _ in range(4):
        z._assign_work_unit(dugum)
    # b 50 · seri 7 + 4 = 11 · a 2 · d (tabloda yok) 1,0
    assert list(z.assigned_work[dugum]) == ["tests/test_b.py", "seri", "tests/test_a.py", "tests/test_d.py"]
    assert len(cagri) == 1, "sıralama her atamada yeniden yapılıyor"
    assert not z.workqueue


def test_KRITIK_esitlikte_xdist_SIRASI_tablo_yoksa_sira_DEGISMEZ(monkeypatch):
    monkeypatch.setattr(xdist_group, "sure_tablosu", lambda: {})
    z, dugum = _zamanlayici(_kuyruk())
    beklenen = list(z.workqueue)
    for _ in range(4):
        z._assign_work_unit(dugum)
    assert list(z.assigned_work[dugum]) == beklenen


def test_KRITIK_sure_tablosu_PARCALAYICIYLA_ortak_ve_bozuksa_BOS(tmp_path):
    import importlib.util

    spec = importlib.util.spec_from_file_location("ci_parca_ch3_sira", xdist_group.SURE_TABLOSU.with_name("ci_part.py"))
    cp = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(cp)
    assert xdist_group.SURE_TABLOSU == cp.SURELER and xdist_group.VARSAYILAN_SN == cp.VARSAYILAN_SN
    assert xdist_group.sure_tablosu() == cp.sureler_oku() and len(xdist_group.sure_tablosu()) >= 1000
    for icerik in ("{bozuk", json.dumps({"x": 1}), json.dumps({"dosyalar": {"a": "sayi-degil"}}), json.dumps([1])):
        yol = tmp_path / "s.json"
        yol.write_text(icerik, encoding="utf-8")
        assert xdist_group.sure_tablosu(yol) == {}
    assert xdist_group.sure_tablosu(tmp_path / "yok.json") == {}


@pytest.mark.parametrize("kuyruk", [_kuyruk()])
def test_KARSIT_birimler_ve_dugumler_AYNI(kuyruk, monkeypatch):
    monkeypatch.setattr(xdist_group, "sure_tablosu", lambda: {"tests/test_d.py": 99.0})
    once = {b: dict(d) for b, d in kuyruk.items()}
    z, dugum = _zamanlayici(kuyruk)
    for _ in range(4):
        z._assign_work_unit(dugum)
    assert {b: dict(d) for b, d in z.assigned_work[dugum].items()} == once
    assert list(z.assigned_work[dugum])[0] == "tests/test_d.py"
