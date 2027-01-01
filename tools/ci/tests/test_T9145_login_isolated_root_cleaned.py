"""T9-145 (istem 133 T9b, R243 D:G2a) — süit `%TEMP%`'e `pemf_test_veri_*` bırakmaz.

`tools/testkit/src/pemf_testkit/plugin.py` her süreçte (denetleyici + her xdist işçisi) `tempfile.mkdtemp(prefix="pemf_test_veri_")` ile bir oturum
kökü açıyor (`_OTURUM_IZOLE`; APPDATA / PEMF_DATA_DIR / cihaz kimliği oraya). Oturum sonunda silinmiyordu: T9b ölçüsü 131
klasör (119'u boş), her tam süitte birikiyordu. Kapı (SURUM-243 T9-145): koşu SONRASI `%TEMP%`'teki `pemf_test_veri_*` sayısı
= ÖNCESİ. Uçtan uca kol alt süreçte gerçek bir pytest oturumu (bu conftest'le) koşturur; TEMP / TMP alt sürece özel boş bir
dizine çevrildiği için "öncesi" 0'dır.
"""

import os
import subprocess
import sys
from pathlib import Path

from pemf_testkit import PLUGIN_YOLU, kok

_KOK = kok()
_IC_BAYRAK = "PEMF_T9145_IC_OTURUM"


def _kayitli_conftest():
    """pytest'in YÜKLEDİĞİ conftest (`import conftest` başka kipte ikinci kopya yaratıp modül düzeyi yan etkileri yeniden
    koşturur — test_vault_sandbox deseni)."""
    c = sys.modules.get("pemf_testkit.plugin")
    assert c is not None and Path(c.__file__).resolve() == PLUGIN_YOLU, (
        "kayıtlı tools/testkit/src/pemf_testkit/plugin.py bulunamadı (içe aktarma kipi değişmiş olabilir)"
    )
    return c


def test_oturum_sonu_kendi_kokunu_icerigiyle_siler(tmp_path, monkeypatch):
    c = _kayitli_conftest()
    kok = tmp_path / "pemf_test_veri_deneme"
    (kok / "PEMF_GUI" / "alt").mkdir(parents=True)
    (kok / "PEMF_GUI" / "alt" / "veri.db").write_bytes(b"x" * 10)
    (kok / "makine_kimligi").mkdir()
    monkeypatch.setattr(c, "_OTURUM_IZOLE", kok)

    c.pytest_sessionfinish(session=None, exitstatus=0)

    assert not kok.exists(), "oturum sonu kendi pemf_test_veri_* kökünü silmedi (T9-145: her süitte birikiyordu)"


def test_ikinci_cagri_ve_olmayan_kok_patlamaz(tmp_path, monkeypatch):
    """sessionfinish + atexit iki kez çağırır; ikincisinde kök yoktur → sessiz geçer."""
    c = _kayitli_conftest()
    kok = tmp_path / "pemf_test_veri_yok"
    monkeypatch.setattr(c, "_OTURUM_IZOLE", kok)
    c._oturum_izole_sil()
    c._oturum_izole_sil()
    assert not kok.exists()


def test_dosya_kisa_sure_tutulunca_yeniden_denenir(tmp_path, monkeypatch):
    """DS-20: silme anında bir dosya başka süreçte açıksa (virüs tarayıcısı, kapanan alt süreç) ilk deneme klasörü bırakır."""
    c = _kayitli_conftest()
    kok = tmp_path / "pemf_test_veri_tutulan"
    kok.mkdir()
    monkeypatch.setattr(c, "_OTURUM_IZOLE", kok)
    gercek, denemeler, beklemeler = c.shutil.rmtree, [], []

    def _rmtree(yol, ignore_errors=False):
        denemeler.append(yol)
        if len(denemeler) == 3:
            gercek(yol, ignore_errors=ignore_errors)

    monkeypatch.setattr(c.shutil, "rmtree", _rmtree)
    c._oturum_izole_sil(bekle=beklemeler.append)
    assert not kok.exists() and len(denemeler) == 3 and beklemeler == [0.1, 0.2]
    # hiç bırakılmazsa sınırlı sayıda dener, patlamaz (atexit ikinci fırsattır)
    kok.mkdir()
    denemeler[:] = [0] * 10
    beklemeler.clear()
    c._oturum_izole_sil(bekle=beklemeler.append)
    assert kok.exists() and len(denemeler) == 15 and len(beklemeler) == 4


def test_onekli_olmayan_dizine_DOKUNMAZ(tmp_path, monkeypatch):
    """Güvenlik: silme yalnız conftest'in kendi açtığı `pemf_test_veri_*` köküne (değer bir gün yanlış bir yola dönerse — ör.
    gerçek veri kökü — hiçbir şey silinmez)."""
    c = _kayitli_conftest()
    yabanci = tmp_path / "PEMF_System"
    yabanci.mkdir()
    (yabanci / "patients.db").write_bytes(b"hasta")
    monkeypatch.setattr(c, "_OTURUM_IZOLE", yabanci)

    c.pytest_sessionfinish(session=None, exitstatus=0)

    hasta = yabanci / "patients.db"
    assert hasta.is_file() and hasta.read_bytes() == b"hasta", "öneksiz (yabancı) dizin silindi"


def test_ic_oturum_veri_kokune_yazar():
    """Uçtan uca kolun İÇ oturumu: gerçek testler gibi veri köküne yazar (boş olmayan kök silinmeli). Dış koşuda da zararsız:
    yazdığı yer o sürecin kendi oturum kökü."""
    veri = _kayitli_conftest()._OTURUM_IZOLE  # test başına fikstür PEMF_DATA_DIR'i tmp_path'e çevirir; oturum kökü bu
    assert veri.name.startswith("pemf_test_veri_") and veri.is_dir()
    (veri / "PEMF_GUI" / "ic_oturum").mkdir(parents=True, exist_ok=True)
    (veri / "PEMF_GUI" / "ic_oturum" / "iz.txt").write_text("x", encoding="utf-8")
    if os.environ.get(_IC_BAYRAK) == "1":
        print(f"IC_KOK={veri}")


def _ic_oturum(tmp_path, *ek):
    temp = tmp_path / "temp"
    temp.mkdir()
    ortam = dict(os.environ)
    ortam.update({"TEMP": str(temp), "TMP": str(temp), "TMPDIR": str(temp), _IC_BAYRAK: "1"})
    # Dış koşunun kapsam / xdist işçi değişkenleri iç oturuma geçmesin (iç süreç kendi ölçüsünü yazmaz).
    for anahtar in [k for k in ortam if k.startswith(("COV_CORE_", "PYTEST_XDIST", "PYTEST_CURRENT_TEST"))]:
        ortam.pop(anahtar)
    ortam.pop("PYTEST_ADDOPTS", None)
    once = sorted(p.name for p in temp.glob("pemf_test_veri_*"))
    sonuc = subprocess.run(
        [
            sys.executable,
            "-m",
            "pytest",
            "-q",
            "-s",
            "-p",
            "no:cacheprovider",
            "-p",
            "no:randomly",
            "--basetemp",
            str(tmp_path / "bt"),
            "-o",
            "addopts=",
            f"{Path(__file__).resolve().relative_to(_KOK).as_posix()}::test_ic_oturum_veri_kokune_yazar",
            *ek,
        ],
        cwd=_KOK,
        env=ortam,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=600,
    )
    sonra = sorted(p.name for p in temp.glob("pemf_test_veri_*"))
    return once, sonra, sonuc


def test_UCTAN_UCA_oturum_bitince_TEMPte_pemf_test_veri_kalmaz(tmp_path):
    once, sonra, sonuc = _ic_oturum(tmp_path)
    assert sonuc.returncode == 0, f"iç oturum düştü:\n{sonuc.stdout[-3000:]}\n{sonuc.stderr[-3000:]}"
    assert "IC_KOK=" in sonuc.stdout, "iç test koşmadı (kök gerçekten kullanılmadı)"
    ic_kok = sonuc.stdout.split("IC_KOK=", 1)[1].splitlines()[0].strip()
    assert Path(ic_kok).parent.resolve() == (tmp_path / "temp").resolve(), (
        f"iç oturum kökü özel TEMP'te değil: {ic_kok}"
    )
    assert sonra == once == [], (
        f"T9-145 kapısı: koşu sonrası %TEMP% pemf_test_veri_* {len(sonra)} ≠ öncesi {len(once)}: {sonra}"
    )


def test_UCTAN_UCA_xdist_iscileri_de_birakmaz(tmp_path):
    """Y312 paralel süit: denetleyici + her işçi kendi kökünü açar — hepsi silinmeli."""
    once, sonra, sonuc = _ic_oturum(tmp_path, "-n", "2")
    assert sonuc.returncode == 0, f"iç xdist oturumu düştü:\n{sonuc.stdout[-3000:]}\n{sonuc.stderr[-3000:]}"
    assert sonra == once == [], (
        f"xdist: koşu sonrası %TEMP% pemf_test_veri_* {len(sonra)} ≠ öncesi {len(once)}: {sonra}"
    )
