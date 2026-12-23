# -*- coding: utf-8 -*-
"""INC-B-25 · XS-2 (erken inceleme B:G5b-3b XS-2, Y660 — DÜŞÜK; istem 136B G5b-3c) — kalibrasyon paketinin (dışa / içe aktar) yolu sunucu
iletilerinde arayüzdeki GERÇEK yeri söyler.

ÖLÇÜLEN (yayin a1a74916): f1cfddec'ten sonra `KabinKalibrasyonPaketi` (Dışa / İçe aktar) Kabin kalibrasyonu kartında DEĞİL, kartın
"Servis ›" penceresinde (ve kurulum sihirbazının 5. adımında); kritik OLMAYAN iki sunucu iletisi (`ai.kalibrasyon.paket.yedekAtlandi`,
`ai.pro.odak.engel.tekYonluEgriYok`) hâlâ "'Kabin kalibrasyonu › İçe aktar'" diyordu — kullanıcı kartta düğmeyi bulamaz.
KAPI: sunucu kataloğunda "Kabin kalibrasyonu ›" ile başlayıp paket düğmesine ("Dışa aktar" / "İçe aktar") giden her KRİTİK DIŞI yol Servis
basamağını (arayüzdeki düğme adı, TR + EN) içerir. KRİTİK anahtarlar (`kalibrasyonYok` / `kalibrasyonBozuk`) D'nin — KRİTİK-ADAY olarak
devredildi (YAYIN-243-SERIT-B.md G5b-3c), bu kapıdan muaf.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

_KOK = Path(__file__).resolve().parents[1]


def _duz(d: dict, on: str = ""):
    for k, v in d.items():
        y = f"{on}.{k}" if on else k
        if isinstance(v, dict):
            yield from _duz(v, y)
        else:
            yield y, v


def _sunucu(dil: str) -> dict:
    return dict(_duz(json.loads((_KOK / "apps" / "backend" / "i18n" / f"{dil}.json").read_text(encoding="utf-8"))))


def _servis_adi(dil: str) -> str:
    ac = json.loads((_KOK / "apps" / "ui" / "src" / "i18n" / dil / "ai.json").read_text(encoding="utf-8"))[
        "kalibrasyon"
    ]["servis"]["ac"]
    return ac.replace("›", "").strip()


def _kritik() -> set[str]:
    d = json.loads((_KOK / "i18n" / "kritik-anahtarlar.json").read_text(encoding="utf-8"))
    return {a.get("anahtar") for a in d.get("anahtarlar", []) if isinstance(a, dict)}


_YOL = {
    "tr": re.compile(r"Kabin kalibrasyonu ›[^']*aktar"),
    "en": re.compile(r"Cabin calibration ›[^']*(Import|Export)"),
}


def test_paket_yolu_SERVIS_basamagini_soyler():
    kritik = _kritik()
    assert "ai.pro.odak.engel.kalibrasyonYok" in kritik  # muafiyet listesinin kaynağı gerçekten okunuyor
    bulunan = 0
    for dil in ("tr", "en"):
        servis = _servis_adi(dil)
        for k, v in _sunucu(dil).items():
            if k in kritik or not isinstance(v, str):
                continue
            for m in _YOL[dil].finditer(v):
                bulunan += 1
                assert f"› {servis} ›" in m.group(0), (dil, k, m.group(0))
    assert bulunan >= 4  # yedekAtlandi + tekYonluEgriYok, iki dilde
