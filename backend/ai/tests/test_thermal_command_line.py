# -*- coding: utf-8 -*-
"""Termal tahminin komut satırı (geliştirici aracı): tek görüntü, klasör ve etkileşimli kip; okunamayan dosya ötekileri düşürmez.

Model sahte (sabit lojit), görüntü okuma ve ölçekleme gerçek."""

from __future__ import annotations

import sys

import numpy as np
import pytest
from pemf_ai.cat_thermal import inference_cat_thermal as ict
from PIL import Image


class _Session:
    """Parlak görüntüye "hasta", koyuya "sağlıklı" diyen model."""

    def run(self, _out, feeds):
        x = feeds["x"]
        assert x.shape == (1, 3, ict.IMGSZ, ict.IMGSZ) and x.dtype == np.float32
        return [np.array([4.0 if x.mean() > 0 else -4.0])]


@pytest.fixture
def cli(monkeypatch, tmp_path, capsys):
    def _init(self, model_name=ict.DEFAULT_MODEL, *a, **k):
        self.session, self.input_name = _Session(), "x"

    monkeypatch.setattr(ict.CatThermalPredictor, "__init__", _init)
    Image.new("RGB", (40, 30), (250, 250, 250)).save(tmp_path / "a_hot.jpg")
    Image.new("RGB", (40, 30), (5, 5, 5)).save(tmp_path / "b_cold.png")
    (tmp_path / "c_broken.jpeg").write_bytes(b"not an image")

    def _run(*args) -> str:
        monkeypatch.setattr(sys, "argv", ["inference_cat_thermal.py", *map(str, args)])
        ict.main()
        return capsys.readouterr().out

    return _run


def test_one_image(cli, tmp_path):
    out = cli("--image", tmp_path / "a_hot.jpg")
    assert "🔴 Sick" in out and "%98.2" in out, out
    assert "🟢 Healthy" in cli("--image", tmp_path / "b_cold.png")


def test_a_folder_lists_every_file_even_the_broken_one(cli, tmp_path):
    out = cli("--source", tmp_path)
    assert "3 goruntu isleniyor" in out and "Sonuc: 1 Healthy, 1 Sick" in out, out
    rows = [s.split() for s in out.splitlines() if s.strip().startswith(("a_hot", "b_cold", "c_broken"))]
    assert [(r[0], r[2]) for r in rows] == [
        ("a_hot.jpg", "Sick"),
        ("b_cold.png", "Healthy"),
        ("c_broken.jpeg", "ERROR"),
    ]


def test_interactive_mode_goes_on_after_a_missing_and_a_broken_file(cli, tmp_path, monkeypatch):
    lines = iter([tmp_path / "missing.jpg", tmp_path / "c_broken.jpeg", tmp_path / "a_hot.jpg", "q"])
    monkeypatch.setattr("builtins.input", lambda _prompt: str(next(lines)))
    out = cli()
    assert out.index("Dosya bulunamadi") < out.index("Hata:") < out.index("🔴 Sick | Sick: %98.2 | Guven: %98.2"), out
