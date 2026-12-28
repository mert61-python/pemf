# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""DIL-2 (SAHİP ONAYLI Y565, R243 G3 başlatıcı) — başlatıcının sağ üstündeki dil seçici "TR | EN" → "Türkçe | English": uygulamayla aynı
ad (`frontend/ui` `ayarlar.dil.secenekTr` / `secenekEn`); dil adları HER dilde kendi dilinde yazılır. Metin katalogdan (`launcher/i18n` `ui.langTr` /
`ui.langEn`, K-6 eşliği — `i18n_catalog.js` üreticiyle); `applyLang` her dil değişiminde yazar; HTML varsayılanı da aynı (betik koşmadan önce).
Ekran okuyucu için düğmelerde `lang` özniteliği. Dar pencerede (700 × 540, oturum açık + çevrimdışı rozeti) sığma ölçüsü: GERÇEK EKRAN kaydı
(`tools/ci/responsive_gate.py --hedef launcher` + başsız Edge başlık ölçümü).
"""

import json
import re

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import i18n_helper as iy
from pemf_testkit import launcher_order_rig as d

_node_gerek = pytest.mark.skipif((d.NODE is None) and not capraz.ZORUNLU, reason="node yok")
_AD = {"lang-tr": "Türkçe", "lang-en": "English"}


def _parcalar() -> list[str]:
    h = d.ham()
    p = [d.satir(h, "const tf = (k, p) =>"), d.satir(h, "let persistAvailable = true;")]
    for imza in (
        "function applyLang()",
        "function applyRememberLabel()",
        "function startKapisiKapaliMi()",
        "function startEtiketi(x)",
        "function setRunningUi(on)",
    ):
        p.append(d.fonksiyon(h, imza))
    p.append("document.documentElement = {}; function renderGuide() {} function renderChips() {}")
    return p


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_DIL2_dil_seciciler_TAM_AD_her_dilde_kendi_dilinde(tmp_path, dil):
    out = d.kos(
        """
  $("guide").hidden = true; applyLang();
  OUT.tr = $("lang-tr").textContent; OUT.en = $("lang-en").textContent;
  OUT.on = [$("lang-tr").classList.contains("on"), $("lang-en").classList.contains("on")];
""",
        _parcalar(),
        tmp_path,
        dil=dil,
        ad="dil2",
    )
    assert (out["tr"], out["en"]) == ("Türkçe", "English"), f"DIL-2: dil seçici kısa kod gösteriyor ({dil}): {out}"
    assert out["on"] == [dil == "tr", dil == "en"], out


def test_KRITIK_DIL2_katalogda_iki_dilde_AYNI_ad_ve_HTML_varsayilani():
    for dil in ("tr", "en"):
        k = iy.katalog("launcher", dil)
        assert (k.get("ui.langTr"), k.get("ui.langEn")) == ("Türkçe", "English"), dil
    h = d.ham()
    for kimlik, ad in _AD.items():
        m = re.search(rf'<button id="{kimlik}"([^>]*)>([^<]*)</button>', h)
        assert m and m.group(2) == ad, f"HTML varsayılanı {kimlik}: {m and m.group(2)!r}"
        assert f'lang="{kimlik[-2:]}"' in m.group(1), f"{kimlik}: ekran okuyucu için lang özniteliği yok"


def test_DIL2_uygulamayla_AYNI_ad():
    for dil in ("tr", "en"):
        a = json.loads(
            (d.KOK / "frontend" / "ui" / "src" / "i18n" / dil / "settings.json").read_text(encoding="utf-8")
        )["dil"]
        assert (a["secenekTr"], a["secenekEn"]) == ("Türkçe", "English"), dil


@_node_gerek
def test_DIL2_eposta_SERITTE_YER_KAPLAMAZ_tam_adres_TITLE_da(tmp_path):
    """Dil seçicinin getirdiği ~60 px marka adını kırpmasın: e-posta üst şeritte yazılmaz (TG2d: hesap simgesi), adresin tamamı düğmenin
    `title`ında ve ekran okuyucu adında kalır (gerçek `setAuthUi`); dokunmatikte "Hakkında" penceresinde (test_TG2d_…)."""
    h = d.ham()
    parcalar = _parcalar() + [d.fonksiyon(h, "function setAuthUi(st)"), "function setOffline() {}"]
    out = d.kos(
        """
  document.querySelector = () => ({ classList: { toggle() {} } });
  setAuthUi({ logged_in: true, email: "veteriner.klinigi.uzun.adres@ornek-klinik.test", persist_available: true });
  OUT.metin = $("auth-email").textContent; OUT.title = $("btn-account").title;
""",
        parcalar,
        tmp_path,
        ad="dil2b",
    )
    assert out.get("metin") == out.get("title") == "veteriner.klinigi.uzun.adres@ornek-klinik.test", out
    assert re.search(r'<button class="hbtn" id="btn-account" aria-labelledby="auth-email">', h), (
        "hesap düğmesinin adı adres değil"
    )
    assert re.search(r"\.hbtn span \{ display: none; \}", h), "adres şeritte yer kaplıyor (marka adı kaybolur)"
