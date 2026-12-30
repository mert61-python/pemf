# -*- coding: utf-8 -*-
"""I18NI-A2.1 KALICI KAPI (14-I18N-INCELEME): TÜRKÇE GERİLEMESİ — göç öncesi TR tabanının (`pull.py --taban`, `c1e098ef`) HER metni bugün
ya kaynakta (muaf / genel / kod), ya dosyanın kullandığı bir anahtarın TR değerinde, ya gerekçeli `birlesikIstisna`'da karşılanır
(`catalog.py taban`). Göç sonunda dedektör kalıcı kapı DEĞİLDİ ve uçta 3 grupta 180 SAHTE kırmızı veriyordu (12 ara katman JSON gövdesi
`{"detail":"…"}` → `_json_detay(ceviri.t(…))`, 168 launcher `index.html`'in yayındaki EN sözlük metni); argümansız çağrı `[OK] (0 dosya)`
diyordu; `birlesikIstisna.sonra` doğrulanmıyordu (3 girdi ilgisiz anahtar gösteriyordu).
Taban depo DIŞINDA: `PEMF_I18N_TABAN` ya da `ortak.varsayilan_taban()` (deponun üst dizinlerinde `DENETIM/I18N/…` — HU-242.4; yoksa eski
`~/Desktop/DENETIM/I18N/…`; kullanıcı adı GÖMÜLMEZ); yoksa gerekçeyle ATLANIR (CI'da koşmaz; göç / inceleme / yayın hazırlığı makinesinde koşar);
`PEMF_CAPRAZ_KAYNAK_ZORUNLU=1` iken taban yoksa DÜŞER (Y205 · S-D5.19 — `capraz.atla`).
"""

from __future__ import annotations

import json
import os

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok

KOK = kok()

from tools.i18n import catalog as katalog  # noqa: E402
from tools.i18n import common as ortak

# CT1 c (Y324): Y sınıfı modül — TR tabanı yalnız yayın / denetim makinesinde; CI'da gerekçeli atlar, Y30'da atlarsa KIRMIZI.
pytestmark = pytest.mark.yalniz_yayin_makinesi
TABAN = (
    ortak.varsayilan_taban()
)  # PEMF_I18N_TABAN > üst dizinlerde DENETIM/I18N/… (HU-242.4) > ~/Desktop/DENETIM/I18N/…
# Y205 · S-D5.19 (sahip): yayın hazırlığı makinesinde (ZORUNLU=1) taban yoksa koşu DÜŞER — sessiz atlama yok.
if not TABAN.is_file():
    capraz.atla(f"TR tabanı yok ({TABAN}) — depo dışında", yalniz_yayin=True)
DEFTER = json.loads((KOK / "tools" / "i18n" / "scope.json").read_text(encoding="utf-8"))


def test_taban_TR_metinlerinin_HEPSI_karsilanir_butun_gruplar():
    dosyalar = sorted(DEFTER["dosyalar"])
    sorun = katalog.taban_karsilastir(KOK, dosyalar, TABAN)
    assert not sorun, f"{len(sorun)} taban TR metni karşılanmıyor (gerileme ya da dedektör gürültüsü):\n" + "\n".join(
        sorun[:15]
    )


def test_KRITIK_C6_taban_metinleri_DEFTERDEKI_dosyalara_DUSER_vakum_yok():
    """C6 (istem 91): taban depo dışında ve eski yollarla mühürlü. Klasör taşınınca `m["dosya"]` defterde bulunmaz ve üstteki kapı o
    metinleri SESSİZCE atlar (ölçüldü: çeviri olmadan 5 695 metnin 3 627'si). Her yüzeyin metinleri bugünkü dosyalara düşmeli."""
    metinler = ortak.taban_metinleri(TABAN)
    dusen = {}
    for m in metinler:
        var, toplam = dusen.get(m["yuzey"], (0, 0))
        dusen[m["yuzey"]] = (var + (m["dosya"] in DEFTER["dosyalar"]), toplam + 1)
    assert set(dusen) >= {"arayuz", "site", "sunucu", "launcher", "dema"}, dusen
    # Y812 (2.4.5): simülasyon sayfası BÜTÜNÜYLE başka bir kaynak oldu (PEMF / DEMA Studio); tabanın bu yüzeydeki dosyaları taşınmadı, silindi.
    # Yeni metinlerin sayfada Türkçe / İngilizce tam olduğunu `test_i18n_dema_infra.py` ile sayfanın kendi testleri ölçer.
    kalan = [m["dosya"] for m in metinler if m["yuzey"] == "dema" and (KOK / m["dosya"]).exists()]
    assert dusen.pop("dema")[0] == 0 and not kalan, (
        f"eski simülasyon dosyası geri geldi, metinleri kıyaslanmalı: {kalan}"
    )
    assert not {y: v for y, v in dusen.items() if v[0] < 0.9 * v[1]}, f"taban metinleri kıyas dışında kalıyor: {dusen}"


def test_bos_cagri_YESIL_DEMEZ(capsys):
    assert katalog.main(["taban", "--taban", str(TABAN)]) != 0, (
        "dosya / grup verilmeyen `taban` çağrısı [OK] dememeli (0 dosya)"
    )


def test_birlesik_istisna_sonra_anahtarlari_VAR_ve_DOSYADA_kullanilir():
    sorun = []
    for f, k in DEFTER["dosyalar"].items():
        tr = ortak.duzlestir(ortak.katalog_yukle(k["yuzey"], "tr")) if k.get("birlesikIstisna") else {}
        for b in k.get("birlesikIstisna", []):
            kaynak = katalog.istisna_kaynagi(KOK, f, b)
            for a in b.get("sonra", []):
                if not ortak.anahtar_kullanilabilir(a, tr):
                    sorun.append(f"{f}: '{b.get('once')}' → {a} katalogda YOK")
                elif a not in kaynak:
                    sorun.append(f"{f}: '{b.get('once')}' → {a} dosyada KULLANILMIYOR")
    assert not sorun, "birlesikIstisna gerekçesi doğrulanmıyor:\n" + "\n".join(sorun)


def test_ortak_module_tasinan_cumle_YALNIZ_dosya_onu_ice_aktariyorsa_sayilir(tmp_path):
    (tmp_path / "ekran.tsx").write_text('import { x } from "@/utils/words";\nt("a.b");\n', encoding="utf-8")
    (tmp_path / "words.ts").write_text('t("c.d");\n', encoding="utf-8")
    oku = lambda **k: katalog.istisna_kaynagi(tmp_path, "ekran.tsx", {"once": "m", "sonra": ["c.d"], **k})  # noqa: E731
    assert "a.b" in oku(tasindi="words.ts") and "c.d" in oku(tasindi="words.ts")
    assert "c.d" not in oku() and "c.d" not in oku(tasindi="yok.ts")
    (tmp_path / "ekran.tsx").write_text('t("a.b"); // words\n', encoding="utf-8")
    assert "c.d" not in oku(tasindi="words.ts"), "içe aktarılmayan modülün cümlesi sayıldı"
    assert katalog.istisna_kaynagi(tmp_path, "yok.tsx", {}) == ""
