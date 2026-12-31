# Author: mertaygn, cglrgrkn
"""2.4.5: hazırlık durdurulurken yenisi başlatılır (örnek değişince «Başlat»a hemen basmak) → tek kamera, tek döngü.

`/hazirlik/durdur` bayrağı indirip eski döngünün o anki ölçümünü / model yüklemesini bitirmesini bekler. Bu arada gelen `/hazirlik/baslat`
bayrağı yeniden kaldırıyordu: durdurulan döngü de sürüyor, iki döngü aynı kamerayı açıyor, eskisinin hatası yenisini kapatıyordu.
#3: «Vazgeç» hangi hazırlıktan vazgeçtiğini söyler; bu arada başka ekranın devraldığı hazırlık durmaz.
GERÇEK: uçlar, döngü, iş parçacıkları. SAHTE: kamera, konum bulma, model yükleme.
"""

from __future__ import annotations

import sys
import threading
import time
import traceback

import numpy as np
import pytest
from fastapi.testclient import TestClient

BASLAT, DURDUR = "/api/ai/pro/hazirlik/baslat", "/api/ai/pro/hazirlik/durdur"


def _bekle(kosul, sure=10.0):
    son = time.monotonic() + sure
    while time.monotonic() < son:
        if kosul():
            return True
        time.sleep(0.01)
    return False


class _Adim:
    """İlk çağrıda testin iznini bekleyen adım (ölçüm ya da yükleme)."""

    def __init__(self):
        self.girdi, self.izin, self.cagri = threading.Event(), threading.Event(), 0

    def __call__(self):
        self.cagri += 1
        ilk = self.cagri == 1
        if ilk:
            self.girdi.set()
            assert self.izin.wait(20)
        return ilk


@pytest.fixture()
def o(monkeypatch):
    import pemf_backend.api.ai_router as air
    import pemf_backend.api.api_server as apis

    monkeypatch.setattr(air, "_ai_organ_cache", dict(air._ai_organ_cache, at=0.0, organ_id=-1, localized=False))
    for ad, deger in {
        "_ai_organ_id": 0,
        "_ai_loop_active": False,
        "_ai_hazirlik_active": False,
        "_ai_hazirlik_thread": None,
    }.items():
        monkeypatch.setattr(air, ad, deger)
    monkeypatch.setattr(type(air._aktif_saglayici()), "join_timeout_s", 0.2)

    class Kamera:
        acik, acilan, en_cok = 0, 0, 0

        def __init__(self, *a):
            Kamera.acilan += 1
            Kamera.acik += 1
            Kamera.en_cok = max(Kamera.en_cok, Kamera.acik)

        def isOpened(self):
            return True

        def read(self):
            return True, np.zeros((8, 8, 3), dtype=np.uint8)

        def release(self):
            Kamera.acik -= 1

    class Ortam:
        kamera = Kamera
        olcum, yukleme = _Adim(), _Adim()
        istemci = TestClient(apis.app)

        def durum(self):
            return self.istemci.get("/api/ai/pro/status").json()

        def iste(self, yol, **govde):
            r = self.istemci.post(yol, json=govde)
            assert r.status_code == 200, r.text

    ortam = Ortam()
    ortam.air = air
    ortam.yukleme.izin.set()
    ortam.olcum.izin.set()
    monkeypatch.setattr(air.cv2, "VideoCapture", Kamera)
    monkeypatch.setattr(air, "_get_or_load_catorgan", lambda: ortam.yukleme() and None)
    monkeypatch.setattr(
        air, "_localize_organ", lambda f, no: ortam.olcum() and None or (True, 1.0, 2.0, 3.0, 0.9, None, True)
    )
    yield ortam
    ortam.yukleme.izin.set()
    ortam.olcum.izin.set()
    air._ai_hazirlik_durdur_ic()
    if not _bekle(
        lambda: Kamera.acik == 0
    ):  # yük altında bir kez görüldü, yinelenemedi: bir daha olursa nerede beklediği yazılsın
        t = air._ai_hazirlik_thread
        yigin = sys._current_frames().get(t.ident) if t else None
        pytest.fail(
            f"test bitince kamera açık kaldı ({Kamera.acik}): {''.join(traceback.format_stack(yigin)) if yigin else t}"
        )


def test_KRITIK_olcum_surerken_durdurulup_yeniden_baslatilan_hazirlik_TEK_kamera_acar(o):
    o.olcum.izin.clear()
    o.iste(BASLAT, organ_id=3)
    assert o.olcum.girdi.wait(10)
    eski = o.air._ai_hazirlik_thread
    o.iste(DURDUR)  # eski döngü ölçümün içinde: süre dolar, kamera hâlâ onda
    assert eski.is_alive() and o.kamera.acik == 1
    o.iste(BASLAT, organ_id=5)
    yeni = o.air._ai_hazirlik_thread
    assert yeni is not eski and o.durum()["hazirlikActive"] is True
    time.sleep(0.3)
    assert o.kamera.acilan == 1, "eski önizleme kamerayı bırakmadan yenisi açtı"
    o.olcum.izin.set()
    assert _bekle(lambda: not eski.is_alive()), "durdurulan önizleme sürüyor"
    assert _bekle(lambda: o.durum()["localized"])
    assert (o.kamera.acilan, o.kamera.en_cok) == (2, 1)
    assert o.durum()["hazirlikActive"] is True and yeni.is_alive()


@pytest.mark.parametrize("bozuk", [False, True], ids=["yuklendi", "yuklenemedi"])
def test_KRITIK_yuklenirken_durdurulan_hazirlik_kamera_ACMAZ_ve_yenisini_BOZMAZ(o, monkeypatch, bozuk):
    def yukle():
        if o.yukleme() and bozuk:
            raise RuntimeError("model yok")

    monkeypatch.setattr(o.air, "_get_or_load_catorgan", yukle)
    o.yukleme.izin.clear()
    o.iste(BASLAT, organ_id=3)
    assert o.yukleme.girdi.wait(10)
    eski = o.air._ai_hazirlik_thread
    o.iste(DURDUR)
    o.iste(BASLAT, organ_id=5)
    o.yukleme.izin.set()
    assert _bekle(lambda: o.durum()["localized"])
    son = o.durum()
    assert son["hazirlikActive"] is True and not son["hazirlikHata"], "eski önizlemenin hatası yenisine yazıldı"
    assert not eski.is_alive() and (o.kamera.acilan, o.kamera.en_cok) == (1, 1)


def test_KRITIK_durdurma_beklerken_baslayan_hazirlik_sonradan_DURDURULABILIR(o):
    """Bekleyen durdurma isteği dönünce yeni iş parçacığının kaydını silmez: seans başlarken kameranın bırakılması yine beklenir."""
    o.olcum.izin.clear()
    monotonik = type(o.air._aktif_saglayici())
    monotonik.join_timeout_s = 10.0
    o.iste(BASLAT, organ_id=3)
    assert o.olcum.girdi.wait(10)
    durduran = threading.Thread(target=o.iste, args=(DURDUR,))
    durduran.start()
    assert _bekle(lambda: not o.air._ai_hazirlik_active)
    o.iste(BASLAT, organ_id=5)
    yeni = o.air._ai_hazirlik_thread
    o.olcum.izin.set()
    durduran.join(10)
    assert _bekle(lambda: o.durum()["localized"]) and o.durum()["hazirlikActive"] is True
    o.air._ai_hazirlik_durdur_ic()
    assert not yeni.is_alive() and o.kamera.acik == 0, "kamera bırakılmadan dönüldü"


@pytest.mark.parametrize("neden", ["sure_doldu", "yuklenemedi"])
def test_KRITIK_kendiliginden_biten_hazirlik_KAPALI_gorunur_ve_yeniden_baslatilabilir(o, monkeypatch, neden):
    if neden == "sure_doldu":
        monkeypatch.setattr(o.air, "_AI_HAZIRLIK_TAVAN_S", 0.2)
    else:
        monkeypatch.setattr(o.air, "_get_or_load_catorgan", lambda: 1 / 0)
    o.iste(BASLAT, organ_id=3)
    ilk = o.air._ai_hazirlik_thread
    ilk.join(10)
    son = o.durum()
    assert son["hazirlikActive"] is False and bool(son["hazirlikHata"]) is (neden == "yuklenemedi")
    o.iste(BASLAT, organ_id=5)
    assert o.air._ai_hazirlik_thread is not ilk, "biten hazırlık sürüyor sanılıyor, «Başlat» hiçbir şey yapmıyor"


PAMUK = {"patient_id": "h-pamuk", "patient_name": "Pamuk", "client_mode": "veterinarian", "model": "kedi"}
MIA = {**PAMUK, "patient_id": "h-mia", "patient_name": "Mia"}


@pytest.mark.parametrize(
    "vazgecen",
    [
        PAMUK,
        {**MIA, "client_mode": "researcher"},
        {**MIA, "model": "petri"},
        {**PAMUK, "patient_id": "", "patient_name": ""},
        {**PAMUK, "patient_id": "", "patient_name": "Mia"},
    ],
    ids=["baska_hasta", "baska_profil", "baska_model", "hastasiz", "yalniz_ad"],
)
def test_KRITIK_vazgecilen_hazirligi_baska_ekran_DEVRALDIYSA_onunki_DURMAZ(o, monkeypatch, vazgecen):
    o.iste(BASLAT, organ_id=3, **vazgecen | {"model": "kedi"})
    o.iste(BASLAT, organ_id=5, **MIA)
    kipler = []
    monkeypatch.setattr(o.air.ai_pro_hedef, "kosulsuz_ayarla", lambda *a: kipler.append(a))
    r = o.istemci.post(DURDUR, json=vazgecen)
    assert r.json() == {"status": "success", "baskasinin": True}
    assert o.durum()["hazirlikActive"] is True and kipler == [], "başka ekranın hazırlığı durdu ya da kipi değişti"
    assert o.istemci.post(DURDUR, json=MIA).json() == {"status": "success"}
    assert o.durum()["hazirlikActive"] is False and kipler


@pytest.mark.parametrize(
    "suren, istek",
    [
        (MIA, {"json": {}}),
        (MIA, {}),
        (MIA, {"content": b"{bozuk", "headers": {"Content-Type": "application/json"}}),
        (MIA, {"json": ["liste"]}),
        (MIA, {"json": {"model": "petri"}}),
        (MIA, {"json": {"patient_id": "h-mia"}}),
        (MIA, {"json": {"client_mode": "veterinarian", "model": "kedi"}}),
        (MIA, {"json": {**MIA, "patient_name": "Mia B."}}),
        ({}, {"json": PAMUK}),
        ({"client_mode": "veterinarian"}, {"json": PAMUK}),
        ({"patient_id": "h-pamuk"}, {"json": {**PAMUK, "client_mode": "researcher"}}),
        (
            {"patient_name": "Mia", "client_mode": "veterinarian"},
            {"json": {"client_mode": "veterinarian", "model": "kedi"}},
        ),
    ],
)
def test_KRITIK_KIMLIKSIZ_ya_da_kendi_hazirliginin_durdurmasi_bugunku_gibi_DURDURUR(o, suren, istek):
    o.iste(BASLAT, organ_id=3, **suren)
    assert o.istemci.post(DURDUR, **istek).json() == {"status": "success"}
    assert o.durum()["hazirlikActive"] is False


def test_bitmis_hazirligin_kimligi_sonraki_vazgeci_REDDETMEZ(o):
    """Kimlik hazırlık bitince de saklı kalır (öneri ona bakar); süren hazırlık yokken «başkasının» denmez."""
    o.iste(BASLAT, organ_id=3, **MIA)
    o.istemci.post(DURDUR, json=MIA)
    assert o.istemci.post(DURDUR, json=PAMUK).json() == {"status": "success"}


def test_KRITIK_hastaya_baglanamayan_uzak_istek_yine_DURDURUR(o, monkeypatch):
    """Girişsiz uzak ekranın hastası sunucuda saklanmaz, süren hazırlığın hastası da ona söylenmez: hasta denetlenmez."""
    monkeypatch.setattr(o.air, "_uzaktan_kimliksiz_mi", lambda r: True)
    o.iste(BASLAT, organ_id=3, **PAMUK)
    assert o.istemci.post(DURDUR, json=PAMUK).json() == {"status": "success"}
    assert o.durum()["hazirlikActive"] is False


@pytest.mark.parametrize("yol", ["/api/ai/pro/stop", "/api/hardware/emergency_stop", "/api/session/stop"])
def test_KRITIK_durdurma_uclari_KIMLIGE_BAKMAZ(o, monkeypatch, yol):
    """`/ai/pro/stop` başkasının kimliğiyle de hazırlığı bitirir; ACİL DURDUR ve seans durdurma aynı yanıtı verir."""
    monkeypatch.setattr(o.air, "_baskasinin_hazirligi_mi", lambda *a: pytest.fail("durdurma kimlik denetledi"))
    o.iste(BASLAT, organ_id=3, **MIA)
    try:
        assert o.istemci.post(yol, json=PAMUK).status_code == 200
        assert yol != "/api/ai/pro/stop" or o.durum()["hazirlikActive"] is False
    finally:
        from pemf_backend.device import estop_latch

        estop_latch.sifirla("test")
