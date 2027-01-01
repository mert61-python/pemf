# -*- coding: utf-8 -*-
"""`tools/ci/ci_state.py`'nin sahte GitHub'ı: `_gh`'nin yerine geçen, yanıtı bir tablodan veren işlev (ağ YOK).

Bağımsızdır (yalnız standart kitaplık): `make_manifest.py`'yi alt süreçte koşturan sarmal da bu dosyayı yoldan içe aktarır. Tablo JSON'a
çevrilebilir, böylece alt sürece dosya olarak geçer:

    {"uclar": {<sha>: [check-run, …]}, "eserler": {<koşu no>: [eser adı, …]}, "gece": {…} | None,
     "son": {<iş akışı dosyası>: {"conclusion", "html_url", "head_sha"}}, "hata": "<ileti>", "sorulan": [<adres>, …]}

`uclar`'da olmayan uç GitHub'a hiç itilmemiş sayılır (gerçek yanıt: HTTP 422 «No commit found», ölçüm 2027-01-02).
"""

from __future__ import annotations

import json


def sahte_gh(ci_state, tablo: dict):
    """`ci_state._gh` ile aynı imza. Tanımadığı adres testi DÜŞÜRÜR (sessizce boş yanıt yok)."""

    def gh(args: list[str]) -> str:
        adres = next(a for a in args if a.startswith("repos/"))
        tablo.setdefault("sorulan", []).append(adres)
        if tablo.get("hata"):
            raise RuntimeError(tablo["hata"])
        yol = adres.split("?")[0].split("/")
        if "/check-runs" in adres:
            sha = yol[yol.index("commits") + 1]
            if sha not in tablo["uclar"]:
                raise ci_state.GhCommitYok(f"gh api düştü (çıkış 1): gh: No commit found for SHA: {sha} (HTTP 422)")
            return "\n".join(json.dumps(k) for k in tablo["uclar"][sha])
        if yol[-1] == "artifacts":
            return "\n".join(tablo["eserler"].get(yol[yol.index("runs") + 1], []))
        if "/actions/workflows/" in adres:
            dosya = yol[yol.index("workflows") + 1]
            if "head_sha=" in adres:  # uçtaki koşuların listesi (süzgeci çağıran uygular: bütün koşular döner)
                return json.dumps({"workflow_runs": tablo["kosular"].get(dosya, [])})
            kosu = tablo.get("gece") if dosya == "nightly.yml" else tablo.get("son", {}).get(dosya)
            return json.dumps(kosu or {"conclusion": None, "html_url": None, "head_sha": None})
        raise AssertionError(f"sahte GitHub bu adresi bilmiyor: {adres}")

    return gh


def biten(no: int, sha: str, sonuc: str = "success", *, olay: str = "schedule", saat: int = 0) -> dict:
    """İş akışı koşusu kaydı (`/actions/workflows/<dosya>/runs` öğesi); `saat` bitiş sırasını verir."""
    return {
        "id": no,
        "head_sha": sha,
        "event": olay,
        "conclusion": sonuc,
        "updated_at": f"2027-01-02T{saat:02d}:00:00Z",
    }


def kosu(sozlesme: dict, no: int, *, tam: bool = True, yalniz: list[str] | None = None, **farkli) -> tuple[list, dict]:
    """Bir uçtaki koşunun check-run'ları + eser tablosu. `farkli`: iş adının yerine {iş adı: {"status"/"conclusion"}} sözlüğü
    `isler=` ile. `yalniz` verilirse yalnız o işler koşmuştur (ör. tek iş akışı)."""
    isler = farkli.pop("isler", {})
    assert not farkli, farkli
    adlar = [g["ad"] for g in [*sozlesme["gerekli_isler"], *sozlesme["kosulluysa_gerekli"]]]
    adlar = [a for a in adlar if yalniz is None or a in yalniz]
    url = f"https://github.com/o/r/actions/runs/{no}/job/1"
    kayitlar = [
        {"id": no * 100 + i, "name": a, "status": "completed", "conclusion": "success", "html_url": url}
        | isler.get(a, {})
        for i, a in enumerate(adlar)
    ]
    return kayitlar, {str(no): [sozlesme["tam_kip_isareti"]["eser"]] if tam else ["pytest-junit-windows-latest"]}
