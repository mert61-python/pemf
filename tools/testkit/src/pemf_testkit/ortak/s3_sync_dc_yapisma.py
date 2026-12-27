# -*- coding: utf-8 -*-
"""`test_s3_sync_dc_yapisma` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

STREAK = 8  # SYNC_MISMATCH_STREAK — C ile aynı


class _SyncModel:
    """firmware syncPulseISR + ddsTimerISR kilit mantığının birebir Python modeli.

    2. tur [4.3] (2026-08-20): modele `active` eklendi — GERÇEK C'de ddsTimerISR `!s_active`
    iken tick'i İLERLETMEZ (natural_wrap üretilemez) ve düzeltmeyle syncPulseISR pasifken
    darbeyi tamamen YOK SAYAR (ne sayar ne latch'ler). `pasif_darbe_latchler=True` ESKİ
    (kusurlu) C semantiğini modeller — ayrıştırıcı test modelin gerçekten fark ölçtüğünü kanıtlar."""

    def __init__(self, tpp: int, pasif_darbe_latchler: bool = False):
        self.tpp = tpp
        self.tick = 0
        self.natural_wrap = False
        self.early_streak = 0
        self.sync_disabled = False
        self.locked = 0
        self.ignored = 0
        self.active = True  # mevcut testler aktif seansı modeller — davranışları değişmez
        self.awaiting_acquire = False  # E4: seans başı/freq değişimi → ilk darbe faz kilidini EDİNİR
        self._pasif_darbe_latchler = pasif_darbe_latchler

    def timer_tick(self):
        """ddsTimerISR: 50 kHz sayaç; tpp'ye ulaşınca doğal wrap. PASİFKEN İLERLEMEZ (gerçek C)."""
        if not self.active:
            return
        self.tick += 1
        if self.tick >= self.tpp:
            self.tick = 0
            self.natural_wrap = True

    def stop(self):
        """_stopPWM eşdeğeri: çıkış kapanır; s_tick/streak/latch DURUMU KALIR (gerçek C)."""
        self.active = False

    def start(self, tpp: int):
        """_beginOutput→_updatePWM eşdeğeri: parametre uygula + aktif et.
        Latch reset yalnız GERÇEK freq değişiminde (update_pwm kuralı aynen).
        E4: _beginOutput edinimi KOŞULSUZ armlar (aynı-freq restart freqChanged=false olsa da)."""
        self.update_pwm(tpp)
        self.awaiting_acquire = True  # _beginOutput'taki koşulsuz arm
        self.active = True

    def sync_pulse(self):
        """syncPulseISR: STM PB1 darbesi geldi."""
        if not self.active and not self._pasif_darbe_latchler:
            return  # [4.3] düzeltmesi: pasifken darbe SAYILMAZ ve LATCH BİRİKMEZ
        if self.sync_disabled:
            return
        if self.awaiting_acquire:
            # E4: İLK-DARBE FAZ EDİNİMİ — darbe nerede gelirse gelsin s_tick=0 ile kilidi EDİN.
            # Kapılardan SONRA (HG-3/[4.3] korunur); tolerans dalından ÖNCE (orta-periyot da edinir).
            self.awaiting_acquire = False
            self.natural_wrap = False
            self.early_streak = 0
            self.tick = 0
            self.locked += 1
            return
        tol = self.tpp // 50 + 2
        t = self.tick
        if t <= tol:
            if self.natural_wrap:
                self.early_streak = 0
                self.natural_wrap = False
            else:
                self.early_streak += 1
                if self.early_streak >= STREAK:
                    self.sync_disabled = True
            self.tick = 0
            self.locked += 1
        elif t >= self.tpp - tol:
            self.early_streak = 0
            self.natural_wrap = False
            self.tick = 0
            self.locked += 1
        else:
            self.ignored += 1

    def update_pwm(self, tpp: int):
        """_updatePWM eşdeğeri — latch reset YALNIZ gerçek freq değişiminde (review düzeltmesi).
        Eski koşulsuz reset, aktifken gelen her set_params/keepalive'ın streak'i bölüp latch'in
        hiç oluşmamasına izin veriyordu."""
        freq_changed = tpp != self.tpp
        self.tpp = tpp
        if freq_changed:
            self.sync_disabled = False
            self.early_streak = 0
            self.natural_wrap = False
            self.awaiting_acquire = True  # E4: yeni frekans → faz kilidini yeniden EDİN
