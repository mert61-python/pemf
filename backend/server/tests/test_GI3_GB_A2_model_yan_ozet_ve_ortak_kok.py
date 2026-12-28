# -*- coding: utf-8 -*-
"""GI3 · GB-A2 (ORTA) — D3.48 (B-5.14 · Y18) takipli model manifesti kurcalama korumasının iki deliği:

1) `butunluk_sebebi` beklenen özeti ÖNCE `<dosya>.sha256` YAN dosyasından okuyordu; manifest yalnız yan dosya YOKSA soruluyordu.
   Ağırlığı değiştirebilen, yanına tutarlı bir `.sha256` bırakarak manifesti tamamen atlıyordu. Kural: manifestte kaydı olan göreli
   yol için manifest özeti ESAS; yan dosya yalnız manifestte kaydı OLMAYAN dosyada geçerli.
2) `_candidate_model_roots` `%ProgramData%\\PEMF_GUI\\ai_models`'ı (her yerel hesabın YENİ dosya ekleyebildiği ortak kök — ProgramData
   mirası) kullanıcı kökünden ve PAKETTEN ÖNCE arıyordu → paketteki modeli gölgeliyordu. Kural: yazılabilir ortak kök paketteki
   (ve daha güvenilir köklerdeki) kopyayı gölgeleyemez — yalnız başka hiçbir kökte olmayan dosya için (eski Inno kurulumu) bakılır.

Sahte EN ALT katta: dosyalar tmp_path'te; kökler ortam değişkeni (`PROGRAMDATA`, `PEMF_AI_MODELS_DIR`) + paket yolu çözücüsü
(`resource_path`) + kaynak kökü (`__file__`) ile yönlendirilir; manifest okuyucusu yalnız birim kollarında sahtelenir."""

from __future__ import annotations

import hashlib
from pathlib import Path

import pytest
from pemf_backend.ai import model_downloader as md

GORELI = "ai_hub/odak/model_X.onnx"
ICERIK = b"\x00" * 200_000  # .onnx asgari boyutunun (100 kB) üstünde


@pytest.fixture(autouse=True)
def _onbellek_temiz():
    md._manifest_onbellegi.clear()
    md._ozet_onbellegi.clear()
    yield
    md._manifest_onbellegi.clear()
    md._ozet_onbellegi.clear()


def _yan_ozet(dosya: Path, icerik: bytes) -> None:
    dosya.with_name(dosya.name + ".sha256").write_text(
        hashlib.sha256(icerik).hexdigest() + "  " + dosya.name + "\n", encoding="utf-8"
    )


# ── 1) Yan özet ↔ manifest önceliği ────────────────────────────────────────────────────────────────────────────────────────────────
def test_GB_A2_manifestli_dosyada_kurcalayanin_yan_ozeti_MANIFESTI_EZEMEZ(tmp_path, monkeypatch):
    dosya = tmp_path / "model_X.onnx"
    dosya.write_bytes(ICERIK)
    _yan_ozet(dosya, ICERIK)  # kurcalayan kendi (dosyayla tutarlı) yan özetini bırakır
    monkeypatch.setattr(md, "_manifest_ozetleri", lambda: {GORELI: "a" * 64})  # manifest GERÇEK (başka) özeti bekler
    sebep = md.butunluk_sebebi(dosya, GORELI)
    assert sebep == "ozet", (
        f"AÇIK: manifest 'aaaa…' beklerken kurcalanmış ağırlık yan .sha256 ile GEÇTİ (sebep={sebep!r})"
    )


def test_GB_A2_KARSIT_manifest_tutuyorsa_bayat_yan_ozet_REDDETTIRMEZ(tmp_path, monkeypatch):
    dosya = tmp_path / "model_X.onnx"
    dosya.write_bytes(ICERIK)
    dosya.with_name("model_X.onnx.sha256").write_text("b" * 64 + "  model_X.onnx\n", encoding="utf-8")
    monkeypatch.setattr(md, "_manifest_ozetleri", lambda: {GORELI: hashlib.sha256(ICERIK).hexdigest()})
    assert md.butunluk_sebebi(dosya, GORELI) is None


def test_GB_A2_KARSIT_manifestte_KAYDI_YOKSA_yan_ozet_hala_ESAS(tmp_path, monkeypatch):
    dosya = tmp_path / "model_X.onnx"
    dosya.write_bytes(ICERIK)
    _yan_ozet(dosya, ICERIK)
    monkeypatch.setattr(md, "_manifest_ozetleri", lambda: {"ai_hub/baska/dosya.onnx": "a" * 64})
    assert md.butunluk_sebebi(dosya, GORELI) is None  # yan özet tutuyor → geçer
    assert md.butunluk_sebebi(dosya) is None  # göreli yol verilmedi → manifeste hiç bakılmaz, yan özet esas
    dosya.write_bytes(b"\x01" * 200_000)  # yan özet artık tutmuyor → ret
    assert md.butunluk_sebebi(dosya, GORELI) == "ozet"


def test_GB_A2_KARSIT_yan_ozetsiz_manifestli_kurcalama_yakalanir_manifestsiz_GECER(tmp_path, monkeypatch):
    dosya = tmp_path / "model_X.onnx"
    dosya.write_bytes(ICERIK)
    monkeypatch.setattr(md, "_manifest_ozetleri", lambda: {GORELI: "a" * 64})
    assert md.butunluk_sebebi(dosya, GORELI) == "ozet"
    monkeypatch.setattr(md, "_manifest_ozetleri", lambda: {})
    assert md.butunluk_sebebi(dosya, GORELI) is None  # beklenen özet yok → yalnız asgari boyut


# ── 2) Yazılabilir ortak kök (ProgramData) paketi gölgeleyemez ─────────────────────────────────────────────────────────────────────
@pytest.fixture
def kokler(tmp_path, monkeypatch):
    pd = tmp_path / "pd"
    paket = tmp_path / "paket"
    monkeypatch.delenv("PEMF_AI_MODELS_DIR", raising=False)
    monkeypatch.setenv("PROGRAMDATA", str(pd))
    monkeypatch.setattr(md, "get_persistent_model_dir", lambda: tmp_path / "kullanici")
    monkeypatch.setattr(
        md, "__file__", str(tmp_path / "kaynak" / "backend" / "server" / "src" / "pemf_backend" / "ai" / "md.py")
    )
    monkeypatch.setattr(md, "resource_path", lambda rel: str(paket / rel))
    return {
        "pd": pd / "PEMF_GUI" / "ai_models",
        "paket": paket / md.AI_MODELLERI,
        "kullanici": tmp_path / "kullanici",
        "env": tmp_path / "env",
    }


def _yaz(kok: Path, icerik: bytes = ICERIK) -> Path:
    p = kok / GORELI
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(icerik)
    return p


def test_GB_A2_ProgramData_kopyasi_PAKETTEKI_modeli_GOLGELEYEMEZ(kokler):
    paket_kopyasi = _yaz(kokler["paket"])
    _yaz(kokler["pd"], b"\x02" * 200_000)  # başka hesabın ortak köke bıraktığı ağırlık (manifestte kaydı yok)
    bulunan = md.find_installed_model(GORELI)
    assert bulunan == str(paket_kopyasi), f"AÇIK: yazılabilir ortak kök paketteki modeli gölgeledi → {bulunan}"


def test_GB_A2_ProgramData_kopyasi_KULLANICI_kokunu_GOLGELEYEMEZ(kokler):
    kullanici_kopyasi = _yaz(kokler["kullanici"])
    _yaz(kokler["pd"], b"\x02" * 200_000)
    assert md.find_installed_model(GORELI) == str(kullanici_kopyasi)


def test_GB_A2_KARSIT_yalniz_ProgramData_da_olan_model_HALA_bulunur_ve_env_koku_en_once(kokler, monkeypatch):
    pd_kopyasi = _yaz(kokler["pd"])  # eski Inno kurulumu: modeller yalnız ortak kökte
    assert md.find_installed_model(GORELI) == str(pd_kopyasi)
    env_kopyasi = _yaz(kokler["env"])
    monkeypatch.setenv("PEMF_AI_MODELS_DIR", str(kokler["env"]))
    assert md.find_installed_model(GORELI) == str(env_kopyasi)
    kokler_sirasi = md._candidate_model_roots()
    assert kokler_sirasi[0] == kokler["env"] and kokler_sirasi[-1] == kokler["pd"], kokler_sirasi
    monkeypatch.delenv("PROGRAMDATA")  # Windows dışı: ortak kök hiç yok
    assert kokler["pd"] not in md._candidate_model_roots()
