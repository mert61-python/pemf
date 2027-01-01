# Author: mertaygn, cglrgrkn
"""Y840 (2.4.5): depo kökünde yalnız dört dosya durur ve kökten taşınan dosyaları hiçbir kod ESKİ yerinde aramaz.

Eski yolu okuyan kod ancak koştuğu gün düşer: derleme betiği yayın günü, iş akışı GitHub'da, `if exists` ile okuyan ise hiç düşmez,
sessizce atlar. Bu yüzden izlenen her dosya taranır:
  · Python: sözdizimi ağacından. `KOK / "VERSION"`, `os.path.join(kok, "VERSION")`, `f"{KOK}/VERSION"`, `_oku("versions.json")`, listedeki ad.
  · Öteki kod: tırnaklı ad (`Join-Path $GuiRoot "VERSION"`, `hashFiles('…')`), köke çıkan göreli yol, değişken + ad, komut, YAML öğesi.
  · Yaşayan belge: köke çıkan bağlantı ve `.\\setup.ps1` gibi kökten koşulan komut. Yalnız adı anan cümle serbesttir.
Tarihli kayıtlar o günün yolunu taşır, taranmaz. Kurulu ürünün içindeki adlar (`_internal/VERSION`) değişmedi: PAKET_ICI.
"""

from __future__ import annotations

import ast
import posixpath
import re
import subprocess
import warnings
from pathlib import Path

import pytest

from pemf_testkit import kok

KOK = kok()
KOKTE_KALAN = {".gitattributes", ".gitignore", "conftest.py", "pyproject.toml"}
TASINAN = {
    "versions.json": "tools/version/versions.json",
    "VERSION": "tools/version/VERSION",
    "frontend_version.json": "tools/version/frontend_version.json",
    "setup.ps1": "tools/dev/setup.ps1",
    "test.ps1": "tools/dev/test.ps1",
    "CHANGELOG.md": "docs/CHANGELOG.md",
    "README.md": ".github/README.md",
    "CLAUDE.md": ".claude/CLAUDE.md",
    ".env.example": "infra/deploy/.env.example",
    ".gitleaks.toml": "tools/ci/gitleaks/.gitleaks.toml",
    ".gitleaksignore": "tools/ci/gitleaks/.gitleaksignore",
    ".pre-commit-config.yaml": "tools/ci/pre-commit-config.yaml",
}
NEREYE = (
    "Kökte yalnız "
    + ", ".join(sorted(KOKTE_KALAN))
    + " durur (Git ve pytest bunları başka yerde aramaz). Yeni dosyanın yeri: "
    "docs/FOLDER-LAYOUT-PLAN.md «Yeni dosya nereye» (sürüm: tools/version/ · geliştirici betiği: tools/dev/ · CI ve kanca ayarı: "
    "tools/ci/ · dağıtım örneği: infra/deploy/ · belge: docs/)."
)
#: Kilitlerin 2.4.5 öncesi adları; `pins/` altındaki elle yazılan aynı adlı dosyalar serbest.
ESKI_KILIT = re.compile(r"python[/\\]+requirements-(?:lock|test|dev|build|\{|\$)|requirements-(?:lock|build)\.txt")

#: O günün durumunu anlatan kayıtlar + üst kaynağın kendi dosyaları.
TARIHI = re.compile(
    r"^docs/(?:CHANGELOG|audit-[^/]+|REPO-AUDIT-[^/]+|FAULT-LIST|PEMF_SYSTEM_REPORT|research-[^/]+|scratch-integration-plan|"
    r"xai-integration-plan|open-items-[^/]+|owner-requests-[^/]+)\.md$|^docs/SSD-ARCHIVE|^docs/release_notes\.json$|/upstream/"
)
#: Kökteki dosya OLMAYAN ad: dosya → satırdaki parça. Kurulu ürünün `_internal/` kökündeki iki ad (yeri değişmedi) ve birkaç yalın ad.
PAKET_ICI: dict[str, tuple[str, ...]] = {
    "backend/server/src/pemf_backend/common/package_paths.py": (
        'SURUM_DOSYASI = "VERSION"',
        'FRONTEND_SURUM_DOSYASI = "frontend_version.json"',
    ),
    "backend/server/src/pemf_backend/update/update_manager.py": ('_add("VERSION")', '_add("frontend_version.json")'),
    "backend/server/tests/test_KP3_be_helper_paths.py": ('resource_path("VERSION")',),
    "backend/server/tests/test_KP3_be_path_utils_paths.py": ('(surum / "frontend_version.json")',),
    "backend/server/tests/test_KP_update_manager_ota_error_paths.py": (
        'for ad in ("VERSION", "frontend_version.json")',
        'exe_r / "_internal" / "VERSION"',
        '(mei / "VERSION")',
        '(exe / "VERSION")',
        '(mei / "frontend_version.json")',
    ),
    "backend/server/tests/test_root_anchor_free_of_depth.py": ('packaged_resource_path("VERSION")',),
    "backend/server/tests/test_update_rollback.py": (
        'adlar.index("VERSION")',
        'tmp_path / "VERSION"',
        'tmp_path / "frontend_version.json"',
    ),
    "backend/server/tests/test_version_visibility.py": ('self.name == "VERSION"',),
    "launcher/core/src/flow.rs": ('.join("_internal").join("VERSION")', 'p.join("VERSION")'),
    "launcher/core/src/install.rs": ('.join("VERSION")',),
    "launcher/core/src/update_approval.rs": ('v.join("VERSION")',),
    "tools/ci/package_path_base.json": ('"VERSION",', '"frontend_version.json"'),
    "tools/ci/tests/test_C0_package_contract_one_table.py": (
        'SURUM_DOSYASI": "',
        '"VERSION": "tools/version/VERSION"',
        '"frontend_version.json": "tools/version/',
    ),
    "tools/ci/tests/test_C0_spec_needed_input_absent_stops.py": ('hedef["VERSION"]',),
    "tools/ci/tests/test_C6_frontend_tree_one_spot.py": ('packaged_resource_path("VERSION")',),
    "tools/ci/tests/test_CT1f_diff_cov_gate.py": ('s.endswith("versions.json")',),
    "tools/ci/tests/test_gitleaks_config_compiles.py": ('_CONFIG.parent / ".gitleaksignore"',),
    "tools/ci/tests/test_readme_code_paths_resolve_D6_28.py": ("`../BUILD.md`, `../versions.json` — (o günkü)",),
    "tools/dev/setup.ps1": ("Satir 'setup.ps1' 'KIRMIZI'",),
    "docs/FOLDER-LAYOUT-PLAN.md": ("| `tools/python/requirements-{lock,test,dev,build}.txt` | `tools/python/lock/",),
}
BU_DOSYA = "tools/ci/tests/test_repo_root_stays_empty_Y840.py"
KOD = {".ps1", ".psm1", ".sh", ".yml", ".yaml", ".toml", ".json", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".rs", ".iss", ".bat", ".cmd", ".nsh", ".nsi"}  # fmt: skip

_ADLAR = "|".join(re.escape(a) for a in sorted(TASINAN, key=len, reverse=True))
_SON = r"(?![\w-]|\.\w)"
_KOK_ADI = r"(?:_?(?:kok|root|repo|depo|gui|guii|proje|project|proj|ust)\w*)"
_KOK_IFADE = re.compile(rf"^(?:\w+\.)?{_KOK_ADI}(?:\(\))?$", re.I)
_TIRNAKLI = re.compile(rf"""(?P<on>.*?)(?P<t>["'`])(?P<ad>{_ADLAR})(?:\?raw)?(?P=t)""")
_GORELI = re.compile(rf"(?<![\w./\\])(?P<yol>(?:\.\.?[/\\]+)+(?:{_ADLAR})){_SON}")
_DEGISKEN = re.compile(
    rf"(?:\$\{{?[\w:]*{_KOK_ADI}\}}?|\{{{_KOK_ADI}(?:\(\))?\}}|\$PSScriptRoot|%~dp0|\bguii)[/\\]+(?P<ad>{_ADLAR}){_SON}",
    re.I,
)
_KOMUT = re.compile(
    rf"(?:\b(?:cat|type|source|Get-Content)|-File|-c|--config)[ \t]+[\"']?(?P<ad>{_ADLAR}){_SON}"
    rf"|^\s*-\s+[\"']?(?P<ad2>{_ADLAR})[\"']?\s*$|\^(?P<ad3>{'|'.join(re.escape(re.escape(a)) for a in TASINAN)})"
)
_BETIK = re.compile(r"(?<![\w.])\.[/\\]+(?P<ad>setup\.ps1|test\.ps1)\b")
#: README adı her klasörde vardır: yalnız kök ifadesiyle birleşince ya da köke çıkan yolda kök README'yi gösterir.
_HER_YERDE = {"README.md", ".env.example"}


def _izlenen() -> list[str]:
    c = subprocess.run(["git", "ls-files", "-z"], cwd=KOK, capture_output=True, timeout=120)
    if c.returncode != 0:
        pytest.skip("PLATFORM: git deposu değil")
    return [x.decode("utf-8") for x in c.stdout.split(b"\x00") if x]


def _koke_cikan(rel: str, yol: str) -> str | None:
    """`yol` köke çıkıyorsa kökteki adı. Belgede yol dosyanın klasöründen başlar; kodda koşulan klasörden de başlayabilir (`cargo test`
    `launcher/core/`da koşar), bu yüzden dosyanın her üst klasörü denenir."""
    yol, taban = re.sub(r"[/\\]+", "/", yol), posixpath.dirname(rel)
    y = posixpath.normpath(posixpath.join(taban, yol))
    if posixpath.basename(y) in _HER_YERDE or rel.endswith(".md"):
        return y if y in TASINAN else None
    while y not in TASINAN and taban:
        taban = posixpath.dirname(taban)
        y = posixpath.normpath(posixpath.join(taban, yol)) if taban else ""
    return y if y in TASINAN else None


def _metin_bul(rel: str, satir: str) -> str | None:
    """Dilden bağımsız biçimler: göreli yol, değişken + ad, komut, kökten koşulan betik."""
    for m in _GORELI.finditer(satir):
        if ad := _koke_cikan(rel, m.group("yol")):
            return ad
    if m := _BETIK.search(satir):
        return m.group("ad")
    if m := _DEGISKEN.search(satir):
        return m.group("ad")
    return None


def _yorumsuz(ek: str, metin: str) -> list[str]:
    """Tam satır yorumları ve blok yorumları boşaltır (satır numarası korunur)."""
    bosalt = lambda m: "\n" * m.group(0).count("\n")  # noqa: E731
    if ek in {".ps1", ".psm1"}:
        metin = re.sub(r"<#.*?#>", bosalt, metin, flags=re.S)
    if ek in {".js", ".mjs", ".cjs", ".ts", ".tsx", ".rs"}:
        metin = re.sub(r"(?m)^\s*/\*.*?\*/", bosalt, metin, flags=re.S)
    isaret = {
        ".iss": ";",
        ".js": "//",
        ".mjs": "//",
        ".cjs": "//",
        ".ts": "//",
        ".tsx": "//",
        ".rs": "//",
        ".json": "\0",
    }
    bas = isaret.get(ek, "#")
    return ["" if s.lstrip().startswith(bas) else s for s in metin.splitlines()]


def _kod_bul(rel: str, satir: str) -> str | None:
    for m in _TIRNAKLI.finditer(satir):
        ad, once = m.group("ad"), m.group("on").rstrip()
        if ad in _HER_YERDE and not re.search(rf"(?:\$?\b{_KOK_ADI}|\)|\")[\"')\s]*,?$", once, re.I):
            continue
        if not re.search(r"""["'][\w./-]+["']\s*,$""", once) or re.search(r"[\[(]\s*[^()\[\]]*$", once) is None:
            return ad
    if m := _KOMUT.search(satir):
        ad = m.group("ad") or m.group("ad2") or re.sub(r"\\(.)", r"\1", m.group("ad3") or "")
        return None if ad in _HER_YERDE else ad
    return None


def _parcalar(d: ast.AST) -> list[ast.AST] | None:
    """`a / "b" / "c"`, `os.path.join(a, "b")`, `a.joinpath("b")`, `Path(a, "b")` → yol parçaları."""
    if isinstance(d, ast.BinOp) and isinstance(d.op, ast.Div):
        return (_parcalar(d.left) or [d.left]) + (_parcalar(d.right) or [d.right])
    if isinstance(d, ast.Call):
        ad = d.func.attr if isinstance(d.func, ast.Attribute) else getattr(d.func, "id", "")
        if ad in {"join", "Path", "PurePosixPath", "PureWindowsPath"} and len(d.args) > 1:
            return list(d.args)
        if ad == "joinpath" and isinstance(d.func, ast.Attribute):
            return (_parcalar(d.func.value) or [d.func.value]) + list(d.args)
    return None


def _python_bul(rel: str, metin: str) -> list[tuple[int, str]]:
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        agac = ast.parse(metin)
    belge = {
        id(d.value) for d in ast.walk(agac) if isinstance(d, ast.Expr) and isinstance(d.value, ast.Constant)
    }  # belge dizeleri
    bulunan: list[tuple[int, str]] = []
    islenen: set[int] = set()
    for d in ast.walk(agac):  # dıştan içe: en uzun yol ifadesi önce gelir, parçaları yeniden sayılmaz
        if id(d) in islenen:
            continue
        if parca := _parcalar(d):
            for p in ast.walk(d):
                if isinstance(p, ast.BinOp) or p in parca:
                    islenen.add(id(p))
            sabit = [p.value for p in parca if isinstance(p, ast.Constant) and isinstance(p.value, str)]
            taban = parca[0]
            if len(sabit) == len(parca) - 1 and not isinstance(taban, ast.Constant):
                yol = posixpath.normpath("/".join(sabit).replace("\\", "/"))
                kok_mu = bool(_KOK_IFADE.match(ast.unparse(taban)))
                if yol in TASINAN and (yol not in _HER_YERDE or kok_mu):
                    bulunan.append((d.lineno, yol))
            elif len(sabit) == len(parca) and posixpath.normpath("/".join(sabit)) in TASINAN:
                bulunan.append((d.lineno, posixpath.normpath("/".join(sabit))))
            continue
        if isinstance(d, ast.JoinedStr):
            for once, p in zip([None, *d.values], d.values, strict=False):
                if isinstance(once, ast.FormattedValue) and isinstance(p, ast.Constant):
                    m = re.match(rf"(?:[/\\]+|:)({_ADLAR}){_SON}", str(p.value))
                    if m and (m.group(1) not in _HER_YERDE or _KOK_IFADE.match(ast.unparse(once.value))):
                        bulunan.append((p.lineno, m.group(1)))
            continue
        if isinstance(d, ast.Constant) and isinstance(d.value, str) and id(d) not in belge:
            v = d.value.replace("\\", "/")
            if v in TASINAN and v not in _HER_YERDE:
                bulunan.append((d.lineno, v))
            elif "\n" not in v and (
                m := re.search(rf"\^({'|'.join(re.escape(re.escape(a)) for a in TASINAN)})", d.value)
            ):
                bulunan.append((d.lineno, m.group(1).replace("\\", "")))
    return bulunan


def eski_yollar(rel: str, metin: str, muaf: tuple[str, ...] = ()) -> list[tuple[int, str]]:
    """(satır, eski kök adı): dosyanın kökte arandığı yerler; `muaf` parçalarından birini taşıyan satır düşülür."""
    if rel == BU_DOSYA or TARIHI.search(rel):
        return []
    satirlar = metin.splitlines()
    ek = posixpath.splitext(rel)[1].lower()
    bulunan = [(i, ad) for i, s in enumerate(satirlar, 1) if (ad := _metin_bul(rel, s))]
    bulunan += [(i, m.group(0)) for i, s in enumerate(satirlar, 1) if (m := ESKI_KILIT.search(s))]
    if ek in {".py", ".spec"}:
        bulunan += _python_bul(rel, metin)
    elif ek in KOD:
        bulunan += [(i, ad) for i, s in enumerate(_yorumsuz(ek, metin), 1) if (ad := _kod_bul(rel, s))]
    return sorted({(i, ad) for i, ad in bulunan if not any(p in satirlar[i - 1] for p in muaf)})


def _tara(dosyalar: list[str]) -> tuple[int, list[str]]:
    okunan, kalan = 0, []
    for rel in dosyalar:
        try:
            metin = (KOK / rel).read_text(encoding="utf-8-sig")
        except (OSError, UnicodeDecodeError):
            continue  # ikili dosya ya da silinmiş yol
        okunan += 1
        if not (any(a in metin or re.escape(a) in metin for a in TASINAN) or "requirements-" in metin):
            continue
        satirlar = metin.splitlines()
        kalan += [
            f"{rel}:{i}: [{ad}] {satirlar[i - 1].strip()[:140]}"
            for i, ad in eski_yollar(rel, metin, PAKET_ICI.get(rel, ()))
        ]
    return okunan, kalan


def _kok_sorunu(izlenen: list[str]) -> str:
    kokte = {y for y in izlenen if "/" not in y}
    if eksik := sorted(KOKTE_KALAN - kokte):
        return f"kökte kalması gereken dosya yok: {eksik}"
    if fazla := sorted(kokte - KOKTE_KALAN):
        return f"depo kökünde fazla dosya: {fazla}. {NEREYE}"
    return ""


def test_CRITICAL_root_holds_only_four_files():
    assert not (sorun := _kok_sorunu(_izlenen())), sorun
    yok = [y for y in TASINAN.values() if not (KOK / y).is_file()]
    assert not yok, f"yeni yerinde yok: {yok}"


def test_CRITICAL_no_code_reads_old_root_path():
    okunan, kalan = _tara(_izlenen())
    assert okunan > 1500, f"tarama çok dar ({okunan})"
    assert not kalan, (
        f"kökten taşınan dosya eski yerinde aranıyor ({len(kalan)}). Yeni yerler: {TASINAN} · kilitler: tools/python/lock/\n"
        + "\n".join(kalan)
    )


def test_extra_or_missing_root_file_is_reported_with_the_right_place():
    dort = sorted(KOKTE_KALAN)
    assert _kok_sorunu([*dort, "docs/yeni.md"]) == ""
    fazla = _kok_sorunu([*dort, "yeni_betik.ps1"])
    assert "yeni_betik.ps1" in fazla and "tools/dev/" in fazla and "FOLDER-LAYOUT-PLAN" in fazla
    assert "conftest.py" in _kok_sorunu([y for y in dort if y != "conftest.py"])


@pytest.mark.parametrize(
    ("rel", "satir"),
    [
        ("tools/ci/x.py", 'SURUM = KOK / "versions.json"'),
        ("tools/ci/x.py", 'p = kok().joinpath("VERSION")'),
        ("tools/ci/x.py", 'p = Path(KOK, "CHANGELOG.md")'),
        ("tools/ci/x.py", 'p = f"{KOK}/CHANGELOG.md"'),
        ("tools/ci/x.py", 'metin = _oku("CLAUDE.md")'),
        ("tools/ci/x.py", 'metin = (KOK / "README.md").read_text()'),
        ("tools/ci/x.py", 'metin = open(f"{kok}/.env.example")'),
        ("tools/ci/x.py", 'DESEN = re.compile(r"^versions\\.json$")'),
        ("tools/ci/x.py", 'KILIT = KOK / "tools/python/requirements-lock.txt"'),
        ("backend/server/tests/test_x.py", 'p = os.path.join(kok, "VERSION")'),
        ("tools/build/x.spec", "datas = [(os.path.join(project_path, 'VERSION'), '.')]"),
        ("tools/build/x.ps1", '$v = Get-Content (Join-Path $GuiRoot "versions.json")'),
        ("tools/build/x.ps1", '$v = "$GuiRoot\\VERSION"'),
        ("tools/build/x.ps1", "pip install -r tools\\python\\requirements-test.txt"),
        ("tools/build/x.iss", '#define V FileRead(FileOpen("..\\..\\VERSION"))'),
        ("tools/ci/x.sh", "gitleaks detect -c .gitleaks.toml"),
        (".github/workflows/x.yml", "        run: cat VERSION"),
        (".github/workflows/x.yml", "      - versions.json"),
        (".github/workflows/x.yml", "        key: ${{ hashFiles('versions.json') }}"),
        ("launcher/core/src/x.rs", 'let v = oku("../../versions.json");'),
        ("frontend/ui/src/x.test.ts", "const v = readFileSync(join(ROOT, 'versions.json'))"),
        ("frontend/web/src/x.test.ts", "import METIN from '../../../CHANGELOG.md?raw'"),
        ("docs/X.md", "Sürüm: [versions.json](../versions.json)"),
        ("docs/X.md", "Kurulum: `.\\setup.ps1` koşun."),
    ],
)
def test_old_root_path_forms_are_caught(rel, satir):
    assert eski_yollar(rel, satir), f"kapı KAÇIRIYOR: {rel}: {satir}"


@pytest.mark.parametrize(
    ("rel", "satir"),
    [
        ("tools/ci/x.py", 'SURUM = KOK / "tools/version/versions.json"'),
        ("tools/ci/x.py", 'SURUM = KOK / "tools" / "version" / "VERSION"'),
        ("tools/ci/x.py", 'p = os.path.join(kok, "tools", "version", "VERSION")'),
        ("tools/ci/x.py", '# kökteki VERSION taşındı: "VERSION"'),
        ("tools/ci/x.py", '"""Sürüm versions.json dosyasından gelir."""'),
        ("tools/ci/x.py", 'metin = (DB / "README.md").read_text()'),
        ("frontend/web/src/__tests__/x.test.ts", "import METIN from '../../README.md?raw'"),
        ("tools/ci/x.py", 'ELLE = KOK / "tools/python/pins/requirements-test.txt"'),
        ("tools/build/x.ps1", '$v = Join-Path $GuiRoot "tools\\version\\versions.json"'),
        ("tools/build/x.ps1", "# .gitleaks.toml kökte durmaz: 'VERSION'"),
        (".github/workflows/x.yml", '      - "tools/version/versions.json"'),
        ("launcher/core/src/x.rs", 'let v = oku("../../tools/version/versions.json");'),
        ("frontend/ui/src/x.test.ts", "const v = join(ROOT, 'tools', 'version', 'versions.json')"),
        (
            "docs/X.md",
            "Kurulum: `.\\tools\\dev\\setup.ps1`; `VERSION` üretilir ([kaynak](../tools/version/versions.json)).",
        ),
        ("docs/CHANGELOG.md", "Sürüm: [versions.json](../versions.json)"),
        ("conftest.py", 'DIS = "../versions.json"'),
    ],
)
def test_new_path_and_plain_mentions_are_not_flagged(rel, satir):
    assert not eski_yollar(rel, satir), f"yanlış kırmızı: {rel}: {satir}"


def test_exemptions_are_still_needed():
    """Muafiyet bayatlamaz: satırı kalkan ya da artık yakalanmayan parça listeden de silinir."""
    for rel, parcalar in PAKET_ICI.items():
        metin = (KOK / rel).read_text(encoding="utf-8-sig")
        satirlar = metin.splitlines()
        bulunan = [satirlar[i - 1] for i, _ in eski_yollar(rel, metin)]
        gereksiz = [p for p in parcalar if not any(p in s for s in bulunan)]
        assert not gereksiz, f"{rel}: muafiyet artık gerekmiyor: {gereksiz}"


def test_claude_folder_shares_only_its_rule_file():
    """`.claude/` artık izlenen klasör: kişisel ayar ve çalışma ağaçları herkese açık depoya eklenemez (KO-2)."""

    def yutulur(yol: str) -> bool:
        # core.excludesFile boş: kişinin kendi genel ayarı değil, deponun kuralı ölçülür
        r = subprocess.run(["git", "-c", "core.excludesFile=", "check-ignore", "-q", "--no-index", yol], cwd=KOK)
        assert r.returncode in (0, 1), f"git check-ignore koşmadı: {r.returncode}"
        return r.returncode == 0

    assert yutulur(".claude/settings.local.json") and yutulur(".claude/worktrees/x/a.py")
    assert not yutulur(".claude/CLAUDE.md")


def test_site_workflow_runs_when_a_file_its_tests_read_changes():
    """Site testlerinin uygulama klasörü DIŞINDAN okuduğu her dosya iş akışının iki yol süzgecinde de durur (KO-1)."""
    kaynak = KOK / "frontend/web/src"
    okunan = set()
    for p in [*kaynak.rglob("*.ts"), *kaynak.rglob("*.tsx")]:
        for m in re.finditer(r"""from ['"]((?:\.\./)+[^'"]+)\?raw['"]""", p.read_text(encoding="utf-8")):
            yol = posixpath.normpath(posixpath.join(p.parent.relative_to(KOK).as_posix(), m[1]))
            if not yol.startswith("frontend/web/"):
                okunan.add(yol)
    assert "docs/CHANGELOG.md" in okunan, "tarama kör: sürüm geçmişini okuyan site testi bulunamadı"
    suzgecler = re.findall(
        r"(?m)^\s+paths: \[(.*)\]\s*$", (KOK / ".github/workflows/site.yml").read_text(encoding="utf-8")
    )
    assert len(suzgecler) == 2, "itme ve çekme isteği süzgeci bekleniyordu"
    for s in suzgecler:
        eksik = okunan - set(re.findall(r'"([^"]+)"', s))
        assert not eksik, f"site.yml süzgecinde yok: {sorted(eksik)}"
