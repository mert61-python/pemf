# -*- coding: utf-8 -*-
"""R4-B.6 (2.4.2 R4 mercek B, DÜŞÜK) — tek yönlü kipte petri onay penceresi "Doz (en çok X)" sayısını gösterir.

ÖLÇÜLEN (R4 sondası `test_r4b_odak_seti.py::test_tek_yonlu_petri_tavanlari`): KK1 paketi (tek yönlü eğri) uygulanıp Kontrol'de "Hepsi
Unipolar" seçilince `oneri.petri_tavanlari` modeli `tek=True` OLMADAN istiyordu → çift yönlü model `modelKipUyumsuz` → yutuluyordu →
TÜM PETRİ None + kuyu listesi BOŞ; oysa aynı konumda planlar sürülebiliyordu (C3 1,398 · TÜM 0,613 mT). Pencere kuyu / kip değişince üst
sınırı yazmıyordu; tavan üstü doz ancak "yeniden hesapla"da reddediliyordu (sürüş güvenli — sunucu dozu tavanla yeniden denetler).

SÖZLEŞME: tavan modeli planla AYNI kurala göre seçilir (`_model_ve_tavan`: tek yönlü → `tek=True`) → tek yönlü kipte tavan = o kipin
planının tavanı (TÜM PETRİ + her görülen kuyu). Çift yönlü AYNEN; enjekte edilen model (`model_al_`) AYNEN.
"""

from __future__ import annotations

import json
import os

import pytest

from pemf_testkit import kok

KOK = str(kok())
KAL = os.path.join(KOK, "backend", "server", "tests", "data", "focus_calib_r1d_v13.json")


def _A(bipolar):
    from pemf_ai.focus.field import AlanModeli

    with open(KAL, encoding="utf-8") as f:
        return AlanModeli(json.load(f), bipolar=bipolar)


@pytest.mark.parametrize("ad, bipolar", [("tek", [False] * 7), ("cift", None)])
def test_KRITIK_petri_tavanlari_PLANIN_tavaniyla_AYNI_tek_ve_cift_yonlu(ad, bipolar):
    from pemf_ai.focus import recommend as oneri

    from pemf_testkit.shared.ODK_focus_field_rec import _plaka

    A = _A(bipolar)
    assert A.tek_yonlu is (ad == "tek")
    ku = _plaka()
    tv = oneri.petri_tavanlari(A, ku)
    tum = oneri.oner("TUM_PETRI", A, None, kuyular=ku)
    c3 = oneri.oner("KUYUCUK", A, None, kuyular=ku, hedef_etiket="C3")
    assert tum["engel"] is None and c3["engel"] is None, (tum["engel"], c3["engel"])
    assert tv.get("TUM_PETRI") is not None and len(tv["KUYUCUK"]) == 24, (ad, tv.get("TUM_PETRI"), len(tv["KUYUCUK"]))
    assert tv["TUM_PETRI"] == tum["tavan_mT"] and tv["KUYUCUK"]["C3"] == c3["tavan_mT"], (
        ad,
        tv["TUM_PETRI"],
        tv["KUYUCUK"]["C3"],
    )


def test_KARSIT_enjekte_model_AYNEN_kullanilir():
    from pemf_ai.focus import recommend as oneri

    from pemf_testkit.shared.ODK_focus_field_rec import _plaka

    istenen = []

    def _al(kip, **k):
        istenen.append((kip, k))
        raise FileNotFoundError(kip)

    tv = oneri.petri_tavanlari(_A([False] * 7), _plaka(), model_al_=_al)
    assert tv == {"KUYUCUK": {}} and [k for k, _ in istenen] == ["TUM_PETRI", "KUYUCUK"], (tv, istenen)
    assert all("tek" not in k for _, k in istenen), "enjekte edilen alıcıya argüman EKLENMEZ"
