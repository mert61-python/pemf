# Author: mertaygn, cglrgrkn
"""Alan hesabının bağımsız denetimi: aynı kabin + kedi için TAM A-V Elmer çözümü (WhitneyAVHarmonicSolver, açık hava, iletken kedi).

    python elmer_check.py mesh    <vaka> --studio <upstream> --placement coils [--shape bicim.json]
    python elmer_check.py solve   <vaka> --studio <upstream> --elmer <ElmerFEM klasörü> --coil 1 [--second 7] [--frequency 100]
    python elmer_check.py compare <vaka> --studio <upstream> --points points.json --fields rapor.npz --coil 1 [--second 7] [--shape bicim.json]

Üreticiden (`make_unit_fields.py`) ayrı yol: bobin gerçek kesitli sarım olarak ağa girer, B ve E birlikte çözülür, kapalı biçim kullanılmaz.
Tek çözüm ~1,5 GB bellek ve birkaç dakika ister. Kafes modele girmez (nedeni `frontend/dema-simulator/unit-fields/README.md`).

`--shape`: «Kedimin ölçüsü» hesabının biçimi (`{"scale": […], "shift": […]}`, `pemf_backend.simulation.own_cat`); alan `own_fields.py` ile üretilir.
`--second`: ikinci bobin aynı çözümde sanal akımla sürülür. Doku zayıf iletkendir (ω μ0 σ L² ~ 1e-6), iki alan karışmaz: birinin B'si gerçel, E'si sanal
parçadadır, ötekinin tersi.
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
from pemf_backend.simulation.own_cat import reshape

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


def shaped(shape: dict, placement: str, points) -> np.ndarray:
    """Standart kedinin noktaları → biçimlendirilmiş, kaydırılmış kedi (kedi koordinatı)."""
    return reshape(points, shape["scale"]) + [shape["shift"][PLACEMENTS.index(placement)], 0, 0]


def _skin(cat: dict, size: float) -> tuple[np.ndarray, np.ndarray]:
    """Standart kedinin derisi: (düğümler, üçgenler)."""
    import gmsh

    gmsh.initialize()
    for name, value in (("General.Terminal", 0), ("General.NumThreads", 1), ("Mesh.Algorithm", 6)):
        gmsh.option.setNumber(name, value)
    for name in ("Mesh.MeshSizeMin", "Mesh.MeshSizeMax"):
        gmsh.option.setNumber(name, size)
    cat_solid(gmsh, cat)
    gmsh.model.occ.synchronize()
    gmsh.model.mesh.generate(2)
    tags, xyz, _ = gmsh.model.mesh.getNodes()
    index = np.zeros(int(tags.max()) + 1, np.int64)
    index[tags] = np.arange(len(tags))
    used, triangles = np.unique(index[gmsh.model.mesh.getElementsByType(2)[1]], return_inverse=True)
    gmsh.finalize()
    return xyz.reshape(-1, 3)[used], triangles.reshape(-1, 3)


def _torus(coil: dict, radius: float, half: float, size: float) -> tuple[np.ndarray, np.ndarray]:
    around, across = math.ceil(2 * math.pi * radius / size), max(8, math.ceil(2 * math.pi * half / size))
    n = "xyz".index(coil["axis"])
    u, w = (n + 1) % 3, (n + 2) % 3
    i, j = np.meshgrid(np.arange(around), np.arange(across), indexing="ij")
    a, b = 2 * np.pi * (i + 0.5 * (j % 2)) / around, 2 * np.pi * j / across
    nodes = np.empty((around * across, 3))
    r = radius + half * np.cos(b)
    nodes[:, u], nodes[:, w], nodes[:, n] = (r * np.cos(a)).ravel(), (r * np.sin(a)).ravel(), (half * np.sin(b)).ravel()
    at = lambda i, j: ((i % around) * across + j % across).ravel()  # noqa: E731
    odd = (j % 2).ravel().astype(bool)
    p, q, s, t = at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)
    first = np.where(odd[:, None], np.stack([p, q, t], 1), np.stack([p, q, s], 1))
    second = np.where(odd[:, None], np.stack([p, t, s], 1), np.stack([q, t, s], 1))
    return nodes + coil["center"], np.concatenate([first, second])


def _sphere(center, radius: float, size: float) -> tuple[np.ndarray, np.ndarray]:
    import gmsh

    gmsh.initialize()
    gmsh.option.setNumber("General.Terminal", 0)
    for name in ("Mesh.MeshSizeMin", "Mesh.MeshSizeMax"):
        gmsh.option.setNumber(name, size)
    gmsh.model.occ.addSphere(*center, radius)
    gmsh.model.occ.synchronize()
    gmsh.model.mesh.generate(2)
    tags, xyz, _ = gmsh.model.mesh.getNodes()
    index = np.zeros(int(tags.max()) + 1, np.int64)
    index[tags] = np.arange(len(tags))
    used, triangles = np.unique(index[gmsh.model.mesh.getElementsByType(2)[1]], return_inverse=True)
    gmsh.finalize()
    return xyz.reshape(-1, 3)[used], triangles.reshape(-1, 3)


def build_shaped_mesh(
    case: Path,
    cabinet: dict,
    cat: dict,
    placement: str,
    shape: dict,
    body=11.0,
    skin=8.0,
    coil=6.0,
    air=180.0,
    outer=1500.0,
    growth=0.4,
) -> None:
    """`build_mesh`in biçimlendirilmiş kedi için olanı. Kuyruk birinci bobinin sarımına değebilir (Konum 1): sarım orada inceltilir, merkez hattı ve
    akımı aynı kaldığı için dışındaki alan değişmez (düzgün akımlı halkada fark on binde birin altında)."""
    import gmsh
    from scipy.spatial import cKDTree

    nodes, triangles = _skin(cat, skin)
    surfaces = {"cat": (to_cabinet(placement, shaped(shape, placement, nodes)), triangles)}
    halves = {}
    for k, winding in enumerate(cabinet["coils"], 1):
        n = "xyz".index(winding["axis"])
        d = surfaces["cat"][0] - np.array(winding["center"], float)
        gap = np.hypot(np.hypot(d[:, (n + 1) % 3], d[:, (n + 2) % 3]) - cabinet["radius"], d[:, n]).min()
        halves[k] = min(cabinet["halfHeight"], max(gap - 2, gap / 2))
        if halves[k] < 1:
            raise SystemExit(f"kedi bobin {k} sarımının merkez hattına {gap:.1f} mm")
        surfaces[f"coil{k}"] = _torus(winding, cabinet["radius"], halves[k], min(coil, 2 * halves[k]))
    surfaces["air"] = _sphere((60, 0, 0), outer, air)

    gmsh.initialize()
    for name, value in (("General.Terminal", 0), ("General.NumThreads", 4), ("Mesh.MeshSizeExtendFromBoundary", 0),
                        ("Mesh.MeshSizeFromPoints", 0), ("Mesh.Algorithm3D", 1), ("Mesh.MshFileVersion", 2.2)):  # fmt: skip
        gmsh.option.setNumber(name, value)
    gmsh.model.add("shaped")
    first = 1
    for tag, (xyz, faces) in enumerate(surfaces.values(), 1):
        gmsh.model.addDiscreteEntity(2, tag)
        gmsh.model.mesh.addNodes(2, tag, np.arange(first, first + len(xyz)), xyz.ravel())
        gmsh.model.mesh.addElementsByType(tag, 2, [], (faces + first).ravel())
        gmsh.model.geo.addSurfaceLoop([tag], tag)
        first += len(xyz)
    names = list(surfaces)
    for tag, name in enumerate(names, 1):
        gmsh.model.geo.addVolume([tag] if name != "air" else [tag, *range(1, tag)], tag)
    gmsh.model.geo.synchronize()
    for tag, name in enumerate(names, 1):
        gmsh.model.addPhysicalGroup(3, [tag], BODIES[name])
    gmsh.model.addPhysicalGroup(2, [len(names)], 1)
    near = {name: (cKDTree(xyz), skin if name == "cat" else min(coil, 2 * halves[int(name[4:])]))
            for name, (xyz, _) in surfaces.items() if name != "air"}  # fmt: skip

    def size(dim, tag, x, y, z, lc):
        name = names[tag - 1] if dim == 3 else "air"
        if name != "air":
            return body if name == "cat" else near[name][1]
        return min(air, *(start + growth * max(0.0, tree.query((x, y, z))[0] - start) for tree, start in near.values()))

    gmsh.model.mesh.setSizeCallback(size)
    gmsh.model.mesh.generate(3)
    gmsh.model.mesh.optimize("", niter=1)
    case.mkdir(parents=True, exist_ok=True)
    gmsh.write(str(case / "mesh.msh"))
    tags, xyz, _ = gmsh.model.mesh.getNodes()
    at = np.empty((int(tags.max()) + 1, 3))
    at[tags] = xyz.reshape(-1, 3)
    report = {"shape": shape, "placement": placement, "halves": halves, "volumes_cm3": {}, "tets": {}}
    for tag, name in enumerate(names, 1):
        cells = gmsh.model.mesh.getElementsByType(4, tag)[1].reshape(-1, 4)
        report["tets"][name] = len(cells)
        report["volumes_cm3"][name] = float(np.abs(np.linalg.det(at[cells[:, 1:]] - at[cells[:, :1]])).sum() / 6000)
    gmsh.finalize()
    (case / "mesh.json").write_text(json.dumps(report, indent=1), "utf-8")


def _winding(cabinet: dict, name: str, volume_cm3: float, part: str = "") -> str:
    """Sarımın akım yoğunluğu: `turns` amper, kesite düzgün; yönü `cabinet.json`daki akım yönü. `part` " im": sanal akım."""
    coil = cabinet["coils"][int(name[4:]) - 1]
    n = "xyz".index(coil["axis"])
    u, w = (n + 1) % 3, (n + 2) % 3
    # Yüzlü halka gerçeğinden biraz incedir: yoğunluk ağdaki kesite göre, akım tam `turns` amper olur.
    density = coil["sign"] * cabinet["turns"] / (volume_cm3 * 1e-6 / (2 * math.pi * cabinet["radius"] / 1000))
    cu, cw = coil["center"][u] / 1000, coil["center"][w] / 1000
    rho = f"sqrt((tx(0)-({cu!r}))^2+(tx(1)-({cw!r}))^2)"
    flow = {u: f"-({density!r})*(tx(1)-({cw!r}))/{rho}", w: f"({density!r})*(tx(0)-({cu!r}))/{rho}"}
    where = f"Variable Coordinate {u + 1}, Coordinate {w + 1}"
    return "\n".join(f'  Current Density{part} {i + 1} = {where}\n    Real MATC "{flow[i]}"' for i in flow)


def case_name(coil: int, second: int | None, frequency: float) -> str:
    return f"f{coil}{second or ''}_{frequency:g}"


def write_case(case: Path, cabinet: dict, coil: int, second: int | None, frequency: float, sigma=0.3) -> str:
    mesh = json.loads((case / "mesh.json").read_text("utf-8"))
    name = case_name(coil, second, frequency)
    driven = {f"coil{coil}": (1, ""), f"coil{second}": (2, " im")}
    parts = [
        f'Header\n  Mesh DB "." "mesh"\n  Results Directory "."\nEnd\n$ w = 2*pi*{frequency}',
        'Simulation\n  Coordinate System = "Cartesian"\n  Coordinate Scaling = 0.001\n  Simulation Type = "Steady"\n'
        "  Steady State Max Iterations = 1\n  Angular Frequency = Real $w\nEnd",
        "Constants\n  Permeability of Vacuum = 1.25663706212e-6\nEnd",
    ]
    for i, body in enumerate(mesh["tets"], 1):
        force = f"  Body Force = {driven[body][0]}\n" if body in driven else ""
        parts.append(f"Body {i}\n  Target Bodies(1) = {BODIES[body]}\n  Equation = 1\n  Material = {i}\n{force}End")
        conductivity = sigma if body == "cat" else 0.0
        parts.append(
            f"Material {i}\n  Electric Conductivity = Real {conductivity}\n  Relative Permeability = Real 1.0\nEnd"
        )
    parts += [
        *(
            f"Body Force {i}\n{_winding(cabinet, body, mesh['volumes_cm3'][body], part)}\nEnd"
            for body, (i, part) in driven.items()
            if body in mesh["tets"]
        ),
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
    env = {**os.environ, "OMP_NUM_THREADS": os.environ.get("OMP_NUM_THREADS", "1"), "ELMER_HOME": str(elmer)}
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


def compare(
    case: Path,
    cabinet: dict,
    placement: str,
    coil: int,
    frequency: float,
    points: Path,
    fields: Path,
    second: int | None = None,
    shape: dict | None = None,
) -> dict:
    """{bobin: {"B bölge": [fark %, yön]}}"""
    scene = json.loads(points.read_text("utf-8"))
    volume, regions, start = np.array(scene["volume"], float), np.array(scene["volumeRegions"]), len(scene["surface"])
    here = {tuple(p) for p in volume.astype(int).tolist()}
    steps = [s * 4 * axis for axis in np.eye(3, dtype=int) for s in (-1, 1)]
    deep = np.array([all(tuple(p + s) in here for s in steps) for p in volume.astype(int)])  # derinin en az ~4 mm altı
    where = shaped(shape, placement, volume[deep]) if shape else volume[deep]
    found = _probe(case / "mesh" / f"{case_name(coil, second, frequency)}_t0001.vtu", to_cabinet(placement, where))
    with np.load(fields) as saved:
        ours = saved["e"][PLACEMENTS.index(placement)][:, start:][:, deep]
    rows = {}
    for k, b_part, e_part, sign in ((coil, "re", "im", -1), (second, "im", "re", 1)):
        if not k:
            continue
        pairs = {
            "B": (coil_field(cabinet, k - 1, placement, where)[0], found[f"magnetic flux density {b_part} e"]),
            "E": (sign * 2 * math.pi * frequency * ours[k - 1], found[f"electric field {e_part} e"]),
        }
        rows[k] = {}
        for quantity, (file, elmer) in pairs.items():
            elmer = vector_to_cat(placement, elmer)
            a, b = np.linalg.norm(file, axis=1), np.linalg.norm(elmer, axis=1)
            for region in ("all", *sorted(set(regions))):
                use = found["valid"] & ((regions[deep] == region) | (region == "all"))
                cosine = (file[use] * elmer[use]).sum(1) / (a[use] * b[use])
                rows[k][f"{quantity} {region}"] = [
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
    parser.add_argument("--second", type=int, choices=range(1, 8))
    parser.add_argument("--shape", type=lambda name: json.loads(Path(name).read_text("utf-8")))
    parser.add_argument("--frequency", type=float, default=100.0)
    parser.add_argument(
        "--growth",
        type=float,
        default=0.4,
        help="havadaki kenar uzunluğunun yüzeyden uzaklaştıkça artışı (biçimli kedi)",
    )
    parser.add_argument("--air", type=float, default=180.0, help="havadaki en büyük kenar, mm (biçimli kedi)")
    for name in ("elmer", "points", "fields"):
        parser.add_argument(f"--{name}", type=Path)
    o = parser.parse_args(argv)
    cabinet, cat = load(o.studio)
    if o.job == "mesh":
        if o.shape:
            build_shaped_mesh(o.case, cabinet, cat, o.placement, o.shape, growth=o.growth, air=o.air)
        else:
            build_mesh(o.case, cabinet, cat, o.placement)
    elif o.job == "solve":
        run_elmer(o.case.resolve(), o.elmer.resolve(), write_case(o.case, cabinet, o.coil, o.second, o.frequency))
    else:
        rows = compare(o.case, cabinet, o.placement, o.coil, o.frequency, o.points, o.fields, o.second, o.shape)
        for k, row in rows.items():
            answer = {"placement": o.placement, "coil": k, "frequency": o.frequency, "fark %, yön": row}
            print(json.dumps(answer, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
