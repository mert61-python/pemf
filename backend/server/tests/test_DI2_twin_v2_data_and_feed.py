# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""DI2 (istem 98 · Y436) — dijital ikiz v2 veri yapıcıları (`field/twin_data.py`), canlı yayın (`field/twin_feed.py`) ve sabit veri
üreteci (`tools/dev/twin_data_make.py`).

SÖZLEŞME (`DENETIM\\GELISTIRICI-MODULLERI\\ikiz-sozlesmesi-v2.md`):
  * geometri: bobinler ürünün ALAN MODELİYLE AYNI dönüşümle yerleşir — kabin merkezi → ölçüm → Δ_r (öteleme) geri → `AlanModeli.olcum_to_cst`
    = CST merkezi (bobin r'nin eşlendiği CST bobini); cetvelle fark ≤ 20 mm ve eşleme doğrulanmışsa `dogrulandi`; kalibrasyon yoksa yalnız çerçeve.
  * sensör: ölçülmeyen / doğrulanmamış değer None (0 DEĞİL); akım tazeliği; doygunluk.
  * hedef: BEYAZ LİSTE — hasta / hayvan / sahip / organ adı hiçbir yoldan geçmez.
  * yayın: yalnız abonelere; yeni aboneye geometri + hedef; değişince herkese; sensör yalnız YENİ MLX ölçümünde, ≤ 10 Hz; telemetri yolu
    abone yokken hiçbir şey saklamaz.
"""

from __future__ import annotations

import json
import math
import os
import threading
import time
import types

import pytest

from pemf_testkit import kok
from pemf_testkit.time_limit import DUZENEK_SN

KOK = str(kok())
KAL = os.path.join(KOK, "backend", "server", "tests", "data", "focus_calib_example.json")


@pytest.fixture
def K():
    with open(KAL, encoding="utf-8") as fh:
        return json.load(fh)


@pytest.fixture
def iv():
    from pemf_backend.field import twin_data

    twin_data.geometri_tablosu.cache_clear()
    twin_data.arsiv.cache_clear()
    yield twin_data
    twin_data.geometri_tablosu.cache_clear()
    twin_data.arsiv.cache_clear()


def _alan_cercevesi(K):
    """`AlanModeli.__init__`'in çerçeve öznitelikleri (tablo / ONNX gerektirmeden) — dönüşüm ÜRÜNÜN yöntemiyle koşsun."""
    cer = K["cerceve"]
    return types.SimpleNamespace(
        taban_cst_x=float(cer["taban_cst_x"]) + float(cer.get("yukseklik_ofset_mm", 0.0)),
        taban_y=-float(cer["cam_ic_mm"][1]) / 2.0,
        yc=float(cer["merkez_cst_y"]),
        zc=float(cer["merkez_cst_z"]),
    )


# ── geometri ──────────────────────────────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_DI2_geometri_ALAN_MODELIYLE_ayni_donusum_ve_oteleme(iv, K):
    from pemf_ai.focus import field as alan

    g = iv.geometri_verisi(K, None, 12.5, kaynak_tarihi="2026-11-18")
    assert g["durum"] == "tamam" and g["zaman"] == 12.5 and g["kaynakTarihi"] == "2026-11-18"
    assert g["kalibrasyon"] == alan.kalibrasyon_kimligi(K)
    T = iv.geometri_tablosu()
    cst = {b["cst"]: b for b in T["cstBobinler"]}
    sahte = _alan_cercevesi(K)
    ote = alan.bobin_otelemesi(K)
    assert [b["bobin"] for b in g["bobinler"]] == list(range(1, 8))
    for b in g["bobinler"]:
        r = b["bobin"]
        olcum = alan.backend_to_olcum(b["merkez"]) - ote[r - 1]
        geri = alan.AlanModeli.olcum_to_cst(sahte, olcum)
        beklenen = cst[int(K["esleme_gercek_cst"][str(r)])]["merkez"]
        assert max(abs(a - e) for a, e in zip(geri, beklenen)) < 0.06, (r, geri, beklenen)
        assert abs(math.hypot(*b["normal"]) - 1.0) < 1e-3
        assert b["yaricapMm"] == T["yaricapMm"] and b["kalinlikMm"] == T["kalinlikMm"] and b["kaynak"] == "cst"
    # bobin 1 ötelemesi (−2,1 / 21,8 / −13,8 ölçüm) kabin konumuna AYNEN yansır (x ve z ayna)
    b1 = g["bobinler"][0]["merkez"]
    sifir = iv.geometri_verisi(dict(K, bobin_oteleme_mm=None), None, 0.0)["bobinler"][0]["merkez"]
    assert [round(a - s, 1) for a, s in zip(b1, sifir)] == [2.1, 21.8, 13.8]
    assert g["cerceve"] == {
        "ad": "kabin",
        "birim": "mm",
        "eksenler": {"x": "sol", "y": "yukari", "z": "arka"},
        "camIc": [555.0, 350.0, 405.0],
        "tabanY": -175.0,
    }
    from pemf_backend.field.live_field_calc import ADIM_MM, izgara

    kok, boyut, _ = izgara(K["cerceve"]["cam_ic_mm"])
    assert g["alanIzgarasi"] == {
        "cerceve": "kabin",
        "kok": [round(float(v), 3) for v in kok],
        "adim": ADIM_MM,
        "boyut": [int(v) for v in boyut],
    }


def test_KRITIK_DI2_geometri_DOGRULANDI_cetvel_esigi_ve_esleme(iv, K):
    g = iv.geometri_verisi(K, None, 0.0)
    farklar = {b["bobin"]: b["cetvelFarkMm"] for b in g["bobinler"]}
    assert all(v is not None for v in farklar.values())
    for b in g["bobinler"]:
        assert b["dogrulandi"] is (b["cetvelFarkMm"] <= iv.CETVEL_ESIGI_MM)
    T = json.loads(json.dumps(iv.geometri_tablosu()))
    # cetvel bobin 1'in TAM üstünde → doğrulandı; eşleme doğrulanmamışsa HİÇBİRİ
    ilk = iv.geometri_verisi(K, None, 0.0, tablo=T)["bobinler"][0]
    from pemf_ai.focus.field import backend_to_olcum

    T["cetvel"]["bobinler"]["1"] = [float(v) for v in backend_to_olcum(ilk["merkez"])]
    del T["cetvel"]["bobinler"]["2"]
    g2 = iv.geometri_verisi(K, None, 0.0, tablo=T)
    assert g2["bobinler"][0]["dogrulandi"] is True and g2["bobinler"][0]["cetvelFarkMm"] == 0.0
    assert g2["bobinler"][1]["dogrulandi"] is False and g2["bobinler"][1]["cetvelFarkMm"] is None
    g3 = iv.geometri_verisi(dict(K, esleme_dogrulandi=False), None, 0.0, tablo=T)
    assert not any(b["dogrulandi"] for b in g3["bobinler"])


@pytest.mark.parametrize(
    "kod,beklenen",
    [
        ("kalibrasyonYok", "kalibrasyonYok"),
        ("kalibrasyonBozuk", "kalibrasyonBozuk"),
        ("eslemeDogrulanmadi", "kalibrasyonBozuk"),
        ("kalibrasyonEski", "kalibrasyonBozuk"),
    ],
)
def test_DI2_geometri_KALIBRASYONSUZ_yalniz_cerceve(iv, kod, beklenen):
    g = iv.geometri_verisi(None, kod, 3.0)
    assert g["durum"] == beklenen and g["kalibrasyon"] is None and g["bobinler"] == [] and g["alanIzgarasi"] is None
    assert g["cerceve"]["camIc"] == iv.geometri_tablosu()["camIcVarsayilan"]
    h = iv.geometri_hatasi(4.0)
    assert h["durum"] == "hata" and h["cerceve"] is None and h["bobinler"] == [] and h["zaman"] == 4.0


def test_KRITIK_DI2_depodaki_GEOMETRI_ve_ARSIV_sozlesme_bicimi(iv):
    T = iv.geometri_tablosu()
    assert sorted(b["cst"] for b in T["cstBobinler"]) == list(range(1, 8))
    assert sorted(T["cetvel"]["bobinler"], key=int) == [str(i) for i in range(1, 8)]
    for b in T["cstBobinler"]:  # eksen KABİN İÇİNE: merkezden içeri bakan yönle pozitif iç çarpım
        X, Y, Z = b["merkez"]
        orta = (43.25, 0.0, 0.0) if b["cst"] <= 4 else (b["merkez"][0], 0.0, 0.0)
        ice = [orta[0] - X, orta[1] - Y, orta[2] - Z]
        assert sum(a * c for a, c in zip(b["normal"], ice)) > 0, b
    govde, etag = iv.arsiv()
    assert iv.arsiv() == (govde, etag) and etag.startswith('"') and len(etag) == 22
    assert len(govde) <= 256 * 1024
    a = json.loads(govde)
    assert a["arsivSurumu"] == 1 and len(a["noktalar"]) > 100 and len(a["akimEgrisi"]) == 7
    izinli = {"kaynak", "tarih", "frekansHz", "dutyYuzde", "fazDerece", "kipMaskesi", "konumMm", "bMt", "eksenler", "n"}
    assert all(set(n) == izinli and len(n["dutyYuzde"]) == 7 and len(n["konumMm"]) == 3 for n in a["noktalar"])
    kimlikler = {k["kimlik"] for k in a["kaynaklar"]}
    assert {n["kaynak"] for n in a["noktalar"]} <= kimlikler and "duty_egrisi" in kimlikler
    assert all(set(k["aciklama"]) == {"tr", "en"} for k in a["kaynaklar"])
    metin = govde.decode("utf-8")
    for yasak in ("ham_gunluk", "Users", "\\\\", "C:", "not\""):  # yerel yol / not alanı / kişisel veri SIZMAZ
        assert yasak not in metin, yasak


# ── sensör ────────────────────────────────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_DI2_sensor_OLCULMEYEN_None_dogrulanmamis_None_akim_tazeligi(iv):
    mlx = {
        6: {
            "magnetic_field": 1.2345678,
            "mag_x_min": -0.5,
            "mag_x_max": 0.6,
            "mag_y_min": -1,
            "mag_y_max": 1,
            "mag_z_min": 0,
            "mag_z_max": 0.2,
            "magnetic_saturated": True,
        },
        7: {"alan_dogrulanamadi": True, "magnetic_field": 9.0},
    }
    akim = {1: ({"current": 2.34567}, 99.0), 2: ({"akim_guvenilmez": True}, 99.5), 3: ({"current": 1.0}, 90.0)}
    s = iv.sensor_verisi(mlx, akim, 100.0, 1700.0, konum_mm=[1, 2, 3], model_mt=0.81234)
    assert s["zaman"] == 1700.0
    a, b = s["sensorler"]
    assert a == {
        "kanal": "mlx-6",
        "bobin": 6,
        "bMt": 1.2346,
        "eksenler": {"x": [-0.5, 0.6], "y": [-1.0, 1.0], "z": [0.0, 0.2]},
        "sensorYonu": None,
        "konumMm": [1.0, 2.0, 3.0],
        "modelMt": 0.8123,
        "doygun": True,
        "pencereMs": None,
    }
    assert b["bMt"] is None and b["eksenler"] is None and b["doygun"] is False
    ak = {x["bobin"]: x for x in s["bobinAkimlari"]}
    assert ak[1] == {"bobin": 1, "tepeA": 2.346, "doygun": False}
    assert ak[2] == {"bobin": 2, "tepeA": None, "doygun": True}
    assert ak[3] == {"bobin": 3, "tepeA": None, "doygun": None}  # 10 sn bayat
    assert ak[7] == {"bobin": 7, "tepeA": None, "doygun": None}
    # konum yok → model değeri de yok; eksik eksen / sayı olmayan değer None
    s2 = iv.sensor_verisi(
        {6: {"magnetic_field": float("nan"), "mag_x_min": 1}}, {}, 0.0, 1.0, konum_mm=None, model_mt=3.0
    )
    assert s2["sensorler"][0]["bMt"] is None and s2["sensorler"][0]["eksenler"] is None
    assert s2["sensorler"][0]["konumMm"] is None and s2["sensorler"][0]["modelMt"] is None
    assert iv.sensor_verisi({6: {"magnetic_field": "x"}}, {}, 0.0, 1.0)["sensorler"][0]["bMt"] is None


# ── hedef ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_DI2_hedef_BEYAZ_LISTE_hasta_bilgisi_GECMEZ(iv):
    ai = {
        "localized": True,
        "x_mm": 10.04,
        "y_mm": -20.0,
        "z_mm": 5,
        "organName": "Böbrek",
        "hasta": "Pamuk",
        "sahip": "Ayşe",
    }
    calisan = {1: {"freq": 100.0, "duty": 0.25, "phase": 90.0}, "3": {"freq": 100.0, "duty": 0.5, "phase": 0.0}}
    seans = {"tur": "aiPro", "sureSn": 1200, "gecenSn": 33.33, "hasta": "Pamuk", "notlar": "gizli"}
    h = iv.hedef_verisi(True, "Fantom", ai, calisan, seans, 9.0)
    assert h == {
        "zaman": 9.0,
        "kaynak": "aiPro",
        "hedefTuru": "fantom",
        "hedefler": [{"tur": "nokta", "konumMm": [10.0, -20.0, 5.0], "yaricapMm": None}],
        "plan": {
            "durum": "suruyor",
            "frekansHz": 100.0,
            "tahminiMt": None,
            "bobinler": [
                {"bobin": 1, "dutyYuzde": 25.0, "fazDerece": 90.0},
                {"bobin": 3, "dutyYuzde": 50.0, "fazDerece": 0.0},
            ],
        },
        "seans": {"tur": "aiPro", "sureSn": 1200.0, "gecenSn": 33.3},
    }
    metin = json.dumps(h, ensure_ascii=False)
    for yasak in ("Böbrek", "Pamuk", "Ayşe", "gizli", "organName", "hasta", "sahip"):
        assert yasak not in metin


def test_DI2_hedef_kaynak_ve_tur_kollari(iv):
    assert iv.hedef_verisi(False, "kedi", {"localized": True, "x_mm": 1, "y_mm": 1, "z_mm": 1}, {}, None, 1.0) == {
        "zaman": 1.0,
        "kaynak": "yok",
        "hedefTuru": "yok",
        "hedefler": [],
        "plan": None,
        "seans": None,
    }
    h = iv.hedef_verisi(True, "bilinmeyen", {"localized": False}, {}, None, 1.0)
    assert h["hedefTuru"] == "yok" and h["hedefler"] == [] and h["plan"] is None and h["kaynak"] == "aiPro"
    assert (
        iv.hedef_verisi(True, "petri", {"localized": True, "x_mm": None, "y_mm": 0, "z_mm": 0}, {}, None, 1.0)[
            "hedefler"
        ]
        == []
    )
    assert iv.hedef_verisi(True, None, None, {}, None, 1.0)["hedefTuru"] == "yok"
    # manuel seans: hedef yok, plan = sürülen bobinler; karışık frekans → frekansHz None; okunamayan duty → None
    h = iv.hedef_verisi(
        False,
        "kedi",
        None,
        {2: {"freq": 76, "duty": None, "phase": 1}, 4: {"freq": 147, "duty": 0.1}},
        {"tur": None},
        1.0,
    )
    assert h["kaynak"] == "seans" and h["hedefTuru"] == "yok"
    assert h["plan"]["frekansHz"] is None and h["plan"]["bobinler"][0]["dutyYuzde"] is None
    assert h["plan"]["bobinler"][1]["fazDerece"] is None and h["seans"] == {"tur": "", "sureSn": None, "gecenSn": None}


def test_DI2_ozet_ZAMANSIZ(iv):
    assert iv.ozet({"zaman": 1, "a": [1]}) == iv.ozet({"a": [1], "zaman": 2}) != iv.ozet({"a": [2], "zaman": 1})


# ── yayın ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
class _Saat:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


@pytest.fixture
def yay(monkeypatch):
    from pemf_backend.field import twin_feed

    giden = []
    durum = {"geo": ({"g": 1}, "k1"), "hedef": {"zaman": 1, "h": 1}, "baglam": ([1.0, 2.0, 3.0], 0.5)}
    saat = _Saat()
    y = twin_feed.IkizYayini(
        lambda ileti, alicilar: giden.append((ileti["type"], ileti["data"], list(alicilar))),
        lambda: durum["geo"],
        lambda: durum["hedef"],
        sensor_baglami=lambda: durum["baglam"],
        saat=saat,
        duvar=lambda: 1700.0,
    )
    monkeypatch.setattr(y, "_is", "SAHTE")  # döngü iş parçacığı başlamasın — `tur` elle
    return y, giden, durum, saat


def test_KRITIK_DI2_yayin_YENI_aboneye_geometri_hedef_DEGISINCE_herkese(yay):
    y, giden, durum, saat = yay
    a, b = object(), object()
    y.abone(a, True)
    y.abone(a, True)  # ikinci kez → tek abonelik
    assert y.abone_sayisi() == 1
    y.tur()
    assert [(t, al) for t, _, al in giden] == [("ikiz_geometri", [a]), ("ikiz_hedef", [a])]
    giden.clear()
    saat.t += 0.5
    y.tur()
    assert giden == []  # değişmedi, zamanı gelmedi
    y.abone(b, True)
    saat.t += 0.1
    y.tur()
    assert [(t, al) for t, _, al in giden] == [("ikiz_geometri", [b]), ("ikiz_hedef", [b])]  # yalnız YENİYE
    giden.clear()
    durum["hedef"] = {"zaman": 2, "h": 2}
    durum["geo"] = ({"g": 2}, "k2")
    saat.t += 5.0
    y.tur()
    assert [(t, d, al) for t, d, al in giden] == [
        ("ikiz_geometri", {"g": 2}, [a, b]),
        ("ikiz_hedef", {"zaman": 2, "h": 2}, [a, b]),
    ]
    giden.clear()
    durum["hedef"] = {"zaman": 3, "h": 2}  # yalnız zaman değişti → gönderilmez
    saat.t += 1.0
    y.tur()
    assert giden == []
    saat.t += 5.0  # geometri denetimi zamanı geldi, kalibrasyon kimliği AYNI, yeni abone yok → geometri yeniden GİTMEZ
    y.tur()
    assert giden == []
    y.abone(b, False)
    y.abone(b, False)
    assert y.abone_sayisi() == 1


def test_KRITIK_DI2_yayin_SENSOR_yalniz_YENI_olcumde_ve_10_Hz(yay):
    y, giden, durum, saat = yay
    y.telemetri(6, {"magnetic_field": 1.0})  # abone yok → saklanmaz
    assert y._mlx == {} and y._sensor_yeni is False
    a = object()
    y.abone(a, True)
    y.tur()
    giden.clear()
    y.telemetri(3, {"object_temp": 30.0})  # ne MLX ne akım → yok sayılır
    y.telemetri(1, {"current": 2.0})  # yalnız akım → sensör iletisi tetiklemez
    saat.t += 0.2
    y.tur()
    assert giden == []
    y.telemetri(6, {"magnetic_field": 1.5})
    y.tur()
    assert [t for t, _, _ in giden] == ["ikiz_sensor"]
    d = giden[0][1]
    assert d["zaman"] == 1700.0 and d["sensorler"][0]["bMt"] == 1.5 and d["sensorler"][0]["konumMm"] == [1.0, 2.0, 3.0]
    assert d["sensorler"][0]["modelMt"] == 0.5 and d["bobinAkimlari"][0]["tepeA"] == 2.0
    giden.clear()
    y.telemetri(6, {"magnetic_field": 1.6})
    saat.t += 0.05  # < 100 ms → bekler (ölçüm DÜŞMEZ)
    y.tur()
    assert giden == [] and y._sensor_yeni is True
    saat.t += 0.06
    y.tur()
    assert [t for t, _, _ in giden] == ["ikiz_sensor"] and giden[0][1]["sensorler"][0]["bMt"] == 1.6
    giden.clear()
    saat.t += 0.2
    y.tur()
    assert giden == []  # yeni ölçüm yok
    y.telemetri(6, {"alan_dogrulanamadi": True})
    saat.t += 0.2
    y.tur()
    assert giden[0][1]["sensorler"][0]["bMt"] is None
    y.abone(a, False)  # son abone → saklanan ölçümler silinir
    assert y._mlx == {} and y._akim == {} and y._sensor_yeni is False
    y.tur()  # abonesiz tur hiçbir şey yapmaz
    assert len(giden) == 1


def test_KRITIK_DI2_yayin_DONGU_son_abonede_biter_hata_DONGUYU_oldurmez(monkeypatch):
    from pemf_backend.field import twin_feed

    monkeypatch.setattr(twin_feed, "SENSOR_ARALIK_S", 0.01)
    monkeypatch.setattr(twin_feed, "HEDEF_ARALIK_S", 0.02)
    monkeypatch.setattr(twin_feed, "GEOMETRI_ARALIK_S", 0.02)
    giden, hatalar = [], []
    monkeypatch.setattr(twin_feed, "dongu_hatasini_bildir", lambda *a, **k: hatalar.append(a[0]))
    sayac = {"n": 0}

    def geo():
        sayac["n"] += 1
        if sayac["n"] == 1:
            raise RuntimeError("ilk tur patlar")
        return {"g": 1}, "k"

    def baglam():
        raise OSError("seans DB okunamadı")

    y = twin_feed.IkizYayini(lambda i, al: giden.append(i["type"]), geo, lambda: {"h": 1}, sensor_baglami=baglam)
    w = object()
    y.abone(w, True)
    t0 = time.monotonic()
    while not {"ikiz_hedef", "ikiz_geometri"} <= set(giden) and time.monotonic() - t0 < 5:
        time.sleep(0.01)
    assert hatalar[0] == "İkiz yayını döngü hatası" and "İkiz yayını: sensör konumu okunamadı" in hatalar
    assert "ikiz_geometri" in giden and "ikiz_hedef" in giden and y._baglam == (None, None)
    y.telemetri(6, {"magnetic_field": 0.3})
    t0 = time.monotonic()
    while "ikiz_sensor" not in giden and time.monotonic() - t0 < 5:
        time.sleep(0.01)
    assert "ikiz_sensor" in giden
    is_ = y._is
    y.abone(w, False)
    is_.join(DUZENEK_SN)
    assert not is_.is_alive() and y._is is None and y._geo_kimlik is None and y._hedef_ozet is None


def test_DI2_telemetri_kopyasi_ISTEKTEN_bagimsiz(yay):
    y, giden, _, _ = yay
    y.abone(object(), True)
    veri = {"magnetic_field": 1.0}
    y.telemetri("6", veri)
    veri["magnetic_field"] = 99.0  # çağıranın sözlüğü değişse de saklanan kopya değişmez
    assert y._mlx[6]["magnetic_field"] == 1.0 and y._mlx[6] is not veri


# ── üreteç (geliştirici aracı) ────────────────────────────────────────────────────────────────────────────────────────
def test_DI2_uretec_BELIRLENIMCI_filtreler_ve_cerceve_donusumu(tmp_path, K):
    import importlib.util

    tanim = importlib.util.spec_from_file_location(
        "_di2_uretec", os.path.join(KOK, "tools", "dev", "twin_data_make.py")
    )
    u = importlib.util.module_from_spec(tanim)
    tanim.loader.exec_module(u)
    veri = tmp_path / "veri"
    veri.mkdir()
    ortak = {"duty": [0.5, 0, 0, 0, 0, 0, 0], "faz": [0] * 7, "frek": 100.0, "kip": 0}
    satirlar = [
        dict(
            ortak,
            zaman="2026-11-12 10:00:00",
            adim="1",
            nokta="merkez",
            konum_mm=[10, 20, 30],
            sahte=False,
            ozet={"n": 5, "B": 1.23456, "XN": -1, "XP": 1, "YN": -2, "YP": 2, "ZN": -3, "ZP": 3},
            ham_gunluk="C:\\Users\\x\\y.log",
            not_="gizli",
        ),
        dict(
            ortak,
            zaman="2026-11-12 10:01:00",
            adim="2",
            nokta="sol",
            konum_mm=[0, 0, 0],
            sahte=False,
            ozet={"n": 1, "B": 0.5},
        ),
        dict(
            ortak,
            zaman="2026-11-12 10:02:00",
            adim="2",
            nokta="disari",
            konum_mm=[0, 0, 0],
            sahte=False,
            ozet={"B": 0.1},
        ),
        dict(
            ortak, zaman="2026-11-12 10:03:00", adim="2", nokta="sahte", konum_mm=[0, 0, 0], sahte=True, ozet={"B": 0.1}
        ),
        dict(ortak, zaman="2026-11-12 10:04:00", adim="2", nokta="eksik", konum_mm=[0, 0, 0], sahte=False, ozet={}),
        # aynı adım ikinci kez → açıklamada adım TEKRARLANMAZ
        dict(
            ortak,
            zaman="2026-11-12 10:05:00",
            adim="1",
            nokta="sag",
            konum_mm=[1, 1, 1],
            sahte=False,
            ozet={"n": 1, "B": 0.2},
        ),
    ]
    (veri / "olcum_20261112.jsonl").write_text("\n".join(json.dumps(s) for s in satirlar) + "\n\n", encoding="utf-8")
    (veri / "olcum_20261113.jsonl").write_text(
        json.dumps(satirlar[2]) + "\n", encoding="utf-8"
    )  # yalnız dışarı → kaynak yok
    kal = tmp_path / "kal.json"
    kal.write_text(json.dumps(K), encoding="utf-8")
    cet = tmp_path / "cetvel.json"
    cet.write_text(json.dumps({"bobin": {"2": {"olculen": [1, 2, 3]}, "1": {"olculen": [4, 5, 6]}}}), encoding="utf-8")
    cikti = tmp_path / "cikti"
    cikti.mkdir()
    arg = [
        "--olcum-dizini",
        str(veri),
        "--kalibrasyon",
        str(kal),
        "--cetvel",
        str(cet),
        "--cikti",
        str(cikti),
        "--tarih",
        "2026-12-05",
    ]
    assert u.main(arg) == 0
    ilk = {p.name: p.read_bytes() for p in cikti.iterdir()}
    assert u.main(arg) == 0
    assert {p.name: p.read_bytes() for p in cikti.iterdir()} == ilk  # belirlenimci
    a = json.loads(ilk["twin_archive.json"])
    assert [n["konumMm"] for n in a["noktalar"]] == [[-10.0, 20.0, -30.0], [-0.0, 0.0, -0.0], [-1.0, 1.0, -1.0]]
    assert a["noktalar"][0]["eksenler"] == {"x": [-1.0, 1.0], "y": [-2.0, 2.0], "z": [-3.0, 3.0]}
    assert a["noktalar"][1]["eksenler"] is None and a["noktalar"][0]["dutyYuzde"][0] == 50.0
    assert [k["kimlik"] for k in a["kaynaklar"]] == ["olcum_20261112", "duty_egrisi"]
    assert (
        a["kaynaklar"][0]["aciklama"]["tr"].endswith("; adımlar: 1, 2)") and a["olusturma"] == "2026-12-05"
    )  # adım TEKRARSIZ
    assert b"Users" not in ilk["twin_archive.json"] and b"gizli" not in ilk["twin_archive.json"]
    g = json.loads(ilk["coil_geometry.json"])
    assert list(g["cetvel"]["bobinler"]) == ["1", "2"] and g["camIcVarsayilan"] == [555.0, 350.0, 405.0]
    n = {b["cst"]: b["normal"] for b in g["cstBobinler"]}
    assert n[5] == [0.0, 0.0, 1.0] and n[6] == [0.0, -1.0, 0.0] and n[7] == [0.0, 1.0, 0.0]
    assert (
        n[1][0] > 0.97 and n[1][1] > 0.2 and n[3][0] < -0.97 and n[3][1] < -0.2
    )  # alt yukarı + merkeze, üst aşağı + merkeze


def test_DI2_uretec_BETIK_olarak_calisir_cikis_0(tmp_path, K, monkeypatch, capsys):
    """DI3 kapı turu: `tools/dev/twin_data_make.py` doğrudan betik koşumu (`__main__`) — etiketsiz `pragma: no cover` yerine (KP2-A4: test
    yazılabilen satıra etiket YASAK) gerçek koşum: argümanlar `sys.argv`'den, çıkış kodu 0, iki dosya yazılır."""
    import runpy
    import sys

    veri = tmp_path / "veri"
    veri.mkdir()
    satir = {
        "zaman": "2026-11-12 10:00:00",
        "adim": "1",
        "nokta": "merkez",
        "konum_mm": [1, 2, 3],
        "sahte": False,
        "ozet": {"n": 1, "B": 0.4},
        "duty": [0.5, 0, 0, 0, 0, 0, 0],
        "faz": [0] * 7,
        "frek": 100.0,
        "kip": 0,
    }
    (veri / "olcum_20261112.jsonl").write_text(json.dumps(satir) + "\n", encoding="utf-8")
    kal = tmp_path / "kal.json"
    kal.write_text(json.dumps(K), encoding="utf-8")
    cet = tmp_path / "cetvel.json"
    cet.write_text(json.dumps({"bobin": {}}), encoding="utf-8")
    cikti = tmp_path / "cikti"
    cikti.mkdir()
    monkeypatch.setattr(
        sys,
        "argv",
        [
            "twin_data_make.py",
            "--olcum-dizini",
            str(veri),
            "--kalibrasyon",
            str(kal),
            "--cetvel",
            str(cet),
            "--cikti",
            str(cikti),
            "--tarih",
            "2026-12-06",
        ],
    )
    with pytest.raises(SystemExit) as cikis:
        runpy.run_path(os.path.join(KOK, "tools", "dev", "twin_data_make.py"), run_name="__main__")
    assert cikis.value.code == 0
    assert sorted(p.name for p in cikti.iterdir()) == ["coil_geometry.json", "twin_archive.json"]
    assert "1 nokta" in capsys.readouterr().out
