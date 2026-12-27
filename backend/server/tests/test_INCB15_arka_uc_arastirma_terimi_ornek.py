# -*- coding: utf-8 -*-
"""INC-B-15 (R4 artımlı R4a3-1 + R4a3-MET-2, istem 136B G5b-3b) — sunucunun AI Pro / kalibrasyon iletileri arayüzün terimiyle AYNI.

ÖLÇÜLEN (438ae577): UX-041 arayüzde kalibrasyon katını "Numune ayarları" → "Örnek ayarları ▸", alanı "Lens → örnek tabanı" yaptı
(yalnız `frontend/ui` ai.json). Sunucu kataloğu ise kullanıcıyı hâlâ "Kabin kalibrasyonu › Numune ayarları'ndan yüksekliği girin"
(`ai.pemf.kapi.kuyuAraligiSapti*`) diye VAR OLMAYAN bölüme yönlendiriyor; aynı alanın 422 iletisi "lens → numune tabanı", kör bölge
iletileri "Numune … numuneyi" diyordu (arayüz aynı panelde "örnek"). UX-041 kapısı (`UX041.arastirmaTerimleri.test.ts`) yalnız
arayüz kataloğunu tarıyordu.
KAPI: sunucu TR kataloğunun AI Pro / kalibrasyon / PEMF kapısı bölümlerinde (`ai.pro.*`, `ai.kalibrasyon.*`, `ai.pemf.*`) "numune"
geçmez — istisna: kritik anahtarlar (değerini yalnız D değiştirir; KRİTİK-ADAY raporda). Sunucunun "Kabin kalibrasyonu › X"
yönergesindeki X, arayüzde gerçekten olan kat adıdır (`ai.kalibrasyon.numune.ac`).
"""

from __future__ import annotations

import json
import re

from pemf_testkit import kok

_KOK = kok()
_SUNUCU_TR = _KOK / "backend" / "server" / "src" / "pemf_backend" / "i18n" / "tr.json"
_ARAYUZ_TR = _KOK / "frontend" / "ui" / "src" / "i18n" / "tr" / "ai.json"
_KRITIK = _KOK / "tools" / "i18n" / "kritik-anahtarlar.json"
_BOLUMLER = ("ai.pro.", "ai.kalibrasyon.", "ai.pemf.")


def _duz(d: dict, on: str = "") -> dict[str, str]:
    cikti: dict[str, str] = {}
    for k, v in d.items():
        if isinstance(v, dict):
            cikti.update(_duz(v, f"{on}{k}."))
        else:
            cikti[f"{on}{k}"] = str(v)
    return cikti


def _sunucu() -> dict[str, str]:
    return _duz(json.loads(_SUNUCU_TR.read_text(encoding="utf-8")))


def _kritik_sunucu() -> set[str]:
    kayit = json.loads(_KRITIK.read_text(encoding="utf-8"))
    return {a["anahtar"] for a in kayit["anahtarlar"] if a.get("yuzey") == "sunucu"}


def test_sunucu_AI_Pro_iletilerinde_numune_YOK_kritik_disinda():
    kritik = _kritik_sunucu()
    kalan = sorted(
        k for k, v in _sunucu().items() if k.startswith(_BOLUMLER) and k not in kritik and re.search(r"numune", v, re.I)
    )
    assert kalan == [], f"arayüz 'örnek' diyor (UX-041), sunucu iletisi hâlâ 'numune': {kalan}"


def test_sunucu_yonergesindeki_kat_adi_arayuzde_VAR():
    """'Kabin kalibrasyonu › <… ayarları>' diyen her sunucu iletisi arayüzdeki kat düğmesinin adını (▸ işaretsiz) kullanır."""
    kat = _duz(json.loads(_ARAYUZ_TR.read_text(encoding="utf-8")))["kalibrasyon.numune.ac"].replace("▸", "").strip()
    yonergeler = {
        k: m.group(1) for k, v in _sunucu().items() if (m := re.search(r"Kabin kalibrasyonu › (\S+ ayarları)", v))
    }
    assert {"ai.pemf.kapi.kuyuAraligiSapti", "ai.pemf.kapi.kuyuAraligiSaptiOlcusuz"} <= set(yonergeler)
    yanlis = sorted(k for k, ad in yonergeler.items() if ad != kat)
    assert yanlis == [], f"arayüzde '{kat}' katı var; bu iletiler başka ad söylüyor: {yanlis}"
