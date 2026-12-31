# -*- coding: utf-8 -*-
"""INC-D-20 (SHP-15 bellek kolu, Y597 / K-d13 (1)–(2)) — yara modeli (CPN, ~2,5 GB özel bellek) açılışta değil MODÜL AÇILINCA ısınır,
son kullanımdan 15 dk sonra bellekten BIRAKILIR.

ÖLÇÜLEN KUSUR (D:G2a, DY düzeneği): araştırma paketi kurulu makinede yara modeli açılışta ısınıyor ve hiç bırakılmıyordu → boşta özel
bellek +2,5 GB (SURUM 4,0 GB ölçüsü). Bırakma yolu (`birak`) ve "modül açıldı, ısıt" ucu YOKTU — açılış ısıtması kapatılamazdı
(INC-D-21: D, bu uç birleşince `api_server._scratch_isit_baslat`'ı kapatır).

KAPI (davranış): (1) `birak()` yüklü modeli önbellekten çıkarır, analiz / ısıtma sürerken (tek-iş kilidi) HİÇBİR ŞEY yapmaz; (2)
`POST /api/ai/vision/scratch/isit` idempotent: yoksa ısıtmayı AYRI iş parçacığında başlatır ("hazirlaniyor"), yüklüyse "hazir",
GPU servisinde "mikroservis", paket yoksa "kurulu_degil"; JSON gövdesiz (basit POST) 422; (3) boşta zamanlayıcı süre dolunca bırakır,
dolmadıysa kalan süreye, kilit doluysa 60 sn sonraya yeniden kurulur; (4) gömülü analiz son kullanımı yeniler. 15 dk TEST SABİTİDİR
(mutasyon hedefinden okunmaz). Model YÜKLENMEZ: önbellek / `isit` / `scratch_analiz` sahte, torch sahte modül.
"""

from __future__ import annotations

import sys
import threading
import time
import types

import numpy as np
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

BOSTA_SN = 15 * 60


@pytest.fixture()
def ipd(monkeypatch):
    import pemf_ai.inference_scratch_assay.inference_scratch_assay as m

    monkeypatch.setattr(m, "_PREDICTOR_CACHE", {})
    monkeypatch.setattr(m, "_AYIRICI_BEKLEME_SN", 0.0)
    yield m
    if m._KILIT.locked():
        m._KILIT.release()


def _sahte_torch(monkeypatch, *, cuda: bool = True, hata: bool = False):
    sayac = {"bosalt": 0}

    def _var():
        if hata:
            raise RuntimeError("cuda sürücüsü yok")
        return cuda

    t = types.ModuleType("torch")
    t.cuda = types.SimpleNamespace(
        is_available=_var, empty_cache=lambda: sayac.__setitem__("bosalt", sayac["bosalt"] + 1)
    )
    t.empty = lambda boy: sayac.setdefault("ayir", []).append(boy)
    monkeypatch.setitem(sys.modules, "torch", t)
    return sayac


# ── 1) birak() / durum() ────────────────────────────────────────────────────────────────────────────────────────────────────
def test_birak_YUKLU_modeli_onbellekten_cikarir_ve_CUDA_onbellegini_bosaltir(ipd, monkeypatch):
    sayac = _sahte_torch(monkeypatch)
    ipd._PREDICTOR_CACHE["cpn"] = object()
    assert ipd.durum() == "hazir"
    assert ipd.birak() is True
    assert "cpn" not in ipd._PREDICTOR_CACHE
    assert sayac["bosalt"] == 1
    assert ipd.durum() == "yok"
    assert not ipd._KILIT.locked(), "bırakma kilidi geri vermeli"


def test_birak_ANALIZ_SURERKEN_hicbir_sey_yapmaz_kilit_BEKLENMEZ(ipd, monkeypatch):
    _sahte_torch(monkeypatch)
    ipd._PREDICTOR_CACHE["cpn"] = object()
    assert ipd._KILIT.acquire(blocking=False)
    t0 = time.monotonic()
    assert ipd.birak() is False
    assert time.monotonic() - t0 < 1.0
    assert "cpn" in ipd._PREDICTOR_CACHE, "analiz sürerken model bellekten ÇIKARILMAZ"


def test_birak_model_YOKKEN_false_ve_durum_kilitliyken_HAZIRLANIYOR(ipd, monkeypatch):
    sayac = _sahte_torch(monkeypatch)
    assert ipd.birak() is False
    assert sayac["bosalt"] == 0
    assert ipd.durum() == "yok"
    assert ipd._KILIT.acquire(blocking=False)
    assert ipd.durum() == "hazirlaniyor"


def test_birak_CUDA_yoksa_bosaltmaz_torch_yuklu_degilse_ICE_AKTARMAZ(ipd, monkeypatch):
    sayac = _sahte_torch(monkeypatch, cuda=False)
    ipd._PREDICTOR_CACHE["cpn"] = object()
    assert ipd.birak() is True
    assert sayac["bosalt"] == 0
    monkeypatch.delitem(sys.modules, "torch", raising=False)
    ipd._PREDICTOR_CACHE["cpn"] = object()
    assert ipd.birak() is True
    assert "torch" not in sys.modules, "bırakma torch'u İÇE AKTARMAZ (A9)"


def test_birak_CUDA_hatasi_birakmayi_dusurmez(ipd, monkeypatch, caplog):
    _sahte_torch(monkeypatch, hata=True)
    ipd._PREDICTOR_CACHE["cpn"] = object()
    with caplog.at_level("WARNING", logger="pemf.scratch"):
        assert ipd.birak() is True
    assert "cpn" not in ipd._PREDICTOR_CACHE
    assert any("CUDA" in r.getMessage() for r in caplog.records)


# INC-B-36 (GUV-1 ölçümü, gerçek model + torch 2.1.2 CPU / Windows): `birak()` önbelleği boşaltıyordu ama süreç 3,9 GB'ta KALIYORDU. İki neden:
# (a) `celldetection.mpi.mpi` mpi4py yokken hatayı yığın iziyle saklar → iz `CellSegmentationPredictor.__init__` çerçevesini (self) yaşatır;
# (b) torch'un CPU ayırıcısı (mimalloc) serbest bloğu işletim sistemine ancak SONRAKİ büyük ayırmada geri verir. İkisi birlikte: 3901 → 1452 MB.
def test_KRITIK_ilk_ice_aktarmada_SAKLANAN_hata_izi_modeli_YASATMAZ(ipd, monkeypatch):
    import gc
    import weakref

    paket = types.ModuleType("celldetection")
    mpi = types.ModuleType("celldetection.mpi.mpi")
    mpi.ADI = "x"
    komsu = types.ModuleType("celldetectionx")

    def _hata_sakla(modul):
        try:
            raise ModuleNotFoundError("No module named 'mpi4py'")
        except ModuleNotFoundError as e:
            modul._ERR = e

    monkeypatch.setitem(sys.modules, "celldetection", paket)
    cpn = types.ModuleType("pemf_ai.inference_scratch_assay.cell.cpn")
    cpn.CpnInterface = object
    prep = types.ModuleType("pemf_ai.inference_scratch_assay.cell.prep")
    prep.multi_norm = len
    monkeypatch.setitem(sys.modules, "pemf_ai.inference_scratch_assay.cell.cpn", cpn)
    monkeypatch.setitem(sys.modules, "pemf_ai.inference_scratch_assay.cell.prep", prep)

    class _Kurucu:
        def __init__(self):
            _hata_sakla(mpi)  # içe aktarma sırasında saklanan hatanın izi bu çerçeveyi (self) tutar
            _hata_sakla(komsu)
            monkeypatch.setitem(sys.modules, "celldetection.mpi.mpi", mpi)
            assert ipd._cell_import() == (object, len)
            komsu._ERR.__traceback__ = None

    nesne = _Kurucu()
    zayif = weakref.ref(nesne)
    del nesne
    gc.collect()
    assert zayif() is None, "saklanan yığın izi modeli bellekte tutuyor"
    assert "mpi4py" in str(mpi._ERR), "hatanın kendisi (iletisi) durmalı"


def test_saklanan_iz_yalniz_O_paketten_silinir(ipd, monkeypatch):
    def _hatali(ad):
        m = types.ModuleType(ad)
        try:
            raise ValueError(ad)
        except ValueError as e:
            m._ERR = e
        monkeypatch.setitem(sys.modules, ad, m)
        return m

    ic, dis = _hatali("celldetection.alt"), _hatali("celldetectionx")
    ipd._sakli_yigin_izlerini_birak()
    assert ic._ERR.__traceback__ is None
    assert dis._ERR.__traceback__ is not None


def test_KRITIK_birakinca_ayirici_bellegi_GERI_VERIR_kilit_DISINDA(ipd, monkeypatch):
    sayac = _sahte_torch(monkeypatch)
    kilitli = []
    monkeypatch.setattr(sys.modules["torch"], "empty", lambda boy: kilitli.append((boy, ipd._KILIT.locked())))
    ipd._PREDICTOR_CACHE["cpn"] = object()
    assert ipd.birak() is True
    assert len(kilitli) >= 3, "mimalloc her turda yalnız bir bölümü geri verir"
    assert all(boy >= 10_000_000 and not k for boy, k in kilitli), (
        "tetik ayırması büyük ve tek-iş kilidi DIŞINDA olmalı"
    )
    assert sayac["bosalt"] == 1


def test_KRITIK_birakmada_her_turdan_ONCE_beklenir_bellek_ancak_boyle_geri_doner(monkeypatch):
    """DA-60 (B-G7b-TD-5): ölçülen 3901 → 1540 MB inişi ancak "bekle + ayır" turlarıyla oluyor. Üretim değeri okunur (`ipd` fikstürü onu
    sıfırlıyor); uykunun silinmesi ya da sıfırlanması model bırakıldığı hâlde belleği süreçte bırakır."""
    import pemf_ai.inference_scratch_assay.inference_scratch_assay as m

    sira: list = []
    monkeypatch.setattr(time, "sleep", lambda sn: sira.append(("bekle", sn)))
    m._ayiriciyi_bosalt(types.SimpleNamespace(empty=lambda boy: sira.append(("ayır", boy))))
    assert sira == [("bekle", 1.0), ("ayır", 20_000_000)] * 4


def test_birakma_sirasinda_ANALIZ_baslarsa_ayirici_turlari_durur(ipd, monkeypatch):
    _sahte_torch(monkeypatch)
    tur = []

    def _bos(boy):
        tur.append(boy)
        ipd._KILIT.acquire(blocking=False)  # yeni analiz kilidi aldı

    monkeypatch.setattr(sys.modules["torch"], "empty", _bos)
    ipd._PREDICTOR_CACHE["cpn"] = object()
    assert ipd.birak() is True
    assert len(tur) == 1


# ── 2) POST /api/ai/vision/scratch/isit ─────────────────────────────────────────────────────────────────────────────────────
class _SahteZamanlayici:
    kurulan: list = []

    def __init__(self, sn, hedef):
        self.sn, self.hedef, self.daemon, self.name, self.basladi = sn, hedef, False, "", False
        _SahteZamanlayici.kurulan.append(self)

    def start(self):
        self.basladi = True


@pytest.fixture()
def air(monkeypatch, ipd):
    from pemf_backend.api import ai_router as m

    _SahteZamanlayici.kurulan = []
    # `Timer` bütün sürecindir: önceki testten kalan iş parçacığının kurduğu zamanlayıcı gerçek kalır, sayılmaz (R3, tam koşuda bir kez kırmızı).
    gercek, denetle = threading.Timer, m._scratch_bosta_denetle
    monkeypatch.setattr(
        m._ai_threading,
        "Timer",
        lambda sn, hedef, *a, **k: (_SahteZamanlayici if hedef is denetle else gercek)(sn, hedef, *a, **k),
    )
    monkeypatch.setattr(m, "_scratch_bosta", {"son": 0.0, "zamanlayici": None})
    monkeypatch.setattr(m, "ai_service_enabled", lambda: False)
    monkeypatch.setattr(m, "_ai_loop_active", False)
    monkeypatch.setattr(m, "_ai_hazirlik_active", False)
    from pemf_backend.api import api_server

    monkeypatch.setattr(api_server, "_active_session", {"is_active": False})
    monkeypatch.setitem(api_server._live_state, "coils", {i: {"id": i + 1, "running": False} for i in range(8)})
    return m


@pytest.fixture()
def uc(air, ipd, monkeypatch):
    from pemf_backend.api import api_server

    isit_cagri = []
    bitti = threading.Event()

    def _isit():
        isit_cagri.append(threading.current_thread().name)
        ipd._PREDICTOR_CACHE["cpn"] = object()
        bitti.set()
        return "cpu"

    monkeypatch.setattr(ipd, "isit", _isit)
    api_server.app.dependency_overrides[air.require_research] = lambda: True
    try:
        yield TestClient(api_server.app, client=("127.0.0.1", 51234)), isit_cagri, bitti
    finally:
        api_server.app.dependency_overrides.pop(air.require_research, None)


@pytest.fixture()
def kurulan(air, monkeypatch):
    """DA-60 (G5b4a-06): uçta kurulan iş parçacıklarının adları (parçacık koşmaz). "Isıtma başlatılmadı" bekleyerek değil kurulum
    sayılarak ölçülür: yük altında geç koşan parçacık 0,2 sn'lik beklemeden kaçabilirdi. Yalnız ucun `threading` adı değişir."""
    adlar: list = []
    sahte = types.SimpleNamespace(**vars(threading))
    sahte.Thread = lambda **k: adlar.append(k.get("name")) or types.SimpleNamespace(start=lambda: None)
    monkeypatch.setattr(air, "_ai_threading", sahte)
    return adlar


def _isit(client, govde=None):
    return client.post("/api/ai/vision/scratch/isit", json={} if govde is None else govde)


def test_isit_model_YOKKEN_ayri_is_parcaciginda_isitir_sonra_HAZIR_ve_IDEMPOTENT(uc, air):
    client, isit_cagri, bitti = uc
    r = _isit(client)
    assert r.status_code == 200, r.text
    assert r.json()["durum"] == "hazirlaniyor"
    assert bitti.wait(5)
    assert isit_cagri == ["scratch-isit"], "ısıtma varsayılan yürütücüde değil AYRI iş parçacığında"
    r2 = _isit(client)
    assert r2.json()["durum"] == "hazir"
    assert isit_cagri == ["scratch-isit"], "yüklü modelde ikinci ısıtma YOK"
    assert air._scratch_bosta["son"] > 0
    assert len(_SahteZamanlayici.kurulan) == 1, "her kullanımda TEK boşta zamanlayıcısı"
    z = _SahteZamanlayici.kurulan[0]
    assert z.basladi and z.daemon and z.sn == BOSTA_SN


def test_isit_YUKLENIRKEN_ikinci_isitma_baslatmaz(uc, ipd, kurulan):
    client, _, _ = uc
    assert ipd._KILIT.acquire(blocking=False)
    r = _isit(client)
    assert r.json()["durum"] == "hazirlaniyor"
    assert kurulan == []
    ipd._KILIT.release()
    _isit(client)
    assert kurulan == ["scratch-isit"], "ara doğrulama: ölçü ısıtmanın kurulduğu kolu görüyor"


def test_isit_GPU_servisinde_MIKROSERVIS_paket_yoksa_KURULU_DEGIL(uc, air, kurulan, monkeypatch):
    client, _, _ = uc
    monkeypatch.setattr(air, "ai_service_enabled", lambda: True)
    assert _isit(client).json()["durum"] == "mikroservis"
    monkeypatch.setattr(air, "ai_service_enabled", lambda: False)
    import importlib.util as iu

    gercek = iu.find_spec
    monkeypatch.setattr(iu, "find_spec", lambda ad, *a, **k: None if ad.endswith(".cell.cpn") else gercek(ad, *a, **k))
    assert _isit(client).json()["durum"] == "kurulu_degil"
    assert kurulan == []
    assert air._scratch_bosta["son"] == 0.0, "ısıtılmayan modelde boşta zamanlayıcısı kurulmaz"


def test_isit_JSON_govdesiz_basit_POST_422_ve_arastirma_yetkisi_ister(uc, air, kurulan):
    client, _, _ = uc
    r = client.post("/api/ai/vision/scratch/isit")
    assert r.status_code == 422
    from pemf_backend.api import api_server

    def _yetkisiz():
        raise HTTPException(status_code=403, detail="arastirma yok")

    api_server.app.dependency_overrides[air.require_research] = _yetkisiz
    assert _isit(client).status_code == 403
    assert kurulan == []


# ── 3) boşta zamanlayıcısı ──────────────────────────────────────────────────────────────────────────────────────────────────
def test_bosta_SURE_DOLUNCA_birakir(air, ipd):
    ipd._PREDICTOR_CACHE["cpn"] = object()
    air._scratch_bosta["son"] = time.monotonic() - BOSTA_SN - 1
    air._scratch_bosta_denetle()
    assert "cpn" not in ipd._PREDICTOR_CACHE
    assert _SahteZamanlayici.kurulan == []
    assert air._scratch_bosta["zamanlayici"] is None


def test_bosta_ARADA_KULLANILDIYSA_birakmaz_kalan_sureye_kurar(air, ipd):
    ipd._PREDICTOR_CACHE["cpn"] = object()
    air._scratch_bosta["son"] = time.monotonic() - 60
    air._scratch_bosta_denetle()
    assert "cpn" in ipd._PREDICTOR_CACHE
    assert len(_SahteZamanlayici.kurulan) == 1
    z = _SahteZamanlayici.kurulan[0]
    assert BOSTA_SN - 120 < z.sn <= BOSTA_SN - 60
    assert z.basladi and air._scratch_bosta["zamanlayici"] is z


def test_bosta_KILIT_DOLUYSA_60_sn_sonra_yeniden_model_YOKSA_kurmaz(air, ipd):
    ipd._PREDICTOR_CACHE["cpn"] = object()
    air._scratch_bosta["son"] = time.monotonic() - BOSTA_SN - 1
    assert ipd._KILIT.acquire(blocking=False)
    air._scratch_bosta_denetle()
    assert "cpn" in ipd._PREDICTOR_CACHE
    assert len(_SahteZamanlayici.kurulan) == 1, "kilit doluyken bırakma sonraya kurulmalı"
    assert _SahteZamanlayici.kurulan[0].sn == 60.0
    ipd._KILIT.release()
    ipd._PREDICTOR_CACHE.clear()
    _SahteZamanlayici.kurulan = []
    air._scratch_bosta_denetle()
    assert _SahteZamanlayici.kurulan == []


# INC-B-36 / INC-B-35 (1) GUV-1: bırakma (gc + büyük bellek boşaltma, GIL altında yüzlerce ms) sürüş SÜRERKEN yapılmaz — HTTP ACİL DURDUR'un
# koştuğu olay döngüsünü ve STM canlılık yazımını duraklatmasın. Kilit de tutulmaz: olay döngüsü aynı kilidi alıyor (`_scratch_kullanildi`).
def _seans(air, monkeypatch):
    from pemf_backend.api import api_server

    monkeypatch.setattr(api_server, "_active_session", {"is_active": True})


def _bobin(air, monkeypatch):
    from pemf_backend.api import api_server

    monkeypatch.setitem(api_server._live_state, "coils", {i: {"id": i + 1, "running": i == 4} for i in range(8)})


@pytest.mark.parametrize(
    "surus",
    [
        _seans,
        _bobin,
        lambda air, mp: mp.setattr(air, "_ai_loop_active", True),
        lambda air, mp: mp.setattr(air, "_ai_hazirlik_active", True),
    ],
    ids=["seans", "bobin", "ai_pro", "ai_pro_hazirlik"],
)
def test_KRITIK_SURUS_SURERKEN_birakma_ERTELENIR_bitince_birakir(air, ipd, monkeypatch, surus):
    ipd._PREDICTOR_CACHE["cpn"] = object()
    air._scratch_bosta["son"] = time.monotonic() - BOSTA_SN - 1
    with monkeypatch.context() as mp:
        surus(air, mp)
        threading.Timer(30, print)  # başka testten kalan iş parçacığı gibi (başlatılmaz): sayılmamalı
        air._scratch_bosta_denetle()
        assert "cpn" in ipd._PREDICTOR_CACHE, "sürüş sürerken model bırakılmaz"
        assert [z.sn for z in _SahteZamanlayici.kurulan] == [60.0]
    air._scratch_bosta_denetle()
    assert "cpn" not in ipd._PREDICTOR_CACHE
    assert len(_SahteZamanlayici.kurulan) == 1


# INC-D-75 (10) / G7b-XS-4 ölçümü (gerçek ACİL DURDUR ucu + sahte kart, gerçek model): modelin İLK yüklemesi sürerken STOP'un porta yazılması
# 184 istekte en çok 281 ms'ye çıktı (yüksüz ≤ 31 ms; ölçüt 250 ms) → bobin sürülürken yalnız modül açıldı diye model YÜKLENMEZ.
@pytest.mark.parametrize(
    "surus",
    [
        _seans,
        _bobin,
        lambda air, mp: mp.setattr(air, "_ai_loop_active", True),
        lambda air, mp: mp.setattr(air, "_ai_hazirlik_active", True),
    ],
    ids=["seans", "bobin", "ai_pro", "ai_pro_hazirlik"],
)
def test_KRITIK_SURUS_SURERKEN_modul_acilinca_model_YUKLENMEZ_bitince_yuklenir(uc, air, kurulan, monkeypatch, surus):
    client, _, _ = uc
    with monkeypatch.context() as mp:
        surus(air, mp)
        r = _isit(client)
        assert r.status_code == 200, r.text
        # arayüz sözleşmesi: modeli ilk analiz yükleyecek → ekran o analizde "Model hazırlanıyor…" der
        assert r.json()["durum"] == "hazirlaniyor"
        assert kurulan == [], "bobin sürülürken model belleğe alınmamalı"
    assert _isit(client).json()["durum"] == "hazirlaniyor"
    assert kurulan == ["scratch-isit"]


def test_KRITIK_birakma_bosta_kilidi_DISINDA_arada_kullanildiysa_ikinci_zamanlayici_KURULMAZ(air, ipd, monkeypatch):
    ipd._PREDICTOR_CACHE["cpn"] = object()
    air._scratch_bosta["son"] = time.monotonic() - BOSTA_SN - 1
    gorulen = []

    def _birak():
        gorulen.append(air._scratch_bosta_kilit.locked())
        if not gorulen[-1]:
            air._scratch_kullanildi()  # olay döngüsü tam bu anda kullanım bildirir: beklemez, kendi zamanlayıcısını kurar
        return False

    monkeypatch.setattr(ipd, "birak", _birak)
    air._scratch_bosta_denetle()
    assert gorulen == [False], "bırakma sırasında boşta kilidi tutulmamalı"
    assert [z.sn for z in _SahteZamanlayici.kurulan] == [BOSTA_SN], "tek zamanlayıcı: kullanımın kurduğu"


# K-b49 / INC-B-34 (5) DOG-1: ısıtma sürerken gelen analiz 429 alır; nedeni AYRI söylenir (gövde metni + `X-PEMF-Neden`) → arayüz bekleyip
# kendiliğinden yeniden dener. Yanıt DÖNDÜRÜLMEZ, istisna fırlatılır: dönen 429 jeton düşürürdü (`jeton_tuketimi`).
def _mesgul_istek(air, ipd, monkeypatch, onbellek, kilitli, beklerken=lambda: None):
    from pemf_backend.api import api_server

    async def _coz(file, image_base64, label=""):
        return np.zeros((64, 64, 3), np.uint8)

    def _mesgul(*a, **k):
        beklerken()
        raise ipd.ScratchMesgul("meşgul")

    monkeypatch.setattr(air, "_decode_image", _coz)
    monkeypatch.setattr(ipd, "scratch_analiz", _mesgul)
    if onbellek:
        ipd._PREDICTOR_CACHE["cpn"] = object()
    if kilitli:
        assert ipd._KILIT.acquire(blocking=False)
    api_server.app.dependency_overrides[air.require_research] = lambda: True
    try:
        client = TestClient(api_server.app, client=("127.0.0.1", 51234))
        return client.post(
            "/api/ai/vision/scratch", data={"image_base64": "x", "scratch_yonu": "dikey", "pixel_mm": "0.0016"}
        )
    finally:
        api_server.app.dependency_overrides.pop(air.require_research, None)


def test_KRITIK_model_HAZIRLANIRKEN_429_nedeni_ayri(air, ipd, monkeypatch):
    r = _mesgul_istek(air, ipd, monkeypatch, onbellek=False, kilitli=True)
    assert r.status_code == 429, r.text
    assert r.headers.get("x-pemf-neden") == "model_hazirlaniyor"
    assert "hazırlanıyor" in r.json()["detail"] and "başka bir analiz" not in r.json()["detail"]


def test_KRITIK_SIRA_isitma_kilit_beklenirken_BITTI_neden_yine_model_hazirlaniyor(air, ipd, monkeypatch):
    def _isitma_bitti():
        ipd._PREDICTOR_CACHE["cpn"] = object()  # ısıtma bitti ama kilidi başka istek kaptı

    r = _mesgul_istek(air, ipd, monkeypatch, onbellek=False, kilitli=True, beklerken=_isitma_bitti)
    assert r.status_code == 429, r.text
    assert r.headers.get("x-pemf-neden") == "model_hazirlaniyor"


def test_KRITIK_SIRA_isitma_istekten_SONRA_basladi_neden_yine_model_hazirlaniyor(air, ipd, monkeypatch):
    """DA-60 (B-G7b-TD-4): istek geldiğinde model yok ve kilit boştu; ısıtma kilidi analizden önce kaptı."""
    r = _mesgul_istek(
        air, ipd, monkeypatch, onbellek=False, kilitli=False, beklerken=lambda: ipd._KILIT.acquire(blocking=False)
    )
    assert r.status_code == 429, r.text
    assert r.headers.get("x-pemf-neden") == "model_hazirlaniyor"


def test_KARSIT_model_yuklu_baska_ANALIZ_surerken_429_genel_metin_neden_YOK(air, ipd, monkeypatch):
    r = _mesgul_istek(air, ipd, monkeypatch, onbellek=True, kilitli=True)
    assert r.status_code == 429, r.text
    assert "x-pemf-neden" not in r.headers
    assert "başka bir analiz sürüyor" in r.json()["detail"]


def test_gomulu_ANALIZ_son_kullanimi_yeniler(air, ipd, monkeypatch):
    from pemf_backend.api import api_server

    async def _coz(file, image_base64, label=""):
        return np.zeros((64, 64, 3), np.uint8)

    monkeypatch.setattr(air, "_decode_image", _coz)
    monkeypatch.setattr(ipd, "scratch_analiz", lambda *a, **k: {"n_cells": 3, "closure": None})
    api_server.app.dependency_overrides[air.require_research] = lambda: True
    try:
        client = TestClient(api_server.app, client=("127.0.0.1", 51234))
        r = client.post(
            "/api/ai/vision/scratch", data={"image_base64": "x", "scratch_yonu": "dikey", "pixel_mm": "0.0016"}
        )
    finally:
        api_server.app.dependency_overrides.pop(air.require_research, None)
    assert r.status_code == 200, r.text
    assert air._scratch_bosta["son"] > 0
    assert len(_SahteZamanlayici.kurulan) == 1
