# -*- coding: utf-8 -*-
"""TE-14 (d) (istem 120 R1c · tezgâh 15-12 `ekran/kt_2_0hz_park.png`, NOTLAR 19:38) — 0 Hz seans reddi iç kodu kullanıcıya göstermez.

7 kart 0 Hz ile "Bobin Ayarlarıyla Başlat" → "Bütün bobin kartlarında frekans 0 Hz: 0 Hz = DURDURMA (A-05) — …" görünüyordu; "A-05"
bir iç karar kodudur (sahip kararı numarası), kullanıcıya bir şey söylemez. SÖZLEŞME: `/session/start`'ın 0 Hz yanıtı (`sifir_hz_seans_mesaji`
ve `seans.hata.sifirHzBobinler`) TR + EN'de iç kod taşımaz; anlam AYNEN (0 Hz = DURDURMA, seans BAŞLATILMADI, frekans girin). İletinin
TEK yerde gösterilmesi arayüz tarafında (jest `useSessionControl.TE14d.zeroHzOnePlace`).
"""

from __future__ import annotations

import re

import pytest

IC_KOD = re.compile(r"\bA-?\d{2}\b")


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_sifir_hz_seans_iletileri_IC_KOD_tasimaz(dil):
    from pemf_backend.api import api_server
    from pemf_backend.common import translate as ceviri

    jeton = ceviri.istek_dili_var.set(dil)
    try:
        for m in (api_server.sifir_hz_seans_mesaji(), ceviri.t("seans.hata.sifirHzBobinler")):
            assert not IC_KOD.search(m), m
            assert "0 Hz" in m, m
    finally:
        ceviri.istek_dili_var.reset(jeton)


def test_sifir_hz_iletileri_ANLAM_aynen_TR():
    from pemf_backend.common import translate as ceviri

    assert ceviri.t("seans.hata.sifirHzBobinler", dil="tr") == (
        "Bütün bobin kartlarında frekans 0 Hz: 0 Hz = DURDURMA — bobinler park edildi (durduruldu), seans BAŞLATILMADI. "
        "Sürmek istediğiniz bobinin kartına frekans girin."
    )
    assert ceviri.t("seans.hata.sifirHz", dil="tr") == (
        "Frekans 0 Hz = DURDURMA: bobinler durduruldu, seans BAŞLATILMADI. Frekans girin."
    )
