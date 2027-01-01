# -*- coding: utf-8 -*-
"""Aynı uca hem itme hem elle koşu düşünce gerekli işlerin adı ve durumu kaybolmaz (Y877 · istem 162-P madde 2).

İtme hızlı kümeyi, elle `kip=tam` bütün süiti koşar; ikisi de aynı commit'e AYNI iş adlarıyla sonuç yazar. Dal koruması ada bakar
(`ci_contract.json` → `gerekli_isler`), yayın kapısı ayrıca kipe (`ci_state.py`). Koşuların birbirini iptal etmediği:
`test_CT2c_ci_quick_set_mode.py` → `test_KRITIK_itme_ve_elle_kosu_birbirini_iptal_etmez`.
"""

from __future__ import annotations

import ci_state
import pytest
import yaml

from pemf_testkit import kok
from pemf_testkit.shared.fake_github import kosu

W = kok() / ".github" / "workflows"
SOZ = ci_state.sozlesme_oku()
GEREKLI = {g["ad"] for g in SOZ["gerekli_isler"]}
KOSULLU = {g["ad"] for g in SOZ["kosulluysa_gerekli"]}
ITME_ISLERI = sorted(GEREKLI | KOSULLU)
TESTS_YML = sorted(ci_state.tam_kip_isleri(SOZ))  # elle `gh workflow run tests.yml` yalnız bunları yazar


def _degerlendir(*kosular):
    """`kosular`: `fake_github.kosu` çıktıları; eser işaretleri ürünün kendi işleviyle eklenir."""
    eserler = {no: ad for _, e in kosular for no, ad in e.items()}
    kayitlar = [k for liste, _ in kosular for k in liste]
    for k in kayitlar:
        k["eserler"] = eserler[ci_state.kosu_kimligi(k)]
    return ci_state.degerlendir(SOZ, kayitlar, {"conclusion": "success"})


def _hepsi(durum: dict, adlar=TESTS_YML) -> dict:
    return {ad: durum for ad in adlar}


@pytest.mark.parametrize("itme_no,elle_no", [(1, 2), (2, 1)], ids=["once-itme", "once-elle"])
@pytest.mark.parametrize("itme_tam", [True, False], ids=["itme-tam", "itme-hizli"])
def test_KRITIK_iki_yesil_kosuda_her_gerekli_is_bir_kez_ve_YESIL(itme_no, elle_no, itme_tam):
    itme, elle = kosu(SOZ, itme_no, tam=itme_tam), kosu(SOZ, elle_no, yalniz=TESTS_YML)
    dur, _, yesil = _degerlendir(itme, elle)
    assert not dur and sorted(yesil) == ITME_ISLERI, (dur, yesil)


@pytest.mark.parametrize(
    "son,kelime",
    [
        ({"conclusion": "failure"}, "YEŞİL DEĞİL"),
        ({"conclusion": "cancelled"}, "YEŞİL DEĞİL"),
        ({"status": "in_progress", "conclusion": None}, "SÜRÜYOR"),
    ],
    ids=["kirmizi", "iptal", "suruyor"],
)
def test_KRITIK_sonraki_kosunun_durumu_onceki_yesille_ORTULMEZ(son, kelime):
    dur, _, _ = _degerlendir(kosu(SOZ, 1), kosu(SOZ, 2, yalniz=TESTS_YML, isler=_hepsi(son)))
    assert {ad for ad in TESTS_YML if any(f"'{ad}'" in d and kelime in d for d in dur)} == set(TESTS_YML), dur


@pytest.mark.parametrize("onceki", ["failure", "cancelled"])
def test_KRITIK_yeniden_kosup_yesil_biten_is_onceki_kirmiziya_takilmaz(onceki):
    """Ör. `frontend.yml`: uçta elle başlatılan koşu aynı dalın süren itme koşusunu iptal eder; sonuç elle koşununkidir."""
    itme = kosu(SOZ, 1, isler=_hepsi({"conclusion": onceki}, ITME_ISLERI))
    dur, _, yesil = _degerlendir(itme, kosu(SOZ, 2))
    assert not dur and sorted(yesil) == ITME_ISLERI, dur


def test_KRITIK_hizli_itme_yesili_kirmizi_TAM_kosuyu_ortmez():
    """Hızlı koşu sonradan (büyük numarayla) bitse de tam koşunun kırmızısı görünür."""
    dur, _, _ = _degerlendir(
        kosu(SOZ, 2, tam=False), kosu(SOZ, 1, yalniz=TESTS_YML, isler=_hepsi({"conclusion": "failure"}))
    )
    assert all(any(f"'{ad}' = failure" in d for d in dur) for ad in TESTS_YML), dur


def _isler() -> dict[str, tuple[str, dict, dict]]:
    """GitHub'ın yazdığı iş adı → (dosya, tetikleyiciler, iş)."""
    sonuc = {}
    for dosya in sorted({*(g["dosya"] for g in SOZ["kosulluysa_gerekli"]), "tests.yml", "lint.yml", "security.yml"}):
        # sağlam: kaynak-metni — iş akışı yalnız GitHub'da koşar; burada ayrıştırılmış yapısı okunur
        d = yaml.safe_load((W / dosya).read_text(encoding="utf-8"))
        for kimlik, i in d["jobs"].items():
            for os_ in (i.get("strategy") or {}).get("matrix", {}).get("os", [""]):
                ad = i.get("name", kimlik).replace("${{ matrix.os }}", os_)
                sonuc[ad] = (dosya, d.get("on", d.get(True)), i)
    return sonuc


@pytest.mark.parametrize("ad", ITME_ISLERI)
def test_KRITIK_gerekli_isin_adi_ve_kosmasi_olaya_BAGLI_DEGIL(ad):
    """İtmede ve elle koşuda aynı ad yazılır; `if` ile atlanan iş GitHub'da «skipped» olur ve dal korumasında yeşil sayılırdı."""
    isler = _isler()
    assert ad in isler, f"sözleşmedeki iş hiçbir iş akışında yok: {sorted(isler)}"
    _, olaylar, i = isler[ad]
    assert {"push", "workflow_dispatch"} <= set(olaylar)
    assert i.get("if", "always()") == "always()", i.get("if")
