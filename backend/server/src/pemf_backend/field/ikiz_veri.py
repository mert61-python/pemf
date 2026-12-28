# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""DI2 (istem 98 · Y436) — DİJİTAL İKİZ v2 VERİ YAPICILARI (sözleşme v2: `DENETIM\\GELISTIRICI-MODULLERI\\ikiz-sozlesmesi-v2.md`).

Sunucu ikize giden v2 iletilerinin GÖVDELERİNİ burada kurar (arayüz `ikizKoprusu.ts` yalnız beyaz listeyle kopyalayıp `tur` / `surum: 2`
ekler). Saf işlevler (G/Ç yalnız `geometri_tablosu` / `arsiv` dosya okumasında) — canlı yayın döngüsü `pemf_backend.field.ikiz_yayini`.

ÇERÇEVELER (dönüşüm ürünün alan modeliyle AYNI — `pemf_ai.odak.alan` başlığı): kabin (backend) +X önden bakanın SOLU, +Y yukarı, +Z ARKAYA ·
ölçüm çerçevesi (x SAĞ, y yukarı, z ÖNE) = (−X, Y, −Z) · CST: X = yükseklik, Y = genişlik (+ sol), Z = derinlik (+ ön);
ölçüm (x, y, z) = (merkez_cst_y − Y, X − taban_cst_x' + taban_y, Z − merkez_cst_z) — `AlanModeli.olcum_to_cst`'nin tersi. Bobin r'nin alanı
ölçüm çerçevesinde Δ_r (`bobin_oteleme_mm`) kadar ötelenir → bobinin yeri de aynı Δ_r ile ötelenir (ikiz haritayı ve bobinleri AYNI
geometriden görür).

GİZLİLİK: hedef iletisi BEYAZ LİSTEYLE kurulur — hasta / hayvan / sahip adı, kimlik, tür, organ adı, not hiçbir yoldan geçmez (yalnız
sayılar ve sözleşmedeki sabit kodlar). Ölçülmeyen değer None (0 DEĞİL).
"""

from __future__ import annotations

import functools
import hashlib
import json
import math
import os

SURUM = 2
N_BOBIN = 7
#: `backend/ai/src/pemf_ai/odak/veri/` (depoda izlenen küçük veri — Y282 alan tablosu / ağırlık DEĞİL; spec `.json`'u APP katmanına gömer).
GEOMETRI_DOSYASI = "bobin_geometrisi.json"
ARSIV_DOSYASI = "ikiz_arsivi.json"
#: Cetvel ölçüsü ile kalibre konum arasındaki fark bunu aşarsa bobin "doğrulanmamış" (ön yerleşim) gösterilir (DI1 plan §2).
CETVEL_ESIGI_MM = 20.0
#: AI Pro sağlayıcı adı → sözleşme hedef türü (bilinmeyen ad → `yok`).
HEDEF_TURLERI = {"kedi": "kedi", "fantom": "fantom", "petri": "petri"}
#: Akım ölçümü bu süreden eskiyse "ölçülmedi" (None) sayılır.
AKIM_TAZELIK_S = 3.0


def _veri_yolu(ad: str) -> str:
    from pemf_ai.odak.alan import VERI_DIZINI

    return os.path.join(VERI_DIZINI, ad)


@functools.lru_cache(maxsize=1)
def geometri_tablosu() -> dict:
    """CST bobin merkezleri / eksenleri + cetvel ölçüsü (`bobin_geometrisi.json`, `tools/dev/ikiz_veri_uret.py` üretir)."""
    with open(_veri_yolu(GEOMETRI_DOSYASI), encoding="utf-8") as fh:
        return json.load(fh)


@functools.lru_cache(maxsize=1)
def arsiv() -> tuple[bytes, str]:
    """Ölçüm arşivi (`ikiz_arsivi.json`) gövdesi + ETag (içerik özeti). Dosya ürünle gelir; değişmez → bir kez okunur."""
    with open(_veri_yolu(ARSIV_DOSYASI), "rb") as fh:
        govde = fh.read()
    return govde, '"' + hashlib.sha256(govde).hexdigest()[:20] + '"'


def _yuvarla(v, basamak: int = 1):
    return [round(float(x), basamak) + 0.0 for x in v]


def _cst_to_olcum(P, cer: dict) -> list[float]:
    taban_x = float(cer["taban_cst_x"]) + float(cer.get("yukseklik_ofset_mm", 0.0))
    taban_y = -float(cer["cam_ic_mm"][1]) / 2.0
    X, Y, Z = (float(v) for v in P)
    return [float(cer["merkez_cst_y"]) - Y, X - taban_x + taban_y, Z - float(cer["merkez_cst_z"])]


def _olcum_to_kabin(p) -> list[float]:
    return [-float(p[0]), float(p[1]), -float(p[2])]


def _cst_yon_to_kabin(d) -> list[float]:
    """CST eksen yönü → kabin yönü (öteleme yok): ölçüm (−dY, dX, dZ) → kabin (dY, dX, −dZ); birim vektöre normalize."""
    v = [float(d[1]), float(d[0]), -float(d[2])]
    n = math.sqrt(sum(x * x for x in v)) or 1.0
    return [round(x / n, 4) + 0.0 for x in v]


def cerceve(cam_ic) -> dict:
    cam = [float(v) for v in cam_ic]
    return {
        "ad": "kabin",
        "birim": "mm",
        "eksenler": {"x": "sol", "y": "yukari", "z": "arka"},
        "camIc": _yuvarla(cam),
        "tabanY": round(-cam[1] / 2.0, 1) + 0.0,
    }


def alan_izgarasi(cam_ic) -> dict:
    """`pemf.ikiz.alan` ızgarası — canlı alan hesapçısıyla AYNI işlev (kabin çerçevesi, dönüşüm birim)."""
    from pemf_backend.field.canli_alan_hesapci import ADIM_MM, izgara

    kok, boyut, _ = izgara(cam_ic)
    return {"cerceve": "kabin", "kok": _yuvarla(kok, 3), "adim": ADIM_MM, "boyut": [int(v) for v in boyut]}


def geometri_verisi(
    K: dict | None, hata_kodu: str | None, zaman: float, tablo: dict | None = None, kaynak_tarihi: str | None = None
) -> dict:
    """`pemf.ikiz.geometri` gövdesi. `K` = doğrulanmış alan kalibrasyonu (`alan.kalibrasyon_oku`); yoksa `hata_kodu` (KalibrasyonHatasi
    kodu) → durum `kalibrasyonYok` / `kalibrasyonBozuk` (eski sürüm / eşleme doğrulanmamış da bozuk sayılır) ya da `hata` — yalnız çerçeve."""
    T = tablo if tablo is not None else geometri_tablosu()
    if K is None:
        durum = "kalibrasyonYok" if hata_kodu == "kalibrasyonYok" else "kalibrasyonBozuk"
        return {
            "zaman": zaman,
            "durum": durum,
            "kalibrasyon": None,
            "cerceve": cerceve(T["camIcVarsayilan"]),
            "bobinler": [],
            "alanIzgarasi": None,
            "kaynakTarihi": None,
        }
    from pemf_ai.odak.alan import bobin_otelemesi, kalibrasyon_kimligi

    cer = K["cerceve"]
    cst = {int(b["cst"]): b for b in T["cstBobinler"]}
    ote = bobin_otelemesi(K)
    cetvel = T.get("cetvel", {}).get("bobinler", {})
    dogru = K.get("esleme_dogrulandi") is True
    bobinler = []
    for r in range(1, N_BOBIN + 1):
        b = cst[int(K["esleme_gercek_cst"][str(r)])]
        olcum = [v + float(d) for v, d in zip(_cst_to_olcum(b["merkez"], cer), ote[r - 1])]
        olculen = cetvel.get(str(r))
        fark = math.dist(olcum, olculen) if olculen else None
        bobinler.append(
            {
                "bobin": r,
                "merkez": _yuvarla(_olcum_to_kabin(olcum)),
                "normal": _cst_yon_to_kabin(b["normal"]),
                "yaricapMm": float(T["yaricapMm"]),
                "kalinlikMm": T.get("kalinlikMm"),
                "kaynak": "cst",
                "dogrulandi": bool(dogru and fark is not None and fark <= CETVEL_ESIGI_MM),
                "cetvelFarkMm": None if fark is None else round(fark, 1),
            }
        )
    return {
        "zaman": zaman,
        "durum": "tamam",
        "kalibrasyon": kalibrasyon_kimligi(K),
        "cerceve": cerceve(cer["cam_ic_mm"]),
        "bobinler": bobinler,
        "alanIzgarasi": alan_izgarasi(cer["cam_ic_mm"]),
        "kaynakTarihi": kaynak_tarihi,
    }


def geometri_hatasi(zaman: float) -> dict:
    """Geometri kurulamadı (tablo / kalibrasyon okunurken beklenmeyen hata) — durum `hata`, çerçeve de yok."""
    return {
        "zaman": zaman,
        "durum": "hata",
        "kalibrasyon": None,
        "cerceve": None,
        "bobinler": [],
        "alanIzgarasi": None,
        "kaynakTarihi": None,
    }


def _sayi(v, basamak: int = 4):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return round(f, basamak) if math.isfinite(f) else None


def _eksenler(t: dict) -> dict | None:
    out = {}
    for e in "xyz":
        a, b = _sayi(t.get(f"mag_{e}_min")), _sayi(t.get(f"mag_{e}_max"))
        if a is None or b is None:
            return None
        out[e] = [a, b]
    return out


def sensor_verisi(mlx: dict, akimlar: dict, simdi_mono: float, zaman: float, konum_mm=None, model_mt=None) -> dict:
    """`pemf.ikiz.sensor` gövdesi. `mlx` = {bobin: son MLX telemetrisi (ham olay verisi)}; `akimlar` = {bobin: (telemetri, monotonik)}.
    Kazancı doğrulanmamış (`alan_dogrulanamadi`) B → None; akım `akim_guvenilmez` → tepe None + doygun True; ölçülmeyen bobin None."""
    sensorler = []
    for b in sorted(mlx):
        t = mlx[b]
        dogrulanmadi = bool(t.get("alan_dogrulanamadi"))
        sensorler.append(
            {
                "kanal": f"mlx-{b}",
                "bobin": int(b),
                "bMt": None if dogrulanmadi else _sayi(t.get("magnetic_field")),
                "eksenler": None if dogrulanmadi else _eksenler(t),
                "sensorYonu": None,  # montaj yönü ölçülmedi (TEZGÂH) → ikiz eksen oklarını kabinde çizmez
                "konumMm": _yuvarla(konum_mm) if konum_mm else None,
                "modelMt": _sayi(model_mt) if konum_mm else None,
                "doygun": bool(t.get("magnetic_saturated")),
                "pencereMs": None,
            }
        )
    bobin_akimlari = []
    for b in range(1, N_BOBIN + 1):
        kayit = akimlar.get(b)
        if kayit is None or simdi_mono - kayit[1] > AKIM_TAZELIK_S:
            bobin_akimlari.append({"bobin": b, "tepeA": None, "doygun": None})
            continue
        t = kayit[0]
        guvenilmez = bool(t.get("akim_guvenilmez"))
        bobin_akimlari.append(
            {"bobin": b, "tepeA": None if guvenilmez else _sayi(t.get("current"), 3), "doygun": guvenilmez}
        )
    return {"zaman": zaman, "sensorler": sensorler, "bobinAkimlari": bobin_akimlari}


def hedef_verisi(
    ai_aktif: bool, saglayici: str, ai_hedef: dict | None, calisan: dict, seans: dict | None, zaman: float
) -> dict:
    """`pemf.ikiz.hedef` gövdesi — BEYAZ LİSTE. `ai_hedef` = AI Pro önbelleğinin {localized, x_mm, y_mm, z_mm} kopyası; `calisan` =
    {bobin: {"freq", "duty" (oran), "phase"}} (sürülen); `seans` = {"tur", "sureSn", "gecenSn"} ya da None (yalnız sayı + seans türü kodu)."""
    kaynak = "aiPro" if ai_aktif else ("seans" if seans else "yok")
    tur = HEDEF_TURLERI.get(str(saglayici or "").strip().lower(), "yok") if ai_aktif else "yok"
    hedefler = []
    if ai_aktif and ai_hedef and ai_hedef.get("localized"):
        konum = [_sayi(ai_hedef.get(k), 1) for k in ("x_mm", "y_mm", "z_mm")]
        if None not in konum:
            hedefler.append({"tur": "nokta", "konumMm": konum, "yaricapMm": None})
    plan = None
    if kaynak != "yok" and calisan:
        bob = []
        for b in sorted(int(k) for k in calisan):
            s = calisan.get(b, calisan.get(str(b))) or {}
            d = _sayi(s.get("duty"))
            bob.append(
                {
                    "bobin": b,
                    "dutyYuzde": None if d is None else round(d * 100.0, 2),
                    "fazDerece": _sayi(s.get("phase"), 2),
                }
            )
        frek = sorted({_sayi(s.get("freq"), 2) for s in calisan.values()} - {None})
        plan = {
            "durum": "suruyor",
            "frekansHz": frek[0] if len(frek) == 1 else None,
            "bobinler": bob,
            "tahminiMt": None,
        }
    sea = None
    if seans:
        sea = {
            "tur": str(seans.get("tur") or ""),
            "sureSn": _sayi(seans.get("sureSn"), 1),
            "gecenSn": _sayi(seans.get("gecenSn"), 1),
        }
    return {"zaman": zaman, "kaynak": kaynak, "hedefTuru": tur, "hedefler": hedefler, "plan": plan, "seans": sea}


def ozet(veri: dict) -> str:
    """Değişim denetimi için `zaman`sız içerik özeti."""
    return json.dumps({k: v for k, v in veri.items() if k != "zaman"}, sort_keys=True, ensure_ascii=False)
