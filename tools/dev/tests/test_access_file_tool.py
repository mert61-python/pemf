# Author: mertaygn, cglrgrkn
"""2.4.5 · Y839 — imza aracı (`tools/dev/access_file.py`): yazdığını ürün kabul eder, özel anahtar hiçbir yere sızmaz."""

import json
import subprocess
import sys

import pytest
from cryptography.hazmat.primitives.asymmetric.ec import SECP256R1, generate_private_key
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, NoEncryption, PrivateFormat
from pemf_backend.security import access_store

from pemf_testkit import kok
from pemf_testkit.access_lock import access
from tools.dev import access_file as tool


def _pem(key) -> bytes:
    return key.private_bytes(Encoding.PEM, PrivateFormat.PKCS8, NoEncryption())


@pytest.fixture
def desk(tmp_path):
    key = Ed25519PrivateKey.generate()
    (tmp_path / "key.pem").write_bytes(_pem(key))
    (tmp_path / "access.json").write_text(json.dumps(access({"yara": "none"})), encoding="utf-8")

    def run(*extra, **over):
        a = {"key": "key.pem", "access": "access.json", "out": "out.json"} | over
        paths = [x for k, v in a.items() for x in (f"--{k}", str(tmp_path / v))]
        return tool.main(["sign", "--key-id", "k1", "--id", "L-1", "--machine", " abc ", *paths, *extra])

    return key, tmp_path, run


def test_product_accepts_what_the_tool_writes(desk, monkeypatch, temp_app_data, capsys):
    key, folder, run = desk
    assert tool.main(["public", "--key", str(folder / "key.pem")]) == 0
    public = capsys.readouterr().out.strip()
    monkeypatch.setattr(access_store, "PUBLIC_KEYS", {"k1": public})
    monkeypatch.setattr(access_store, "_records", None)
    monkeypatch.setattr(access_store, "machine_code", lambda: "ABC")
    assert run() == 0
    assert access_store.accept_file((folder / "out.json").read_bytes()) == {"moved": False, "limit": None}
    monkeypatch.setattr(access_store, "_records", None)


def test_private_key_is_never_printed_or_written(desk, capsys):
    key, folder, run = desk
    assert run("--issued", "2027-01-15") == 0 and tool.main(["public", "--key", str(folder / "key.pem")]) == 0
    seen = capsys.readouterr()
    secret = _pem(key).splitlines()[1].decode()
    raw = key.private_bytes(Encoding.Raw, PrivateFormat.Raw, NoEncryption())
    written = (folder / "out.json").read_bytes()
    assert secret not in seen.out + seen.err and secret.encode() not in written and raw not in written
    assert {p.name for p in folder.iterdir() if p.is_file()} == {"access.json", "key.pem", "out.json"}


@pytest.mark.parametrize(
    ("change", "says"),
    [
        (lambda a: a["modules"].pop(), "simulasyon"),
        (lambda a: a["modules"][0].update(code="seanss"), "seanss"),
        (lambda a: a["modules"][1].update(state="acik"), "acik"),
        (lambda a: a["modules"][3].update(parts=["cell_scratch"]), "cell_scratch"),
        (lambda a: a["permissions"].append("her.sey"), "her.sey"),
        (lambda a: a.pop("modules"), "KeyError"),
    ],
)
def test_wrong_code_is_refused_before_signing(desk, capsys, change, says):
    _, folder, run = desk
    body = access()
    change(body)
    (folder / "access.json").write_text(json.dumps(body), encoding="utf-8")
    assert run() == 2 and says in capsys.readouterr().err and not (folder / "out.json").exists()


def test_bad_key_files(desk, capsys):
    _, folder, run = desk
    (folder / "ec.pem").write_bytes(_pem(generate_private_key(SECP256R1())))
    assert run(key="yok.pem") == run(key="access.json") == run(key="ec.pem") == 2
    assert "Ed25519 değil" in capsys.readouterr().err


def test_key_inside_the_repository_is_refused(capsys):
    assert tool.main(["public", "--key", str(kok() / "pyproject.toml")]) == 2
    assert "depo içinde" in capsys.readouterr().err


def test_runs_as_a_script_from_anywhere(tmp_path):
    script = kok() / "tools" / "dev" / "access_file.py"
    r = subprocess.run([sys.executable, str(script), "--help"], cwd=tmp_path, capture_output=True, timeout=60)
    assert r.returncode == 0
