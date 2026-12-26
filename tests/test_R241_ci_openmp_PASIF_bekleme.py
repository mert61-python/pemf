# -*- coding: utf-8 -*-
"""R241 R3 (istem 110 · S-CH2.2 / S-R0.1) — CI backend parçalarında OpenMP PASİF bekleme (yalnız CI ortamı; ÜRÜN DEĞİŞMEZ).

NE OLDU: gerçek-model testi (`test_scratch_gercek_model.py`) CI'da ara sıra asılıyordu (CH: 12 koşuda 3; R3 2. tur koşu 48619742338
parça 1/6 → 600 sn fikstür sınırı, 3 hata). R0 ölçümü: aynı süreçte İKİ OpenMP çalışma zamanı — torch / numpy / cv2 Intel `libiomp5md`,
sklearn → skimage / timm / celldetection MSVC `vcomp140`; her biri çekirdek sayısı kadar havuz (4 vCPU koşucuda 2 xdist işçisi × 2 havuz
× 4). CH3 tanısı asılmada "dönen (> 0.2 sn) 3: … meşgul bekleme / hesap" dedi → S-R0.1 karar ağacının "dönen" kolu: iki havuzun meşgul
beklemesi (KMP_BLOCKTIME varsayılan 200 ms dönme) birbirini aç bırakıyor. Çözüm yalnız CI'da: `OMP_WAIT_POLICY=PASSIVE` (iki çalışma zamanı
da okur) + `KMP_BLOCKTIME=0` (Intel: bölge sonunda hemen uyu). Sayısal sonuç değişmez (iş parçacığı SAYISI aynı); ürün süreci bu
değişkenleri AYARLAMAZ (sahada tek iş, aşırı abonelik yok).

Kapı: backend parça işinin ortamında ikisi var · ürün / derleme kodu bu değişkenleri yazmaz.
"""

from __future__ import annotations

import subprocess
from pathlib import Path

import pytest
import yaml

KOK = Path(__file__).resolve().parents[1]
TESTS_YML = KOK / ".github" / "workflows" / "tests.yml"
BEKLENEN = {"OMP_WAIT_POLICY": "PASSIVE", "KMP_BLOCKTIME": "0"}


def _parca_ortami(belge: dict) -> dict:
    return dict((belge["jobs"]["backend-parca"].get("env") or {}))


def test_KRITIK_backend_parca_isi_OpenMP_PASIF_bekleme_ortaminda():
    ortam = _parca_ortami(yaml.safe_load(TESTS_YML.read_text(encoding="utf-8")))
    for ad, deger in BEKLENEN.items():
        assert str(ortam.get(ad)) == deger, (
            f"backend-parca env {ad}={ortam.get(ad)!r} (beklenen {deger!r}) — S-CH2.2 asılma koruması yok"
        )


def test_KRITIK_urun_kodu_OpenMP_bekleme_degiskenlerini_AYARLAMAZ():
    """Yalnız CI: sahadaki süreç tek iş koşar; değişkeni ürün kodu / derleme / başlatıcı yazarsa davranış sahada da değişir."""
    r = subprocess.run(
        [
            "git",
            "grep",
            "-l",
            "-E",
            "OMP_WAIT_POLICY|KMP_BLOCKTIME",
            "--",
            "apps",
            "ai_hub",
            "launcher",
            "tools/build",
            "tools/dev",
            "tools/release",
            "backend/server/scripts",
        ],
        cwd=KOK,
        capture_output=True,
        text=True,
        timeout=60,
    )
    if r.returncode not in (0, 1):
        pytest.skip(f"git grep çalışmadı: {r.stderr.strip()[:120]}")
    assert r.stdout.split() == []


def test_desen_eksik_ya_da_yanlis_degeri_KIRMIZI_sayar():
    temel = {"jobs": {"backend-parca": {"env": {"PYTHONIOENCODING": "utf-8", **BEKLENEN}}}}
    assert _parca_ortami(temel)["KMP_BLOCKTIME"] == "0"
    for bozuk in ({"OMP_WAIT_POLICY": "ACTIVE"}, {"KMP_BLOCKTIME": "200"}):
        b = {"jobs": {"backend-parca": {"env": {**BEKLENEN, **bozuk}}}}
        assert any(str(_parca_ortami(b).get(a)) != d for a, d in BEKLENEN.items())
