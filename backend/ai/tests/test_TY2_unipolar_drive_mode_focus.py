# -*- coding: utf-8 -*-
"""TY2 (istem 85 · Y384, sahip 03-12: "tek yönlü kip eklensin") — ODAK'ın bütün bobinler TEK YÖNLÜ sürülürken de doğru plan vermesi.

03-12 tezgâh kanıtı: aynı AI planı çift yönlü sürülünce odak ×1,30, bütün bobinler tek yönlü (kip maskesi 0x7F) sürülünce ×1,09 — ODAK
modelleri çift yönlüye göre eğitildi ("ters" = akım dönüşü); tek yönlüde ters = yarım periyot kayma. TY1: çift yönlü plan tek yönlü sürülünce
doz %28'e dek sapar → tek yönlü kipte çift yönlü modelle plan YAPILMAZ (fail-closed).

Sözleşme:
  a. kalibrasyon: İSTEĞE BAĞLI `duty_egrisi_olcum_tek` (çift yönlü 0,5 ölçeğinde); yok / bozuk → tek yönlü kip SÜRMEZ, çift yönlü etkilenmez;
     kimlik: çift yönlüde BİREBİR aynı, tek yönlüde maske + tek eğri dahil.
  b. `AlanModeli(..., bipolar=)`: None → eski davranış birebir; tek yönlüde genlik ölçülen tek / çift oranı, biçim tek yönlü RL (sönüm 1,08),
     ters = yarım periyot; bobin 6–7 çift yönlü yapılamaz.
  c. ayrı modeller `model_<KIP>_tek[_<f>Hz]` (model katmanı, Y282) · plan `kip_maskesi` / `surus` / `doz_tanimi` (+ tek yönlüde tepe / AC) ·
     sürüş kipi Kontrol sekmesinin isteği (AI Pro ile AYNI maske) · karışık maske SÜRMEZ · onaydan sonra kip değişirse SÜRMEZ.
  d. duty ≤ 0,5 her kipte · modelin kipi sürüştekinden farklıysa `modelKipUyumsuz`.
"""

from __future__ import annotations

import copy
import json
import os

import numpy as np
import pytest

import pemf_testkit

KOK = str(pemf_testkit.kok())
ORNEK = os.path.join(KOK, "backend", "server", "tests", "data", "focus_calib_example.json")
TEK_EK = os.path.join(KOK, "backend", "server", "tests", "data", "focus_calib_one_add.json")
KIPLER = ("TUM_PETRI", "KUYUCUK", "FANTOM", "KEDI_TV", "KEDI_ORGAN")
SD = np.array([0.3, -0.2, 0.45, 0.1, -0.5, 0.25, -0.15])
HEDEF = [-40.0, -140.0, 0.0]


@pytest.fixture(scope="module")
def K():
    with open(ORNEK, encoding="utf-8") as fh:
        return json.load(fh)


@pytest.fixture(scope="module")
def Kt(K):
    with open(TEK_EK, encoding="utf-8") as fh:
        return {**copy.deepcopy(K), "duty_egrisi_olcum_tek": json.load(fh)["duty_egrisi_olcum_tek"]}


@pytest.fixture(scope="module")
def A(K):
    from pemf_ai.focus.field import AlanModeli

    return AlanModeli(K)


@pytest.fixture(scope="module")
def At(Kt):
    from pemf_ai.focus.field import TEK_YONLU, AlanModeli

    return AlanModeli(Kt, bipolar=TEK_YONLU)


def _kok(tmp_path, K):
    d = tmp_path / "kabin_kalibrasyonu"
    d.mkdir(parents=True, exist_ok=True)
    (d / "alan_kalibrasyonu.json").write_text(json.dumps(K), encoding="utf-8")
    return str(tmp_path)


class _Model:
    """Fizikle TAM tutan sahte ODAK modeli (tavan köşesi yönünde istenen TEPE dozunu veren genlik); `kip_maskesi` verilmezse alan YOK."""

    ozellik_ad = ["doz_mT"]

    def __init__(self, A, P, kip_maskesi=None, kimlik=None):
        from pemf_ai.focus.field import ISARETLER

        self.A, self.MT = A, A.alan(np.asarray(P, float).reshape(-1, 3))
        B = [A.td_tepe(self.MT, 0.5 * s).min() for s in ISARETLER]
        self.u = ISARETLER[int(np.argmax(B))]
        self.kalibrasyon_kimligi = A.kalibrasyon_kimlik if kimlik is None else kimlik  # FT1: tablo kimliği ayrı
        if kip_maskesi is not None:
            self.kip_maskesi = kip_maskesi

    def ozellik(self, oz, M, doz_mT):
        return np.array([[doz_mT]])

    def tahmin(self, X):
        D = float(X[0, 0])
        lo, hi = 0.0, 1.0
        for _ in range(30):
            k = (lo + hi) / 2
            if self.A.td_tepe(self.MT, self.A.isaretli_duty(self.u * k)).min() < D:
                lo = k
            else:
                hi = k
        return (self.u * hi / D)[None, :]


# ── a / b: alan modeli ────────────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_TY2_CIFT_YONLU_BIREBIR_kimlik_ve_dalga(K, Kt, A):
    """Çift yönlü (varsayılan) kip: `bipolar=None` ve `bipolar=BIPOLAR` aynı; tek yönlü alan EKLENMİŞ kalibrasyonun çift yönlü kimliği ve
    dalgası tek yönlü alansız olanla BİREBİR aynı (çift yönlü modeller `modelEski`ye düşmez)."""
    from pemf_ai.focus.field import BIPOLAR, CIFT_YONLU_MASKE, AlanModeli, kalibrasyon_kimligi, kip_maskesi

    B2 = AlanModeli(Kt, bipolar=BIPOLAR)
    assert (
        kalibrasyon_kimligi(K)
        == kalibrasyon_kimligi(Kt)
        == kalibrasyon_kimligi(Kt, CIFT_YONLU_MASKE)
        == A.kimlik
        == B2.kimlik
    )
    assert np.array_equal(A.a_tab, B2.a_tab) and np.array_equal(A.bicim, B2.bicim)
    assert np.array_equal(A._td_dalga(SD), B2._td_dalga(SD))
    assert A.kip_maskesi == 0x60 == kip_maskesi(BIPOLAR) and not A.tek_yonlu and A.doz_tanimi == "tepe"
    M = A.alan(np.array([HEDEF]))
    assert np.array_equal(A.td_doz(M, SD), A.td_tepe(M, SD))


@pytest.mark.parametrize(
    "bozma, kod",
    [
        (lambda t: None, "tekYonluEgriYok"),
        (lambda t: {}, "tekYonluEgriYok"),
        (lambda t: [1, 2], "tekYonluEgriBozuk"),
        (lambda t: {**t, "olcek": "kendi_05"}, "tekYonluEgriBozuk"),  # ölçek tuzağı (TY0): kendi 0,5'ine bölünmüş eğri
        (lambda t: {k: v for k, v in t.items() if k != "olcek"}, "tekYonluEgriBozuk"),
        (lambda t: {**t, "duty": [0.5]}, "tekYonluEgriBozuk"),
        (lambda t: {**t, "duty": t["duty"][:-1] + [0.6]}, "tekYonluEgriBozuk"),  # duty > 0,5 — ürün tavanı her kipte
        (lambda t: {**t, "tepe_akim_A": t["tepe_akim_A"][:6]}, "tekYonluEgriBozuk"),
        (lambda t: {**t, "tepe_akim_A": [s[:-1] for s in t["tepe_akim_A"]]}, "tekYonluEgriBozuk"),
        (lambda t: {**t, "tepe_akim_A": [[-1.0] * 6] + t["tepe_akim_A"][1:]}, "tekYonluEgriBozuk"),
        (lambda t: {**t, "tepe_akim_A": [[float("nan")] * 6] + t["tepe_akim_A"][1:]}, "tekYonluEgriBozuk"),
        (lambda t: {**t, "tepe_akim_A": [["x"] * 6] + t["tepe_akim_A"][1:]}, "tekYonluEgriBozuk"),
        (lambda t: {k: v for k, v in t.items() if k != "tepe_akim_A"}, "tekYonluEgriBozuk"),
        (lambda t: {**t, "sonum_kati_tek": 0.0}, "tekYonluEgriBozuk"),
        (lambda t: {**t, "frek_duzeltme": {"76": [1.0] * 6}}, "tekYonluEgriBozuk"),
        (lambda t: {**t, "frek_duzeltme": [1.0]}, "tekYonluEgriBozuk"),
    ],
)
def test_KRITIK_TY2_tek_yonlu_egri_FAIL_CLOSED_cift_yonlu_ETKILENMEZ(Kt, bozma, kod):
    from pemf_ai.focus.field import TEK_YONLU, AlanModeli, KalibrasyonHatasi

    Kb = copy.deepcopy(Kt)
    yeni = bozma(copy.deepcopy(Kt["duty_egrisi_olcum_tek"]))
    if yeni is None:
        del Kb["duty_egrisi_olcum_tek"]
    else:
        Kb["duty_egrisi_olcum_tek"] = yeni
    with pytest.raises(KalibrasyonHatasi) as e:
        AlanModeli(Kb, tablo={}, bipolar=TEK_YONLU)
    assert e.value.kod == kod
    assert AlanModeli(Kb, tablo={}).kip_maskesi == 0x60  # çift yönlü kip bu alana hiç bakmaz


def test_KRITIK_TY2_bobin_6_7_CIFT_YONLU_yapilamaz(K):
    from pemf_ai.focus.field import AlanModeli

    with pytest.raises(ValueError):
        AlanModeli(K, tablo={}, bipolar=(True,) * 7)
    with pytest.raises(ValueError):
        AlanModeli(K, tablo={}, bipolar=(True,) * 6)


def test_KRITIK_TY2_tek_yonlu_GENLIK_olculen_oran_BICIM_ve_TERS_yarim_periyot(A, At, Kt):
    """Bobin 1–5: a(0,5) = ölçülen tek / çift (TY0 ×1,09–1,18); 6–7 çift yönlü kiple aynı; biçim tek yönlü (sıfırın altına inmez, dip ölçülen
    ~%16–18); "−" = yarım periyot kayma (işaret çevirmesi DEĞİL); kimlik maske + tek eğriyle değişir."""
    from pemf_ai.focus.field import CIFT_YONLU_MASKE, TEK_YONLU_MASKE, kalibrasyon_kimligi

    tek = Kt["duty_egrisi_olcum_tek"]
    beklenen = [tek["tepe_akim_A"][c][-1] / Kt["duty_egrisi_olcum"]["tepe_akim_A"][c][-1] for c in range(5)]
    assert At.kip_maskesi == TEK_YONLU_MASKE and At.tek_yonlu and At.doz_tanimi == "tepe"
    assert np.allclose(At.a_azami[:5], beklenen, atol=2e-3) and all(1.05 < v < 1.25 for v in At.a_azami[:5])
    assert np.allclose(At.a_azami[5:], A.a_azami[5:]) and np.array_equal(At.bicim[5:], A.bicim[5:])
    dip = At.bicim[:5, -1].min(axis=1)
    assert np.all(dip >= 0.0) and np.all((dip > 0.12) & (dip < 0.25)), (
        dip
    )  # sönüm 1,08 (ürünün 1,5'i dibi ~yarı tahmin ederdi)
    W = At._td_dalga(SD)
    assert W.min() >= -1e-9, "tek yönlüde akım işaret değiştirdi"
    W0 = At._td_dalga(np.abs(SD))
    assert np.allclose(W[1], np.roll(W0[1], W.shape[1] // 2))
    assert At.kimlik == kalibrasyon_kimligi(Kt, TEK_YONLU_MASKE) != kalibrasyon_kimligi(Kt, CIFT_YONLU_MASKE)
    K2 = copy.deepcopy(Kt)
    K2["duty_egrisi_olcum_tek"]["tepe_akim_A"][0][0] *= 1.1
    assert kalibrasyon_kimligi(K2, TEK_YONLU_MASKE) != At.kimlik and kalibrasyon_kimligi(K2) == kalibrasyon_kimligi(Kt)


def test_KRITIK_TY2_FREKANS_tasimasi_RL_tek_ve_OLCULEN_duzeltme(Kt):
    from pemf_ai.focus.field import TEK_YONLU, AlanModeli

    t76 = AlanModeli(Kt, tablo={}, f_hz=76.0, bipolar=TEK_YONLU)
    K0 = copy.deepcopy(Kt)
    del K0["duty_egrisi_olcum_tek"]["frek_duzeltme"]
    del K0["duty_egrisi_olcum_tek"]["sonum_kati_tek"]
    t76_0 = AlanModeli(
        K0, tablo={}, f_hz=76.0, bipolar=TEK_YONLU
    )  # düzeltme yok → 1; sönüm yok → kalibrasyonun RL sönümü
    kd = Kt["duty_egrisi_olcum_tek"]["frek_duzeltme"]["76"]
    K1 = copy.deepcopy(Kt)
    del K1["duty_egrisi_olcum_tek"]["frek_duzeltme"]
    t76_1 = AlanModeli(K1, tablo={}, f_hz=76.0, bipolar=TEK_YONLU)
    assert np.allclose(t76.a_azami[:5] / t76_1.a_azami[:5], kd[:5], rtol=1e-4)
    assert t76.kimlik.endswith("@76Hz") and t76.kimlik != t76_0.kimlik
    assert not np.allclose(t76_0.bicim[0], t76.bicim[0])  # sönüm 1,08 ↔ 1,5
    t120 = AlanModeli(Kt, tablo={}, f_hz=120.0, bipolar=TEK_YONLU)  # düzeltme tablosunda olmayan frekans → 1
    t120_1 = AlanModeli(K1, tablo={}, f_hz=120.0, bipolar=TEK_YONLU)
    assert np.allclose(t120.a_azami, t120_1.a_azami)
    assert all(t76.a_azami[c] > AlanModeli(Kt, tablo={}, bipolar=TEK_YONLU).a_azami[c] for c in range(5))


def test_KRITIK_TY2_DOZ_TANIMI_tepe_VARSAYILAN_ac_TEK_SATIRLA(monkeypatch, A, At):
    """S-TY.1 [SAHİBE] cevapsız → tepe |B|; "ac" seçilirse tek yönlüde doz ölçüsü ve tavan DC'siz yarı-salınım olur, çift yönlü HİÇ değişmez."""
    from pemf_ai.focus import field as alan

    M = A.alan(np.array([HEDEF, [0.0, -150.0, 20.0]]))
    assert alan.DOZ_TANIMI_TEK == "tepe"
    esf = np.full(7, 0.4)  # eş fazlı: tek yönlüde alanın yarısı DC (TY1: hedefte AC ÷ tepe ~0,45), çift yönlüde ~0,93
    tepe_t, ac_t = At.td_tepe(M, esf), At.td_ac_tepe(M, esf)
    assert np.all(ac_t < 0.6 * tepe_t) and np.all(ac_t > 0.3 * tepe_t), ac_t / tepe_t
    assert np.all(A.td_ac_tepe(M, esf) > 0.8 * A.td_tepe(M, esf))
    tv_tepe, tv_cift = alan.tavan_td(At, M), alan.tavan_td(A, M)
    monkeypatch.setattr(alan, "DOZ_TANIMI_TEK", "ac")
    assert At.doz_tanimi == "ac" and A.doz_tanimi == "tepe"
    assert np.array_equal(At.td_doz(M, esf), ac_t) and np.array_equal(A.td_doz(M, SD), A.td_tepe(M, SD))
    assert alan.tavan_td(At, M) < 0.8 * tv_tepe and alan.tavan_td(A, M) == tv_cift


# ── c: modeller ───────────────────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_TY2_model_KOKU_ve_KIP_MASKESI_ust_veriden(tmp_path):
    from pemf_ai.focus import model

    assert model.model_koku("FANTOM") == "model_FANTOM" and model.model_koku("FANTOM", 76.0) == "model_FANTOM_76Hz"
    assert model.model_koku("FANTOM", 100.0, tek=True) == "model_FANTOM_tek"
    assert model.model_koku("FANTOM", 76.0, tek=True) == "model_FANTOM_tek_76Hz"
    for kok, maske in (("model_KUYUCUK_tek", 127), ("model_KUYUCUK", None)):
        meta = {"ozellik_ad": ["doz_mT"], "kalibrasyon_kimligi": "k", "sinir": 1.0}
        if maske is not None:
            meta["kip_maskesi"] = maske
        (tmp_path / f"{kok}.json").write_text(json.dumps(meta), encoding="utf-8")
    assert model.OdakModeli("KUYUCUK", str(tmp_path), tek=True).kip_maskesi == 0x7F
    assert model.OdakModeli("KUYUCUK", str(tmp_path)).kip_maskesi == 0x60  # eski üst veri → çift yönlü
    assert model.model_al("KUYUCUK", str(tmp_path), None, True)._yol.endswith("model_KUYUCUK_tek.onnx")


@pytest.mark.parametrize("f", [100.0, 76.0, 107.0, 147.0])
def test_YAPISAL_TY2_URUN_TEK_YONLU_MODELLERI_kimlik_maske_ve_MODEL_KATMANINDA(Kt, f):
    """20 tek yönlü KNN (TY1): üst veri depoda, ONNX AI MODEL KATMANINDA (Y282); eğitim kalibrasyonu = örnek + tek yönlü eğri (ürün kimliği)."""
    from pemf_ai.focus.field import TEK_YONLU, VERI_DIZINI, AlanModeli, model_katmani_yolu
    from pemf_ai.focus.model import model_al, model_koku

    kim = AlanModeli(Kt, tablo={}, f_hz=f, bipolar=TEK_YONLU).kimlik
    for kip in KIPLER:
        kok = model_koku(kip, f, tek=True)
        assert os.path.isfile(os.path.join(VERI_DIZINI, f"{kok}.json"))
        assert not os.path.exists(os.path.join(VERI_DIZINI, f"{kok}.onnx")), f"{kok}: ONNX depoda (Y282)"
        m = model_al(kip, f_hz=f, tek=True)
        assert os.path.samefile(m._yol, model_katmani_yolu(f"{kok}.onnx"))
        assert m.kip_maskesi == 0x7F and m.kalibrasyon_kimligi == kim, kok
        assert "doz_mT" in m.ozellik_ad


def test_KRITIK_TY2_tek_yonlu_ONNX_MANIFESTTE_ve_MODEL_PAKETLERINDE():
    """Bütünlük (D3.48): her tek yönlü ONNX takipli manifestte (SHA-256) ve model paketlerinde (Y282; vet yalnız kedi, Y791)."""
    import importlib.util

    from pemf_ai.focus.model import model_koku

    with open(os.path.join(KOK, "assets", "models", "ai_models_sha256.json"), encoding="utf-8") as fh:
        man = json.load(fh)["dosyalar"]
    spec = importlib.util.spec_from_file_location("mmz_ty2", os.path.join(KOK, "tools", "build", "make_model_zip.py"))
    mmz = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mmz)
    for f in (100.0, 76.0, 107.0, 147.0):
        for kip in KIPLER:
            rel = f"ai_hub/odak/veri/{model_koku(kip, f, tek=True)}.onnx"
            assert len(man[rel]["sha256"]) == 64 and man[rel]["bayt"] > 100_000, rel
            assert rel in mmz.PROFILLER["research"] and (rel in mmz.PROFILLER["vet"]) == ("KEDI" in kip), rel


# ── c / d: öneri ──────────────────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_TY2_ONERI_tek_yonlu_PLAN_alanlari_ve_DUTY_tavani(At):
    from pemf_ai.focus import recommend as oneri

    m = _Model(At, [HEDEF], kip_maskesi=0x7F)
    tv = oneri.hedef_tavani("FANTOM", At, hedef_P=HEDEF)["tavan_mT"]
    p = oneri.oner("FANTOM", At, round(0.6 * tv, 3), model=m, hedef_P=HEDEF)
    assert p["engel"] is None, p
    assert (
        p["kip_maskesi"] == 0x7F and p["surus"] == "tek" and p["doz_tanimi"] == "tepe" and p["kalibrasyon"] == At.kimlik
    )
    assert (
        p["tepe_mT"] == pytest.approx(p["beklenen_mT"], abs=1e-3)
        and 0.25 * p["tepe_mT"] < p["ac_mT"] < 0.75 * p["tepe_mT"]
    )
    assert max(p["duty"]) <= 0.5 and any(d > 0 for d in p["duty"])


def test_KRITIK_TY2_ONERI_cift_yonlu_plan_DEGISMEZ_yalniz_kip_alanlari(A):
    from pemf_ai.focus import recommend as oneri

    p = oneri.oner("FANTOM", A, 0.4, model=_Model(A, [HEDEF]), hedef_P=HEDEF)
    assert p["engel"] is None and p["kip_maskesi"] == 0x60 and p["surus"] == "cift" and p["doz_tanimi"] == "tepe"
    assert "tepe_mT" not in p and "ac_mT" not in p


def test_KRITIK_TY2_tek_yonlu_kipte_CIFT_YONLU_model_ile_PLAN_YAPILMAZ(A, At):
    """Fail-closed (TY2 d): modelin kipi (üst veri `kip_maskesi`; yoksa çift yönlü) sürüştekinden farklı → `modelKipUyumsuz`, duty 0 — doz
    kimliği tutsa bile; çift yönlü kipte tek yönlü model de aynı."""
    from pemf_ai.focus import recommend as oneri

    for AA, m in (
        (At, _Model(At, [HEDEF])),
        (At, _Model(At, [HEDEF], kip_maskesi=0x60)),
        (A, _Model(A, [HEDEF], kip_maskesi=0x7F)),
    ):
        p = oneri.oner("FANTOM", AA, 0.3, model=m, hedef_P=HEDEF)
        assert p["engel"] == "modelKipUyumsuz" and p["duty"] == [0.0] * 7, p
    p = oneri.oner("FANTOM", At, 0.3, model=_Model(At, [HEDEF], kip_maskesi=0x7F, kimlik=A.kimlik), hedef_P=HEDEF)
    assert p["engel"] == "modelEski"


def test_KRITIK_TY2_model_al_TEK_YONLU_dosyasini_ister_CIFT_yonlu_cagri_ESKI_imza(monkeypatch, A, At):
    from pemf_ai.focus import recommend as oneri

    cagri = []

    def al(kip, f_hz=None, **k):
        cagri.append((kip, f_hz, k))
        raise FileNotFoundError

    monkeypatch.setattr(oneri, "model_al", al)
    assert oneri.oner("FANTOM", At, 0.3, hedef_P=HEDEF)["engel"] == "modelYok"
    assert oneri.oner("FANTOM", A, 0.3, hedef_P=HEDEF)["engel"] == "modelYok"
    assert cagri == [("FANTOM", 100.0, {"tek": True}), ("FANTOM", 100.0, {})]


def test_KRITIK_TY2_ONERI_ac_doz_tanimiyla_beklenen_AC_ve_tavan_AC(monkeypatch, At):
    from pemf_ai.focus import field as alan
    from pemf_ai.focus import recommend as oneri

    monkeypatch.setattr(alan, "DOZ_TANIMI_TEK", "ac")
    m = _Model(At, [HEDEF], kip_maskesi=0x7F)
    tv = oneri.hedef_tavani("FANTOM", At, hedef_P=HEDEF)["tavan_mT"]
    p = oneri.oner("FANTOM", At, round(0.4 * tv, 3), model=m, hedef_P=HEDEF)
    assert p["engel"] is None and p["doz_tanimi"] == "ac", p
    assert p["ac_mT"] == pytest.approx(p["beklenen_mT"], abs=1e-3) and abs(p["sapma_yuzde"]) <= 10
    assert p["tepe_mT"] > 1.3 * p["ac_mT"] and max(p["duty"]) <= 0.5


def test_KRITIK_TY2_GERCEK_tek_yonlu_MODEL_tum_petri_FIZIK_denetiminden_gecer(Kt, tmp_path):
    """Uçtan uca (gerçek tek yönlü ONNX KNN + gerçek alan + örnek kalibrasyon + tek yönlü eğri): plaka ortada, doz tavanın yarısı → engel yok."""
    from pemf_ai.focus import recommend as oneri

    from pemf_testkit.shared.ODK_focus_field_rec import _plaka

    At = oneri.alan_modeli(_kok(tmp_path, Kt), tek=True)
    kuyular = _plaka(merkez_b=(0.0, -165.0, 0.0), th=0.0)
    tv = oneri.hedef_tavani("TUM_PETRI", At, kuyular=kuyular)["tavan_mT"]
    plan = oneri.oner("TUM_PETRI", At, round(0.5 * tv, 2), kuyular=kuyular)
    assert plan["engel"] is None, plan
    assert plan["surus"] == "tek" and abs(plan["sapma_yuzde"]) <= 10.0 and max(plan["duty"]) <= 0.5


def test_KRITIK_TY2_alan_modeli_KIP_basina_onbellek_ve_TEK_EGRISIZ_kalibrasyon(tmp_path, K, Kt):
    from pemf_ai.focus import recommend as oneri
    from pemf_ai.focus.field import KalibrasyonHatasi

    kok = _kok(tmp_path / "t", Kt)
    c, t1, t2 = oneri.alan_modeli(kok), oneri.alan_modeli(kok, tek=True), oneri.alan_modeli(kok, tek=True)
    assert t1 is t2 and t1 is not c and t1.tek_yonlu and not c.tek_yonlu
    with pytest.raises(KalibrasyonHatasi) as e:
        oneri.alan_modeli(_kok(tmp_path / "c", K), tek=True)
    assert e.value.kod == "tekYonluEgriYok"
