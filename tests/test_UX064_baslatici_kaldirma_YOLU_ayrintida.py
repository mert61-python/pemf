# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""UX-064 — LISTE-243-TAMAM (Y562, sahip "hepsi önerilen").

Kaldırma sorusu güven verici ("hasta kayıtları SİLİNMEZ") ama ana metinde "%PROGRAMDATA%\\PEMF_System\\PEMF_GUI (yazılamıyorsa
%APPDATA%…)" gibi bir YOL yazıyordu — veteriner için gürültü. Önerilen (sahip onaylı): yol "Ayrıntı"da. KVKK güvencesi (LN L7 · D2.33 /
D2.76) AYNEN: korunan verinin GERÇEK konumu launcher'ın komutundan (`kaldirma_veri_konumu`) gelir ve Ayrıntı açılınca okunur; ana metin
yine "kaldırma ile SİLİNMEZ" der. Ayrıntı kapalı başlar; ayrıntısı olmayan öteki onay pencerelerinde görünmez.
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


def _parcalar() -> list[str]:
    h = d.ham()
    return [
        d.satir(h, "const tf = (k, p) =>"),
        "let confirmCb = null, confirmNoCb = null; const ACILAN = []; function openModal(id, odak) { ACILAN.push([id, odak]); }",
        d.fonksiyon(h, "function askConfirm(title, body, cb, opts = {})"),
        _unin(h),
        d.atama(h, '$("btn-uninstall").onclick = async () => {'),
        "function renderCards() {}",
    ]


def _unin(h: str) -> str:
    bas = h.index("const uninMetni = (k) =>")
    return h[bas : h.index("});", bas) + 3]


_SENARYO = r"""
  const G = () => ({ govde: $("confirm-body").textContent, ayrintiGorunur: !$("confirm-ayrinti").hidden, ayrintiAcik: !!$("confirm-ayrinti").open,
    ayrinti: $("confirm-ayrinti-metin").textContent, etiket: $("t-confirm-ayrinti").textContent });
  CEVAP.kaldirma_veri_konumu = { konum: "C:\\ProgramData\\PEMF_System\\PEMF_GUI", diger: ["C:\\Users\\x\\AppData\\Roaming\\PEMF_GUI"] };
  await $("btn-uninstall").onclick(); await bekle(); OUT.kaldir = G(); OUT.acilan = ACILAN.slice();
  // Ayrıntısız başka bir onay (önbellek temizliği) — önceki kaldırma sorusunun ayrıntısı TAŞINMAZ
  askConfirm("T", "Govde", () => {}); OUT.baska = G();
"""


@_node_gerek
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_UX064_kaldirma_sorusunda_YOL_ana_metinde_YOK_ayrintida_GERCEK_konum(tmp_path, dil):
    out = d.kos(_SENARYO, _parcalar(), tmp_path, dil=dil, ad="ux064")
    x = _ui(dil)
    k = out["kaldir"]
    for yol in ("PEMF_System", "PEMF_GUI", "ProgramData", "PROGRAMDATA", "APPDATA", "AppData"):
        assert yol not in k["govde"], f"UX-064: kaldırma sorusunun ANA metninde yol var ({yol}): {k['govde']!r}"
    assert x["uninBody"].split("\n")[0] in k["govde"], "ana metin (silinen / korunan ayrımı) değişmemeli"
    assert k["ayrintiGorunur"] and not k["ayrintiAcik"], f"Ayrıntı yok ya da açık başlıyor: {k}"
    assert (
        "C:\\ProgramData\\PEMF_System\\PEMF_GUI" in k["ayrinti"]
        and "C:\\Users\\x\\AppData\\Roaming\\PEMF_GUI" in k["ayrinti"]
    ), f"KVKK (D2.33 / D2.76): korunan verinin GERÇEK konumu Ayrıntı'da yok: {k}"
    assert k["etiket"] == x["ayrinti"], k
    assert out["acilan"] == [["confirm", "confirm-no"]], "odak güvenli varsayılanda (Vazgeç) kalmalı"
    b = out["baska"]
    assert not b["ayrintiGorunur"] and b["ayrinti"] == "", f"ayrıntısız onay penceresinde önceki ayrıntı göründü: {b}"


def test_UX064_katalog_ANA_metin_yolsuz_AYRINTI_yer_tutuculu():
    for dil in ("tr", "en"):
        x = _ui(dil)
        assert "{{konum}}" not in x["uninBody"] and "{{ayrica}}" not in x["uninBody"], x["uninBody"]
        assert "{{konum}}" in x["uninKonumAyrinti"] and "{{ayrica}}" in x["uninKonumAyrinti"], x["uninKonumAyrinti"]
    assert _ui("tr")["ayrinti"] == "Ayrıntı" and _ui("en")["ayrinti"] == "Details"


def test_INC_C18_ayrinti_ACILIR_OKU_gorunur_kapali_ve_acik():
    """INC-C-18 (erken inceleme C-G5-L, C-G5L-P5): `.ayrinti summary { display: flex }` WebView2'de <summary>'nin açılır okunu (list-item
    işareti) siliyordu — "Ayrıntı" düz metin gibi görünüyor, korunan veri yolunun içinde olduğu anlaşılmıyordu (UX-064 KVKK güvencesi
    oraya taşındı). Ok elle çizilir: kapalı ▸, açık ▾ (aynı seçici, `[open]`)."""
    h = (KOK / "launcher" / "app" / "ui" / "index.html").read_text(encoding="utf-8")
    stil = h[h.index("<style") : h.index("</style>")]
    kapali = re.search(r"\.ayrinti summary::before\s*\{[^}]*content:\s*\"([^\"]+)\"", stil)
    acik = re.search(r"\.ayrinti\[open\] summary::before\s*\{[^}]*content:\s*\"([^\"]+)\"", stil)
    assert kapali and acik, "INC-C-18: Ayrıntı'nın açılır oku yok (display:flex işareti siler)"
    assert kapali.group(1) != acik.group(1) and kapali.group(1).strip() and acik.group(1).strip(), (
        kapali.group(1),
        acik.group(1),
    )
    assert re.search(r"\.ayrinti summary\s*\{[^}]*display:\s*flex", stil), (
        "düzen değişti — ok kuralı yeniden değerlendirilmeli"
    )


def test_INC_C29_P3_ayrinti_oku_EKRAN_OKUYUCUDA_okunmaz():
    """C-G5b6a-P3 (erişilebilirlik): CSS `content` metni ekran okuyucuya okunur ("siyah küçük üçgen, Ayrıntı"); açık / kapalı durumunu <details>
    zaten bildirir. `content: "…" / ""` okunan karşılığı BOŞ verir (WebView2 / Chromium 77+; başsız Edge'de ok yine çiziliyor — rapor)."""
    h = (KOK / "launcher" / "app" / "ui" / "index.html").read_text(encoding="utf-8")
    stil = h[h.index("<style") : h.index("</style>")]
    oklar = re.findall(r"\.ayrinti(?:\[open\])? summary::before\s*\{[^}]*content:([^;]+);", stil)
    assert len(oklar) == 2, oklar
    for o in oklar:
        assert re.fullmatch(r'\s*"[▸▾]"\s*/\s*""\s*', o), f"ok ekran okuyucuya okunuyor: {o!r}"


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_INC_C27_C31_kaldirma_sorusundaki_SILME_yolu_uygulamadaki_GERCEK_adlarla(dil):
    """KVKK / GDPR (INC-C-27 R4a5-MET-3 · INC-C-31 R4a11-MET-3): "bunları da silmek istiyorsanız … uygulama içinden silin" yolu uygulamada
    OLMAYAN adları anıyordu (‘AI Geçmişi’; Y638'den beri ‘Geçmiş’ › ‘Yapay zekâ’) ve "Seç" basamağını atlıyordu (iki silme düğmesi de seçim
    kipinin içinde). Yol arayüz kataloğundan kurulur: menü adı / düğme değişirse bu test düşer."""

    def kat(ad):
        return json.loads((KOK / "apps" / "ui" / "src" / "i18n" / dil / f"{ad}.json").read_text(encoding="utf-8"))

    k, h, a = kat("kabuk"), kat("hasta"), kat("ai")
    sec = h["liste"]["sec"]
    hasta = f"{k['menu']['hastalar']} → {sec} → \"{h['sil']['tumunuSil']}\""
    gecmis = f"{k['menu']['gecmis']} › {k['gecmis']['yapayZeka']} › {sec} → \"{a['gecmis']['gecmisiSil']}\""
    metin = _ui(dil)["uninBody"]
    assert f"({hasta}, {gecmis})" in metin, (
        f"kaldırma sorusu silme yolunu yanlış söylüyor; beklenen ({hasta}, {gecmis}): {metin}"
    )
    # yol gerçekten böyle: iki ekranda da silme düğmesi aynı 'Seç' anahtarını kullanan seçim kipinde
    for ekran in ("PatientScreen.tsx", "AiHistoryScreen.tsx"):
        s = (KOK / "apps" / "ui" / "src" / "screens" / ekran).read_text(encoding="utf-8")
        assert 't("hasta.liste.sec")' in s and "secim.secimModu" in s, ekran
