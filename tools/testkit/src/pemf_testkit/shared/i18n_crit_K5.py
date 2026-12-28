# -*- coding: utf-8 -*-
"""`test_i18n_crit_K5` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

from tools.i18n import common as ortak


def yorumsuz_ts(src: str) -> str:
    """Blok yorumlar (çok satırlı) ve satır yorumları soyulur. ⚠️ `//.*` re.S ile koşarsa DOSYA SONUNA kadar yutar (ölçüldü: kapı boş
    metinle karşılaştırıyordu) — iki ayrı geçiş. Dizgi içindeki `//` (URL) için satır yorumu yalnız tırnak / iki nokta sonrası değilse."""
    # I18NI-A2.5: dizgi farkında (dizgideki `/*` — ör. `'image/*'` — yorum başlangıcı SAYILMAZ; eskisi sonraki kodu yutuyordu)
    return ortak.ts_yorumsuz(src)
