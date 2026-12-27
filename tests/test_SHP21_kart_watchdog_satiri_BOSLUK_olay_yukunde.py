# -*- coding: utf-8 -*-
"""SHP-21 (R243 D:G2a) — uykudan / donmadan uyanınca kartın `Watchdog Timeout` satırı okuyucuda gönderici uyanmadan işlenirse de olay
yükü BOŞLUĞU taşır (`bosluk_ms`): seans tarafı "Seans N. dakikada kesildi (uyku)" ayrımını bununla yapar. Eskiden boşluk yalnız
göndericinin kendi kesiğinde (DY-1) yüklenirdi; kartın satırı önce gelirse olay yalnız `surus_bitti_mono` taşıyordu → uyku hep
"kart güvenlik zaman aşımı" görünürdü.

GERÇEK: HeadlessCore (HWSender + okuyucu) + HardwareController (aparat `test_hwsender_CANLANDIRMA_bayat_RUN_yazmaz._aparat`). Uyku,
bekçinin saatine 90 sn eklenerek kurulur (gerçek 90 sn beklenmez).
"""

from __future__ import annotations

import time

import pytest
from pemf_backend.device import canlilik_bekcisi as cb
from pemf_backend.device import uyku_onleyici as uo

from pemf_testkit.ortak.DY1_canlilik_boslugu_gecikmis_RUN_bobini_YENIDEN_ACMAZ import WATCHDOG, _olay_sayaci, _wd
from pemf_testkit.ortak.hwsender_CANLANDIRMA_bayat_RUN_yazmaz import _aparat, _surulen_bobin

_OLUM = pytest.mark.filterwarnings("ignore::pytest.PytestUnhandledThreadExceptionWarning")


@_OLUM
def test_KRITIK_SHP21_uykudan_sonra_kartin_satiri_ONCE_islenince_olay_BOSLUGU_tasir(tmp_path, monkeypatch):
    kayma = [0.0]
    monkeypatch.setattr(cb, "_saat", lambda: time.monotonic() + kayma[0])
    monkeypatch.setattr(uo, "surus_goruldu", lambda: None)  # gerçek uyku engeli kurulmasın
    with _aparat(tmp_path / "k", olay=False) as (core, hc, d, api):
        yayinlanan = _olay_sayaci(core)
        _surulen_bobin(hc, d)
        kayma[0] = 90.0  # bilgisayar 90 sn uyudu; okuyucu kartın satırını uyanınca işler
        core._handle_stm_line(WATCHDOG, None)
        olaylar = _wd(yayinlanan)
        assert len(olaylar) == 1
        assert olaylar[0].get("bosluk_ms", 0) >= 89_000, olaylar[0]
        assert uo.uyku_kesintisi_mi(olaylar[0]["bosluk_ms"])
