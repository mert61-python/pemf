# -*- coding: utf-8 -*-
"""`test_app_root_rust_python_and_model_parts_loss_D429` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import ast
import re

from pemf_testkit import kok

KOK = kok()
MAKE_BASE_ZIP = KOK / "tools" / "build" / "make_base_zip.py"
UPGRADE_DRILL = KOK / "launcher" / "core" / "tests" / "upgrade_drill.rs"
#: Python'da OLUP Rust tatbikatında HENÜZ olmayan kökler — BİLİNÇLİ ve SÜRELİ fark. LN L10 · D4.29 (launcher oturumu): tatbikat üretimle
#: BİREBİR yapıldı (provizyon · deploy · frontend_version · i18n · 6 betik eklendi; Rust tarafı da artık iki yönlü, yorum-soyulmuş,
#: dosya yoksa panik — `upgrade_drill.rs::tatbikat_sinirlari_URETIMLE_ayni`) → küme BOŞ. Kapı iki yönlü kalır: Python'dan bir kök
#: düşerse ya da Python'a yeni kök eklenip tatbikata eklenmezse KIRMIZI (sessiz kayma yok).
RUST_TATBIKATINDA_HENUZ_YOK: frozenset = frozenset()


def _python_app_roots(kaynak: str) -> set[str]:
    """`APP_ROOTS_FILE`, `ADD_SCRIPTS`, `APP_ROOTS` üst-düzey atamaları AST'den DEĞERLENDİRİLİR (betik import edilmez: üst düzeyde
    paketleme yapar). Yorum satırı AST'de yoktur → yoruma alınmış kök sayılmaz."""
    ad_alani: dict[str, object] = {}
    for d in ast.parse(kaynak).body:
        if isinstance(d, ast.Assign) and len(d.targets) == 1 and isinstance(d.targets[0], ast.Name):
            ad = d.targets[0].id
            if ad in ("APP_ROOTS_FILE", "ADD_SCRIPTS", "APP_ROOTS"):
                kod = compile(ast.Expression(d.value), "<make_base_zip>", "eval")
                ad_alani[ad] = eval(kod, {"__builtins__": {}, **ad_alani})  # noqa: S307 — depodaki sabit liste ifadesi
    assert "APP_ROOTS" in ad_alani, (
        "make_base_zip.py'de APP_ROOTS atamasi bulunamadi (bicim degisti, kapi guncellensin)"
    )
    return set(ad_alani["APP_ROOTS"])  # type: ignore[arg-type]


def _rust_yorumsuz(src: str) -> str:
    """Rust kaynağından `//` ve (iç içe) `/* */` yorumlarını SOYAR; dize ("..."/ham r#"..."#) ve karakter ('x') sabitlerini korur."""
    out: list[str] = []
    i, n = 0, len(src)
    while i < n:
        c = src[i]
        if src.startswith("//", i):
            j = src.find("\n", i)
            i = n if j < 0 else j
            continue
        if src.startswith("/*", i):
            derinlik, i = 1, i + 2
            while i < n and derinlik:
                if src.startswith("/*", i):
                    derinlik, i = derinlik + 1, i + 2
                elif src.startswith("*/", i):
                    derinlik, i = derinlik - 1, i + 2
                else:
                    i += 1
            continue
        m = re.match(r'r(#*)"', src[i:])
        if m and (i == 0 or not (src[i - 1].isalnum() or src[i - 1] == "_")):
            son = '"' + m.group(1)
            j = src.find(son, i + len(m.group(0)))
            j = n if j < 0 else j + len(son)
            out.append(src[i:j])
            i = j
            continue
        if c == '"':
            j = i + 1
            while j < n and src[j] != '"':
                j += 2 if src[j] == "\\" else 1
            out.append(src[i : j + 1])
            i = j + 1
            continue
        m = re.match(r"'(\\.|[^\\'\n])'", src[i:])
        if m:
            out.append(m.group(0))
            i += len(m.group(0))
            continue
        out.append(c)
        i += 1
    return "".join(out)


def _rust_app_roots(kaynak: str) -> set[str]:
    yorumsuz = _rust_yorumsuz(kaynak)
    m = re.search(r"const\s+APP_ROOTS\s*:\s*&\[\s*&str\s*\]\s*=\s*&\[(.*?)\];", yorumsuz, re.S)
    assert m, "upgrade_drill.rs'de `const APP_ROOTS: &[&str] = &[...]` bulunamadi (bicim degisti, kapi guncellensin)"
    return set(re.findall(r'"((?:\\.|[^"\\])*)"', m.group(1)))
