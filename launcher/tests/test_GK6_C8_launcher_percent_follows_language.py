# -*- coding: utf-8 -*-
"""GK6 YENİ-C8: başlatıcının ilerleme yüzdesi ekran dilinin yazımıyla: Türkçe «%30», İngilizce «30%».

ARIZA: yüzde dört yerde `"%" + …` diye elle yazılıyordu; İngilizce ekranda da «%30» görünüyordu. Yazım artık tek yardımcıda (`fmtPct`).
Çubuğun ekran okuyucuya ayrı bir değeri yoktur: okunan, ekrandaki yazının kendisidir (`#pct` · `.bgpct`).
Ölçüm: index.html'in GERÇEK işlevleri node'da koşar (`pemf_testkit.launcher_order_rig`).
"""

from __future__ import annotations

import re

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import launcher_order_rig as d

_node_gerek = pytest.mark.skipif((d.NODE is None) and not capraz.ZORUNLU, reason="node yok")

_SENARYO = """
  const g = 1e9, fill = document.createElement("i"); $("bar").appendChild(fill);
  const adim = (step, done) => { applyProgress({ step, what: "app", no: 1, count: 1, done, total: 4 * g, overall_done: done, overall_total: 4 * g });
    return $("pct").textContent; };
  resetInstallUI(); OUT.inerken = adim("downloading", 1.2 * g); OUT.genislik = fill.style.width; OUT.dogrularken = adim("verifying", 1.2 * g);
  pencereAsamasi = "yuklendi"; pencereDurumuYaz(); OUT.acildi = $("pct").textContent;
  renderPrefetch({ step: "downloading", what: "app", no: 1, count: 1, done: 1.2 * g, total: 4 * g });
  OUT.arkaPlan = $("notice").querySelector(".bgpct").textContent;
"""


@_node_gerek
@pytest.mark.parametrize(("dil", "otuz", "yuz"), [("tr", "%30", "%100"), ("en", "30%", "100%")])
def test_KRITIK_yuzde_EKRAN_DILININ_yazimiyla(tmp_path, dil, otuz, yuz):
    ek = [
        "performance.now = () => 0;",
        d.fonksiyon(d.ham(), "function renderPrefetch(p)"),
        "function bgDenetimKur() {}",
    ]
    out = d.kos(_SENARYO, [*d.flow_parts(), *ek], tmp_path, dil=dil, ad="c8")
    assert out == {"inerken": otuz, "genislik": "30.0%", "dogrularken": otuz, "acildi": yuz, "arkaPlan": otuz}, out


def test_yuzde_isareti_YALNIZ_yardimcida_yazilir():
    """Yeni bir gösterge işareti yeniden elle yazarsa KIRMIZI (çubuk genişliği `… + "%"` CSS değeridir, metin değil)."""
    satirlar = [s.split(" // ")[0] for s in d.ham().splitlines() if not s.lstrip().startswith("//")]
    elle = [s.strip() for s in satirlar if re.search(r'"%\d*"\s*\+|(?:textContent|innerHTML)[^;]*"%\d+"|>%\d+<', s)]
    assert [s for s in elle if not s.startswith("const fmtPct = ")] == [], elle
