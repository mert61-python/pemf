# -*- coding: utf-8 -*-
"""`test_C0_app_roots_next_root_Y1` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import ast

from pemf_testkit import kok

KOK = kok()


def _app_roots() -> list[str]:
    agac = ast.parse((KOK / "tools" / "build" / "make_base_zip.py").read_text(encoding="utf-8"))
    ad_alani: dict = {}
    for d in agac.body:
        if (
            isinstance(d, ast.Assign)
            and isinstance(d.targets[0], ast.Name)
            and d.targets[0].id in ("APP_ROOTS_FILE", "ADD_SCRIPTS", "APP_ROOTS")
        ):
            ad_alani[d.targets[0].id] = eval(compile(ast.Expression(d.value), "make_base_zip", "eval"), {}, ad_alani)  # noqa: S307
    return ad_alani["APP_ROOTS"]
