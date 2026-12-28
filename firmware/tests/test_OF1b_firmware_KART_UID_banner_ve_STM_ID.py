# Author: mertaygn, cglrgrkn
"""OF1b a (istem 64, sahip Y341-3) — kartın 96 bit BENZERSİZ KİMLİĞİ (UID) banner'da ve kimlik yanıtında, GERÇEK firmware ile.

GERÇEK `main.c` + GERÇEK HAL (`HAL_GetUIDw0..2` → F429 UID_BASE 0x1FFF7A10) ana makine döngü koşum takımında koşar
(`tools/testkit/src/pemf_testkit/firmware_dongu_aparat.py`; koşum takımı UID'i senaryodan sistem belleğine yazar — `UID w0 w1 w2`). Ölçülen:
  * banner `pkt=`'den SONRA ` uid=<w0><w1><w2>` (24 BÜYÜK onaltılık hane, HAL sözcük sırası) basar; iki farklı UID'li kart iki
    farklı banner basar (sabit / uydurma UID yok);
  * kimlik yanıtı (`STM_ID`) AYNI uid'i taşır (gövde banner'dan türer — kart resetlenmeden bağlanan backend de UID'i okur);
  * GERİYE UYUM: sürüm İLK sırada (O-1.3), banner kesilmeden biter (" Waiting for commands..." — TX yuvası 160 bayt) ve bugünkü
    ayrıştırıcı sürüm / kanal / kip / maske / proto / pkt'yi uid alanı hiç yokmuş gibi AYNI okur, uyum kararı değişmez.
Yayındaki 1.9.53'ün (`5509697f`) kendi ayrıştırıcısıyla kanıt ayrı geçici worktree'de koşuldu (rapor `DENETIM\\OTO-FIRMWARE.md` OF1b a).
⚠️ TEZGÂH (OF2 3b): gerçek kartta banner'daki UID (`STM32_Programmer_CLI` "Device ID / UID" ile karşılaştırılabilir).
"""

from __future__ import annotations

import re
import sys

import pytest

pytestmark = pytest.mark.skipif(sys.platform != "win32", reason="ana döngü koşum takımı Windows VEH'e dayanır")

#: İki ayrı kart (gerçekçi F429 UID biçimi: w0 = X/Y wafer koordinatı, w1 = wafer no + lot, w2 = lot).
UID_A = ("0039002A", "3436510A", "33363538")
UID_B = ("00410022", "3133510B", "3738393A")
SORGU = "a55a4944"
T_SORGU_US = 2_500_000
_UID = re.compile(r"(?<![\w=])uid=(\S+)")
#: TX_READY / TX_KIMLIK yuvalarının kapasitesi (`main.c` g_tx_ready[160] · g_tx_kimlik[160]; Tx_Metin `n < kapasite`).
YUVA = 160


def _senaryo(uid: tuple[str, str, str]) -> str:
    s = ["SURE_US 4000000", "ERISIM_NS 50", "GETTICK_NS 1000", "UID " + " ".join(uid), f"PAKET {T_SORGU_US} {SORGU}"]
    return "\n".join(s) + "\n"


@pytest.fixture(scope="module")
def kosum(tmp_path_factory):
    from pemf_testkit import firmware_dongu_aparat as da

    dizin = tmp_path_factory.mktemp("of1b_uid")
    exe = da.derle(dizin)
    return {ad: da.kos(exe, _senaryo(uid), dizin, ad) for ad, uid in (("A", UID_A), ("B", UID_B))}


def _satirlar(k: dict, onek: str) -> list[str]:
    return [m.strip() for _b, _e, m in k["satirlar"] if onek in m]


@pytest.mark.parametrize("ad,uid", [("A", UID_A), ("B", UID_B)])
def test_KRITIK_banner_kartin_UIDini_basar_HAL_sirasi_24_buyuk_hane(kosum, ad, uid):
    ready = _satirlar(kosum[ad], "STM_READY")
    assert ready, "banner basılmadı"
    for satir in ready:  # açılış banner'ı + 2 sn READY pingleri hep aynı UID
        m = _UID.search(satir)
        assert m, f"banner UID basmıyor: {satir!r}"
        assert m.group(1) == "".join(uid), (
            f"banner UID'i {m.group(1)!r} ≠ kartın UID'i {''.join(uid)!r} (HAL sırası w0 w1 w2)"
        )


def test_KRITIK_iki_kart_IKI_ayri_banner_SABIT_UID_YOK(kosum):
    a = _UID.search(_satirlar(kosum["A"], "STM_READY")[0])
    b = _UID.search(_satirlar(kosum["B"], "STM_READY")[0])
    assert a and b and a.group(1) != b.group(1), (
        "farklı UID'li iki kart aynı banner'ı bastı (UID kartın belleğinden okunmuyor)"
    )


@pytest.mark.parametrize("ad,uid", [("A", UID_A), ("B", UID_B)])
def test_KRITIK_kimlik_yaniti_STM_ID_AYNI_UIDi_tasir(kosum, ad, uid):
    kimlik = _satirlar(kosum[ad], "STM_ID")
    assert len(kimlik) == 1, f"kimlik yanıtı {len(kimlik)} kez: {kimlik}"
    m = _UID.search(kimlik[0])
    assert m and m.group(1) == "".join(uid), f"STM_ID UID taşımıyor / farklı: {kimlik[0]!r}"


@pytest.mark.parametrize("ad,uid", [("A", UID_A), ("B", UID_B)])
def test_KRITIK_uygulama_GERCEK_satirlardan_kart_uid_AYRISTIRIR(kosum, ad, uid):
    """OF1b b: ürünün ayrıştırıcısı (`pemf_backend.device.stm32_kimlik`) firmware'in GERÇEK banner'ından ve kimlik yanıtından kartın UID'ini okur."""
    from pemf_backend.device.stm32_kimlik import banner_ayristir, kimlik_yaniti_ayristir

    assert banner_ayristir(_satirlar(kosum[ad], "STM_READY")[0]).kart_uid == "".join(uid)
    assert kimlik_yaniti_ayristir(_satirlar(kosum[ad], "STM_ID")[0]).kart_uid == "".join(uid)


def test_KRITIK_GERIYE_UYUM_surum_ILK_sirada_banner_KESILMEZ_ayristirici_UIDsizmis_gibi_okur(kosum):
    from pemf_backend.device.stm32_kimlik import banner_ayristir, firmware_surumu, kimlik_yaniti_ayristir, uyum_denetle
    from pemf_backend.device.stm32_transport import STM_PAKET_BOBIN_SAYISI, STM_PAKET_BOYU, STM_PROTOKOL_REV

    from pemf_testkit.ortak.firmware_SURUM_banner_ve_UYUM_VARLIGI_D1120 import KAYNAK_SURUM

    ready = _satirlar(kosum["A"], "STM_READY")[0]
    assert ready.endswith("Waiting for commands..."), f"banner KESİLDİ (tampon): {ready!r}"
    assert len(ready) + 2 < YUVA, f"banner {len(ready) + 2} bayt — TX yuvası {YUVA} (Tx_Metin n < kapasite)"
    govde = ready.split("STM_READY:", 1)[1]
    assert " uid=" in govde and " pkt=" in govde, f"banner uid / pkt alanı yok: {ready!r}"
    assert govde.index(" pkt=") < govde.index(" uid=") < govde.index(" Waiting"), (
        f"uid yeri pkt'den SONRA, Waiting'den ÖNCE değil (kimlik gövdesi + sürüm ilk sırada): {ready!r}"
    )
    for satir, ayristir in ((ready, banner_ayristir), (_satirlar(kosum["A"], "STM_ID")[0], kimlik_yaniti_ayristir)):
        k = ayristir(satir)
        k0 = ayristir(_UID.sub("", satir).replace("  ", " "))  # aynı satır, uid alanı hiç yokmuş gibi
        assert k is not None and k0 is not None, satir
        alanlar = ("surum", "kanal", "kip", "maske", "protokol", "paket_boyu")
        assert [getattr(k, a) for a in alanlar] == [getattr(k0, a) for a in alanlar], (
            f"uid alanı ayrıştırmayı DEĞİŞTİRDİ: {k} ↔ {k0}"
        )
        assert k.surum == f"DDS v{KAYNAK_SURUM}" and firmware_surumu(k.surum) == KAYNAK_SURUM, satir
        assert (k.protokol, k.paket_boyu, k.kanal, k.maske) == (STM_PROTOKOL_REV, STM_PAKET_BOYU, 7, 0x60), satir
        assert uyum_denetle(k, STM_PAKET_BOBIN_SAYISI)[0] is True, satir


def test_YAPISAL_UID_basan_ilk_kart_surumu_2_7():
    from pemf_testkit.ortak.firmware_SURUM_banner_ve_UYUM_VARLIGI_D1120 import KAYNAK_SURUM

    assert tuple(int(x) for x in KAYNAK_SURUM.split(".")) >= (2, 7), (
        f"main.c sürümü {KAYNAK_SURUM}: UID'li banner yeni bir kart sürümüdür (Y80 — sürüm dizesi ARTIRILIR; v2.6 UID basmaz)"
    )
