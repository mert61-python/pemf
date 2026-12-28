# -*- coding: utf-8 -*-
# Author: mertaygn
"""BOBİN BAŞINA SÜRÜŞ KİPİ — shoot-through ve kip karışması kapısı.

===============================================================================
SAHİP DONANIM BİLGİSİ 2026-09-11
===============================================================================
  bobin 1-5 : TAM KÖPRÜ sürücü  → bipolar DA unipolar DA sürülebilir
  bobin 6-7 : TEK YÖNLÜ sürücü  → YALNIZ unipolar (sağ/sol duvar)
Amaç: **maksimum dB/dt** (tepe alan DEĞİL). Gerçek bipolar sürüşte alan `−B → +B`
salınır → kenar başına ΔB iki katı, periyot başına 4 kenar (unipolarda 2).

Tek bir derleme-zamanı `PEMF_SURUS_UNIPOLAR` bayrağı "5 bipolar + 2 unipolar"ı ifade
edemediği için kip `PEMF_BOBIN_UNIPOLAR_MASKESI`ne taşındı.

===============================================================================
⚠️⚠️ KAPININ KORUDUĞU ASIL TEHLİKE: SHOOT-THROUGH
===============================================================================
Bipolar bir bobinde pencereler A=[0,duty) ve B=[yarım, yarım+duty)'dir. `duty` yarım
periyodu aşarsa pencereler ÇAKIŞIR → iki bacak AYNI ANDA HIGH → tam köprüde kaynak ile
toprak arasında kısa devre → SÜRÜCÜ YANAR.

Buna karşı tek koruma duty klempidir. Klemp ile çıkış aşaması **AYNI** kip kaynağını
(`g_unipolar[i]`) okumak ZORUNDA. Ayrışırlarsa (ör. klemp bobini unipolar sanıp tavanı
`tpp−1` verir ama çıkış aşaması bipolar dalga üretir) doğrudan shoot-through olur.
Bu dosya o eşleşmeyi hem YAPISAL hem MODEL üzerinden ölçer.
"""

from __future__ import annotations

import io
import re
from pathlib import Path

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok

KOK = kok()
MAIN = KOK / "firmware" / "stm32_pemf" / "Core" / "Src" / "main.c"
SURUS = KOK / "firmware" / "stm32_pemf" / "Core" / "Inc" / "pemf_drive.h"


def _firmware_kaynagi():
    """D5-F (K5-F P2): `firmware/` İZLENEN ağaçtır — yoksa atla, `PEMF_CAPRAZ_KAYNAK_ZORUNLU=1`de DÜŞ.

    Eskiden modül düzeyi düz `skipif(not ….exists())` idi: zorunlu kipte de sessizce ATLIYORDU ve kaynağa muhtaç OLMAYAN
    saf model / karşıt testleri de atlatıyordu (D5.48 sınıfı). Artık yalnız kaynağı OKUYAN testler çağırır.
    """
    capraz.atla_yoksa("firmware/stm32_pemf/Core/Src/main.c", izlenen=True)


def _oku(p: Path) -> str:
    return io.open(p, encoding="utf-8", errors="replace").read()


def _maske(p: Path) -> int:
    m = re.search(r"#define\s+PEMF_BOBIN_UNIPOLAR_MASKESI\s+0x([0-9A-Fa-f]+)U?", _oku(p))
    assert m, f"{p.name}: PEMF_BOBIN_UNIPOLAR_MASKESI YOK"
    return int(m.group(1), 16)


def _num_coils() -> int:
    m = re.search(r"#define\s+NUM_COILS\s+(\d+)", _oku(MAIN))
    assert m
    return int(m.group(1))


# ============================================================================
# 1. YAPILANDIRMA — donanımın dayattığı kip
# ============================================================================


def test_KRITIK_saha_projesinde_bobin_6_7_UNIPOLAR_digerleri_BIPOLAR():
    """Sürücü donanımı böyle: 6-7 tek yönlü, 1-5 tam köprü.

    MUTASYON: maskeyi 0x00 yap → KIRMIZI (bobin 6-7 bipolar sürülmeye çalışılır;
    sürücüleri bunu yapamaz).
    """
    _firmware_kaynagi()
    n = _num_coils()
    m = _maske(SURUS)
    uni = [bool((m >> i) & 1) for i in range(n)]
    assert uni == [False, False, False, False, False, True, True], (
        f"saha maskesi 0x{m:02X} yanlis -> bobin kipleri {uni}; "
        "beklenen: 1-5 BIPOLAR (tam kopru), 6-7 UNIPOLAR (tek yonlu surucu)"
    )


# ============================================================================
# 2. ⚠️ SHOOT-THROUGH — klemp ile çıkış AYNI kaynağı okumalı
# ============================================================================


def test_KRITIK_duty_klempi_ve_CIKIS_asamasi_AYNI_kaynagi_okur():
    """⚠️ Ayrışırlarsa bipolar bobin yarım-periyottan uzun duty alır → İKİ BACAK AYNI ANDA HIGH.

    MUTASYON: klemplerden birini `g_unipolar[i]` yerine sabit `1` yap → KIRMIZI.
    """
    _firmware_kaynagi()
    kod = _oku(MAIN)
    # iki klemp + cikis asamasi: ucu de g_unipolar[i] okumali
    klempler = re.findall(r"int32_t\s+max_d(?:_now)?\s*=\s*([^;]+);", kod, re.S)
    assert len(klempler) == 2, f"beklenen 2 duty klempi, bulunan {len(klempler)} -> kapi BAYAT"
    for k in klempler:
        assert "g_unipolar[i]" in k, (
            f"duty klempi kip dizisini OKUMUYOR: {k.strip()[:80]!r} -> "
            "bipolar bobinde tavan yanlis olur ve SHOOT-THROUGH riski dogar"
        )

    m = re.search(r"uint8_t state;\s*\n\s*if \(g_unipolar\[i\]\)", kod)
    assert m, "cikis asamasi kipi `g_unipolar[i]` ile secmiyor"


def test_KRITIK_kip_DERLEME_ZAMANI_dallanmasi_KALMADI():
    """`#if PEMF_SURUS_UNIPOLAR` sürüş yolunda kalırsa maske ETKİSİZ olur."""
    _firmware_kaynagi()
    kod = _oku(MAIN)
    kalan = [ln for ln in kod.splitlines() if "#if PEMF_SURUS_UNIPOLAR" in ln]
    assert not kalan, f"surus yolunda hala derleme-zamani dal var ({len(kalan)}) -> maske ETKISIZ"


def test_KRITIK_YETENEK_tabani_MASKEDEN_turetilir():
    """⚠️ 2026-09-11'de kip İKİ KATMANLI oldu; kapı da öyle.

    Katman 1 — `g_yalniz_unipolar[]`: DONANIM YETENEĞİ, derleme zamanında maskeden gelir.
    Katman 2 — `g_unipolar[]`: ETKİN kip = yetenek **||** operatör isteği.

    Bu test katman 1'i kilitler. Dizi elle doldurulursa maske yalan söyler ve bobin 6-7
    bipolar sürülmeye çalışılır (sürücüde ikinci yarım köprü YOK).
    """
    _firmware_kaynagi()
    kod = _oku(MAIN)
    m = re.search(r"g_yalniz_unipolar\[i\]\s*=\s*([^;]+);", kod)
    assert m, "yetenek dizisi (g_yalniz_unipolar) HIC doldurulmuyor"
    assert "PEMF_BOBIN_UNIPOLAR_MASKESI" in m.group(1), f"yetenek tabani maskeden TURETILMIYOR: {m.group(1).strip()!r}"


def test_KRITIK_operator_istegi_YETENEGI_KALDIRAMAZ():
    """⚠️ ASIL KAPI (çalışma-zamanı kip, 2026-09-11).

    Etkin kip `yetenek || istek` olmalı. `=` ya da `&&` olursa arayüzden gelen "bipolar"
    isteği bobin 6-7'yi de bipolara çevirir → tek yönlü sürücüde ikinci bacak sürülür.

    MUTASYON: `Coil_KipUygula` içindeki `g_yalniz_unipolar[i] ||` kısmını sil → KIRMIZI.
    """
    _firmware_kaynagi()
    kod = _oku(MAIN)
    m = re.search(r"Coil_KipUygula\(uint8_t\s+\w+\)\s*\{(.+?)\n\}", kod, re.S)
    assert m, "Coil_KipUygula fonksiyonu BULUNAMADI -> calisma-zamani kip yolu YOK"
    govde = m.group(1)
    atama = re.search(r"g_unipolar\[i\]\s*=\s*([^;]+);", govde)
    assert atama, "Coil_KipUygula etkin kip dizisini DOLDURMUYOR"
    ifade = atama.group(1)
    assert "g_yalniz_unipolar[i]" in ifade and "||" in ifade, (
        f"etkin kip yetenek TABANINI gozetmiyor: {ifade.strip()!r} -> "
        "operator istegi bobin 6-7'yi bipolara CEVIREBILIR (surucude ikinci bacak YOK)"
    )


def test_KRITIK_kip_PWM_BASLAMADAN_uygulanir():
    """İstek paketten okunup PWM başlatılmadan ÖNCE uygulanmalı.

    Sonra uygulanırsa ilk periyot(lar) ESKİ kiple sürülür: bipolar→unipolar geçişinde
    zararsız, ama unipolar→bipolar geçişinde tek yönlü sürücüye bir B darbesi gider.
    """
    _firmware_kaynagi()
    kod = _oku(MAIN)
    i_kip = kod.find("Coil_KipUygula(pkt_local.unipolar_maskesi)")
    assert i_kip > 0, "paketteki kip alani HIC uygulanmiyor"
    # ⚠️ Çıkışların AÇILDIĞI tek yer: `Coil_StartPwmOutputs()`. Kip ondan ÖNCE gelmeli.
    i_pwm = kod.find("Coil_StartPwmOutputs();")
    assert i_pwm > 0, "Coil_StartPwmOutputs cagrisi bulunamadi -> capa BAYAT"
    assert i_kip < i_pwm, (
        "kip PWM cikislari ACILDIKTAN SONRA uygulaniyor -> ilk periyot(lar) ESKI kiple "
        "surulur; unipolar->bipolar gecisinde tek yonlu surucuye B darbesi gider"
    )


# ============================================================================
# 3. DALGA MODELİ — çakışma fiziksel olarak imkânsız mı
# ============================================================================


def _dalga(unipolar: bool, tpp: int, duty_istenen: int, gap: int = 2):
    """ISR çıkış aşamasının birebir modeli. @return (A_tick, B_tick) listeleri."""
    max_d = (tpp - 1) if unipolar else (tpp // 2 - gap)
    if max_d < 1:
        max_d = 1
    duty = min(duty_istenen, max_d)
    a, b = [], []
    yarim = tpp // 2
    for adj in range(tpp):
        if unipolar:
            st = 1 if adj < duty else 3
        else:
            if adj < duty:
                st = 1
            elif yarim <= adj < (yarim + duty):
                st = 0
            else:
                st = 3
        a.append(st == 1)
        b.append(st == 0)
    return a, b


def test_KRITIK_BIPOLAR_bobinde_iki_bacak_ASLA_ayni_anda_HIGH():
    """⚠️ Klemp doğru uygulanırsa çakışma YAPISAL OLARAK imkânsızdır.

    MUTASYON: modeldeki `max_d` hesabında bipolar dalını `tpp - 1` yap → KIRMIZI
    (gerçek kodda bu, sürücünün yanması demektir).
    """
    for tpp in (10, 50, 500, 5000):
        for istenen in (1, tpp // 4, tpp // 2, tpp - 1, tpp * 2):
            a, b = _dalga(False, tpp, istenen)
            cakisma = [i for i, (x, y) in enumerate(zip(a, b)) if x and y]
            assert not cakisma, (
                f"tpp={tpp} duty={istenen}: A ve B {len(cakisma)} tick boyunca AYNI ANDA HIGH "
                "-> SHOOT-THROUGH (surucu yanar)"
            )


def test_KRITIK_UNIPOLAR_bobinde_B_bacagi_HIC_HIGH_olmaz():
    """Bobin 6-7'nin sürücüsü tek yönlü — B'yi sürmek tanımsız davranıştır."""
    for tpp in (10, 500, 5000):
        for istenen in (1, tpp // 2, tpp - 1, tpp * 2):
            _a, b = _dalga(True, tpp, istenen)
            assert not any(b), f"tpp={tpp} duty={istenen}: UNIPOLAR bobinde B bacagi HIGH oldu"


def test_KRITIK_BIPOLAR_periyot_basina_4_KENAR_uretir():
    """dB/dt kazancının kaynağı: bipolar 4 kenar, unipolar 2.

    ⚠️ Bu, sahibin amacının (maks dB/dt) sayısal karşılığıdır. Bipolar dalga
    `−B → +B` salındığı için kenar başına ΔB de iki katıdır.
    """
    tpp = 500
    duty = tpp // 4  # %25 — klempin altinda, iki kipte de uygulanir

    def kenar_sayisi(seri):
        return sum(1 for i in range(len(seri)) if seri[i] != seri[i - 1])

    a_uni, b_uni = _dalga(True, tpp, duty)
    a_bi, b_bi = _dalga(False, tpp, duty)

    uni_kenar = kenar_sayisi(a_uni) + kenar_sayisi(b_uni)
    bi_kenar = kenar_sayisi(a_bi) + kenar_sayisi(b_bi)

    assert uni_kenar == 2, f"unipolar periyot basina {uni_kenar} kenar (2 bekleniyordu)"
    assert bi_kenar == 4, f"bipolar periyot basina {bi_kenar} kenar (4 bekleniyordu)"


def test_KRITIK_BIPOLARA_gecis_IN_A_yi_DEGISTIRMEZ_yalniz_IN_B_EKLER():
    """Bipolar, IN_A penceresini KORUR ve üstüne ters yarıyı EKLER.

    ⚠️ DÜZELTME 2026-09-11: bu test önce "IN_B kablosu çekilene kadar bipolar etkisizdir"
    iddiasını taşıyordu. Sahip bildirimi onu çürüttü: **bobin 1-5'te iki PWM de BAĞLI**
    (tam köprü); yalnız bobin 6-7'de sürücü tek yönlü. Yani maske 0x60 ile flash edilir
    edilmez bobin 1-5 GERÇEKTEN bipolar sürülür — kazanç ANINDA gelir, beklemez.

    Ölçülen değişmez hâlâ değerli: bipolar kip IN_A darbesini KAYDIRMAZ/KISALTMAZ, yalnız
    ikinci yarıya ters darbe ekler. Bu yüzden geçiş, mevcut dalganın ÜSTÜNE eklenir —
    var olan dozu bozmaz, üstüne çıkar.
    """
    tpp = 500
    duty = tpp // 4  # %25 — bipolar klempi (tpp/2-2 = 248) BAGLAYICI DEGIL
    a_uni, b_uni = _dalga(True, tpp, duty)
    a_bi, b_bi = _dalga(False, tpp, duty)
    assert a_uni == a_bi, "bipolar kip IN_A penceresini DEGISTIRDI -> mevcut doz bozulur"
    assert not any(b_uni), "unipolar kipte B bacagi surulmus"
    assert any(b_bi), "bipolar kipte B bacagi HIC surulmuyor -> ters yari eklenmiyor"
