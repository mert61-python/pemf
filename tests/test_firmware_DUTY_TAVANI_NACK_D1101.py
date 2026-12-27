# Author: mertaygn, cglrgrkn
"""D1.101 · B-8.13 · Y20 (sahip) — STM duty ÜST sınırı SESSİZ kırpılmaz: tavan üstü istek kartça NACK'lenir.

ÖLÇÜLEN KUSUR (DENETIM-08 §B-8.13): firmware duty için yalnız ALT sınırı NACK'liyordu; bipolar bobinde 0,8 istenince
ACK `D=80` yankılanıyor, ISR klempi etkin pencereyi ~0,4996'ya kırpıyor, arayüz 80 gösteriyordu (gösterilen ≠ uygulanan).
Sahip Y20: "Bipolar tavan üstü duty isteğini FIRMWARE NACK'ler … Backend'e ve arayüze duty sınırı EKLENMEZ. Sistematik
NACK seansı durdurur; operatör nedenini açıkça görmeli."

Ölçüm aracı: ana döngü koşum takımı (`tools/testkit/src/pemf_testkit/firmware_dongu_aparat.py`; GERÇEK main.c + HAL 1.8.5, sanal zaman) ve
salt-okur sonda (etkin bobin maskesi `g_active`). Paketler backend'in GERÇEK kurucusundan (`HardwareController`).
Her vaka: tüm bobinler durdurulur → (varsa) ön paket → vaka paketi; kartın yanıtı (STM_OK / STM_NACK) ve maske okunur.

SÖZLEŞME:
  * bipolar bobinde duty > 0,5 → `STM_NACK: RANGE coil=<n> field=duty value_milli=<v> max_milli=500 kip=bipolar`,
    bobin HİÇ etkin olmaz; ölçüt ORANDIR (25 kHz'de tpp=2: tick ölçütü 0,99'u "kabul" ederdi);
  * tek-bacak (yetenek 0x60 YA DA Sürüş Kipi isteği) → tavan 1,0 (> 1,0 → `kip=unipolar`);
  * tavana EŞİT istek KABUL (AI Pro'nun 0,50 normalize tavanı reddedilmez); reddedilen paket çalışan bobine DOKUNMAZ;
  * simülatör (`tools/stm32_simulator.decode_packet`) aynı paketi AYNI metinle reddeder / aynı biçimde kabul eder.
⚠️ TEZGÂH (Oturum 13): kartta doğrulanır. ⚠️ Yalnız Windows (VEH): başka platformda gerekçeli SKIP (Linux portu YOK) —
simülatör kolu (`test_stm32_simulator_firmware_hizasi.py`) her platformda koşar.
"""

from __future__ import annotations

import sys

import pytest

from pemf_testkit.ortak.firmware_DUTY_TAVANI_NACK_D1101 import VAKALAR, _ack_yuzdeleri, _maske_araligi, _yanit, kosu

pytestmark = pytest.mark.skipif(
    sys.platform != "win32",
    reason="ana döngü koşum takımı Windows VEH'e dayanır; Linux portu YOK (DUZELTME-D1G açık madde)",
)


@pytest.mark.parametrize("ad", [v[0] for v in VAKALAR])
def test_KRITIK_D1101_kart_yaniti_SOZLESMEYLE_ayni(kosu, ad):
    v = next(x for x in kosu["plan"] if x["ad"] == ad)
    yanit = _yanit(kosu, v)
    tur, deger = v["beklenen"]
    if tur == "NACK":
        assert "STM_NACK" in yanit, (
            f"{ad}: tavan üstü duty KABUL edildi — kart sessizce kırpıyor (B-8.13), yanıt: {yanit!r}"
        )
        assert yanit.split("STM_NACK: ", 1)[1].strip() == deger, f"{ad}: NACK metni sözleşmeden farklı: {yanit!r}"
    else:
        assert "STM_OK" in yanit, f"{ad}: tavan İÇİ istek reddedildi (AI Pro 0,50 / tek-bacak kırılır): {yanit!r}"
        yuzde = _ack_yuzdeleri(yanit)
        for bobin, beklenen_yuzde in deger.items():
            assert yuzde[bobin - 1] == beklenen_yuzde, f"{ad}: ACK D bobin {bobin} = {yuzde[bobin - 1]}: {yanit!r}"


@pytest.mark.parametrize("ad", [v[0] for v in VAKALAR])
def test_KRITIK_D1101_reddedilen_bobin_HIC_surulmez_kabul_edilen_surulur(kosu, ad):
    v = next(x for x in kosu["plan"] if x["ad"] == ad)
    maskeler = _maske_araligi(kosu, v["t"], v["son"])
    tur, deger = v["beklenen"]
    if tur == "NACK":
        yeni = [b for b in v["vaka"] if b not in v["on"]]
        surulen = sorted(b for b in yeni if any(m & (1 << (b - 1)) for m in maskeler))
        assert surulen == [], f"{ad}: reddedilen bobin(ler) {surulen} yine de SÜRÜLDÜ (maskeler {sorted(maskeler)})"
    else:
        for bobin in deger:
            assert any(m & (1 << (bobin - 1)) for m in maskeler), f"{ad}: kabul edilen bobin {bobin} sürülmedi"


def test_KRITIK_D1101_reddedilen_paket_CALISAN_bobine_dokunmaz(kosu):
    """Ret bütün paketi reddeder ama ÖNCEKİ geçerli durum sürer (ölü-adam 1,5 sn'ye dek): bobin 2 vaka penceresinde
    kesintisiz etkin kalır. (Backend bu reddedilen durumu ilk NACK'te düşürür — D1.101 backend kolu.)"""
    v = next(x for x in kosu["plan"] if x["ad"] == "calisan_bobin_2_ve_1_80")
    maskeler = _maske_araligi(kosu, v["t"], v["son"])
    assert maskeler and all(m & 0b10 for m in maskeler), f"bobin 2 ret sırasında DURDU: {sorted(maskeler)}"


@pytest.mark.parametrize("ad", [v[0] for v in VAKALAR])
def test_KRITIK_D1101_simulator_ayni_paketi_FIRMWARE_gibi_yanitlar(kosu, ad):
    """Simülatör firmware'in aynasıdır (`paket_coz` / ürün senaryoları onu kullanır): aynı paket, aynı karar, aynı metin."""
    import tools.dev.stm32_simulator as sim

    v = next(x for x in kosu["plan"] if x["ad"] == ad)
    yanit = _yanit(kosu, v)
    sonuc, sebep = sim.decode_packet(v["paket"])
    if "STM_NACK" in yanit:
        assert sonuc is None and sebep == yanit.split("STM_NACK: ", 1)[1].strip(), (
            f"{ad}: firmware {yanit!r} — simülatör {sebep!r}"
        )
    else:
        assert sonuc is not None, f"{ad}: firmware KABUL etti, simülatör reddetti: {sebep!r}"
