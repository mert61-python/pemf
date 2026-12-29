# Author: mertaygn, cglrgrkn
"""DOKUNMA HEDEFİ KAPISI (sabit sayaçlı cırcır)  [S3 adım 9, 2026-09-04 responsive denetimi].

ÖLÇÜLEN DURUM: uygulamadaki dokunulabilir öğelerin çoğu `paddingVertical: spacing.xs` ya da
`rs(40)` gibi ÖLÇEKLE KÜÇÜLEN değerlerle kuruluydu. 320 px'lik telefonda ölçek 0,85 olduğu için
44 px'lik erişilebilirlik tabanı 34-37 px'e düşüyor, ikon-only düğmeler ise yalnız ikon boyutu
kadar (24-32 px) dokunulabilir kalıyordu.

BU KAPI NE YAPAR: `Pressable` / `TouchableOpacity` JSX açılışlarını bulur, `style` içindeki
`styles.X` referanslarını aynı dosyanın `StyleSheet.create` bloğuna çözer ve hedefin YETERLİ olup
olmadığına bakar. Yeterlilik ölçütleri (herhangi biri):
  · stil gövdesinde `touch.min` / `touch.sm` (ölçekle küçülmeyen taban),
  · `minHeight`/`height`/`width` >= 44 sabiti,
  · `minHeight: rs(N)` ile N >= 52 (0,85 × 52 = 44),
  · `minHeight: d.control.min / main / input / row` (`theme/design.ts`; hepsi ≥ 44, ölçekle küçülmez — TG2a),
  · ortak ilkel kullanımı (`IconButton`, `Chip`, `Button`) — onların tabanı jest ile kilitli,
  · satırın hemen üstünde `// dokunma-hedefi: muaf (gerekçe)` yorumu.

⚠️ SABİT SAYAÇ: bu bir CIRCIR'dır, tam temizlik değil. Kalan ihlaller sayılır ve sayı SABİTE
eşit olmalıdır. Sayı ARTARSA kapı kırmızı olur (yeni ihlal girdi); AZALIRSA da kırmızı olur
(sabiti düşürmeyi unuttunuz — memory: "Route Contract Sayaç Kapısı"). Faz D'de hedef 0.

⚠️ `hitSlop` (touch.slopFor dahil) BOYUT ölçütünü KARŞILAMAZ ve muafiyet saymaz: tampon yalnız
komşu hedeflerle binişmeyi düzenler, kutunun kendisini büyütmez. (Ölçüldü: slopFor'u muafiyet
sayan ilk sürümde bobin seçicinin `rs(40)`'a geri dönmesi kapıyı KIRMIZI YAPMIYORDU.)

⚠️ Kapının KIRMIZI olabildiği `test_kapi_gercekten_olcuyor` ile kanıtlanır (sentetik mutasyon).
"""

import re

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok

_KOK = kok()
_PF = _KOK / "frontend" / "ui" / "src"

# 2026-09-05 ölçümü (S3: 139 → 119; S7 adım 10 flipBtn ile 118).
# 2026-09-12: 118 → 117. Seans kartındaki "Raporu Paylaş" ikon düğmesi KALDIRILDI (sahip:
# "paylaşım seçeneği ve pdf butonu aynı işi yapıyor") ve o düğme dokunma-hedefi tabanı
# taşımıyordu → ihlal kendiliğinden düştü.
# ⚠️ Aynı turda EKLENEN dokunulabilir öğeler (SelectBar düğmeleri, seçim onay kutuları,
# ExpandableText) sayıyı ARTIRMADI: hepsi `touch.min` tabanıyla yazıldı.
# 2026-10-14 (SG.G3): 117 → 116. Ayarlar → Veri Saklama Süresi seçenekleri `styles.btnOutline` + `flex: 0` yerine `touch.min`
# tabanlı `styles.saklamaSecenek` kullanıyor (web'de taşan / kırılan düğmeler düzeldi).
# 2026-11-08 (KP-3 · Y242): 116 → 115. Giriş ekranındaki ÖLÜ "Kayıt ol" öneri düğmesi (`suggestBtn`, hiç görünmeyen dal)
# silindi; dokunma-hedefi tabanı taşımıyordu → ihlal kendiliğinden düştü.
# Faz D hedefi: 0. Düşürdükçe bu sayıyı da düşürün.
# 2026-12-18 (istem 120 R2 izleme): 119 → 114. R1b / R1c'nin AI Pro düğmeleri (Sürdür, Bitir, Öneriyi göster, İşaretleri denetle) tabansız
# girmişti (115 → 119, kapı aşama kümelerinde koşmamıştı); stillerine touch.min verildi — aynı stilli eski "Vazgeç" de düzeldi.
# 2026-12-22 (R243 D:G5-M2 · INC-D-25 · Y598): 114 → 113. Simülasyon ekranının "Yenile" düğmesi (`refreshBtn`) 38 px idi → `touch.min`
# (SHP-13 h, d:G5-M 4e90137f). ⚠️ Sabit YÜKSELTİLMEZ: başka kolun yeni ihlali (Bİ'de net sayı tutsa bile) tabanla kapatılır.
# 2026-12-23 (R243 Bİ-7 · E:G4a INC-A-13, şeritte 114 → 113): 113 → 112. GatewayStatusPanel "↻" → `touch.min`; D:G5-M2'nin düşüşünden
# BAĞIMSIZ ikinci düşüş (iki şerit aynı tabandan birer ihlal giderdi; Bİ-7 çakışma çözümü, Y609 yalnız AŞAĞI).
# 2026-12-23 (R243 E:G5-H UX-076): 112 → 109. Hastalar ekranının kapsam sekmeleri (`segmentBtn` ×2) ve "daha fazla" (`loadMoreBtn`)
# → touch.min. ⚠️ Başka şeritlerin düşüşleriyle TOPLANIR (Y609 — Bİ adayda ölçer).
# 2026-12-23 (R243 E:G5b-5 K6): 109 → 108. Kabuk başlığındaki operatör çipi (`OperatorSwitcher` `cip`) → touch.min.
# 2026-12-23 (R243 E:G5b-5 SHP-13 h · UX-076): 108 → 93. Ayarlar ekranının 15 dokunulabiliri (`btnOutline` · `btnPrimary` · `autoBtn` · `testBtn` ·
# `copyRow` stilleri + "Düzenle" düğmesi `duzenleBtn`) → touch.min.
# A:G5b-2 UX-076 (PatientGate 5 öğe + Kontrol sekme / hedef çipi): 93 → 86
# 2026-12-24 (R243 D:G5b-4b SHP-10 / TEL-3): 86 → 75 (Bİ öncesi kendi tabanımda 93 → 82). Seans Geçmişi kart ızgarası → gruplu liste: eski kartın 11 küçük hedefi (üst şeritte
# `btnOutline` CSV / Seç · satırda PDF · çöp kutusu `iconBtn` · not kalemi / Kaydet / İptal yazıları) → touch.min (`ustDugme` · `satirDugme` · `digerBtn`).
# 2026-12-24 (R243 D:G5b-4b INC-A-12): 75 → 74 (kendi tabanımda 82 → 81). AI Geçmişi "Yenile" (`refreshBtn` + `dokunmaTabani`) → touch.min.
# 2026-12-24 (R243 D:G5b-4b UX-076): 74 → 73 (kendi tabanımda 81 → 80). AI Geçmişi "Geçmişi Sil" (85×16 yazı) başlıktan Seç kipine — `silBtn` touch.min.
# 2026-12-24 (R243 B:G7b INC-B-42): 73 → 71. AI Pro organ çipleri (`organChip`) ve "🎯 Yeniden Konumla" (`calBtn`) → touch.min.
# 2026-12-24 (R243 D:G6a2 INC-D-55): 71 → 70 (kendi tabanımda 73 → 72). `ExpandableText` kabı (Ayarlar bilgi değeri, AI Pro, seans ayrıntısı …) → touch.min.
# 2026-12-27 (sürüm 2.4.4 DA-22): 70 → 61. Kapı yalnız `styles` adlı stil nesnesini çözüyordu; `const s = StyleSheet.create(…)` yazan 5 dosyada
# tabanı OLAN 4 düğmeyi ihlal sayıyor, küçük olanı ayırt edemiyordu. Artık her stil nesnesi KENDİ adıyla çözülür (70 → 66). Geriye kalan
# gerçekten küçük 5 düğme — AI Geçmişi / AI Pro hekim değerlendirmesi (`AiReviewControls` Onayla · Reddet · Düzelt · Vazgeç · Kaydet, ~31 px)
# → touch.min (66 → 61).
# 2026-12-28 (sürüm 2.4.4 TG2b, yeni tasarım): 61 → 45. Kabuk menüsü, profil menüsü, bildirimler, bantlar ve operatör penceresi ortak parçalara geçti.
# 2026-12-28 (TG2b): 45 → 43. Ana Ekran'ın iş kartları ve bobin tablosu ortak parçalarda.
# 2026-12-28 (TG2c): 43 → 20. Yapay zekâ modülleri, AI Pro paneli ve kabin kalibrasyonu ortak parçalarda.
# 2026-12-28 (TG2b): 43 → 40. Seans ekranı ortak parçalarda (sekmeler, hedef düğmeleri, bobin satırları, kayıtlı ayarlar).
# 2026-12-28 (TG2c + TG2b birleşik): 20 → 13. Giriş, kayıt, sensör ve simülasyon ekranları da ortak parçalarda.
# 2026-12-28 (TG2e): Hastalar ve Geçmiş (seans + yapay zekâ) ortak parçalarda (`Button` / `ListRow` / `Tabs`, taban 44): kendi dalında 61 → 55.
# 2026-12-29 (DB2B, dallar birleşik): 13 → 7, kabuk dalının sonuyla 4, GK6 düzeltmelerinden sonra 3.
KALAN_IHLAL = 3
# Gerekçeli muafiyetler (perde/kart gibi dokunuş yutucular): `ScrollableModalCard`, `ActionMenu` ve kabuk menülerinin kartı `MenuPopup` (ikişer).
MUAF_SAYISI = 6


def _arayuz_kaynagi():
    """D5-F (K5-F P1): `frontend/ui/` İZLENEN ağaçtır — yoksa atla, `PEMF_CAPRAZ_KAYNAK_ZORUNLU=1`de DÜŞ.

    Eskiden modül düzeyi düz `skipif(not ….exists())` idi: zorunlu kipte de sessizce ATLIYORDU ve ağaca muhtaç
    OLMAYAN öz-testi (`test_kapi_gercekten_olcuyor`) de atlatıyordu. Artık yalnız ağacı OKUYAN yolda çağrılır.
    """
    capraz.atla_yoksa("frontend/ui/src/components/ui/IconButton.tsx", izlenen=True)


_DOKUNULABILIR = re.compile(r"<(Pressable|TouchableOpacity)\b(.*?)(?<!=)>", re.DOTALL)
_STIL_REF = re.compile(r"\b(\w+\.\w+)")
_STIL_NESNESI = re.compile(r"\bconst (\w+)\s*=\s*StyleSheet\.create\(")
#: TG2a: ölçüleri canlı parçalar stilini fabrikadan alır — `const createStyles = (d: Design) => StyleSheet.create({…})` +
#: `const s = useDesignStyles(createStyles)`. Stil hem fabrikanın hem kullanıldığı değişkenin adıyla çözülür.
_STIL_FABRIKASI = re.compile(r"\bconst (\w+)\s*=\s*\(\w+: Design\)\s*=>\s*StyleSheet\.create\(")
_FABRIKA_KULLANIMI = re.compile(r"\bconst (\w+)\s*=\s*useDesignStyles\((\w+)\)")
_TASARIM_TABANI = re.compile(r"\b(?:minHeight|height)\s*:\s*\w+\.control\.(?:min|main|input|row)\b")
_STIL_BASI = re.compile(r"\b(\w+)\s*:\s*\{")
_SAYI = re.compile(r"(minHeight|height|minWidth|width)\s*:\s*(\d+)")
_RS = re.compile(r"(minHeight|height|minWidth|width)\s*:\s*rs\(\s*(\d+)\s*\)")


def _stil_nesneleri(src: str) -> dict:
    """Dosyadaki HER `const <ad> = StyleSheet.create({...})` → `"<ad>.<stil>" -> gövde`.

    DA-22: nesnenin adı `styles` olmak zorunda değil (`s` yazan dosyalar var); aynı stil adı iki nesnede geçse de karışmaz.
    """
    adlar: dict[str, set] = {}
    for degisken, fabrika in _FABRIKA_KULLANIMI.findall(src):
        adlar.setdefault(fabrika, {fabrika}).add(degisken)
    return {
        f"{nesne}.{ad}": govde
        for m in [*_STIL_NESNESI.finditer(src), *_STIL_FABRIKASI.finditer(src)]
        for ad, govde in _stil_sozlugu(src[m.start() :]).items()
        for nesne in adlar.get(m.group(1), {m.group(1)})
    }


def _stil_sozlugu(src: str) -> dict:
    """`StyleSheet.create({...})` bloğunu parantez eşleyerek `ad -> gövde` sözlüğüne çevir."""
    i = src.find("StyleSheet.create(")
    if i < 0:
        return {}
    j = src.index("{", i)
    govde = src[j : _blok_sonu(src, j)]
    sozluk, pos = {}, 1
    # Yalnız nesnenin DOĞRUDAN çocukları: her stilin gövdesi atlanarak ilerlenir (tek satırlık `{ kok: { flex: 1 } }` dahil).
    while m := _STIL_BASI.search(govde, pos):
        pos = _blok_sonu(govde, m.end() - 1)
        sozluk[m.group(1)] = govde[m.end() - 1 : pos]
    return sozluk


def _blok_sonu(src: str, bas: int) -> int:
    """`src[bas] == "{"` → eşleşen `}`'nin BİR SONRASI."""
    derinlik = 0
    for k in range(bas, len(src)):
        derinlik += (src[k] == "{") - (src[k] == "}")
        if derinlik == 0:
            return k + 1
    return len(src)


def _yeterli_stil(govde: str) -> bool:
    if "touch.min" in govde or "touch.sm" in govde or _TASARIM_TABANI.search(govde):
        return True
    for m in _SAYI.finditer(govde):
        if int(m.group(2)) >= 44:
            return True
    for m in _RS.finditer(govde):
        if int(m.group(2)) >= 52:
            return True
    return False


def _kaynagi_tara(src: str):
    """Tek dosya: `(ihlal [(satır, etiket)], muaf sayısı)`."""
    ihlal, muaf = [], 0
    stiller = _stil_nesneleri(src)
    for m in _DOKUNULABILIR.finditer(src):
        props = m.group(2)
        if "dokunma-hedefi: muaf" in src[max(0, m.start() - 220) : m.start()]:
            muaf += 1
            continue
        if any(_yeterli_stil(stiller.get(ad, "")) for ad in _STIL_REF.findall(props)):
            continue
        if re.search(r"(minHeight|height)\s*:\s*touch\.", props):
            continue
        etiket = re.search(r'accessibilityLabel=\{?["`]([^"`}]{0,40})', props)
        ihlal.append((src[: m.start()].count("\n") + 1, etiket.group(1) if etiket else ""))
    return ihlal, muaf


def _tara():
    """(ihlal listesi, muaf sayısı) döndürür."""
    _arayuz_kaynagi()
    ihlal, muaf = [], 0
    for p in sorted(_PF.rglob("*.tsx")):
        if "__tests__" in p.parts:
            continue
        dosya_ihlali, dosya_muaf = _kaynagi_tara(p.read_text(encoding="utf-8"))
        ihlal += [f"{p.relative_to(_PF).as_posix()}:{satir} {etiket}".strip() for satir, etiket in dosya_ihlali]
        muaf += dosya_muaf
    return ihlal, muaf


def test_KRITIK_dokunma_hedefi_cırcırı_geri_gitmedi():
    """Sayı ARTTIYSA yeni ihlal girdi; AZALDIYSA sabiti düşürmeyi unuttunuz."""
    ihlal, _ = _tara()
    assert len(ihlal) == KALAN_IHLAL, (
        f"Dokunma hedefi ihlali sayısı {len(ihlal)}, sabit {KALAN_IHLAL}.\n"
        "ARTTIYSA: yeni eklenen dokunulabilir öğeye touch.min/touch.sm tabanı verin ya da\n"
        "ortak ilkeli (IconButton/Chip/Button) kullanın.\n"
        "AZALDIYSA: bu dosyadaki KALAN_IHLAL sabitini yeni sayıya düşürün.\n"
        "İlk 25 ihlal:\n" + "\n".join(ihlal[:25])
    )


def test_muafiyetler_gerekceli_ve_sayili():
    """Muafiyet ancak `// dokunma-hedefi: muaf (gerekçe)` yorumuyla verilir."""
    _, muaf = _tara()
    assert muaf == MUAF_SAYISI, f"Gerekçeli muafiyet sayısı {muaf}, sabit {MUAF_SAYISI}"


def test_ortak_ilkeller_tabani_kaynakta_tasiyor():
    """Cırcırın dayanağı: ilkellerin tabanı ölçekle AŞAĞI inmez.

    Chip: UX-076 (Y562, d:G5-M 2a4707b8) tabanı `touch.sm` (40) → `touch.min` (44) YÜKSELTTİ; kapı artık 44'ü arar
    (`minHeight: touch.sm`'ye geri dönüş KIRMIZI — dokunma hedefi KÜÇÜLMEZ). Davranış: components/ui/__tests__/UX076.target44.test.tsx.
    TG2a (Y786): aynı satır artık tasarımın `control.min`ini okur (telefonda 48, bilgisayarda 44; ≥ 44 olduğu aşağıda `design.ts`ten sayılır)
    """
    _arayuz_kaynagi()
    # INC-D-34 (erken inceleme D-G5-M2): çapa YORUMSUZ kaynakta ve stil satırının kendisi aranır — "touch.min" IconButton'ın
    # belge yorumunda da geçtiği için taban silinse de yeşil kalıyordu (boş çapa).
    for ad, beklenen in (
        ("IconButton.tsx", "olcu: { minWidth: touch.min, minHeight: touch.min }"),
        ("Chip.tsx", "olcu: { minHeight: d.control.min }"),
    ):
        src = (_PF / "components" / "ui" / ad).read_text(encoding="utf-8")
        kod = re.sub(r"//[^\n]*", "", re.sub(r"/\*.*?\*/", "", src, flags=re.S))
        assert beklenen in kod, f"{ad} dokunma tabanını bırakmış (yorum dışında `{beklenen}` yok)"
    tokens = (_PF / "theme" / "tokens.ts").read_text(encoding="utf-8")
    assert "Math.max(44, rs(44))" in tokens and "Math.max(40, rs(40))" in tokens, (
        "touch tabanı `rs()`e bırakılmış: 320 px'te 37/34 px'e düşer."
    )
    design = (_PF / "theme" / "design.ts").read_text(encoding="utf-8")
    olculer = {
        ad: [int(n) for n in re.findall(r"\d+", ifade)]
        for ad, ifade in re.findall(r"\b(min|main|input|row): px\(([^)]*)\)", design)
    }
    assert set(olculer) == {"min", "main", "input", "row"} and all(min(v) >= 44 for v in olculer.values()), olculer


def test_kapi_gercekten_olcuyor():
    """MUTASYON ÖZ-TESTİ: yeterli bir stil bozulunca tarayıcı onu ihlal sayıyor mu?"""
    assert _yeterli_stil("{ minHeight: touch.min }")
    assert _yeterli_stil("{ height: 44, width: 44 }")
    assert _yeterli_stil("{ minHeight: rs(52) }")
    assert not _yeterli_stil("{ minHeight: rs(40) }")  # 320 px'te 34 px
    assert not _yeterli_stil("{ paddingVertical: spacing.xs }")
    assert not _yeterli_stil("{ height: 32 }")


_ORNEK = """
<TouchableOpacity style={[%(ad)s.btn, x && %(ad)s.soluk]} onPress={() => git()}>
</TouchableOpacity>
const %(ad)s = StyleSheet.create({
  btn: { flexDirection: "row", %(olcu)s },
  soluk: { opacity: 0.5 },
});
"""


@pytest.mark.parametrize("ad", ["styles", "s", "stil"])
def test_DA22_stil_nesnesinin_adi_ne_olursa_olsun_olculur(ad):
    """`s` adlı stil nesnesi kör nokta idi: küçük düğme de büyük düğme de aynı (ihlal) görünüyordu."""
    assert _kaynagi_tara(_ORNEK % {"ad": ad, "olcu": "minHeight: touch.min"}) == ([], 0)
    assert _kaynagi_tara(_ORNEK % {"ad": ad, "olcu": "paddingVertical: rs(7)"}) == ([(2, "")], 0)


def test_DA22_iki_stil_nesnesi_birbirine_karismaz():
    """Aynı stil adı iki nesnede: düğme KENDİ nesnesinin ölçüsüyle değerlendirilir."""
    kucuk = _ORNEK % {"ad": "s", "olcu": "paddingVertical: rs(7)"}
    buyuk = _ORNEK % {"ad": "styles", "olcu": "minHeight: touch.min"}
    assert _kaynagi_tara(buyuk + kucuk)[0] == [(buyuk.count("\n") + 2, "")]
    assert _kaynagi_tara(kucuk + buyuk)[0] == [(2, "")]


def test_DA22_ic_nesne_stil_sayilmaz():
    """Stilin içindeki nesne (`shadowOffset: {…}`) ayrı bir stil değildir; tek satırda da doğrudan çocuklar okunur."""
    src = "const s = StyleSheet.create({ a: { shadowOffset: { width: 0 }, height: 4 }, b: { flex: 1 } });"
    assert _stil_nesneleri(src) == {"s.a": "{ shadowOffset: { width: 0 }, height: 4 }", "s.b": "{ flex: 1 }"}


_FABRIKALI = """
  const st = useDesignStyles(createStyles);
<Pressable style={[st.btn, on && st.soluk]} onPress={() => git()}>
</Pressable>
const createStyles = (d: Design) =>
  StyleSheet.create({
    btn: { flexDirection: "row", %s },
    soluk: { opacity: 0.5 },
  });
"""


@pytest.mark.parametrize(
    "olcu, ihlal",
    [
        ("minHeight: d.control.min", []),
        ("minHeight: d.control.row", []),
        ("minHeight: d.space.xxl", [(3, "")]),
        ("gap: d.control.min", [(3, "")]),
    ],
)
def test_TG2a_stil_FABRIKASI_kullanan_parca_da_olculur(olcu, ihlal):
    """Yeni parçaların stili `useDesignStyles(createStyles)`dan gelir: kapı onu göremezse büyük düğme de küçük düğme de ihlal sayılırdı."""
    assert _kaynagi_tara(_FABRIKALI % olcu) == (ihlal, 0)


def test_DA22_uretimdeki_her_stil_nesnesi_cozuluyor():
    """Kaynakta `StyleSheet.create` yazan her dosya için en az bir stil çözülür (yeni bir yazım biçimi kapıyı sessizce kör etmesin)."""
    _arayuz_kaynagi()
    cozulemeyen = []
    for p in sorted(_PF.rglob("*.tsx")):
        src = p.read_text(encoding="utf-8")
        adet = len(
            re.findall(r"StyleSheet\.create\(", re.sub(r"//[^\n]*", "", re.sub(r"/\*.*?\*/", "", src, flags=re.S)))
        )
        adlar = {ad.split(".")[0] for ad in _stil_nesneleri(src)}
        if "__tests__" not in p.parts and len(adlar) < adet:
            cozulemeyen.append(f"{p.relative_to(_PF).as_posix()}: {adet} nesne, çözülen {sorted(adlar)}")
    assert not cozulemeyen, "\n".join(cozulemeyen)
