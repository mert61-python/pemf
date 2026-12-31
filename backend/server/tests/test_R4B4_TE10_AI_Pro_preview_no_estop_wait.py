# -*- coding: utf-8 -*-
"""R4-B.4 / TE-10 (istem 120 R2 · Y524 · tezgâh 15-12 LattePanda) — AI PRO ÖNİZLEMESİ ACİL DURDUR'U BEKLETMEZ.

TEZGÂH (LattePanda, AI Pro Petri önizlemesi açık): `/api/health` p50 512 / p95 1445 / en uzun 2286 ms. KÖK (bu PC'de ölçüldü):
CPython'da GIL'i bekleyen iş parçacığı devri zamanlı bekleme ile ister; Windows zamanlayıcı çözünürlüğü 15,6 ms → GIL'i tutan saf-Python
CV işi sürerken HER devir ~15,6 ms (`setswitchinterval` tek başına etkisiz: iş parçacığı açma 0,4 → 47 ms ikisinde de). ACİL DURDUR
yolu onlarca devir içerir (kendi iş parçacığı, ESP STOP havuzu, olay döngüsüne dönüş) → önizleme sürerken ~8 → ~380 ms.
SÖZLEŞME: CPU-yoğun AI Pro döngüleri (hazırlık önizlemesi + seans) `pemf_backend.ai.reply_priority` içinde koşar (Windows zamanlayıcısı 1 ms +
GIL devri 1 ms; döngü bitince eski değerler) → ACİL DURDUR yanıtı önizleme yüklü ↔ yüksüz yakın. Yük GERÇEK hazırlık döngüsünde (sahte
kamera 1080p kare + GIL tutan saf-Python lokalizasyon = petri CV'nin Python kısmının eşdeğeri), ACİL DURDUR GERÇEK uçtan.
"""

from __future__ import annotations

import logging
import statistics
import sys
import threading
import time

import numpy as np
import pytest

from pemf_testkit import ai_pro_rig as ap
from pemf_testkit.time_limit import DUZENEK_SN, en_kisa

#: DS-20 (R4-E.1): gerçek saatle ölçer → paralel süitte öteki işçiler bitince TEK BAŞINA koşar (`xdist_group.TEK_BASINA`).
pytestmark = pytest.mark.xdist_group("tek_basina")

# gürültülü 1080p kare: KA KP2 kalite kapısını geçer (karanlık / bulanık kare lokalize EDİLMEZ → yük olmazdı)
KARE = np.random.default_rng(242).integers(0, 255, (1080, 1920, 3), dtype=np.uint8)
YUK_PARCASI_S = (
    0.4  # bir lokalizasyonun GIL tutan saf-Python kısmı (petri CV'nin LattePanda'daki 1–4 sn'sinin kısa eşdeğeri)
)
OLCUM = 24
#: Kabul (önizleme YÜKLÜ p95 − yüksüz p95). Bu PC (16 çekirdek) ÖLÇÜLDÜ — kartın STOP'una: öncesi +368 ms, sonrası +31…+35 ms ·
#: yanıt: öncesi +364…+368 ms, sonrası +81…+86 ms (`DENETIM\YAYIN-242.md` R2 R4-B.4).
STOP_EK_SINIRI_MS = 100.0
YANIT_EK_SINIRI_MS = 200.0


class _Kamera:
    def isOpened(self):  # noqa: N802
        return True

    def read(self):
        time.sleep(0.03)  # ~30 fps kamera
        return True, KARE

    def set(self, *a):
        return True

    def get(self, *a):
        return 0.0

    def release(self):
        pass


def _gil_tutan_yuk(sure: float) -> int:
    bit = time.perf_counter() + sure
    x = 0
    while time.perf_counter() < bit:
        for i in range(2000):
            x += i * i % 7
    return x


class _Kart:
    """Sahte kart (EN ALT kat): `stop_all_coils` çağrıldığı ANI yazar — ACİL DURDUR'un fiziksel STOP'u buradan gider."""

    coils_state: dict = {}

    def __init__(self):
        self.stop_anlari: list[float] = []

    def stop_all_coils(self):
        self.stop_anlari.append(time.perf_counter())
        return True

    def calisan_bobin_durumu(self):
        return {}


def _p95(s: list[float]) -> float:
    s = sorted(s)
    return s[int(0.95 * len(s)) - 1]


def _acil_durdur_olc(c, kart: _Kart) -> tuple[list[float], list[float]]:
    """(istekten kartın STOP'una ms, istekten yanıta ms) × OLCUM."""
    stop, yanit = [], []
    for _ in range(OLCUM):
        n = len(kart.stop_anlari)
        t0 = time.perf_counter()
        r = c.post("/api/hardware/emergency_stop")
        yanit.append((time.perf_counter() - t0) * 1000.0)
        assert r.status_code == 200, r.text
        assert len(kart.stop_anlari) == n + 1, "ACİL DURDUR karta STOP göndermedi"
        stop.append((kart.stop_anlari[-1] - t0) * 1000.0)
        time.sleep(0.05)
    return stop, yanit


@pytest.fixture
def o(monkeypatch, tmp_path):
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef
    from pemf_backend.api import ai_router as air
    from pemf_backend.cabin import cabin_camera

    o = ap.kur(monkeypatch, tmp_path, dongu_noop=False)  # seans döngüsü GERÇEK (öncelik sözleşmesi)
    monkeypatch.setattr(ai_pro_hedef.KediSaglayici, "yukle", lambda self: None)
    monkeypatch.setattr(cabin_camera, "kamera_ac", lambda cv2: (_Kamera(), 0))
    monkeypatch.setattr(cabin_camera.KararlilikIzci, "kare", lambda self, f: True)
    monkeypatch.setattr(air, "_hazirlik_olcum_araligi", lambda: 0.0)  # sürekli lokalize (en kötü durum)
    monkeypatch.setattr(air, "_ai_hedef_modeli", "kedi")
    try:
        yield o
    finally:
        air._ai_hazirlik_active = False
        o.geri()
        o.c.close()


def test_KABUL_onizleme_YUKLU_iken_ACIL_DURDUR_yaniti_yuksuzdeki_gibi(o, monkeypatch):
    from pemf_backend.api import ai_router as air

    aralik_once = sys.getswitchinterval()
    lokal = []

    def _lokalize(kare, oid):
        lokal.append(1)
        _gil_tutan_yuk(YUK_PARCASI_S)
        return (False, 0, 0, 0, 0.0, None, True, None)

    monkeypatch.setattr(air, "_localize_organ", _lokalize)
    kart = _Kart()
    monkeypatch.setattr(o.api.state, "hardware", kart)
    _acil_durdur_olc(o.c, kart)  # ısınma (ilk istek içe aktarma / önbellek)
    monkeypatch.setattr(air, "_ai_hazirlik_active", False)
    ozetler = []

    def _dene():
        bos_stop, bos = _acil_durdur_olc(o.c, kart)
        lokal.clear()
        air._ai_hazirlik_active = True
        monkeypatch.setattr(air, "_ai_hazirlik_started_at", time.monotonic())
        t = threading.Thread(target=air._ai_hazirlik_loop, daemon=True)
        t.start()
        try:
            assert ap.bekle(lambda: len(lokal) >= 2), "aparat: önizleme lokalizasyonu koşmadı (yük yok)"
            yuklu_stop, yuklu = _acil_durdur_olc(o.c, kart)
            assert t.is_alive(), "aparat: önizleme ölçüm boyunca koşmalıydı (ACİL DURDUR hazırlığı durdurmaz)"
        finally:
            air._ai_hazirlik_active = False
            t.join(DUZENEK_SN)
        ozetler.append(_ozet(bos_stop, bos, yuklu_stop, yuklu, len(lokal)))
        print("\nR4-B.4 " + ozetler[-1])
        return max(
            (_p95(yuklu_stop) - _p95(bos_stop)) / STOP_EK_SINIRI_MS, (_p95(yuklu) - _p95(bos)) / YANIT_EK_SINIRI_MS
        )

    # Önizlemenin eklediği gecikme her denemede vardır (öncesi +368 ms); makinenin takılması bazılarında → en iyisi ölçülür.
    assert en_kisa(_dene, 1.0, 3) <= 1.0, f"AI Pro önizlemesi ACİL DURDUR'u BEKLETİYOR (STOP ya da yanıt): {ozetler}"
    assert sys.getswitchinterval() == aralik_once, "önizleme bitince GIL devir aralığı eski değerine dönmeli"


def _ozet(bos_stop, bos, yuklu_stop, yuklu, lokal: int) -> str:
    return (
        f"STOP'a: yüksüz p50 {statistics.median(bos_stop):.1f} / p95 {_p95(bos_stop):.1f} ↔ YÜKLÜ p50 {statistics.median(yuklu_stop):.1f} / "
        f"p95 {_p95(yuklu_stop):.1f} / en çok {max(yuklu_stop):.1f} ms · yanıt: yüksüz p50 {statistics.median(bos):.1f} / p95 {_p95(bos):.1f} ↔ "
        f"YÜKLÜ p50 {statistics.median(yuklu):.1f} / p95 {_p95(yuklu):.1f} / en çok {max(yuklu):.1f} ms · lokalizasyon {lokal}"
    )


@pytest.mark.parametrize("dongu", ["hazirlik", "seans"])
def test_KRITIK_iki_AI_Pro_dongusu_de_ONCELIKLI_kosar_ve_cikista_geri_alir(o, monkeypatch, dongu):
    from pemf_backend.ai import ai_pro_target as ai_pro_hedef
    from pemf_backend.api import ai_router as air

    aralik_once = sys.getswitchinterval()
    icerde = []

    def _yukle(self):
        icerde.append(sys.getswitchinterval())
        raise RuntimeError("aparat: model yok (döngü erken biter)")

    monkeypatch.setattr(ai_pro_hedef.KediSaglayici, "yukle", _yukle)
    if dongu == "hazirlik":
        monkeypatch.setattr(air, "_ai_hazirlik_active", True)
        air._ai_hazirlik_loop()
    else:
        monkeypatch.setattr(air, "_ai_loop_active", True)
        air._ai_pro_loop(None)
    assert icerde == [0.001], f"{dongu} döngüsü yanıt önceliği OLMADAN koştu: {icerde}"
    assert sys.getswitchinterval() == aralik_once, f"{dongu} döngüsü bitince GIL aralığı eski değerine dönmeli"


# ── pemf_backend.ai.reply_priority birim sözleşmesi (sahte winmm / kernel32 — süreç ayarı kirlenmez) ─────────────────────────────────────
class _Winmm:
    def __init__(self, sonuc=0, hata=None, bitis_hatasi=None):
        self.sonuc, self.hata, self.bitis_hatasi, self.olaylar = sonuc, hata, bitis_hatasi, []

    def timeBeginPeriod(self, ms):  # noqa: N802
        self.olaylar.append(("bas", ms))
        if self.hata:
            raise self.hata
        return self.sonuc

    def timeEndPeriod(self, ms):  # noqa: N802
        self.olaylar.append(("bit", ms))
        if self.bitis_hatasi:
            raise self.bitis_hatasi
        return 0


@pytest.fixture
def yo(monkeypatch):
    from pemf_backend.ai import reply_priority as yo

    monkeypatch.setattr(yo, "_sayac", 0)
    monkeypatch.setattr(yo, "_eski_aralik", 0.005)
    monkeypatch.setattr(yo, "_donem_alindi", False)
    monkeypatch.setattr(yo, "_WINDOWS", True)
    monkeypatch.setattr(yo, "_zamanlayici_cozunurlugunu_koru", lambda: True)
    eski = sys.getswitchinterval()
    sys.setswitchinterval(0.005)
    try:
        yield yo
    finally:
        sys.setswitchinterval(eski)


def _beklenen(w, aralik: float, olaylar: list, neden: str) -> None:
    durum = (sys.getswitchinterval(), w.olaylar)
    assert durum == (aralik, olaylar), f"{neden}: (GIL aralığı, winmm) = {durum}, beklenen {(aralik, olaylar)}"


def _gir_dusmeden(yo) -> None:
    try:
        yo.gir()
    except Exception as e:  # sözleşme: zamanlayıcı hatası AI döngüsünü DÜŞÜRMEZ
        raise AssertionError(f"yanıt önceliği hatası AI döngüsünü düşürdü: {e!r}") from e


def test_sayacli_ic_ice_giris_YALNIZ_son_cikista_geri_alir(yo, monkeypatch):
    w = _Winmm()
    monkeypatch.setattr(yo, "_winmm", lambda: w)
    yo.gir()
    yo.gir()
    _beklenen(w, 0.001, [("bas", 1)], "iç içe giriş: tek dönem isteği")
    yo.cik()
    _beklenen(w, 0.001, [("bas", 1)], "iç çıkış önceliği kaldırmamalı")
    yo.cik()
    _beklenen(w, 0.005, [("bas", 1), ("bit", 1)], "son çıkış eski değerleri geri getirmeli")
    yo.cik()
    _beklenen(w, 0.005, [("bas", 1), ("bit", 1)], "fazladan çıkış etkisiz olmalı")


def test_api_oncelikli_istisnada_da_geri_alir_ve_donusu_korur(yo, monkeypatch):
    w = _Winmm()
    monkeypatch.setattr(yo, "_winmm", lambda: w)

    @yo.api_oncelikli
    def _iyi(x):
        return x * 2, sys.getswitchinterval()

    @yo.api_oncelikli
    def _kotu():
        raise ValueError("döngü çöktü")

    assert (_iyi(21), _iyi.__name__) == ((42, 0.001), "_iyi"), (
        "sarılı işlev önceliğin İÇİNDE koşmalı, dönüş / ad korunmalı"
    )
    with pytest.raises(ValueError):
        _kotu()
    _beklenen(w, 0.005, [("bas", 1), ("bit", 1)] * 2, "döngü istisnayla bitse de öncelik geri alınmalı")


def test_zaten_kisa_aralik_UZATILMAZ(yo, monkeypatch):
    w = _Winmm()
    monkeypatch.setattr(yo, "_winmm", lambda: w)
    sys.setswitchinterval(0.0005)
    yo.gir()
    _beklenen(w, 0.0005, [("bas", 1)], "daha kısa aralık uzatılmamalı")
    yo.cik()
    _beklenen(w, 0.0005, [("bas", 1), ("bit", 1)], "çıkışta önceki (kısa) aralık")


def test_windows_DISINDA_yalniz_GIL_araligi(yo, monkeypatch):
    w = _Winmm()
    monkeypatch.setattr(yo, "_WINDOWS", False)
    monkeypatch.setattr(yo, "_winmm", lambda: w)
    yo.gir()
    _beklenen(w, 0.001, [], "Windows dışında yalnız GIL aralığı (winmm çağrılmaz)")
    yo.cik()
    _beklenen(w, 0.005, [], "Windows dışında çıkış")


def test_zamanlayici_HATASI_dongu_DURDURMAZ_gunluge_yazar(yo, monkeypatch, caplog):
    w = _Winmm(hata=OSError("winmm yok"))
    monkeypatch.setattr(yo, "_winmm", lambda: w)
    with caplog.at_level(logging.WARNING, logger=yo.__name__):
        _gir_dusmeden(yo)
    _beklenen(w, 0.001, [("bas", 1)], "zamanlayıcı hatasında GIL aralığı yine uygulanmalı")
    assert "AI döngüsü sürer" in caplog.text, f"hata günlüğe yazılmalı: {caplog.text!r}"
    yo.cik()
    _beklenen(w, 0.005, [("bas", 1)], "alınamayan dönem bırakılmaya çalışılmamalı")


def test_reddedilen_donem_BIRAKILMAZ_ve_bitis_hatasi_yutulur(yo, monkeypatch, caplog):
    w = _Winmm(sonuc=97)  # TIMERR_NOCANDO
    monkeypatch.setattr(yo, "_winmm", lambda: w)
    yo.gir()
    yo.cik()
    _beklenen(w, 0.005, [("bas", 1)], "reddedilen dönem bırakılmamalı")
    w2 = _Winmm(bitis_hatasi=OSError("dll kalktı"))
    monkeypatch.setattr(yo, "_winmm", lambda: w2)
    yo.gir()
    with caplog.at_level(logging.WARNING, logger=yo.__name__):
        yo.cik()
    _beklenen(w2, 0.005, [("bas", 1), ("bit", 1)], "bitiş hatası yutulmalı")
    assert "timeEndPeriod" in caplog.text, f"bitiş hatası günlüğe yazılmalı: {caplog.text!r}"


def test_guc_kisitlamasi_ayari_uygulanamazsa_zamanlayici_YINE_istenir(yo, monkeypatch, caplog):
    w = _Winmm()
    monkeypatch.setattr(yo, "_winmm", lambda: w)
    monkeypatch.setattr(yo, "_zamanlayici_cozunurlugunu_koru", lambda: False)
    with caplog.at_level(logging.INFO, logger=yo.__name__):
        yo.gir()
    _beklenen(w, 0.001, [("bas", 1)], "güç kısıtlaması ayarı reddedilse de dönem istenmeli")
    assert "güç kısıtlaması" in caplog.text, f"günlükte iz yok: {caplog.text!r}"
    yo.cik()


@pytest.mark.skipif(sys.platform != "win32", reason="gerçek winmm / kernel32 yalnız Windows'ta")
def test_GERCEK_windows_cagrilari_calisir(monkeypatch):
    from pemf_backend.ai import reply_priority as yo

    # Windows 11: True · eski sürüm / sunucu (bayrak tanınmaz): False — ikisinde de istisna YOK
    assert isinstance(yo._zamanlayici_cozunurlugunu_koru(), bool), "SetProcessInformation istisnasız dönmeli"
    w = yo._winmm()
    assert (w.timeBeginPeriod(1), w.timeEndPeriod(1)) == (0, 0), "winmm timeBeginPeriod / timeEndPeriod başarısız"
