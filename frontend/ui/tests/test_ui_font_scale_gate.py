# Author: mertaygn, cglrgrkn
"""SİSTEM YAZI ÖLÇEĞİ KAPISI  [S6 adım 9, 2026-09-04 responsive denetimi].

ÖLÇÜLEN DURUM: `grep allowFontScaling|maxFontSizeMultiplier frontend/ui/src` = 0 eşleşme. React Native
varsayılanı sistem yazı ölçeğini SINIRSIZ uygular; Android "Yazı boyutu" en büyükte (≈1,3) alt bar
etiketleri, seans süresi, bildirim rozeti ve seans detay tablosu taşıyor/kırpılıyordu.

SÖZLEŞME:
  1. Tavan TEK KAYNAKTAN gelir: `tokens.MAX_FONT_SCALE`. Başka dosya bu sayıyı HAM yazmaz.
  2. Tavan `withTextDefaults` içinde `fontFamily` erken-dönüşünden ÖNCE uygulanır (ikon fontlu Text'ler
     de kapsansın).
  3. `allowFontScaling={false}` HİÇBİR yerde kullanılmaz: görme zorluğu olan operatör için ölçek
     tamamen KAPATILMAZ, yalnız tavanlanır. (Yerel `maxFontSizeMultiplier` serbesttir — bileşen
     kendi daha sıkı tavanını koyabilir.)
  4. Kritik sayısal alanlar (seans süresi, canlı bobin okuması) tek satır + sığdırma taşır.

⚠️ Davranış jest ile ölçülür: frontend/ui/src/theme/__tests__/fontScaleCap.test.ts ve
   frontend/ui/src/components/domain/__tests__/SessionProgressCard.fontScale.test.tsx.
"""

import re

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok

_KOK = kok()
_PF = _KOK / "frontend" / "ui" / "src"


@pytest.fixture(autouse=True)
def _arayuz_kaynagi():
    """D5-F (K5-F P1): `frontend/ui/` İZLENEN ağaçtır — yoksa atla, `PEMF_CAPRAZ_KAYNAK_ZORUNLU=1`de DÜŞ.

    Eskiden modül düzeyi düz `skipif(not ….exists())` idi: zorunlu kipte de sessizce ATLIYORDU (D4.04 sınıfı; klasör
    taşıması yayın makinesinde bu kapıyı susturuyordu). Dosyadaki HER test bu ağacı okur.
    """
    capraz.atla_yoksa("frontend/ui/src/theme/fonts.ts", izlenen=True)


def _oku(bagil: str) -> str:
    # ⚠️ Gömülü python stdout cp1254; dosya okumada encoding AÇIKÇA verilir.
    return (_PF / bagil).read_text(encoding="utf-8")


def _yorum_mu(satir: str) -> bool:
    """Tek satırlık `//` ve blok yorum gövdesi (`*`) satırlarını ele."""
    kirp = satir.strip()
    return kirp.startswith("//") or kirp.startswith("*") or kirp.startswith("/*")


def _kodu(src: str) -> str:
    """Yorum satırlarını boşa çevirir (satır numaraları/konum sırası korunur)."""
    return "\n".join("" if _yorum_mu(l) else l for l in src.splitlines())


def test_KRITIK_tavan_tek_kaynaktan_ve_erken_donusten_ONCE():
    """Tavan `fontFamily` erken-dönüşünün ALTINA kayarsa ikon fontlu Text'ler kapsam dışı kalır.

    ⚠️ Konum karşılaştırması YORUMSUZ kaynak üzerinde yapılır: ilk sürüm ham metinde arıyordu ve
    dosyanın 53. satırındaki AÇIKLAMA yorumu ("...maxFontSizeMultiplier YOKTU") her zaman erken
    dönüşten önce geldiği için, tavan bloğu gerçekten aşağı taşındığında bile kapı YEŞİL kalıyordu
    (ölçüldü). Davranışsal kanıt: frontend/ui/src/theme/__tests__/fontScaleCap.test.ts 5. vaka.
    """
    src = _oku("theme/fonts.ts")
    assert "MAX_FONT_SCALE" in src, "fonts.ts tavanı tokens'tan almıyor"
    kod = _kodu(src)
    tavan = kod.find("maxFontSizeMultiplier: MAX_FONT_SCALE")
    erken = kod.find("if (flat.fontFamily) return")
    assert tavan > -1, "withTextDefaults tavanı uygulamıyor (atama bulunamadı)"
    assert erken > -1, "fontFamily erken-dönüşü bulunamadı (yeniden yazıldıysa kapı güncellenmeli)"
    assert tavan < erken, (
        "Tavan ataması `flat.fontFamily` erken-dönüşünden SONRA: ikon fontlu Text'ler (Ionicons vb.) tavansız kalır."
    )


def test_KRITIK_allowFontScaling_false_kullanilmiyor():
    """Ölçeği tamamen kapatmak erişilebilirliği keser; sözleşme TAVAN koymaktır."""
    ihlal = []
    for p in sorted(_PF.rglob("*.ts*")):
        if "__tests__" in p.parts:
            continue
        for no, satir in enumerate(p.read_text(encoding="utf-8").splitlines(), 1):
            # ⚠️ YORUM SATIRLARI ELENİR: sözleşmenin KENDİSİ ("allowFontScaling={false} ASLA
            # kullanılmaz") kaynak yorumlarında geçiyor ve kapı ilk sürümde onları ihlal saydı.
            if _yorum_mu(satir):
                continue
            if re.search(r"allowFontScaling\s*=\s*\{\s*false\s*\}", satir) or re.search(
                r"allowFontScaling:\s*false", satir
            ):
                ihlal.append(f"{p.relative_to(_PF).as_posix()}:{no}")
    assert not ihlal, (
        "allowFontScaling={false} erişilebilirliği KAPATIR; yerine maxFontSizeMultiplier "
        "(yerel tavan) kullanın:\n" + "\n".join(ihlal)
    )


def test_tavan_sayisi_baska_dosyada_HAM_yazilmamis():
    """1.2 sayısı yalnız tokens.ts'te; başka yerde ham yazılırsa iki kaynak oluşur."""
    tokens = _oku("theme/tokens.ts")
    assert "MAX_FONT_SCALE = 1.2" in tokens, "tavan sabiti tokens.ts'te değil"
    ihlal = []
    for p in sorted(_PF.rglob("*.ts*")):
        if "__tests__" in p.parts or p.name == "tokens.ts":
            continue
        for no, satir in enumerate(p.read_text(encoding="utf-8").splitlines(), 1):
            if re.search(r"maxFontSizeMultiplier[=:]\s*\{?\s*1\.2\b", satir):
                ihlal.append(f"{p.relative_to(_PF).as_posix()}:{no}")
    assert not ihlal, "Tavan sayısı ham yazılmış (tek kaynak MAX_FONT_SCALE):\n" + "\n".join(ihlal)


def test_KRITIK_seans_suresi_tek_satir_ve_sigdirilir():
    """KALAN süre ACİL DURDUR ile aynı kartta okunur; kırpılırsa hekim süreyi göremez."""
    src = _oku("components/domain/SessionProgressCard.tsx")
    assert "adjustsFontSizeToFit" in src and "numberOfLines" in src
    assert "SURE_METNI" in src, "süre metni sözleşmesi (tek satır + sığdırma) kaldırılmış"
    # Saatli biçim geri gelirse 320 px'te taşar.
    assert "}:${String(m).padStart" not in src, (
        "formatTime saatli biçime dönmüş ('1:05:30'); klinik kapağı 120 dk, biçim 'mm:ss' olmalı."
    )


def test_canli_bobin_okumasi_tek_satir():
    src = _oku("components/domain/CoilParameterPanel.tsx")
    satirlar = [s for s in src.splitlines() if "style={s.readingValue}" in s]
    assert satirlar, "readingValue kullanımı bulunamadı"
    assert all("numberOfLines={1}" in s for s in satirlar), "Canlı okuma (mT/°C/A) iki satıra bölünebilir."
    # Sığmayan okuma BÜTÜN hâlinde alt sıraya iner: kap sarar, okumanın kendisi daralmaz (daralırsa değer "…" ile kesilir).
    kap = re.search(r"\n    readings: \{([^}]*)\}", src)
    okuma = re.search(r"\n    reading: \{([^}]*)\}", src)
    assert kap and 'flexWrap: "wrap"' in kap.group(1), "Okuma sırası sarmıyor: ölçek 1,3'te değer kesilir."
    assert okuma and "flexShrink" not in okuma.group(1), "Okuma daralabiliyor: ölçek 1,3'te değer kesilir."


def test_rf_9_ve_10_puntolari_azaliyor():
    """CIRCIR: 9-10 px'lik puntolar 320 px'te 8-9 px'e düşüyor. Faz D hedefi 0."""
    kalan = []
    for p in sorted(_PF.rglob("*.tsx")):
        if "__tests__" in p.parts:
            continue
        for no, satir in enumerate(p.read_text(encoding="utf-8").splitlines(), 1):
            if re.search(r"fontSize:\s*rf\(\s*(9|10)\s*\)", satir):
                kalan.append(f"{p.relative_to(_PF).as_posix()}:{no}")
    # 2026-09-05: 17 → 9 (S6) → 7 (S7 adım 10: liveText, serverCamNote).
    # 2026-11-08 (KP-3 · Y242): 7 → 6 — Kontrol ekranının ÖLÜ `StatChip` bileşeni (hiç çizilmiyordu) silindi; `statChipLabel` rf(10) taşıyordu.
    # 2026-12-04 (KU2 · Y369): 6 → 5 — AI Hub fantom / petri D1–D7 çubukları (EM doz modeli silindi) ve `dBarLabel` rf(9) kalktı.
    # 2026-12-22 (R243 D:G5-M2 · INC-D-25 · Y598): 5 → 4 — Simülasyon ekranı iç adresi yazmıyor (SHP-12 e, d:G5-M 4e90137f); `urlText` rf(10) kalktı.
    # 2026-12-24 (R243 B:G5b-4a · INC-D-4 · Y585): 4 → 0 — AI Pro metrik etiketi, inceleme denetimlerinin üst bilgi + rozeti ve öneri
    # penceresinin üst bilgi etiketi `typography.small` (UX-075 en küçük punto 12). Faz D hedefi tuttu; yeni rf(9|10) KIRMIZI.
    assert len(kalan) == 0, (
        f"rf(9|10) punto sayısı {len(kalan)}, sabit 0.\nARTTIYSA: typography.small (11) kullanın.\n"
        "AZALDIYSA: bu sabiti düşürün.\n" + "\n".join(kalan)
    )
