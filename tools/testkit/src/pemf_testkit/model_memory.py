# -*- coding: utf-8 -*-
"""DS-19 (INC-M-3 (6)): gerçek ağırlık yükleyen test dosyası bitince süreç boyu model önbellekleri boşaltılır.

ÖLÇÜLDÜ (R3, 26-12): gerçek model dosyaları tek işçide koşar (`xdist_group.GERCEK_MODEL_DOSYALARI`) ve o işçi 12,2 GB'a çıkıyordu; ürün
yüklediği her modeli süreç boyunca tutar (sahada doğru: ikinci analiz hızlı), testte 26 dosyanın modelleri üst üste biniyordu. 16 GB'lık CI
koşucusunda bu, aynı anda koşan ilgisiz testi 9–10 dk duraklatıyordu. Önbellek yalnız DOSYA sınırında boşalır: aynı dosyanın testleri
modeli paylaşmayı sürdürür.
"""

from __future__ import annotations

import gc
import sys

#: Modül düzeyi model önbelleklerinin adları (sözlük). `pemf_ai*` paketlerinde ve AI router'ında aranır.
CACHE_NAMES = ("_XAI_PT_CACHE", "_PREDICTOR_CACHE", "_cache", "_models")
_ROUTER = "pemf_backend.api.ai_router"


def _caches() -> list[tuple[str, dict]]:
    found = []
    for name, module in list(sys.modules.items()):
        if name == _ROUTER or name.split(".", 1)[0] in ("pemf_ai", "pemf_ai_service"):
            for attr in CACHE_NAMES:
                cache = getattr(module, "__dict__", {}).get(attr)
                if isinstance(cache, dict):
                    found.append((f"{name}.{attr}", cache))
    return found


def release() -> list[str]:
    """Yüklü model önbelleklerini boşaltır; boşalan önbelleklerin adını döndürür (hiçbiri dolu değilse toplama da yapılmaz)."""
    full = [(name, cache) for name, cache in _caches() if cache]
    for _name, cache in full:
        cache.clear()
    if full:
        gc.unfreeze()  # yara modeli yüklemesi nesneleri dondurur (`pemf_ai.loading_gc`); donmuş nesne toplanmaz
        gc.collect()
    return sorted(name for name, _cache in full)


def release_after(path: str, next_path: str | None) -> list[str]:
    """`path` gerçek model dosyasıysa ve sıradaki test başka dosyadaysa boşaltır."""
    from pemf_testkit.xdist_group import GERCEK_MODEL_DOSYALARI

    if path == next_path or path not in GERCEK_MODEL_DOSYALARI:
        return []
    return release()
