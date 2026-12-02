# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""S-OF2.3 (OF2 tezgâhı 02-12, sahip Y376) — oto-firmware YAKMA PENCERESİNDE (kart yedeklenir / yazılır / yeniden başlar) sahte
"bobin N manyetik alan sensörü veri göndermiyor" uyarısı çıkmaz; pencere BİTTİKTEN sonra gerçek susma yine uyarır.

ÖLÇÜLEN KUSUR (LattePanda, 2.4.0 adayı; `DENETIM\\OTO-FIRMWARE.md` OF2 3): 17:31:57 yakma başladı (kart durduruldu) → 17:32:07
`WARNING … bobin 6 manyetik alan sensörü (MLX90393) veri göndermiyor — … kullanıcı uyarıldı (son B= 10.0 sn önce)`; yakma 17:32:21'de
bitti. Sensörün susması YAKMANIN sonucuydu; MLX bekçisi (Y285, `utils/mlx_bekci.py`) yakma penceresini (`utils/firmware_yakma_penceresi`)
dikkate almıyordu → kullanıcıya yanlış uyarı.

SÖZLEŞME (GERÇEK `HeadlessCore._handle_stm_line` → GERÇEK `MlxBekci` (sahte yalnız saat) → GERÇEK `_mlx_bekci_tikla`; pencere GERÇEK
`firmware_yakma_penceresi.ac()`; seri port / kart YOK):
  * pencere AÇIKKEN susma uyarmaz (tezgâhtaki ~24 sn ve daha uzun bir yakma);
  * pencere kapanınca süre KAPANIŞ anından başlar (kart yakma sonunda yeniden başladı) — eşikten önce uyarı yok, B= gelirse hiç yok;
  * uyarı yolu KAPANMAZ: pencereden sonra eşik boyunca B= gelmezse uyarır;
  * yakma TAKILIRSA (pencere açık kalır) bastırma kendiliğinden biter — uyarı sonsuza dek susmaz (1 saatlik pencere uyarır).
"""

from __future__ import annotations

import logging

import pytest
from test_TD1_STM_okuyucu_YARIM_satiri_birlestirir_SGI_3_1 import (
    cekirdek,  # noqa: F401 — `yalin` fikstürünün bağımlılığı
)
from test_Y285_backend_MLX_BEKCISI_KULLANICIYI_uyarir import TELE_B, _kayip, yalin  # noqa: F401 — fikstür

#: Tezgâhta ölçülen yakma süresi (yedek adı 17:31:57 → TAMAM 17:32:21).
OLCULEN_YAKMA_S = 24.0
#: Eşik (`MlxBekci` varsayılanı 10 sn; fikstür `_bekci(saat, esik=10.0)` ile kurar).
ESIK_S = 10.0


@pytest.fixture
def pencere():
    from utils import firmware_yakma_penceresi as p

    assert not p.acik_mi(), "aparat: yakma penceresi testten ÖNCE açık (başka testin artığı)"
    yield p
    assert not p.acik_mi(), "aparat: yakma penceresi testten SONRA açık kaldı"


def _bagla_ve_B(c):
    c._set_stm_connected(True)  # GERÇEK geçiş → bekçi bağlandı
    c._handle_stm_line(TELE_B, retry_last_payload=lambda: None)  # bobin 6 sensörü yaşıyor


def _uyari_gunlugu(caplog):
    return [r for r in caplog.records if r.levelno >= logging.WARNING and "veri gondermiyor" in r.getMessage()]


@pytest.mark.parametrize("sure", [OLCULEN_YAKMA_S, 120.0], ids=["olculen-24sn", "uzun-120sn"])
def test_KRITIK_SOF23_yakma_PENCERESINDE_sensor_susmasi_UYARMAZ(yalin, pencere, caplog, sure):
    c = yalin
    _bagla_ve_B(c)
    with pencere.ac():
        t = 0.0
        while t < sure:  # okuyucu döngüsü pencere boyunca tıklar (gerçekte 0,3 sn'de bir)
            c.saat.t += 1.0
            t += 1.0
            c._mlx_bekci_tikla()
    assert not _kayip(c), (
        f"yakma penceresinde ({sure:.0f} sn) sahte 'sensör veri göndermiyor' olayı (S-OF2.3): {c.olaylar}"
    )
    assert not _uyari_gunlugu(caplog), "yakma penceresinde sahte sensör uyarısı günlüğe yazıldı (S-OF2.3)"


def test_KRITIK_SOF23_pencere_KAPANINCA_sure_KAPANIS_anindan_baslar_gercek_susma_YINE_uyarir(yalin, pencere):
    c = yalin
    _bagla_ve_B(c)
    with pencere.ac():
        c.saat.t += OLCULEN_YAKMA_S
        c._mlx_bekci_tikla()
    c._mlx_bekci_tikla()  # kapanıştan sonraki ilk tık
    c.saat.t += ESIK_S - 0.1
    c._mlx_bekci_tikla()
    assert not _kayip(c), (
        f"pencere kapandıktan {ESIK_S - 0.1:.1f} sn sonra uyarı — kart yakma sonunda yeniden başlarken (süre kapanıştan başlamalı): "
        f"{c.olaylar}"
    )
    c.saat.t += 0.1
    c._mlx_bekci_tikla()
    assert _kayip(c) == [{"coil_id": 6, "alan_kayip": True}], (
        f"pencere BİTTİKTEN sonra eşik boyunca B= gelmedi ama uyarı yok — uyarı yolu kapandı: {c.olaylar}"
    )


def test_KARSIT_SOF23_pencereden_sonra_B_GELIRSE_uyari_yok(yalin, pencere):
    c = yalin
    _bagla_ve_B(c)
    with pencere.ac():
        c.saat.t += OLCULEN_YAKMA_S
        c._mlx_bekci_tikla()
    c._mlx_bekci_tikla()
    c.saat.t += 3.0
    c._handle_stm_line(TELE_B, retry_last_payload=lambda: None)  # kart açıldı, sensör geri
    c.saat.t += ESIK_S - 0.1
    c._mlx_bekci_tikla()
    assert not _kayip(c), c.olaylar


def test_KRITIK_SOF23_TAKILAN_yakma_uyariyi_SONSUZA_DEK_susturmaz(yalin, pencere):
    c = yalin
    _bagla_ve_B(c)
    with pencere.ac():
        c._mlx_bekci_tikla()  # pencere görüldü
        c.saat.t += 3600.0  # yakıcı asıldı — pencere bir saattir açık
        c._mlx_bekci_tikla()
        assert _kayip(c) == [{"coil_id": 6, "alan_kayip": True}], (
            f"yakma penceresi 1 saattir açık (takıldı) ama sensör uyarısı hâlâ bastırılıyor — sonsuza dek susar: {c.olaylar}"
        )


def test_KARSIT_SOF23_pencere_YOKKEN_bugunku_gibi_esikte_uyarir(yalin):
    c = yalin
    _bagla_ve_B(c)
    c.saat.t += ESIK_S
    c._mlx_bekci_tikla()
    assert _kayip(c) == [{"coil_id": 6, "alan_kayip": True}], c.olaylar
