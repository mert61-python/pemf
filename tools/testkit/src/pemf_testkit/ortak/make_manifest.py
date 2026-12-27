# -*- coding: utf-8 -*-
"""`test_make_manifest` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

ONCEKI = {
    "schema": 2,
    "version": "1.8.0",
    "tag": "client-app-v1.8.0",
    "launcher": {"version": "1.9.15", "url": "https://x/setup.exe", "sha256": "a" * 64, "size": 1},
    "_mobile_note": "APK oto-guncelleme aciklamasi",
    "mobile": {
        "android": {"version": "2.3.7", "versionCode": 14, "url": "https://x/app.apk", "sha256": "b" * 64, "size": 2}
    },
    "layers": {
        "win-x64": {
            "rollout": 100,
            "app": {"url": "https://x/base-app.zip", "sha256": "c" * 64, "size": 3, "kind": "zip"},
            "deps": {"url": "https://x/base-deps.zip", "sha256": "d" * 64, "size": 4, "kind": "zip"},
        }
    },
    "runtimes": {"win-x64": {"url": "https://x/base.zip", "sha256": "e" * 64, "size": 5, "kind": "zip"}},
    "models": {},
    "profiles": {},
    "base": {"url": "https://x/base.zip", "sha256": "e" * 64, "size": 5, "kind": "zip"},
}
