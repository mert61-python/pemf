# -*- coding: utf-8 -*-
"""LE1 f (istem 68 · koordinatör canlı denetimi 2026-11-26 S1 + S2) — Supabase eşleştirme sertleştirmesi: DEPO SQL'i + yayındaki
istemcilerle UYUM + `--denetim` yeni değişmezleri + cihaz tarafı (sır özeti, kod çakışması, yeni kurulumda rastgele kimlik).

ÖLÇÜLEN (canlı, salt okur — `DENETIM\\SUPABASE-DENETIM-2026-11-26.md`): S1 `resolve_device(p_code, p_device_id)` yalnız `p_device_id`
ile (kodsuz, sırsız) tünel adresini veriyordu; `device_id` = MAC (gizli değil). S2 A-30 tekil kod dizini canlıda yok.
KURAL: kimlikle çözümleme eşleştirmede telefona verilen SIRRI ister (cihaz bulut sırrı telefona VERİLMEZ; bulut yalnız SHA-256
özetini tutar) · kod büyük / küçük harf duyarsız TEKİL · kodla ilk eşleştirme AYNEN (yayındaki istemciler adlı parametreyle çağırır)
· yeni kurulumda `device_id` rastgele (≥ 128 bit), mevcut kimlik DEĞİŞMEZ (Y14). Canlıya YALNIZ LE2 5 (Y333).
GERÇEK: SQL dosyası metni (Postgres yok — yapı + değişmez), `tools/dev/supabase_sql.py` denetimi (sahte EN ALT: `urlopen`),
`pemf_backend.security.pairing` + `/api/auth/exchange` (TestClient), `sync_worker` kayıt yolu (sahte EN ALT: Supabase istemcisi).
"""

from __future__ import annotations

import hashlib
import importlib.util
import json
import re
from pathlib import Path

import pytest

from pemf_testkit import kok

_KOK = kok()
SQL = _KOK / "infra" / "supabase" / "pairing_secret_unique_code.sql"
ESKI = _KOK / "infra" / "supabase" / "device_code_8_chars.sql"  # canlıdaki (Y305) tanımın depo eşi


def _tek(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip().lower()


def _govde(dosya: Path) -> str:
    """Yorum satırları atılmış, boşlukları tekleştirilmiş SQL (geri alma yorum bloğu SAYILMAZ)."""
    return _tek("\n".join(s for s in dosya.read_text(encoding="utf-8").splitlines() if not s.lstrip().startswith("--")))


# ── uyum: yayındaki istemciler (APK 2.3.36 / web / 1.9.53) bozulmaz ─────────────────────────────────────────────────────────────


def test_KRITIK_uyum_resolve_device_ADLI_parametreler_ve_donus_tablosu_AYNI():
    g, e = _govde(SQL), _govde(ESKI)
    assert (
        "create or replace function public.resolve_device(p_code text default null, p_device_id text default null, p_sir text default null)"
        in g
    )
    donus = "returns table (device_id text, name text, tunnel_url text, local_ip text, last_seen timestamptz)"
    assert donus in g and donus in e, "dönüş tablosu değişti — istemci `rowToRemoteDevice` kırılır"


def test_KRITIK_uyum_KOD_yolu_birebir_ayni_30_gun_ve_6_8_karakter():
    g = _govde(SQL)
    assert "d.last_seen > now() - interval '30 days'" in g
    assert "(p_code is not null and length(p_code) in (6, 8) and upper(d.pairing_code) = upper(p_code))" in g
    assert "order by d.last_seen desc limit 1" in g


def test_KRITIK_uyum_ESKI_iki_parametreli_asiri_yukleme_KALDIRILIR_PGRST203_yok():
    g = _govde(SQL)
    dusur = g.index("drop function if exists public.resolve_device(text, text);")
    assert dusur < g.index("create or replace function public.resolve_device("), (
        "eski aşırı yükleme yeni tanımdan SONRA düşüyor"
    )
    assert g.startswith("begin;") and g.endswith("commit;"), "tek işlem değil — yarım değişiklik kalabilir"


def test_KRITIK_S1_kimlik_yolu_SIR_ister_ozet_karsilastirmasi():
    g = _govde(SQL)
    kimlik = g[g.index("(p_device_id is not null") : g.index(" or (p_code is not null")]
    for parca in (
        "p_sir is not null",
        "length(p_sir) >= 32",
        "d.device_id = p_device_id",
        "d.resolve_sir_ozet is not null",
        "d.resolve_sir_ozet = encode(digest(p_sir, 'sha256'), 'hex')",
    ):
        assert parca in kimlik, f"kimlik yolu eksik koşul: {parca}"
    assert "set search_path = public, extensions" in g  # pgcrypto `digest` Supabase'de extensions şemasında


def test_KRITIK_S1_sir_ozeti_YALNIZ_cihaz_kendi_sirriyla_yazar():
    g = _govde(SQL)
    f = g[g.index("create or replace function public.set_resolve_secret(") :]
    assert "public._pemf_verify_device(p_device_id, p_secret)" in f and "p_sir_ozet !~ '^[0-9a-f]{64}$'" in f
    assert "grant execute on function public.set_resolve_secret(text, text, text) to anon" in g
    assert "revoke all on function public.set_resolve_secret(text, text, text) from public" in g


def test_KRITIK_S2_A30_kod_TEKIL_buyuk_kucuk_harf_duyarsiz():
    g = _govde(SQL)
    assert (
        "create unique index if not exists devices_pairing_code_tekil on public.devices (upper(pairing_code)) where pairing_code is not null"
        in g
    )


def test_KARSIT_yetki_anon_resolve_device_ve_public_kapali():
    g = _govde(SQL)
    assert "revoke all on function public.resolve_device(text, text, text) from public" in g
    assert "grant execute on function public.resolve_device(text, text, text) to anon" in g


# ── `--denetim` yeni değişmezler (canlıda kimliksiz çözümleme yok, kod tekil) ─────────────────────────────────────────────────────


def _arac():
    spec = importlib.util.spec_from_file_location("supabase_sql_le1f", _KOK / "tools" / "dev" / "supabase_sql.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)  # type: ignore[union-attr]
    return mod


@pytest.mark.parametrize(
    "satirlar,bulgu",
    [
        ({"6.": [{"fonksiyon": "resolve_device", "parametreler": "p_code text, p_device_id text"}], "7.": []}, 1),
        ({"6.": [], "7.": [{"tablo": "devices"}]}, 1),
        ({"6.": [], "7.": []}, 0),
    ],
    ids=["sirsiz-kimlik-yolu", "kod-tekil-degil", "temiz"],
)
def test_KRITIK_denetim_KIMLIKSIZ_cozumleme_ve_TEKIL_kod_degismezleri(monkeypatch, satirlar, bulgu):
    arac = _arac()
    madde = {k: v for k, v in arac.DENETIM.items() if k.startswith(("6.", "7."))}
    assert len(madde) == 2, list(arac.DENETIM)
    q6 = _tek(madde[next(k for k in madde if k.startswith("6."))])
    # yapı: imzada p_sir YOK *YA DA* gövde özeti karşılaştırmıyor — ikisinden biri bulgudur (VE olsaydı yarım tanım kaçardı)
    assert "not like '%p_sir%' or p.prosrc not like '%resolve_sir_ozet%'" in q6, q6
    assert "upper(pairing_code)" in madde[next(k for k in madde if k.startswith("7."))]

    def _calistir(ref, sorgu, yaz=False):
        for onek, sorgu_metni in madde.items():
            if sorgu == sorgu_metni:
                return satirlar[onek[:2]]
        return []

    monkeypatch.setattr(arac, "calistir", _calistir)
    assert arac.denetim("ref") == (1 if bulgu else 0)


# ── cihaz tarafı ──────────────────────────────────────────────────────────────────────────────────────────────────────────────


def test_KRITIK_takas_ESLESTIRME_SIRRINI_verir_cihaz_bulut_sirri_VERILMEZ(monkeypatch):
    from fastapi.testclient import TestClient
    from pemf_backend.api import api_server
    from pemf_backend.security import pairing as eslesme
    from pemf_backend.security import secrets_manager as sm

    _g = sm.get_secret
    monkeypatch.setattr(sm, "get_secret", lambda k, *a, **kw: "K7M2Q9XA" if k == "pairing_code" else _g(k, *a, **kw))
    c = TestClient(api_server.app, client=("192.168.137.20", 52101))
    a = c.post("/api/auth/exchange", json={"code": "K7M2Q9XA"}).json()
    b = c.post("/api/auth/exchange", json={"code": "K7M2Q9XA"}).json()
    assert len(a["eslestirmeSirri"]) >= 32 and a["eslestirmeSirri"] == b["eslestirmeSirri"] == eslesme.cozumleme_sirri()
    bulut = sm.get_secret("device_registry_secret", generate=False) or ""
    assert not bulut or bulut not in json.dumps(a), "cihazın bulut sırrı telefona verildi"


class _Rpc:
    def __init__(self, kayit, hata=None, donus=True):
        self.kayit, self.hata, self.donus = kayit, hata, donus

    def rpc(self, ad, govde):
        self.kayit.append((ad, govde))
        hata, donus = self.hata, self.donus

        class _Y:
            def execute(self_inner):
                if ad == "upsert_device" and hata:
                    raise RuntimeError(hata)
                return type("R", (), {"data": donus if ad == "set_resolve_secret" else None})()

        return _Y()


def _isci(monkeypatch, istemci):
    from pemf_backend.network import sync_worker as sw

    w = sw.CloudSyncWorker.__new__(sw.CloudSyncWorker)
    w.client = istemci
    monkeypatch.setattr(w, "_registry_secret", lambda: "BULUT-SIRRI-ORNEK", raising=False)
    return w


def test_KRITIK_kayit_SIR_OZETINI_bir_kez_yazar_sirrin_kendisi_buluta_GITMEZ(monkeypatch):
    from pemf_backend.network import sync_worker as sw
    from pemf_backend.security import pairing as eslesme

    kayit = []
    w = _isci(monkeypatch, _Rpc(kayit))
    assert w._cozumleme_sirri_kaydet("CIHAZ-1") is True
    assert w._cozumleme_sirri_kaydet("CIHAZ-1") is True  # ikinci kez RPC YOK
    cagri = [g for a, g in kayit if a == "set_resolve_secret"]
    assert len(cagri) == 1
    sir = eslesme.cozumleme_sirri()
    assert cagri[0] == {
        "p_device_id": "CIHAZ-1",
        "p_secret": "BULUT-SIRRI-ORNEK",
        "p_sir_ozet": hashlib.sha256(sir.encode("utf-8")).hexdigest(),
    }
    assert sir not in json.dumps(kayit)
    assert sw  # modül gerçek


def test_KARSIT_SQL_dagitilmadan_sir_ozeti_kaydi_sessizce_bekler(monkeypatch):
    class _Yok(_Rpc):
        def rpc(self, ad, govde):
            class _Y:
                def execute(self_inner):
                    raise RuntimeError("PGRST202 Could not find the function public.set_resolve_secret")

            return _Y()

    w = _isci(monkeypatch, _Yok([]))
    assert w._cozumleme_sirri_kaydet("CIHAZ-1") is False
    assert w._cozumleme_sirri_kaydet("CIHAZ-1") is False  # tekrar denenir (her heartbeat), servis düşmez


def test_KRITIK_S2_kod_CAKISMASINDA_cihaz_YENI_kod_uretir(monkeypatch, tmp_path):
    from pemf_backend.common import path_utils
    from pemf_backend.network import sync_worker as sw
    from pemf_backend.security import secrets_manager as sm

    eski = path_utils.get_pairing_code()
    assert sm.get_secret("pairing_code") == eski  # sır deposu kodu SAKLADI (takas bu değeri karşılaştırır)
    yeni = sw._eslestirme_kodunu_yenile()
    assert yeni != eski and path_utils.get_pairing_code() == yeni and sm.get_secret("pairing_code") == yeni
    assert sw._kod_cakismasi_mi(
        RuntimeError('duplicate key value violates unique constraint "devices_pairing_code_tekil" (23505)')
    )
    assert not sw._kod_cakismasi_mi(RuntimeError("secret mismatch"))


def test_KRITIK_yeni_kurulumda_cihaz_kimligi_RASTGELE_128_bit_mevcut_DEGISMEZ(monkeypatch):
    import uuid

    from pemf_backend.common import path_utils
    from pemf_backend.security import secrets_manager as sm

    monkeypatch.setattr(uuid, "getnode", lambda: 0x1A2B3C4D5E6F)
    k = sm._gen_device_id()
    assert re.fullmatch(r"[0-9a-f]{32}", k) and k != str(0x1A2B3C4D5E6F), k
    assert sm._gen_device_id() != k
    p = path_utils.get_app_data_directory() / "device_id.txt"
    p.write_text("140936350360443", encoding="utf-8")
    assert path_utils.get_unique_device_id() == "140936350360443", "MEVCUT cihaz kimliği değişti (Y14)"
    p.unlink()
    yeni = path_utils.get_unique_device_id()
    assert re.fullmatch(r"[0-9a-f]{32}", yeni) and yeni != str(0x1A2B3C4D5E6F)
    assert path_utils.get_unique_device_id() == yeni


from pemf_testkit.shared.KP_sync_worker_cloud_sync import (
    ortam,  # noqa: E402,F401 — aparat (sahte veri kökü + tünel / port)
)


def test_KRITIK_S2_YAYIN_akisinda_kod_cakismasi_cihaz_YENI_kodla_yeniden_yazar(ortam):
    """Gerçek `_publish_device_registry` akışı: bulut tekil dizini 23505 verir → durum `kod_cakismasi`, yeni kod üretilir; sonraki
    kalp atışı YENİ kodla yazar ve sır özetini kaydeder (sahte EN ALT: Supabase istemcisi)."""
    from pemf_backend.common import path_utils

    from pemf_testkit.shared import KP_sync_worker_cloud_sync as kp

    eski = path_utils.get_pairing_code()

    def davranis(ad, params):
        if ad == "upsert_device" and params.get("p_pairing_code") == eski:
            raise RuntimeError('duplicate key value violates unique constraint "devices_pairing_code_tekil" (23505)')
        return True if ad == "set_resolve_secret" else []

    ist = kp._Istemci(davranis)
    w = kp._isci(ist)
    assert w._publish_device_registry() is False and w._registry_status == "kod_cakismasi"
    assert w._publish_device_registry() is True and w._registry_status == "ok"
    kodlar = [p["p_pairing_code"] for a, p in ist.rpc_cagri if a == "upsert_device"]
    assert kodlar[0] == eski and kodlar[-1] != eski and kodlar[-1] == path_utils.get_pairing_code()
    assert [a for a, _ in ist.rpc_cagri].count("set_resolve_secret") == 1
