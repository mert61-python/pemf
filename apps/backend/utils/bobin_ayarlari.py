# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""KT1b (istem 89 · Y402): seansın bobin başına ayarı — kayıt biçimi + aralık özeti (geçmiş ve PDF TEK kaynak).

Kontrol sekmesinde iki Başlat var: "Toplu Başlat" (seçili bobinlerin hepsi üst satırın frekans / duty / faz / süresiyle) ve
"Bobin Ayarlarıyla Başlat" (her bobin KENDİ kartındaki değerlerle, yedisi tek pakette). Seans satırı tek frekans tutar (toplu
değer); bobinin planlanan değeri `session_parameters`te iki satırdır:

* ``baslatma_turu`` = ``toplu`` | ``bobin``
* ``bobin_ayarlari`` = JSON liste ``[{"coil_id", "frequency", "duty", "phase", "duration_minutes"}, …]`` (karta GİDEN değer)

Bu satırlar olmayan (eski / Otomatik / AI Pro) kayıt bozulmadan okunur: okuyucular ``None`` döner, satır çizilmez. Bozuk
JSON da ``None`` — tıbbi raporda yarım / uydurma değer gösterilmez.
"""

from __future__ import annotations

import json
import math

from utils import ceviri

#: Kayıttaki geçerli başlatma türleri (API `SessionStartPayload.baslatma_turu` deseniyle aynı).
BASLATMA_TURLERI = ("toplu", "bobin")
#: Bobin satırının sayısal alanları (sıra: özet metnindeki sıra).
ALANLAR = ("frequency", "duty", "phase", "duration_minutes")


def json_yaz(satirlar) -> str:
    """Bobin satırlarını kayıt biçimine çevir (yalnız bilinen alanlar, sıkı JSON)."""
    return json.dumps(
        [{"coil_id": int(s["coil_id"]), **{k: s[k] for k in ALANLAR}} for s in satirlar],
        ensure_ascii=False,
        separators=(",", ":"),
    )


def _deger(parametreler, ad: str):
    """`get_session_details()['parameters']` biçiminden (`{ad: {"value": …}}`) ham değer; yoksa None."""
    satir = (parametreler or {}).get(ad)
    return satir.get("value") if isinstance(satir, dict) else None


def baslatma_turu(parametreler) -> str | None:
    """Kayıtlı başlatma türü (`toplu` / `bobin`); yoksa ya da tanınmıyorsa None."""
    tur = _deger(parametreler, "baslatma_turu")
    return tur if tur in BASLATMA_TURLERI else None


def oku(parametreler) -> list[dict] | None:
    """Kayıtlı bobin başına ayar listesi; yoksa / bozuksa / boşsa None (eski kayıt — satır gösterilmez)."""
    ham = _deger(parametreler, "bobin_ayarlari")
    if not ham:
        return None
    try:
        veri = json.loads(ham)
        satirlar = [{"coil_id": int(s["coil_id"]), **{k: float(s[k]) for k in ALANLAR}} for s in veri]
    except (TypeError, ValueError, KeyError):
        return None
    if not satirlar or not all(math.isfinite(s[k]) for s in satirlar for k in ALANLAR):
        return None
    return satirlar


def araliklar(satirlar) -> dict | None:
    """Alan başına [en küçük, en büyük] — geçmiş ekranı ve PDF aynı sayıları gösterir; satır yoksa None."""
    if not satirlar:
        return None
    return {k: [min(s[k] for s in satirlar), max(s[k] for s in satirlar)] for k in ALANLAR}


def _sayi(v: float) -> str:
    """Tam sayıysa ondalıksız, değilse 1 ondalık (PDF süre gösterimiyle aynı kural)."""
    return f"{v:.0f}" if float(v).is_integer() else f"{v:.1f}"


def _aralik(en_az: float, en_cok: float) -> str:
    return _sayi(en_az) if en_az == en_cok else f"{_sayi(en_az)}–{_sayi(en_cok)}"


def ozet_metni(aralik: dict, dil: str | None = None) -> str:
    """Örnek: "63–147 Hz · %20–50 · 0–300° · 1–5 dk" (dil kataloğundan; birim ve yüzde yeri dile göre)."""
    return ceviri.t(
        "pdf.seans.bobinAyarAraligi",
        dil=dil,
        frekans=_aralik(*aralik["frequency"]),
        duty=_aralik(*aralik["duty"]),
        faz=_aralik(*aralik["phase"]),
        sure=_aralik(*aralik["duration_minutes"]),
    )
