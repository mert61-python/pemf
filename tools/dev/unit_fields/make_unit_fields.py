# Author: mertaygn, cglrgrkn
"""`frontend/dema-simulator/unit-fields/unit-fields.bin` üretici: yedi bobinin, iki yerleşimde, kedinin içindeki birim elektrik alanı.

    node scene_points.mjs <upstream> points.json
    python make_unit_fields.py --studio <upstream> --points points.json --out unit-fields.bin --report rapor.json

`<upstream>` = `frontend/dema-simulator/upstream` (hocanın `web/` ve `model/` klasörleri). Ayrı bir sanal ortam ister: numpy, scipy, gmsh, vtk
(ürünün kilit dosyalarına GİRMEZ). İki ağda çözer (`--body/--surface` ve iki katı), bölge ortalamalarının farkını rapora yazar.

Dosyada yalnız `e` vardır (E = 2πf·|e|·I); B kapalı biçimle `unit-fields.mjs`de hesaplanır. Biçim: 8 bayt imza · uint32 başlık uzunluğu ·
JSON başlık · gzip gövde (hacim ızgarası maskesi, yüzey noktaları, bobin başına nicemlenmiş üç bileşen; `unit-fields.mjs` okur).
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import math
import struct
import time
from pathlib import Path

import numpy as np
from cat_model import PLACEMENTS, coil_field, load, vector_to_cat
from induced_field import Body, mesh_cat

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


def solve(cabinet: dict, body: Body, points: np.ndarray) -> np.ndarray:
    """e [yerleşim, bobin, nokta, 3], tesla·metre / A."""
    found, weights = body.locate(points)
    fields = np.empty((len(PLACEMENTS), 7, len(points), 3))
    for p, placement in enumerate(PLACEMENTS):
        for k in range(7):
            phi = body.solve(coil_field(cabinet, k, placement, body.quadrature_mm)[1])
            fields[p, k] = coil_field(cabinet, k, placement, points)[1] + body.gradient(phi, found, weights)
    return fields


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


def region_change(coarse: np.ndarray, fine: np.ndarray, regions: np.ndarray) -> list[list[float]]:
    """Bobin başına bölge ortalaması |e|'nin iki ağ arasındaki en büyük farkı (%)."""
    a, b = np.linalg.norm(coarse, axis=-1), np.linalg.norm(fine, axis=-1)
    return (
        np.max(
            [
                np.abs(a[..., regions == r].mean(-1) / b[..., regions == r].mean(-1) - 1) * 100
                for r in np.unique(regions)
            ],
            0,
        )
        .round(2)
        .tolist()
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    for name in ("studio", "points", "out", "report"):
        parser.add_argument(f"--{name}", type=Path, required=True)
    parser.add_argument("--body", type=float, default=5.5)
    parser.add_argument("--surface", type=float, default=3.0)
    parser.add_argument("--fields", type=Path, help="önceki koşunun rapor.npz'i: yeniden çözmeden yalnız dosyayı yazar")
    parser.add_argument("--created", default=time.strftime("%Y-%m-%d"))
    options = parser.parse_args(argv)
    cabinet, cat = load(options.studio)
    scene = json.loads(options.points.read_text("utf-8"))
    surface, volume = np.array(scene["surface"], float), np.array(scene["volume"], float)
    everything, regions = np.concatenate([surface, volume]), np.array(scene["volumeRegions"])
    results, meshes = [], []
    if options.fields:
        saved = np.load(options.fields)
        results, meshes = [saved["coarse"], saved["e"]], json.loads(str(saved["meshes"]))
    for factor in () if options.fields else (2, 1):
        started = time.time()
        body = Body(*mesh_cat(cat, options.body * factor, options.surface * factor))
        results.append(solve(cabinet, body, everything))
        meshes.append(
            {
                "tetrahedra": len(body.tets),
                "volume_cm3": round(body.volume.sum() * 1e6, 1),
                "seconds": round(time.time() - started),
            }
        )
        print(meshes[-1], "deriden en çok", round(float(body.moved_mm.max()), 2), "mm", flush=True)
    if not options.fields:
        np.savez(options.report.with_suffix(".npz"), coarse=results[0], e=results[1], meshes=json.dumps(meshes))
    raw, steps, grid = encode(results[1], surface, volume)
    sources = {
        n: hashlib.sha256((options.studio / "model" / n).read_bytes()).hexdigest()
        for n in ("cabinet.json", "cat-sphinx.json")
    }
    header = {
        "version": 1,
        "created": options.created,
        "source": {"studio": "cellular1973-ai/pemf-dema-studio (MIT, Adnan Kaya)", "sha256": sources},
        "solver": "tools/dev/unit_fields/make_unit_fields.py",
        "method": {"B": "formula", "E": "finite-element"},
        "conductivity": CONDUCTIVITY,
        "cage": False,
        "frequencies": None,
        "mesh": meshes[1],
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
    options.out.write_bytes(MAGIC + struct.pack("<I", len(text)) + text + gzip.compress(raw, 9, mtime=0))
    count = len(surface)
    report = {
        "meshes": meshes,
        "bytes": options.out.stat().st_size,
        "change": region_change(*(r[:, :, count:] for r in results), regions),
    }
    options.report.write_text(json.dumps(report, indent=1), "utf-8")
    print(json.dumps(report))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
