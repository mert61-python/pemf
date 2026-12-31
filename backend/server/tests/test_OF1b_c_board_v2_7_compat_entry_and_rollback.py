# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""OF1b c (istem 64) · Y322 · Y843 — kart yazılımı DDS v2.7'nin uyum varlığı (`assets/release/firmware_uyum.json`) ve geri dönüş kuralı
(`fw_rollback_v2.6.json`).

Ölçülen: (1) önerilen sürüm kaynakla (main.c banner'ı) EŞİT — eşit değilse yazılan kart hedefi söylemez (H-1.1); zorunlu kural YÜKSELMEDİ
(kart 2.5+ AYNEN) · (2) GERÇEK kart tutarlılık kapısı ikisini de geçirir, kural 2.7'ye yükseltilmiş hâli de; geri dönüş kuralı 2.7'ye
yükseltilirse DURUR · (3) ürünün okuma yolu: 2.4 zorunlu yazılır, 2.5 / 2.6 önerilene yenilenir, 2.7'ye dokunulmaz; geri dönüş kuralıyla
2.7 kart 2.6'ya yazılır ve kural paketteki öneriyi EZER (revizyon büyük).
"""

from __future__ import annotations

import copy
import json
import re
from pathlib import Path

import pytest

from pemf_testkit import kok
from pemf_testkit.shared.OF1f_board_consistency_gate_Y322 import (  # noqa: F401 — fikstürler
    _kos,
    _stlink_listesi_DOGRULANMAMIS,
    paket,
)

KOK = kok()
CANLI = KOK / "assets" / "release" / "firmware_uyum.json"
GERI = KOK / "assets" / "release" / "fw_rollback_v2.6.json"
PIN = "https://github.com/mert61-python/pemf-update/releases/download/firmware-uyum/"


def _oku(p: Path) -> dict:
    return json.loads(p.read_text(encoding="utf-8"))


def test_KRITIK_onerilen_surum_KAYNAKLA_esit_zorunlu_kural_YUKSELMEDI_geri_donus_kurali_EZER():
    from pemf_testkit.shared.firmware_version_banner_compat_asset_D1120 import KAYNAK_SURUM

    c, g = _oku(CANLI), _oku(GERI)
    fw, onceki = c["firmware"]["stm32"], c["firmware"]["stm32"]["previousStable"]
    assert c["onerilen"] == fw["version"] == KAYNAK_SURUM, "önerilen ≠ kaynaktaki banner sürümü (H-1.1)"
    assert c["uyumluluk"] == [{"clientMin": "1.9.51", "clientMax": "", "firmwareMin": "2.5", "firmwareMax": ""}], (
        "zorunlu kural değişti: v2.5 / v2.6 kartlı klinikler durur (Y843: yalnız önerilir)"
    )
    for girdi in (fw, onceki):
        assert girdi["url"] == f"{PIN}pemf-stm32-DDS-v{girdi['version']}.bin"
        assert re.fullmatch(r"[0-9a-f]{64}", girdi["sha256"]) and girdi["size"] > 0
        assert girdi["yakmaAdresi"] == "0x08000000"
    assert g["firmware"]["stm32"] == onceki, (
        "geri dönüş kuralının imajı pakettekiyle aynı değil (internetten indirilmek zorunda)"
    )
    assert g["revizyon"] > c["revizyon"] > 0 and (g["onerilen"], g["geri"]) == ("2.6", True) and "geri" not in c
    assert g["uyumluluk"] == [{**c["uyumluluk"][0], "firmwareMax": "2.6"}]


def _yukselt(kaynak: Path, hedef: Path, kural: str) -> Path:
    v = copy.deepcopy(_oku(kaynak))
    v.pop("geri", None)
    for k in v["uyumluluk"]:
        k["firmwareMin"], k["firmwareMax"] = kural, ""
    hedef.write_text(json.dumps(v), encoding="utf-8")
    return hedef


def test_KRITIK_kapi_IKISINI_de_GECIRIR_kural_yukseltilmis_halini_de_geri_donus_2_7_kuralla_DURUR(paket):  # noqa: F811
    for uyum in (CANLI, GERI):
        rc, bulgu, bilgi = _kos(paket, uyum=uyum)
        assert rc == 0, bulgu
        assert any("kart ≥ 2.5" in b for b in bilgi), bilgi
    rc, bulgu, bilgi = _kos(paket, uyum=_yukselt(CANLI, paket / "canli_27.json", "2.7"))
    assert rc == 0 and any("kart ≥ 2.7" in b for b in bilgi), (bulgu, bilgi)
    rc, bulgu, _ = _kos(paket, uyum=_yukselt(GERI, paket / "geri_27.json", "2.7"))
    assert rc == 1 and any("GERİ ALIR" in b for b in bulgu), bulgu


@pytest.mark.parametrize(
    ("varlik", "kart", "eylem", "hedef"),
    [
        (CANLI, "2.4", "firmware_guncelle", "2.7"),
        (CANLI, "2.5", "firmware_onerilen", "2.7"),
        (CANLI, "2.6", "firmware_onerilen", "2.7"),
        (CANLI, "2.7", "yok", ""),
        (GERI, "2.4", "firmware_guncelle", "2.6"),
        (GERI, "2.5", "firmware_onerilen", "2.6"),
        (GERI, "2.6", "yok", ""),
        (GERI, "2.7", "firmware_onerilen", "2.6"),
    ],
    ids=lambda x: x.stem if isinstance(x, Path) else x,
)
def test_KRITIK_urun_okuma_yolu(varlik, kart, eylem, hedef):
    from pemf_backend.update import firmware_manager as fm
    from pemf_backend.update import version_compat as su

    t = _oku(varlik)
    girdi = fm._stm32_girdisi(t)
    kurallar, onerilen = fm._kurallar(t), t["onerilen"]
    # 2.4.4 ve öncesi `onerilen` / `geri` okumaz: ileri kuralda uyumlu karta dokunmaz, geri kuralda üst sınırla ZORUNLU döner
    eski = su.plan_yap("2.4.4", kart, kurallar, yeni_firmware=girdi["version"])
    dokunmaz = eylem == "firmware_onerilen" and (varlik, kart) != (GERI, "2.7")
    beklenen = "yok" if dokunmaz else eylem.replace("onerilen", "guncelle")
    assert eski.eylem == beklenen, eski
    geri = t.get("geri") is True and su.geri_cagrildi_mi("2.4.5", kart, onerilen, kurallar)
    kurallar = su.ust_sinirsiz(kurallar) if geri else kurallar
    plan = su.plan_yap("2.4.5", kart, kurallar, yeni_firmware=girdi["version"], onerilen=onerilen, geri=geri)
    assert (plan.eylem, plan.hedef_surum) == (eylem, hedef), plan
