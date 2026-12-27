# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""KI1 (istem 83 · sahip kararı Y381): kamera duruşu kabinin SABİT işaretlerinden (iki yeşil halka + taban klipsleri) — DOĞRULUK KANITI.

SENTETİK (`sabit_duzlem_sahne.ciz_isaretli`, bilinen K + bilinen duruş): gürültüsüz ≤ 1 mm / 0,1° · 0,5 px gözlem gürültüsünde düzlemde
≤ 3 mm · işaretlerin yarısından fazlası kapalıyken ≤ 5 mm · tek halka yarım kapalı · hiç işaret yok → poz YOK (neden kodu).
GERÇEK (KO2 tezgâhı 03-12, `backend/server/tests/veri/kabin_isaret/` — 1280 × 720 düzeltilmiş kare, kişisel içerik yok): işaret pozuyla plakanın
OTOMATİK bulunan köşeleri → plaka düzlemi → sahibin CETVEL ölçüsü: köşe başına ≤ 10 mm, ortanca ≤ 6 mm · lens ↔ KI0 ölçüsü ≤ 2 cm ·
sabit kamerada düzlem eşlemesi kareler arası ≤ 2 mm. Elle sürüklenen köşeler AYRI (yalnız ≤ 12 mm sınırı — sürükleme 4–16 px idi).
Tanım şeması, kalite eşikleri ve kimlik eşlemesi ayrıca."""

from __future__ import annotations

import json
import math
from pathlib import Path

import cv2
import numpy as np
import pytest
from pemf_ai.cv_ortak import kabin_isaret as ki
from pemf_ai.cv_ortak import sabit_duzlem as sd

from pemf_testkit import sabit_duzlem_sahne as sh

VERI = Path(__file__).resolve().parent / "veri" / "kabin_isaret"


@pytest.fixture(scope="module")
def sahne():
    K, D = sh.ic_parametre()
    Kn = sd._yeni_K(K, D, (sh.W, sh.H))
    R, t = sh.poz(kamera_mm=sh.ISARET_KAMERA_MM, egim_deg=sh.ISARET_EGIM_DEG)
    return {"K": K, "D": D, "Kn": Kn, "R": R, "t": t, "model": sh.isaret_modeli()}


def _kal(K, D, R, t, w=sh.W, h=sh.H):
    return {
        "ic_parametre": {"K": np.asarray(K).tolist(), "D": np.asarray(D).ravel().tolist()},
        "kamera": {"genislik": w, "yukseklik": h},
        "R": np.asarray(R).tolist(),
        "t_mm": np.asarray(t).ravel().tolist(),
        "kabin_ext_cm": list(sh.EXT_CM),
        "duzlem_y_mm": -155.0,
    }


def _hatalar(e, s):
    C = np.asarray(s["kamera_konumu_mm"])
    R = np.asarray(s["R"])
    lens = float(np.linalg.norm(C - (-e["R"].T @ e["t"])))
    don = math.degrees(math.acos(max(-1.0, min(1.0, (float(np.trace(R @ e["R"].T)) - 1.0) / 2.0))))
    duzlem = ki.harita_farki_mm(_kal(e["K"], e["D"], e["R"], e["t"]), _kal(e["K"], e["D"], s["R"], s["t_mm"]))
    return lens, don, duzlem


# ═══ SENTETİK ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
def test_KRITIK_gurultusuz_poz_1_mm_ve_0_1_derece(sahne):
    s = ki.poz_coz(sh.ciz_isaretli(sahne["R"], sahne["t"], sahne["Kn"], sahne["model"]), sahne["Kn"], sahne["model"])
    lens, don, duzlem = _hatalar(sahne, s)
    assert s["gecerli"] and s["neden"] is None, s
    assert s["halkalar"]["H1"]["gorundu"] and s["halkalar"]["H2"]["gorundu"], s["halkalar"]
    assert lens <= 1.0 and don <= 0.1 and duzlem <= 1.0, (lens, don, duzlem)
    assert s["toplam"] == 9 and s["gorunen"] >= 8, s["gorunen"]


def test_KRITIK_yarim_piksel_gozlem_gurultusunde_duzlemde_3_mm(sahne):
    for tohum in (1, 2):
        im = sh.ciz_isaretli(sahne["R"], sahne["t"], sahne["Kn"], sahne["model"], gurultu_px=0.5, tohum=tohum)
        s = ki.poz_coz(im, sahne["Kn"], sahne["model"])
        _lens, _don, duzlem = _hatalar(sahne, s)
        assert s["gecerli"] and duzlem <= 3.0, (tohum, duzlem, s["neden"])


def test_KRITIK_isaretlerin_yarisindan_fazlasi_KAPALI_5_mm(sahne):
    """H2 + dört klips kapalı (5 / 9): kalan H1 + üç klips — tek halka + ≥ 2 klips yeterli; soğuk başlangıç tek halkadan kimlik bulur."""
    kapali = ("H2", "C4", "C5", "C6", "C7")
    s = ki.poz_coz(
        sh.ciz_isaretli(sahne["R"], sahne["t"], sahne["Kn"], sahne["model"], kapali=kapali), sahne["Kn"], sahne["model"]
    )
    _lens, _don, duzlem = _hatalar(sahne, s)
    assert s["gecerli"] and not s["halkalar"]["H2"]["gorundu"] and s["halkalar"]["H1"]["gorundu"], s
    assert all(not s["centikler"][a]["gorundu"] for a in kapali[1:])
    assert duzlem <= 5.0, duzlem


def test_tek_halka_YARIM_kapali_poz_gecerli(sahne):
    im = sh.ciz_isaretli(sahne["R"], sahne["t"], sahne["Kn"], sahne["model"], ortu=[(0, 0, 700, 400)])
    s = ki.poz_coz(im, sahne["Kn"], sahne["model"])
    _lens, _don, duzlem = _hatalar(sahne, s)
    assert s["gecerli"] and duzlem <= 5.0, (s["neden"], duzlem)
    assert ki.HALKA_ASGARI_KAPSAM <= min(v["kapsam"] for v in s["halkalar"].values()) < 1.0, s["halkalar"]


def test_KRITIK_hic_isaret_yok_POZ_YOK_ve_neden(sahne):
    bos = np.full((sh.H, sh.W, 3), 170, np.uint8)
    s = ki.poz_coz(bos, sahne["Kn"], sahne["model"])
    assert s["gecerli"] is False and s["neden"] == "isaret_yok" and s["gorunen"] == 0, s
    rv, _ = cv2.Rodrigues(sahne["R"])  # kayıtlı pozla da (iki aday, ikisi de boş) → ilk sonuç kalır
    s2 = ki.poz_coz(bos, sahne["Kn"], sahne["model"], onceki=np.concatenate([rv.ravel(), sahne["t"]]))
    assert s2["gecerli"] is False and s2["neden"] == "isaret_yok"


def test_kayitli_pozdan_baslangic_kamera_OYNAMIS_kareyi_de_cozer(sahne):
    """Kayıtlı poz 3° / 25 mm yanlışken (kamera oynamış) önce ondan, olmazsa soğuk adaylardan → doğru poz."""
    R2, _ = cv2.Rodrigues(np.array([0.0, math.radians(3.0), 0.0]))
    Rb = R2 @ sahne["R"]
    rv, _ = cv2.Rodrigues(Rb)
    onceki = np.concatenate([rv.ravel(), sahne["t"] + np.array([25.0, 0.0, 0.0])])
    s = ki.poz_coz(
        sh.ciz_isaretli(sahne["R"], sahne["t"], sahne["Kn"], sahne["model"]), sahne["Kn"], sahne["model"], onceki=onceki
    )
    _lens, _don, duzlem = _hatalar(sahne, s)
    assert s["gecerli"] and duzlem <= 1.0, (s["neden"], duzlem)


def test_KRITIK_artiklar_KARE_BOYUTUNDAN_bagimsiz_1920_pikselinde(sahne):
    """Aynı sahne 1920 ve 960 genişlikte: dosyaya yazılan / eşikle kıyaslanan artıklar 1920 pikselinde (ölçeksiz artık yarım
    çözünürlükte eşikleri iki kat gevşetirdi — ölçüldü: 960 karede yanlış poz "geçerli" sayılmıştı)."""
    im = sh.ciz_isaretli(sahne["R"], sahne["t"], sahne["Kn"], sahne["model"], gurultu_px=1.5, tohum=7)
    s1 = ki.poz_coz(im, sahne["Kn"], sahne["model"])
    K2 = sahne["Kn"].copy()
    K2[:2] *= 0.5
    s2 = ki.poz_coz(cv2.resize(im, (960, 540), interpolation=cv2.INTER_AREA), K2, sahne["model"])
    assert s1["gecerli"] and s2["gecerli"]
    for ad in ("H1", "H2"):
        oran = s2["halkalar"][ad]["rms_px"] / s1["halkalar"][ad]["rms_px"]
        assert 0.75 <= oran <= 1.6, (ad, s1["halkalar"][ad]["rms_px"], s2["halkalar"][ad]["rms_px"])


def test_KIMLIK_halkalar_yer_degistirse_aynali_poz_SECILMEZ(sahne):
    """İki halka simetrik: H1 ↔ H2 eşlemesi aynalı (180°) bir duruş da verir — soğuk başlangıç görüntü sağı = −X varsayımına yakın
    olanı seçer; ters eşleme (mutant) kamerayı kabinin arka yarısına koyar."""
    b = ki.halka_bilesenleri(sh.ciz_isaretli(sahne["R"], sahne["t"], sahne["Kn"], sahne["model"]))
    p = ki.soguk_adaylar(b, sahne["model"], sahne["Kn"])[0]
    R, _ = cv2.Rodrigues(p[:3])
    assert float(np.trace(R @ sahne["R"].T)) > 2.9, "soğuk başlangıç doğru kimliği seçmeli (dönme farkı küçük)"


def test_soguk_adaylar_bilesensiz_yalniz_varsayilan(sahne):
    a = ki.soguk_adaylar([], sahne["model"], sahne["Kn"])
    assert len(a) == 1 and np.allclose(a[0], ki.baslangic_pozu(sahne["model"]))
    assert np.allclose(ki._hizala(np.array([0, 0, 1.0]), np.array([0, 0, 1.0])), np.eye(3))


def test_yalniz_klips_PnP_RANSAC_baslangici(sahne):
    """Halkalar örtülü, klipsler açık: kayıtlı pozdan klipsler bulunur → PnP + RANSAC → ortak çözüm (≥ 5 klips)."""
    im = sh.ciz_isaretli(sahne["R"], sahne["t"], sahne["Kn"], sahne["model"], kapali=("H1", "H2"))
    rv, _ = cv2.Rodrigues(sahne["R"])
    onceki = np.concatenate([rv.ravel(), sahne["t"] + np.array([6.0, 0.0, -4.0])])
    s = ki.poz_coz(im, sahne["Kn"], sahne["model"], onceki=onceki)
    _lens, _don, duzlem = _hatalar(sahne, s)
    assert s["gecerli"] and sum(v["gorundu"] for v in s["centikler"].values()) >= ki.YALNIZ_CENTIK_ASGARI, s
    assert duzlem <= 5.0, duzlem


def test_PnP_RANSAC_basarisizsa_klipslerle_ortak_cozum_surer(sahne, monkeypatch):
    im = sh.ciz_isaretli(sahne["R"], sahne["t"], sahne["Kn"], sahne["model"], kapali=("H1", "H2"))
    rv, _ = cv2.Rodrigues(sahne["R"])
    monkeypatch.setattr(cv2, "solvePnPRansac", lambda *a, **k: (False, None, None, None))
    s = ki.poz_coz(
        im, sahne["Kn"], sahne["model"], onceki=np.concatenate([rv.ravel(), sahne["t"] + np.array([3.0, 0.0, 0.0])])
    )
    assert s["gecerli"] and sum(v["gorundu"] for v in s["centikler"].values()) >= ki.YALNIZ_CENTIK_ASGARI


def test_kalite_neden_kodlari(sahne):
    m, K = sahne["model"], sahne["Kn"]
    rv, _ = cv2.Rodrigues(sahne["R"])
    p = np.concatenate([rv.ravel(), sahne["t"]])
    # kamera tabanın altında → cozum_yok
    R = sahne["R"]
    p_alt = np.concatenate([rv.ravel(), -R @ np.array([0.0, -400.0, 0.0])])
    assert ki.kalite(p_alt, K, m, {}, {})["neden"] == "cozum_yok"
    # gözlem var ama hiçbiri tutmuyor → artik_yuksek
    uzak = {"H1": np.array([[10.0, 10.0], [20.0, 10.0]])}
    assert ki.kalite(p, K, m, uzak, {"C1": np.array([5.0, 5.0])})["neden"] == "artik_yuksek"
    # tek klips → isaret_az
    q = ki._izdus(np.asarray(m.centikler[0].nokta).reshape(1, 3), R, sahne["t"], K)[0]
    k = ki.kalite(p, K, m, {}, {m.centikler[0].ad: q})
    assert k["neden"] == "isaret_az" and k["gorunen"] == 1 and k["rms_px"] < 1e-6


# ═══ GERÇEK KARELER (KO2 tezgâhı) ════════════════════════════════════════════════════════════════════════════════════════════════
@pytest.fixture(scope="module")
def gercek():
    from pemf_ai.cv_ortak.coord_transform import CameraIntrinsics, olcekli_intrinsics

    intr = olcekli_intrinsics(CameraIntrinsics.from_npz(str(sh.NPZ)), 1280, 720)
    K = sd._yeni_K(intr.K, intr.D, (1280, 720))
    return {
        "intr": intr,
        "K": K,
        "model": sh.isaret_modeli(),
        "cetvel": json.loads((VERI / "ko2_cetvel.json").read_text("utf-8")),
    }


def _gercek_poz(g, ad):
    return ki.poz_coz(cv2.imread(str(VERI / ad)), g["K"], g["model"])


def _kose_hatalari(g, kayit):
    s = _gercek_poz(g, kayit["kare"])
    assert s["gecerli"], (kayit["kare"], s["neden"])
    hm = sd.DuzlemHaritasi.durustan(g["intr"].K, g["intr"].D, (1280, 720), s["R"], s["t_mm"], sh.EXT_CM, -155.0)
    tah = np.array(
        [hm.kabin_noktasi(np.asarray(p) * (1280 / 1920), -155.0, kabin_siniri=False)[[0, 2]] for p in kayit["kose_px"]]
    )
    ger = np.array([sd.kabin_noktasi_mm(a, b, 0.0, sh.EXT_CM)[[0, 2]] for a, b in kayit["olcum_cm"]])
    return np.linalg.norm(tah - ger, axis=1), s


def test_KRITIK_GERCEK_otomatik_kose_CETVELE_10_mm_ortanca_6_mm(gercek):
    d = np.concatenate([_kose_hatalari(gercek, k)[0] for k in gercek["cetvel"]["otomatik"]])
    assert len(d) == 12 and float(d.max()) <= 10.0 and float(np.median(d)) <= 6.0, np.round(d, 1)


def test_GERCEK_elle_suruklenen_kose_ayri_tablo(gercek):
    d = np.concatenate([_kose_hatalari(gercek, k)[0] for k in gercek["cetvel"]["elle"]])
    assert float(d.max()) <= 12.0 and float(np.median(d)) <= 8.0, np.round(d, 1)


def test_KRITIK_GERCEK_lens_KI0_olcusune_2_cm_ve_sabit_kamerada_kamera_oynadi_DEMEZ(gercek):
    """KI0 1d: lens sol 27 · ön 12,5 · taban 39 cm (CAM iç yüzünden) → ürün çerçevesi (profil çıkıntısı 1,5 cm) 25,5 / 11,0 / 39.
    Sabit kamerada (KO2 kareleri; plaka işaretleri farklı yerlerden kapatıyor) piksel → kabin eşlemesi kareler arası `POZ_FARK_MM`'nin
    ALTINDA kalır — yoksa her plaka hareketinde sahte "kamera oynamış" yazılırdı (ölçülen: 1280 karede ≤ 2,2 mm; ham dönme / lens
    titreşimi daha büyük ama eşlemeye etkisi yok — işaretler neredeyse eş düzlemli)."""
    sonuclar = [
        _gercek_poz(gercek, a)
        for a in ("ko2_k003_1280.jpg", "ko2_k008_1280.jpg", "ko2_k011_1280.jpg", "ko2_k004_1280.jpg")
    ]
    assert all(s["gecerli"] for s in sonuclar)
    olculen = sd.kabin_noktasi_mm(27.0 - 1.5, 12.5 - 1.5, 39.0, sh.EXT_CM)
    for s in sonuclar:
        assert np.linalg.norm(np.asarray(s["kamera_konumu_mm"]) - olculen) <= 20.0, s["kamera_konumu_mm"]
    kal = [_kal(gercek["intr"].K, gercek["intr"].D, s["R"], s["t_mm"], 1280, 720) for s in sonuclar]
    assert max(ki.harita_farki_mm(kal[0], k) for k in kal[1:]) < ki.POZ_FARK_MM


def test_GERCEK_bos_kabin_tum_isaretler_ve_fantomlu_kare(gercek):
    s = _gercek_poz(gercek, "bos_kabin_1280.jpg")
    assert s["gecerli"] and s["halkalar"]["H1"]["gorundu"] and s["halkalar"]["H2"]["gorundu"] and s["gorunen"] >= 8, s
    f = _gercek_poz(gercek, "fantomlu_1280.jpg")  # fantom H1'in bir kısmını kapatıyor
    assert f["gecerli"], f["neden"]


# ═══ TANIM (paket verisi) ═══════════════════════════════════════════════════════════════════════════════════════════════════════
def test_KRITIK_paketteki_tanim_semasi_ve_urun_cercevesi():
    t = ki.tanim_oku()
    assert t["sema"] == ki.TANIM_SEMASI and t["surum"] == ki.TANIM_SURUMU and len(t["_sha256"]) == 64
    m = ki.model_kur(t, sh.EXT_CM)
    assert [h.ad for h in m.halkalar] == ["H1", "H2"] and len(m.centikler) == 7 and m.toplam == 9
    # H1 merkezi: camdan sol 14,5 / ön 28 → çıkıntıdan 13 / 26,5 → X = 277,5 − 130, Z = −202,5 + 265; üst yüz tabanın 3 cm altı
    assert np.allclose(m.halkalar[0].merkez, (147.5, -205.0, 62.5))
    assert m.halkalar[0].bobin == 2 and m.halkalar[1].bobin == 1


def _yaz(tmp_path, d) -> Path:
    p = tmp_path / "tanim.json"
    p.write_text(json.dumps(d), encoding="utf-8")
    return p


@pytest.mark.parametrize(
    ("bozan", "kod"),
    [
        (lambda d: d.update(sema="baska"), "sema"),
        (lambda d: d.update(surum=2), "surum"),
        (lambda d: d.update(halkalar=[]), "alan"),
        (lambda d: d["halkalar"][0]["merkez_cm"].pop("sol"), "alan"),
        (lambda d: d["halkalar"][0].update(bant_mm=True), "alan"),
        (lambda d: d["halkalar"][0].update(bant_mm=200.0), "deger"),
        (lambda d: d["halkalar"][0].update(bant_mm=0.0), "deger"),
        (lambda d: d["halkalar"][0].update(yukseklik_mm=0.0), "deger"),
        (lambda d: d["centikler"][0].update(on_cm=float("nan")), "alan"),
        (lambda d: d["centikler"][1].update(ad="C1"), "deger"),
        (lambda d: d["centikler"].append("x"), "alan"),
        (lambda d: d["halkalar"].append(5), "alan"),
        (lambda d: d["cikinti_cm"].update(sol=9.0), "deger"),
        (lambda d: d.pop("kamera_tahmini_cm"), "alan"),
    ],
)
def test_tanim_bozuksa_TanimHatasi_kodu(tmp_path, bozan, kod):
    d = json.loads(ki.TANIM_YOLU.read_text("utf-8"))
    bozan(d)
    with pytest.raises(ki.TanimHatasi) as e:
        ki.tanim_oku(_yaz(tmp_path, d))
    assert e.value.kod == kod


def test_tanim_okunamazsa_ve_json_degilse(tmp_path):
    with pytest.raises(ki.TanimHatasi) as e:
        ki.tanim_oku(tmp_path / "yok.json")
    assert e.value.kod == "okunamadi" and "okunamadi" in str(e.value)
    (tmp_path / "b.json").write_text("{", encoding="utf-8")
    with pytest.raises(ki.TanimHatasi):
        ki.tanim_oku(tmp_path / "b.json")
    (tmp_path / "c.json").write_text("[]", encoding="utf-8")
    with pytest.raises(ki.TanimHatasi) as e:
        ki.tanim_oku(tmp_path / "c.json")
    assert str(e.value) == "sema"


# ═══ kayıtlı kalite + farklar + yardımcılar ═════════════════════════════════════════════════════════════════════════════════════
def _ozet(nh=2, nc=3, rms=5.0, kapsam=1.0, artik=10.0):
    return {
        "halkalar": {f"H{i}": {"gorundu": i <= nh, "kapsam": kapsam, "rms_px": rms} for i in (1, 2)},
        "centikler": {f"C{i}": {"gorundu": i <= nc, "artik_px": artik} for i in range(1, 8)},
    }


def test_KRITIK_kayitli_kalite_ESIKLERDEN_yeniden_sayilir():
    assert ki.kayitli_kalite_yeterli(_ozet())
    assert ki.kayitli_kalite_yeterli(_ozet(nh=1, nc=2))
    assert ki.kayitli_kalite_yeterli(_ozet(nh=0, nc=5))
    assert not ki.kayitli_kalite_yeterli(_ozet(nh=1, nc=1))
    assert not ki.kayitli_kalite_yeterli(_ozet(nh=0, nc=4))
    # dosyada "gorundu" yazsa da eşik aşan artık SAYILMAZ (elle değiştirilmiş / bozuk kalite pozu açmaz)
    assert not ki.kayitli_kalite_yeterli(
        _ozet(nh=2, nc=0, rms=8.5)
    )  # eşikler SABİT değerle (kapı sabiti mutant kaynaktan okunmaz)
    assert ki.kayitli_kalite_yeterli(_ozet(nh=2, nc=0, rms=7.9))
    assert not ki.kayitli_kalite_yeterli(_ozet(nh=2, nc=0, kapsam=0.35))
    assert not ki.kayitli_kalite_yeterli(_ozet(nh=0, nc=7, artik=31.0))


def test_KRITIK_kalite_esikleri_GEREKCELI_degerlerde_SABIT():
    """Gerekçe raporda (KI1): halka iç-nokta RMS ≤ 8 px (doğru poz 4,8–7,6 · 1 cm kaydırılmış 7,7–8,5) · yarım halka görünür (kapsam
    0,4) · klips ≤ 30 px (ölçü ±5 mm + tanım tutarsızlığı) · yeterlik 2 halka / 1 halka + 2 klips / 5 klips · kamera oynadı 10 mm
    (TE-3, 2.4.2: 3 mm, 15-12'de dokunulmamış kameranın 3,2–7,8 mm tekrar gürültüsünün ALTINDAYDI; ardışık doğrulama 3 mm AYNEN).
    Eşik değişikliği BİLİNÇLİ olmalı (gevşetmek kötü pozla sürüş kilidini açabilir)."""
    assert (ki.HALKA_ARTIK_ESIGI_PX, ki.HALKA_ASGARI_KAPSAM, ki.CENTIK_ARTIK_ESIGI_PX) == (8.0, 0.4, 30.0)
    assert (ki.TEK_HALKA_ASGARI_CENTIK, ki.YALNIZ_CENTIK_ASGARI, ki.POZ_FARK_MM, ki.TABAN_GENISLIK) == (
        2,
        5,
        10.0,
        1920.0,
    )
    assert ki.ARDISIK_UYUM_MM == 3.0
    assert not ki.kayitli_kalite_yeterli({"halkalar": {"H1": {"gorundu": True, "rms_px": None}}, "centikler": {}})
    assert not ki.kayitli_kalite_yeterli(None)


def test_poz_ve_harita_farki(sahne):
    a = _kal(sahne["K"], sahne["D"], sahne["R"], sahne["t"])
    assert ki.harita_farki_mm(a, a) == 0.0
    b = _kal(sahne["K"], sahne["D"], sahne["R"], sahne["t"] + np.array([5.0, 0.0, 0.0]))
    assert 4.9 <= ki.harita_farki_mm(a, b) <= 5.1
    sa = {"R": sahne["R"].tolist(), "kamera_konumu_mm": (-sahne["R"].T @ sahne["t"]).tolist()}
    mm, der = ki.poz_farki(sa, sa)
    assert mm == 0.0 and der < 1e-3
    with pytest.raises(ValueError):
        ki.harita_farki_mm(a, _kal(sahne["K"], sahne["D"], sahne["R"], sahne["t"], 1280, 720))
    # kamera düzleme paralel bakıyorsa kesişim yok → o pikseller atlanır (çökme yok)
    yatay, _ = cv2.Rodrigues(np.array([math.radians(90.0), 0.0, 0.0]))
    assert (
        ki.harita_farki_mm(
            _kal(sahne["K"], sahne["D"], yatay, [0.0, 0.0, 0.0]), _kal(sahne["K"], sahne["D"], yatay, [0.0, 0.0, 0.0])
        )
        == 0.0
    )


def test_centik_ara_kenar_durumlari():
    img = np.full((1080, 1920, 3), 170, np.uint8)
    assert ki.centik_ara(img, (float("nan"), 5.0)) is None
    assert ki.centik_ara(img, (-500.0, -500.0)) is None  # pencere karenin dışında
    assert ki.centik_ara(img, (50.0, 50.0)) is None  # koyu leke yok
    img[45:55, 45:55] = 20
    q = ki.centik_ara(img, (52.0, 52.0))
    assert q is not None and np.allclose(q, (49.5, 49.5), atol=0.6)
    assert ki.centik_ara(img, (95.0, 95.0), yaricap=20.0) is None  # leke var ama pencere yarıçapı dışında
    kucuk = cv2.resize(img, (960, 540), interpolation=cv2.INTER_AREA)  # yarım çözünürlük: pencere + alan ölçeklenir
    q = ki.centik_ara(kucuk, (26.0, 26.0))
    assert q is not None and np.allclose(q, (24.5, 24.5), atol=0.6)


def test_isaretli_kare_cizer_ve_kamera_arkasini_atlar(sahne):
    im = sh.ciz_isaretli(sahne["R"], sahne["t"], sahne["Kn"], sahne["model"])
    s = ki.poz_coz(im, sahne["Kn"], sahne["model"])
    out = ki.isaretli_kare(im, sahne["Kn"], sahne["model"], s, 640)
    assert out.shape == (360, 640, 3)
    s2 = dict(s, t_mm=[0.0, 0.0, -10000.0])  # her şey kameranın arkasında → çizilmez, çökmez
    assert ki.isaretli_kare(im, sahne["Kn"], sahne["model"], s2, 640).shape == (360, 640, 3)


def test_lm_ilerleyemezse_durur():
    x = ki._lm(lambda p: np.array([1.0, 1.0]), np.zeros(2), [1e-3, 1e-3])
    assert np.allclose(x, 0.0)
