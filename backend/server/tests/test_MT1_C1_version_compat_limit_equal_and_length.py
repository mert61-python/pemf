# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""MT1 (istem 67 · Y326) C1 — `update/version_compat` mutasyon testinde HAYATTA KALAN gerçek test açıkları.

🔴 ÖLÇÜLEN (28-11, cosmic-ray 8.9.0, `DENETIM\\araclar\\mutasyon`): 94 mutanttan 14'ü hayatta kaldı. Gerçek açık olan üç sınıf:
  1. ÜST SINIR EŞİTLİĞİ — `_karsilastir`'ın `(a > b) - (a < b)` → `(a >= b) - …`, `_aralikta`'nın `> 0` → `>= 0` / `> -1` ve
     dolgunun `n - len(a)` → `n + len(a)` mutantları YAŞADI: hiçbir test sürümü tam ÜST sınıra eşit vermiyordu (alt sınır eşitliği
     `test_KRITIK_uyum_karari` "alt sınır DAHİL" ile vardı). Üst sınır dışlanırsa `firmwareMax: "2.4"` kuralında 2.4 kartı uyumsuz
     sayılır → plan kartı YAZAR (Y322: kart yalnız uyumsuzsa yazılır) ya da istemciyi geri alır.
  2. FARKLI UZUNLUKTA EŞİTLİK — dolgu sıfırının (0,) → (1,) / (-1,) mutantları YAŞADI: "2.3" ile "2.3.0" hiç karşılaştırılmıyordu.
     Dolgu 1 olursa "2.3" kartı `firmwareMax: "2.3.0"` kuralının DIŞINA düşer.
  3. ÜÇ PARÇA KIRPMASI — `parcalar[:3]` → `[:4]` YAŞADI: dört parçalı sürüm hiç verilmiyordu. `update_manager._vtuple` da ilk üç
     parçayı alır; ikisi ayrışırsa güncelleme yolu ile uyum kararı aynı sürümü farklı görür (`test_semantik_update_manager_ILE_AYNI`).
Eşdeğer (E) olanlar `DENETIM\\araclar\\mutasyon\\esdeger.json`'da gerekçeli (tip ek açıklamaları `from __future__ import annotations`
ile değerlendirilmez · `*` → `/` geçerli çağrıyı değiştirmez · `frozen` — ürün `Plan`'ı yalnız okur).
"""

from __future__ import annotations

import pytest
from pemf_backend.update.version_compat import (
    CLIENT_GERI_AL,
    EYLEM_YOK,
    FIRMWARE_GUNCELLE,
    _aralikta,
    _karsilastir,
    plan_yap,
    surum_demeti,
    uyumlu_mu,
)

#: Üst sınırlı kural: 1.9.50–1.9.60 istemci YALNIZ 2.3–2.4 kart ile.
UST_SINIRLI = [{"clientMin": "1.9.50", "clientMax": "1.9.60", "firmwareMin": "2.3", "firmwareMax": "2.4"}]


def test_MT1_C1_karsilastir_ESIT_surumde_SIFIR_doner():
    assert _karsilastir((2, 3, 1), (2, 3, 1)) == 0
    assert _karsilastir((1, 9, 53), (1, 9, 53)) == 0


def test_MT1_C1_karsilastir_FARKLI_UZUNLUKTA_esitlik_sifir_dolgusuyla():
    # "2.3" ≡ "2.3.0" — dolgu yalnız SIFIR olabilir (iki yön de)
    assert _karsilastir((2, 3), (2, 3, 0)) == 0
    assert _karsilastir((2, 3, 0), (2, 3)) == 0
    assert _karsilastir((2, 3), (2, 3, 1)) == -1
    assert _karsilastir((2, 3, 1), (2, 3)) == 1


@pytest.mark.parametrize(
    "surum,alt,ust,beklenen",
    [
        ("2.4", "2.3", "2.4", True),  # üst sınır DAHİL
        ("2.4.0", "2.3", "2.4", True),  # üst sınır DAHİL, farklı uzunluk
        ("2.4", "2.3", "2.4.0", True),
        ("2.3", "2.3.0", "2.3.0", True),  # tek noktalı aralık, farklı uzunluk
        ("2.4.1", "2.3", "2.4", False),  # üst sınırın HEMEN üstü
        ("2.2.9", "2.3", "2.4", False),
    ],
)
def test_MT1_C1_aralikta_UST_SINIR_dahil_ve_uzunluktan_bagimsiz(surum, alt, ust, beklenen):
    assert _aralikta(surum, alt, ust) is beklenen


def test_MT1_C1_uyum_karari_UST_SINIRDA_uyumlu_ve_plan_KARTA_DOKUNMAZ():
    """Kart tam üst sınırda (2.4) ve istemci tam üst sınırda (1.9.60) → UYUMLU → hiçbir eylem (kart yazılmaz, istemci geri alınmaz)."""
    uyum, _ = uyumlu_mu("1.9.60", "2.4", UST_SINIRLI)
    assert uyum is True
    plan = plan_yap("1.9.60", "2.4", UST_SINIRLI, yeni_firmware="2.3", onceki_client="1.9.50")
    assert plan.eylem == EYLEM_YOK
    assert plan.eylem not in (FIRMWARE_GUNCELLE, CLIENT_GERI_AL)
    # üst sınırın HEMEN üstü gerçekten uyumsuz (eşitlik kolunun karşıtı)
    assert uyumlu_mu("1.9.61", "2.4", UST_SINIRLI)[0] is False
    assert uyumlu_mu("1.9.60", "2.4.1", UST_SINIRLI)[0] is False


def test_MT1_C1_surum_demeti_YALNIZ_ILK_UC_parca_update_manager_ILE_AYNI():
    from pemf_backend.update.update_manager import _vtuple

    for s in ("1.9.51.7", "2.3.1.0", "v2.4.0.9-rc"):
        assert len(surum_demeti(s)) == 3
        assert surum_demeti(s) == _vtuple(s), f"{s!r}: {surum_demeti(s)} != {_vtuple(s)}"
    # dört parçalı istemci, üç parçalı üst sınıra EŞİT sayılır (dördüncü parça kararı değiştirmez)
    assert uyumlu_mu("1.9.60.5", "2.4", UST_SINIRLI)[0] is True
