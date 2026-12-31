# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""Ağır torch modelinin KENDİ iş parçacığı: model orada yüklenir, koşar ve bırakılır (2.4.5 YT-16).

ÖLÇÜLDÜ (01-01-2027, torch 2.1.2 CPU, Windows, gerçek yara modeli): torch'un bellek ayırıcısı (mimalloc) bir bloğu yalnız onu AYIRAN iş
parçacığı eliyle işletim sistemine geri verir. Model bir istek iş parçacığında yüklenip başkasında bırakılınca tek canlı tensör kalmadığı hâlde
süreç 3,54 GB'tan 2,94'e iniyordu; ayıran iş parçacığı bitince de öyle. Hepsi aynı iş parçacığında olunca 0,66 GB. ONNX modellerinde bu yok.
"""

from __future__ import annotations

import contextvars
import logging
import queue
import sys
import threading
import time
from collections.abc import Callable
from concurrent.futures import Future

from pemf_ai import loading_gc

#: `return_memory`: tur sayısı, turlar arası bekleme ve ayırmayı tetikleyen boy (float32 öğe).
TURNS = 4
WAIT_S = 1.0
PROBE = 20_000_000


class ModelThread:
    """Tek iş parçacığı; ilk işte açılır, süreçle ölür (daemon: süren analiz programın kapanmasını bekletmez)."""

    def __init__(self, name: str) -> None:
        self._name = name
        self._jobs: queue.SimpleQueue = queue.SimpleQueue()
        self._thread: threading.Thread | None = None
        self._starting = threading.Lock()

    def run(self, fn: Callable, *args, **kwargs):
        """`fn`'i modelin iş parçacığında koşar, sonucunu (ya da hatasını) çağırana verir. Çağıranın bağlamı (dil) taşınır."""
        if threading.current_thread() is self._thread:
            return fn(*args, **kwargs)
        done: Future = Future()
        with self._starting:
            if self._thread is None:
                self._thread = threading.Thread(target=self._loop, name=self._name, daemon=True)
                self._thread.start()
        self._jobs.put((done, contextvars.copy_context(), fn, args, kwargs))
        return done.result()

    def release(self, cache: dict, key: str, lock) -> bool:
        """`cache[key]` modelini bırakır, belleğini işletim sistemine geri verdirir. Model yoksa ya da `lock` tutuluyorsa (analiz / yükleme
        sürüyor) hiçbir şey yapmaz → False; kilit BEKLENMEZ, çağıran zamanlayıcı sonra yeniden dener. Bellek kilit dışında geri verdirilir."""
        if not lock.acquire(blocking=False):
            return False
        try:
            if not self.run(_drop, cache, key):
                return False
        finally:
            lock.release()
        torch = sys.modules.get("torch")  # burada İÇE AKTARILMAZ (A9)
        if torch is not None:
            try:
                if torch.cuda.is_available():
                    torch.cuda.empty_cache()
            except Exception as error:  # bırakma bir kolaylık: CUDA hatası onu düşürmez
                logging.getLogger("pemf.model").warning("Model bırakıldı ama CUDA önbelleği boşaltılamadı: %s", error)
            self.run(return_memory, torch, lock.locked)
        return True

    def _loop(self) -> None:
        while True:
            self._one(*self._jobs.get())

    @staticmethod
    def _one(done: Future, context: contextvars.Context, fn: Callable, args: tuple, kwargs: dict) -> None:
        # Ayrı işlev: sıradaki iş beklenirken modele ya da görüntüye başvuru kalmaz.
        try:
            result = context.run(fn, *args, **kwargs)
        except BaseException as error:  # çağırana taşınır; iş parçacığı yaşar
            done.set_exception(error)
        else:
            done.set_result(result)


def _drop(cache: dict, key: str) -> bool:
    if cache.pop(key, None) is None:
        return False
    loading_gc.collect()  # model başvuru döngüsü taşır ve yüklemede dondurulmuştur: yalnız sayaçla bellekten çıkmaz
    return True


def return_memory(torch, stop: Callable[[], bool] = lambda: False) -> None:
    """Bırakılan modelin belleğini işletim sistemine geri verdirir; modelin iş parçacığında çağrılır.

    Ayırıcı serbest bloğu kısa bir gecikmeden sonra, ancak SONRAKİ büyük ayırmada geri verir: bekle + ayır turları. `stop` doğruysa
    (yeni analiz bekliyor) durur, bellek zaten yeniden kullanılacak."""
    for _ in range(TURNS):
        time.sleep(WAIT_S)
        if stop():
            return
        torch.empty(PROBE)
