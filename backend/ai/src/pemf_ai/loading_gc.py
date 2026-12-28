# -*- coding: utf-8 -*-
"""Ağır model yüklenirken çöp toplamanın (gc) süreci DURAKLATMAMASI.

ÖLÇÜLDÜ (28-12, yara modeli, sunucu aynı süreçte): yükleme ~500 bin nesne üretir; Python her seferinde bütün yığını tarayan tam toplama
yapar ve o sırada HİÇBİR iş parçacığı çalışamaz — ACİL DURDUR yanıtı dahil. 6 duraklama, en uzunu 193 ms (test sürecinde ~0,5 sn);
toplama kapalıyken 50 ms'yi aşan bekleme YOK, yükleme de kısalıyor (15,3 → 13,7 sn).

Yükleme bitince nesneler `gc.freeze` ile taranmayan bölüme alınır: yoksa hemen ardından gelen ilk tam toplama hepsini bir kez tarardı
(~300 ms). Dondurulan nesne başvurusu bitince yine silinir; yalnız DÖNGÜSEL çöp beklerdi → onu gerçekten toplamak isteyen `collect()`
kullanır (yara modelini bırakma, SQLCipher yetim tutamaçları)."""

from __future__ import annotations

import gc
from contextlib import contextmanager


@contextmanager
def quiet():
    """Blok boyunca otomatik toplama yok; başarıyla biterse o ana dek yaşayan nesneler artık taranmaz."""
    was_enabled = gc.isenabled()
    gc.disable()
    try:
        yield
        gc.freeze()
    finally:
        if was_enabled:
            gc.enable()


def collect() -> int:
    """Dondurulanlar DAHİL tam toplama → toplanan nesne sayısı."""
    gc.unfreeze()
    return gc.collect()
