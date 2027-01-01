# -*- coding: utf-8 -*-
"""INC-D-43 + K-C26 (Y640 / Y651, D:G6a) — KRİTİK (K-5) kaldırma kutusu `nsis.kaldirildiKutu` (hooks.nsi `PEMF_kaldirildiKutu`) uygulama
içi silme yolunu GERÇEK menü adlarıyla söyler: "AI Geçmişi" menüsü yok (Geçmiş › Yapay zekâ sekmesi), "Tüm Hastaları Sil" Hastalar'da "Seç"
kipinde. Anlam AYNEN: veri SİLİNMEDİ uyarısı, konum ve "elle silin ya da yeniden kurup uygulama içinden silin" yolu.
Ayrıca hooks.nsi değişince TD-3 kendi-taban kapısı (`_R243_KENDI_TABANINDAN`) gerekçeli satırı ister (Y651 sahiplik: YALNIZ o satır).
"""

from __future__ import annotations

import json
import re

import pytest

from pemf_testkit import kok, suit_dosyasi
from tools.i18n.common import katalog_yolu

_KOK = kok()


def _launcher(dil: str) -> str:
    return json.loads((_KOK / "launcher" / "i18n" / f"{dil}.json").read_text(encoding="utf-8"))["nsis"][
        "kaldirildiKutu"
    ]


def _ui(dil: str, ad: str) -> dict:
    return json.loads(katalog_yolu("arayuz", dil, ad).read_text(encoding="utf-8"))


def test_KRITIK_INCD43_kutu_GERCEK_menu_yollarini_soyler_TR_EN():
    for dil in ("tr", "en"):
        k = _launcher(dil)
        kabuk, hasta = _ui(dil, "kabuk"), _ui(dil, "hasta")
        hastalar, gecmis, yz = kabuk["menu"]["hastalar"], kabuk["menu"]["gecmis"], kabuk["gecmis"]["yapayZeka"]
        sec, tumu, gsil = hasta["liste"]["sec"], hasta["sil"]["tumunuSil"], _ui(dil, "ai")["gecmis"]["gecmisiSil"]
        assert f"{hastalar} → {sec} → '{tumu}'" in k, (dil, k[-160:])
        # INC-C-32 (D:G6b): "Tüm Analiz Geçmişini Sil" yalnız "Seç" kipinde çizilir (UX-076, `AiHistoryScreen`) → adım yolda söylenir
        assert f"{gecmis} › {yz} › {sec} → '{gsil}'" in k, (dil, k[-160:])
        # Y725 (KVKK): kutu üç veri türünün KALDIĞINI söyler → üçünün de silme yolu yazar (yoksa hasta adlı seanslar diskte kalır)
        secim, seanslar = kabuk["secim"], kabuk["gecmis"]["seanslar"]
        assert f"{gecmis} › {seanslar} › {sec} → '{secim['tumunuSec']}' → '{secim['seciliSil']}'" in k, (dil, k[-260:])
        elle = {"tr": "bu klasörü elle silin", "en": "delete this folder manually"}[dil]
        assert elle in k and k.index(elle) < k.index(hastalar + " →"), (
            f"{dil}: her profilde geçerli yol (elle silme) önce söylenir"
        )
        assert not re.search(r"AI Geçmişi|AI History", k), f"{dil}: olmayan 'AI Geçmişi' menüsü: {k[-160:]}"


def test_INCD43_anlam_AYNEN_silinmedi_konum_ve_hooks_nsi_katalogla_ayni():
    tr, en = _launcher("tr"), _launcher("en")
    assert "SİLİNMEDİ" in tr and "NOT DELETED" in en
    assert "$PEMF_VeriKoku" in tr and "$PEMF_VeriKoku" in en
    nsi = (_KOK / "launcher" / "app" / "windows" / "hooks.nsi").read_text(encoding="utf-8")
    for dil, kod in (("tr", "1055"), ("en", "1033")):
        satir = next(s for s in nsi.splitlines() if s.startswith(f"LangString PEMF_kaldirildiKutu {kod} "))
        assert satir.endswith('"' + _launcher(dil).replace("\\\\", "\\") + '"'), f"hooks.nsi {dil} katalogla aynı değil"


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_Y725_kutu_NSIS_dizge_sinirina_SIGAR(dil):
    """NSIS dizgesi 1024 karakterde SESSİZCE kesilir; metin en uzun veri yoluyla (260) bile sığmalı."""
    k = _launcher(dil).replace("$\\r", "\r").replace("$\\n", "\n").replace("$PEMF_VeriKoku", "x" * 260)
    assert "$" not in k and len(k) < 1024, len(k)


def test_INCD43_TD3_kendi_tabanindan_listesinde_hooks_nsi_GEREKCELI():
    import importlib.util

    spec = importlib.util.spec_from_file_location("_c0", suit_dosyasi("test_C0_launcher_contract_list.py"))
    c0 = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(c0)
    gerekce = c0._R243_KENDI_TABANINDAN.get("launcher/app/windows/hooks.nsi", "")
    assert "K-C26" in gerekce and "INC-D-43" in gerekce, gerekce
