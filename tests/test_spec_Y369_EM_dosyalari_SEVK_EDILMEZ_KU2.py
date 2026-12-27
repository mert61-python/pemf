# -*- coding: utf-8 -*-
"""KU2 (istem 78) · Y369 — hocanın EM doz modelleri SİLİNDİ; diskteki kopyaları KU2b'ye dek durur ama SEVK EDİLMEZ.

Ölçüldü (KU2 derleme dumanı, 04-12): EM kodu ve profil tarifi kalktıktan sonra spec, modül dizinindeki git dışı EM ölçekleyicilerini
(`ai_hub/inference_em_petri/scaler_*.pkl` ×3) "küçük model dosyası" diye app katmanına gömüyordu → `base-app.zip` EM taşırdı. Profil
tarifinden çıkan küçük EM dosyaları (`assets/models/ai_models/ai_hub/em_*`) D4.27 döngüsüne de düşer, gömülü `ai_models`'a da girer.
Süzgecin tek kaynağı `make_model_zip.PAKET_DISI`'nin Y369 kayıtları (KU2b'de blok silinince süzgeç boşalır).

Ölçüm: spec PyInstaller OLMADAN, D4.27 testinin KENDİ sürücüsüyle, GEÇİCİ AYNA proje kökünde (gerçek depo ağacına yazılmaz).
KARŞIT: süzgeç satırı boş kümeye çevrilen spec kopyasında aynı EM dosyaları GÖMÜLÜR (düzenek EM'i gerçekten görüyor).
"""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from pemf_testkit import kok

KOK = kok()

from pemf_testkit.ortak import her_model_agirligi_bir_PAKETE_duser_D427 as d427  # noqa: E402
from pemf_testkit.paket_sozlesmesi_aynasi import sozlesme_aynasi  # noqa: E402

pytestmark = pytest.mark.skipif(sys.platform != "win32", reason="spec yalnız Windows derlemesinde koşar")

_RA_EM = "ai_hub/em_kedi/scaler_X.pkl"  # assets/models'teki küçük EM dosyası (app katmanı + gömülü ai_models yolu)
_MODUL_EM = "ai_hub/inference_em_petri/scaler_X.pkl"  # modül yanındaki git dışı EM ölçekleyicisi (ölçülen sızıntı)
_KONTROL = (
    "ai_hub/inference_ornek_y369/olcek.pkl"  # hiçbir pakette olmayan EM DIŞI küçük dosya → app katmanına GÖMÜLMELİ
)
#: Model adı → ayna kökteki modül yanı (`ai_hub/<modül>/…` → `backend/ai/src/pemf_ai/<modül>/…`).
_YAN = {ad: ad.replace("ai_hub/", "backend/ai/src/pemf_ai/", 1) for ad in (_MODUL_EM, _KONTROL)}
_SUZGEC = "_Y369_SEVK_DISI = {_r for _r, (_p, _gerekce) in _PAKET_DISI.items() if _gerekce.startswith('Y369')}"


def _ayna(tmp: Path, suzgec_bos: bool = False) -> Path:
    kok = tmp / "ayna"
    (kok / "tools" / "build").mkdir(parents=True)
    for ad in ("__init__.py", "make_model_zip.py", "PEMF_Backend_onedir.spec"):
        shutil.copy2(KOK / "tools" / "build" / ad, kok / "tools" / "build" / ad)
    if suzgec_bos:
        spec = kok / "tools" / "build" / "PEMF_Backend_onedir.spec"
        metin = spec.read_text(encoding="utf-8")
        assert metin.count(_SUZGEC) == 1, "Y369 süzgeç satırı spec'te bulunamadı (test düzeneği bayat)"
        spec.write_text(metin.replace(_SUZGEC, "_Y369_SEVK_DISI = set()"), encoding="utf-8")
    ra = kok / "assets" / "models" / "ai_models"
    for rel, icerik in ((_RA_EM, b"EM-assets_models"), (_KONTROL, b"KONTROL-assets_models")):
        (ra / rel).parent.mkdir(parents=True, exist_ok=True)
        (ra / rel).write_bytes(icerik)
    (kok / _YAN[_MODUL_EM]).parent.mkdir(parents=True)
    (kok / _YAN[_MODUL_EM]).write_bytes(b"EM-modul-yani")
    (kok / _YAN[_MODUL_EM]).with_name("__init__.py").write_text("# fantom CV paketi kalir\n", encoding="utf-8")
    (kok / _YAN[_KONTROL]).parent.mkdir(parents=True)
    (kok / _YAN[_KONTROL]).parent.joinpath("infer.py").write_text("# ornek\n", encoding="utf-8")
    shutil.copytree(
        KOK / "backend" / "server" / "src" / "pemf_backend" / "i18n",
        kok / "backend" / "server" / "src" / "pemf_backend" / "i18n",
    )
    shutil.copy2(
        KOK / "assets" / "models" / "ai_models_sha256.json", kok / "assets" / "models" / "ai_models_sha256.json"
    )
    # C0: spec paket içi yolları tek tablodan okur ve izlenen zorunlu girdi yoksa DURUR → ayna sözleşmeyi de taşır.
    return sozlesme_aynasi(kok)


def _datas(tmp: Path, kok: Path) -> list[tuple[str, str]]:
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
    )
    assert p.returncode == 0 and cikti.exists(), (p.stdout + p.stderr)[-1500:]
    return [
        (Path(s).resolve().relative_to(kok.resolve()).as_posix(), d.replace("\\", "/"))
        for s, d in json.loads(cikti.read_text(encoding="utf-8"))["datas"]
        if Path(s).resolve().is_relative_to(kok.resolve())
    ]


def test_on_kosul_test_yollari_PAKET_DISI_Y369_kaydinda():
    """Düzenek gerçek Y369 kayıtlarını kullanır — yollar listeden çıkarsa test sahte yeşil vermesin."""
    # Modül `test_make_model_zip_atomik` / DK ile AYNI adla (`make_model_zip`) yüklenir: `tools.build.make_model_zip` adıyla ikinci
    # kopya o kapının "modül İKİ isimle yüklenmiş" denetimini aynı xdist işçisinde düşürüyordu (ölçüldü KU2 Y30, 04-12).
    import make_model_zip

    for rel in (_RA_EM, _MODUL_EM):
        assert make_model_zip.PAKET_DISI[rel][1].startswith("Y369"), rel
    assert _KONTROL not in make_model_zip.PAKET_DISI


def test_KRITIK_Y369_EM_dosyalari_app_katmanina_modul_dizinine_ve_gomulu_ai_models_a_GIRMEZ(tmp_path):
    datas = _datas(tmp_path, _ayna(tmp_path))
    kaynaklar = {s for s, _d in datas}
    assert "assets/models/ai_models/" + _RA_EM not in kaynaklar, (
        "assets/models EM dosyası sevk ağacına girdi (app / ai_models)"
    )
    assert _YAN[_MODUL_EM] not in kaynaklar, (
        "modül yanındaki EM ölçekleyicisi app katmanına girdi (KU2 derleme dumanında ölçülen)"
    )
    # KARŞIT (aynı koşu): EM dışı küçük dosya hem app katmanına hem gömülü ai_models'a gider; EM paketinin .py'si kalır
    hedefler = {d for s, d in datas if s == "assets/models/ai_models/" + _KONTROL}
    assert hedefler == {"pemf_ai/inference_ornek_y369", "ai_models/ai_hub/inference_ornek_y369"}, hedefler
    assert "backend/ai/src/pemf_ai/inference_em_petri/__init__.py" in kaynaklar


def test_KARSIT_suzgec_bosken_ayni_EM_dosyalari_GOMULUR(tmp_path):
    """Süzgeç (tek satır) boş kümeye çevrilince ölçülen sızıntı geri gelir → kapı süzgecin kendisini ölçüyor."""
    kaynaklar = {s for s, _d in _datas(tmp_path, _ayna(tmp_path, suzgec_bos=True))}
    assert _YAN[_MODUL_EM] in kaynaklar
    assert "assets/models/ai_models/" + _RA_EM in kaynaklar
