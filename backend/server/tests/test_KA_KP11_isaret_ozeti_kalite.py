# -*- coding: utf-8 -*-
"""KA KP11 (istem 112 · Y476 · plan `DENETIM\\ZINCIR\\KA\\UYGULAMA-PLANI.md`) — SON İŞARET DENETİMİ GEÇERSİZKEN SARI UYARI (0 / 9 dahil).

KÖK NEDEN: kalibrasyon kartı dosyada son iyi poz varken (`durum.gecerli`) son denetimde 0 / 9 görünse bile yeşil "konum hazır" diyordu.
SUNUCU SÖZLEŞMESİ: `/api/ai/pro/kalibrasyon` → `isaret` özeti son denetimin `gecerli` / `neden` / `eylem` alanlarına ek olarak görüntü
kalitesi kararını (`kalite` — KP2) taşır; dosyadan / boş özette `kalite` None. Arayüz sarı metni (`durumSonGecerli`) jest'te.
Kareler GERÇEK tezgâh kareleri (`backend/ai/tests/fikstur/ka/`), gerçek `guncelle`, geçici veri kökü (KP3 düzeneği).
"""

from __future__ import annotations

from pemf_testkit import i18n_yardimci as iy
from pemf_testkit import ka_fikstur_yardimci as fy
from pemf_testkit.ortak.KA_KP3_isaret_sicrama_filtresi import KARE, _kik, _ref_yaz, _sd, kok  # noqa: F401  (aparat)


def _kk():
    from pemf_backend.cabin import kabin_kalibrasyonu

    return kabin_kalibrasyonu


def test_KRITIK_son_denetim_KALITEDEN_kaldiysa_ozet_kalite_ve_EYLEM_tasir_dosyadaki_poz_GECERLI_kalir(kok):
    _ref_yaz(kok)
    o = _kik().guncelle([fy.kare(fy.KARANLIK)], dict(KARE), kaynak="surus")
    assert o["kalite"] == "karanlik" and o["gecerli"] is False
    d = _kk().durum_ozeti()
    assert d["gecerli"] is True, "dosyadaki son iyi poz geçerli kalmalı (sürüş onu kullanır)"
    isr = d["isaret"]
    assert isr["gecerli"] is False and isr["neden"] == "kalite" and isr["kalite"] == "karanlik", isr
    assert isr["eylem"] == iy.katalog("sunucu", "tr")["ai.kalite.karanlik"]


def test_ozet_DOSYADAN_ve_BOS_iken_kalite_None(kok):
    _ref_yaz(kok)
    _kik()._son.clear()  # uygulama yeniden başladı: özet DOSYADAN
    kal, _ = _sd().yukle(kok["yol"])
    oz = _kk()._isaret_ozeti(kal)
    assert oz["gecerli"] is True and "kalite" in oz and oz["kalite"] is None, oz
    bos = _kk()._isaret_ozeti(None)
    assert bos["gecerli"] is None and "kalite" in bos and bos["kalite"] is None, bos


def test_KARSIT_kaliteden_GECEN_denetimde_kalite_None(kok):
    _ref_yaz(kok)
    _kik().guncelle([fy.kare(fy.DOGRU[0])], dict(KARE), kaynak="surus")
    isr = _kk().durum_ozeti()["isaret"]
    assert isr["kalite"] is None and "kalite" in isr, isr
