# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""DI2 (istem 98 · Y436) — DİJİTAL İKİZ v2 CANLI YAYINI (ana sunucu): WS aboneliği `{"type": "ikiz_abone", "acik": bool}` + döngü.

Abone varken (yalnız abonelere, `canli_alan` deseni — sayaçsız: soket başına tek abonelik, bağlantı kopunca düşer) sunucu yayınlar:
  * `ikiz_geometri` — abone olunca o istemciye; kalibrasyon kimliği değişince (`GEOMETRI_ARALIK_S`'de bir denetim) hepsine.
  * `ikiz_sensor`   — telemetri olayı YENİ MLX ölçümü getirdikçe, en çok `SENSOR_ARALIK_S` sıklıkta (≤ 10 Hz); cihaz yoksa / ölçüm yoksa hiç.
  * `ikiz_hedef`    — abone olunca o istemciye; değişince (`HEDEF_ARALIK_S`'de bir fark denetimi) hepsine.
Mevcut `snapshot` / `sensor_data` / 2 Hz durum / 1 Hz `alan_haritasi` DEĞİŞMEZ.

⚠️ OLAY VERİYOLU (hafıza "eşzamanlı abone yayımlayıcının iş parçacığında koşar"): `telemetri()` STM okuyucu iş parçacığında çağrılır →
YALNIZ kilit altında kopya + bayrak (µs); kurma / gönderme bu modülün KENDİ iş parçacığında. Abone yokken hiçbir şey saklanmaz.
YALNIZ GÖSTERİM: ACİL DURDUR / sürüş / keep-alive ile ortak kilit YOK; sağlayıcı hataları döngüyü öldürmez (günlük + sonraki tur).
"""

from __future__ import annotations

import logging
import threading
import time

from pemf_backend.common.dongu_guvenligi import dongu_hatasini_bildir
from pemf_backend.field import ikiz_veri

logger = logging.getLogger(__name__)

SENSOR_ARALIK_S = 0.1
HEDEF_ARALIK_S = 1.0
GEOMETRI_ARALIK_S = 5.0
TUR_GEOMETRI = "ikiz_geometri"
TUR_SENSOR = "ikiz_sensor"
TUR_HEDEF = "ikiz_hedef"


class IkizYayini:
    """`gonder(ileti, alicilar)` · `geometri()` → (gövde, kimlik) · `hedef()` → gövde · `sensor_baglami()` → (konumMm | None, modelMt | None)."""

    def __init__(self, gonder, geometri, hedef, sensor_baglami=None, saat=time.monotonic, duvar=time.time):
        self._gonder = gonder
        self._geometri = geometri
        self._hedef = hedef
        self._sensor_baglami = sensor_baglami or (lambda: (None, None))
        self._saat = saat
        self._duvar = duvar
        self._kilit = threading.Lock()
        self._uyandir = threading.Event()
        self._aboneler: list = []
        self._yeniler: list = []
        self._is: threading.Thread | None = None
        self._mlx: dict = {}
        self._akim: dict = {}
        self._sensor_yeni = False
        self._sensor_zaman = 0.0
        self._baglam = (None, None)
        self._son_sensor = -1e9
        self._son_hedef_tur = -1e9
        self._son_geo_tur = -1e9
        self._geo_kimlik = None
        self._hedef_ozet = None

    # ── abonelik ─────────────────────────────────────────────────────────────────────────────────
    def abone(self, istemci, acik: bool) -> None:
        with self._kilit:
            var = any(a is istemci for a in self._aboneler)
            if acik and not var:
                self._aboneler.append(istemci)
                self._yeniler.append(istemci)
            elif not acik and var:
                self._aboneler = [a for a in self._aboneler if a is not istemci]
                self._yeniler = [a for a in self._yeniler if a is not istemci]
            if not self._aboneler:
                self._mlx, self._akim, self._sensor_yeni = {}, {}, False
            if self._aboneler and self._is is None:
                self._is = threading.Thread(target=self._dongu, daemon=True, name="ikiz-yayini")
                self._is.start()
        self._uyandir.set()

    def abone_sayisi(self) -> int:
        with self._kilit:
            return len(self._aboneler)

    # ── telemetri (STM okuyucu iş parçacığı — yalnız kopya) ───────────────────────────────────────
    def telemetri(self, bobin: int, veri: dict) -> None:
        if not self._aboneler:  # kilitsiz hızlı yol: abone yokken iş yok (liste ataması atomik)
            return
        mlx = "magnetic_field" in veri or bool(veri.get("alan_dogrulanamadi"))
        akim = "current" in veri or bool(veri.get("akim_guvenilmez"))
        if not (mlx or akim):
            return
        with self._kilit:
            if akim:
                self._akim[int(bobin)] = (dict(veri), self._saat())
            if mlx:
                self._mlx[int(bobin)] = dict(veri)
                self._sensor_yeni = True
                self._sensor_zaman = self._duvar()
        if mlx:
            self._uyandir.set()

    # ── döngü ────────────────────────────────────────────────────────────────────────────────────
    def _dongu(self) -> None:
        while True:
            with self._kilit:
                if not self._aboneler:
                    self._is = None
                    self._geo_kimlik, self._hedef_ozet = None, None
                    return
            self._uyandir.clear()
            try:
                self.tur()
            except Exception:
                dongu_hatasini_bildir("İkiz yayını döngü hatası", logger=logger)
            # Bekleyen ölçüm varsa kısa (≤ 10 Hz sınırı), yoksa hedef aralığı — yeni ölçüm / abone `_uyandir` ile erken uyandırır
            # (LattePanda: boşta saniyede bir tur).
            self._uyandir.wait(SENSOR_ARALIK_S if self._sensor_yeni else HEDEF_ARALIK_S)

    def tur(self) -> None:
        """Bir tur: yeni abonelere geometri + hedef; zamanı gelen denetimler; yeni ölçüm varsa sensör."""
        simdi = self._saat()
        with self._kilit:
            yeniler, self._yeniler = self._yeniler, []
            alicilar = list(self._aboneler)
        if not alicilar:
            return
        if yeniler or simdi - self._son_geo_tur >= GEOMETRI_ARALIK_S:
            self._son_geo_tur = simdi
            govde, kimlik = self._geometri()
            if kimlik != self._geo_kimlik:
                self._geo_kimlik = kimlik
                self._gonder({"type": TUR_GEOMETRI, "data": govde}, alicilar)
            elif yeniler:
                self._gonder({"type": TUR_GEOMETRI, "data": govde}, yeniler)
        if yeniler or simdi - self._son_hedef_tur >= HEDEF_ARALIK_S:
            self._son_hedef_tur = simdi
            try:  # konum seans kaydından (DB) okunur — okunamazsa sensör akışı konumsuz sürer, hedef yine gider
                self._baglam = self._sensor_baglami()
            except Exception:
                dongu_hatasini_bildir("İkiz yayını: sensör konumu okunamadı", logger=logger, seviye=logging.WARNING)
                self._baglam = (None, None)
            govde = self._hedef()
            oz = ikiz_veri.ozet(govde)
            if oz != self._hedef_ozet:
                self._hedef_ozet = oz
                self._gonder({"type": TUR_HEDEF, "data": govde}, alicilar)
            elif yeniler:
                self._gonder({"type": TUR_HEDEF, "data": govde}, yeniler)
        if simdi - self._son_sensor < SENSOR_ARALIK_S:
            return
        with self._kilit:
            if not self._sensor_yeni:
                return
            self._sensor_yeni = False
            mlx, akim, zaman = dict(self._mlx), dict(self._akim), self._sensor_zaman
        self._son_sensor = simdi
        konum, model = self._baglam
        govde = ikiz_veri.sensor_verisi(mlx, akim, simdi, zaman, konum_mm=konum, model_mt=model)
        self._gonder({"type": TUR_SENSOR, "data": govde}, alicilar)
