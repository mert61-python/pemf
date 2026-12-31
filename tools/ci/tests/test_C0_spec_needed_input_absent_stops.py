# -*- coding: utf-8 -*-
"""C0 (istem 91 · Y364 · PLAN-C §b C0-2) — spec'teki SESSİZ `if os.path.exists(...)` atlamaları + kaynaktan TÜRETİLEN hedefler.

ARIZA (PLAN-C §b, ölçüldü @ 8cabb143): 10 girdi (config, deploy, mosquitto, cloudflared, nssm, `frontend/ui/dist`, DEMA, web_static, templates,
pemf_ai) yoksa spec onları SESSİZCE atlıyordu → eksik paket derlenir, sahadaki başlatıcı / çalışma anı yolu arar. Üç hedef (config, pemf_ai,
D4.27) KAYNAK yolundan türetiliyordu → C taşımasında `_internal` yolu sessizce kayar.
DÜZELTME: git'te İZLENEN girdi yoksa derleme DURUR ve girdiyi adlandırır; ÜRETİLEN girdi (web dışa aktarımı, DEMA dist, cloudflared — git
dışı, kaynak-yalnız worktree'de ve CI'da yok) yoksa adı basılır, yayın paketinde paket yol tabanı KIRMIZI verir. Hedefler tek tablodan.
Ölçüm: GERÇEK spec, PyInstaller OLMADAN (D4.27 sürücüsü), GEÇİCİ AYNA proje kökünde — gerçek depo ağacına yazılmaz.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from pemf_testkit import kok

KOK = kok()
from pemf_testkit.package_contract_mirror import sozlesme_aynasi  # noqa: E402
from pemf_testkit.shared import each_model_weight_in_one_package_D427 as d427  # noqa: E402

pytestmark = pytest.mark.skipif(sys.platform != "win32", reason="spec yalnız Windows derlemesinde koşar")


def _ayna(tmp: Path) -> Path:
    kok = tmp / "ayna"
    (kok / "tools" / "build").mkdir(parents=True)
    for ad in ("__init__.py", "make_model_zip.py", "PEMF_Backend_onedir.spec", "dema_claim_check.py"):
        shutil.copy2(KOK / "tools" / "build" / ad, kok / "tools" / "build" / ad)
    shutil.copytree(
        KOK / "backend" / "server" / "src" / "pemf_backend" / "i18n",
        kok / "backend" / "server" / "src" / "pemf_backend" / "i18n",
    )
    (kok / "assets" / "models").mkdir(parents=True)
    shutil.copy2(
        KOK / "assets" / "models" / "ai_models_sha256.json", kok / "assets" / "models" / "ai_models_sha256.json"
    )
    (kok / "backend/ai/src/pemf_ai/ornek").mkdir(parents=True)
    (kok / "backend/ai/src/pemf_ai/ornek/infer.py").write_text("# ornek\n", encoding="utf-8")
    (kok / "backend" / "server" / "config" / "alt").mkdir(parents=True)
    (kok / "backend" / "server" / "config" / "alt" / "ayar.json").write_text("{}", encoding="utf-8")
    kok = sozlesme_aynasi(kok)
    for ad in ("device.env", ".env.example"):
        (kok / "infra" / "deploy" / ad).write_text("PEMF_API_PORT=8000\n", encoding="utf-8")
    return kok


def _kos(kok: Path, tmp: Path) -> tuple[subprocess.CompletedProcess, list]:
    (tmp / "surucu.py").write_text(d427._SURUCU, encoding="utf-8")
    cikti = tmp / "c.json"
    p = subprocess.run(
        [sys.executable, str(tmp / "surucu.py"), str(kok / "tools" / "build" / "PEMF_Backend_onedir.spec"), str(cikti)],
        cwd=str(kok),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=300,
        env={**os.environ, "PEMF_EMBED_MODELS": "0"},
    )
    return p, (json.loads(cikti.read_text(encoding="utf-8"))["datas"] if cikti.exists() else [])


@pytest.fixture(scope="module")
def tam(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("c0_spec_tam")
    p, datas = _kos(_ayna(tmp), tmp)
    assert p.returncode == 0 and datas, (
        f"ayna spec koşmadı (rc={p.returncode}):\n{p.stdout[-1500:]}\n{p.stderr[-1500:]}"
    )
    return p, datas


@pytest.mark.parametrize(
    "girdi",
    [
        "backend/server/config",
        "infra/deploy",
        "backend/server/bin/mosquitto",
        "backend/server/bin/nssm",
        "backend/ai/src/pemf_ai",
        "tools/version/VERSION",
        "tools/version/frontend_version.json",
        "assets/brand/icons/pemf_heart_emf_icon.ico",
    ],
)
def test_KRITIK_izlenen_ZORUNLU_girdi_YOKSA_derleme_DURUR_ve_ADLANDIRIR(tmp_path, girdi):
    kok = _ayna(tmp_path)
    yol = kok / girdi
    shutil.rmtree(yol) if yol.is_dir() else yol.unlink()
    p, _ = _kos(kok, tmp_path)
    cikti = p.stdout + p.stderr
    assert p.returncode != 0, f"zorunlu girdi '{girdi}' yokken spec SESSİZCE geçti:\n{cikti[-1200:]}"
    assert "ZORUNLU paket girdisi yok" in cikti and repr(girdi) in cikti, cikti[-1200:]


def test_KARSIT_tum_girdiler_VARKEN_spec_GECER_uretilenler_ADLANIR(tam):
    p, _ = tam
    cikti = p.stdout + p.stderr
    assert "URETILEN girdi yok" in cikti and "frontend/ui/dist" in cikti and "frontend/dema-simulator/dist" in cikti, (
        cikti[-1500:]
    )


def test_KRITIK_URETILEN_girdi_VARSA_uyari_YOK_ve_tablodaki_hedefe_gomulur(tmp_path):
    kok = _ayna(tmp_path)
    for rel in ("frontend/ui/dist", "backend/server/bin/cloudflared"):
        (kok / rel).mkdir(parents=True)
        (kok / rel / "index.html").write_text("<html></html>", encoding="utf-8")
    dema = kok / "frontend" / "dema-simulator" / "dist"
    dema.mkdir(parents=True)
    from tools.build.dema_claim_check import ZORUNLU_ETIKET, ZORUNLU_ETIKET_EN

    (dema / "index.html").write_text(
        f"<title>PEMF / DEMA Studio</title><p>{ZORUNLU_ETIKET}</p><p>{ZORUNLU_ETIKET_EN}</p>", encoding="utf-8"
    )
    p, datas = _kos(kok, tmp_path)
    assert p.returncode == 0, (p.stdout + p.stderr)[-1500:]
    assert "URETILEN girdi yok" not in p.stdout
    hedefler = {Path(s).relative_to(kok).as_posix(): d for s, d in datas if Path(s).is_relative_to(kok)}
    assert hedefler["frontend/ui/dist"] == os.path.join("frontend", "dist")
    assert hedefler["frontend/dema-simulator/dist"] == str(Path("dema-simulator/dist"))
    assert hedefler["backend/server/bin/cloudflared"] == "bin/cloudflared"


def test_KRITIK_hedefler_TEK_TABLODAN_ve_BUGUNKU_paketle_ayni(tam):
    _, datas = tam
    ayna = Path(datas[0][0]).parents[0]
    hedef = {}
    for s, d in datas:
        hedef.setdefault(Path(s).name, set()).add(d)
    assert hedef["mosquitto"] == {"bin/mosquitto"} and hedef["nssm"] == {"bin/nssm"}
    assert hedef["device.env"] == {"deploy"} and ".env.example" not in hedef, "geliştirici örneği pakete giriyor"
    assert hedef["i18n"] == {"i18n"} and not {"web_static", "templates"} & set(hedef)
    assert hedef["VERSION"] == {"."} and hedef["frontend_version.json"] == {"."}
    assert hedef["ai_models_sha256.json"] == {"pemf_ai"}
    assert hedef["ayar.json"] == {os.path.join("config", "alt")}, "config alt dizini hedefi kaynaktan farklı türedi"
    assert hedef["infer.py"] == {os.path.join("pemf_ai", "ornek")}
    assert ayna  # kullanılmayan değişken uyarısı olmasın


def test_KRITIK_kaynak_TASININCA_paket_hedefi_DEGISMEZ(tmp_path):
    """Korumalı paketin KAYNAĞI başka klasöre giderse (`KORUMALI_KAYNAK`) paket hedefi `_internal/pemf_ai` KALIR.
    Eskiden hedef `os.path.relpath(root, project_path)` idi → `backend/ai/src/...` olurdu (sessiz)."""
    kok = _ayna(tmp_path)
    yeni = kok / "baska" / "yer" / "pemf_ai"
    yeni.parent.mkdir(parents=True)
    shutil.move(str(kok / "backend/ai/src/pemf_ai"), str(yeni))
    sozlesme = kok / "tools" / "build" / "package_contract.py"
    metin = sozlesme.read_text(encoding="utf-8")
    assert metin.count('KORUMALI_KAYNAK = "backend/ai/src/pemf_ai"') == 1
    sozlesme.write_text(
        metin.replace('KORUMALI_KAYNAK = "backend/ai/src/pemf_ai"', 'KORUMALI_KAYNAK = "baska/yer/pemf_ai"'),
        encoding="utf-8",
    )
    p, datas = _kos(kok, tmp_path)
    assert p.returncode == 0, (p.stdout + p.stderr)[-1500:]
    infer = [d for s, d in datas if s.endswith("infer.py")]
    assert infer == [os.path.join("pemf_ai", "ornek")], f"kaynak taşınınca paket hedefi kaydı: {infer}"
