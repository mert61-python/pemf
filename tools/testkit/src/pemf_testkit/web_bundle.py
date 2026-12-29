# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""Sahte web çıktısı: derlenmiş arayüzün gömülü değer taşıyan en küçük hâli (`tools/build/embedded_values_gate.py` ve paketleme testleri).

Varsayılan içerik depodaki `app.json` + `EXPO_PUBLIC_*` varsayılanlarından üretilir: sürüm yükselince testler elle güncellenmez.
"""

from __future__ import annotations

import json
from pathlib import Path

import embedded_values_gate as kapi

from pemf_testkit import kok


def app_json() -> dict:
    return json.loads((kok() / "frontend" / "ui" / "app.json").read_text(encoding="utf-8"))["expo"]


def web_js(*, tirnak: str = '"', ortam: bool = True, **degisen) -> str:
    """Expo'nun ürettiği biçim: `get manifest(){return"{\\"name\\":…}"}` + düz yazılmış sunucu adresleri. `degisen` alanı None ise çıkarılır."""
    ayar = {k: v for k, v in app_json().items() if k not in ("ios", "android", "plugins")}
    ayar["web"] = {**ayar["web"], "shortName": ayar["web"]["name"]}
    ayar.update(sdkVersion="56.0.0", platforms=["ios", "android", "web"])
    ayar.update(degisen)
    ic = json.dumps({k: v for k, v in ayar.items() if v is not None}, ensure_ascii=False)
    dizge = tirnak + ic.replace("\\", "\\\\").replace(tirnak, "\\" + tirnak) + tirnak
    adresler = ",".join(json.dumps(v) for v in kapi.ortam_degerleri(kok()).values() if v) if ortam else ""
    return f"__d(function(){{get manifest(){{return{dizge}}}}});const a=[{adresler}];"


def web_yaz(dist: Path, **deg) -> Path:
    """`dist` altına index.html + tek betik parçası yaz → `dist`."""
    js = Path(dist) / "_expo" / "static" / "js" / "web"
    js.mkdir(parents=True, exist_ok=True)
    (js / "entry-1.js").write_text(web_js(**deg), encoding="utf-8")
    if not (Path(dist) / "index.html").exists():
        (Path(dist) / "index.html").write_text("<html>", encoding="utf-8")
    return Path(dist)
