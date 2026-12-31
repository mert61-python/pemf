# Author: mertaygn, cglrgrkn
"""«Kedimin ölçüsü»: standart sfenks kedisinin ağı ölçüye göre biçimlendirilir, yedi bobinin elektrik alanı o kedide YENİDEN çözülür (Y848).

Standart kedinin alan dosyası ölçeklenmez. Paketteki hazır ağın (`cat-mesh.npz`) düğümleri taşınır, iki yatış yerinin 14 alanı aynı ağda sonlu
elemanla çözülür (`induced_field.py`) ve aynı noktalarda aynı dosya biçimiyle verilir (`field_file.py`; sayfa standart dosyayla aynı okuyucuyu
kullanır). Ağ üretici (gmsh) ve vtk ürüne girmez.

Hesap ayrı süreçte koşar (`--alt-surec kedi-alani <klasör>`): klasördeki `shape.json` okunur, `progress` (0–100) ve `fields.bin` yazılır.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

import numpy as np

SUBPROCESS = "kedi-alani"
MESH_FILE = "cat-mesh.npz"
SHAPE, PROGRESS, RESULT = "shape.json", "progress", "fields.bin"
#: Karın düzlemi (kedi koordinatı y, mm): her kedi aynı düzlemde yatar.
FLOOR = -265.0
#: Kedi boyunca (x, mm) gövdenin payı ilk değerde 1'dir, ikincide 0'a iner: baş ve ön bacaklar boyla, gövde kilo ve sırt yüksekliğiyle büyür.
BLEND = (20.0, 170.0)
#: (alt, üst): boy, gövde yüksekliği ve genişliği oranı; kayma mm. Doğrulanan aralık daha dardır ve sayfadadır (`src/own-cat.ts`).
SCALE_LIMITS = ((0.5, 1.4), (0.4, 1.9), (0.4, 1.9))
SHIFT_LIMIT = 150.0
#: Göreli artık; alanın bölge ortalaması 1e-9'daki değerden on binde birden az ayrılır.
TOLERANCE = 1e-6


def cat_shape(data) -> dict:
    """`{"scale": [boy, yükseklik, genişlik], "shift": [Konum 1, Konum 2]}`; sınır dışı / eksik değer `ValueError`."""
    if not isinstance(data, dict):
        raise ValueError("body")
    clean = {}
    for name, limits in (("scale", SCALE_LIMITS), ("shift", ((-SHIFT_LIMIT, SHIFT_LIMIT),) * 2)):
        values = data.get(name)
        if not isinstance(values, list) or len(values) != len(limits):
            raise ValueError(name)
        for value, (low, high) in zip(values, limits):
            if type(value) not in (int, float) or not low <= value <= high:
                raise ValueError(name)
        clean[name] = [float(value) for value in values]
    return clean


def trunk_share(x) -> np.ndarray:
    u = np.clip((np.asarray(x, float) - BLEND[0]) / (BLEND[1] - BLEND[0]), 0, 1)
    return 1 - u * u * (3 - 2 * u)


def reshape(points_mm, scale) -> np.ndarray:
    """Standart kedinin noktaları → biçimlendirilmiş kedi (kedi koordinatı, kaymasız). `src/own-cat.ts` `reshape` ile aynı kural."""
    x, y, z = np.moveaxis(np.asarray(points_mm, float), -1, 0)
    length, height, width = scale
    share = trunk_share(x)
    tall, wide = length + (height - length) * share, length + (width - length) * share
    return np.stack([length * x, FLOOR + tall * (y - FLOOR), wide * z], -1)


def solve(mesh, shape: dict, progress=lambda percent: None) -> bytes:
    """`cat-mesh.npz` + biçim → `unit-fields.bin` biçiminde dosya (nokta yerleri standart kedininkidir, `shape` başlıktadır)."""
    from pemf_backend.simulation import field_file
    from pemf_backend.simulation.induced_field import PLACEMENTS, Body, coil_field

    cabinet = json.loads(str(mesh["cabinet"]))
    standard, found = np.asarray(mesh["points"], float) / 100, np.asarray(mesh["found"], np.int64)
    count = int(mesh["surface"])
    corners = np.asarray(mesh["nodes"], float)
    # Noktanın dörtyüzlüsündeki ağırlıkları standart kedide bulunur: ağ taşınınca değişmez.
    weights = field_file.corner_weights(corners[np.asarray(mesh["tets"], np.int64)[found]], standard)
    body = Body(reshape(corners, shape["scale"]), mesh["tets"])
    points = field_file.interpolate(body.nodes[body.tets[found]] * 1000, weights)
    progress(10)
    jobs = [(p, k) for p in range(len(PLACEMENTS)) for k in range(7)]
    move = [np.array([shift, 0.0, 0.0]) for shift in shape["shift"]]
    loads = np.empty((body.count, len(jobs)))
    for i, (p, k) in enumerate(jobs):
        loads[:, i] = body.load(coil_field(cabinet, k, PLACEMENTS[p], body.quadrature_mm + move[p])[1])
        progress(10 + 2 * i)
    phi = body.solve(loads, TOLERANCE)
    progress(75)
    fields = np.empty((len(PLACEMENTS), 7, len(points), 3))
    for i, (p, k) in enumerate(jobs):
        fields[p, k] = coil_field(cabinet, k, PLACEMENTS[p], points + move[p])[1] + body.gradient(
            phi[:, i], found, weights
        )
        progress(75 + i)
    return field_file.pack(fields, standard[:count], standard[count:], cabinet, {"shape": shape})


def main(arguments: list[str]) -> int:
    """Alt süreç: tek hesap. Başarısız olursa dosya yazılmaz, çıkış kodu 1'dir."""
    folder, mesh_path = (Path(name) for name in arguments)

    def report(percent: int) -> None:
        (folder / PROGRESS).write_text(str(percent), encoding="ascii")

    shape = cat_shape(json.loads((folder / SHAPE).read_text(encoding="utf-8")))
    with np.load(mesh_path, allow_pickle=False) as mesh:
        data = solve({name: mesh[name] for name in mesh.files}, shape, report)
    part = folder / f"{RESULT}.part"
    part.write_bytes(data)
    os.replace(part, folder / RESULT)
    return 0
