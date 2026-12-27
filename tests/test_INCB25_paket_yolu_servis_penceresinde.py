# -*- coding: utf-8 -*-
"""INC-B-25 · XS-2 (erken inceleme B:G5b-3b XS-2, Y660 — DÜŞÜK; istem 136B G5b-3c) — kalibrasyon paketinin (dışa / içe aktar) yolu sunucu
iletilerinde arayüzdeki GERÇEK yeri söyler.

ÖLÇÜLEN (yayin a1a74916): f1cfddec'ten sonra `KabinKalibrasyonPaketi` (Dışa / İçe aktar) Kabin kalibrasyonu kartında DEĞİL, kartın
"Servis ›" penceresinde (ve kurulum sihirbazının 5. adımında); kritik OLMAYAN iki sunucu iletisi (`ai.kalibrasyon.paket.yedekAtlandi`,
`ai.pro.odak.engel.tekYonluEgriYok`) hâlâ "'Kabin kalibrasyonu › İçe aktar'" diyordu — kullanıcı kartta düğmeyi bulamaz.
KAPI: sunucu kataloğunda "Kabin kalibrasyonu ›" ile başlayıp paket düğmesine ("Dışa aktar" / "İçe aktar") giden HER yol Servis basamağını
(arayüzdeki düğme adı, TR + EN) içerir. KRİTİK `ai.pro.odak.engel.kalibrasyonYok` / `kalibrasyonBozuk` önce muaftı; INC-D-60 (Y687) düzeltti.
"""

from __future__ import annotations

import json
import re

from pemf_testkit import kok

_KOK = kok()


def _duz(d: dict, on: str = ""):
    for k, v in d.items():
        y = f"{on}.{k}" if on else k
        if isinstance(v, dict):
            yield from _duz(v, y)
        else:
            yield y, v


def _sunucu(dil: str) -> dict:
    return dict(
        _duz(
            json.loads(
                (_KOK / "backend" / "server" / "src" / "pemf_backend" / "i18n" / f"{dil}.json").read_text(
                    encoding="utf-8"
                )
            )
        )
    )


def _servis_adi(dil: str) -> str:
    ac = json.loads((_KOK / "frontend" / "ui" / "src" / "i18n" / dil / "ai.json").read_text(encoding="utf-8"))[
        "kalibrasyon"
    ]["servis"]["ac"]
    return ac.replace("›", "").strip()


_YOL = {
    "tr": re.compile(r"Kabin kalibrasyonu ›[^']*aktar"),
    "en": re.compile(r"Cabin calibration ›[^']*(Import|Export)"),
}


def test_paket_yolu_SERVIS_basamagini_soyler():
    # INC-D-60 (Y687): kritik kalibrasyon iletileri de aynı yolu söyler → muafiyet KALKTI
    bulunan: dict[str, int] = {}
    for dil in ("tr", "en"):
        servis = _servis_adi(dil)
        for k, v in _sunucu(dil).items():
            if not isinstance(v, str):
                continue
            for m in _YOL[dil].finditer(v):
                bulunan[k] = bulunan.get(k, 0) + 1
                assert f"› {servis} ›" in m.group(0), (dil, k, m.group(0))
    # kritik iki ileti hem dışa hem içe aktarma yolunu TAM söyler (2 yol × 2 dil)
    assert [bulunan.get(f"ai.pro.odak.engel.kalibrasyon{x}") for x in ("Yok", "Bozuk")] == [4, 4], bulunan
    assert sum(bulunan.values()) >= 12, bulunan  # + yedekAtlandi + tekYonluEgriYok
