# Author: mertaygn, cglrgrkn
"""`unit-fields.bin` biçiminin yazan yanı: yedi bobinin iki yatış yerinde, kedinin içindeki birim elektrik alanı (1 A tepe, 1 Hz).

Biçim: 8 bayt imza · uint32 başlık uzunluğu · JSON başlık · gzip gövde (hacim ızgarası maskesi, yüzey noktaları, bobin başına nicemlenmiş üç
bileşen). Tek okuyucusu `frontend/dema-simulator/unit-fields/unit-fields.mjs`dir. Standart kedinin dosyasını `tools/dev/unit_fields/` üretir,
ölçüsü girilen kedininkini `own_cat.py`.
"""

from __future__ import annotations

import gzip
import hashlib
import json
import math
import struct

import numpy as np

from pemf_backend.simulation.induced_field import PLACEMENTS, vector_to_cat

MAGIC = b"PEMFUF1\n"
STEP_MM = 4
SIDES = 24
#: nicemleme hatası (vektör boyu) bobinin ortalama |e|'sinin en çok bu kadarı
QUANTUM = 0.005
CONDUCTIVITY = 0.3


def planes(values: np.ndarray) -> bytes:
    """Farklar 16 bitte sarılır (çözerken toplam da sarılır): zikzak, önce düşük sonra yüksek baytlar (gzip'e uygun)."""
    wrapped = (values + 0x8000) % 0x10000 - 0x8000
    folded = np.where(wrapped >= 0, 2 * wrapped, -2 * wrapped - 1)
    return (folded & 0xFF).astype(np.uint8).tobytes() + (folded >> 8).astype(np.uint8).tobytes()


def surface_residual(q: np.ndarray) -> np.ndarray:
    """q[i] − (q[i−1] + q[i−24] − q[i−25]): halka boyunca ve halkalar arası düzgün."""
    padded = np.concatenate([np.zeros(SIDES + 1, np.int64), q])
    i = np.arange(len(q)) + SIDES + 1
    return q - padded[i - 1] - padded[i - SIDES] + padded[i - SIDES - 1]


class Lattice:
    """Hacim noktalarının 4 mm ızgarası; sıra x, y, z (z en hızlı)."""

    def __init__(self, points: np.ndarray):
        self.low = points.min(0).astype(int)
        index = np.rint((points - self.low) / STEP_MM).astype(int)
        if not np.array_equal(index * STEP_MM + self.low, points):
            raise ValueError("hacim noktaları 4 mm ızgarada değil")
        self.shape = index.max(0) + 1
        self.mask = np.zeros(self.shape, bool)
        self.mask[tuple(index.T)] = True
        if not np.array_equal(np.argwhere(self.mask), index):
            raise ValueError("hacim noktalarının sırası beklenen değil")

    def _shifted(self, dense: np.ndarray, *steps: int) -> np.ndarray:
        padded = np.pad(dense, 1)[:-1, :-1, :-1]
        return np.roll(padded, steps, (0, 1, 2))[1:, 1:, 1:]

    def residual(self, q: np.ndarray) -> np.ndarray:
        """Yedi komşu da kedinin içindeyse üç boyutlu Lorenzo kestirimi; değilse z, y, x komşularından ilk bulunan; hiçbiri yoksa 0."""
        dense = np.zeros(self.shape, np.int64)
        dense[self.mask] = q
        corners = [s for s in np.ndindex(2, 2, 2) if any(s)]
        value = {s: self._shifted(dense, *s) for s in corners}
        there = {s: self._shifted(self.mask, *s) for s in corners}
        guess = np.zeros(self.shape, np.int64)
        for s in ((1, 0, 0), (0, 1, 0), (0, 0, 1)):
            guess = np.where(there[s], value[s], guess)
        whole = np.all([there[s] for s in corners], 0)
        guess = np.where(whole, sum((1 if sum(s) % 2 else -1) * value[s] for s in corners), guess)
        return (dense - guess)[self.mask]


def encode(fields: np.ndarray, surface: np.ndarray, volume: np.ndarray) -> tuple[bytes, list[list[float]], dict]:
    """(gövde, bobin başına adım [mV/m / (A·Hz)], ızgara başlığı)"""
    lattice, count = Lattice(volume), len(surface)
    scaled = fields * 2 * math.pi * 1000
    where = np.rint(surface * 100).astype(np.int64)
    if np.abs(where).max() > 0x7FFF:
        raise ValueError("yüzey noktası 16 bite sığmıyor")
    parts = [np.packbits(lattice.mask).tobytes()] + [planes(surface_residual(where[:, c])) for c in range(3)]
    steps = 2 * QUANTUM / math.sqrt(3) * np.linalg.norm(scaled[:, :, count:], axis=-1).mean(-1)
    for p, k in np.ndindex(steps.shape):
        q = np.rint(scaled[p, k] / steps[p, k]).astype(np.int64)
        if np.abs(q).max() > 0x7FFF:
            raise ValueError("alan 16 bite sığmıyor")
        parts += [planes(surface_residual(q[:count, c])) for c in range(3)] + [
            planes(lattice.residual(q[count:, c])) for c in range(3)
        ]
    return (
        b"".join(parts),
        steps.tolist(),
        {"low": lattice.low.tolist(), "shape": lattice.shape.tolist(), "step": STEP_MM},
    )


def coil_table(cabinet: dict) -> list[dict]:
    """`cabinet.json`dan: numara, eksen, akım yönü (+1 A'in manyetik momenti eksenin + yönündeyse +1), merkez; kedi çerçevesinde moment yönü."""
    rows = []
    for k, coil in enumerate(cabinet["coils"]):
        axis = np.eye(3)["xyz".index(coil["axis"])] * coil["sign"]
        moment = {p: (vector_to_cat(p, axis) + 0.0).tolist() for p in PLACEMENTS}
        rows.append({"number": k + 1, **{key: coil[key] for key in ("axis", "sign", "center")}, "moment": moment})
    return rows


def pack(fields, surface, volume, cabinet: dict, extra: dict, level: int = 6) -> bytes:
    """Bütün dosya; `extra` başlığa eklenir."""
    raw, steps, grid = encode(fields, surface, volume)
    header = {
        "version": 1,
        **extra,
        "method": {"B": "formula", "E": "finite-element"},
        "conductivity": CONDUCTIVITY,
        "cage": False,
        "frequencies": None,
        "units": {"B": "mT/A", "E": "mV/m/A (step: /Hz)", "current": "peak"},
        "winding": {key: cabinet[key] for key in ("radius", "halfHeight", "turns")},
        "coils": coil_table(cabinet),
        "placements": list(PLACEMENTS),
        "points": {"surface": len(surface), "volume": len(volume)},
        "grid": grid,
        "steps": steps,
        "sha256": hashlib.sha256(raw).hexdigest(),
    }
    text = json.dumps(header, ensure_ascii=False, separators=(",", ":")).encode()
    return MAGIC + struct.pack("<I", len(text)) + text + gzip.compress(raw, level, mtime=0)


def corner_weights(corners: np.ndarray, points: np.ndarray) -> np.ndarray:
    """Noktaların dörtyüzlülerindeki köşe ağırlıkları [nokta, 4]; yüzlü derinin az dışında kalan nokta dörtyüzlünün yüzüne çekilir."""
    inner = np.linalg.solve(np.swapaxes(corners[:, 1:] - corners[:, :1], 1, 2), (points - corners[:, 0])[..., None])[
        ..., 0
    ]
    weights = np.clip(np.concatenate([1 - inner.sum(1, keepdims=True), inner], 1), 0, None)
    return weights / weights.sum(1, keepdims=True)


def interpolate(corners: np.ndarray, weights: np.ndarray) -> np.ndarray:
    return np.einsum("nc,ncx->nx", weights, corners)
