# -*- coding: utf-8 -*-
# Author: mertaygn
"""GÖRSEL SAHNE KAYNAK ÇIPALARI — AI Hub planı, ADIM 4 / G9.

===============================================================================
NEDEN KAYNAK ÇIPASI DA GEREKLİ
===============================================================================
`ImageStage.test.tsx` bileşenin DAVRANIŞINI ölçer; bu dosya bileşenin EKRANLARDA GERÇEKTEN
KULLANILDIĞINI ölçer. İkisi ayrı sorulardır ve bu depoda ikincisi bir kez ihmal edildiğinde
kapı sessizce anlamını yitirdi (`test_responsive_chart_gate.py` dosya başlığındaki not:
"saf hesap testleri, bileşenin o hesabı KULLANMAYI bırakmasını yakalayamıyor").

⚠️ YORUMLAR SÖKÜLÜR. 2026-09-12'de bizzat ölçüldü: `kameraKutusu(onizlemeW…)` çağrısını ANAN iki
açıklama yorumu `test_responsive_chart_gate.py`deki sayacı 2 → 4 yaptı; çağrı sayısı hiç
değişmemişti. Bu depoda "yorum kapıyı kandırdı" hatasının beşinci tekrarı.
"""

from __future__ import annotations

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
    capraz.atla_yoksa("frontend/ui/src/components/ui/ImageStage.tsx", izlenen=True)


#: `<ImageStage` beklenen sayısı — 5 AI Hub modülü + PetOwner ekranı (aynı dosyada) + 2.4.4 TG2c: Patoloji (ısı haritaları kendi `<Image>`
#: listesinden sahneye geçti).
#: ⚠️ SABİT SAYAÇ, ">= 1" DEĞİL: bir modül sessizce eski `<Image>`a geri dönerse yalnız O modülde
#: girdi kaybolur ve arıza tek bir sekmede yaşamaya devam eder (bu deponun tekrar eden sınıfı).
BEKLENEN_SAHNE_SAYISI = 7


def _kod(bagil: str) -> str:
    """Kaynağı YORUMLARI SÖKÜLMÜŞ döndürür (string literalleri aynen korunur)."""
    from pemf_testkit.c_strip import c_soy

    return c_soy((_PF / bagil).read_text(encoding="utf-8"))


# ============================================================================
# 1. ⚠️ ASIL KAPI — ESKİ TERNARY GERİ GELMEZ
# ============================================================================


def test_KRITIK_GIRDIYI_SILEN_ternary_GERI_GELMEDI():
    """⚠️ SAHİBİN 1. ŞİKÂYETİNİN KAYNAĞI, birebir bu satırdı (BEŞ kopya):

        source={{ uri: result?.image_base64 ? `data:...` : imageUri }}

    Sonuç gelir gelmez kullanıcının fotoğrafı ekrandan siliniyor ve bir daha erişilemiyordu.
    ⚠️ Fantom/petri'de sunucu `image_base64`'ü `no_detection` yolunda da gönderdiği için ternary
    GİRDİ dalına **asla** düşmüyordu — yani girdi hiçbir koşulda geri gelmiyordu.

    MUTASYON: bir modülde `<ImageStage>`u eski `<Image>` ternary'sine çevir → KIRMIZI.
    """
    src = _kod("screens/AiHubScreen.tsx")
    assert "result?.image_base64 ?" not in src, (
        "GIRDIYI SILEN ternary geri gelmis: sonuc gelince kullanicinin fotografi kayboluyor"
    )


def test_KRITIK_bes_modul_ve_petowner_SAHNEYI_kullaniyor():
    """MUTASYON: `BEKLENEN_SAHNE_SAYISI`yı bozmadan bir `<ImageStage>`u kaldır → KIRMIZI."""
    src = _kod("screens/AiHubScreen.tsx")
    n = src.count("<ImageStage")
    assert n == BEKLENEN_SAHNE_SAYISI, (
        f"<ImageStage> sayisi {n}, beklenen {BEKLENEN_SAHNE_SAYISI} "
        "(6 AI Hub modulu + PetOwner). Bir modul eski gosterime dondurulmus olabilir."
    )


def test_KRITIK_sahne_sayfalari_TEK_KAYNAKTAN_gelir():
    """Her `<ImageStage>` sayfalarını `sahneSayfalari()` ile üretmeli.

    ⚠️ Bir modül sayfaları elle kurarsa girdi-değiştirme kuralı (yerel dosya) ve boş-panel
    filtresi orada UYGULANMAZ; arıza yalnız o sekmede sessizce yaşar.
    """
    src = _kod("screens/AiHubScreen.tsx")
    assert src.count("sahneSayfalari(result, imageUri)") == BEKLENEN_SAHNE_SAYISI, (
        "sayfalar TEK KAYNAKTAN uretilmiyor — bir modul kendi listesini kuruyor olabilir"
    )


# ============================================================================
# 2. ⚠️ ORAN KİLİDİ TEK KAYNAKTA (§5 yeniden pinleme)
# ============================================================================


#: `ImageStage` içindeki meşru `kameraKutusu()` çağrı sayısı — İKİ AYRI ÇİZİM YÜZEYİ.
#:  1) satır içi galeri kutusu (kapsayıcı genişliğine oturur, ÜST KATMAN burada çizilir)
#:  2) tam ekran taban ölçüsü (modal görünümüne sığdırır; üzerine İŞARET ÇİZİLMEZ)
#: ⚠️ Sayı 1'DEN 2'YE 2026-09-12'de ÇIKARILDI (tam ekran foto-görüntüleyici yazımıyla).
#: Kapının gerekçesi "iki kutu = işaret kayması"ydı; bu YALNIZ AYNI yüzeyde iki kutu için
#: geçerlidir. İki yüzey ayrı olduğundan risk, sayaçla değil aşağıdaki `ustKatman?.(` == 1
#: kapısıyla karşılanır: üst katman YALNIZ ölçülmüş satır-içi kutuda çizilebilir.
BEKLENEN_KAMERA_KUTUSU_SAYISI = 2


def test_KRITIK_oran_kilidi_sahnede_SABIT_SAYIDA_cagri():
    """`ImageStage` kutuyu `kameraKutusu()` ile hesaplar — SAYI SABİTTİR.

    ⚠️ ÜÇÜNCÜ bir çağrı, aynı yüzey için ikinci bir kutu demektir ve üzerine çizilen
    organ/tümör işaretleri taban görüntüyle kayar (tıbbi karar ekranı).

    MUTASYON: kutuyu `{width: kapW, height: tavanY}` ile elle kur → KIRMIZI (sayı düşer).
    """
    src = _kod("components/ui/ImageStage.tsx")
    n = src.count("kameraKutusu(")
    assert n == BEKLENEN_KAMERA_KUTUSU_SAYISI, (
        f"ImageStage'de kameraKutusu( sayisi {n}, beklenen {BEKLENEN_KAMERA_KUTUSU_SAYISI}"
    )


def test_KRITIK_canli_kamera_kutulari_DOKUNULMADI():
    """⚠️ Canlı kamera kutusu AYRI bir sorundur ve refaktörde kaybolmamalı.

    Galeri sonuç panellerini gezer; canlı önizleme ise kamera karesi + üzerine bindirilen
    organ işaretlerini hizalar. İkisi karıştırılırsa canlı görüntüde işaretler kayar.
    """
    aihub = _kod("screens/AiHubScreen.tsx")
    assert aihub.count("kameraKutusu(onizlemeW") == 2, (
        "canli modullerin (VisionModule, CatOrganModule) oran kilidi kaybolmus"
    )
    aipro = _kod("components/domain/AiProPanel.tsx")
    assert "kameraKutusu(kutuW" in aipro, "AI Pro paneli kutu oran kilidini birakmis"


def test_KRITIK_sahnede_aspectRatio_YASAK():
    """⚠️ `aspectRatio` + `maxHeight` birlikte oranı BOZAR: maxHeight yüksekliği kırpınca
    genişlik %100 kalır. Kutu AÇIK px hesaplanmalı — yasak `cameraBox.ts`te zaten vardı,
    yeni bileşene de genişletildi.

    MUTASYON: kutuya `aspectRatio: oran` ekle → KIRMIZI.
    """
    src = _kod("components/ui/ImageStage.tsx")
    assert "aspectRatio" not in src, "ImageStage aspectRatio kullaniyor -> oran kilidi bozulur, isaretler kayar"


def test_KRITIK_ORAN_KILITLI_gorsel_YUZDE_olcu_almaz():
    """Oran-kilitli taban görsel AÇIK SAYISAL kutu almalı.

    ⚠️ Yüzde ölçü, üst katmanın (organ işaretleri) taban görselden FARKLI bir kutuya oturmasına
    yol açar — G10'un yasakladığı tam durum.

    ⚠️ TEK İSTİSNA `olcumsuzGorsel`: ölçüm gelmeden çizilen yedek kare. Orada kutu HENÜZ
    BİLİNMİYOR (yüzde vermekten başka seçenek yok) ve ÜST KATMAN ÇİZİLMİYOR, dolayısıyla hizalama
    sorunu doğmaz. Bu istisnanın bedeli aşağıdaki ikinci iddiayla ödeniyor: üst katman YALNIZ
    ölçülmüş dalda çağrılabilir.
    ⚠️ Kural ilk yazımda kaba bir "hiçbir yerde yüzde olmasın" biçimindeydi ve yedek çizimi
    (sahada görselin HİÇ görünmemesini düzelten şey) engelledi — kapı, gerekçesine göre daraltıldı.
    """
    src = _kod("components/ui/ImageStage.tsx")

    # İstisna satırını ayıkla, kalan her yerde yüzde-ölçü YASAK.
    kalan = "\n".join(s for s in src.splitlines() if "olcumsuzGorsel" not in s)
    assert 'width: "100%", height: "100%"' not in kalan, (
        "oran-kilitli gorsel yuzde olcu aliyor -> ust katman FARKLI kutuya oturur"
    )
    assert "width: '100%', height: '100%'" not in kalan

    # ⚠️ ÜST KATMAN YALNIZ ÖLÇÜLMÜŞ DALDA: yedek dalda çizilseydi, bilinmeyen bir kutuya
    # oturur ve işaretler kayardı (istisnanın bedeli tam olarak budur).
    # Sahne `kutu`yu, tam ekran görünüm `tamOlcu`yu verir; ikisi de ölçülmüş kutudur.
    cagrilar = re.findall(r"ustKatman\?\.\((\w+)", src)
    assert cagrilar == ["kutu", "tamOlcu"], f"ustKatman olcumsuz bir dalda da cizilmis olabilir: {cagrilar}"
    for kutu, dal in (("kutu", "{kutu ? ("), ("tamOlcu", "{tamOlcu ? (")):
        cagri = src.index(f"ustKatman?.({kutu}")
        ac = src.rindex(dal, 0, cagri)
        assert not re.search(r"\)\s*:\s*\(", src[ac:cagri]), f"ustKatman({kutu}) olcumsuz dala kaymis"


# ============================================================================
# 3. YORUM TUZAĞINA KARŞI KANIT
# ============================================================================


def test_KRITIK_kapi_YORUMLA_kandirilamaz():
    """⚠️ KARŞIT KANIT: bu dosyanın sayaçları yorum metnini SAYMAMALI.

    `ImageStage.tsx` kendi başlığında `kameraKutusu()` ifadesini ANIYOR; yorum sökülmeseydi
    yukarıdaki "== 1" kapısı 2 sayar ve SAHTE KIRMIZI verirdi (aynı tur içinde
    `test_responsive_chart_gate.py`de bizzat yaşandı: 2 → 4).
    """
    ham = (_PF / "components" / "ui" / "ImageStage.tsx").read_text(encoding="utf-8")
    assert ham.count("kameraKutusu(") > BEKLENEN_KAMERA_KUTUSU_SAYISI, "onkosul kayboldu: baslikta artik anilmiyor"
    assert _kod("components/ui/ImageStage.tsx").count("kameraKutusu(") == BEKLENEN_KAMERA_KUTUSU_SAYISI
