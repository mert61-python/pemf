# -*- coding: utf-8 -*-
"""KA KP1 (istem 112 · Y476 · plan `DENETIM\\ZINCIR\\KA\\UYGULAMA-PLANI.md`) — PLAKA GEOMETRİ KAPISI (Doğrula + AI Pro petri).

KÖK NEDEN (KA1 ölçümü): kuyular sıvı maskesinin dış zarfından kurulan ızgaradan türetilir; aşırı ışıkta / alt sıra soluk olduğunda
maske plakanın bir parçasına iner, 24 kuyu o parçaya sığdırılır ve `success=True` döner. Doğrula yolu boyut denetlemiyordu; AI Pro'nun
ölçek denetimi (OTB T-8) hiçbir varsayım geçmezse bugünkü seçimi AYNEN döndürüyordu (fail-open).
SÖZLEŞME: dış dörtgen kabin düzleminde 24'lük plaka (127,76 × 85,48 mm) ± %10, iç açılar 90° ± 8°, ızgara skoru ≥ 0,12 — değilse konum /
kuyu / hedef YOK, neden ölçüyle söylenir. Kareler GERÇEK tezgâh kareleri (`backend/ai/tests/fixtures/ka/`, 09-12), kalibrasyon fikstürü KA1 REF pozu.
"""

from __future__ import annotations

import base64

import numpy as np
import pytest
from fastapi.testclient import TestClient

from pemf_testkit import i18n_helper as iy
from pemf_testkit import ka_fixture_helper as fy


def _m(dil: str, anahtar: str) -> str:
    return iy.katalog("sunucu", dil)[anahtar]


def _sd():
    from pemf_ai.cv_common import fixed_plane

    return fixed_plane


def _kk():
    from pemf_backend.cabin import cabin_calibration

    return cabin_calibration


# ── (d) saf karar: eşik pinleri (SABİT değer — modülden okunmaz) ─────────────────────────────────────────────────────────────
def test_KRITIK_esik_PINLERI_ve_TAM_SINIR_gecer_USTU_kalir():
    sd = _sd()
    assert (sd.PLAKA_BOY_TOLERANSI, sd.PLAKA_ACI_TOLERANSI_DERECE, sd.IZGARA_SKOR_ESIGI) == (0.10, 8.0, 0.12)
    dis = (127.76, 85.48)
    k = sd.plaka_geometri_karari
    assert k(127.76 * 1.10, 85.48 * 0.90, 8.0, 0.12, dis) is None, "tam sınır geçmeli"
    assert k(127.76 * 1.1001, 85.48, 0.0, 0.5, dis) == "boyut"
    assert k(127.76, 85.48 * 0.8999, 0.0, 0.5, dis) == "boyut"
    assert k(127.76, 85.48, 8.001, 0.5, dis) == "aci"
    assert k(127.76, 85.48, 0.0, 0.1199, dis) == "skor"
    # ilk tutmayan neden (boyut > açı > skor) · ölçü yoksa yalnız skor · skor yoksa skor denetlenmez
    assert k(200.0, 85.48, 30.0, 0.0, dis) == "boyut"
    assert k(127.76, 85.48, 30.0, 0.0, dis) == "aci"
    assert k(None, None, None, 0.11, dis) == "skor"
    assert k(None, None, None, None, dis) is None


def test_plaka_geometrisi_HARITASIZ_yalniz_skor_KESISIMSIZ_red():
    sd = _sd()
    r = sd.plaka_geometrisi(None, np.zeros((4, 2)), 0.0, skor=0.2)
    assert r == {"uzun_mm": None, "kisa_mm": None, "aci_sapma": None, "skor": 0.2, "gecti": True, "neden": None}
    assert sd.plaka_geometrisi(None, np.zeros((4, 2)), 0.0, skor=0.05)["neden"] == "skor"

    class _Kesisimsiz:
        def kabin_noktasi(self, *a, **k):
            raise sd.KesisimGecersiz("paralel")

    r = sd.plaka_geometrisi(_Kesisimsiz(), np.zeros((4, 2)), 0.0, skor=0.9)
    assert r["gecti"] is False and r["neden"] == "kesisim" and r["uzun_mm"] is None


# ── (a) gerçek kareler, Doğrula yolu (`_plaka_bul`, REF poz) ─────────────────────────────────────────────────────────────
@pytest.mark.parametrize(
    "ad, beklenen",
    [*((a, None) for a in fy.DOGRU), *zip(fy.YANLIS, ("boyut", "boyut", "skor"))],
)
def test_KRITIK_gercek_karede_DOGRU_plaka_gecer_YANLIS_dortgen_REDDEDILIR(ad, beklenen):
    sd, hm = _sd(), fy.harita("ref")
    konum, neden, geo = _kk()._plaka_bul(fy.duzelt(fy.kare(ad)), sd, hm, geometri=True)
    assert geo is not None and geo["neden"] == beklenen, (ad, geo)
    if beklenen is None:
        assert konum is not None and neden is None
        assert abs(geo["uzun_mm"] - 127.76) < 6.0 and abs(geo["kisa_mm"] - 85.48) < 6.0, geo
    else:
        assert konum is None and neden == f"geometri:{beklenen}", (ad, neden)


def test_geometri_KAPALIYKEN_davranis_AYNEN_konum_doner():
    """Kalibre etmeden devam (sahne yenileme) yolu ızgarayı geometri kapısız kullanır (plan: yalnız Doğrula karesi)."""
    konum, neden, geo = _kk()._plaka_bul(fy.duzelt(fy.kare(fy.YANLIS[0])), _sd())
    assert konum is not None and neden is None and geo is None


# ── (c) AI Pro ölçek denetimi FAIL-CLOSED ───────────────────────────────────────────────────────────────────────────────
def test_KRITIK_olcek_denetimi_HICBIR_varsayim_gecmezse_IZGARA_KURULMAZ():
    from pemf_ai.inference_petri_dish.petri_cv_v2 import plate_grid

    und = fy.duzelt(fy.kare(fy.DOGRU[0]))
    assert plate_grid.detect_plate_wells(und, 24, yolo=None).success is True
    r = plate_grid.detect_plate_wells(und, 24, yolo=None, izgara_denetimi=lambda H: False)
    assert r.success is False and r.error == "plate_geometry" and r.detections == [] and r.wells_plate_mm == []


# ── (b) Doğrula karesi ucu (gerçek uç, sahte kamera = fikstür) ─────────────────────────────────────────────────────────────
@pytest.fixture()
def env(monkeypatch, tmp_path):
    import pemf_backend.ai.ai_pro_target as hedef
    import pemf_backend.api.settings_router as sr
    from pemf_backend.api import api_server as apis
    from pemf_backend.cabin import cabin_camera as kk

    monkeypatch.setenv("PEMF_PETRI_AIPRO_SURUS", "1")
    monkeypatch.setattr(hedef, "duzlem_veri_koku", lambda: tmp_path)
    monkeypatch.setattr(kk, "secili_kamera", lambda: {"indeks": 0, "kimlik": None, "kaynak": "ayar"})
    monkeypatch.setattr(sr, "_ai_kamerasi_mesgul", lambda: False)
    durum = {"ad": fy.DOGRU[0], "bgr": None}

    def _kare_al(*a, **k):
        if durum["bgr"] is not None:
            import cv2

            ok, b = cv2.imencode(".jpg", durum["bgr"], [cv2.IMWRITE_JPEG_QUALITY, 95])
            ham = b.tobytes()
        else:
            ham = (fy.KOK / f"{durum['ad']}.jpg").read_bytes()
        return {
            "indeks": 0,
            "kimlik": None,
            "genislik": 1920,
            "yukseklik": 1080,
            "image_base64": base64.b64encode(ham).decode(),
        }

    monkeypatch.setattr(kk, "kare_al", _kare_al)

    def kalibre(poz="ref"):
        _sd().kaydet(tmp_path, fy.kal_sozlugu(poz))
        assert _sd().yukle(tmp_path)[0] is not None

    def kare(ad=None, bgr=None):
        durum["ad"], durum["bgr"] = ad or durum["ad"], bgr
        r = TestClient(apis.app).post("/api/ai/pro/kalibrasyon/kare", json={})
        assert r.status_code == 200, r.text
        return r.json()

    return {"kalibre": kalibre, "kare": kare, "kok": tmp_path, "client": TestClient(apis.app)}


def test_KRITIK_kalibrasyonlu_dogrula_karesi_YANLIS_dortgen_CIZILMEZ_olcu_ve_EYLEM_soyler(env):
    env["kalibre"]()
    # TE-6b (istem 120 R3): eski örnekler YANLIS[2] (yeri kaymış) ve YANLIS[0] (aşırı ışık) artık besiyeri maskesi kademesiyle DOĞRU plakayı
    # bulur (aşağıda YANLIS[0] Doğrula'dan GEÇER); kademenin de kurtaramadığı, kalite kapısından GEÇEN yanlış dörtgen: SICRAMA[0]
    # (N→P→N akışı, 15-12 ölçüm kümesinde "sonra" da `geometri:boyut` — `ZINCIR\R242\r3\te6b\sonuc\sonra_petri_dogrula.jsonl`).
    k = env["kare"](fy.SICRAMA[0])
    pl = k["plaka"]
    assert pl["bulundu"] is False and pl["neden"] == "geometri" and pl["kosePx"] is None and pl["kuyuSayisi"] == 0, pl
    assert pl["olcu"] == {"uzunMm": 612, "kisaMm": 376}, pl
    assert pl["metin"] == _m("tr", "ai.kalibrasyon.plakaGeometri").replace("{{uzun}}", "612").replace("{{kisa}}", "376")
    # Doğrula reddedilen karede 422 (mevcut yol) — yanlış dörtgenle merkez farkı HESAPLANMAZ
    r = env["client"].post(
        "/api/ai/pro/kalibrasyon/dogrula",
        json={
            "kareKimligi": k["kareKimligi"],
            "olcumler": [{"solCm": 20.1, "onCm": 23.5}, None, {"solCm": 33.1, "onCm": 31.5}, None],
        },
    )
    assert r.status_code == 422, r.text
    # TE-6b: aşırı ışıkta varsayılan maskeyle küçük dörtgen (97 × 60 mm) veren kare → kademe DOĞRU plakayı bulur, GT ile Doğrula GEÇER
    k2 = env["kare"](fy.YANLIS[0])
    assert k2["plaka"]["bulundu"] is True and k2["plaka"]["kuyuSayisi"] == 24 and k2["plaka"]["olcu"] is None, k2[
        "plaka"
    ]
    r2 = env["client"].post(
        "/api/ai/pro/kalibrasyon/dogrula",
        json={
            "kareKimligi": k2["kareKimligi"],
            "olcumler": [{"solCm": 20.1, "onCm": 23.5}, None, {"solCm": 33.1, "onCm": 31.5}, None],
        },
    )
    assert r2.status_code == 200 and r2.json()["gecti"] is True, r2.text


def test_KRITIK_kalibrasyonlu_dogrula_karesi_DOGRU_plaka_bulunur_ve_DOGRULA_gecer(env):
    env["kalibre"]()
    k = env["kare"](fy.DOGRU[0])
    pl = k["plaka"]
    assert pl["bulundu"] is True and pl["neden"] is None and pl["olcu"] is None and pl["metin"] is None, pl
    assert pl["kuyuSayisi"] == 24 and len(pl["kosePx"]) == 4
    # GT (BENIOKU, profil çıkıntısından cm): köşe 1 = (20,1 ; 23,5), köşe 3 = (33,1 ; 31,5)
    r = env["client"].post(
        "/api/ai/pro/kalibrasyon/dogrula",
        json={
            "kareKimligi": k["kareKimligi"],
            "olcumler": [{"solCm": 20.1, "onCm": 23.5}, None, {"solCm": 33.1, "onCm": 31.5}, None],
        },
    )
    assert r.status_code == 200 and r.json()["gecti"] is True, r.text


def test_KRITIK_kalibrasyonsuz_elle_akista_YALNIZ_skor_denetlenir(env):
    k = env["kare"](fy.YANLIS[0])  # skor 0,102 < 0,12
    pl = k["plaka"]
    assert pl["bulundu"] is False and pl["neden"] == "geometri" and pl["olcu"] is None, pl
    assert pl["metin"] == _m("tr", "ai.kalibrasyon.plakaBulunamadi")
    assert env["kare"](fy.DOGRU[1])["plaka"]["bulundu"] is True  # skor 0,231


def test_plaka_HIC_bulunamayan_karede_neden_YOK_bulunamadi_eylemi(env):
    # kaliteden (KP2) geçen ama plakasız kare: gri dama tahtası (orta parlaklık 130, keskin kenar, sıvı rengi yok)
    yy, xx = np.mgrid[0:1080, 0:1920]
    dama = np.where(((yy // 60) + (xx // 60)) % 2 == 0, 100, 160).astype(np.uint8)
    pl = env["kare"](bgr=np.dstack([dama] * 3))["plaka"]
    assert pl["bulundu"] is False and pl["neden"] is None and pl["olcu"] is None
    assert pl["metin"] == _m("tr", "ai.kalibrasyon.plakaBulunamadi")


def test_harita_YALNIZ_ayni_kamera_ve_boyutta(env, monkeypatch):
    sd, kk = _sd(), _kk()
    assert kk._gecerli_harita(sd, {"kimlik": None}, 1920, 1080) is None  # kalibrasyon yok
    env["kalibre"]()
    assert kk._gecerli_harita(sd, {"kimlik": None}, 1920, 1080) is not None
    assert kk._gecerli_harita(sd, {"kimlik": None}, 1280, 720) is None
    monkeypatch.setattr(sd, "kimlik_ayni", lambda a, b: False)
    assert kk._gecerli_harita(sd, {"kimlik": {"ad": "başka"}}, 1920, 1080) is None


# ── AI Pro: gerçek petri hattı (sabit düzlem, REF kalibrasyon) ──────────────────────────────────────────────────────────────
def _hat(tmp_path):
    from pemf_testkit.shared.KD_fixed_plane_calibration import _petri

    _sd().kaydet(tmp_path, fy.kal_sozlugu("ref"))
    duz = _sd().yukle(tmp_path)
    assert duz[0] is not None, duz
    return _petri(duz, tmp_path, kamera_indeksi=0)


@pytest.mark.parametrize(
    "ad, gecer",
    # TE-6b (istem 120 R3): YANLIS[0] (aşırı ışık, varsayılan maskeyle 97 × 60 mm kısmi dörtgen) artık besiyeri maskesi kademesiyle DOĞRU
    # plakayı bulur (GT ≤ 12,5 mm — `test_R242_TE6b_excess_light_plate_level.py`); yanlış dörtgen reddi YANLIS[1]'de AYNEN.
    [(fy.DOGRU[0], True), (fy.YANLIS[1], False)],
)
def test_KRITIK_AI_PRO_hatti_YANLIS_dortgende_KUYU_URETMEZ_plate_geometry(tmp_path, ad, gecer):
    res, _ctx = _hat(tmp_path).process_image(fy.kare(ad))
    if gecer:
        assert res.error != "plate_geometry" and res.plate["geometri"]["gecti"] is True, (
            res.error,
            res.plate.get("geometri"),
        )
        assert len(res.plate["H_img_from_plate"]) == 3
    else:
        assert res.success is False and res.error == "plate_geometry", (ad, res.error)
        assert not res.wells


def test_hat_geometri_denetimi_KALIBRASYONSUZ_ya_da_IZGARASIZ_yok(tmp_path):
    from types import SimpleNamespace

    pl = _hat(tmp_path)
    assert pl._plaka_geometri_denetimi(None, SimpleNamespace(success=True, wells_plate_mm=[(0, 0)]), 1.0) is None
    kd = SimpleNamespace(harita=fy.harita("ref"), gecerli=True)
    assert pl._plaka_geometri_denetimi(kd, SimpleNamespace(success=False, wells_plate_mm=[]), 1.0) is None


# ── AI Pro sağlayıcı: engel eşlemesi + panel metni (ölçüyle) ────────────────────────────────────────────────────────────────
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_plate_geometry_PLAKA_UYUMSUZ_engeli_metin_OLCUYU_soyler(dil):
    from pemf_backend.ai import ai_pro_target as h
    from pemf_backend.common import translate as ceviri

    meta = {"hata": "plate_geometry", "plaka_geometri": {"uzun_mm": 96.98, "kisa_mm": 59.64}}
    plan = h.plaka_engel_plani(meta)
    assert plan["engel"] == "plakaUyumsuz" and plan["engel_ek"] == {"uzun": "97", "kisa": "60"}
    beklenen = _m(dil, "ai.pemf.canliUyari.plakaGeometri").replace("{{uzun}}", "97").replace("{{kisa}}", "60")
    assert h.odak_engel_metni(plan, dil=dil) == beklenen
    jeton = ceviri.istek_dili_var.set(dil)
    try:
        assert h.kapi_uyari_metni(None, "plate_geometry", meta) == beklenen
    finally:
        ceviri.istek_dili_var.reset(jeton)
    # ölçek denetiminin fail-closed reddinde ölçü yok → BG69: "? × ? mm" yazılmaz, ölçüsüz metin NEDENİ söyler
    olcusuz = h.plaka_engel_plani({"hata": "plate_geometry"})
    assert olcusuz["engel"] == "plakaUyumsuz" and olcusuz["engel_ek"] == {}
    assert h.odak_engel_metni(olcusuz, dil=dil) == _m(dil, "ai.pemf.canliUyari.plakaGeometriOlcusuz")
    assert h.plaka_engel_plani({"hata": "plate_not_found"}) is None


def test_KRITIK_saglayici_meta_GEOMETRI_olcusunu_tasir_ve_KARE_LOKALIZE_SAYILMAZ(monkeypatch):
    from types import SimpleNamespace

    from pemf_backend.ai import ai_pro_target as h

    sonuc = SimpleNamespace(
        success=False, error="plate_geometry", method="", plate={"geometri": {"uzun_mm": 97.0, "kisa_mm": 60.0}}
    )

    class _Hat:
        def process_image(self, kare):
            return sonuc, {}

    sag = h.PetriSaglayici()
    monkeypatch.setattr(h, "isaret_tazele", lambda kare: None)
    monkeypatch.setattr(sag, "_onbellek", lambda: {})
    monkeypatch.setattr(sag, "_pipeline_kur", lambda c: _Hat())
    lok, *_r, ozne, _d = sag.localize(np.zeros((10, 10, 3), np.uint8), 0)
    meta = sag.son_lokalizasyon_meta()
    # 2.4.5 #14: plaka ölçüsünde olmayan nesne "plaka görünüyor" dedirtmez; nedeni yine söylenir (plakaUyumsuz)
    assert lok is False and ozne is False and meta["plaka_geometri"] == {"uzun_mm": 97.0, "kisa_mm": 60.0}
    assert h.plaka_engel_plani(meta)["engel"] == "plakaUyumsuz"
    sonuc.error, sonuc.plate = "plate_not_found", None
    sag.localize(np.zeros((10, 10, 3), np.uint8), 0)
    assert sag.son_lokalizasyon_meta()["plaka_geometri"] is None


def test_KRITIK_KOSULSUZ_kipte_de_geometri_reddi_KESIN_ham_YOLOya_dusulmez(tmp_path):
    from pemf_testkit.shared.KD_fixed_plane_calibration import _petri

    _sd().kaydet(tmp_path, fy.kal_sozlugu("ref"))
    cagri = []

    class _Yolo:
        def detect(self, *a, **k):
            cagri.append(1)
            return []

    pl = _petri(_sd().yukle(tmp_path), tmp_path, kamera_indeksi=0, kosulsuz=True)
    pl.yolo = _Yolo()
    res, _ = pl.process_image(fy.kare(fy.YANLIS[1]))
    assert res.error == "plate_geometry" and not res.wells, res.error
    assert cagri == [], "geometri reddinden sonra ham YOLO tespiti çağrıldı"
    assert "kosulsuz_plaka_yok" not in " ".join(map(str, res.warnings))
