# -*- coding: utf-8 -*-
# Author: mertaygn
"""SENSÖR KABLOLAMA MODELİ — "bir hatta tek sensör taksam çalışır mı?" sorusunun KANITI.

SAHİP SORUSU 2026-09-10: *"o I2C2 hattına bir sensör de taksam düzgün çalışmalı, çalışıyor
mu, ister manyetik ister sıcaklık"*

C bu depoda DERLENMEZ → "çalışıyor" demek kanıt değildir. Bu dosya `pemf_sensor.c`'nin
durum makinesini Python'da MODELLER ve üç kablolamayı da koşturur. Aynı teknik depoda
zaten var: `test_stm_unipolar_ayna.py` DDS ISR'ını böyle modelliyor.

⚠️ MODEL SESSİZCE AYRIŞMASIN: aşağıdaki yapısal testler, modelin dayandığı üç kararın
kaynakta GERÇEKTEN durduğunu doğrular (yok olan cihazın atlanması, yokluğunun hata
sayılmaması, turun eksik de olsa tamamlanması). Biri kaldırılırsa model değil KAPI kırılır.

⚠️ BU DOSYA BİR ÖZ-DÜZELTMENİN ÜRÜNÜ. Varlık tespitini eklerken sahibe "yok olan sıcaklık
sensörü her ~5 saniyede hat kurtarma tetikler ve aynı hattaki çalışan manyetik sensörü
sakatlar" demiştim. Model bunu ölçtü ve **YANLIŞ** çıktı: `ardisik_hata` HAT BAŞINA tutulur
ve BAŞARILI her işlem onu sıfırlar, dolayısıyla manyetik okuma çalışırken sayaç 1→0 salınır
ve eşiğe asla ulaşmaz. Sahip kablolaması düzeltmeden ÖNCE de çalışıyordu.

Varlık tespitinin gerçek faydası üç kalem, hepsi hijyen/teşhis:
  1. her turda boşa giden bir I2C işlemi (bütçe + bus gürültüsü),
  2. `i2c_hata` teşhis sayacı takılı olmayan cihaz için sonsuza kadar artar → gerçek arıza
     göstergesi olmaktan çıkar (tezgâh kabul kriteri "sayaç 0" idi),
  3. TAMAMEN BOŞ hatta hiç başarı olmadığı için eşik AŞILIR ve boşuna kurtarma koşar.

Ders: "çalışmıyor" iddiası da "çalışıyor" iddiası kadar ölçüm ister. Bu model ikisini de
ölçüyor (bkz. `test_BELGELENMIS_DAVRANIS_calisan_cihaz_sayaci_SIFIRLAR`).
"""

from __future__ import annotations

import io
import re

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok

KOK = kok()
SRC = KOK / "firmware" / "stm32_pemf" / "Core" / "Src" / "pemf_sensor.c"


def _firmware_kaynagi():
    """D5-F (K5-F P2): `firmware/` İZLENEN ağaçtır — yoksa atla, `PEMF_CAPRAZ_KAYNAK_ZORUNLU=1`de DÜŞ.

    Eskiden modül düzeyi düz `skipif(not ….exists())` idi: zorunlu kipte de sessizce ATLIYORDU ve kaynağa muhtaç OLMAYAN
    saf model / karşıt testleri de atlatıyordu (D5.48 sınıfı). Artık yalnız kaynağı OKUYAN testler çağırır.
    """
    capraz.atla_yoksa("firmware/stm32_pemf/Core/Src/pemf_sensor.c", izlenen=True)


#: Kaynaktaki `I2C_KURTARMA_ESIGI` — kaç ardışık hatadan sonra hat kurtarma tetiklenir.
KURTARMA_ESIGI = 5


class HatModeli:
    """`pemf_sensor.c` `hat_ilerlet()` durum makinesinin modeli.

    Yalnız KARAR AKIŞINI modeller (I2C registre işlemleri değil): hangi durum hangi
    koşulda atlanır, hata sayacı ne zaman artar, tur ne zaman tamamlanır.
    """

    def __init__(self, sicaklik_var: bool, alan_var: bool, sicaklik_bozuk: bool = False):
        # `sicaklik_adres` / `mag_adres`: 0 = o hatta o cihaz YOK
        self.sicaklik_adres = 0x5A if sicaklik_var else 0
        self.mag_adres = 0x18 if alan_var else 0
        # "takılı ama okumuyor" (gerçek bus arızası) — hata SAYILMALI
        self.sicaklik_bozuk = sicaklik_bozuk
        self.durum = "BOSTA"
        self.ardisik_hata = 0
        self.kurtarma_sayisi = 0
        self.sicaklik_ok = False
        self.alan_ok = False

    def _hata(self) -> None:
        self.ardisik_hata += 1
        if self.ardisik_hata >= KURTARMA_ESIGI:
            self.kurtarma_sayisi += 1
            self.ardisik_hata = 0

    def ilerlet(self) -> bool:
        """Bir `PEMF_Sensor_Poll` çağrısı. @return tur tamamlandı mı."""
        if self.durum == "BOSTA":
            self.durum = "TOBJ"
            return False

        if self.durum == "TOBJ":
            if self.sicaklik_adres == 0:
                # YOK → atla, hata SAYMA
                self.sicaklik_ok = False
                self.durum = "MAG_BASLAT"
                return False
            if self.sicaklik_bozuk:
                self.sicaklik_ok = False
                self._hata()
                self.durum = "MAG_BASLAT"
                return False
            self.ardisik_hata = 0
            self.durum = "TA"
            return False

        if self.durum == "TA":
            if self.sicaklik_adres == 0:
                self.sicaklik_ok = False
                self.durum = "MAG_BASLAT"
                return False
            self.sicaklik_ok = not self.sicaklik_bozuk
            if self.sicaklik_bozuk:
                self._hata()
            self.durum = "MAG_BASLAT"
            return False

        if self.durum == "MAG_BASLAT":
            if self.mag_adres == 0:
                # YOK → alan bildirilmez, hata SAYILMAZ, tur BİTER (telemetri gitsin)
                self.alan_ok = False
                self.durum = "BOSTA"
                return True
            self.durum = "MAG_BEKLE"
            return False

        if self.durum == "MAG_BEKLE":
            self.durum = "MAG_OKU"
            return False

        if self.durum == "MAG_OKU":
            self.alan_ok = True
            self.ardisik_hata = 0
            self.durum = "BOSTA"
            return True

        raise AssertionError("bilinmeyen durum: " + self.durum)

    def tur_kos(self, tur: int = 1) -> None:
        for _ in range(tur):
            for _adim in range(12):  # tavan: sonsuz döngü olursa test PATLASIN
                if self.ilerlet():
                    break
            else:
                raise AssertionError(f"tur TAMAMLANMADI (durum={self.durum}) — SONSUZ DÖNGÜ")


# ── ÜÇ KABLOLAMA ─────────────────────────────────────────────────────────────


def test_KRITIK_a_tek_hatta_SICAKLIK_ve_MANYETIK():
    """(a) Bir hatta ikisi birden: adresler 0x5A ↔ 0x18, çakışmazlar."""
    h = HatModeli(sicaklik_var=True, alan_var=True)
    h.tur_kos(20)
    assert h.sicaklik_ok and h.alan_ok, (h.sicaklik_ok, h.alan_ok)
    assert h.kurtarma_sayisi == 0, "gereksiz hat kurtarma tetiklendi"
    assert h.ardisik_hata == 0


def test_KRITIK_b_hatta_YALNIZ_MANYETIK():
    """(b) Sahip kablolaması: I2C2'de yalnız manyetik sensör.

    ⚠️ D6.52 (B-10.196): bu test C kaynağını OKUMAZ — yalnız `HatModeli`ni koşturur. Eskiden burada "kaynakta `S_TOBJ`
    erken-çıkışını sil → KIRMIZI (20 turda 4 kurtarma)" yazıyordu: SAHTE tarifti (ölçüldü: o mutantta bu test YEŞİL kalır;
    model mutantı da 0 kurtarma verir, '4' boş hat senaryosunun sayısıdır). Kaynaktaki erken-çıkışı koruyan GERÇEK kapı:
    `firmware/tests/test_stm_sensor_firmware.py::test_KRITIK_CIHAZ_BAZINDA_VARLIK_TESPITI` (o mutantta KIRMIZI).
    """
    h = HatModeli(sicaklik_var=False, alan_var=True)
    h.tur_kos(20)
    assert h.alan_ok, "manyetik okuma ÇALIŞMIYOR — tek sensörlü hat desteklenmiyor"
    assert not h.sicaklik_ok, "olmayan sıcaklık sensörü 'ölçtü' göründü"
    assert h.kurtarma_sayisi == 0, (
        f"{h.kurtarma_sayisi} kez hat kurtarma tetiklendi — var olmayan sıcaklık sensörünün "
        "yokluğu HATA sayılıyor ve kurtarma AYNI hattaki ÇALIŞAN manyetik sensörü sakatlar"
    )


def test_KRITIK_c_hatta_YALNIZ_SICAKLIK():
    """(c) Tersi: I2C2'de yalnız sıcaklık sensörü."""
    h = HatModeli(sicaklik_var=True, alan_var=False)
    h.tur_kos(20)
    assert h.sicaklik_ok, "sıcaklık okuma ÇALIŞMIYOR"
    assert not h.alan_ok, "olmayan manyetik sensör 'ölçtü' göründü"
    assert h.kurtarma_sayisi == 0, (
        f"{h.kurtarma_sayisi} kez hat kurtarma — olmayan manyetik sensörün yokluğu hata sayılıyor"
    )


def test_KRITIK_d_hatta_HIC_SENSOR_YOK_donguye_girmez():
    """(d) Boş hat: tur yine TAMAMLANMALI, yoksa Poll sonsuza kilitlenir."""
    h = HatModeli(sicaklik_var=False, alan_var=False)
    h.tur_kos(20)  # tur_kos, tamamlanmayan turda AssertionError atar
    assert not h.sicaklik_ok and not h.alan_ok
    assert h.kurtarma_sayisi == 0, "boş hatta hat kurtarma tetiklendi"


def test_KARSIT_KANIT_hata_sayaci_GERCEKTEN_CANLI():
    """Model her yokluğu bağışlamıyor: gerçek bir arıza kurtarmayı TETİKLİYOR.

    ⚠️ Bu testin karşıt-kanıt değeri yüksek: yukarıdaki dört test "kurtarma 0" diyor. Model
    hata sayımını HİÇ yapmıyorsa o dördü de anlamsız yeşil olurdu.

    Senaryo: sıcaklık sensörü TAKILI ama okumuyor **ve** hatta başka çalışan cihaz yok →
    hiçbir başarı sayacı sıfırlamaz → eşik aşılır → kurtarma koşar. Doğru davranış: bu
    GERÇEK bir bus arızası ve kurtarma tam bunun için var.
    """
    h = HatModeli(sicaklik_var=True, alan_var=False, sicaklik_bozuk=True)
    h.tur_kos(20)
    assert h.kurtarma_sayisi > 0, (
        "GERÇEK bus arızasında hat kurtarma TETİKLENMEDİ — hata sayacı ölü, diğer "
        "testlerin 'kurtarma 0' iddiası anlamsız yeşil"
    )


def test_BELGELENMIS_DAVRANIS_calisan_cihaz_sayaci_SIFIRLAR():
    """⚠️ İLK ANLATIMIMIN DÜZELTMESİ — ölçülen gerçek davranış.

    Sahibe "yok olan sıcaklık sensörü her ~5 saniyede hat kurtarma tetikler ve aynı hattaki
    çalışan manyetik sensörü sakatlar" demiştim. **YANLIŞTI.** `ardisik_hata` HAT BAŞINA
    tutulur ve BAŞARILI her işlem onu sıfırlar (`pemf_sensor.c`, `S_MAG_OKU` başarı dalı).
    Manyetik okuma çalışırken sayaç her turda 1→0 salınır ve eşiğe ASLA ulaşmaz.

    Yani sahip kablolaması (I2C2'de yalnız manyetik) varlık tespiti EKLENMEDEN ÖNCE de
    çalışıyordu. Varlık tespitinin gerçek faydası üç kalem — hepsi hijyen/teşhis:
      1. her turda boşa giden bir I2C işlemi (bütçe + bus gürültüsü),
      2. `i2c_hata` teşhis sayacı takılı olmayan cihaz için sonsuza kadar artar → gerçek
         arıza göstergesi olmaktan çıkar (tezgâh kabul kriteri "sayaç 0" idi),
      3. TAMAMEN BOŞ hatta hiç başarı olmadığı için eşik AŞILIR ve boşuna kurtarma koşar.

    Bu test o davranışı PİNLER: bir cihaz çalışırken diğerinin arızası kurtarma tetiklemez.
    Değişirse bilinçli olsun.
    """
    h = HatModeli(sicaklik_var=True, alan_var=True, sicaklik_bozuk=True)
    h.tur_kos(20)
    assert h.kurtarma_sayisi == 0, (
        f"{h.kurtarma_sayisi} kez kurtarma — çalışan cihazın başarısı artık sayacı "
        "sıfırlamıyor. Bu bir davranış değişikliği: bilinçli mi?"
    )
    assert h.alan_ok, "sıcaklık arızası manyetik okumayı ÖLDÜRDÜ (hatlar birbirine bağlanmış)"


# ── MODELİN DAYANDIĞI KARARLAR KAYNAKTA DURUYOR MU ───────────────────────────


def _kod() -> str:
    return io.open(SRC, encoding="utf-8", errors="replace").read()


def test_KRITIK_model_KAYNAKLA_ayrismis_DEGIL():
    """Modelin üç dayanağı kaynakta gerçekten var mı? Yoksa model değil KAPI kırılır."""
    _firmware_kaynagi()
    kod = _kod()
    # 1) Kurtarma esigi modelle AYNI
    m = re.search(r"#define\s+I2C_KURTARMA_ESIGI\s+(\d+)", kod)
    assert m, "I2C_KURTARMA_ESIGI bulunamadi -> kapi BAYAT"
    assert int(m.group(1)) == KURTARMA_ESIGI, f"kaynak esigi {m.group(1)}, model {KURTARMA_ESIGI} — model AYRISMIS"
    # 2) Yok olan manyetik sensorun yoklugu hata SAYILMIYOR (kosullu i2c_hata_islet)
    i = kod.find("case S_MAG_BASLAT:")
    assert i > 0, "S_MAG_BASLAT bulunamadi -> kapi BAYAT"
    pencere = kod[i : i + 900]
    # ⚠️ CIPA 2026-09-11'DE DEGISTI: durum makinesi zirve penceresi icin yeniden yazildi ve
    # "sensor yok" dali artik ERKEN CIKIS (`if (h->mag_adres == 0U) { ... break; }`), eskisi
    # gibi `i2c_hata_islet`i saran bir kosul degil. IDDIA AYNI: sensorun YOKLUGU hata
    # SAYILMAZ. Cipa da bu davranisi olcer, sozdizimini degil.
    #
    # MUTASYON: erken cikisi sil (mag_adres==0 iken de `mag_tek_komut` denensin) -> KIRMIZI.
    m = re.search(r"case S_MAG_BASLAT:(.*?)case S_MAG_BEKLE:", kod, re.S)
    assert m, "S_MAG_BASLAT govdesi ayristirilamadi -> kapi BAYAT"
    govde = m.group(1)
    erken = re.search(r"if\s*\(h->mag_adres\s*==\s*0U\)\s*\{([^}]*)\}", govde)
    assert erken, (
        "S_MAG_BASLAT'ta 'mag_adres == 0' erken cikisi YOK -> yok olan sensorun yoklugu "
        "hata sayilir; bos hatta 5 turda bir bosuna hat kurtarma kosar"
    )
    assert "i2c_hata_islet" not in erken.group(1), (
        "sensor YOKKEN hata sayaci artiriliyor -> teshis sayaci gercek arizayi gostermez"
    )
    # Erken cikis `i2c_hata_islet`ten ONCE gelmeli (sonra gelirse hic korumaz).
    assert govde.index("h->mag_adres == 0U") < govde.index("i2c_hata_islet"), (
        "erken cikis hata isletmeden SONRA -> koruma etkisiz"
    )
    del pencere
    # 3) Tur, cihaz eksik olsa da TAMAMLANIYOR.
    # ⚠️ CIPA 2026-09-11'DE DEGISTI: "tur bitti" artik durum makinesinin bir dalinda degil,
    # ZIRVE PENCERESININ kapanisinda uretiliyor (`pencere_kapat` -> `return true`). IDDIA
    # AYNI VE DAHA GUCLU: tur bitisi CIHAZ VARLIGINDAN TAMAMEN BAGIMSIZ oldu — sensor hic
    # yokken bile telemetri turu kapanir, `Poll` asla kilitlenmez.
    #
    # MUTASYON: pencere kapanisini `if (h->mag_adres != 0U)` icine al -> KIRMIZI.
    m2 = re.search(
        r"static bool hat_ilerlet\(SensorHat_t \*h, uint32_t simdi_ms\) \{(.*?)switch \(h->durum\)", kod, re.S
    )
    assert m2, "hat_ilerlet girisi ayristirilamadi -> kapi BAYAT"
    giris = m2.group(1)
    assert "pencere_kapat" in giris and "pencere_kapandi = true" in giris, (
        "tur bitisi pencere kapanisina bagli DEGIL -> eksik cihazda Poll kilitlenebilir"
    )
    assert "mag_adres" not in giris and "sicaklik_adres" not in giris, (
        "tur bitisi CIHAZ VARLIGINA kapilanmis -> sensor yokken telemetri turu HIC kapanmaz"
    )


def test_KRITIK_acilis_raporu_KABLOLAMAYI_soyluyor():
    """`STM_SENS` satırı olmadan "kablo mu yanlış, sensör mü bozuk" ayırt edilemez.

    Telemetri satırı iki durumda da o alanı taşımaz; fark yalnız açılış raporunda görünür.
    """
    _firmware_kaynagi()
    ana = io.open(
        KOK / "firmware" / "stm32_pemf" / "Core" / "Src" / "main.c", encoding="utf-8", errors="replace"
    ).read()
    assert "STM_SENS" in ana, "acilista bulunan sensor raporu YOK"
    assert "PEMF_Sensor_Rapor" in ana, "rapor API'si cagrilmiyor"
    i = ana.find("STM_SENS")
    pencere = ana[max(0, i - 1200) : i + 1200]
    assert "sicaklik=0x%02X" in pencere and "alan=0x%02X" in pencere, (
        "rapor BULUNAN ADRESLERI basmiyor -> hangi cihazin eksik oldugu anlasilmaz"
    )
    assert "ACS712" in ana, "bobin 1-5 akim kanallarinin kalibrasyon durumu raporlanmiyor"
