# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn

"""CANLI E-ALANI — tedavi sürerken elektrik alanını gerçek zamanlı gösterir (2026-08-06, hoca isteği).

KAYNAK (ODK6, istem 45): ODAK seansında canlı E = sürülen planın CST E'si (tepe |E|, V/m; hedef / çevre) — AI Pro döngüsü her
sürüşten sonra yazar (`odak_guncelle`). B / Σduty yalnız şeffaflık için canlı telemetriden okunur.

Y369 (sahip 01-12 / 04-12): eski VEKİL yol (hocanın EM doz modeli `PhantomPredictor` / `PetriPredictor`'ı canlı B / duty ile çağırıp
E türetmek; analiz bağlamı + eğitim aralığı etiketleri İG-5.83 / Y51) modellerle birlikte SİLİNDİ — ODAK değeri yoksa E YOK (None,
uydurma yok). Bağlam API'si (`set_context` / `seans_basladi` / `seans_bitti` / `temizle_degismediyse`) seans sınırlarında ODAK
değerini ve son canlı değeri temizlemek için KALIR.

MALİYET: hesap istek yolunda ÇALIŞTIRILMAZ — ayrı bir düşük-frekanslı döngü sonucu önbelleğe yazar, snapshot yalnız önbelleği okur.
"""

from __future__ import annotations

import logging
import threading
import time

from pemf_backend.common.dongu_guvenligi import dongu_hatasini_bildir

logger = logging.getLogger(__name__)

# SABİT konum bağlamı (konum + organ). Y369: kuran AI Hub analizi kalktı — bugün yalnız seans sınırı temizliği.
_ctx_lock = threading.Lock()
_ctx: dict | None = None
# O-A2-K.1 (2-A incelemesi): bağlam NESLİ — her kurma ve temizleme bir artırır. Biten AI Pro döngüsünün GEÇ kapanışı yalnız
# kendi döneminin bağlamını siler (`temizle_degismediyse`). Zaman damgası (`set_at`) yetmez: `time.time()` bu makinede
# 15,6 ms çözünürlüklü (ölçüldü) → döngü çıkışıyla aynı tikte kurulan yeni bağlam "eski" sayılırdı.
_ctx_nesli = 0

# ODK6 (istem 45): ODAK seansında canlı E = sürülen planın CST E'si (tepe |E|, V/m; hedef / çevre) — TEK kaynak (Y369).
# AI Pro döngüsü her sürüşten sonra yazar (`odak_guncelle`); seans başı / sonu ve bağlam temizliği siler.
_odak_lock = threading.Lock()
_odak: dict | None = None


def odak_guncelle(deger: dict | None) -> None:
    """ODK6: {"cancer": hedef E, "healthy": çevre E | None, "ortam": "kuyu" | "hava" (ODK10)} (V/m) ya da None (temizle)."""
    global _odak
    with _odak_lock:
        _odak = (
            None
            if deger is None
            else {
                "cancer": deger.get("cancer"),
                "healthy": deger.get("healthy"),
                "ortam": deger.get("ortam") if deger.get("ortam") in ("kuyu", "hava") else None,
                # Y306: ODAK kipi (ör. TUM_PETRI / KUYUCUK) — arayüz hedef satırının etiketini buna göre seçer
                "kip": deger.get("kip") if isinstance(deger.get("kip"), str) else None,
                "set_at": time.time(),
            }
        )


def odak_degeri() -> dict | None:
    with _odak_lock:
        return dict(_odak) if _odak else None


# Son hesaplanan canlı değer (snapshot bunu okur — hesap istek yolunda çalışmaz).
_live_lock = threading.Lock()
_live: dict | None = None

# 2 Hz: göz için akıcı, CPU için önemsiz. Daha hızlısı bar'ı okunamaz yapar.
TICK_S = 0.5


def set_context(regions: list[dict], organ_id: int | None = None, model: str | None = None) -> None:
    """Analiz/seans sonucundan konum bağlamını sakla. `regions`: her biri en az
    ``centroid_cabin_mm`` (x,y,z) taşıyan hedef bölgeleri. Boş liste → bağlamı TEMİZLE.

    `model` (2026-09-09, yalnız-ek): bağlamı hangi hedef modeli kurdu ("fantom" | "petri" | ...) — `seans_basladi` buna bakar.
    ⚠️ İmza GERİYE UYUMLU: mevcut çağrılar ve `backend/server/tests/test_efield_live.py` etkilenmez."""
    global _ctx, _ctx_nesli
    if not regions:
        with _ctx_lock:
            _ctx = None
            _ctx_nesli += 1
        odak_guncelle(None)
        _set_live(None)
        return
    _ad = (model or "").strip().lower() or None
    r0 = regions[0] or {}
    c = r0.get("centroid_cabin_mm") or r0.get("centroid") or []
    if len(c) < 3:
        logger.debug("E-alanı bağlamı kurulamadı: centroid_cabin_mm yok (%s)", sorted(r0)[:6])
        return
    with _ctx_lock:
        _ctx = {
            "x": float(c[0]),
            "y": float(c[1]),
            "z": float(c[2]),
            "organ_id": int(organ_id if organ_id is not None else (r0.get("organ_id") or 1)),
            "model": _ad,
            "set_at": time.time(),
        }
        _ctx_nesli += 1
    logger.info(
        "E-alanı canlı bağlamı kuruldu: x=%.1f y=%.1f z=%.1f organ=%s",
        _ctx["x"],
        _ctx["y"],
        _ctx["z"],
        _ctx["organ_id"],
    )


def get_context() -> dict | None:
    with _ctx_lock:
        return dict(_ctx) if _ctx else None


def baglam_nesli() -> int:
    """O-A2-K.1: bağlamın şu anki nesli (her kurma/temizleme +1). Bkz. `temizle_degismediyse`."""
    with _ctx_lock:
        return _ctx_nesli


def temizle_degismediyse(nesil: int) -> bool:
    """O-A2-K.1: bağlamı YALNIZ `nesil`den beri kurulmadı/temizlenmediyse temizler (True). AI Pro döngüsü ÇIKTIĞI andaki nesli
    alır; çıkış ile kapanışı arasında yeni bir analiz bağlam kurduysa geç kapanış ona dokunmaz (False)."""
    global _ctx, _ctx_nesli
    with _ctx_lock:
        if _ctx_nesli != nesil:
            return False
        _ctx = None
        _ctx_nesli += 1
    odak_guncelle(None)
    _set_live(None)
    return True


def seans_basladi(tur: str = "", model: str | None = None) -> None:
    """D1.61 · B-1.25 — YENİ seans başlarken analiz bağlamı yalnız AYNI modelin araştırma AI Pro seansında KALIR.

    Bağlamı fantom/petri ANALİZİ kurar (bir tümör konumu). Ölçüldü (plan, 20 olayın 17'si): elle ya da kedi seansında
    bağlam duruyordu → E barı BAŞKA hedefin (önceki analizin) E'sini "● canlı" gösteriyordu. Modelsiz bağlam "fantom" sayılır
    (eski analiz ucu bağlamı modelsiz kurardı)."""
    global _ctx_nesli
    odak_guncelle(None)  # ODK6: önceki seansın ODAK E'si yeni seansa SIZMAZ (yeni döngü ilk sürüşte yazar)
    ctx = get_context()
    if ctx is None:
        return
    m = (model or "").strip().lower()
    if tur == "ai_pro" and m in ("fantom", "petri") and m == (ctx.get("model") or "fantom"):
        # C2-1.15: korunan bağlam artık YENİ seansındır → nesil artar (biten döngünün geç kapanışı onu silmesin).
        with _ctx_lock:
            _ctx_nesli += 1
        return
    logger.info("Canlı E bağlamı yeni seans başlangıcında temizlendi (tür=%s, model=%s)", tur or "-", m or "-")
    set_context([])


def seans_bitti() -> None:
    """D1.61: seans biterken (durdurma, acil durdurma) bağlam ve son değer TEMİZLENİR — sonraki seansa sızmaz."""
    set_context([])


def telemetry_inputs(coils: list[dict]) -> tuple[float | None, float, int]:
    """Canlı bobin listesinden (``achieved_B`` Tesla, ``duty_sum``, çalışan bobin sayısı).

    YALNIZ ÇALIŞAN bobinler sayılır: duran bobin alan üretmez, ortalamaya katılırsa
    B'yi yapay olarak düşürür. Çalışan yoksa (0.0, 0.0, 0) → çağıran E'yi sıfırlar.

    ⚠️ D1.76 (B-1.24): B yalnız alanı GERÇEKTEN ölçülen (`measuredFields`te `magneticMt` olan, D1.67: taze) bobinlerin
    ortalamasıdır. Ölçülmeyen bobinin `magneticMt`i 0.0 başlangıç değeridir; ortalamaya girerse B yapay düşer (7 bobin
    çalışırken yalnız bobin 6 ölçüyorsa 1,842 mT → 0,263 mT). Hiçbir bobin ölçmüyorsa B = None (Y6: ölçülmeyen '—').
    """
    run = [c for c in (coils or []) if c.get("running")]
    if not run:
        return 0.0, 0.0, 0
    olculen = [c for c in run if "magneticMt" in (c.get("measuredFields") or [])]
    b_t = (sum(float(c.get("magneticMt") or 0.0) for c in olculen) / len(olculen) / 1000.0) if olculen else None
    duty_sum = sum(float(c.get("dutyCycle") or 0.0) for c in run) / 100.0
    return b_t, duty_sum, len(run)


def compute(coils: list[dict]) -> dict | None:
    """Canlı bobin durumundan E değerlerini üret: ODAK değeri (ODK6) varsa planın CST E'si, yoksa None (Y369: vekil yol silindi —
    E uydurulmaz, arayüz barı göstermez)."""
    od = odak_degeri()
    return _odak_hesabi(od, coils) if od is not None else None


def _odak_hesabi(od: dict, coils: list[dict]) -> dict:
    """ODK6: ODAK planının CST E'si — bobinler çalışmıyorsa SIFIR (alan üretilmiyor). B / Σduty şeffaflık için telemetriden. `kaynak: "cst"` → arayüz "hesaplanan — CST + ölçülen B kalibrasyonu; E ölçülmedi" der; ODK10 `ortam` "kuyu" →
    "kuyu sıvısı içinde", "hava" / yok → "havada (ortamsız)"."""
    achieved_b, duty_sum, n = telemetry_inputs(coils)
    if n == 0:
        return {
            "healthy": 0.0,
            "cancer": 0.0,
            "avg": 0.0,
            "activeCoils": 0,
            "achievedB_T": 0.0,
            "dutySum": 0.0,
            "kaynak": "cst",
            "ortam": od.get("ortam"),
            "kip": od.get("kip"),
            "ts": time.time(),
        }
    degerler = [v for v in (od.get("cancer"), od.get("healthy")) if isinstance(v, (int, float))]
    return {
        "healthy": od.get("healthy"),
        "cancer": od.get("cancer"),
        "avg": (sum(degerler) / len(degerler)) if degerler else None,
        "activeCoils": n,
        "achievedB_T": achieved_b,
        "dutySum": duty_sum,
        "kaynak": "cst",
        "ortam": od.get("ortam"),
        "kip": od.get("kip"),
        "ts": time.time(),
    }


def get_live() -> dict | None:
    with _live_lock:
        return dict(_live) if _live else None


def _set_live(v: dict | None) -> None:
    global _live
    with _live_lock:
        _live = v


def start_loop(read_coils, is_session_active, yayinla=None) -> threading.Thread:
    """2 Hz arka plan döngüsü. `read_coils()` canlı bobin listesi, `is_session_active()` bool.

    Yalnız AKTİF seansta hesaplar — bar'da eski değeri canlıymış gibi göstermek YANILTICI olur (o durumda None yazılır).

    `yayinla(deger)` (Y212 · S-D67.13): her yeni hesap istemcilere iletilir; hesap bitince BİR KEZ None (bar gizlenir). WS
    bağlıyken istemci HTTP yoklamasını atlar — değer yalnız ilk tam snapshot'la gidiyor, seans boyunca bar 5 sn sonra
    "duraklandı" diyordu.
    """

    def _loop():
        yayinda = False
        while True:
            try:
                if is_session_active() and (get_context() or odak_degeri()):
                    deger = compute(read_coils())
                else:
                    deger = None
                _set_live(deger)
                if yayinla is not None and (deger is not None or yayinda):
                    yayinda = deger is not None
                    yayinla(deger)
            except Exception:
                dongu_hatasini_bildir("E-alanı döngü hatası", logger=logger, seviye=logging.DEBUG)
            time.sleep(TICK_S)

    t = threading.Thread(target=_loop, daemon=True, name="efield-live")
    t.start()
    return t
