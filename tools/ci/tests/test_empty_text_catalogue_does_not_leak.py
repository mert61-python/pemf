# Author: mertaygn, cglrgrkn
"""DS-18 (INC-M-2) — `sys.frozen` taklidi altında boş okunan metin kataloğu sonraki teste SIZMAZ."""

import os
import subprocess
import sys
from pathlib import Path

import pytest

from pemf_testkit import kok, plugin


@pytest.fixture
def ceviri(monkeypatch):
    from pemf_backend.common import translate as ceviri

    monkeypatch.setattr(ceviri, "_kataloglar", None)
    return ceviri


def test_catalogue_read_while_frozen_is_dropped(ceviri, tmp_path):
    with pytest.MonkeyPatch.context() as mp:  # test_OF1e_KARAR_TABLOSU… hücresinin yaptığı
        mp.setattr(sys, "frozen", True, raising=False)
        mp.setattr(sys, "executable", str(tmp_path / "PEMF_Backend.exe"))
        assert ceviri.kataloglar() == {"tr": {}, "en": {}}, "senaryo kurulmadı"
    with pytest.raises(KeyError):
        ceviri.t("hata.diskDolu")
    plugin._drop_empty_catalogue()
    assert ceviri.t("hata.diskDolu", dil="tr") != ceviri.t("hata.diskDolu", dil="en")


def test_full_catalogue_is_kept(ceviri):
    loaded = ceviri.kataloglar()
    plugin._drop_empty_catalogue()
    assert ceviri._kataloglar is loaded, "dolu önbellek her testte yeniden okunuyor"


def test_nothing_loaded_is_fine(ceviri, monkeypatch):
    plugin._drop_empty_catalogue()
    assert ceviri._kataloglar is None
    monkeypatch.delitem(sys.modules, "pemf_backend.common.translate")
    plugin._drop_empty_catalogue()  # modülü içe aktarmayan süitte de düşmez
    assert "pemf_backend.common.translate" not in sys.modules


def test_the_cleanup_runs_between_real_tests(tmp_path):
    """Kablo: ayrı bir pytest sürecinde ilk test kataloğu taklit altında boş okur, ikincisi metin ister."""
    f = tmp_path / "test_two.py"
    f.write_text(
        "import sys\n"
        "from pemf_backend.common import translate as ceviri\n"
        "def test_a(monkeypatch, tmp_path):\n"
        "    ceviri._kataloglar = None\n"
        "    monkeypatch.setattr(sys, 'frozen', True, raising=False)\n"
        "    monkeypatch.setattr(sys, 'executable', str(tmp_path / 'x.exe'))\n"
        "    assert ceviri.kataloglar()['tr'] == {}\n"
        "def test_b():\n"
        "    assert ceviri.t('hata.diskDolu', dil='tr')\n",
        encoding="utf-8",
    )
    env = {k: v for k, v in os.environ.items() if not k.startswith(("COV_CORE_", "PYTEST_"))}
    r = subprocess.run(
        [
            sys.executable,
            "-m",
            "pytest",
            "-q",
            "-p",
            "no:cacheprovider",
            "-p",
            "pemf_testkit.plugin",
            "-c",
            str(kok() / "pyproject.toml"),
        ]
        # `--confcutdir`: üst klasörler taranmaz (%TEMP%'te o anda silinen bir klasör toplamayı düşürüyordu).
        + [f"--rootdir={kok()}", f"--confcutdir={tmp_path}", f"--basetemp={tmp_path / 'bt'}", str(f)],
        cwd=kok(),
        env={**env, "PYTHONPATH": str(Path(plugin.__file__).parents[1])},
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=300,
    )
    assert "2 passed" in r.stdout, r.stdout[-1500:] + r.stderr[-800:]
