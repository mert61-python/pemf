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

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok
from pemf_testkit import launcher_order_rig as d

KOK = kok()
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
    # INC-C-25 (R4a2-M4): başlık artık kipe göre `secimBasligiYaz`da; ilk kurulum kipi (geri dönüş satırı gizli — HTML varsayılanı).
    h = d.ham()
    satir = d.satir(h, 'if (typeof secimBasligiYaz === "function") secimBasligiYaz();')
    out = d.kos(
        '  $("sel-back-wrap").hidden = true;\n  ' + satir.strip() + '\n  OUT.baslik = $("t-sel-title").textContent;',
        [d.fonksiyon(h, "function secimBasligiYaz()")],
        tmp_path,
        dil=dil,
        ad="ux060",
    )
    assert out["baslik"] == _ui(dil)["selTitle"], out


# ── INC-C-25 (R4a-2 R4a2-M4): "Profilleri değiştir" aynı seçim ekranını açıyor; başlık "Hangi bölümleri indirelim?" kalıyordu — oysa işareti
# kaldırılan KURULU profil "Uygula ve Başlat"ta ayrı onay sorulmadan silinir (profilleriUygula → profilKaldir). Kipe özel başlık + açıklama
# (TR + EN); GERÇEK show / btn-change / btn-sel-cancel; dil değişimi kipi korur.
def _kip_parcalari() -> list[str]:
    h = d.ham()
    return [
        "const selected = new Set();",
        d.satir(h, "const SCREENS = "),
        d.fonksiyon(h, "function show(id)"),
        d.varsa_islev(h, "function secimBasligiYaz()"),
        d.atama(h, '$("btn-change").onclick = () => {'),
        d.satir(h, '$("btn-sel-cancel").onclick = () =>'),
    ]


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_INC_C25_profilleri_degistir_kipinde_baslik_SILMEYI_soyler(tmp_path, dil):
    h = d.ham()
    dil_satiri = d.varsa_satir(h, 'if (typeof secimBasligiYaz === "function") secimBasligiYaz();')
    senaryo = """
  const yaz = () => ({ ekran: SCREENS.find((s) => !$(s).hidden), baslik: $("t-sel-title").textContent, aciklama: $("t-sel-lead").textContent });
  $("sel-back-wrap").hidden = true; show("s-select"); OUT.ilk = yaz();
  show("s-ready"); $("btn-change").onclick(); OUT.degistir = yaz();
  LANG = LANG === "tr" ? "en" : "tr"; { const x = t();
    __DIL_SATIRI__
  }
  OUT.dilDegisti = yaz(); LANG = "__D__";
  $("btn-sel-cancel").onclick(); OUT.geri = yaz();
  show("s-select"); OUT.yeniden = yaz();
""".replace("__DIL_SATIRI__", dil_satiri.strip()).replace("__D__", dil)
    out = d.kos(senaryo, _kip_parcalari(), tmp_path, dil=dil, ad="ux060kip")
    x, oteki = _ui(dil), _ui("en" if dil == "tr" else "tr")
    assert out["ilk"]["baslik"] == x["selTitle"] and out["ilk"]["aciklama"] == x["selLead"], out["ilk"]
    dg = out["degistir"]
    assert dg["ekran"] == "s-select", dg
    assert dg["baslik"] == x.get("selTitleDegistir") and dg["aciklama"] == x.get("selLeadDegistir"), (
        f"INC-C-25 M4: 'Profilleri değiştir' kipinde başlık hâlâ indirmeyi soruyor: {dg}"
    )
    assert out["dilDegisti"]["baslik"] == oteki["selTitleDegistir"], f"dil değişimi kipi unuttu: {out['dilDegisti']}"
    assert out["geri"]["ekran"] == "s-ready" and out["yeniden"]["baslik"] == x["selTitle"], out


@pytest.mark.parametrize("dil,sil", [("tr", "silinir"), ("en", "removed")])
def test_INC_C25_degistir_kipi_aciklamasi_SILMEYI_ve_verinin_KORUNDUGUNU_soyler(dil, sil):
    lead = _ui(dil)["selLeadDegistir"]
    assert sil in lead and ("hasta verisi korunur" in lead or "patient data is kept" in lead), lead
