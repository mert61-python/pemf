# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""UX-073 (başlatıcı giriş kısmı) — LISTE-243-TAMAM (Y562, sahip "hepsi önerilen").

Çevrimdışı ilk girişte "Sunucuya ulaşılamadı…" iyi bir ileti, ama ilk girişte internetin ŞART olduğu, sonra GEREKMEDİĞİ hiçbir yerde
yazmıyordu (kullanıcı cihazın hep internet isteyeceğini sanıyordu). Önerilen (sahip onaylı): giriş altına "İlk girişte bir kez internet
gerekir; sonra cihaz internetsiz çalışır." (TR + EN; uygulamanın AuthScreen kısmı D:G5-M). Not giriş düğmesinin ALTINDA, her dilde
`applyLang` ile yazılır; HTML varsayılanı katalogla aynı (JS çalışmadan önce de doğru metin).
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
TR = "İlk girişte bir kez internet gerekir; sonra cihaz internetsiz çalışır."


def _ui(dil: str) -> dict:
    return json.loads((KOK / "launcher" / "i18n" / f"{dil}.json").read_text(encoding="utf-8"))["ui"]


def test_KRITIK_UX073_giris_notu_katalogda_TR_EN():
    assert _ui("tr").get("loginNetNotu") == TR, _ui("tr").get("loginNetNotu")
    en = _ui("en").get("loginNetNotu") or ""
    assert "first sign-in" in en and "offline" in en, en


def test_KRITIK_UX073_not_GIRIS_ekraninda_dugmenin_ALTINDA_ve_HTML_varsayilani_AYNI():
    h = d.ham()
    bolum = h[h.index('<section id="s-login"') : h.index("</section>", h.index('<section id="s-login"'))]
    m = re.search(r'<p class="lead netnot" id="t-login-net">([^<]*)</p>', bolum)
    assert m, "UX-073: giriş ekranında 'ilk girişte internet' notu yok"
    assert m.group(1) == TR, m.group(1)
    assert bolum.index('id="btn-login"') < bolum.index('id="t-login-net"'), "not giriş düğmesinin ALTINDA olmalı"


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_UX073_GERCEK_applyLang_satiri_notu_dile_gore_yazar(tmp_path, dil):
    # Önekle bulunur: yanlış anahtar yazan satır çıkarımda değil DAVRANIŞTA kırmızı verir (mutant ölçülebilir).
    satir = d.satir(d.ham(), '$("t-login-net").textContent = ')
    out = d.kos(
        "  const x = t();\n  " + satir.strip() + '\n  OUT.not = $("t-login-net").textContent;',
        [],
        tmp_path,
        dil=dil,
        ad="ux073",
    )
    assert out["not"] == _ui(dil)["loginNetNotu"], out
