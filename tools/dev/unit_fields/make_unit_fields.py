# Author: mertaygn, cglrgrkn
"""`frontend/dema-simulator/unit-fields/unit-fields.bin` üretici: yedi bobinin, iki yerleşimde, kedinin içindeki birim elektrik alanı.

    node scene_points.mjs <upstream> points.json
    python make_unit_fields.py --studio <upstream> --points points.json --out unit-fields.bin --report rapor.json

`<upstream>` = `frontend/dema-simulator/upstream` (hocanın `web/` ve `model/` klasörleri). Ayrı bir sanal ortam ister: numpy, scipy, gmsh, vtk
(ürünün kilit dosyalarına GİRMEZ). İki ağda çözer (`--body/--surface` ve iki katı), bölge ortalamalarının farkını rapora yazar.

Dosyada yalnız `e` vardır (E = 2πf·|e|·I); B kapalı biçimle `unit-fields.mjs`de hesaplanır. Çözücü ve dosya biçimi ürünün modülleridir
(`pemf_backend.simulation.induced_field`, `field_file`): «Kedimin ölçüsü» hesabı da aynı kodu kullanır.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import time
from pathlib import Path

import numpy as np
from cat_model import PLACEMENTS, coil_field, load
from induced_field import Body, mesh_cat
from pemf_backend.simulation import field_file


def solve(cabinet: dict, body: Body, points: np.ndarray) -> np.ndarray:
    """e [yerleşim, bobin, nokta, 3], tesla·metre / A."""
    found, weights = body.locate(points)
    fields = np.empty((len(PLACEMENTS), 7, len(points), 3))
    for p, placement in enumerate(PLACEMENTS):
        loads = [body.load(coil_field(cabinet, k, placement, body.quadrature_mm)[1]) for k in range(7)]
        phi = body.solve(np.stack(loads, 1))
        for k in range(7):
            fields[p, k] = coil_field(cabinet, k, placement, points)[1] + body.gradient(phi[:, k], found, weights)
    return fields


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


def sources(studio: Path) -> dict[str, str]:
    return {
        n: hashlib.sha256((studio / "model" / n).read_bytes()).hexdigest() for n in ("cabinet.json", "cat-sphinx.json")
    }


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
    extra = {
        "created": options.created,
        "source": {"studio": "cellular1973-ai/pemf-dema-studio (MIT, Adnan Kaya)", "sha256": sources(options.studio)},
        "solver": "tools/dev/unit_fields/make_unit_fields.py",
        "mesh": meshes[1],
    }
    options.out.write_bytes(field_file.pack(results[1], surface, volume, cabinet, extra, 9))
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
