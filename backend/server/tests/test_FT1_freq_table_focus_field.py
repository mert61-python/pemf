# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""FT1 (istem 92 · Y418, sahip 04-12: "frekans başına CST tablosu eklensin") — ODAK alan modeli SÜRÜŞ FREKANSININ CST tablosunu kullanır.

- AI model katmanında `alan_tablosu_f<f>.npz` (76 / 107 / 147) VARSA ürünün B'si o tablodan (genlik yine RL akım oranıyla — iki kez sayılmaz);
  YOKSA bugünkü 100 Hz tablo × RL taşıması BİREBİR (kimlik dahil).
- Ara frekans: en yakın iki tablo arası DOĞRUSAL; tablo aralığı dışı: kenar tablosu. Tutarsız tablo (ızgara / frekans / taban) yok sayılır,
  bütünlük reddi yutulmaz.
- Kimlik: frekans tablosu kullanılınca `…@<f>Hz#<tablo>` (önbellek / plan eşleşmez); model eşlemesi kalibrasyon + frekansla
  (`kalibrasyon_kimlik`), meta'sında `tablo_kimligi` olan model yalnız o tabloyla.
- Canlı alan / sensör noktası: karma frekansta her bobin KENDİ frekansının tablosundan; Gram önbelleği tablo atamasıyla (bayat Gram YOK).
EN ALT sahte: tablolar (sentetik, ürünün gerçek ızgarası) + model katmanı çözücüsü; kalibrasyon, RL modeli, ara değerleme GERÇEK."""

from __future__ import annotations

import json
import logging
import os

import numpy as np
import pytest

from pemf_testkit import kok

KOK = str(kok())
ORNEK = os.path.join(KOK, "backend", "server", "tests", "data", "focus_calib_example.json")
IZGARA = {"kok": (-163.7, -275.15, -216.0), "boyut": (42, 56, 42)}
P_B = np.array([[0.0, -150.0, 0.0], [100.0, -50.0, 80.0], [-200.0, 100.0, -150.0], [250.0, 150.0, 190.0]])
TABAN_KIM = "tabanft1000000aa"


def _K():
    with open(ORNEK, encoding="utf-8") as fh:
        return json.load(fh)


def _yaz(yol, B, kimlik, f=None, taban=None, kok=IZGARA["kok"]):
    ek = {} if f is None else {"f_hz": np.float64(f), "taban_kimlik": np.array(taban)}
    np.savez(
        yol,
        B=B.astype(np.float16),
        x0=kok[0],
        y0=kok[1],
        z0=kok[2],
        adim_mm=10.0,
        kimlik=np.array(kimlik),
        eylul_ref_yon_cst=np.ones((7, 3)),
        **ek,
    )


@pytest.fixture
def katman(tmp_path, monkeypatch):
    """Sentetik model katmanı: 100 Hz + 76 / 107 / 147 Hz (taban + bilinen fark). `ad → yol`, yoksa FileNotFoundError."""
    # yamadan ÖNCE içe aktar: `model.py` `model_katmani_yolu`'yu içe aktarma anında bağlar — ilk içe aktarma yama altında olursa sahte
    # çözücü süreç boyu kalır (aynı işçideki başka dosyaların ONNX'i "yok" olur)
    from pemf_ai.focus import field as alan  # noqa: F401
    from pemf_ai.focus import model
    from pemf_ai.focus import recommend as oneri
    from pemf_backend.cabin import sensor_pos  # noqa: F401
    from pemf_backend.field import live_field_calc  # noqa: F401

    rng = np.random.default_rng(92)
    sh = IZGARA["boyut"] + (3, 7)
    T = rng.uniform(0.2, 2.0, size=sh).astype(np.float32)
    _yaz(tmp_path / "alan_tablosu.npz", T, TABAN_KIM)
    fark = {}
    for f in (76.0, 107.0, 147.0):
        fark[f] = rng.uniform(-0.05, 0.05, size=sh).astype(np.float32)
        _yaz(tmp_path / f"alan_tablosu_f{f:g}.npz", T + fark[f], f"frek{f:g}".ljust(16, "0"), f, TABAN_KIM)

    def yol(ad):
        p = tmp_path / ad
        if not p.is_file():
            raise FileNotFoundError(ad)
        return str(p)

    monkeypatch.setattr(alan, "model_katmani_yolu", yol)
    alan.alan_tablosu.cache_clear()
    alan.frekans_tablosu.cache_clear()
    getattr(alan, "_ARA", {}).clear()  # tabanda (FT1 öncesi) yok — önce-KIRMIZI davranıştan düşsün
    yield tmp_path
    alan.alan_tablosu.cache_clear()
    alan.frekans_tablosu.cache_clear()
    getattr(alan, "_ARA", {}).clear()  # tabanda (FT1 öncesi) yok — önce-KIRMIZI davranıştan düşsün


def _tablo(katman, ad):
    from pemf_ai.focus import field as alan

    return alan.alan_tablosu(str(katman / ad))


def test_KRITIK_FT1_tablo_VARKEN_76_107_147_urun_B_CST_tablosuyla_AYNI(katman):
    from pemf_ai.focus.field import AlanModeli

    K = _K()
    for f in (76.0, 107.0, 147.0):
        Tf = _tablo(katman, f"alan_tablosu_f{f:g}.npz")
        A = AlanModeli(K, f_hz=f)
        ref = AlanModeli(K, tablo=Tf, f_hz=f)  # CST frekans tablosu açıkça
        eski = AlanModeli(K, tablo=_tablo(katman, "alan_tablosu.npz"), f_hz=f)  # bugünkü taşıma (100 Hz tablo)
        assert np.allclose(A.alan(P_B), ref.alan(P_B)), f
        assert not np.allclose(A.alan(P_B), eski.alan(P_B)), f"{f}: 100 Hz tablosuna düştü"
        assert A.tablo_kimlik == Tf["kimlik"]
        # genlik tarafı DEĞİŞMEZ (gerçek bobinin RL akım oranı) — tablo akım başına, iki kez sayılmaz
        assert np.array_equal(A.a_tab, eski.a_tab)


def test_KRITIK_FT1_tablo_YOKKEN_bugunku_RL_tasimasi_BIREBIR(katman):
    from pemf_ai.focus.field import AlanModeli, kalibrasyon_kimligi

    for f in (76.0, 107.0, 147.0):
        os.remove(katman / f"alan_tablosu_f{f:g}.npz")
    K = _K()
    T = _tablo(katman, "alan_tablosu.npz")
    for f in (76.0, 107.0, 147.0, 90.0):
        A = AlanModeli(K, f_hz=f)
        eski = AlanModeli(K, tablo=T, f_hz=f)
        assert np.array_equal(A.alan(P_B), eski.alan(P_B)) and np.array_equal(A.a_tab, eski.a_tab)
        assert A.kimlik == A.kalibrasyon_kimlik == f"{kalibrasyon_kimligi(K)}@{f:g}Hz" and A.tablo_kimlik == TABAN_KIM


def test_KRITIK_FT1_kimlik_TABLO_SETI_degisince_DEGISIR_100_Hz_AYNI(katman):
    from pemf_ai.focus import field as alan
    from pemf_ai.focus.field import AlanModeli, kalibrasyon_kimligi

    K = _K()
    kal = kalibrasyon_kimligi(K)
    A76 = AlanModeli(K, f_hz=76.0)
    assert A76.kalibrasyon_kimlik == f"{kal}@76Hz" and A76.kimlik == f"{kal}@76Hz#{'frek76'.ljust(16, '0')}"
    A100 = AlanModeli(K, f_hz=100.0)
    assert A100.kimlik == A100.kalibrasyon_kimlik == kal and A100.tablo_kimlik == TABAN_KIM  # 100 Hz eskisiyle AYNI
    # tablo seti değişti (yeni üretim) → kimlik değişir, kalibrasyon kimliği değişmez
    T = _tablo(katman, "alan_tablosu.npz")["B"]
    _yaz(katman / "alan_tablosu_f76.npz", T * 1.01, "frek76yeni000000", 76.0, TABAN_KIM)
    alan.alan_tablosu.cache_clear()
    alan.frekans_tablosu.cache_clear()
    B76 = AlanModeli(K, f_hz=76.0)
    assert (
        B76.kimlik != A76.kimlik
        and B76.kalibrasyon_kimlik == A76.kalibrasyon_kimlik
        and B76.kimlik.endswith("#frek76yeni000000")
    )


def test_KRITIK_FT1_ara_frekans_DOGRUSAL_aralik_disi_KENAR(katman):
    from pemf_ai.focus import field as alan
    from pemf_ai.focus.field import AlanModeli

    K = _K()
    T = {
        f: _tablo(katman, "alan_tablosu.npz" if f == 100.0 else f"alan_tablosu_f{f:g}.npz")["B"]
        for f in (76.0, 100.0, 107.0, 147.0)
    }
    for f, (a, b) in {90.0: (76.0, 100.0), 103.0: (100.0, 107.0), 120.0: (107.0, 147.0)}.items():
        A = AlanModeli(K, f_hz=f)
        w = (f - a) / (b - a)
        assert np.allclose(A.tablo["B"], (1 - w) * T[a] + w * T[b], atol=1e-6), f
        assert "#" in A.kimlik and A.tablo["taban_kimlik"] == TABAN_KIM, f
    assert AlanModeli(K, f_hz=90.0).tablo is AlanModeli(K, f_hz=90.0).tablo  # ara tablo önbellekte
    assert AlanModeli(K, f_hz=50.0).tablo_kimlik == "frek76".ljust(16, "0")
    assert AlanModeli(K, f_hz=200.0).tablo_kimlik == "frek147".ljust(16, "0")
    for f in (80.0, 85.0, 95.0, 110.0, 130.0):
        AlanModeli(K, f_hz=f)
    assert len(alan._ARA) <= 4


def test_FT1_tutarsiz_tablo_YOK_SAYILIR_uyari(katman, caplog):
    from pemf_ai.focus import field as alan

    T = _tablo(katman, "alan_tablosu.npz")["B"]
    _yaz(katman / "alan_tablosu_f76.npz", T, "x" * 16, 77.0, TABAN_KIM)  # yanlış frekans
    _yaz(katman / "alan_tablosu_f107.npz", T, "y" * 16, 107.0, "baska")  # başka 100 Hz tablosundan
    _yaz(katman / "alan_tablosu_f147.npz", T, "z" * 16, 147.0, TABAN_KIM, kok=(0.0, 0.0, 0.0))  # başka ızgara
    alan.alan_tablosu.cache_clear()
    alan.frekans_tablosu.cache_clear()
    with caplog.at_level(logging.WARNING, logger="pemf_ai.focus.field"):
        tab = alan.frekans_tablolari()
    assert list(tab) == [100.0]
    assert sum("tutarsız" in r.getMessage() for r in caplog.records) == 3
    assert alan.AlanModeli(_K(), f_hz=147.0).tablo_kimlik == TABAN_KIM


def test_KRITIK_FT1_butunluk_reddi_YUTULMAZ(katman, monkeypatch):
    from pemf_ai.focus import field as alan
    from pemf_backend.ai.model_downloader import ModelButunlukHatasi

    asil = alan.model_katmani_yolu

    def bozuk(ad):
        if ad == "alan_tablosu_f107.npz":
            raise ModelButunlukHatasi(ad, "ozet")
        return asil(ad)

    monkeypatch.setattr(alan, "model_katmani_yolu", bozuk)
    with pytest.raises(ModelButunlukHatasi):
        alan.AlanModeli(_K(), f_hz=76.0)


def test_KRITIK_FT1_uretici_ADI_yukleyici_ADIYLA_AYNI():

    from pemf_ai.focus import field as alan

    from tools.dev import focus_freq_table as ft

    assert [ft.tablo_adi(f) for f in ft.VARSAYILAN_FREKANSLAR] == [
        alan.frekans_tablosu_adi(f) for f in alan.TABLO_FREKANSLARI
    ]
    assert set(alan.TABLO_FREKANSLARI) | {alan.TEMEL_FREKANS} == set(alan.FREKANSLAR)


class _Sahte:
    kip_maskesi = 0x60

    def __init__(self, kal, meta):
        self.kalibrasyon_kimligi, self.meta = kal, meta


def test_KRITIK_FT1_model_KALIBRASYONLA_eslenir_meta_TABLO_KIMLIGI_varsa_o_tabloyla(katman, monkeypatch):
    from pemf_ai.focus import recommend as oneri
    from pemf_ai.focus.field import AlanModeli

    A = AlanModeli(_K(), f_hz=76.0)

    class _Gecti(Exception):
        pass

    def gecti(*_a, **_k):
        raise _Gecti

    monkeypatch.setattr(oneri, "tavan_td", gecti)
    # eski model (meta'da tablo kimliği yok, kalibrasyon kimliği `…@76Hz`) frekans tablosuyla SÜRER (fizik denetimi yeni tabloyla)
    with pytest.raises(_Gecti):
        oneri._model_ve_tavan("FANTOM", A, {}, None, model=_Sahte(A.kalibrasyon_kimlik, {}))
    with pytest.raises(_Gecti):
        oneri._model_ve_tavan(
            "FANTOM", A, {}, None, model=_Sahte(A.kalibrasyon_kimlik, {"tablo_kimligi": A.tablo_kimlik})
        )
    for m in (
        _Sahte(A.kalibrasyon_kimlik, {"tablo_kimligi": "baskatablo000000"}),
        _Sahte(A.kimlik, {}),
        _Sahte(f"{A.kalibrasyon_kimlik}x", {}),
    ):
        with pytest.raises(oneri.Engel) as e:
            oneri._model_ve_tavan("FANTOM", A, {}, None, model=m)
        assert e.value.kod == "modelEski"


def _modeller():
    from pemf_ai.focus.field import AlanModeli

    K = _K()
    return {f: AlanModeli(K, f_hz=f) for f in (76.0, 100.0, 147.0)}


def test_KRITIK_FT1_canli_alan_KARMA_frekansta_bobin_KENDI_tablosu_BAYAT_Gram_YOK(katman):
    from pemf_ai.focus.field import gram, gram_tepe, ortak_dalga
    from pemf_backend.field import live_field_calc as h

    AA = _modeller()
    hs = h.Hesapci(model_saglayici=lambda f: AA[f])
    istek = {"bobinler": [[1, 76.0, 0.3, 0.0], [2, 147.0, 0.4, 90.0], [4, 76.0, 0.2, 180.0]]}
    out = hs.isle(istek)
    # bağımsız kurulum: bobin 2 → 147 Hz tablosu, öbürleri 76 Hz
    kok, boyut, P = h.izgara(AA[76.0].cam)
    ic = h.tablo_icinde(AA[76.0], P)
    M = AA[76.0].alan(P[ic])
    M[:, :, 1] = AA[147.0].alan(P[ic])[:, :, 1]
    d76, f76, d147, f147 = np.zeros(7), np.zeros(7), np.zeros(7), np.zeros(7)
    d76[[0, 3]], f76[[0, 3]], d147[1], f147[1] = (0.3, 0.2), (0.0, 180.0), 0.4, 90.0
    W = ortak_dalga([(76.0, AA[76.0].td_dalga_faz(d76, f76)), (147.0, AA[147.0].td_dalga_faz(d147, f147))])
    tepe = np.zeros(len(P))
    tepe[ic] = gram_tepe(gram(M), W)
    assert out["durum"] == "tamam" and out["deger"] == h.kodla(tepe, ic)[0]
    assert "#" not in out["kalibrasyon"] and "@" not in out["kalibrasyon"]  # yanıt alanı kalibrasyon kimliği (bugünkü)
    # frekans değişti → başka tablo atamasıyla Gram YENİDEN (bayat değil): taze hesapçıyla aynı sonuç
    for ist in (
        {"bobinler": [[1, 76.0, 0.3, 0.0], [2, 76.0, 0.4, 0.0]]},
        {"bobinler": [[1, 147.0, 0.3, 0.0], [2, 147.0, 0.4, 0.0]]},
    ):
        assert hs.isle(ist)["deger"] == h.Hesapci(model_saglayici=lambda f: AA[f]).isle(ist)["deger"]


def test_KRITIK_FT1_sensor_noktasi_KARMA_frekansta_bobin_KENDI_tablosu(katman):
    from pemf_ai.focus.field import gram, gram_tepe, ortak_dalga
    from pemf_backend.cabin.sensor_pos import nokta_tahmini
    from pemf_backend.field import live_field_calc as h

    AA = _modeller()
    bob = [(1, 76.0, 0.3, 0.0), (3, 147.0, 0.25, 45.0)]
    P = [20.0, -120.0, 10.0]
    v = nokta_tahmini(P, bob, lambda f: AA[f])
    M = AA[76.0].alan(np.asarray([P]))
    M[:, :, 2] = AA[147.0].alan(np.asarray([P]))[:, :, 2]
    d1, d3, z = np.zeros(7), np.zeros(7), np.zeros(7)
    d1[0], d3[2] = 0.3, 0.25
    f3 = z.copy()
    f3[2] = 45.0
    W = ortak_dalga([(76.0, AA[76.0].td_dalga_faz(d1, z)), (147.0, AA[147.0].td_dalga_faz(d3, f3))])
    assert v == pytest.approx(round(float(gram_tepe(gram(M), W)[0]), 4))
    assert h.bobin_modelleri([(9, 147.0, 0.1, 0.0)], AA) == [AA[76.0]] * 7  # bobin numarası dışı → yok sayılır


def test_KRITIK_FT1_tablolar_MODEL_PAKETLERINDE_ve_MANIFESTTE_depoda_YOK():
    """Y282: tablolar git'e GİRMEZ — vet + research model paketi tarifinde ve takipli SHA manifestinde (D3.48 fail-closed)."""
    import importlib.util
    import subprocess

    from pemf_ai.focus import field as alan

    tanim = importlib.util.spec_from_file_location("_ft1_mmz", os.path.join(KOK, "tools", "build", "make_model_zip.py"))
    mmz = importlib.util.module_from_spec(tanim)
    tanim.loader.exec_module(mmz)
    man = json.load(open(os.path.join(KOK, "assets", "models", "ai_models_sha256.json"), encoding="utf-8"))["dosyalar"]
    izli = subprocess.run(
        ["git", "-C", KOK, "ls-files", "*.npz"],
        capture_output=True,
        text=True,
        check=True,
        encoding="utf-8",
        errors="replace",
    ).stdout
    for f in alan.TABLO_FREKANSLARI:
        rel = f"ai_hub/odak/veri/{alan.frekans_tablosu_adi(f)}"
        assert rel in mmz.PROFILLER["vet"] and rel in mmz.PROFILLER["research"], rel
        assert len(man[rel]["sha256"]) == 64 and man[rel]["bayt"] > 1_000_000, rel
        assert alan.frekans_tablosu_adi(f) not in izli, f"{rel} depoda (Y282)"
