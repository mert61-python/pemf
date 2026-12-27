# -*- coding: utf-8 -*-
"""`test_KP_sync_worker_bulut_senkron` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

from types import SimpleNamespace

import pytest


class _Sorgu:
    def __init__(self, fn):
        self._fn = fn

    def execute(self):
        return self._fn()


class _Istemci:
    """Supabase istemcisi yerine: `davranis(ad, params)` → data ya da istisna; tüm çağrılar kaydedilir."""

    def __init__(self, davranis=None):
        self.davranis = davranis or (lambda ad, params: [])
        self.rpc_cagri: list = []
        self.tablo_cagri: list = []

    def rpc(self, ad, params):
        self.rpc_cagri.append((ad, dict(params)))
        return _Sorgu(lambda: SimpleNamespace(data=self.davranis(ad, params)))

    def table(self, ad):
        istemci = self

        class _Tablo:
            def upsert(self, satir, on_conflict=None):
                istemci.tablo_cagri.append((ad, dict(satir), on_conflict))
                return _Sorgu(lambda: SimpleNamespace(data=[satir]))

        return _Tablo()


@pytest.fixture
def ortam(tmp_path, monkeypatch):
    from pemf_backend.network import auto_discovery, tunnel_manager
    from pemf_backend.security import secrets_manager

    monkeypatch.setenv("PEMF_DATA_DIR", str(tmp_path / "veri"))
    monkeypatch.setenv("APPDATA", str(tmp_path / "appdata"))
    monkeypatch.setenv("PEMF_API_PORT", "8131")
    monkeypatch.delenv("PEMF_CLOUD_PATIENT_SYNC", raising=False)
    monkeypatch.delenv("PEMF_RESET_PAIRING_CODE", raising=False)
    # KP1-IA.6: kimlik / eşleştirme kodu GERÇEK path_utils'ten; yalnız mevcut kurulumun kalıcı cihaz kimliği dosyası tohumlanır.
    kok = tmp_path / "veri" / "PEMF_GUI"
    kok.mkdir(parents=True)
    (kok / "device_id.txt").write_text("kp-cihaz", encoding="utf-8")
    gercek_kasa = secrets_manager.get_secret
    monkeypatch.setattr(
        secrets_manager,
        "get_secret",
        lambda ad, *a, **k: "kp-sir" if ad == "device_registry_secret" else gercek_kasa(ad, *a, **k),
    )
    monkeypatch.setattr(auto_discovery, "_get_local_ip", lambda *a, **k: "192.168.1.10")
    url = {"deger": ""}
    monkeypatch.setattr(tunnel_manager, "get_tunnel_url", lambda: url["deger"])
    return SimpleNamespace(url=url, tmp=tmp_path, kok=kok)


def _isci(istemci=None, interval=60):
    from pemf_backend.network.sync_worker import CloudSyncWorker

    w = CloudSyncWorker("", "", interval_sec=interval)
    w.supabase_url, w.supabase_key = "https://ornek.supabase.co", "anon-anahtar"
    w.client = istemci
    return w
