# Author: mertaygn, cglrgrkn
"""«Kedimin ölçüsü» hesabının alanı, denetim için (`elmer_check.py compare --shape …`): dosyaya yazılmadan önceki sayılar.

python own_fields.py --shape bicim.json --out alan.npz [--mesh <cat-mesh.npz>]
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import numpy as np
from cat_model import SOURCE
from pemf_backend.simulation import field_file, own_cat

MESH = SOURCE.parents[2] / "frontend" / "dema-simulator" / "unit-fields" / "cat-mesh.npz"


def fields(mesh: Path, shape: dict) -> np.ndarray:
    """e [yerleşim, bobin, nokta, 3], tesla·metre / A: hesabın dosyaya giden dizisi."""
    kept, pack = [], field_file.pack
    field_file.pack = lambda e, *rest, **options: kept.append(e) or b""
    try:
        with np.load(mesh) as data:
            own_cat.solve({name: data[name] for name in data.files}, shape)
    finally:
        field_file.pack = pack
    return kept[0]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--shape", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--mesh", type=Path, default=MESH)
    options = parser.parse_args(argv)
    started = time.time()
    np.savez(options.out, e=fields(options.mesh, own_cat.cat_shape(json.loads(options.shape.read_text("utf-8")))))
    print(options.out, round(time.time() - started, 1), "sn")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
