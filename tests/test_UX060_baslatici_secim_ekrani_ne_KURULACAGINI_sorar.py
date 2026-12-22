# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""UX-060 (başlatıcı kısmı) — LISTE-243-TAMAM (Y562, sahip "hepsi önerilen").

Başlatıcının seçim ekranı "Kullanım profilinizi seçin" diyordu (= ne KURULACAK), uygulama açılışta "Lütfen kullanım profilinizi seçin"
(= şimdi hangi kip) diyor — kullanıcı "zaten seçtim, yine mi?" diye takılıyordu. Önerilen (sahip onaylı): başlatıcı "Hangi bölümleri
indirelim?" (uygulama "Bugün nasıl kullanacaksınız?" — D:G5-M). Kılavuzun ilgili adım başlığı da aynı dili kullanır. Ad birliği
("Araştırma" ↔ "Araştırma Modu", INC-D-8) bu testte DEĞİL: D6.67 yasağı + site maketi kapısıyla çakışıyor → `[KOORDİNATÖR]`.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import baslatici_sira_duzenegi as d
import capraz
import pytest

KOK = Path(__file__).resolve().parents[1]
_node_gerek = pytest.mark.skipif((d.NODE is None) and not capraz.ZORUNLU, reason="node yok")


def _ui(dil: str) -> dict:
    return json.loads((KOK / "launcher" / "i18n" / f"{dil}.json").read_text(encoding="utf-8"))["ui"]


def test_KRITIK_UX060_secim_basligi_NE_INDIRILECEGINI_sorar():
    tr, en = _ui("tr"), _ui("en")
    assert tr["selTitle"] == "Hangi bölümleri indirelim?", tr["selTitle"]
    assert en["selTitle"] == "Which parts should we download?", en["selTitle"]
    for dil, x in (("tr", tr), ("en", en)):
        assert "profil" not in x["selTitle"].lower(), (
            f"[{dil}] seçim başlığı yine 'kullanım profili' soruyor (uygulamayla karışır)"
        )
    assert tr["kilavuz"]["steps"]["s01"]["t"] == "İndirilecek bölümleri seçin", tr["kilavuz"]["steps"]["s01"]
    assert en["kilavuz"]["steps"]["s01"]["t"] == "Choose what to download", en["kilavuz"]["steps"]["s01"]


def test_UX060_HTML_varsayilan_baslik_katalogla_AYNI():
    h = d.ham()
    m = re.search(r'<h2 class="title" id="t-sel-title">([^<]*)</h2>', h)
    assert m and m.group(1) == _ui("tr")["selTitle"], m and m.group(1)


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_UX060_GERCEK_applyLang_basligi_yazar(tmp_path, dil):
    """Dil değişiminde başlığı yazan GERÇEK satır (`applyLang`) katalogdaki yeni değeri gösterir."""
    # Önekle bulunur: yanlış anahtar yazan satır çıkarımda değil DAVRANIŞTA kırmızı verir (mutant ölçülebilir).
    satir = d.satir(d.ham(), '$("t-sel-title").textContent = ')
    out = d.kos(
        "  const x = t();\n  " + satir.strip() + '\n  OUT.baslik = $("t-sel-title").textContent;',
        [],
        tmp_path,
        dil=dil,
        ad="ux060",
    )
    assert out["baslik"] == _ui(dil)["selTitle"], out
