# -*- coding: utf-8 -*-
"""D4.17 (B-9.2) · D4.18 (B-10.71) — onedir spec'i birinci-taraf ürün paketlerini (servers / utils / database / services /
controllers) `hiddenimports`'a GERÇEKTEN toplar; toplama boş dönerse derleme DURUR. (A-31: onefile spec'i D2.36'da silindi.)

ARIZA (F4 `283c419`, 2026-09-18'den beri): ürün paketleri `apps/backend`'e taşındı; spec `collect_submodules(pkg)`'u yalnız depo kökü
`sys.path`'teyken çağırıyor ve `except Exception: pass` ile yutuyordu → beş paketin beşi 0 modül (bugün zararsız: statik import
edilenler Analysis'in kendi taramasıyla giriyor). Ama YALNIZ dinamik yüklenen (string / importlib) yeni bir modül donmuş EXE'den
SESSİZCE düşer — örnek `services.credential_manager` PYZ dışı kalıyordu.

Ölçüm: spec PyInstaller OLMADAN, GERÇEK metniyle alt süreçte koşar (Analysis / PYZ / EXE / COLLECT sahte, `hiddenimports` yakalanır);
`collect_submodules` birinci-taraf paketler için GERÇEK PyInstaller işlevidir (yalıtılmış alt süreçte paketleri içe aktarır — derleme
DEĞİL), üçüncü-taraf paketler için boş (ağır içe aktarmaya girmeden). Veri toplayıcılar boş.
"""

from __future__ import annotations

import sys

import pytest

from pemf_testkit import kok
from pemf_testkit.ortak.spec_BIRINCI_TARAF_paketleri_TOPLANIR_D417_D418 import _kos

KOK = kok()

pytestmark = pytest.mark.skipif(sys.platform != "win32", reason="spec yalnız Windows derlemesinde koşar")


@pytest.fixture(scope="module")
def kosum(tmp_path_factory) -> dict:
    p, veri = _kos(tmp_path_factory.mktemp("spec_d418"))
    assert p.returncode == 0 and veri, f"spec koşmadı (rc={p.returncode}):\n{p.stdout[-1500:]}\n{p.stderr[-1500:]}"
    return veri


def test_KRITIK_birinci_taraf_paketler_hiddenimports_ta_D418(kosum):
    hidden = set(kosum["hidden"])
    for onek in ("servers.", "utils.", "database.", "services.", "controllers."):
        assert any(h.startswith(onek) for h in hidden), (
            f"'{onek}*' hiddenimports'ta YOK — collect_submodules apps/backend yola girmeden cagriliyor; "
            "yalniz dinamik yuklenen bir urun modulu donmus EXE'den SESSIZCE duser"
        )


def test_KRITIK_dinamik_yuklenen_modul_TOPLANIR_D417(kosum):
    assert "services.credential_manager" in set(kosum["hidden"]), (
        "services.credential_manager toplanmadi (PYZ disi kalir)"
    )


def test_KRITIK_collect_submodules_apps_backend_YOLDAYKEN_cagrilir(kosum):
    yolsuz = sorted(
        {
            pkg
            for pkg, yolda in kosum["cagrilar"]
            if not yolda and pkg in ("controllers", "services", "database", "servers", "utils")
        }
    )
    assert kosum["cagrilar"], "spec birinci-taraf paket icin collect_submodules HIC cagirmadi (vakum)"
    assert not yolsuz, f"bu paketler apps/backend sys.path'te DEGILKEN toplandi: {yolsuz}"


def test_KRITIK_birinci_taraf_toplama_BOS_donerse_derleme_DURUR_D417(tmp_path):
    """`except: pass` / boş liste sessizce geçilmemeli: toplama 0 modül dönerse spec SystemExit ile durmalı (derleme DURUR)."""
    p, _ = _kos(tmp_path, bos_donsun="services")
    assert p.returncode != 0, f"services 0 modul dondugu halde spec BASARIYLA bitti (sessiz dusus):\n{p.stdout[-1200:]}"
    assert "services" in (p.stdout + p.stderr), (
        f"hangi paketin bos dondugu soylenmedi:\n{(p.stdout + p.stderr)[-1200:]}"
    )
