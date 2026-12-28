# -*- coding: utf-8 -*-
"""`test_KD3a_verify_2cm_AIPro_100Hz_gate_action` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations


# ── 3. B-KD3a.1 durum ucunda kapının FİZİKSEL eylemi ───────────────────────────────────────────────────────────
def _meta(kod: str, surulebilir: bool = False) -> dict:
    return {
        "method": "sabit_duzlem",
        "targets": [],
        "pemf_kapisi": {
            "surulebilir": surulebilir,
            "nedenler": [kod],
            "mesajlar": [{"kod": kod, "metin": "hocanın metni"}],
            "eylem": "hocanın metni",
        },
    }
