# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""OF1b c (istem 64) · Y322 — kart yazılımı DDS v2.7'nin uyum varlığı TASLAĞI (`pemf-app-packages/firmware_uyum_v2.7_taslak.json`).

Taslak canlı kaynağın (`firmware_uyum.json`) biçimiyle BİREBİR; yalnız `firmware.stm32` 2.7 (ikili `DENETIM\\ZINCIR\\firmware\\
pemf-stm32-DDS-v2.7.bin`, sha256 / boyut ondan). BU zincirde kural YÜKSELTİLMEZ (sahip kararı): taslağın kuralı canlıyla AYNI olmalı.
Ölçülen: (1) biçim + sürüm dizesi kaynakla (main.c banner'ı) EŞİT — eşit değilse kart her açılışta yeniden yazılırdı (H-1.1) ·
(2) GERÇEK kart tutarlılık kapısı taslağı geçirir, kural 2.7'ye yükseltilmiş hâlini de geçirir; canlı kaynak 2.7 kuralıyla DURUR ·
(3) ürünün okuma yolu (`firmware_manager._stm32_girdisi` / `_kurallar` → `surum_uyumu.plan_yap`): taslakla 2.4 kart 2.7'ye yazılır,
2.5 / 2.6 / 2.7 kartlara dokunulmaz (kural yükseltilmedikçe — Y322).
"""

from __future__ import annotations

import copy
import json
import re
from pathlib import Path

import pytest
from test_OF1f_kart_TUTARLILIK_kapisi_Y322 import (  # noqa: F401 — paket: gerçek yakıcı listesiyle sahte paket dizini
    _kos,
    # OFD1 e (istem 82): OF2 depodaki st-flash listesini DOĞRULANDI yaptı (Y347, `c021697e`) → kapı yayın kipinde st-flash'ı pakette
    # ŞART koşar; bu dosyanın konusu 2.7 uyum taslağı (st-flash değil) → OF1f'nin autouse fikstürü burada da (DOĞRULANMAMIŞ liste kopyası).
    _stlink_listesi_DOGRULANMAMIS,
    paket,
)

KOK = Path(__file__).resolve().parents[1]
TASLAK = KOK / "pemf-app-packages" / "firmware_uyum_v2.7_taslak.json"
CANLI = KOK / "pemf-app-packages" / "firmware_uyum.json"
PIN = "https://github.com/mert61-python/pemf-update/releases/download/firmware-uyum/"


def _oku(p: Path) -> dict:
    assert p.is_file(), f"{p.name} YOK — kart 2.7 uyum girdisi hazırlanmamış (OF1b c)"
    return json.loads(p.read_text(encoding="utf-8"))


def test_KRITIK_taslak_BICIMI_canliyla_AYNI_kural_YUKSELTILMEDI_surum_KAYNAKLA_esit():
    from test_firmware_SURUM_banner_ve_UYUM_VARLIGI_D1120 import KAYNAK_SURUM

    t, c = _oku(TASLAK), _oku(CANLI)
    assert set(t) == set(c) and set(t["firmware"]["stm32"]) == set(c["firmware"]["stm32"]), (
        "taslak canlı biçimden saptı"
    )
    assert t["uyumluluk"] == c["uyumluluk"], (
        "taslak kuralı DEĞİŞTİRDİ — bu zincirde kural yükseltilmez (sahip kararı, Y322)"
    )
    fw = t["firmware"]["stm32"]
    assert fw["version"] == KAYNAK_SURUM, f"taslak {fw['version']} ≠ kaynaktaki banner sürümü {KAYNAK_SURUM} (H-1.1)"
    assert tuple(int(x) for x in fw["version"].split(".")) >= (2, 7)
    assert fw["url"] == f"{PIN}pemf-stm32-DDS-v{fw['version']}.bin"
    assert re.fullmatch(r"[0-9a-f]{64}", fw["sha256"]) and fw["sha256"] != c["firmware"]["stm32"]["sha256"]
    assert isinstance(fw["size"], int) and fw["size"] > 0 and fw["yakmaAdresi"] == c["firmware"]["stm32"]["yakmaAdresi"]


def _yukselt(kaynak: Path, hedef: Path, kural: str) -> Path:
    v = copy.deepcopy(_oku(kaynak))
    for k in v["uyumluluk"]:
        k["firmwareMin"] = kural
    hedef.write_text(json.dumps(v), encoding="utf-8")
    return hedef


def test_KRITIK_kapi_taslagi_GECIRIR_kural_2_7_yukseltilmis_halini_de_canli_kaynak_2_7_kuralla_DURUR(paket):  # noqa: F811
    rc, bulgu, bilgi = _kos(paket, uyum=TASLAK)
    assert rc == 0, bulgu
    assert any("kart ≥ 2.5" in b and "2.7" in b for b in bilgi), bilgi
    rc, bulgu, bilgi = _kos(paket, uyum=_yukselt(TASLAK, paket / "taslak_27.json", "2.7"))
    assert rc == 0 and any("kart ≥ 2.7" in b for b in bilgi), (bulgu, bilgi)
    rc, bulgu, _ = _kos(paket, uyum=_yukselt(CANLI, paket / "canli_27.json", "2.7"))
    assert rc == 1 and any("GERİ ALIR" in b for b in bulgu), bulgu


@pytest.mark.parametrize(
    "kart,eylem,hedef",
    [("2.4", "firmware_guncelle", "2.7"), ("2.5", "yok", ""), ("2.6", "yok", ""), ("2.7", "yok", "")],
)
def test_KRITIK_urun_okuma_yolu_taslakla_UYUMSUZ_kart_2_7ye_UYUMLU_karta_DOKUNMAZ(kart, eylem, hedef):
    from servers import firmware_manager as fm
    from utils import surum_uyumu as su

    t = _oku(TASLAK)
    girdi = fm._stm32_girdisi(t)
    plan = su.plan_yap("1.9.56", kart, fm._kurallar(t), yeni_firmware=girdi.get("version", ""))
    assert (plan.eylem, plan.hedef_surum) == (eylem, hedef), plan
