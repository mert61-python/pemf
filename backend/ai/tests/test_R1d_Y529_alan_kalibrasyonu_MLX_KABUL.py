# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""R1d (istem 120 · Y524 / Y525 / Y529-1, 2.4.2): AI ≈ MLX — ALAN KALİBRASYONU KABUL TESTİ (TA2 V13: 7 bobin kazancı).

KAYNAK: `DENETIM\\ZINCIR\\TA\\TA2\\DUZELTME-TASLAGI.md` (istem 127 TZ1). Ölçümler 09-12 / 15-12 / 03-12 tezgâhları; fikstür
`backend/ai/tests/fikstur/ta2/ta2_olcum.csv` = TA2'nin uydurma + yer-dışarıda değerlendirmesinin kullandığı 297 satır (MLX ≥ 0,1 mT, konumu BELİRSİZ
T1_09 hariç — TA2'de de dışarıda) — konum, sürüş (duty / faz, frekans, kip), MLX, eksen gürültü yarısı h, ısınma çarpanı, uydurma ağırlığı σ.

ÖLÇÜM MODELİ (ürün DEĞİL, karşılaştırma için — TA2 §3): MLX'in "eksen tepe − boştaki merkez" ölçüsü gürültüyle YUKARI kayar →
  MLX ≈ ‖ max_t |B_eksen(t)| + κ · h ‖ × ısı      (B = ÜRÜNÜN alan modeli `AlanModeli` — sevk edilen kalibrasyonla; κ TA2 V13 = 0,8434)
SÖZLEŞME (Y529-1, sahip): yer-dışarıda (bir fiziksel yerin bütün sürüşleri uydurmadan çıkar, o yer tahmin edilir) ≥ 0,1 mT noktalarda
ortanca |MLX ÷ model − 1| ≤ %7,5 VE ±%10 içi ≥ %65 · sevk edilen kazanç = bütün veriye uydurma (yeniden uydurma ≈ 1) · 15-12 FKM 23
sürüşü ortanca ≤ %5. Y524'ün ±%10 EN ÇOK hedefi KARŞILANMIYOR (kalan hata sürüm notunda — bobin alanının biçimi konuma göre sapıyor).
KIRMIZI olmalı: kazanç ESKİ değerlere dönerse (testin içinde ayrıca sınanır)."""

from __future__ import annotations

import copy
import csv
import json
import os

import numpy as np
import pytest

from pemf_testkit import kok

KOK = str(kok())
KAL_YENI = os.path.join(KOK, "backend", "server", "tests", "veri", "odak_kalibrasyon_r1d_v13.json")
FIKSTUR = os.path.join(KOK, "backend", "ai", "tests", "fikstur", "ta2", "ta2_olcum.csv")
N = 7
KAPPA_V13 = 0.8434  # TA2 V13 'kfit' — ölçüm modeli gürültü katsayısı (DUZELTME-TASLAGI §3)
YENI_KIMLIK = "e6b7e5775c1ce306"
YENI_KAZANC = [0.5008, 0.5914, 0.8403, 0.8313, 0.8178, 0.5136, 0.4035]
ESKI_KAZANC = [0.4519, 0.6008, 0.9481, 0.6970, 0.6633, 0.5282, 0.4793]  # 2.4.1 kalibrasyonu (kimlik 5a248f7d6cc34afb)
ORTANCA_AZAMI = 0.075
PAY10_EN_AZ = 0.65


def _kal(kazanc=None) -> dict:
    with open(KAL_YENI, encoding="utf-8") as fh:
        K = json.load(fh)
    if kazanc is not None:
        K = copy.deepcopy(K)
        K["kazanc"] = list(kazanc)
    return K


def _isaretli(duty, faz) -> np.ndarray:
    """Tezgâh kaydındaki (duty, faz°) → ürünün işaretli duty'si: Y280 hizalı fazdan 180° sapan bobin negatif (TA2 `isaretli` ile AYNI)."""
    d = np.asarray(duty, float)
    f = np.asarray(faz, float)
    return d * np.where(np.abs(np.mod(f - (d.max() - d) * 360, 360) - 180) < 90, -1, 1)


def _satirlar() -> list[dict]:
    with open(FIKSTUR, encoding="utf-8") as fh:
        return list(csv.DictReader(fh, delimiter=";"))


class _Veri:
    """Fikstür satırları × ÜRÜN alan modeli: yerel alan M (n, 3, 7) + zaman domeni dalga W (n, 7, Nt) — tahmin tek einsum."""

    def __init__(self, K: dict):
        from pemf_ai.odak.alan import AlanModeli

        S = _satirlar()
        self.S = S
        self.n = len(S)
        self.yer = np.array([s["yer"] for s in S])
        self.grup = np.array([s["grup"] for s in S])
        self.mlx = np.array([float(s["mlx_mT"]) for s in S])
        self.h = np.array([[float(s[f"h_{e}"]) for e in "xyz"] for s in S])
        self.isi = np.array([float(s["isi"]) for s in S])
        self.sig = np.array([float(s["sigma"]) for s in S])
        modeller: dict = {}
        M, W = [], []
        for s in S:
            anahtar = (float(s["f_hz"]), int(s["kip_maskesi"]))
            if anahtar not in modeller:
                bip = [False] * N if anahtar[1] == 0x7F else None
                modeller[anahtar] = AlanModeli(K, f_hz=anahtar[0], bipolar=bip)
            Am = modeller[anahtar]
            P = np.array([[float(s["P_x"]), float(s["P_y"]), float(s["P_z"])]])
            M.append(Am.alan(P)[0])
            sd = _isaretli([float(s[f"duty{c + 1}"]) for c in range(N)], [float(s[f"faz{c + 1}"]) for c in range(N)])
            W.append(Am._td_dalga(sd, True))
        self.M = np.array(M)
        self.W = np.array(W)

    def tahmin(self, g, kappa) -> np.ndarray:
        Bt = np.einsum("nij,njk->nik", self.M * np.asarray(g, float)[None, None, :], self.W)
        return np.linalg.norm(np.abs(Bt).max(axis=2) + kappa * self.h, axis=1) * self.isi

    def uydur(self, ix) -> np.ndarray:
        """TA2 V13 'kfit': kazanç çarpanı g1..g7 + κ, log oran en küçük kareler (σ ağırlıklı), sınır g ∈ [0,3; 3] · κ ∈ [0; 2]."""
        from scipy.optimize import least_squares

        y = np.log(self.mlx[ix])

        def art(x):
            return (y - np.log(np.maximum(self.tahmin(x[:N], x[N])[ix], 1e-6))) / self.sig[ix]

        alt = np.array([0.3] * N + [0.0])
        ust = np.array([3.0] * N + [2.0])
        return least_squares(art, np.ones(N + 1), bounds=(alt, ust), x_scale="jac").x


def _ozet(oran) -> tuple[float, float]:
    e = np.abs(np.asarray(oran) - 1.0)
    return float(np.median(e)), float(np.mean(e <= 0.10))


@pytest.fixture(scope="module")
def D():
    return _Veri(_kal())


def test_KRITIK_Y529_sevk_edilen_kalibrasyon_KIMLIK_ve_V13_KAZANCI():
    from pemf_ai.odak.alan import TEK_YONLU_MASKE, kalibrasyon_kimligi, kalibrasyon_oku, tek_yonlu_egri

    K = _kal()
    assert K["kazanc"] == YENI_KAZANC, "sevk edilen kazanç TA2 V13 değil"
    assert kalibrasyon_kimligi(K) == YENI_KIMLIK, "kalibrasyon kimliği değişti — ODAK modelleri bu kimlikle eğitildi"
    assert kalibrasyon_kimligi(K, TEK_YONLU_MASKE) == "6f461d038f8678a8"
    tek_yonlu_egri(K)  # tek yönlü kip eğrisi (TY1) pakette — yoksa tek yönlü kip `tekYonluEgriYok` ile sürmezdi
    assert len(_satirlar()) == 297


def test_KRITIK_Y529_1_yer_DISARIDA_ortanca_7_5_ve_10_ici_65(D):
    """Yer-dışarıda: her yer (10) uydurmadan çıkarılır (kazanç + κ yeniden uydurulur), o yerin ≥ 0,1 mT sürüşleri tahmin edilir."""
    cv = np.full(D.n, np.nan)
    yerler = sorted(set(D.yer))
    assert len(yerler) == 10, yerler
    for y in yerler:
        x = D.uydur(np.flatnonzero(D.yer != y))
        ix = np.flatnonzero(D.yer == y)
        cv[ix] = D.mlx[ix] / D.tahmin(x[:N], x[N])[ix]
    med, pay = _ozet(cv)
    assert med <= ORTANCA_AZAMI and pay >= PAY10_EN_AZ, f"yer-dışarıda ortanca {med:.4f} · ±%10 içi {pay:.3f}"


def test_KRITIK_Y529_1_sevk_edilen_KAZANC_tum_veri_UYDURMASI_ve_ESKI_kazanc_KIRMIZI(D):
    """Sevk edilen kalibrasyon = bütün veriye uydurma: yeniden uydurmanın kazanç çarpanları ≈ 1 (%1) ve κ ≈ 0,84; bu kalibrasyonla (g = 1)
    ≥ 0,1 mT ortanca ≤ %7,5 · ±%10 içi ≥ %65. Aynı ölçüt ESKİ (2.4.1) kazançla KIRMIZI olmalı (gerileme kapısı)."""
    x = D.uydur(np.arange(D.n))
    assert np.max(np.abs(x[:N] - 1.0)) <= 0.01, (
        f"yeniden uydurma çarpanları {np.round(x[:N], 4)} — sevk edilen kazanç uydurma değil"
    )
    assert abs(x[N] - KAPPA_V13) <= 0.02, x[N]
    med, pay = _ozet(D.mlx / D.tahmin(np.ones(N), KAPPA_V13))
    assert med <= ORTANCA_AZAMI and pay >= PAY10_EN_AZ, (med, pay)
    eski = _Veri(_kal(ESKI_KAZANC))
    med_e, pay_e = _ozet(eski.mlx / eski.tahmin(np.ones(N), KAPPA_V13))
    assert med_e > ORTANCA_AZAMI and pay_e < PAY10_EN_AZ, (
        f"eski kazanç ölçütü geçiyor ({med_e:.4f}, {pay_e:.3f}) — kapı ayırt etmiyor"
    )


def test_KRITIK_Y529_FKM15_23_surus_ortanca_5(D):
    """15-12 FKM (fantom noktaları, doğru yükseklik; FT3 / IK2 / TY3 — dört frekans + tek yönlü): yeni kalibrasyonla ürün alan modeli
    (ölçüm modeli κ + ısınma) 23 sürüşün ortancasını ≤ %5 tahmin eder (TA2 yer-dışarıda %3,7)."""
    ix = np.flatnonzero(D.grup == "FKM15")
    assert len(ix) == 23
    assert {(D.S[i]["f_hz"], D.S[i]["kip_maskesi"]) for i in ix} >= {
        ("100", "96"),
        ("76", "96"),
        ("107", "96"),
        ("147", "96"),
        ("100", "127"),
    }
    med, _pay = _ozet((D.mlx / D.tahmin(np.ones(N), KAPPA_V13))[ix])
    assert med <= 0.05, med
