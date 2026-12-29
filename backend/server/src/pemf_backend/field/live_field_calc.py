# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""GA (istem 53) A2 — CANLI 3B ALAN HESAPÇISI: AYRI SÜREÇTE (`PEMF_Backend.exe --alt-surec canli-alan`, `pemf_backend.common.subprocesses`) koşar;
ana sunucu (`pemf_backend.field.live_field`) her saniye çalışan bobinleri yollar, bu süreç haritayı döndürür.

FİZİK TEK KAYNAK (PLAN §6.1): ürünün kalibre alan modeli `pemf_ai.focus.field.AlanModeli` — veri kökündeki kalibrasyon (`kabin_kalibrasyonu/
alan_kalibrasyonu.json`, HER istekte okunur: ODK-B'de değişirse görünüm yenisini kullanır, kod değişmez) + AI model katmanındaki birim
alan tablosu (Y282). YALNIZ GÖSTERİM — hiçbir sürüş kararı bundan alınmaz.

IZGARA: cam içi, 20 mm, merkezli (kabin çerçevesi — backend: orijin cam içi merkez, +X önden bakanın SOLU, +Y yukarı, +Z arkaya); en alt
katman taban camının 5 mm üstü (plaka sıvı ortası, `sample.json` `sivi_orta_mm`). Birim alan + Gram matrisi kalibrasyon başına BİR kez;
her güncellemede yalnız dalga (duty → genlik, faz, frekansa göre RL biçimi) × Gram (`alan.gram_tepe`). Farklı frekanslar: ortak pencere
(`alan.ortak_dalga`, ölçüm GA.md). Tablo dışı nokta = YOK (255). Bobinler + kalibrasyon DEĞİŞMEDİYSE son sonuç (hesap yok).

İSTEK: `{"bobinler": [[bobin, frekans_hz, duty_oran, faz_derece], …]}` (boş değil — `sifir` ana sunucuda). YANIT (`alan_haritasi` verisi,
sürüm 1): durum · zaman · kalibrasyon kimliği · modelTahmini (her zaman True) · ızgara (kök / adım / boyut / çerçeve) · değer (8 bit,
base64, C sırası x-y-z, 255 = tablo dışı) × ölçek; ızgarada cam iç ölçüsü `camIc` (mm) (mT / kademe) · en yüksek değer + yeri · bobinler · uyarılar · hesapMs. Kalibrasyon /
tablo yoksa durum kodu (`pemf_ai.focus.field.KalibrasyonHatasi` kodları, `modelYok`, `modelBozuk`) — ÇÖKME YOK.
KK1 g (B11): istekte `nokta` (kabin mm) varsa yanıt `nokta` = {"konum", "mT"} taşır — Y308 seans detayının fiziğiyle AYNI
(`sensor_pos.nokta_tahmini`); tablo dışı / model yok → mT None.
TY2b (istem 85 · Y404): istekte `kip` (bit c = bobin c+1 tek yönlü — Kontrol ⚡ Sürüş Kipi, yalnız çalışan bobinler) varsa o bobinler TEK
YÖNLÜ alan modeliyle (`AlanModeli(bipolar=…)`, karışık dahil) çizilir; tek yönlü eğri yok / bozuk → `tekYonluEgriYok` / `tekYonluEgriBozuk`
(çift yönlü harita ÇİZİLMEZ). `kip` yok / 0 → hesap ESKİSİYLE BİREBİR.
"""

from __future__ import annotations

import base64
import functools
import sys
import time

import numpy as np

SURUM = 1
ADIM_MM = 20.0
#: 8 bit kodlama: 0..254 = değer / ölçek, 255 = tablo dışı (gösterilmez).
KADEME = 254
YOK = 255
N_BOBIN = 7
#: Ölçülen duty → genlik eğrisi 0..0,5 (`alan.DUTY_AZAMI`); üstü modelde 0,5 sayılır → uyarı.
DUTY_MODEL_AZAMI = 0.5


def durum(kod: str, **ek) -> dict:
    return {"surum": SURUM, "durum": kod, "zaman": time.time(), "modelTahmini": True, **ek}


def izgara(cam_mm) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Cam içi ölçüleri (3,) mm → (kök (3,), boyut (3,), noktalar (N, 3)) — merkezli, `ADIM_MM` aralıklı, hepsi cam İÇİNDE."""
    cam = np.asarray(cam_mm, dtype=float)
    boyut = (np.floor(cam / ADIM_MM + 1e-9) + 1).astype(int)
    kok = -(boyut - 1) / 2.0 * ADIM_MM
    eks = [kok[i] + np.arange(boyut[i]) * ADIM_MM for i in range(3)]
    P = np.stack(np.meshgrid(*eks, indexing="ij"), axis=-1).reshape(-1, 3)
    return kok, boyut, P


def tablo_icinde(A, P) -> np.ndarray:
    """Noktalar (backend) CST birim alan tablosunun İÇİNDE mi — dışındakiler ara değerlemede kenara kırpılır → gösterilmez."""
    from pemf_ai.focus.field import backend_to_olcum

    Pc = A.olcum_to_cst(backend_to_olcum(P))
    alt = np.asarray(A.tablo["kok"], dtype=float)
    ust = alt + (np.asarray(A.tablo["boyut"]) - 1) * float(A.tablo["adim"])
    return np.all((Pc >= alt - 1e-6) & (Pc <= ust + 1e-6), axis=-1)


def kodla(tepe: np.ndarray, ic: np.ndarray) -> tuple[str, float]:
    """Tam ızgara tepe |B| (N,) mT + tablo içi maskesi → (base64 8 bit, ölçek mT / kademe). Tablo dışı = `YOK`."""
    kod = np.full(len(ic), YOK, dtype=np.uint8)
    enb = float(tepe[ic].max()) if ic.any() else 0.0
    olcek = enb / KADEME if enb > 0 else 0.0
    kod[ic] = np.clip(np.rint(tepe[ic] / olcek), 0, KADEME).astype(np.uint8) if olcek > 0 else 0
    return base64.b64encode(kod.tobytes()).decode("ascii"), olcek


def bobin_modelleri(bobinler, modeller: dict) -> list:
    """FT1 (istem 92): her bobinin alanı KENDİ sürüş frekansının tablosundan (`AlanModeli.tablo`) — bobin c → o frekansın modeli;
    sürülmeyen bobin (dalgası 0) en düşük frekansın modeli (bugünkü tek tablo yolu)."""
    sec = [modeller[min(modeller)]] * N_BOBIN
    for b, f, _, _ in bobinler:
        if 1 <= b <= N_BOBIN:
            sec[b - 1] = modeller[f]
    return sec


def karma_alan(sec: list, P) -> np.ndarray:
    """Bobin başına seçilen modellerle M (n, 3, 7): bütün bobinler AYNI tabloda → tek `alan` çağrısı (bugünkü yol); farklı tablodaki
    bobinin sütunu kendi modelinden (kalibrasyon ortak — alan frekanstan değil yalnız tablodan değişir)."""
    M = sec[0].alan(P)
    for c, A in enumerate(sec):
        if A.tablo_kimlik != sec[0].tablo_kimlik:
            M[:, :, c] = A.alan(P)[:, :, c]
    return M


def varsayilan_model(f_hz: float, bipolar=None):
    """Veri kökündeki kalibrasyonla frekans başına alan modeli (ODAK ile AYNI önbellek: `oneri.alan_modeli`). TY2b: `bipolar` (7,) bobin
    başına sürüş kipi — None → çift yönlü (çağrı ESKİSİYLE BİREBİR)."""
    from pemf_ai.focus import recommend as odak_oneri

    from pemf_backend.common.path_utils import get_app_data_directory

    if bipolar is None:
        return odak_oneri.alan_modeli(get_app_data_directory(), f_hz)
    return odak_oneri.alan_modeli(get_app_data_directory(), f_hz, bipolar=bipolar)


def surus_kipi(kip) -> tuple | None:
    """TY2b: istekteki kip maskesi (bit c = bobin c+1 tek yönlü; ana sunucu yalnız ÇALIŞAN bobinlerin bitini yollar) → `AlanModeli` bobin
    başına kip; yok / 0 / yalnız donanımda zaten tek yönlü bobinler (6–7) → None (çift yönlü, eski hesap BİREBİR). Geçersiz → ValueError
    (yanıt `hata`; yanlış kipte harita çizilmez)."""
    from pemf_ai.focus.field import BIPOLAR

    m = int(kip or 0)
    if not 0 <= m <= (1 << N_BOBIN) - 1:
        raise ValueError(m)  # yanıt yalnız tür adını taşır (`{"hata": "ValueError"}`)
    bip = tuple(h and not (m >> c) & 1 for c, h in enumerate(BIPOLAR))
    return None if bip == tuple(BIPOLAR) else bip


class Hesapci:
    """İstek → harita. `model_saglayici(f_hz)` → `AlanModeli` (kalibrasyon / tablo hataları fırlatır)."""

    def __init__(self, model_saglayici=None):
        self._model = model_saglayici or varsayilan_model
        self._izgara: dict | None = None
        self._son_anahtar = None
        self._son: dict | None = None
        self._nokta_anahtar = None
        self._nokta_mt: float | None = None

    def isle(self, istek: dict) -> dict:
        from pemf_ai.focus.field import KalibrasyonHatasi

        from pemf_backend.ai.model_downloader import ModelButunlukHatasi

        bobinler = [(int(b), float(f), float(d), float(p)) for b, f, d, p in istek["bobinler"]]
        frekanslar = sorted({f for _, f, _, _ in bobinler})
        bip = surus_kipi(istek.get("kip"))  # TY2b: Kontrol ⚡ Sürüş Kipi (tek yönlü bobinler tek yönlü modelle)
        model = self._model if bip is None else functools.partial(self._model, bipolar=bip)
        try:
            modeller = {f: model(f) for f in frekanslar}
        except KalibrasyonHatasi as e:
            return durum(e.kod)
        except FileNotFoundError:
            return durum("modelYok")
        except ModelButunlukHatasi:
            return durum("modelBozuk")
        kimlik = str(modeller[frekanslar[0]].kimlik).split("@", 1)[0]
        sec = bobin_modelleri(bobinler, modeller)
        # FT1: Gram / sonuç önbelleği bobin başına TABLO atamasıyla anahtarlı (frekans tabloları varken başka tabloyla kurulmuş Gram kullanılmaz)
        izgara_anahtari = (kimlik, tuple(A.tablo_kimlik for A in sec))
        anahtar = (izgara_anahtari, tuple(bobinler))
        if anahtar != self._son_anahtar or self._son is None:
            self._son = self._hesapla(kimlik, izgara_anahtari, bobinler, modeller, sec)
            self._son_anahtar = anahtar
        if istek.get("nokta") is None:
            return self._son
        return dict(self._son, nokta=self._nokta(istek["nokta"], kimlik, bobinler, model))

    def _nokta(self, P, kimlik: str, bobinler, model) -> dict:
        """KK1 g: sensör konumunda model tepe |B| (mT) — bobinler / kalibrasyon / nokta değişmediyse son değer (hesap yok). TY2b: haritayla
        AYNI sürüş kipinin modeli (`kimlik` kipi taşır)."""
        P = [round(float(v), 1) for v in P]
        anahtar = (kimlik, tuple(bobinler), tuple(P))
        if anahtar != self._nokta_anahtar:
            from pemf_backend.cabin.sensor_pos import nokta_tahmini

            self._nokta_mt = nokta_tahmini(P, bobinler, model)
            self._nokta_anahtar = anahtar
        return {"konum": P, "mT": self._nokta_mt}

    def _izgara_al(self, anahtar, sec: list) -> dict:
        if self._izgara is None or self._izgara["kimlik"] != anahtar:
            from pemf_ai.focus.field import gram

            A = sec[0]
            kok, boyut, P = izgara(A.cam)
            ic = tablo_icinde(A, P)
            self._izgara = {
                "kimlik": anahtar,
                "kok": kok,
                "boyut": boyut,
                "cam": np.asarray(A.cam, dtype=float),
                "P": P,
                "ic": ic,
                "G": gram(karma_alan(sec, P[ic])),
            }
        return self._izgara

    def _hesapla(self, kimlik: str, izgara_anahtari, bobinler, modeller, sec: list) -> dict:
        from pemf_ai.focus.field import FREKANSLAR, gram_tepe, ortak_dalga

        t0 = time.perf_counter()
        Z = self._izgara_al(izgara_anahtari, sec)
        parcalar = []
        for f, A in sorted(modeller.items()):
            duty, faz = np.zeros(N_BOBIN), np.zeros(N_BOBIN)
            for b, fb, d, p in bobinler:
                if fb == f:
                    duty[b - 1], faz[b - 1] = d, p
            parcalar.append((f, A.td_dalga_faz(duty, faz)))
        tepe = np.zeros(len(Z["P"]))
        tepe[Z["ic"]] = gram_tepe(Z["G"], ortak_dalga(parcalar))
        deger, olcek = kodla(tepe, Z["ic"])
        uyari = []
        if any(d > DUTY_MODEL_AZAMI for _, _, d, _ in bobinler):
            uyari.append("dutyKirpildi")
        if any(not (min(FREKANSLAR) <= f <= max(FREKANSLAR)) for f in modeller):
            uyari.append("frekansKalibrasyonDisi")
        en = None
        if Z["ic"].any():
            i = int(np.argmax(np.where(Z["ic"], tepe, -1.0)))
            en = {"mT": round(float(tepe[i]), 4), "konum": [round(float(v), 1) for v in Z["P"][i]]}
        return durum(
            "tamam",
            kalibrasyon=kimlik,
            izgara={
                "kok": [round(float(v), 3) for v in Z["kok"]],
                "adim": ADIM_MM,
                "boyut": [int(v) for v in Z["boyut"]],
                "cerceve": "kabin",
                "camIc": [round(float(v), 1) for v in Z["cam"]],
            },
            deger=deger,
            olcek=olcek,
            yok=YOK,
            enYuksek=en,
            bobinler=[{"bobin": b, "frekans": f, "duty": d, "faz": p} for b, f, d, p in bobinler],
            uyarilar=uyari,
            hesapMs=round((time.perf_counter() - t0) * 1000.0, 1),
        )


def main(argv: list[str] | None = None, girdi=None, cikti=None) -> int:
    """Alt süreç girişi. Protokol akışı korunur: kütüphanelerin `print`i protokolü bozmasın diye `sys.stdout` stderr'e yönlenir."""
    from pemf_backend.common.subprocesses import json_satir_dongusu

    cikti = sys.stdout if cikti is None else cikti
    sys.stdout = sys.stderr
    return json_satir_dongusu(Hesapci().isle, girdi, cikti)
