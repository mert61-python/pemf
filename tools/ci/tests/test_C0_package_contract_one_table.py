# -*- coding: utf-8 -*-
"""C0 (istem 91 · Y364 · PLAN-C §b C0-2 / C0-3) — PAKET İÇİ YOLLAR TEK TABLODA + `KORUMALI_PAKET` TEK SABİT.

ARIZA SINIFI (PLAN-C §b, ölçüldü @ 8cabb143): spec üç hedefi KAYNAK yolundan türetiyordu (config, pemf_ai, D4.27 — `os.path.relpath(root,
project_path)`) ve korumalı paketin adı 7 yerde literal yazılıydı. C taşımasında kaynak kayınca paket içi yol SESSİZCE değişir (sahadaki
başlatıcı `_internal/frontend/dist/index.html`, `_internal/bin/mosquitto` arar); ad bir yerde değişip spec `a.pure` süzgecinde unutulursa
korunan modüller PYZ'de okunur bytecode kalır ve eski adı arayan kapılar YEŞİL yanar.
DÜZELTME: tek tablo `backend/server/src/pemf_backend/common/package_paths.py` (çalışma anı okuyucuları da onu okur) · derleme tarafı
`tools/build/package_contract.py` · kapılar sabiti okur ve boş hedefte KIRMIZI (ayrı dosya: test_C0_guard_empty_target_red.py).
"""

from __future__ import annotations

import ast
import importlib.util
import os
import sys
from pathlib import Path

import pytest

from pemf_testkit import kok

KOK = kok()

from pemf_backend.common import package_paths as py  # noqa: E402

from tools.build import package_contract as ps  # noqa: E402

#: Paket içi yollar (C9 = Y2 ad alanı yayını) — değişirse sahadaki güncelleme uyumu (PLAN-C §b tablo) YENİDEN kanıtlanır.
BUGUNKU = {
    "KORUMALI_PAKET": "pemf_ai",
    "ESKI_KORUMALI_PAKET": "ai_hub",  # C9 mezar taşı: yalnız app sınırında (pakette yok)
    "MODEL_AD_ALANI": "ai_hub",  # model VERİ adları C9'da değişmedi (~2,5 GB yeniden inmesin)
    "MODEL_KOD_KLASORU": {  # C12: kod klasörü İngilizce, model adı aynen
        "inference_em_fantom": "inference_em_phantom",
        "inference_paper_dilek_hoca": "inference_scratch_assay",
        "odak/veri": "focus/data",
    },
    "FRONTEND_DIST": "frontend/dist",
    "DEMA_DIST": "dema-simulator/dist",
    "ESKI_DEMA_DIST": "dema-terapi-simülatörü/dist",  # yalnız çalışma anı okur (2.4.4 boyunca); pakete yazılmaz
    "KART_YAZILIMI": "board_firmware",  # Y809 (2.4.5): kart uyum kuralı + imajı, APP katmanı — bilinçli yeni yol
    "IKIZ_DIST": "ikiz/dist",  # DI2 (istem 98): dijital ikiz APP katmanı — bilinçli yeni yol
    "MODEL_MANIFESTI": "pemf_ai/ai_models_sha256.json",
    "AI_MODELLERI": "ai_models",
    "I18N": "i18n",
    "SURUM_DOSYASI": "VERSION",
    "FRONTEND_SURUM_DOSYASI": "frontend_version.json",
    "CONFIG": "config",
    "DEPLOY": "deploy",
    "MOSQUITTO": "bin/mosquitto",
    "CLOUDFLARED": "bin/cloudflared",
    "NSSM": "bin/nssm",
    "STATIK_PAROLA": "_static_password.py",
    # Y840: paket kökündeki sürüm dosyaları → kaynaktaki yeri (paket HEDEFİ değişmez)
    "KAYNAK_DOSYASI": {
        "VERSION": "tools/version/VERSION",
        "frontend_version.json": "tools/version/frontend_version.json",
    },
    # C6: paket içi yol → kaynaktaki derleme çıktısı (yalnız kaynaktan koşu + derleme okur; donmuş EXE kullanmaz)
    "KAYNAK_KARSILIGI": {
        "frontend/dist": "frontend/ui/dist",
        "dema-simulator/dist": "frontend/dema-simulator/dist",
    },
    # C8: paket içi üst klasör → izlenen kaynak dizini (yalnız kaynaktan koşu okur; paket HEDEFİ değişmez)
    "KAYNAK_DIZINI": {
        "config": "backend/server/config",
        "bin": "backend/server/bin",
        "moduller": "backend/server/modules",
        "pemf_ai": "backend/ai/src/pemf_ai",
        "board_firmware": "assets/release",
    },
}


def test_KRITIK_tek_tablo_degerleri_BUGUNKU_paketle_BIREBIR():
    tablo = {k: v for k, v in vars(py).items() if k.isupper()}
    assert tablo == BUGUNKU, f"paket içi yol tablosu değişti (bilinçli değilse geri alın): {tablo}"


def test_KRITIK_tek_tablo_ICE_AKTARMA_yapmaz_dosyadan_yuklenebilir():
    agac = ast.parse(
        (KOK / "backend" / "server" / "src" / "pemf_backend" / "common" / "package_paths.py").read_text(
            encoding="utf-8"
        )
    )
    ice = [d for d in ast.walk(agac) if isinstance(d, (ast.Import, ast.ImportFrom))]
    assert not ice, "package_paths.py içe aktarma yapmamalı (derleme araçları onu ürün paketini koşturmadan yükler)"
    assert ps.PY.KORUMALI_PAKET == py.KORUMALI_PAKET and ps.KORUMALI_PAKET == py.KORUMALI_PAKET


def test_sozlesme_ZORUNLU_ve_URETILEN_girdiler_tablodan():
    assert dict(ps.ZORUNLU_GIRDILER) == {
        "backend/server/config": "config",
        "infra/deploy": "deploy",
        "backend/server/bin/mosquitto": "bin/mosquitto",
        "backend/server/bin/nssm": "bin/nssm",
        "backend/ai/src/pemf_ai": "pemf_ai",
        "tools/version/VERSION": ".",
        "tools/version/frontend_version.json": ".",
        "assets/release/firmware_uyum.json": "board_firmware",
        "assets/release/firmware-images": "board_firmware/firmware-images",
    }
    assert dict(ps.URETILEN_GIRDILER) == {
        "frontend/ui/dist": "frontend/dist",
        "frontend/dema-simulator/dist": "dema-simulator/dist",
        "backend/server/bin/cloudflared": "bin/cloudflared",
    }
    # Bugünkü depoda izlenen zorunlu girdilerin hepsi VAR (yoksa spec derlemeyi durdurur)
    assert ps.zorunlu_eksikler(KOK) == []
    assert ps.MODEL_DUZENI_ONEKI == "ai_hub" and ps.KORUMALI_KAYNAK == "backend/ai/src/pemf_ai"


def test_sozlesme_eksik_girdileri_ADLANDIRIR(tmp_path):
    (tmp_path / "backend" / "server" / "config").mkdir(parents=True)
    (tmp_path / "tools" / "version").mkdir(parents=True)
    (tmp_path / "tools" / "version" / "VERSION").write_text("1\n", encoding="utf-8")
    eksik = ps.zorunlu_eksikler(tmp_path)
    assert "backend/server/config" not in eksik and "tools/version/VERSION" not in eksik
    assert {
        "infra/deploy",
        "backend/server/bin/mosquitto",
        "backend/server/bin/nssm",
        "backend/ai/src/pemf_ai",
        "tools/version/frontend_version.json",
        "assets/brand/icons/pemf_heart_emf_icon.ico",
    } <= set(eksik)
    (tmp_path / "backend" / "server" / "bin" / "cloudflared").mkdir(parents=True)
    assert ps.uretilen_eksikler(tmp_path) == ["frontend/ui/dist", "frontend/dema-simulator/dist"]
    assert ps.kaynak(tmp_path, "bin/nssm") == os.path.join(str(tmp_path), "bin", "nssm")
    assert ps.hedef("frontend/dist") == os.path.join("frontend", "dist") and ps.hedef(".") == "."
    assert ps.korumali_hedef(tmp_path) == tmp_path / "_internal" / "pemf_ai"


def test_sozlesme_depo_koku_ISARETSIZ_dizinde_HATA(tmp_path):
    with pytest.raises(RuntimeError, match="depo kökü bulunamadı"):
        ps._depo_koku(tmp_path)


def test_sozlesme_komut_satiri(tmp_path, capsys):
    assert ps.main(["korumali-paket"]) == 0 and capsys.readouterr().out.strip() == "pemf_ai"
    assert ps.main([]) == 2 and "kullanım" in capsys.readouterr().out
    assert ps.main(["koruma-denetle", str(tmp_path)]) == 1 and "hedefi YOK" in capsys.readouterr().out
    (tmp_path / "_internal" / "pemf_ai" / "alt").mkdir(parents=True)
    (tmp_path / "_internal" / "pemf_ai" / "alt" / "m.cp310-win_amd64.pyd").write_bytes(b"PYD")
    (tmp_path / "_internal" / "pemf_ai" / "__init__.py").write_text("", encoding="utf-8")
    assert ps.main(["koruma-denetle", str(tmp_path)]) == 0 and "koruma tamam" in capsys.readouterr().out


# ── spec: hedefler tablodan, kaynak yolundan TÜRETİLMEZ ────────────────────────────────────────────────────────────────────
SPEC = KOK / "tools" / "build" / "PEMF_Backend_onedir.spec"


def _spec_agaci() -> ast.Module:
    return ast.parse(SPEC.read_text(encoding="utf-8"))


def test_KRITIK_spec_hedefi_KAYNAK_YOLUNDAN_turetmez():
    """`os.path.relpath(root, project_path)` hedefi C taşımasında sessizce kaydırırdı (config, pemf_ai)."""
    for d in ast.walk(_spec_agaci()):
        if isinstance(d, ast.Call) and ast.unparse(d.func) == "os.path.relpath":
            assert ast.unparse(d.args[1]) != "project_path", f"hedef kaynak yolundan türetiliyor: {ast.unparse(d)}"


def test_KRITIK_spec_KORUMALI_PAKET_literali_YOK():
    """Ad 7 yerde literaldi — spec'te kod olarak `'pemf_ai'` dizesi kalmamalı (yorumlar serbest; model DÜZENİ öneki sabitten)."""
    literaller = [
        d.lineno
        for d in ast.walk(_spec_agaci())
        if isinstance(d, ast.Constant) and isinstance(d.value, str) and d.value in ("pemf_ai", "ai_hub")
    ]
    assert not literaller, f"spec'te korumalı paket adı literal: satır {literaller}"


@pytest.mark.parametrize(
    "dosya",
    [
        "tools/build/compile_pyd.py",
        "tools/build/encrypt_sources.py",
        "tools/build/pyz_protect_gate.py",
        "tools/build/ship_tree_ai_hub_gate.py",
    ],
)
def test_KRITIK_koruma_zinciri_KORUMALI_PAKET_literali_YOK(dosya):
    agac = ast.parse((KOK / dosya).read_text(encoding="utf-8"))
    literaller = [
        d.lineno
        for d in ast.walk(agac)
        if isinstance(d, ast.Constant) and d.value in ("pemf_ai", "ai_hub", "_internal/pemf_ai")
    ]
    assert not literaller, (
        f"{dosya}: korumalı paket adı literal (satır {literaller}) — package_contract.KORUMALI_PAKET okunmalı"
    )
    assert "KORUMALI_PAKET" in (KOK / dosya).read_text(encoding="utf-8")


def test_KRITIK_make_base_zip_korumasiz_kapisi_SABITTEN():
    dugumler = list(ast.walk(ast.parse((KOK / "tools" / "build" / "make_base_zip.py").read_text(encoding="utf-8"))))
    alinan = {
        a.name for d in dugumler if isinstance(d, ast.ImportFrom) and d.module == "package_contract" for a in d.names
    }
    assert {"KORUMALI_PAKET", "KORUMALI_UZANTILAR"} <= alinan
    # `<yol parçası> in …` karşılaştırmaları: korumalı paketin yolu sabitten kurulur, düz yazılmaz
    aranan = {ast.unparse(d.left) for d in dugumler if isinstance(d, ast.Compare) and isinstance(d.ops[0], ast.In)}
    assert "f'/_internal/{KORUMALI_PAKET}/'" in aranan and "'/_internal/pemf_ai/'" not in aranan
    assert "korumali paket BOS DEGIL (.pyd / .pyenc > 0)" in {d.value for d in dugumler if isinstance(d, ast.Constant)}


def test_KRITIK_build_betigi_KORUMALI_PAKET_literali_YOK():
    ps1 = (KOK / "tools" / "build" / "build_backend_exe.ps1").read_text(encoding="utf-8-sig")
    assert "_internal\\pemf_ai" not in ps1, "build_backend_exe.ps1 korumalı paket yolunu literal yazıyor"
    assert "package_contract.py\" korumali-paket" in ps1 and "--paket $kp" in ps1


# ── çalışma anı okuyucuları aynı sabitleri kullanır ────────────────────────────────────────────────────────────────────────
def test_KRITIK_calisma_ani_model_manifesti_TABLODAKI_yerde(monkeypatch, tmp_path):
    from pemf_backend.ai import model_downloader as md

    assert py.MODEL_MANIFESTI.rsplit("/", 1)[1] == md._MANIFEST_ADI
    (tmp_path / "pemf_ai").mkdir()
    (tmp_path / "pemf_ai" / md._MANIFEST_ADI).write_text(
        '{"dosyalar": {"ai_hub/x/m.onnx": {"sha256": "' + "a" * 64 + '"}}}', encoding="utf-8"
    )
    monkeypatch.setattr(sys, "_MEIPASS", str(tmp_path), raising=False)
    monkeypatch.setattr(md, "kaynak_kokunu_bul", lambda _f: tmp_path / "yok")
    ozet = md._manifest_ozetleri()
    assert ozet.get("ai_hub/x/m.onnx") == "a" * 64, ozet


def test_KRITIK_calisma_ani_i18n_TABLODAKI_yerde(monkeypatch, tmp_path):
    from pemf_backend.common import translate as ceviri

    monkeypatch.setattr(sys, "frozen", True, raising=False)
    monkeypatch.setattr(sys, "_MEIPASS", str(tmp_path), raising=False)
    assert ceviri.katalog_dizini() == tmp_path / py.I18N


def test_KRITIK_calisma_ani_surum_TABLODAKI_yerde(monkeypatch, tmp_path):
    from pemf_backend.common import path_utils

    monkeypatch.setattr(sys, "frozen", True, raising=False)
    monkeypatch.setattr(sys, "_MEIPASS", str(tmp_path), raising=False)
    monkeypatch.setattr(path_utils, "_APP_VERSION", None)
    (tmp_path / py.SURUM_DOSYASI).write_text("9.8.7\n", encoding="utf-8")
    assert path_utils.get_app_version() == "9.8.7"
    monkeypatch.setattr(path_utils, "_APP_VERSION", None)
    (tmp_path / py.SURUM_DOSYASI).write_text("", encoding="utf-8")
    monkeypatch.setattr(path_utils, "kaynak_kokunu_bul", lambda _f: tmp_path / "yok")
    (tmp_path / py.FRONTEND_SURUM_DOSYASI).write_text('{"version": "1.4.9"}', encoding="utf-8")
    assert path_utils.get_app_version() == "1.4.9"
    monkeypatch.setattr(path_utils, "_APP_VERSION", None)


def test_KRITIK_calisma_ani_web_ve_DEMA_TABLODAKI_yerde():
    src = (KOK / "backend" / "server" / "src" / "pemf_backend" / "api" / "api_server.py").read_text(encoding="utf-8")
    cagrilar = {
        ", ".join(map(ast.unparse, d.args))
        for d in ast.walk(ast.parse(src))
        if isinstance(d, ast.Call) and ast.unparse(d.func).endswith("packaged_resource_path")
    }
    assert {"_DEMA_DIST", "_FRONTEND_DIST"} <= cagrilar and "'frontend', 'dist'" not in cagrilar, cagrilar
    import pemf_backend.api.api_server as api

    assert api._FRONTEND_DIST == py.FRONTEND_DIST and api._DEMA_DIST == py.DEMA_DIST
    # kaynaktan koşu: derleme çıktısı; donmuş EXE'deki paket içi yol → test_C6_frontend_tree_one_spot
    kaynakta = KOK / py.KAYNAK_KARSILIGI[py.DEMA_DIST]
    assert api.sim_adaylari[0] == kaynakta
    assert api.sim_path == (str(kaynakta) if (kaynakta / "index.html").is_file() else None)


def test_tablo_dosyadan_yuklenen_kopya_URUNLE_ayni():
    tanim = importlib.util.spec_from_file_location(
        "_c0_py", KOK / "backend" / "server" / "src" / "pemf_backend" / "common" / "package_paths.py"
    )
    kopya = importlib.util.module_from_spec(tanim)
    tanim.loader.exec_module(kopya)
    assert {k: getattr(kopya, k) for k in BUGUNKU} == BUGUNKU


def test_KRITIK_calisma_ani_model_koku_TABLODAKI_yerde(monkeypatch, tmp_path):
    from pemf_backend.ai import model_downloader as md

    monkeypatch.setattr(sys, "_MEIPASS", str(tmp_path), raising=False)
    assert tmp_path / py.AI_MODELLERI in [Path(k) for k in md._candidate_model_roots()]


def test_sozlesme_DOGRUDAN_kosu(monkeypatch, capsys):
    import runpy

    monkeypatch.setattr(sys, "argv", ["package_contract.py", "korumali-paket"])
    with pytest.raises(SystemExit) as cikis:
        runpy.run_path(str(KOK / "tools" / "build" / "package_contract.py"), run_name="__main__")
    assert cikis.value.code == 0 and capsys.readouterr().out.strip() == "pemf_ai"


def test_KRITIK_koruma_denetle_BOS_hedefi_KIRMIZI_sayar(tmp_path, capsys):
    """Dizin VAR ama içinde korumalı modül yok (yalnız `__init__.py`): eskiden "düz .py yok" = yeşildi."""
    (tmp_path / "_internal" / "pemf_ai").mkdir(parents=True)
    (tmp_path / "_internal" / "pemf_ai" / "__init__.py").write_text("", encoding="utf-8")
    sorun = ps.koruma_denetle(tmp_path)
    assert len(sorun) == 1 and "hedefi BOŞ" in sorun[0], sorun
    assert ps.main(["koruma-denetle", str(tmp_path)]) == 1 and "BOŞ" in capsys.readouterr().out
