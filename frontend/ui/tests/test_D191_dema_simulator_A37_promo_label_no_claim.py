# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""D1.91 · B-7.29 · B-7.30 · A-37 → Y812 (sahip, 2026-12-30) — Simülasyon sekmesindeki DEMA Studio dayanaksız iddia taşımaz.

Y812 ile sekmenin içi hocanın PEMF / DEMA Studio'su oldu; A-37'nin etiketi yeni cümleye döndü: «Hesaplanmış değerlerdir, cihaz ölçümü
değildir. Seans ayarı önermez.» (iki dilde). "ISO 13485" ve "tek DEMA" yasağı AYNEN; V/m göstergesi yasak, hesaplanan mV/m serbest;
bağsız "Canlı" rozeti yasak, «Canlı seans» görünümünün adı serbest. Studio'nun dışa açılan ileti / kod katkısı bağlantıları da yasak.
Simülatör dizini CANLI — SİLİNMEZ.

ÖLÇÜLEN KUSUR (07 §B-7.29/B-7.30; 1.9.50'de VAR): başlık "EU ISO 13485 Tıbbi Cihazlar yönetmeliğine uyumlu tek DEMA terapi
cihazıdır", "Canlı" rozetli V/m ölçer; ürün menüsünden erişilen ekran "canlı olarak izleyebilirsiniz" diyordu. Sevk edilen
`dist` depoda TAKİPSİZ: kaynak düzelse de bayat dist iddiaları pakete taşır (ölçüldü: guii'deki dist 4 iddia + etiket yok).

Kapı: (1) kaynak ortak ölçütle (`tools.build.dema_claim_check`) temiz; (2) spec'in GERÇEK `sim_dir` bloğu AST'den çıkarılıp
bayat ve temiz bir dist'le KOŞTURULUR — bayatta derleme DURUR, temizde gömülür (yorum/metin pini değil, davranış);
(3) `PEMF_DEMA_DIST_ZORUNLU=1` ise gerçek dist de denetlenir (yoksa KIRMIZI; temiz klonda/CI'da dist yok → atlanır).
"""

from __future__ import annotations

import ast
import json
import os
from pathlib import Path

import pytest

from pemf_testkit import kok

_KOK = kok()
_DEMA = _KOK / "frontend" / "dema-simulator"

from tools.build.dema_claim_check import ZORUNLU_ETIKET, ZORUNLU_ETIKET_EN, denetle  # noqa: E402

_BAYAT_JS = (
    'h1("EU ISO 13485 Tıbbi Cihazlar yönetmeliğine uyumlu tek DEMA terapi cihazıdır.");span("V/m");span("Canlı");'
)


def test_KRITIK_simulator_kaynagi_Y812_ile_UYUMLU():
    assert _DEMA.is_dir(), "simulator dizini SILINMEMELI (A-37)"
    # Uyarlamanın bütün kaynağı + iki dilin kataloğu. Hocanın dosyaları (`upstream/`) yamadan ÖNCE dış bağlantı taşır; yamalanmış hâli
    # derlemenin çıktısıdır: `tests/build.test.ts` + aşağıdaki gerçek dist denetimi.
    sorunlar = denetle(_DEMA / "src")
    assert sorunlar == [], f"simulator kaynagi Y812 ile celisiyor: {sorunlar}"
    for dil, etiket in (("tr", ZORUNLU_ETIKET), ("en", ZORUNLU_ETIKET_EN)):
        katalog = json.loads((_DEMA / "src" / "i18n" / f"{dil}.json").read_text(encoding="utf-8"))
        assert katalog["notice"] == etiket, f"{dil}: her görünümde duran cümle değişmiş"


def test_KARSIT_olcut_bayat_iddialari_YAKALAR(tmp_path):
    (tmp_path / "index.js").write_text(_BAYAT_JS, encoding="utf-8")
    sorunlar = denetle(tmp_path)
    assert len(sorunlar) == 6, sorunlar  # 4 iddia + iki dilde etiket yok


@pytest.mark.parametrize(
    ("metin", "beklenen"),
    [
        ('"|E| 12,4 mV/m"', 0),
        ('"0,012 V/m"', 1),
        ('"3 kV/m"', 1),
        ('"Canlı seans"', 0),
        ('"Canlı: bobinlerin şu anki ayarı."', 0),
        ('"Canlı"', 1),
        ('"Canlı ölçüm"', 1),
        ('"https://wa.me/90555"', 1),
        ('"https://github.com/x/y/issues"', 1),
        ('"https://x.github.io/oyun"', 1),
        ('"https://doi.org/10.26275/mwdy-ycay"', 0),
        ('"iso 13485"', 1),
        ('"tek DEMA"', 1),
    ],
)
def test_KRITIK_Y812_yeni_anlam_serbest_eski_iddia_yasak(tmp_path, metin, beklenen):
    (tmp_path / "a.js").write_text(f'n("{ZORUNLU_ETIKET}", "{ZORUNLU_ETIKET_EN}", {metin})', encoding="utf-8")
    assert len(denetle(tmp_path)) == beklenen, denetle(tmp_path)


@pytest.mark.parametrize("kalan", [ZORUNLU_ETIKET, ZORUNLU_ETIKET_EN])
def test_KRITIK_Y812_cumle_IKI_dilde_zorunlu(tmp_path, kalan):
    (tmp_path / "a.js").write_text(f'n("{kalan}")', encoding="utf-8")
    assert len(denetle(tmp_path)) == 1, denetle(tmp_path)


def _spec_sim_blogu() -> ast.Module:
    agac = ast.parse((_KOK / "tools" / "build" / "PEMF_Backend_onedir.spec").read_text(encoding="utf-8"))
    bloklar = [
        d
        for d in agac.body
        if isinstance(d, ast.If) and "sim_dir" in ast.unparse(d.test) and "exists" in ast.unparse(d.test)
    ]
    assert len(bloklar) == 1, "spec'te `if os.path.exists(sim_dir):` blogu bulunamadi"
    return ast.Module(body=bloklar, type_ignores=[])


def _spec_kos(sim_dir: Path) -> list:
    from tools.build import package_contract as _ps  # C0: blok hedefi tek tablodan okur (`_ps.PY.DEMA_DIST`)

    ns = {"os": os, "sim_dir": str(sim_dir), "datas": [], "_ps": _ps}
    exec(compile(_spec_sim_blogu(), "PEMF_Backend_onedir.spec", "exec"), ns)  # noqa: S102 — spec'in GERÇEK blogu
    return ns["datas"]


def test_KRITIK_derleme_BAYAT_disti_GOMMEZ_ve_DURUR(tmp_path):
    bayat = tmp_path / "dist"
    (bayat / "assets").mkdir(parents=True)
    (bayat / "assets" / "index-eski.js").write_text(_BAYAT_JS, encoding="utf-8")
    (bayat / "index.html").write_text("<title>My Google AI Studio App</title>", encoding="utf-8")
    with pytest.raises(SystemExit) as hata:
        _spec_kos(bayat)
    assert "ISO 13485" in str(hata.value)


def test_KARSIT_derleme_TEMIZ_disti_gomer(tmp_path):
    temiz = tmp_path / "dist"
    temiz.mkdir()
    (temiz / "index.html").write_text(
        f"<title>PEMF / DEMA Studio</title><p>{ZORUNLU_ETIKET}</p><p>{ZORUNLU_ETIKET_EN}</p>", encoding="utf-8"
    )
    datas = _spec_kos(temiz)
    assert datas and datas[0][0] == str(temiz), datas


@pytest.mark.skipif(
    os.environ.get("PEMF_DEMA_DIST_ZORUNLU") != "1", reason="dist depoda takipsiz; derleme makinesinde zorunlu"
)
def test_ZORUNLU_gercek_dist_A37_ile_UYUMLU():
    dist = _DEMA / "dist"
    assert dist.is_dir(), "PEMF_DEMA_DIST_ZORUNLU=1 ama dist yok"
    assert denetle(dist) == [], denetle(dist)
