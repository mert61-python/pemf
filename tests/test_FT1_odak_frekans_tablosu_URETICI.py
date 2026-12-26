# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""FT1 (istem 92 · Y418): `tools/dev/odak_frekans_tablosu.py` — CST kaba dışa aktarımlarından frekans başına alan tablosu (FARK yöntemi).

Sentetik CST dosyaları (küçük düzgün ızgara, ürün tablosundan FARKLI kök + ölçek 0,235 + ters işaret + küresel faz): saf RL (girdapsız)
çözümde fark SIFIR → tablo 100 Hz'le aynı; bilinen girdap farkı eklenince tablo = taban + fark / k_c; akım oranı k_I CST fazından; yazım
belirlenimci; kayıt girdinin SHA'sını + komutu taşır; eksik / bozuk / düzgün olmayan girdi çıkış 2."""

from __future__ import annotations

import hashlib
import json
import os
import sys

import numpy as np
import pytest

KOK = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, KOK)

from tools.dev import odak_frekans_tablosu as ft  # noqa: E402

TKOK = np.array([-40.0, -40.0, -40.0])  # ürün tablosu ızgarası (10 mm, 9 × 9 × 9)
CKOK = np.array([-23.0, -27.0, -21.0])  # CST kaba ızgara (10 mm, 5 × 6 × 5) — kökler ÇAKIŞMAZ
KC = 0.235


def _alan(P, c):
    """Bobin c'nin düzgün, sıfırdan uzak alanı (mT, ürün birimi) — CST ekseninde (n, 3)."""
    x, y, z = P[:, 0] / 100, P[:, 1] / 100, P[:, 2] / 100
    return np.stack([1.0 + 0.1 * c + 0.3 * x, 0.5 - 0.2 * y + 0.05 * c, 0.8 + 0.25 * z - 0.1 * x * y], axis=1)


def _girdap(P, c):
    return 0.02 * np.stack([np.ones(len(P)), P[:, 0] / 100, -P[:, 1] / 100], axis=1) * (1 + c)


def _taban(yol):
    n = 9
    ii = np.stack(np.meshgrid(np.arange(n), np.arange(n), np.arange(n), indexing="ij"), -1).reshape(-1, 3)
    P = TKOK + ii * 10.0
    B = np.stack([_alan(P, c).reshape(n, n, n, 3) for c in range(7)], -1).astype(np.float16)
    np.savez(
        yol,
        B=B,
        x0=TKOK[0],
        y0=TKOK[1],
        z0=TKOK[2],
        adim_mm=10.0,
        kimlik=np.array("taban0000000000a"),
        eylul_ref_yon_cst=np.ones((7, 3)),
        kaynak=np.array("sentetik"),
    )
    return P


def _cst_yaz(yol, P, b):
    with open(yol, "w", encoding="ascii") as fh:
        fh.write("x y z BxRe BxIm ByRe ByIm BzRe BzIm\n----\n")
        for p, v in zip(P, b):
            fh.write(
                " ".join(f"{t:.9e}" for t in (*p, v[0].real, v[0].imag, v[1].real, v[1].imag, v[2].real, v[2].imag))
                + "\n"
            )


def _cst_noktalari():
    ii = np.stack(np.meshgrid(np.arange(5), np.arange(6), np.arange(5), indexing="ij"), -1).reshape(-1, 3)
    return CKOK + ii * 10.0


def _cst_kur(dizin, frekanslar=(76, 107), girdap=False, faz100=-46.4):
    """CST bobini saf RL: tan φ_f = (f/100) tan φ_100; B = I_f × alan × e^{iφ} (T, 10 V uyarımı → ürün ölçeğinin 1/k_c'si değil k_c'si)."""
    P = _cst_noktalari()
    t100 = np.tan(np.radians(faz100))
    for c, ad in enumerate(ft.BOBINLER):
        for f in (100, *frekanslar):
            phi = np.arctan(f / 100 * t100)
            kI = np.cos(phi) / np.cos(np.arctan(t100))
            gercel = _alan(P, c) + (_girdap(P, c) * (f - 100) / 100 if girdap else 0.0)
            isaret = -1.0 if c % 2 else 1.0  # bobin başına işaret ürünün tersi olabilir
            b = isaret * KC * kI * gercel * 1e-3 * np.exp(1j * phi)
            _cst_yaz(os.path.join(dizin, f"{ad}_B_f{f}_kaba.txt"), P, b)
    return P


@pytest.fixture
def kur(tmp_path):
    taban = str(tmp_path / "alan_tablosu.npz")
    _taban(taban)
    cst = tmp_path / "cst"
    cst.mkdir()
    return taban, str(cst), tmp_path


def test_KRITIK_FT1_saf_RL_GIRDAPSIZ_tablo_100_Hz_ile_AYNI_akim_orani_fazdan(kur):
    taban, cst, _ = kur
    _cst_kur(cst)
    d, oz = ft.tablo_uret(cst, taban, 76)
    T = np.load(taban)["B"].astype(np.float32)
    assert np.allclose(d["B"].astype(np.float32), T, atol=2e-3)
    b0 = oz["bobin"][0]
    beklenen = np.cos(np.arctan(0.76 * np.tan(np.radians(-46.4)))) / np.cos(np.radians(-46.4))
    assert b0["k_I"] == pytest.approx(beklenen, rel=1e-4) and b0["k_c"] == pytest.approx(KC, rel=1e-3)
    assert [b["isaret_100"] for b in oz["bobin"]] == [1, -1, 1, -1, 1, -1, 1] and all(
        b["isaret_f"] == 1 for b in oz["bobin"]
    )
    assert (
        oz["taban_kimlik"] == "taban0000000000a"
        and float(d["f_hz"]) == 76.0
        and str(d["taban_kimlik"]) == "taban0000000000a"
    )


def test_KRITIK_FT1_GIRDAP_farki_tabana_EKLENIR_kapsam_icinde_birebir(kur):
    taban, cst, _ = kur
    P = _cst_kur(cst, frekanslar=(147,), girdap=True)
    d, oz = ft.tablo_uret(cst, taban, 147)
    T = np.load(taban)["B"].astype(np.float32)
    # kapsam içi bir ürün düğümü (CST ızgarasının içinde): fark = girdap (ürün birimi, akım başına) — doğrusal alan → üç doğrusal birebir
    i, j, k = 5, 4, 5  # (10, 0, 10) mm
    Pn = TKOK + np.array([i, j, k]) * 10.0
    assert np.all(Pn >= P.min(0)) and np.all(Pn <= P.max(0))
    for c in range(7):
        beklenen = _girdap(Pn[None], c)[0] * 0.47
        assert np.allclose(d["B"][i, j, k, :, c].astype(np.float32) - T[i, j, k, :, c], beklenen, atol=2e-3), c
    # kapsam dışı düğüm kenara kırpılır (sıfır DEĞİL, sınırlı)
    assert 0 < oz["kapsam_disi_dugum_orani"] < 1
    assert all(b["fark_yuzde_guclu"][0] > 0 for b in oz["bobin"])


def test_KRITIK_FT1_YAZIM_belirlenimci_ve_KAYIT_girdi_SHA_komut(kur):
    taban, cst, tmp = kur
    _cst_kur(cst, frekanslar=(107,))
    cikti = str(tmp / "out")
    arg = ["--cst", cst, "--taban", taban, "--cikti", cikti, "--frekanslar", "107"]
    assert ft.main(arg) == 0
    yol = os.path.join(cikti, "alan_tablosu_f107.npz")
    ilk = open(yol, "rb").read()
    assert ft.main(arg) == 0 and open(yol, "rb").read() == ilk  # aynı komut → aynı bayt
    z = np.load(yol)
    u = json.loads(str(z["uretim"]))
    girdi = os.path.join(cst, "coil1_B_f107_kaba.txt")
    assert u["girdiler"]["coil1_B_f107_kaba.txt"] == hashlib.sha256(open(girdi, "rb").read()).hexdigest()
    assert len(u["girdiler"]) == 14 and u["komut"].startswith("python tools/dev/odak_frekans_tablosu.py --cst")
    assert u["taban_sha256"] == hashlib.sha256(open(taban, "rb").read()).hexdigest() and len(u["arac_sha256"]) == 64
    assert str(z["kimlik"]) == u["kimlik"] and len(u["kimlik"]) == 16 and z["B"].dtype == np.float16


def test_FT1_ara_GIRDI_hatalari_cikis_2(kur, capsys):
    taban, cst, tmp = kur
    cikti = str(tmp / "out")
    assert ft.main(["--cst", cst, "--taban", taban, "--cikti", cikti, "--frekanslar", "76"]) == 2  # dosya yok
    assert "dışa aktarımı yok" in capsys.readouterr().err
    _cst_kur(cst)
    assert ft.main(["--cst", cst, "--taban", taban, "--cikti", cikti, "--frekanslar", "100"]) == 2
    assert "taban tablodur" in capsys.readouterr().err


def test_FT1_bozuk_girdiler_GirdiHatasi(kur, tmp_path):
    taban, cst, _ = kur
    yol = tmp_path / "s.txt"
    yol.write_text("a\nb\n1 2 3 4\n", encoding="ascii")
    with pytest.raises(ft.GirdiHatasi, match="9 sütun"):
        ft.cst_oku(str(yol))
    with pytest.raises(ft.GirdiHatasi, match="en az 2"):
        ft.izgara(np.zeros((3, 3)), np.zeros((3, 3)))
    P = np.array([[0, 0, 0], [10, 0, 0], [0, 10, 0], [0, 0, 10]], float)
    with pytest.raises(ft.GirdiHatasi, match="düzgün değil"):
        ft.izgara(P, np.zeros((4, 3)))
    # frekans ızgarası 100 Hz'den farklı
    _cst_kur(cst)
    P2 = _cst_noktalari() + 1.0
    _cst_yaz(os.path.join(cst, "coil1_B_f76_kaba.txt"), P2, np.ones((len(P2), 3), complex))
    with pytest.raises(ft.GirdiHatasi, match="aynı değil"):
        ft.tablo_uret(cst, taban, 76)


def test_FT1_CST_izgarasi_urun_tablosuyla_ORTUSMUYOR(kur):
    taban, cst, _ = kur
    P = _cst_noktalari() + 1000.0  # ürün tablosunun tamamen dışında
    for ad in ft.BOBINLER:
        for f in (100, 76):
            _cst_yaz(os.path.join(cst, f"{ad}_B_f{f}_kaba.txt"), P, np.ones((len(P), 3), complex) * 1e-3)
    with pytest.raises(ft.GirdiHatasi, match="örtüşmüyor"):
        ft.tablo_uret(cst, taban, 76)


def test_FT1_tablo_adi_ve_varsayilan_frekanslar():
    assert ft.tablo_adi(76) == "alan_tablosu_f76.npz" and ft.tablo_adi(147.0) == "alan_tablosu_f147.npz"
    assert ft.VARSAYILAN_FREKANSLAR == (76, 107, 147) and len(ft.BOBINLER) == 7
