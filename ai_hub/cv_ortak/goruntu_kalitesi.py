# -*- coding: utf-8 -*-
"""KA KP2 (istem 112 · Y476) — GÖRÜNTÜ KALİTESİ KAPISI: "çok karanlık / çok parlak / bulanık" kare ölçüme (plaka ızgarası, işaret pozu,
AI Pro lokalizasyonu) GİRMEZ. Yalnız cv2 / numpy (backend içe aktarmaz).

ÖLÇÜLDÜ (KA1, `kamera_veri` 09-12, 892 kare + 288 kontrollü bozulma): orta bölge (x %15–85, y %10–90 — kabin tabanı; kenar profilleri
ve pencere dışı hariç) parlaklığı < 45 olan 104 karenin 0'ında poz / plaka doğru; orta bölgede %5'ten çok patlak (≥ 250) pikselli 57
karede plaka 0 / 36 doğru; kontrollü pozlamada orta parlaklık 77 → plaka 0 / 13, 90 → 8 / 13, 106 → 13 / 13. Laplace keskinliği
parlaklığın karesiyle ölçeklendiği için NORMALİZE netlik: `netlik = LapVar960_orta × (128 / parlak_orta)²` (sabit odak 150'de aydınlık
sahnelerin en düşüğü ~38; odak arayan dönüş kareleri ~13; σ 1 bulanıklık ~19). Kalite + geometri (KP1) birlikte yanlış kabul 0 / 254.
"""

from __future__ import annotations

import cv2

#: Orta bölge gri ortalaması bunun altındaysa "karanlık" (KA1: 77 → plaka 0 / 13, 90 → 8 / 13).
KARANLIK_ESIGI = 85.0
#: Orta bölgede ≥ 250 piksel oranı bunun üstündeyse "parlak" (patlama / yansıma).
PATLAK_ESIGI = 0.05
#: Normalize netlik bunun altındaysa "bulanık".
NETLIK_ESIGI = 25.0
#: Ölçüm genişliği (eşikler bu genişlikte ölçüldü).
OLCUM_GENISLIGI = 960
#: Bundan dar kare ÖLÇÜLMEZ (karar None — kapı uygulanmaz): 960'a büyütme Laplace netliğini yapay düşürür (her küçük kare "bulanık"
#: olurdu). Kabin kamerası ≥ 640 px verir (T2D-2: 1920 × 1080).
ASGARI_GENISLIK = 320
#: Orta bölge (oran): x %15–85, y %10–90.
ORTA_X = (0.15, 0.85)
ORTA_Y = (0.10, 0.90)


def olc(bgr) -> dict | None:
    """BGR (ya da gri) kare → {"parlak", "patlak", "netlik"} (960 genişlikte orta bölge); ölçülemeyen (boş / dar) kare → None."""
    if bgr is None or getattr(bgr, "ndim", 0) not in (2, 3) or bgr.shape[1] < ASGARI_GENISLIK:
        return None
    g = bgr if bgr.ndim == 2 else cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    h, w = g.shape[:2]
    if w != OLCUM_GENISLIGI:
        g = cv2.resize(g, (OLCUM_GENISLIGI, max(1, int(round(h * OLCUM_GENISLIGI / w)))), interpolation=cv2.INTER_AREA)
    h, w = g.shape[:2]
    orta = g[int(ORTA_Y[0] * h) : int(ORTA_Y[1] * h), int(ORTA_X[0] * w) : int(ORTA_X[1] * w)]
    parlak = float(orta.mean())
    lap = float(cv2.Laplacian(orta, cv2.CV_64F).var())
    return {
        "parlak": round(parlak, 2),
        "patlak": round(float((orta >= 250).mean()), 4),
        "netlik": round(lap * (128.0 / max(parlak, 1.0)) ** 2, 2),
    }


def karar(olcum) -> str | None:
    """Ölçüm → None (geçti) | "karanlik" | "parlak" | "bulanik" (bu sırayla ilk tutmayan). Ölçüm yoksa None (kapı uygulanmaz)."""
    if not olcum:
        return None
    if float(olcum["parlak"]) < KARANLIK_ESIGI:
        return "karanlik"
    if float(olcum["patlak"]) > PATLAK_ESIGI:
        return "parlak"
    if float(olcum["netlik"]) < NETLIK_ESIGI:
        return "bulanik"
    return None


def kare_karari(bgr) -> str | None:
    """Tek adım: kare → karar."""
    return karar(olc(bgr))
