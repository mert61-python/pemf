# Author: mertaygn, cglrgrkn
"""GRAFİK/KAMERA KATMANI KAPISI  [S7 adım 7, 2026-09-04 responsive denetimi].

ÖLÇÜLEN DURUM:
  · `RealtimeChart` eksen boşlukları SABİTTİ (left 60, right 60): 320 px'lik telefonda çizim alanı
    200 px'e düşüyordu ve sıcaklık ekseni kapalıyken sağda 60 px boş duruyordu.
  · Seans detayı sıcaklık grafiği `viewBox="0 0 720 260"` + `width="100%"` ile çiziliyordu; 360 px'lik
    telefonda her şey 0,5 ölçekle küçülüp 11 px'lik eksen yazıları 5-6 px'e iniyordu (okunmuyordu).
  · Sensör ekranı grafiği 1200 px ile kapaklanıyordu.

BU KAPI kaynak-düzeyi ÇIPALARI kilitler; DAVRANIŞ jest ile ölçülür:
  · frontend/ui/src/components/visual/__tests__/chartLayout.test.ts (saf hesaplar)
  · frontend/ui/src/components/domain/__tests__/SessionDetailModal.tempChart.test.tsx (ölçülen genişlik)
  · frontend/ui/src/utils/__tests__/cameraBox.test.ts (oran kilidi)

⚠️ NEDEN KAYNAK ÇIPASI DA GEREKLİ (ölçüldü): saf hesap testleri, bileşenin o hesabı KULLANMAYI
bırakmasını yakalayamıyor. Grafiğin `hesaplaPad(...)` çağrısı elle sabit PAD'e geri
çevrildiğinde jest süiti YEŞİL kalıyordu; bağlantıyı bu dosya kilitler.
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
    capraz.atla_yoksa("frontend/ui/src/components/visual/chartLayout.ts", izlenen=True)


def _oku(bagil: str) -> str:
    """Kaynağı YORUMLARI SÖKÜLMÜŞ olarak döndürür.

    ⚠️ 2026-09-12'de ölçüldü: ADIM 4'te `kameraKutusu(onizlemeW…)` çağrısını ANAN iki açıklama
    yorumu eklendi ve bu dosyadaki sayaç 2 → **4** oldu. Çağrı sayısı hiç değişmemişti; kapı
    yorum metnini sayıyordu. (Bu depoda "yorum kapıyı kandırdı" hatasının beşinci tekrarı —
    bkz. [[pemf-eksik-taramasi-2026-08-22]].) Soyucu string literalleri AYNEN korur, yalnız
    gerçek yorumları söker; dolayısıyla `"data:image/jpeg"` gibi çıpalar etkilenmez.
    """
    from pemf_testkit.c_strip import c_soy

    return c_soy((_PF / bagil).read_text(encoding="utf-8"))


def test_KRITIK_realtime_grafik_bosluklari_genislikten_turer():
    # TG2b: ne çizileceği tek yerde (`chartModel`) hesaplanır; tuval ve SVG aynı sonucu çizer.
    model = _oku("components/visual/chartModel.ts")
    assert model.count("hesaplaPad(width, fontSize,") == 1, (
        "Eksen boşlukları hesaplaPad'den gelmeli (sabit PAD 320 px'te çizim alanını 200 px'e düşürüyordu)."
    )
    src = _oku("components/visual/RealtimeChart.tsx")
    assert src.count("chartModel({") == 1 and "paint(ctx, model," in src and "<SvgChart model={model}" in src, (
        "Web ve native dallarının İKİSİ de aynı chartModel sonucunu çizmeli."
    )
    for kaynak in (model, src):
        assert not re.search(r"\bleft:\s*\d", kaynak) and not re.search(r"\bright:\s*\d", kaynak), (
            "sabit PAD geri gelmiş"
        )


def test_KRITIK_web_tuvali_DPR_ile_kurulur():
    src = _oku("components/visual/RealtimeChart.tsx")
    assert "canvasBoyutla(" in src, "web tuvali DPR ölçeklemesi olmadan bulanık çizer"
    assert "devicePixelRatio" in src


def test_KRITIK_seans_sicaklik_grafigi_olculen_genislikte():
    src = _oku("components/domain/SessionMeasureChart.tsx")  # TG2e: grafik kendi dosyasında
    assert "const width = 720" not in src and "setWidth(" in src, (
        "Seans grafiği sabit 720 px viewBox'a dönmüş: 360 px telefonda eksen yazıları 5-6 px'e düşer."
    )
    # OYZ4: OTB T-11 (cf2793ed) grafiği sıcaklık + MLX için parametreledi — testID artık varsayılan değer (`testID = "…"`); sözleşme AYNI.
    pencere = _oku("components/domain/SessionDetailModal.tsx")
    assert re.search(r'<SessionMeasureChart[^>]*testID="seans-sicaklik-grafigi"', pencere) and "onLayout" in src


def test_sensor_grafigi_sabit_kapakla_sinirlanmiyor():
    src = _oku("screens/SensorMonitorScreen.tsx")
    assert "Math.min(chartW, 1200)" not in src, "1200 px kapağı geri gelmiş"


def _kodu(src: str) -> str:
    """Yorum satırlarını eler. (Sözleşmenin KENDİSİ yorumlarda geçiyor; ilk sürüm onları ihlal saydı.)"""
    ayik = []
    for satir in src.splitlines():
        kirp = satir.strip()
        if kirp.startswith("//") or kirp.startswith("*") or kirp.startswith("/*"):
            continue
        ayik.append(satir.split("//")[0])
    return "\n".join(ayik)


def test_kamera_kutusu_oran_kilidi_tek_kaynakta():
    src = _oku("utils/cameraBox.ts")
    assert "kameraKutusu" in src and "kareOrani" in src
    # aspectRatio + maxHeight birleşimi oranı bozar; kutu AÇIK px hesaplanmalı.
    assert "aspectRatio" not in _kodu(src), (
        "Oran kilidi aspectRatio'ya dönmüş: maxHeight ile birlikte genişlik %100 kalır ve "
        "oran yine bozulur (organ işaretleri canlı görüntüyle kayar)."
    )


def test_KRITIK_canli_kamera_kutulari_oran_kilidine_bagli():
    """Saf hesap testleri, bileşenin o hesabı KULLANMAYI bırakmasını yakalayamaz (ölçüldü)."""
    aihub = _oku("screens/AiHubScreen.tsx")
    assert aihub.count("kameraKutusu(onizlemeW") == 2, (
        "AI Hub'ın İKİ canlı modülü (VisionModule, CatOrganModule) de kutu oran kilidini kullanmalı."
    )
    aipro = _oku("components/domain/AiProPanel.tsx")
    assert "kameraKutusu(kutuW" in aipro, "AI Pro paneli kutu oran kilidini bırakmış"
    assert "height: rs(200), backgroundColor" not in aipro, "camBox sabit yüksekliğe dönmüş"


def test_kare_boyutu_alanlari_istemci_tiplerinde_var():
    """Backend yalnız-ek alanları istemci tipinde tanımlı olmalı (yoksa okunmaz)."""
    assert "imageW?: number;" in _oku("context/LiveDataContext.tsx")
    assert "image_w?: number;" in _oku("components/domain/AiProPanel.tsx")
    assert "image_w?: number;" in _oku("screens/AiHubScreen.tsx")


def test_KPI_mod_adlari_cubugun_USTUNE_BINMEZ():
    """Pasta grafiğinin lejantı SVG içinde sabit yerde çizilip pastanın üzerine biniyordu. Yeni tasarımda (s. 60) mod adı RN metnidir ve çubukla
    aynı satırda KENDİ sütunundadır; uzun ad satırın tamamını alır, çubuk altına iner (davranış: SessionModeShares.test.tsx)."""
    src = _oku("components/domain/SessionModeShares.tsx")
    assert "chart-kit" not in src and "react-native-svg" not in src, "mod dağılımı yeniden SVG içinde çiziliyor"
    assert "stacked ? s.grow : s.nameColumn" in src, "mod adı kendi sütununu kaybetmiş (çubuğun üzerine biner)"
