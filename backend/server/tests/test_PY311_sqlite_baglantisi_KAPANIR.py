# -*- coding: utf-8 -*-
"""Python 3.11 geçişi — açıkça kapatılmayan `sqlite3` bağlantısı çöp toplayıcıya dek AÇIK kalır (3.10'da hemen kapanıyordu).

ÖLÇÜLDÜ (H3, 27-12): 3.11'de bağlantı ↔ deyim önbelleği döngüsü yüzünden `with sqlite3.connect(…)` çıkışından sonra dosya silinemiyor, WAL
kilidi sürüyor; tam süitte kimlik DB'sinin dört testi "database is locked" ile düştü. `sqlcipher3` etkilenmez.
"""

from __future__ import annotations

import ast
import gc
import os
import sqlite3
import subprocess
from pathlib import Path

import pytest

KOK = Path(__file__).resolve().parents[1]
URUN = ("apps/backend", "ai_hub", "ai", "ai_service", "moduller", "pemf_gui", "tools")


@pytest.fixture()
def adb(tmp_path):
    from database.auth_db import AuthDB

    gc.disable()  # kapanış çöp toplayıcının keyfine kalmasın — ölçülen şey bu
    try:
        yield AuthDB(tmp_path)
    finally:
        gc.enable()


def test_KRITIK_kimlik_DB_baglantisi_islem_bitince_KAPANIR(adb):
    assert adb.enroll_operator("a@b.test", "A", "123456") == (True, None)
    assert [o["email"] for o in adb.list_operators(kati=True)] == ["a@b.test"]
    kc = sqlite3.connect(str(adb.db_path), isolation_level=None, timeout=0.2)
    try:
        kc.execute("PRAGMA locking_mode=EXCLUSIVE")
        kc.execute("BEGIN EXCLUSIVE")  # başka açık bağlantı varsa "database is locked"
        kc.execute("ROLLBACK")
    finally:
        kc.close()
    os.remove(adb.db_path)  # Windows: açık tutamak → PermissionError


def test_KRITIK_hata_yolunda_GERI_ALINIR_ve_KAPANIR(adb):
    with pytest.raises(RuntimeError), adb._conn() as c:
        c.execute(
            "INSERT INTO device_operators (email, display_name, pin_hash, pin_salt) VALUES ('x@y.test', '', '', '')"
        )
        raise RuntimeError("yarıda")
    with pytest.raises(sqlite3.ProgrammingError):
        c.execute("SELECT 1")
    assert adb.list_operators(kati=True) == []


def kapatmayan_kullanimlar(kaynaklar: dict[str, str]) -> list[str]:
    """`with sqlite3.connect(…)` (closing'siz) ve sonucu hiç saklanmayan `sqlite3.connect(…).execute(…)` — ikisi de kapatmaz."""
    bulgu = []
    for yol, metin in sorted(kaynaklar.items()):
        for d in ast.walk(ast.parse(metin, filename=yol)):
            adaylar = [x.context_expr for x in d.items] if isinstance(d, ast.With) else []
            if isinstance(d, ast.Attribute):
                adaylar.append(d.value)
            bulgu += [
                f"{yol}:{x.lineno}"
                for x in adaylar
                if isinstance(x, ast.Call)
                and ast.unparse(x.func) == "sqlite3.connect"
                and not any(k.arg == "factory" for k in x.keywords)
            ]
    return bulgu


def test_KRITIK_urunde_kapatmayan_sqlite_kullanimi_YOK():
    yollar = subprocess.run(["git", "ls-files", "-z", "--", *URUN], cwd=KOK, capture_output=True, check=True).stdout
    kaynak = {
        y: (KOK / y).read_text(encoding="utf-8")
        for y in yollar.decode("utf-8").split("\0")
        if y.endswith(".py") and "/tests/" not in f"/{y}"
    }
    kaynak = {y: m for y, m in kaynak.items() if "sqlite3.connect" in m}
    assert len(kaynak) >= 5, f"tarayıcı kör — {sorted(kaynak)}"
    assert kapatmayan_kullanimlar(kaynak) == []


def test_KARSIT_tarayici_YAKALAR_ve_temizi_GECIRIR():
    kirli = "import sqlite3\nwith sqlite3.connect('a') as c:\n    pass\nsqlite3.connect('b').execute('x')\n"
    temiz = "import sqlite3\nfrom contextlib import closing\nwith closing(sqlite3.connect('a')) as c:\n    pass\nd = sqlite3.connect('b')\n"
    assert kapatmayan_kullanimlar({"k.py": kirli, "t.py": temiz}) == ["k.py:2", "k.py:4"]
