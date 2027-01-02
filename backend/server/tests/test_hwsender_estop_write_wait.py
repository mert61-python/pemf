# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""D1.55 · 1-C bağımsız inceleme i3-F-5 + i5-F-4 — E-stop'un "STOP porta yazıldı mı" beklemesi yanıtı GECİKTİRMEZ.

ÖLÇÜLEN KUSUR (293ff1c, i3 3/3 + i5): `stmStopped` için bekleme 1,0 sn'ydi ve STOP yazılamadığında (kablo çıkık / ölü
gönderici) E-stop yanıtı ~1,0 sn gecikiyordu; istemcinin yedek zinciri sıralı (E-stop → E-stop → seans durdurma +
stop_all) olduğundan 3. adım ~2 sn'de başlıyordu (A-63: yedek gönderimler teyitten bağımsız ve her zaman koşar).
Üst sınır da kapısızdı: 1 → 6 sn mutantında ilgili 827 test yeşil kaldı, yanıt 6,0 sn (istemci köprü zaman aşımı 5 sn).

DÜZELTME: üst sınır 0,5 sn; STOP'un ŞU AN yazılamayacağı belliyse (gönderici ölü ya da açık seri bağlantı yok) hiç
beklenmez. KAPI (i5 aparatı: GERÇEK HeadlessCore + HC + `_emergency_stop_all`): iki kol — "kablo çıkık" erken çıkışı
(≤0,2 sn), "yazım takıldı" (gönderici canlı, bağlantı açık ama yazım bloklu → bekleme üst sınıra dek; ≤0,8 sn).
"""

from __future__ import annotations

import itertools
import threading
import time

from pemf_testkit.shared.hwsender_revival_no_stale_RUN import _aparat, _bekle, _surulen_bobin
from pemf_testkit.time_limit import onde_kos, sinir_asanlar


def test_KRITIK_kablo_cikikken_ESTOP_yaniti_BEKLEMEZ(tmp_path):
    sureler = []
    for n in range(3):
        with _aparat(tmp_path / f"k{n}") as (core, hc, d, api):
            _surulen_bobin(hc, d)
            d.acilis_mumkun = False
            d.port_var = False
            assert _bekle(lambda: not core.stm_is_connected and not any(c.is_open for c in d.acilan))
            with onde_kos():
                t0 = time.perf_counter()
                govde = api._emergency_stop_all("manual")
                sureler.append(time.perf_counter() - t0)
            assert govde["stmStopped"] is False
    # Yazılamayacak STOP'u beklemek her denemede ~0,6 sn ekler; dolu makine yalnız bazılarına ekler → en kısası ölçülür.
    assert min(sureler) <= 0.2, f"kablo çıkıkken E-stop yanıtı {sureler} sn (yazılamayacak STOP için beklendi)"


def test_KRITIK_yazim_takilmisken_ESTOP_yaniti_UST_SINIRDA_kalir(tmp_path):
    sira = itertools.count()

    def _dene():
        with _aparat(tmp_path / f"t{next(sira)}") as (core, hc, d, api):
            _surulen_bobin(hc, d)
            d.kapi = threading.Event()  # bir sonraki yazım (E-stop'un STOP'u) bloklanır: gönderici canlı, bağlantı açık
            try:
                t0 = time.perf_counter()
                govde = api._emergency_stop_all("manual")
                sure = time.perf_counter() - t0
            finally:
                d.kapi.set()
            assert govde["stmStopped"] is False, "yazılmamış STOP 'yazıldı' sayıldı"
            return sure

    asan = sinir_asanlar(_dene, 0.8)
    assert len(asan) <= 1, f"yazım takılıyken E-stop yanıtı {asan} sn (üst sınır aşıldı)"


def test_KRITIK_i5F5_yazim_takilmisken_ESP_STOPu_BEKLEMEDEN_gider(tmp_path):
    """i5-F-5 (kör kapı · Ö.4-Y8): bekleme TÜM gönderimlerden SONRA yapılır — STM STOP'u yazılamazken bile ESP STOP
    yayınları bekleme süresi kadar gecikmez (bekleme ESP havuzunun önüne alınınca ESP STOP 0,001 → 1,016 sn gecikiyordu
    ve ilgili 827 test yeşil kalıyordu). "Yazım takıldı" senaryosu: bekleme gerçekten üst sınıra dek sürer."""
    sira = itertools.count()

    def _dene():
        with _aparat(tmp_path / f"e{next(sira)}") as (core, hc, d, api):
            _surulen_bobin(hc, d)
            d.kapi = threading.Event()
            d.mqtt.clear()
            try:
                t0 = time.perf_counter()
                api._emergency_stop_all("manual")
            finally:
                d.kapi.set()
            assert d.mqtt, "ESP STOP yayını hiç denenmedi"
            return min(t for t, _ in d.mqtt) - t0

    asan = sinir_asanlar(_dene, 0.3)
    assert len(asan) <= 1, f"ESP STOP yayını STM yazım beklemesinin ARDINDAN gitti ({asan} sn)"
