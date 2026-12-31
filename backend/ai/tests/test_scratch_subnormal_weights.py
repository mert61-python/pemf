# -*- coding: utf-8 -*-
"""Yara modelinin olağan aralığın altındaki ağırlıkları yüklemede sıfırlanır; ötekilere dokunulmaz.

Ölçü (31-12): CPN ağırlıklarının %43'ü böyle; Intel işlemcide aynı evrişim 1,27 yerine 119,8 sn sürüyordu."""

from __future__ import annotations

import pytest

from pemf_testkit import cross

torch = cross.paket_yoksa_atla("torch", sebep="torch yok — ağırlık testi atlanır")

from pemf_ai.inference_scratch_assay import inference_scratch_assay as m  # noqa: E402

TINY = torch.finfo(torch.float32).tiny
WEIGHTS = [1e-40, -1e-40, 0.0, TINY, -TINY, 0.5, -3.0, 1e-30]
CLEAN = [0.0, 0.0, 0.0, TINY, -TINY, 0.5, -3.0, 1e-30]


class _Net(torch.nn.Module):
    def __init__(self):
        super().__init__()
        self.weight = torch.nn.Parameter(torch.tensor(WEIGHTS))
        self.register_buffer("running", torch.tensor([2e-42, 1.0]))
        self.register_buffer("count", torch.tensor([7]))


@pytest.fixture
def predictor(monkeypatch, tmp_path):
    class _Interface:
        def __init__(self, path, **options):
            self.model = _Net()

    monkeypatch.setattr(m, "_cell_import", lambda: (_Interface, None))
    model = tmp_path / "model.pt"
    model.write_bytes(b"x")
    return m.CellSegmentationPredictor(model, device="cpu")


def test_loading_zeroes_only_the_subnormal_weights(predictor):
    net = predictor.cpn.model
    assert net.weight.tolist() == torch.tensor(CLEAN).tolist()
    assert net.running.tolist() == [0.0, 1.0]
    assert net.count.tolist() == [7]


def test_the_number_of_zeroed_weights_is_reported():
    net = _Net()
    assert m._zero_subnormal_weights(net) == 3
    assert m._zero_subnormal_weights(net) == 0
