# Author: mertaygn, cglrgrkn
"""Simülasyon sekmesinin Elmer paketi (2.4.5, Y812): üretici ile sunucudaki sabitler aynı dosyaları anlatır."""

from __future__ import annotations

import hashlib
import zipfile

import pytest
from pemf_backend.simulation import elmer_package

from tools.release import make_elmer_package as maker


@pytest.fixture
def folders(tmp_path):
    elmer, licenses = tmp_path / "elmer", tmp_path / "licenses"
    for name in (*maker.SOLVER_FILES, "bin/ElmerGrid.exe"):
        (elmer / name).parent.mkdir(parents=True, exist_ok=True)
        (elmer / name).write_bytes(name.encode() * 50)
    licenses.mkdir()
    (licenses / "GPL-2.txt").write_bytes(b"GNU GENERAL PUBLIC LICENSE")
    (licenses / "folder").mkdir()
    return elmer, licenses


def test_same_input_gives_the_same_bytes_and_a_true_table(folders, tmp_path, capsys):
    out = [tmp_path / "one.zip", tmp_path / "two.zip"]
    for path in out:
        assert maker.main(["--elmer", str(folders[0]), "--licenses", str(folders[1]), "--out", str(path)]) == 0
    data = out[0].read_bytes()
    assert data == out[1].read_bytes()
    text = capsys.readouterr().out
    assert f"ARCHIVE_SIZE = {len(data)}\n" in text and f'ARCHIVE_SHA256 = "{hashlib.sha256(data).hexdigest()}"' in text
    with zipfile.ZipFile(out[0]) as archive:
        assert archive.namelist() == sorted((*maker.SOLVER_FILES, "NOTICE.txt", "licenses/GPL-2.txt"))
        for name in archive.namelist():
            content = archive.read(name)
            assert f'"{name}": ({len(content)}, "{hashlib.sha256(content).hexdigest()}"),' in text


def test_a_missing_solver_file_or_license_stops_the_build(folders, tmp_path):
    (folders[0] / maker.SOLVER_FILES[-1]).unlink()
    with pytest.raises(FileNotFoundError):
        maker.build(*folders, tmp_path / "x.zip")
    (folders[1] / "GPL-2.txt").unlink()
    with pytest.raises(SystemExit, match="lisans"):
        maker.build(*folders, tmp_path / "x.zip")
    assert not (tmp_path / "x.zip").exists()


def test_KRITIK_server_constants_describe_this_package():
    """Dosya listesi ya da NOTICE değişirse paket yeniden üretilip sabitler yenilenmeli; yoksa indirilen paket reddedilir."""
    files = {name: sha for name, (_size, sha) in elmer_package.FILES.items()}
    assert set(maker.SOLVER_FILES) < set(files)
    assert files["NOTICE.txt"] == hashlib.sha256(maker.NOTICE.encode("ascii")).hexdigest()
    assert {"licenses/GPL-2.txt", "licenses/LGPL-2.1.txt", "licenses/ELMER-LICENSE.md"} < set(files)
    # GPL: kaynak arşivi paketle aynı sürümü taşır ve NOTICE onu adıyla gösterir.
    assert elmer_package.VERSION in maker.SOURCE_ARCHIVE and maker.SOURCE_ARCHIVE in maker.NOTICE
