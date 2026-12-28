# -*- coding: utf-8 -*-
"""`test_i18n_key_K3` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import re

from tools.i18n import common as ortak
from tools.i18n import pull as cikar


def _yorumsuz(metin: str, dosya: str) -> str:
    if dosya.endswith(".py"):
        return re.sub(r"(?m)^[ \t]*#.*$", "", metin)  # `\s*` boş satırı yutup satır numarasını kaydırırdı (ölçüldü)
    if dosya.endswith(".rs"):
        # çıkarıcının KENDİ soyucusu: yorumlar + `#[cfg(test)]` / `#[test]` bölgeleri boşluk (satır numarası korunur)
        soy, _ = cikar._rust_soy(metin)
        out = list(soy)
        for a, b in cikar._rust_test_bolgeleri(soy):
            for i in range(a, b):
                if out[i] != "\n":
                    out[i] = " "
        return "".join(out)
    # I18NI-A2.5: dizgi farkında soyucu (eski düzenli ifade `'image/*'` dizgisinden sonraki KODU bir sonraki `*/`'a dek yutuyordu)
    return ortak.ts_yorumsuz(metin)
