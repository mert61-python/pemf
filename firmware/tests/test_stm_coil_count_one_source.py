# -*- coding: utf-8 -*-
# Author: mertaygn
"""STM32 BOBİN SAYISI TEK KAYNAK — elle yazılmış initializer listesi SESSİZCE sıfırlar.

⚠️ NEDEN BU KAPI VAR (2026-09-10, bobin 6-7 ESP'den STM'e taşınırken ölçüldü):

`NUM_COILS` 5'ten 7'ye çıkarıldığında firmware'de bobin başına BİR eleman taşıyan **dokuz**
adet elle yazılmış initializer listesi vardı:

    static volatile uint32_t g_tpp[NUM_COILS] = {500, 500, 500, 500, 500};
    static uint8_t g_prev_state[NUM_COILS] = {255, 255, 255, 255, 255};
    static volatile CoilParamSet_t g_shadow = { .coil = { {...}, {...}, {...}, {...}, {...} } };

C standardı, eksik elemanları **sessizce sıfırlar** ve **derleyici UYARMAZ** (`-Wall` dahil;
`-Wmissing-field-initializers` yalnız struct ALANLARI için, dizi elemanları için değil).
Somut zarar, bobin 6-7 için:

* `g_tpp[5..6] = 0`      → ISR `50000/0`; tpp=0 ile `tick >= tpp` her tick'te doğru
* `g_slew_ticks[5..6]=0` → duty ASLA yükselmez; bobin sessizce hiç sürülmez
* `g_prev_state[5..6]=0` → 0 = "B darbesi sürüyor" demek; ilk tick'te geçiş kodu atlanır
* `g_shadow.coil[5..6].freq = 0` → aynı bölme

Hiçbiri hata vermez, hiçbiri log basmaz: bobin **sessizce ölür** ya da tanımsız davranır.
Bu, deponun tekrar eden en pahalı sınıfı (aynı gün maskede de yaşandı: darbe bağlı olmayan
pine gitti, ACK "çalışıyor" dedi, alan sıfırdı).

ÇÖZÜM (bu kapının pinlediği): sıfır olan diziler `{0}` ile (C tümünü sıfırlar), SIFIR-OLMAYAN
varsayılanlar `Coil_StateInit()` içinde **döngüyle** atanır → sayı `NUM_COILS`'ten TÜREUR.
Kablolamaya özgü kalması gereken tek liste (`g_ntc_kanal`) firmware'de bir `_Static_assert`
ile bağlanmıştır; bu depoda C derlenmediği için o iddia burada da AYRICA ölçülür.
"""

from __future__ import annotations

import io
import re
from pathlib import Path

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok
from pemf_testkit.shared.stm_coil_count_one_source import (
    _kapanisi_bul,
    ihlaller,
    num_coils,
    ust_seviye_elemanlar,
    yorumsuz,
)

KOK = kok()
FW = KOK / "firmware" / "stm32_pemf" / "Core" / "Src" / "main.c"
# ⚠️ AYNA KAPISI KALDIRILDI (2026-09-11): `stm32_pemf_unipolar` projesi silindi.
# Sebep: surus kipi artik `PEMF_BOBIN_UNIPOLAR_MASKESI` ile BOBIN BASINA seciliyor,
# ikinci bir derleme gerekmiyor. TEK kaynak = firmware/stm32_pemf.

# D5-L (L-2): `firmware/` İZLENEN ağaç. Eskiden modül düzeyi düz `skipif(not FW.exists())` idi — ZORUNLU kipte de ATLIYORDU ve
# kaynağa muhtaç OLMAYAN KARŞIT öz-testini de atlatıyordu (D5.48 sınıfı). Atlama artık kaynağı OKUYAN yolda (`_oku`).


def _oku(p: Path) -> str:
    capraz.atla_yoksa(p.relative_to(KOK).as_posix(), izlenen=True)  # yoksa atla, ZORUNLU kipte DÜŞ
    return io.open(p, encoding="utf-8", errors="replace").read()


def test_KRITIK_elle_yazilmis_bobin_listeleri_NUM_COILS_ile_ayrisMAMIS():
    """Her `[NUM_COILS]` dizisi ya `{0}` ya da TAM NUM_COILS eleman taşımalı.

    MUTASYON: `g_tpp[NUM_COILS] = {0}` yerine `{500, 500, 500, 500, 500}` yaz → KIRMIZI.
    Sahadaki etki: bobin 6-7 tpp=0 ile açılır (50000/0) ve/veya duty asla yükselmez —
    derleyici UYARMAZ, log basılmaz, bobin sessizce sürülmez.
    """
    for p in (FW,):
        kotu = ihlaller(_oku(p))
        assert not kotu, (
            f"{p.name}: NUM_COILS ile AYRISMIS initializer(lar) — eksik elemanlar SESSIZCE "
            "sifirlanir (derleyici uyarmaz). Sifir diziler `{0}`, sifir-olmayan varsayilanlar "
            "`Coil_StateInit()` dongusunde olmali. Bulunanlar: "
            + "; ".join(f"{ad}@{satir} ({bilgi})" for ad, satir, bilgi in kotu)
        )


def test_KRITIK_g_shadow_da_elle_bobin_listesi_TASIMAZ():
    """`g_shadow` initializer'ı bobin başına bir satır TAŞIMAMALI (aynı sürüklenme sınıfı)."""
    kod = yorumsuz(_oku(FW))
    i = kod.find("CoilParamSet_t g_shadow")
    assert i > 0, "g_shadow tanimi bulunamadi -> kapi BAYAT"
    acilis = kod.index("{", i)
    govde = kod[acilis + 1 : _kapanisi_bul(kod, acilis)]
    assert ".coil" not in govde, (
        "g_shadow hala `.coil = {...}` elle listesi tasiyor -> NUM_COILS artarsa yeni "
        "bobinler freq=0 ile acilir (50000/0). Varsayilanlar Coil_StateInit()'te olmali."
    )


def test_KRITIK_Coil_StateInit_ISR_BASLAMADAN_ONCE_cagriliyor():
    """`Coil_StateInit()` hem VAR olmalı hem de `Coil_TimInit()`ten (ISR) ÖNCE çağrılmalı.

    ⚠️ Sıra kritik: TIM1 ISR'ı başladıktan sonra varsayılan atamak, ISR'ın bir süre
    tpp=0/prev_state=0 ile koşması demektir.
    MUTASYON: `Coil_StateInit();` satırını `Coil_TimInit();`ten SONRAYA taşı → KIRMIZI.
    """
    kod = yorumsuz(_oku(FW))
    assert re.search(r"static void Coil_StateInit\(void\)\s*\{", kod), (
        "Coil_StateInit tanimi YOK -> sifir-olmayan varsayilanlar nereden geliyor?"
    )
    s_cagri = kod.find("Coil_StateInit();")
    t_cagri = kod.find("Coil_TimInit();")
    assert s_cagri > 0, "Coil_StateInit() HIC CAGRILMIYOR -> tpp/slew/prev_state sifir kalir"
    assert t_cagri > 0, "Coil_TimInit() cagrisi bulunamadi -> kapi BAYAT"
    assert s_cagri < t_cagri, (
        "Coil_StateInit(), Coil_TimInit()'ten SONRA cagriliyor -> ISR bir sure tpp=0 ve "
        "prev_state=0 ile kosar (tanimsiz cikis)"
    )
    # Dongu GERCEKTEN NUM_COILS'e bagli mi (sabit 5 yazilmis olmasin)
    govde_bas = kod.index("static void Coil_StateInit(void)")
    acilis = kod.index("{", govde_bas)
    govde = kod[acilis : _kapanisi_bul(kod, acilis) + 1]
    assert "NUM_COILS" in govde, "Coil_StateInit dongusu NUM_COILS'e bagli DEGIL (sabit sayi?)"


def test_KRITIK_ntc_kanal_tablosu_derleme_zamani_IDDIASI_TASIR():
    """Kablolamaya özgü tek elle liste (`g_ntc_kanal`) uzunluğu NUM_COILS'e bağlanmalı.

    Bu liste döngüyle üretilemez (ADC kanal numaraları donanıma özgü) → hem firmware'de
    `_Static_assert` hem burada eleman sayımı. ⚠️ C bu depoda DERLENMEDİĞİ için firmware'deki
    iddia tek başına yeterli değildir.
    """
    kod = yorumsuz(_oku(FW))
    assert "_Static_assert" in kod and "g_ntc_kanal" in kod, "g_ntc_kanal uzunlugu icin derleme-zamani iddiasi YOK"
    i = kod.find("g_ntc_kanal[NUM_COILS]")
    assert i > 0, "g_ntc_kanal tanimi bulunamadi -> kapi BAYAT"
    acilis = kod.index("{", i)
    elemanlar = ust_seviye_elemanlar(kod[acilis + 1 : _kapanisi_bul(kod, acilis)])
    assert len(elemanlar) == num_coils(kod), (
        f"g_ntc_kanal {len(elemanlar)} eleman, NUM_COILS={num_coils(kod)} -> eksik eleman "
        "0 olur ve YANLIS ADC kanali (kanal 0 = PA0) okunur"
    )


def test_KARSIT_KANIT_kapi_gercekten_sayiyor():
    """Öz-test: ayrıştırıcı gerçekten eleman sayıyor mu, yoksa her şeyi mi geçiriyor?

    Kapının kendisi bozuksa (regex hiç eşleşmiyorsa) yukarıdaki testler SESSİZCE yeşil
    kalırdı. Burada bilinen-kötü ve bilinen-iyi girdiler enjekte edilir.
    """
    iyi = "#define NUM_COILS 7U\nstatic volatile uint32_t g_x[NUM_COILS] = {0};\n"
    assert ihlaller(iyi) == [], "kapi MESRU {0} idiyomunu ihlal sandi"

    kotu = "#define NUM_COILS 7U\nstatic volatile uint32_t g_x[NUM_COILS] = {500, 500, 500, 500, 500};\n"
    bulunan = ihlaller(kotu)
    assert bulunan and bulunan[0][0] == "g_x", f"kapi 5-elemanli listeyi YAKALAMADI: {bulunan}"

    tam = "#define NUM_COILS 7U\nstatic uint8_t g_y[NUM_COILS] = {1, 2, 3, 4, 5, 6, 7};\n"
    assert ihlaller(tam) == [], "kapi TAM uzunluktaki listeyi ihlal sandi"

    # YORUM icindeki ornek kapiyi ALDATMAMALI
    yorum = "#define NUM_COILS 7U\n/* ornek: g_z[NUM_COILS] = {1, 2, 3} */\nstatic uint8_t g_z[NUM_COILS] = {0};\n"
    assert ihlaller(yorum) == [], "YORUM icindeki ornek ihlal sayildi -> yorum ayiklama bozuk"

    # IC ICE susluler ust-seviye eleman sayimini bozmamali
    ic = "#define NUM_COILS 2U\nstatic uint8_t g_w[NUM_COILS] = {{1, 9}, {2, 8}};\n"
    assert ihlaller(ic) == [], f"ic-ice suslu eleman sayimi bozuk: {ihlaller(ic)}"


def test_KARSIT_firmware_YOKKEN_okuyan_kapilar_ZORUNLU_kipte_DUSER_sessiz_GECMEZ(monkeypatch):
    """D5-L (L-2): kaynak yokken okuyan kapılar sessizce GEÇMEZ — erken dönüş (`if not p.exists(): continue`) yok, atlama
    `PEMF_CAPRAZ_KAYNAK_ZORUNLU=1`de DÜŞER. Meta kapı (`test_skip_fails_required_mode_D5.py`) atlamayı SARMAYAN erken-dönüş
    korumasını göremez (bilinen sınır) — bu kol görür. Gerçek kaynağa dokunulmaz: yalnız modülün `FW` yolu yoka çevrilir."""
    monkeypatch.setitem(globals(), "FW", KOK / "firmware" / "_YOK_D5L" / "main.c")
    monkeypatch.setattr(capraz, "ZORUNLU", True)
    dusen = []
    kapilar = (
        test_KRITIK_elle_yazilmis_bobin_listeleri_NUM_COILS_ile_ayrisMAMIS,
        test_KRITIK_g_shadow_da_elle_bobin_listesi_TASIMAZ,
        test_KRITIK_Coil_StateInit_ISR_BASLAMADAN_ONCE_cagriliyor,
        test_KRITIK_ntc_kanal_tablosu_derleme_zamani_IDDIASI_TASIR,
    )
    for kapi in kapilar:
        try:
            kapi()
        except pytest.fail.Exception:
            dusen.append(kapi)
            continue
        # Skipped dahil yakalanır — `pytest.raises(Failed)` beklenmeyen Skipped'i SIZDIRIR (K5-F ölçtü)
        except (Exception, pytest.skip.Exception) as e:
            raise AssertionError(f"{kapi.__name__}: beklenen Failed, gelen {type(e).__name__}: {e}") from None
        raise AssertionError(
            f"{kapi.__name__}: firmware kaynağı YOKKEN sessizce GEÇTİ (erken dönüş — ZORUNLU kipte düşmeli)"
        )
    assert len(dusen) == len(kapilar)
