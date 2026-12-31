# Author: mertaygn, cglrgrkn
"""SGI-3.1 (bağımsız inceleme) — STM okuyucusu zaman aşımında dönen YARIM satırı tam satır gibi işlememeli.

ÖLÇÜLEN (549ce2b0): pyserial `readline()` portun zaman aşımında (0,3 sn) satır sonunu beklemeden döner — satırın ortasında 0,35 sn
boşlukta ilk okuma 40 B (yarım), ikincisi kalan 44 B (ölçüldü, pyserial 3.5). Okuyucu her okumayı ayrı satır sayıyordu: yarım READY
"banner DEĞİŞTİ" sayılır (TD1 kanıtı SIFIRLANIR — eski kartın RED kanıtı silinir, FW-PAKET bandı kalkar), kalan parça çöp satır olur;
aynı yol bir ACK'i ikiye bölüp E-stop teyidini de kaçırabilir.
SÖZLEŞME: satır sonu olmadan dönen parça bir sonraki okumayla BİRLEŞTİRİLİR; sonraki okuma boş dönerse (gerçekten kesik satır — ör. kart
satır ortasında yeniden başladı) parça bugünkü gibi işlenir. Aparat: GERÇEK `HeadlessCore._hw_sender_worker` (okuyucu dahil) + GERÇEK
`Stm32SerialTransport` el sıkışması; yalnız seri port bayt düzeyinde sahte (uyumlu kart — NACK yok, ölçüm penceresi sessiz).
"""

from __future__ import annotations

import time

from pemf_testkit.shared.TD1_STM_reader_joins_half_line_SGI_3_1 import YENI_BANNER, cekirdek
from pemf_testkit.time_limit import bekle

YARIM = b"-> STM_READY: DDS v2.3 (7-ch KARMA uni=0x60 + HW_SY"
KALAN = b"NC@PB1) proto=3 pkt=121 Waiting for commands...\r\n"


def _sayac(core) -> int:
    return int(getattr(core, "_stm_banner_sayaci", 0))


def test_KRITIK_ikiye_bolunmus_READY_TEK_tam_banner_olarak_islenir(cekirdek):
    core, kart = cekirdek
    once = _sayac(core)
    kart.q.put(YARIM)  # zaman aşımında yarım dönen okuma
    kart.q.put(KALAN)  # devamı bir sonraki okumada
    bekle(lambda: getattr(core, "_stm_son_banner", None) == YENI_BANNER)
    time.sleep(0.4)
    assert getattr(core, "_stm_son_banner", None) == YENI_BANNER, (
        f"ikiye bölünmüş READY tam satır olarak işlenmedi: son banner {getattr(core, '_stm_son_banner', None)!r}"
    )
    assert _sayac(core) == once + 1, f"tek READY {_sayac(core) - once} banner olarak sayıldı"


def test_KARSIT_devami_GELMEYEN_kesik_satir_bugunku_gibi_ISLENIR(cekirdek):
    """Sonraki okuma boş dönerse (gerçekten kesik satır) parça satır olarak işlenir — bilgi kaybolmaz, yalnız bir okuma gecikir."""
    core, kart = cekirdek
    kart.q.put(YARIM)
    bekle(lambda: getattr(core, "_stm_son_banner", None) == YARIM.decode())
    time.sleep(0.4)
    assert getattr(core, "_stm_son_banner", None) == YARIM.decode(), core._stm_son_banner
