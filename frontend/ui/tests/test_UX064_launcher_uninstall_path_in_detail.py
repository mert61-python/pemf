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

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok
from pemf_testkit import launcher_order_rig as d
from tools.i18n.common import katalog_yolu

KOK = kok()
_node_gerek = pytest.mark.skipif((d.NODE is None) and not capraz.ZORUNLU, reason="node yok")


def _ui(dil: str) -> dict:
    return json.loads((KOK / "launcher" / "i18n" / f"{dil}.json").read_text(encoding="utf-8"))["ui"]


def _parcalar() -> list[str]:
    h = d.ham()
    return [
        d.satir(h, "const tf = (k, p) =>"),
        "let confirmCb = null, confirmNoCb = null; const ACILAN = []; function openModal(id, odak) { ACILAN.push([id, odak]); }",
        d.fonksiyon(h, "function askConfirm(title, body, cb, opts = {})"),
        d.fonksiyon(h, "function confirmLines(body, strip)"),
        _unin(h),
        d.atama(h, '$("btn-uninstall").onclick = async () => {'),
        "function renderCards() {}",
    ]


def _unin(h: str) -> str:
    bas = h.index("const uninMetni = (k) =>")
    return h[bas : h.index("});", bas) + 3]


_SENARYO = r"""
  const G = () => ({ govde: $("confirm-body").textContent, ayrintiGorunur: !$("confirm-ayrinti").hidden, ayrintiAcik: !!$("confirm-ayrinti").open,
    ayrinti: $("confirm-ayrinti-metin").textContent, etiket: $("t-confirm-ayrinti").textContent,
    sinif: $("confirm-body").className, serit: $("confirm-body").querySelectorAll(".strip").map((e) => e.textContent) });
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
    assert k["govde"] == x["uninBody"], "ana metin (silinen / korunan ayrımı) değişmemeli"
    # TG2d (PDF 134): "kayıtlarınız SİLİNMEZ" satırı — yalnız o — çerçeveli şeritte öne çıkar
    assert (k["sinif"], k["serit"]) == ("lines", [x["uninBody"].split("\n")[1]]), k
    assert k["ayrintiGorunur"] and not k["ayrintiAcik"], f"Ayrıntı yok ya da açık başlıyor: {k}"
    assert (
        "C:\\ProgramData\\PEMF_System\\PEMF_GUI" in k["ayrinti"]
        and "C:\\Users\\x\\AppData\\Roaming\\PEMF_GUI" in k["ayrinti"]
    ), f"KVKK (D2.33 / D2.76): korunan verinin GERÇEK konumu Ayrıntı'da yok: {k}"
    assert k["etiket"] == x["ayrinti"], k
    assert out["acilan"] == [["confirm", "confirm-no"]], "odak güvenli varsayılanda (Vazgeç) kalmalı"
    b = out["baska"]
    assert not b["ayrintiGorunur"] and b["ayrinti"] == "", f"ayrıntısız onay penceresinde önceki ayrıntı göründü: {b}"
    assert (b["govde"], b["sinif"], b["serit"]) == ("Govde", "", []), f"önceki sorunun şeridi taşındı: {b}"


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
    kipinin içinde). Yol arayüz kataloğundan kurulur: menü adı / düğme değişirse bu test düşer.

    INC-C-34 (2) (R243 erken inceleme C:G5b-6 — PUI-2 ORTA / PUI-1 / DG-4): metin üç kayıt türünü sayıp iki silme yolu veriyordu — adımları
    eksiksiz yapan veterinerde hasta adlı SEANS kayıtları diskte kalıyordu; yol da yalnız Veteriner profilinde vardı. Artık ÖNCE her profilde
    geçerli yol (kaldırma bitince gösterilen veri klasörü), SONRA "Veteriner profilinde:" sayılan ÜÇ türün ÜÇ yolu."""

    def kat(ad):
        return json.loads(katalog_yolu("arayuz", dil, ad).read_text(encoding="utf-8"))

    k, h, a = kat("kabuk"), kat("hasta"), kat("ai")
    sec = h["liste"]["sec"]
    hasta = f"{k['menu']['hastalar']} → {sec} → \"{h['sil']['tumunuSil']}\""
    s, g = k["secim"], k["gecmis"]
    seans = f"{k['menu']['gecmis']} › {g['seanslar']} › {sec} → \"{s['tumunuSec']}\" → \"{s['seciliSil']}\""
    gecmis = f"{k['menu']['gecmis']} › {g['yapayZeka']} › {sec} → \"{a['gecmis']['gecmisiSil']}\""
    ui = _ui(dil)
    # TG 62 (istem 143 DC): soru üç satır; silme yolları «Ayrıntı»nın başında. Soru onun GERÇEK adını söyler ve neyin silinmediğini ana metinde bırakır.
    ana, metin = ui["uninBody"], ui["uninBodyAyrinti"]
    assert f"‘{ui['ayrinti']}’" in ana and len(ana.split("\n")) == 3, (
        f"soru, silme yolunun nerede olduğunu söylemiyor: {ana}"
    )
    assert ana.split("\n")[1].endswith({"tr": "SİLİNMEZ.", "en": "NOT deleted."}[dil]), ana
    assert f"({hasta}, {seans}, {gecmis})" in metin, (
        f"kaldırma sorusu silme yolunu yanlış / eksik söylüyor; beklenen ({hasta}, {seans}, {gecmis}): {metin}"
    )
    # Sıra: korunan üç tür → HER profilde geçerli klasör yolu (bulunan öteki yerler altında) → yalnız Veteriner profilinin yolu; soru ana metinde
    klasor, profil, once, soru = {
        "tr": (
            "kaldırma bitince gösterilen veri klasörünü",
            "\n\nVeteriner profilinde: ",
            "KALDIRMADAN ÖNCE",
            "Devam edilsin mi?",
        ),
        "en": (
            "the data folder shown when the uninstall finishes",
            "\n\nIn the Veterinarian profile: ",
            "BEFORE uninstalling",
            "Continue?",
        ),
    }[dil]
    bulunan = {"tr": "bulunan yerler aşağıda yazar", "en": "the locations found are listed below"}[dil]
    parca = [metin.count("\n• ") == 3, klasor in metin, profil in metin, once in metin, bulunan in metin]
    assert all(parca), f"kaldırma sorusunun silme bölümü eksik {parca}: {metin}"
    yerler = [
        metin.rindex("\n• "),
        metin.index(klasor),
        metin.index(profil),
        metin.index(once),
        metin.index(hasta),
    ]
    assert yerler == sorted(yerler) and ana.endswith(soru) and soru not in metin, (
        f"sıra bozuk {yerler}: {ana} / {metin}"
    )
    # yol gerçekten böyle: üç ekranda da silme düğmesi aynı 'Seç' anahtarını kullanan seçim kipinde
    ekranlar = {
        ad: (KOK / "frontend" / "ui" / "src" / "screens" / f"{ad}.tsx").read_text(encoding="utf-8")
        for ad in ("PatientScreen", "TreatmentHistoryScreen", "AiHistoryScreen")
    }
    for ad, kaynak in ekranlar.items():
        assert 't("hasta.liste.sec")' in kaynak and "secim.secimModu" in kaynak, ad
    # 'Tüm Hastaları Sil' YALNIZ veterinerde (öteki profillerde yol tutmaz → metin "Veteriner profilinde:" der); seans ekranı ortak seçim çubuğunun
    # varsayılan 'Tümünü Seç' / 'Seçilenleri Sil' adlarını kullanır
    assert "{isExpert && isDesktopHost() && secim.secimModu && listeDolu && (" in ekranlar["PatientScreen"]
    seans_ekrani = ekranlar["TreatmentHistoryScreen"]
    cubuk = seans_ekrani[seans_ekrani.index("<SelectBar") :]
    assert "silEtiketi" not in cubuk[: cubuk.index("/>")]
    ortak = (KOK / "frontend" / "ui" / "src" / "components" / "ui" / "SelectBar.tsx").read_text(encoding="utf-8")
    assert 'silEtiketi ?? t("kabuk.secim.seciliSil")' in ortak and 't("kabuk.secim.tumunuSec")' in ortak
