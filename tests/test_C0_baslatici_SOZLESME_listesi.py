# -*- coding: utf-8 -*-
"""C0 (istem 91 · Y364 · PLAN-C §b C0-6) — BAŞLATICI SÖZLEŞME LİSTESİ: sahadaki DERLENMİŞ başlatıcının baktığı sabit yollar ↔ paket yol tabanı.

Sahadaki 1.9.53 başlatıcısı yeni paketi kurup çalıştırabilmeli (PLAN-C §b tablo): #1 `PEMF_Backend/PEMF_Backend.exe` · #2
`_internal/frontend/dist/index.html` ("kurulum sağlam mı", flow.rs) · #3 `_internal/bin/mosquitto/mosquitto.exe` (güvenlik duvarı kuralı,
firewall.rs) · #4 `_internal/VERSION` (kurulu sürüm / geri çağırma, install.rs) · #5 `_app_roots.json` (app sınırı) · #10 günlük adı
`backend_service.log` (backend yazar, başlatıcı okur). Liste `paket_yol_tabani.json::baslatici_sozlesmesi`; her girdi (a) tabanın doğru
katmanında, (b) Rust kaynağında KOD olarak (yorum satırı sayılmaz) bulunmalı — biri tutmazsa KIRMIZI. Yalnız test / kapı: başlatıcı ikilisi
DEĞİŞMEZ (2.4.0 kurucusu YC0'da donduruldu).
"""

from __future__ import annotations

import importlib.util
import json
import subprocess
from pathlib import Path

import pytest

KOK = Path(__file__).resolve().parents[1]


@pytest.fixture(scope="module")
def pyt():
    tanim = importlib.util.spec_from_file_location("_c0_pyt_soz", KOK / "tools" / "ci" / "paket_yol_tabani.py")
    m = importlib.util.module_from_spec(tanim)
    tanim.loader.exec_module(m)
    return m


@pytest.fixture
def taban(pyt):
    return pyt.taban_oku()


def test_KRITIK_sozlesme_BUGUNKU_kaynak_ve_tabanla_TUTARLI(pyt, taban):
    assert pyt.sozlesme_denetle(taban) == []
    planlar = {g["plan"] for g in taban["baslatici_sozlesmesi"]}
    assert planlar == {"1", "2", "3", "4", "5", "10"}, planlar


@pytest.mark.parametrize("plan", ["1", "2", "3", "4", "5"])
def test_KRITIK_tabandan_DUSEN_sozlesme_yolu_KIRMIZI(pyt, taban, plan):
    g = next(x for x in taban["baslatici_sozlesmesi"] if x["plan"] == plan)
    k = g["katman"]
    anahtar, dosya = (
        g["yol"].rsplit("/", 1)
        if g["yol"].count("/") < 3
        else ("/".join(g["yol"].split("/")[:3]), "/".join(g["yol"].split("/")[3:]))
    )
    taban["katmanlar"][k][anahtar] = [r for r in taban["katmanlar"][k].get(anahtar, []) if r != dosya]
    sorun = pyt.sozlesme_denetle(taban)
    assert any(f"sozlesme #{plan}:" in s and "YOK" in s for s in sorun), sorun


def test_KRITIK_rust_kaynagi_DEGISIRSE_ya_da_YALNIZ_YORUMDA_kalirsa_KIRMIZI(pyt, taban, tmp_path):
    g = next(x for x in taban["baslatici_sozlesmesi"] if x["plan"] == "2")
    sahte = tmp_path / "launcher" / "core" / "src"
    sahte.mkdir(parents=True)
    kaynak = (KOK / g["kaynak"][0][0]).read_text(encoding="utf-8")
    kod = 'kok.join("_internal").join("frontend").join("dist").join("index.html").is_file()'
    assert kod in kaynak
    (sahte / "flow.rs").write_text(
        kaynak.replace(kod, "kok.join(\"yeni_web\").is_file()") + f"\n// {kod}\n", encoding="utf-8"
    )
    t = {**taban, "baslatici_sozlesmesi": [g]}
    sorun = pyt.sozlesme_denetle(t, kok=tmp_path)
    assert sorun and "desen YOK" in sorun[0], sorun
    t2 = {**taban, "baslatici_sozlesmesi": [{**g, "kaynak": [["launcher/yok.rs", "x"]]}]}
    assert "kaynak yok launcher/yok.rs" in pyt.sozlesme_denetle(t2)[0]
    assert pyt.sozlesme_denetle({**taban, "baslatici_sozlesmesi": []}) == [
        "baslatici_sozlesmesi BOS — sahadaki baslaticinin baktigi yollar denetlenmiyor"
    ]


def test_KRITIK_baslatici_IKILISI_degismedi_yalniz_TEST_dosyasi():
    """Bu dalda launcher altında değişen tek dosya Rust TEST dosyası olmalı (ikili + kurucu değişmez — 2.4.0 kurucusu donduruldu).

    CI (CH2): başka dalın koşusunda yerel `yayin/1.9.54` dalı yok, tam geçmişle gelen `origin/yayin/1.9.54` var → ona düşülür
    (yalnız ikisi de yoksa atlanır; atlama defterde değil = atlanan kapısı kırmızı)."""
    for ref in ("yayin/1.9.54", "origin/yayin/1.9.54"):
        r = subprocess.run(
            ["git", "diff", "--name-only", f"{ref}...HEAD", "--", "launcher"],
            cwd=KOK,
            capture_output=True,
            text=True,
            timeout=60,
        )
        if r.returncode == 0:
            break
    if r.returncode != 0:
        pytest.skip(f"yayin/1.9.54 referansı yok (klon / CI): {r.stderr.strip()[:120]}")
    degisen = [s for s in r.stdout.splitlines() if s]
    assert all(s.startswith("launcher/core/tests/") for s in degisen), f"başlatıcı ÜRÜN kodu değişti: {degisen}"


def test_rust_yorum_soyucu_tam_satir_yorumlari_atar(pyt):
    metin = '/// `x/y`\n    // kok.join("a")\nlet a = "http://b"; // son\n//! modul\nkod();'
    assert pyt.rust_yorumsuz(metin) == 'let a = "http://b"; // son\nkod();'
    assert json.loads(json.dumps(pyt.taban_oku()["baslatici_sozlesmesi"]))  # JSON gidiş-dönüş
