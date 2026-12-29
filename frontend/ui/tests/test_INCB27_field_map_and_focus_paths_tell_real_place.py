# -*- coding: utf-8 -*-
"""INC-B-27 (Y665) + INC-B-36 X2 (Y691) — Alan haritası ve ODAK iletileri düğmenin GERÇEK yerini söyler.

ÖLÇÜLEN: UX-094 dışa / içe aktarmayı ve kalibrasyonu "Servis ›" penceresine taşıdı; Alan haritası kartının dört iletisi hâlâ kartın
üstünde arattırıyordu. Sürüş Kipi yalnız Manuel sekmesinde çizilir; ODAK "sürülmedi" iletileri sekmeyi söylemiyordu (AI Pro
sekmesindeki kullanıcı düğmeyi göremez). Adlar arayüz kataloğundan okunur → düğme / sekme yeniden adlandırılırsa kapı kırmızı olur.
"""

from __future__ import annotations

import json
import re

import pytest

from pemf_testkit import kok
from tools.i18n.common import katalog_yolu

KOK = kok()


def _ui(dil: str, ad: str) -> dict:
    return json.loads(katalog_yolu("arayuz", dil, ad).read_text(encoding="utf-8"))


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_INCB27_alan_haritasi_iletileri_SERVIS_basamagini_soyler(dil):
    kal = _ui(dil, "ai")["kalibrasyon"]
    yol = f"{kal['baslik']} › {kal['servis']['ac'].rstrip(' ›')}"
    harita = _ui(dil, "kontrol")["alanHaritasi"]
    iletiler = {
        "kalibrasyonBozuk": (
            harita["durum"]["kalibrasyonBozuk"],
            [kal["paket"]["disaAktar"], kal["paket"]["iceAktar"]],
        ),
        "kalibrasyonYok": (harita["durum"]["kalibrasyonYok"], [kal["paket"]["disaAktar"], kal["paket"]["iceAktar"]]),
        "tekYonluEgriYok": (harita["durum"]["tekYonluEgriYok"], [kal["paket"]["iceAktar"]]),
        "tekYonluEgriBozuk": (harita["durum"]["tekYonluEgriBozuk"], [kal["paket"]["iceAktar"]]),
        "yerlesemedi": (harita["sensor"]["yerlesemedi"], [kal["kalibreEt"], kal["paket"]["iceAktar"]]),
    }
    # INC-D-75 PLT-3 (Y717): harita kartı HER sekmenin altında ve veteriner profilinde de çizilir; kalibrasyon kartı ise yalnız araştırma
    # profilinin AI Pro sekmesinde, fantom / petri hedefinde → ileti kartın nerede görüneceğini de söyler (adlar katalogdan).
    modeller = _ui(dil, "ai")["modul"]
    kart_yeri = [
        _ui(dil, "kabuk")["mod"]["arastirmaKisa"],
        _ui(dil, "kontrol")["sekme"]["aiPro"],
        modeller["fantomTumor"]["ad"],
        modeller["petriKuyu"]["ad"],
    ]
    for ad, (metin, dugmeler) in iletiler.items():
        assert yol in metin, f"{dil} {ad}: '{yol}' yolu yok: {metin!r}"
        for d in [*dugmeler, *kart_yeri]:
            assert d in metin, f"{dil} {ad}: '{d}' adı yok: {metin!r}"


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_INCD75_harita_iletileri_surus_kipinin_MANUEL_sekmesini_soyler(dil):
    kontrol = _ui(dil, "kontrol")
    # 2.4.4 TG2b: arayüz metinlerinde simge yok → kart adıyla (katalogdan) aranır
    kart = kontrol["surus"]["baslik"]
    surus_kipi = [(a, m) for a, m in kontrol["alanHaritasi"]["durum"].items() if kart in m]
    assert len(surus_kipi) >= 2, surus_kipi
    for a, m in surus_kipi:
        assert kontrol["sekme"]["manuel"] in m.split(kart)[0], f"{dil} {a}: Sürüş Kipi'nin sekmesi söylenmiyor: {m!r}"


def test_INCD75_kalibrasyon_karti_YALNIZ_arastirmada_ve_AI_Pro_panelinde_cizilir():
    """İletinin söylediği yer koddan: tek çağıran AI Pro paneli, koşul araştırma (hedefleri yalnız fantom / petri). Kart taşınırsa metin de
    değişmeli. Kart model seçilmeden de çizilir: kabin durumu hazırlıktan önce görülür."""
    ui = KOK / "frontend/ui/src"
    cagiran = [
        p.relative_to(ui).as_posix()
        for p in ui.rglob("*.tsx")
        if "__tests__" not in p.parts and "<CabinCalibrationCard" in p.read_text(encoding="utf-8")
    ]
    assert cagiran == ["components/domain/AiProPanel.tsx"]
    panel = (ui / cagiran[0]).read_text(encoding="utf-8")
    kosul = panel[: panel.index("<CabinCalibrationCard")].rstrip().splitlines()[-1].strip()
    assert kosul == "const calibrationCard = calibrationRow ? (", f"kalibrasyon kartının koşulu değişti: {kosul!r}"
    tanim = next(s.strip() for s in panel.splitlines() if s.strip().startswith("const calibrationRow ="))
    assert tanim.startswith("const calibrationRow = arastirmaKipi && "), (
        f"kalibrasyon kartı araştırma dışında çiziliyor: {tanim!r}"
    )
    kart = panel[panel.index("<CabinCalibrationCard") :]
    assert 'model={hedefModeli === "fantom" ? "fantom" : "petri"}' in kart[: kart.index("/>")]


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_INCB36_ODAK_iletileri_MANUEL_sekmesini_soyler(dil):
    engel = json.loads((KOK / f"backend/server/src/pemf_backend/i18n/{dil}.json").read_text(encoding="utf-8"))["ai"][
        "pro"
    ]["odak"]["engel"]
    sekme = _ui(dil, "kontrol")["sekme"]["manuel"]
    bolum = _ui(dil, "kontrol")["surus"]["baslik"]
    kip = [a for a, m in engel.items() if bolum in m]
    assert len(kip) >= 5, kip
    for a in kip:
        assert sekme in engel[a], f"{dil} {a}: Sürüş Kipi'nin sekmesi ({sekme!r}) söylenmiyor: {engel[a]!r}"


def test_INCB36_surus_kipi_secicisi_YALNIZ_manuel_sekmesinde_cizilir():
    ekran = (KOK / "frontend/ui/src/screens/ControlScreen.tsx").read_text(encoding="utf-8")
    assert ekran.count("<DriveModePicker") == 1
    # Onaylı tasarım (s. 25): seçici "Toplu Uygulama" panelinde; panel YALNIZ Manuel sekmesinin yan sütununda çizilir.
    panel = ekran.index("const topluPaneli = ")
    yan = ekran.index("const manuelYani = ")
    assert panel < ekran.index("<DriveModePicker") < yan and len(re.findall(r"\btopluPaneli\b", ekran)) == 2, (
        "Sürüş Kipi Manuel sekmesinden taşındı — ODAK iletilerindeki sekme adı da değişmeli"
    )
    assert re.search(r'sekme === "manual" \? manuelYani\b', ekran) and len(re.findall(r"\bmanuelYani\b", ekran)) == 2
