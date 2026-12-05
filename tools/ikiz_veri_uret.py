# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""DI2 (istem 98 · Y436) — dijital ikiz v2 SABİT VERİ ÜRETECİ (geliştirici aracı; ürün çalışma yolu değil).

Üretir (`ai_hub/odak/veri/`, depoda izlenir — Y282 alan tablosu / ağırlık DEĞİL):
  * `bobin_geometrisi.json` — CST bobin merkezleri + eksenleri (CST çerçevesi; ON-ANALIZ halka uydurması, Y271 "eğim doğru") + sahibin cetvel
    ölçüsü (ölçüm çerçevesi, gerçek bobin sırası). Kabin konumunu ÇALIŞMA ANINDA sunucu kalibrasyonla hesaplar (`servers/ikiz_veri.py`).
  * `ikiz_arsivi.json` — `pemf.ikiz.arsiv` gövdesi: konumu bilinen MLX ölçüm noktaları (kabin çerçevesi) + duty → tepe akım eğrisi.
    Kişisel veri YOK (yalnız tezgâh ölçümleri; ham günlük yolları / notlar alınmaz).

Kullanım (girdiler DENETIM'de — depo dışı):
    python tools/ikiz_veri_uret.py --olcum-dizini <DENETIM\\odak\\olcum\\veri> --kalibrasyon <DENETIM\\odak\\olcum\\kalibrasyon_olcum.json>
        --cetvel <DENETIM\\odak\\kabin_olcu_2026-11-18.json> [--cikti <dizin>] [--tarih YYYY-MM-DD]
Belirlenimci: aynı girdi + `--tarih` → bayt bayt aynı çıktı.
"""

from __future__ import annotations

import argparse
import glob
import json
import math
import os
import sys

KOK = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VARSAYILAN_CIKTI = os.path.join(KOK, "ai_hub", "odak", "veri")

#: ON-ANALIZ (DENETIM\odak\ON-ANALIZ.md) CST halka uydurması — CST çerçevesi (X yükseklik, Y genişlik + sol, Z derinlik + ön), mm.
#: Aynı tablo: DENETIM\odak\olcum\a1_model_sec.py `CST_MERKEZ`.
CST_MERKEZ = {
    1: (-190, -142, -1),
    2: (-190, 138, -1),
    3: (277, 136, -1),
    4: (276, -140, -2),
    5: (19, -6, -291),
    6: (14, 322, -6),
    7: (9, -323, -14),
}
#: Alt / üst bobinler dikey eksenden merkeze ~12° eğik (ON-ANALIZ; sahip Y271 "bobin eğimi doğru").
EGIM_DERECE = 12.0
#: CST bobin tanımı: yol Ø240 mm çember (yarıçap 120), kesit 15 mm yarıçaplı demet (kalınlık 30).
YARICAP_MM = 120.0
KALINLIK_MM = 30.0
OLCER = "MLX90393"


def cst_normali(c: int) -> list[float]:
    """Bobin ekseni (CST çerçevesi, birim) — KABİN İÇİNE doğru. Alt / üst: dikey ± 12° merkeze; arka: +Z; yanlar: merkeze ±Y."""
    X, Y, Z = CST_MERKEZ[c]
    if c in (1, 2, 3, 4):
        orta = sum(CST_MERKEZ[k][0] for k in (1, 2, 3, 4)) / 4.0
        t = math.radians(EGIM_DERECE)
        v = [-math.copysign(math.cos(t), X - orta), -math.copysign(math.sin(t), Y), 0.0]
    elif c == 5:
        v = [0.0, 0.0, -math.copysign(1.0, Z)]
    else:
        v = [0.0, -math.copysign(1.0, Y), 0.0]
    return [round(x, 6) + 0.0 for x in v]


def geometri(cetvel: dict, kalibrasyon: dict) -> dict:
    bob = {
        str(k): [float(x) for x in v["olculen"]] for k, v in sorted(cetvel["bobin"].items(), key=lambda kv: int(kv[0]))
    }
    return {
        "surum": 1,
        "aciklama": "Dijital ikiz v2 bobin geometrisi (DI2). cstBobinler: CST çerçevesi (X yükseklik, Y genişlik + sol, Z derinlik + ön), "
        "normal kabin içine doğru birim eksen. Kabin konumunu sunucu kalibrasyonla (eşleme, çerçeve, bobin ötelemesi) hesaplar. "
        "cetvel: sahibin cetvel ölçüsü, ölçüm çerçevesi (x sağ, y yukarı, z ön), gerçek bobin sırası.",
        "kaynak": "DENETIM/odak/ON-ANALIZ.md (CST halka uydurması) · DENETIM/odak/kabin_olcu_2026-11-18.json (cetvel)",
        "yaricapMm": YARICAP_MM,
        "kalinlikMm": KALINLIK_MM,
        "camIcVarsayilan": [float(v) for v in kalibrasyon["cerceve"]["cam_ic_mm"]],
        "cstBobinler": [
            {"cst": c, "merkez": [float(v) for v in CST_MERKEZ[c]], "normal": cst_normali(c)}
            for c in sorted(CST_MERKEZ)
        ],
        "cetvel": {"tarih": "2026-11-18", "cerceve": "olcum", "bobinler": bob},
    }


def _r(v, n: int = 3):
    return None if v is None else round(float(v), n) + 0.0


def arsiv(olcum_dizini: str, kalibrasyon: dict, tarih: str) -> dict:
    noktalar, kaynaklar = [], []
    for yol in sorted(glob.glob(os.path.join(olcum_dizini, "olcum_*.jsonl"))):
        kimlik = os.path.splitext(os.path.basename(yol))[0]
        gun = None
        adimlar: list[str] = []
        with open(yol, encoding="utf-8") as fh:
            for satir in fh:
                if not satir.strip():
                    continue
                d = json.loads(satir)
                oz = d.get("ozet") or {}
                if d.get("sahte") or oz.get("B") is None or d.get("nokta") == "disari":
                    continue
                gun = str(d["zaman"])[:10]
                if str(d.get("adim")) not in adimlar:
                    adimlar.append(str(d.get("adim")))
                x, y, z = (float(v) for v in d["konum_mm"])
                eks = None
                if all(oz.get(k) is not None for k in ("XN", "XP", "YN", "YP", "ZN", "ZP")):
                    eks = {e.lower(): [_r(oz[e + "N"]), _r(oz[e + "P"])] for e in "XYZ"}
                noktalar.append(
                    {
                        "kaynak": kimlik,
                        "tarih": gun,
                        "frekansHz": _r(d.get("frek"), 2),
                        "dutyYuzde": [_r(float(v) * 100.0, 2) for v in d["duty"]],
                        "fazDerece": [_r(v, 2) for v in d["faz"]],
                        "kipMaskesi": int(d.get("kip") or 0),
                        "konumMm": [_r(-x, 1), _r(y, 1), _r(-z, 1)],  # ölçüm (x sağ, z ön) → kabin (X sol, Z arka)
                        "bMt": _r(oz["B"]),
                        "eksenler": eks,
                        "n": int(oz.get("n") or 0),
                    }
                )
        if gun is not None:
            kaynaklar.append(
                {
                    "kimlik": kimlik,
                    "tarih": gun,
                    "aciklama": {
                        "tr": f"{OLCER} tezgâh ölçümü ({gun}; adımlar: {', '.join(adimlar)})",
                        "en": f"{OLCER} bench measurement ({gun}; steps: {', '.join(adimlar)})",
                    },
                    "olcer": OLCER,
                    "cerceve": "kabin",
                }
            )
    eg = kalibrasyon["duty_egrisi_olcum"]
    kaynaklar.append(
        {
            "kimlik": "duty_egrisi",
            "tarih": "2026-11-12",
            "aciklama": {
                "tr": "Duty → tepe akım eğrisi (0. adım MLX oranı × RL tepe akımı; kaba amper ölçeği)",
                "en": "Duty → peak current curve (step-0 MLX ratio × RL peak current; coarse ampere scale)",
            },
            "olcer": OLCER,
            "cerceve": "kabin",
        }
    )
    egri = [
        {
            "bobin": b + 1,
            "dutyYuzde": [_r(float(d) * 100.0, 2) for d in eg["duty"]],
            "tepeA": [_r(v) for v in eg["tepe_akim_A"][b]],
            "kaynak": "duty_egrisi",
        }
        for b in range(len(eg["tepe_akim_A"]))
    ]
    return {"arsivSurumu": 1, "olusturma": tarih, "kaynaklar": kaynaklar, "noktalar": noktalar, "akimEgrisi": egri}


def yaz(yol: str, veri: dict) -> int:
    metin = json.dumps(veri, ensure_ascii=False, separators=(",", ":"), sort_keys=False) + "\n"
    with open(yol, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(metin)
    return len(metin.encode("utf-8"))


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--olcum-dizini", required=True)
    p.add_argument("--kalibrasyon", required=True)
    p.add_argument("--cetvel", required=True)
    p.add_argument("--cikti", default=VARSAYILAN_CIKTI)
    p.add_argument(
        "--tarih", required=True, help="arşiv oluşturma günü (YYYY-MM-DD) — belirlenimci çıktı için açık verilir"
    )
    a = p.parse_args(argv)
    with open(a.kalibrasyon, encoding="utf-8") as fh:
        K = json.load(fh)
    with open(a.cetvel, encoding="utf-8") as fh:
        C = json.load(fh)
    g = yaz(os.path.join(a.cikti, "bobin_geometrisi.json"), geometri(C, K))
    ar = arsiv(a.olcum_dizini, K, a.tarih)
    n = yaz(os.path.join(a.cikti, "ikiz_arsivi.json"), ar)
    print(
        f"bobin_geometrisi.json {g} B · ikiz_arsivi.json {n} B ({len(ar['noktalar'])} nokta, {len(ar['kaynaklar'])} kaynak)"
    )
    return 0


if __name__ == "__main__":  # pragma: no cover — geliştirici aracı girişi
    sys.exit(main())
