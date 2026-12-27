# -*- coding: utf-8 -*-
"""`test_kimlik_DB_okunamazken_ileti_ARIZA_ve_CARE_Y113` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import shutil
import sqlite3
import subprocess
import sys

import pytest


class _Ariza:
    """auth DB'yi EN ALT katta bozar (tekil `AuthDB`'nin `db_path`'i tmp'deki kopyaya); blok çıkışında geri alır."""

    def __init__(self, monkeypatch, tmp_path, kip):
        self.mp, self.tmp, self.kip, self.kc = monkeypatch, tmp_path, kip, None
        self.kilitli: list = []  # `acl` kipinde ürün kilidi uygulanan kopyalar — çıkışta izin GERİ alınır

    def _acl_geri_al(self):
        """O-B2B2.4: kilitli kopyaların iznini sıfırla (miras geri gelir) — tmp'de okunamayan/silinemeyen artık kalmasın."""
        while self.kilitli:
            g = self.kilitli.pop()
            subprocess.run(["icacls", str(g), "/reset", "/Q"], capture_output=True)

    def _kopya(self, adb, ad):
        d = self.tmp / ad
        d.mkdir()
        for sfx in ("", "-wal", "-shm"):
            f = __import__("pathlib").Path(str(adb.db_path) + sfx)
            if f.exists():
                shutil.copy2(f, d / f.name)
        return d / "auth_users.db"

    def __enter__(self):
        from pemf_backend.security.auth_db import get_auth_db

        self.ctx = self.mp.context()
        m = self.ctx.__enter__()
        adb = get_auth_db()
        if self.kip == "yol_yok":
            m.setattr(adb, "db_path", self.tmp / "yok_dizin" / "auth_users.db")
        elif self.kip == "bozuk_dosya":
            f = self.tmp / "bozuk_auth_users.db"
            f.write_bytes(b"BU BIR SQLITE DOSYASI DEGIL " * 400)
            m.setattr(adb, "db_path", f)
        elif self.kip == "kilit":
            f = self._kopya(adb, "kilitli")
            m.setattr(adb, "db_path", f)
            self.kc = sqlite3.connect(str(f), isolation_level=None, timeout=1)
            self.kc.execute("PRAGMA locking_mode=EXCLUSIVE")
            self.kc.execute("BEGIN EXCLUSIVE")
            self.kc.execute("UPDATE device_operators SET last_active = last_active")
        else:  # acl
            if sys.platform != "win32":
                pytest.skip("Windows ACL kipi")
            from pemf_backend.security.file_acl import lock_down_file

            f = self._kopya(adb, "acl")
            try:
                for sfx in ("", "-wal", "-shm"):
                    g = __import__("pathlib").Path(str(f) + sfx)
                    if g.exists():
                        self.kilitli.append(g)
                        assert lock_down_file(g, keep_current_user=False), f"aparat: ACL uygulanamadı ({g.name})"
                m.setattr(adb, "db_path", f)
                with pytest.raises(PermissionError):  # aparat kanıtı: süreç gerçekten okuyamıyor
                    open(f, "rb").close()
            except BaseException:
                # `__enter__` düşerse `with` `__exit__`'i çağırmaz → kilit ve yama burada geri alınır.
                self._acl_geri_al()
                self.ctx.__exit__(None, None, None)
                raise
        return m

    def __exit__(self, *a):
        if self.kc is not None:
            self.kc.execute("ROLLBACK")
            self.kc.close()
        self._acl_geri_al()
        self.ctx.__exit__(*a)
        return False
