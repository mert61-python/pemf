# -*- coding: utf-8 -*-
"""R4-D.9 (2.4.2 bağımsız incelemesi, DÜŞÜK; istem 136 G1 — G0 önerisi K7) — 2.4.2'nin yeni güvenlik iletileri K-5 kritik listesinde.

ÖLÇÜLEN KÖRLÜK (`ZINCIR\\R242\\r4\\bulgular\\D.md` R4-D.9): AI Pro "kayıp duraklatması / Sürdür" iletileri ve plaka ızgarası engeli kritik listede
(`tools/i18n/kritik-anahtarlar.json`) YOKTU; kardeşleri (`sahipDegil*`, `seansSurerkenHedef`, `odak.engel.*`, `durdurulamadi`) listede → K-5 bu
metinlerin iki dilde dolu kalmasını kilitlemiyordu (bugün metinler doğru — etki yalnız kapı). Bu kapı listeyi + her anahtarın İKİ katalogda
dolu olduğunu sınar (K-5'in kendisi listedekileri sınar; liste eksikse K-5 kör).
"""

from __future__ import annotations

import json

import pytest

from pemf_testkit import kok

KOK = kok()
BEKLENEN = {
    ("sunucu", "ai.pro.hata.sahipDegilSurdur"),
    ("sunucu", "ai.pro.hata.surdurDuraklatmaYok"),
    ("sunucu", "ai.pro.hata.surdurOnayYok"),
    ("sunucu", "ai.pro.hata.surdurSeansYok"),
    ("sunucu", "ai.pro.odak.engel.izgaraOturmadi"),
    ("arayuz", "ai.pro.uyari.surdurulemedi"),
    ("arayuz", "ai.pro.uyari.surdurulemediGovde"),
    ("arayuz", "ai.pro.kayip.surdurEtiket"),
    ("arayuz", "ai.pro.kayip.bitirEtiket"),
    # K-b3 (B:G2b R4-D.10 → D:G5-S KRİTİK-ADAY): hiç sürülmemiş seansta kayıp başlığı — kardeşi `ai.pro.kayip.baslik` gibi kritik
    ("arayuz", "ai.pro.kayip.baslikBaslamadi"),
}
KATALOG = {
    "sunucu": lambda dil: [KOK / "backend" / "server" / "src" / "pemf_backend" / "i18n" / f"{dil}.json"],
    "arayuz": lambda dil: sorted((KOK / "frontend" / "ui" / "src" / "i18n" / dil).glob("*.json")),
}


def _liste() -> list[dict]:
    return json.loads((KOK / "tools" / "i18n" / "kritik-anahtarlar.json").read_text(encoding="utf-8"))["anahtarlar"]


def _deger(yuzey: str, dil: str, anahtar: str) -> str | None:
    for dosya in KATALOG[yuzey](dil):
        veri = json.loads(dosya.read_text(encoding="utf-8"))
        if yuzey == "arayuz":
            veri = {dosya.stem: veri}
        d = veri
        for parca in anahtar.split("."):
            d = d.get(parca) if isinstance(d, dict) else None
        if isinstance(d, str):
            return d
    return None


def test_KRITIK_yeni_guvenlik_iletileri_K5_listesinde():
    listede = {(g["yuzey"], g["anahtar"]) for g in _liste()}
    eksik = sorted(BEKLENEN - listede)
    assert not eksik, f"kritik listede olmayan güvenlik iletileri (K-5 kilitlemiyor): {eksik}"


@pytest.mark.parametrize("yuzey, anahtar", sorted(BEKLENEN))
def test_anahtar_IKI_katalogda_dolu_ve_listede_tur_kaynak_yazili(yuzey, anahtar):
    for dil in ("tr", "en"):
        assert (_deger(yuzey, dil, anahtar) or "").strip(), f"{yuzey} {dil} {anahtar} boş / yok"
    girdi = [g for g in _liste() if (g["yuzey"], g["anahtar"]) == (yuzey, anahtar)]
    assert len(girdi) == 1, f"{anahtar} listede {len(girdi)} kez"
    assert girdi[0]["tur"] == "seans" and (KOK / girdi[0]["kaynak"]).is_file(), girdi[0]
    assert anahtar.rsplit(".", 1)[-1] in (KOK / girdi[0]["kaynak"]).read_text(encoding="utf-8"), (
        "kaynak dosya anahtarı kullanmıyor"
    )
