# -*- coding: utf-8 -*-
"""Adı Türkçe harfli klasörü açamayan dış araca verilen yol (`pemf_testkit/short_path.py`): aynı dosyayı gösterir ya da test açıkça atlar."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

from pemf_testkit import cross, short_path

pytestmark = pytest.mark.skipif(sys.platform != "win32", reason="8.3 kısa ad yalnız Windows'ta")


@pytest.fixture
def turkish(tmp_path):
    folder = tmp_path / "Gönül Üçöz"
    folder.mkdir()
    (folder / "k.txt").write_text("ayni", encoding="utf-8")
    return folder


def test_KRITIK_tool_path_is_ascii_and_points_at_the_same_folder(turkish):
    path = short_path.arac_yolu(turkish)
    assert path.isascii() and (Path(path) / "k.txt").read_text(encoding="utf-8") == "ayni"


def test_ascii_path_is_returned_as_is():
    assert short_path.arac_yolu(Path(r"C:\yok\duz ad")) == r"C:\yok\duz ad"


@pytest.mark.parametrize("required", [False, True])
def test_KRITIK_volume_without_short_names_says_so_and_fails_when_required(turkish, monkeypatch, required):
    monkeypatch.setattr(short_path, "kisa_ad", str)
    monkeypatch.setattr(cross, "ZORUNLU", required)
    with pytest.raises(pytest.fail.Exception if required else pytest.skip.Exception, match="8.3 kısa ad kapalı"):
        short_path.arac_yolu(turkish)


def test_folder_that_does_not_exist_keeps_its_own_name(turkish):
    missing = turkish / "yok"
    assert short_path.kisa_ad(missing) == str(missing)
