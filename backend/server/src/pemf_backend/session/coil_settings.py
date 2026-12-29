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

KT1c (istem 89 · Y411): geçmiş LİSTESİ de aynı satırları okur (`liste_satiri`) — rozet türü (toplu / bobin / otomatik / ai_pro)
+ bobin ayarlıysa değer aralığı.
"""

from __future__ import annotations

import json
import math

from pemf_backend.common import translate as ceviri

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
    return oku_ham(_deger(parametreler, "bobin_ayarlari"))


def oku_ham(ham) -> list[dict] | None:
    """`bobin_ayarlari` satırının HAM değerinden (JSON metni) bobin listesi; yoksa / bozuksa / boşsa None."""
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


def seans_frekansi(kayit_frekansi, tur, aralik):
    """DT-K2 (istem 100 · Y440 · Y395): seansın "Frekans" alanı — bobin ayarlı seansta karta GİDEN bobin frekanslarının aralığı
    ("63–147"; hepsi aynıysa tek değer): üst satırın frekansı hiçbir bobine gitmez. Öteki kayıtta kaydın değeri AYNEN (toplu /
    Otomatik / AI Pro / eski kayıt bugünkü gibi). Geçmiş ekranı aynı kuralı uygular (`TreatmentHistoryScreen`)."""
    if tur == "bobin" and aralik:
        return _aralik(*aralik["frequency"])
    return kayit_frekansi


def satir_frekansi(seans: dict):
    """Ham `get_session_history` satırı (`baslatma_turu` + `bobin_ayarlari` JSON'u) için `seans_frekansi` — CSV ve hasta raporu."""
    return seans_frekansi(
        seans.get("frequency_hz"), seans.get("baslatma_turu"), araliklar(oku_ham(seans.get("bobin_ayarlari")))
    )


def liste_turu(kayit_turu, treatment_mode) -> str | None:
    """KT1c (Y411): geçmiş LİSTESİ rozetinin türü — `toplu` / `bobin` (Kontrol'ün iki Başlat'ı, kayıttaki satır) ya da seansın mod
    adından `otomatik` / `ai_pro` (o yollar kayda tür yazmaz). Eski Manuel, eski "AI" ve tanınmayan değer → None (rozet YOK)."""
    if kayit_turu in BASLATMA_TURLERI:
        return kayit_turu
    mod = str(treatment_mode or "")
    if mod == "Otomatik":
        return "otomatik"
    if mod.startswith("AI Pro"):
        return "ai_pro"
    return None


def liste_satiri(seans: dict) -> dict:
    """`get_session_history` satırını liste yanıtına çevir (YERİNDE): ham `baslatma_turu` → rozet türü; bobin ayarlıysa
    `bobin_ayar_araligi` (detay / PDF ile aynı kaynak), değilse None. Ham `bobin_ayarlari` JSON'u listede taşınmaz."""
    tur = liste_turu(seans.get("baslatma_turu"), seans.get("treatment_mode"))
    ham = seans.pop("bobin_ayarlari", None)
    seans["baslatma_turu"] = tur
    seans["bobin_ayar_araligi"] = araliklar(oku_ham(ham)) if tur == "bobin" else None
    return seans


def _sayi(v: float) -> str:
    """Tam sayıysa ondalıksız, değilse 1 ondalık; noktalı (CSV yazıcısı ondalığı kendi çevirir)."""
    return f"{v:.0f}" if float(v).is_integer() else f"{v:.1f}"


def _aralik(en_az: float, en_cok: float, yaz=_sayi) -> str:
    return yaz(en_az) if en_az == en_cok else f"{yaz(en_az)}–{yaz(en_cok)}"


def ozet_metni(aralik: dict, dil: str | None = None) -> str:
    """Örnek: "63–147 Hz · %20–50 · 0–300° · 1–5 dk" (dil kataloğundan; birim, yüzde yeri ve ondalık ayırıcı dile göre).

    KT1c: çağrı TEK satırda — i18n K-3 kapısı satır satır bakar; anahtarı alt satıra düşen çağrı "dinamik" sayılır."""
    f, d, p, s = (_aralik(*aralik[k], yaz=lambda v: ceviri.kisa_sayi_metni(v, 1, dil)) for k in ALANLAR)
    return ceviri.t("pdf.seans.bobinAyarAraligi", dil=dil, frekans=f, duty=d, faz=p, sure=s)
