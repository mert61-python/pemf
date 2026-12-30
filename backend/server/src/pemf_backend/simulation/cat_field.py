# Author: mertaygn, cglrgrkn
"""Kedi kesiti hesabı: tek bobinin eksenel simetrik alanı (Elmer), kedinin yandan ve üstten kesitine örneklenir.

Hesap, ağ ölçüleri, denetim ve sonuç biçimi Adnan Kaya'nın PEMF / DEMA Studio'sundandır (`cat_field.py` + `model/cat-ring.sif`, MIT;
`docs/licenses/THIRD_PARTY_LICENSES.md`). Farkı: dosya okuma ve örnekleme numpy iledir (ana sunucunun GIL'ini saniyelerce tutmasın), hata metni yerine kod.
Kedi yalnız örnekleme maskesidir: hava çözümü, doku özelliği yok.
"""

from __future__ import annotations

import math
from pathlib import Path
from xml.etree import ElementTree as ET

GAP = 0.03
#: ad → (sarım, (iç yarıçap, dış yarıçap, alt, üst) metre)
CAT_COILS = {
    "reference": (1, (0.09, 0.11, -0.005, 0.005)),
    "ring-200": (200, (0.125, 0.135, -0.00475, 0.00475)),
}
#: alan → (alt, üst) mm
LIMITS = {"length": (150, 600), "height": (60, 300), "width": (50, 300)}
CASE_FILE = "cat-ring.sif"
WIDTH, HEIGHT = 100, 70
SIDE_EXTENT = [-155, 233, -265, -50]
TOP_EXTENT = [-155, 233, -93, 114]

_SIF = """Header
  Mesh DB "." "ring"
  Results Directory "results"
End

Simulation
  Coordinate System = Axi Symmetric
  Simulation Type = Steady State
  Steady State Max Iterations = 1
  Max Output Level = 4
End

Constants
  Permeability of Vacuum = 1.2566370614359173e-6
End

Body 1
  Target Bodies(1) = 1
  Equation = 1
  Material = 1
End

Body 2
  Target Bodies(1) = 2
  Equation = 1
  Material = 1
  Body Force = 1
End

Material 1
  Relative Permeability = 1.0
  Relative Permittivity = 1.0
  Electric Conductivity = 0.0
End

Body Force 1
  ! One ampere-turn over the selected winding cross section.
  Current Density = Real WINDING_CURRENT_DENSITY
End

Equation 1
  Active Solvers(3) = 1 2 3
End

Solver 1
  Equation = "MagnetoDynamics2D"
  Procedure = "MagnetoDynamics2D" "MagnetoDynamics2D"
  Variable = "A"
  Linear System Solver = Direct
  Linear System Direct Method = UMFPACK
  Linear System Symmetric = True
  Linear System Abort Not Converged = True
End

Solver 2
  Equation = "MagnetoDynamicsCalcFields"
  Procedure = "MagnetoDynamics" "MagnetoDynamicsCalcFields"
  Potential Variable = String "A"
  Calculate Nodal Fields = True
  Linear System Solver = Iterative
  Linear System Iterative Method = CG
  Linear System Preconditioning = ILU0
  Linear System Max Iterations = 300
  Linear System Convergence Tolerance = 1e-10
  Linear System Abort Not Converged = True
End

Solver 3
  Exec Solver = After All
  Equation = "ResultOutput"
  Procedure = "ResultOutputSolve" "ResultOutputSolver"
  Output File Name = "ring"
  Vtu Format = True
  Binary Output = False
End

Boundary Condition 1
  Target Boundaries(1) = 1
  A = Real 0.0
End
"""


def cat_settings(data) -> dict:
    """Gövde ölçüleri + bobin adı; sınır dışı / eksik / tanınmayan değer `ValueError`."""
    if not isinstance(data, dict):
        raise ValueError("body")
    clean = {}
    for key, (lower, upper) in LIMITS.items():
        if key == "width" and data.get(key) is None:
            continue
        value = data.get(key)
        if type(value) not in (int, float) or not lower <= value <= upper:
            raise ValueError(key)
        clean[key] = round(value, 2)
    coil = data.get("coil", "reference")
    if not isinstance(coil, str) or coil not in CAT_COILS:
        raise ValueError("coil")
    return {
        **{k: clean[k] for k in ("length", "height")},
        "coil": coil,
        **({"width": clean["width"]} if "width" in clean else {}),
    }


def axis_points(anchors, step) -> list[float]:
    result = []
    for left, right in zip(anchors, anchors[1:]):
        count = math.ceil((right - left) / step)
        result.extend(round(left + (right - left) * i / count, 9) for i in range(count))
    return result + [anchors[-1]]


def mesh_axes(winding) -> tuple[list[float], list[float]]:
    return axis_points((0, 0.075, *winding[:2], 0.16, 0.5, 0.8), 0.008), axis_points(
        (-0.75, -0.02, *winding[2:], 0.02, 0.5, 0.75), 0.008
    )


def write_mesh(folder: Path, winding) -> tuple[list[float], list[float]]:
    """Dörtgen ağ (ElmerGrid gerekmez): sarım kesiti cisim 2, hava cisim 1, dış kenarın tamamı sınır 1."""
    radii, heights = mesh_axes(winding)
    nr, nz = len(radii), len(heights)
    nodes = [f"{j * nr + i + 1} -1 {r} {z} 0\n" for j, z in enumerate(heights) for i, r in enumerate(radii)]
    elements, boundary = [], []

    def edge(parent, a, b):
        boundary.append(f"{len(boundary) + 1} 1 {parent} 0 202 {a} {b}\n")

    for j in range(nz - 1):
        z = (heights[j] + heights[j + 1]) / 2
        for i in range(nr - 1):
            r = (radii[i] + radii[i + 1]) / 2
            body = 2 if winding[0] < r < winding[1] and winding[2] < z < winding[3] else 1
            parent = j * (nr - 1) + i + 1
            a = j * nr + i + 1
            b, c, d = a + 1, a + nr + 1, a + nr
            elements.append(f"{parent} {body} 404 {a} {b} {c} {d}\n")
            if i == 0:
                edge(parent, d, a)
            if i == nr - 2:
                edge(parent, b, c)
            if j == 0:
                edge(parent, a, b)
            if j == nz - 2:
                edge(parent, c, d)
    mesh = folder / "ring"
    mesh.mkdir()
    header = f"{len(nodes)} {len(elements)} {len(boundary)}\n2\n202 {len(boundary)}\n404 {len(elements)}\n"
    for name, rows in (("header", [header]), ("nodes", nodes), ("elements", elements), ("boundary", boundary)):
        (mesh / f"mesh.{name}").write_text("".join(rows), encoding="ascii")
    return radii, heights


def prepare_case(folder: Path, settings: dict) -> tuple[list[float], list[float]]:
    """Ağ + çözüm dosyası; eksenleri (yarıçaplar, yükseklikler) döndürür."""
    winding = CAT_COILS[settings["coil"]][1]
    axes = write_mesh(folder, winding)
    (folder / "results").mkdir()
    area = (winding[1] - winding[0]) * (winding[3] - winding[2])
    (folder / CASE_FILE).write_text(_SIF.replace("WINDING_CURRENT_DENSITY", f"{1 / area:.12g}"), encoding="ascii")
    return axes


def _flux_table(vtu: Path, axes):
    """[yarıçap, yükseklik, bileşen] manyetik akı yoğunluğu (T, 1 amper-sarım)."""
    import numpy as np

    try:
        piece = ET.parse(vtu).find("./UnstructuredGrid/Piece")
        points = np.array(piece.find("./Points/DataArray").text.split(), dtype=float).reshape(-1, 3)
        flux = next(
            a for a in piece.findall("./PointData/DataArray") if a.attrib["Name"].lower() == "magnetic flux density"
        )
        values = np.array(flux.text.split(), dtype=float).reshape(len(points), -1)
    except (ET.ParseError, AttributeError, StopIteration, ValueError) as e:
        raise ValueError("vtu") from e
    table = np.full((len(axes[0]), len(axes[1]), values.shape[1]), np.nan)
    index = []
    for axis, coordinate in zip(axes, points.T):
        axis = np.asarray(axis)
        near = np.clip(np.searchsorted(axis, coordinate), 1, len(axis) - 1)
        near -= coordinate - axis[near - 1] < axis[near] - coordinate
        if np.abs(axis[near] - coordinate).max(initial=0) > 1e-6:
            raise ValueError("mesh")
        index.append(near)
    table[index[0], index[1]] = values
    return table


def read_map(folder: Path, axes, settings: dict) -> dict:
    """Elmer çıktısı → kesitler (µT, 1 amper-sarım); eksendeki alan kapalı formülden %12'den çok ayrılırsa `ValueError`."""
    import numpy as np

    vtu = next(folder.glob("ring*.vtu"), None)
    if vtu is None:
        raise ValueError("vtu")
    table = _flux_table(vtu, axes)

    def sample(r, z):
        cells, fractions = [], []
        for axis, value in zip(axes, (r, z)):
            axis = np.asarray(axis)
            cell = np.clip(np.searchsorted(axis, value, side="right") - 1, 0, len(axis) - 2)
            cells.append(cell)
            fractions.append(((value - axis[cell]) / (axis[cell + 1] - axis[cell]))[..., None])
        (i, j), (u, v) = cells, fractions
        vector = (1 - u) * ((1 - v) * table[i, j] + v * table[i, j + 1]) + u * (
            (1 - v) * table[i + 1, j] + v * table[i + 1, j + 1]
        )
        return np.sqrt((vector**2).sum(-1)) * 1e6

    x0, x1, y0, y1 = SIDE_EXTENT
    x = (x0 + (x1 - x0) * np.arange(WIDTH) / (WIDTH - 1)) * settings["length"] / 300_000
    z = GAP + (y1 - (y1 - y0) * np.arange(HEIGHT) / (HEIGHT - 1) - y0) * settings["height"] / 144_000
    side = sample(*np.broadcast_arrays(np.abs(x)[None, :], z[:, None]))
    top, checked = None, [side]
    if "width" in settings:
        z_mid = GAP + 74 * settings["height"] / 144_000
        y = (-93 + 207 * np.arange(HEIGHT) / (HEIGHT - 1)) * settings["width"] / 144_000
        above = sample(*np.broadcast_arrays(np.hypot(x[None, :], y[:, None]), z_mid))
        checked.append(above)
        top = {"extent": TOP_EXTENT, "values": np.round(above, 5).ravel().tolist(), "heightMm": round(z_mid * 1000, 1)}
    turns, winding = CAT_COILS[settings["coil"]]
    radius = (winding[0] + winding[1]) / 2
    axis_b = float(sample(np.array(0.0), np.array(GAP)))
    expected = 2e-7 * math.pi * radius**2 / (radius**2 + GAP**2) ** 1.5 * 1e6
    if not all(np.isfinite(a).all() for a in checked) or not math.isfinite(axis_b) or abs(axis_b / expected - 1) > 0.12:
        raise ValueError("check")
    return {
        "model": "cat-reference-ring",
        "settings": settings,
        "width": WIDTH,
        "height": HEIGHT,
        "extent": SIDE_EXTENT,
        "values": np.round(side, 5).ravel().tolist(),
        "axisB": axis_b,
        "axisCheck": expected,
        "turns": turns,
        "top": top,
    }
