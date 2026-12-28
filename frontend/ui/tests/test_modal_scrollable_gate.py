# Author: mertaygn, cglrgrkn
"""MODAL KAYDIRILABİLİRLİK KAPISI  [S5 adım 12, 2026-09-04 responsive denetimi].

ÖLÇÜLEN DURUM: ortalanmış modallar yüzde tabanlı `maxHeight` ile kuruluydu ve gövdeleri düz
`View`'dı. Yoga'da çocukların varsayılan `flexShrink` değeri 0 olduğu için içerik tavanı aşınca
KIRPILIYOR, kaydırma da olmadığı için kartın ALTINDAKİ eylem satırına (Onayla ve Başlat / Anladım /
Kaydet) hiçbir şekilde ulaşılamıyordu. 8 bobinli AI önerisinde ve yatay telefonda (yükseklik
360-430) hekim onayı fiilen imkânsızdı (ekranB-10, kapsam-4, kabuk-4).

SÖZLEŞME: `<Modal` çizen her kaynak dosya ya
  (a) `ScrollableModalCard` kullanır (ortak ilkel: mutlak maxHeight + gövde ScrollView + SABİT
      eylem satırı + iOS klavye kaçınması), ya da
  (b) kendi içinde HEM `<ScrollView` HEM bir yükseklik tavanı (`maxHeight`) taşır.

⚠️ Bu bir YAPISAL kapıdır: davranışı jest testleri ölçer
   (AiSpecApprovalModal.test.tsx, observationNoteGuard.test.tsx, BackupPassphraseDialog.test.tsx).
"""

import re

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok

_KOK = kok()
_PF = _KOK / "frontend" / "ui" / "src"

# Ortak ilkelin KENDİSİ: sözleşmeyi o tanımlar, kendi kendini doğrulamaz.
_ILKEL = "components/ui/ScrollableModalCard.tsx"

# Kabuk (AppShell) modalları: "Daha Fazla" alt sayfası ve bildirim paneli. Kendi maxHeight'leri
# pencere yüksekliğinden hesaplanır ve içlerinde ScrollView vardır → (b) dalından geçerler.


@pytest.fixture(autouse=True)
def _arayuz_kaynagi():
    """D5-F (K5-F P1): `frontend/ui/` İZLENEN ağaçtır — yoksa atla, `PEMF_CAPRAZ_KAYNAK_ZORUNLU=1`de DÜŞ.

    Eskiden modül düzeyi düz `skipif(not ….exists())` idi: zorunlu kipte de sessizce ATLIYORDU (D4.04 sınıfı; klasör
    taşıması yayın makinesinde bu kapıyı susturuyordu). Dosyadaki HER test bu ağacı okur.
    """
    capraz.atla_yoksa("frontend/ui/src/components/ui/ScrollableModalCard.tsx", izlenen=True)


def _modal_dosyalari():
    for p in sorted(_PF.rglob("*.tsx")):
        if "__tests__" in p.parts:
            continue
        bagil = p.relative_to(_PF).as_posix()
        if bagil == _ILKEL:
            continue
        src = p.read_text(encoding="utf-8")
        if "<Modal" in src:
            yield bagil, src


#: (c) TAM-EKRAN GÖRÜNTÜLEYİCİLER — kaydırma yerine PAN/ZOOM kullanan, denetimleri SABİT
#: başlıkta duran modallar. Kapının gerekçesi "eylem satırı katlamanın altında kalır"dır;
#: burada eylem satırı ÜSTTE ve sabittir, altında kalacak bir şey yoktur.
#:
#: ⚠️ BU BİR MUAFİYET DEĞİL, FARKLI BİR SÖZLEŞMEDİR ve bedeli ödenir:
#:   1) `_kapat_sabit_mi()` kapat düğmesinin kaydırılabilir/büyüyebilir gövdeden ÖNCE
#:      çizildiğini KAYNAKTAN doğrular (aşağıda),
#:   2) davranışı jest ölçer: `ImageStage.test.tsx` → "kisa ekranda KAPAT erisilebilir".
#: Liste BİLEREK kısa: yeni bir dosya eklemek, iki kapıyı da geçmeyi gerektirir.
_TAM_EKRAN_GORUNTULEYICILER = {"components/ui/ImageStage.tsx"}


def _kapat_sabit_mi(src: str) -> bool:
    """Kapat denetimi, içerik alanından ÖNCE mi çiziliyor (yani sabit başlıkta mı)?

    ⚠️ Sıra ÖNEMLİ: kapat düğmesi içerik alanının ARDINDAN çizilirse, içerik büyüdüğünde
    ekranın dışına itilir — kapının önlemek istediği durumun ta kendisi.
    """
    # I18N: metin kataloğa taşındı — ölçüt GEVŞEMEDİ, yer değiştirdi (aynı IconButton, etiketi `t("ortak.kapat")`).
    i_kapat = src.find('label={t("ortak.kapat")}')
    i_icerik = src.find("panHandlers")
    return 0 <= i_kapat < i_icerik


def test_KRITIK_her_modal_kisa_ekranda_kaydirilabilir():
    """Kaydırılamayan modalın eylem satırına yatay telefonda ULAŞILAMAZ."""
    ihlal = []
    for bagil, src in _modal_dosyalari():
        ortak = "ScrollableModalCard" in src
        kendi = "<ScrollView" in src and "maxHeight" in src
        goruntuleyici = bagil in _TAM_EKRAN_GORUNTULEYICILER and _kapat_sabit_mi(src)
        if not (ortak or kendi or goruntuleyici):
            ihlal.append(bagil)
    assert not ihlal, (
        "Modal ne ScrollableModalCard kullanıyor ne de kendi ScrollView+maxHeight'ini taşıyor; "
        "kısa ekranda eylem satırına ulaşılamaz:\n" + "\n".join(ihlal)
    )


def test_ortak_ilkel_govdeyi_daraltilabilir_tutar():
    """`flexShrink: 1` olmadan ScrollView maxHeight'i AŞAR — ekranB-10'un kök nedeni buydu."""
    src = (_PF / "components" / "ui" / "ScrollableModalCard.tsx").read_text(encoding="utf-8")
    govde = re.search(r"body:\s*\{[^}]*\}", src)
    assert govde, "ScrollableModalCard'da `body` stili bulunamadı (yeniden adlandırıldıysa kapı güncellenmeli)"
    assert "flexShrink: 1" in govde.group(0), (
        "Gövde ScrollView'ı flexShrink:1 taşımıyor: Yoga varsayılanı 0 olduğundan içerik "
        "maxHeight'i aşıp kırpılır ve eylem satırı ekran dışında kalır."
    )


def test_ortak_ilkel_tavani_MUTLAK_hesaplar():
    """Yüzde tavan çentikli/yatay cihazda kartı ekran dışına taşırıyordu."""
    src = (_PF / "components" / "ui" / "ScrollableModalCard.tsx").read_text(encoding="utf-8")
    assert "insets.top" in src and "insets.bottom" in src, (
        "Kart tavanı güvenli alanları düşmüyor — yüzde hesabına dönülmüş olabilir."
    )
    assert 'maxHeight: "88%"' not in src and "maxHeight: '88%'" not in src


def test_onay_ve_yukseltme_modallari_ortak_ilkeli_kullanir():
    """Bu iki modal S5'te ortak ilkele taşındı; geri alınırsa kapı uyarır."""
    for bagil in ("components/domain/AiSpecApprovalModal.tsx", "components/UpgradeModal.tsx"):
        src = (_PF / bagil).read_text(encoding="utf-8")
        assert "ScrollableModalCard" in src, f"{bagil} ortak modal ilkelini bırakmış"


def test_KRITIK_tam_ekran_goruntuleyicide_KAPAT_SABIT():
    """⚠️ MUAFİYETİN BEDELİ: (c) dalına giren her dosya, kapat denetimini içerik alanından
    ÖNCE çizmek ZORUNDA.

    MUTASYON: `ImageStage.tsx`te `<IconButton label="Kapat">`u pan alanının ALTINA taşı →
    KIRMIZI (ve o hâlde modal gerçekten kısa ekranda kapatılamaz hâle gelirdi).
    """
    for bagil in sorted(_TAM_EKRAN_GORUNTULEYICILER):
        src = (_PF / bagil).read_text(encoding="utf-8")
        # I18N: kapat etiketi kataloğa taşındı — kaynak anahtarı kullanıyor + TR birebir "Kapat" + EN dolu (ölçüt gevşemedi).
        # İşlev içinde içe aktarım: meta kapılar (D404) asgari ağaca yalnız cross.py + c_strip.py kopyalar.
        from pemf_testkit import i18n_helper as iy

        iy.metin_kapisi("frontend/ui/src/" + bagil, "ortak.kapat", "Kapat")
        assert 'label={t("ortak.kapat")}' in src, f"{bagil}: kapat denetimi YOK -> modal kapatilamaz"
        assert _kapat_sabit_mi(src), (
            f"{bagil}: kapat denetimi icerik alanindan SONRA ciziliyor -> icerik buyudugunde "
            "ekran disina itilir (kapinin onlemek istedigi durum)"
        )
