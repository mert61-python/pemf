# Author: mertaygn, cglrgrkn
"""Alan dosyasının bağımsız denetimi: aynı kabin + kedi için TAM A-V Elmer çözümü (WhitneyAVHarmonicSolver, açık hava, iletken kedi).

    python elmer_check.py mesh    <vaka> --studio <upstream> --placement coils
    python elmer_check.py solve   <vaka> --studio <upstream> --elmer <ElmerFEM klasörü> --coil 1 [--frequency 100]
    python elmer_check.py compare <vaka> --studio <upstream> --points points.json --fields rapor.npz --coil 1 [--frequency 100]

Üreticiden (`make_unit_fields.py`) ayrı yol: bobin gerçek kesitli sarım olarak ağa girer, B ve E birlikte çözülür, kapalı biçim kullanılmaz.
Tek çözüm ~1,5 GB bellek ve birkaç dakika ister. Kafes modele girmez (nedeni `frontend/dema-simulator/unit-fields/README.md`).
"""

from __future__ import annotations

import argparse
import json
import math
import os
import subprocess
from pathlib import Path

import numpy as np
from cat_model import PLACEMENTS, cat_solid, coil_field, load, to_cabinet, vector_to_cat

BODIES = {"cat": 1, "air": 4, **{f"coil{k}": 10 + k for k in range(1, 8)}}


def build_mesh(
    case: Path, cabinet: dict, cat: dict, placement: str, body=11.0, skin=8.0, coil=6.0, air=180.0, outer=1500.0
) -> None:
    import gmsh

    gmsh.initialize()
    for name, value in (("General.Terminal", 0), ("General.NumThreads", 1)):
        gmsh.option.setNumber(name, value)
    occ = gmsh.model.occ
    solids = {"cat": cat_solid(gmsh, cat, placement)}
    for k, winding in enumerate(cabinet["coils"], 1):
        tag = occ.addTorus(*winding["center"], cabinet["radius"], cabinet["halfHeight"])
        if winding["axis"] != "z":
            occ.rotate(
                [(3, tag)], *winding["center"], *((0, 1, 0) if winding["axis"] == "x" else (1, 0, 0)), math.pi / 2
            )
        solids[f"coil{k}"] = [(3, tag)]
    sphere = [(3, occ.addSphere(60, 0, 0, outer))]
    pieces = occ.fragment(sphere, [entity for solid in solids.values() for entity in solid])[1][1:]
    occ.synchronize()
    volumes = {
        name: sorted({tag for piece in [pieces.pop(0) for _ in solid] for _, tag in piece})
        for name, solid in solids.items()
    }
    volumes["air"] = sorted(
        {tag for _, tag in gmsh.model.getEntities(3)} - {tag for tags in volumes.values() for tag in tags}
    )
    for name, tags in volumes.items():
        gmsh.model.addPhysicalGroup(3, tags, BODIES[name])
    border = gmsh.model.getBoundary(gmsh.model.getEntities(3), combined=True, oriented=False)
    gmsh.model.addPhysicalGroup(2, [tag for _, tag in border], 1)
    field, sizes = gmsh.model.mesh.field, []
    for name in solids:
        near, inside = (skin, body) if name == "cat" else (coil, coil)
        distance, grow, constant = field.add("Distance"), field.add("MathEval"), field.add("Constant")
        skin_tags = [tag for _, tag in gmsh.model.getBoundary([(3, v) for v in volumes[name]], oriented=False)]
        field.setNumbers(distance, "SurfacesList", skin_tags)
        field.setNumber(distance, "Sampling", 100)
        field.setString(grow, "F", f"min({air}, {near} + 0.4 * F{distance})")
        field.setNumbers(constant, "VolumesList", volumes[name])
        field.setNumber(constant, "VIn", inside)
        field.setNumber(constant, "VOut", 1e6)
        sizes += [grow, constant]
    smallest = field.add("Min")
    field.setNumbers(smallest, "FieldsList", sizes)
    field.setAsBackgroundMesh(smallest)
    options = {
        "MeshSizeExtendFromBoundary": 0,
        "MeshSizeFromPoints": 0,
        "MeshSizeFromCurvature": 0,
        "Algorithm": 6,
        "MshFileVersion": 2.2,
    }
    for name, value in options.items():
        gmsh.option.setNumber(f"Mesh.{name}", value)
    gmsh.model.mesh.generate(3)
    case.mkdir(parents=True, exist_ok=True)
    gmsh.write(str(case / "mesh.msh"))
    tags, xyz, _ = gmsh.model.mesh.getNodes()
    nodes = np.empty((int(tags.max()) + 1, 3))
    nodes[tags] = xyz.reshape(-1, 3)
    report = {"volumes_cm3": {}, "tets": {}}
    for name, parts in volumes.items():
        cells = np.concatenate([gmsh.model.mesh.getElementsByType(4, v)[1].reshape(-1, 4) for v in parts])
        report["tets"][name] = len(cells)
        report["volumes_cm3"][name] = float(
            np.abs(np.linalg.det(nodes[cells[:, 1:]] - nodes[cells[:, :1]])).sum() / 6000
        )
    gmsh.finalize()
    (case / "mesh.json").write_text(json.dumps(report, indent=1), "utf-8")


def _winding(cabinet: dict, name: str, volume_cm3: float) -> str:
    """Sarımın akım yoğunluğu: `turns` amper, kesite düzgün; yönü `cabinet.json`daki akım yönü."""
    coil = cabinet["coils"][int(name[4:]) - 1]
    n = "xyz".index(coil["axis"])
    u, w = (n + 1) % 3, (n + 2) % 3
    # Yüzlü halka gerçeğinden biraz incedir: yoğunluk ağdaki kesite göre, akım tam `turns` amper olur.
    density = coil["sign"] * cabinet["turns"] / (volume_cm3 * 1e-6 / (2 * math.pi * cabinet["radius"] / 1000))
    cu, cw = coil["center"][u] / 1000, coil["center"][w] / 1000
    rho = f"sqrt((tx(0)-({cu!r}))^2+(tx(1)-({cw!r}))^2)"
    flow = {u: f"-({density!r})*(tx(1)-({cw!r}))/{rho}", w: f"({density!r})*(tx(0)-({cu!r}))/{rho}"}
    where = f"Variable Coordinate {u + 1}, Coordinate {w + 1}"
    return "\n".join(f'  Current Density {i + 1} = {where}\n    Real MATC "{flow[i]}"' for i in flow)


def write_case(case: Path, cabinet: dict, coil: int, frequency: float, sigma=0.3) -> str:
    mesh = json.loads((case / "mesh.json").read_text("utf-8"))
    name = f"f{coil}_{frequency:g}"
    parts = [
        f'Header\n  Mesh DB "." "mesh"\n  Results Directory "."\nEnd\n$ w = 2*pi*{frequency}',
        'Simulation\n  Coordinate System = "Cartesian"\n  Coordinate Scaling = 0.001\n  Simulation Type = "Steady"\n'
        "  Steady State Max Iterations = 1\n  Angular Frequency = Real $w\nEnd",
        "Constants\n  Permeability of Vacuum = 1.25663706212e-6\nEnd",
    ]
    for i, body in enumerate(mesh["tets"], 1):
        force = "  Body Force = 1\n" if body == f"coil{coil}" else ""
        parts.append(f"Body {i}\n  Target Bodies(1) = {BODIES[body]}\n  Equation = 1\n  Material = {i}\n{force}End")
        conductivity = sigma if body == "cat" else 0.0
        parts.append(
            f"Material {i}\n  Electric Conductivity = Real {conductivity}\n  Relative Permeability = Real 1.0\nEnd"
        )
    parts += [
        f"Body Force 1\n{_winding(cabinet, f'coil{coil}', mesh['volumes_cm3'][f'coil{coil}'])}\nEnd",
        "Equation 1\n  Active Solvers(2) = 1 2\nEnd",
        'Solver 1\n  Equation = "MGDynamics"\n  Procedure = "MagnetoDynamics" "WhitneyAVHarmonicSolver"\n'
        '  Variable = "AV[AV re:1 AV im:1]"\n  Fix Input Current Density = True\n  Linear System Symmetric = True\n'
        '  Linear System Solver = "Iterative"\n  Linear System Iterative Method = "BiCGStabl"\n  BiCGstabl polynomial degree = 4\n'
        '  Linear System Preconditioning = "None"\n  Linear System Max Iterations = 8000\n  Linear System Convergence Tolerance = 1e-7\n'
        "  Linear System Residual Output = 25\n  Linear System Abort Not Converged = True\nEnd",
        'Solver 2\n  Equation = "MGDynamicsCalc"\n  Procedure = "MagnetoDynamics" "MagnetoDynamicsCalcFields"\n'
        '  Potential Variable = String "AV"\n  Calculate Electric Field = True\n  Calculate Nodal Fields = False\n'
        "  Calculate Elemental Fields = True\nEnd",
        'Solver 3\n  Exec Solver = "After Simulation"\n  Equation = "ResultOutput"\n  Procedure = "ResultOutputSolve" "ResultOutputSolver"\n'
        f'  Output File Name = "{name}"\n  Vtu Format = True\n  Binary Output = True\n  Single Precision = True\n'
        "  Discontinuous Bodies = True\n  Save Geometry Ids = True\nEnd",
        "Boundary Condition 1\n  Target Boundaries(1) = 1\n  AV re {e} = Real 0\n  AV im {e} = Real 0\nEnd",
    ]
    (case / f"{name}.sif").write_text("\n".join(parts) + "\n", "ascii")
    return name


def run_elmer(case: Path, elmer: Path, name: str) -> None:
    env = {**os.environ, "OMP_NUM_THREADS": "1", "ELMER_HOME": str(elmer)}
    commands = [["ElmerSolver.exe", f"{name}.sif"]]
    if not (case / "mesh" / "mesh.nodes").exists():
        commands.insert(0, ["ElmerGrid.exe", "14", "2", "mesh.msh", "-out", "mesh"])
    for program, *arguments in commands:
        with open(case / f"{name}.log", "ab") as log:
            subprocess.run(
                [str(elmer / "bin" / program), *arguments], cwd=case, env=env, stdout=log, stderr=log, check=True
            )
    if "ALL DONE" not in (case / f"{name}.log").read_text("utf-8", "replace"):
        raise SystemExit(f"Elmer bitmedi: {case / name}.log")


def _probe(vtu: Path, points_mm: np.ndarray) -> dict[str, np.ndarray]:
    """Kedinin (cisim 1) alanları noktalarda, kabin çerçevesinde."""
    import vtk
    from vtk.util.numpy_support import numpy_to_vtk, vtk_to_numpy

    reader, inside, cloud, probe = (
        vtk.vtkXMLUnstructuredGridReader(),
        vtk.vtkThreshold(),
        vtk.vtkPolyData(),
        vtk.vtkProbeFilter(),
    )
    reader.SetFileName(str(vtu))
    inside.SetInputConnection(reader.GetOutputPort())
    inside.SetInputArrayToProcess(0, 0, 0, vtk.vtkDataObject.FIELD_ASSOCIATION_CELLS, "GeometryIds")
    inside.SetLowerThreshold(0.5)
    inside.SetUpperThreshold(1.5)
    points = vtk.vtkPoints()
    points.SetData(numpy_to_vtk(points_mm / 1000, deep=True))
    cloud.SetPoints(points)
    probe.SetInputData(cloud)
    probe.SetSourceConnection(inside.GetOutputPort())
    probe.Update()
    data = probe.GetOutput().GetPointData()
    fields = {
        data.GetArrayName(i).lower(): vtk_to_numpy(data.GetArray(i)).astype(float)
        for i in range(data.GetNumberOfArrays())
    }
    return fields | {"valid": vtk_to_numpy(data.GetArray("vtkValidPointMask")).astype(bool)}


def compare(case: Path, cabinet: dict, placement: str, coil: int, frequency: float, points: Path, fields: Path) -> dict:
    scene = json.loads(points.read_text("utf-8"))
    volume, regions, start = np.array(scene["volume"], float), np.array(scene["volumeRegions"]), len(scene["surface"])
    here = {tuple(p) for p in volume.astype(int).tolist()}
    steps = [s * 4 * axis for axis in np.eye(3, dtype=int) for s in (-1, 1)]
    deep = np.array([all(tuple(p + s) in here for s in steps) for p in volume.astype(int)])  # derinin en az ~4 mm altı
    found = _probe(case / "mesh" / f"f{coil}_{frequency:g}_t0001.vtu", to_cabinet(placement, volume[deep]))
    ours = np.load(fields)["e"][PLACEMENTS.index(placement), coil - 1, start:][deep]
    pairs = {
        "B": (coil_field(cabinet, coil - 1, placement, volume[deep])[0], found["magnetic flux density re e"]),
        "E": (-2 * math.pi * frequency * ours, found["electric field im e"]),
    }
    rows = {}
    for quantity, (file, elmer) in pairs.items():
        elmer = vector_to_cat(placement, elmer)
        a, b = np.linalg.norm(file, axis=1), np.linalg.norm(elmer, axis=1)
        for region in ("all", *sorted(set(regions))):
            use = found["valid"] & ((regions[deep] == region) | (region == "all"))
            cosine = (file[use] * elmer[use]).sum(1) / (a[use] * b[use])
            rows[f"{quantity} {region}"] = [
                round(100 * (a[use].mean() / b[use].mean() - 1), 2),
                round(float(np.median(cosine)), 4),
            ]
    return rows


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("job", choices=("mesh", "solve", "compare"))
    parser.add_argument("case", type=Path)
    parser.add_argument("--studio", type=Path, required=True)
    parser.add_argument("--placement", choices=PLACEMENTS, default="coils")
    parser.add_argument("--coil", type=int, choices=range(1, 8), default=1)
    parser.add_argument("--frequency", type=float, default=100.0)
    for name in ("elmer", "points", "fields"):
        parser.add_argument(f"--{name}", type=Path)
    o = parser.parse_args(argv)
    cabinet, cat = load(o.studio)
    if o.job == "mesh":
        build_mesh(o.case, cabinet, cat, o.placement)
    elif o.job == "solve":
        run_elmer(o.case.resolve(), o.elmer.resolve(), write_case(o.case, cabinet, o.coil, o.frequency))
    else:
        rows = compare(o.case, cabinet, o.placement, o.coil, o.frequency, o.points, o.fields)
        print(
            json.dumps(
                {"placement": o.placement, "coil": o.coil, "frequency": o.frequency, "fark %, yön": rows},
                ensure_ascii=False,
            )
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
