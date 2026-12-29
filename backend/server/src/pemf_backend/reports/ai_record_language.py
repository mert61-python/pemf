# -*- coding: utf-8 -*-
"""AI geçmişi kaydının adı ve özeti İSTEK dilinde (BG35).

Kayıt Türkçe yazılır ve öyle KALIR (dil değişince kayıt değişmez). İngilizce arayüz ve İngilizce PDF ise "Yüz Ağrısı Skoru (FGS)" /
"FGS 1/10 (Ağrı yok)" gösteriyordu. Türkçe istekte kayıt AYNEN döner; öteki dilde ad katalogdan, özet kaydın kendi sonucundan
(`result_detail`) yeniden kurulur. Tanınmayan ad ya da eksik sonuç: kayıttaki metin AYNEN.

Hayvan sahibinin kaydında ad iki dilde de günlük adıdır ("Ağrı puanı"; BG42): PDF'in başlığı da buradan okur."""

from __future__ import annotations

from pemf_backend.common import translate as ceviri
from pemf_backend.reports.ai_report_items import owner_module_name, turkce_deger

#: Kayda yazılan modül adları (Türkçe metinleri arayüzdeki `logAiResult` çağrılarıyla aynı).
NAME_KEYS = (
    "ai.kayitAdi.yuzAgrisi",
    "ai.kayitAdi.agriAnalizi",
    "ai.kayitAdi.segmentasyon",
    "ai.kayitAdi.termal",
    "ai.kayitAdi.retikulosit",
    "ai.kayitAdi.kediSesi",
    "ai.kayitAdi.hastalik",
    "ai.kayitAdi.fantom",
    "ai.kayitAdi.petri",
    "ai.kayitAdi.bobrekRna",
    "ai.kayitAdi.bobrekHastaligi",
    "ai.kayitAdi.bobrekCt",
    "ai.kayitAdi.patoloji",
    "ai.kayitAdi.yaraKapanma",
    "ai.kayitAdi.kediOrgan",
)


def _name(label: str) -> str:
    key = next((k for k in NAME_KEYS if ceviri.t(k, dil="tr") == label), None)
    return ceviri.t(key) if key else label


def _class_and_percent(value, percent) -> str:
    return ceviri.t("ai.kayitOzeti.sinifYuzde", sinif=turkce_deger(value), yuzde=ceviri.sayi_metni(percent, 0))


def _pain(d: dict) -> str:
    return ceviri.t("ai.kayitOzeti.fgs", puan=int(d["fgs_total"]), duzey=turkce_deger(d["pain_level"]))


def _thermal(d: dict) -> str:
    text = ceviri.t("ai.kayitOzeti.termal", sinif=turkce_deger(d["prediction"]["label"]))
    unverified = (d.get("girdi_dogrulama") or {}).get("dogrulandi") is False
    return text + (ceviri.t("ai.kayitOzeti.termalEki") if unverified else "")


def _cells(d: dict) -> str:
    c = d["counts"]
    young = int(c["punctate reticulocyte"]) + int(c["aggregate reticulocyte"])
    return ceviri.t("ai.kayitOzeti.hucre", eritrosit=int(c["erythrocyte"]), retikulosit=young)


def _disease(d: dict) -> str:
    top = d["results"][0]
    return _class_and_percent(top["disease"], 100 * top["probability"])


def _kidney_ct(d: dict) -> str:
    c = d["class_counts"]
    stones, cysts = int(c.get("Kidney Stone", 0)), int(c.get("Kidney Cyst", 0))
    return ceviri.t("ai.kayitOzeti.bt", n=int(d["n_detections"]), tas=stones, kist=cysts)


def _closure(d: dict) -> str:
    percent = ceviri.kisa_sayi_metni(d["closure"]["closure_pct"])
    return ceviri.t("ai.kayitOzeti.kapanma", yuzde=percent, n=int(d["n_cells"]))


_SUMMARIES = {
    "landmark": _pain,
    "segmentation": lambda d: ceviri.t("ai.kayitOzeti.kedi", n=int(d["cat_count"])),
    "thermal": _thermal,
    "reticulocytes": _cells,
    "cat_sound": lambda d: _class_and_percent(d["top_1_class"], 100 * d["top_1_prob"]),
    "histopath": lambda d: _class_and_percent(d["top_1_class"], 100 * d["top_1_prob"]),
    "disease": _disease,
    "kidney_disease": lambda d: _class_and_percent(d["label"], d["prob_pct"]),
    "em_fantom": lambda d: ceviri.t("ai.kayitOzeti.tumor", n=int(d["n_tumor"])),
    "em_petri": lambda d: ceviri.t("ai.kayitOzeti.kuyu", n=int(d["n_wells"]), kanser=int(d["n_cancer"])),
    "kidney_rna": lambda d: ceviri.t("ai.kayitOzeti.hasta", n=int(d["n_patients"])),
    "kidney_ct": _kidney_ct,
    "cell_scratch": _closure,
    "cat_organ": lambda d: ceviri.t("ai.kayitOzeti.organ", n=int(d["n_organs"])),
}


def in_request_language(record: dict) -> dict:
    """→ kaydın gösterim kopyası; Türkçe istekte (adı günlük dile çevrilen hayvan sahibi kaydı dışında) kaydın KENDİSİ."""
    owner_name = owner_module_name(record)
    if ceviri.etkin_dil() == "tr":
        return {**record, "module_label": owner_name} if owner_name else record
    out = {**record, "module_label": owner_name or _name(record.get("module_label") or "")}
    build = _SUMMARIES.get(record.get("module_id"))
    if build and record.get("result_summary"):
        try:
            out["result_summary"] = build(record["result_detail"])
        except (KeyError, IndexError, TypeError, ValueError):
            pass  # sonuç kaydedilmemiş / eski biçim: kayıttaki özet aynen
    return out
