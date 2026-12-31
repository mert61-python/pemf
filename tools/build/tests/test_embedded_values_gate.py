# -*- coding: utf-8 -*-
"""GK6 YENİ-A1 — derlenen arayüzün İÇİNE gömülen değerler kaynakla aynı değilse derleme DURUR.

ÖLÇÜLEN (29-12, aynı commit, tek fark önbellek klasörü): `expo export` ortak `%TEMP%\\metro-cache` ile 12 sn'de sürüm 2.4.3, boş klasörle 31 sn'de
2.4.4 yazıyordu. `app.json`'un içeriği önbellek anahtarında yok; sürüm yükseltildikten sonra da eski kopya geliyor. Paket kendini eski sürüm
sanardı (Ayarlar › Hakkında, sürüm farkı bandı, güncelleme sorusu).

Kapı üç yerde: web çıktısı (`build_backend_exe.ps1`), paket zip'inin İÇİ (`make_base_zip.py`), APK (`build_apk.ps1`). Anahtar değeri yazdırılmaz.
"""

from __future__ import annotations

import io
import json
import os
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

import embedded_values_gate as kapi
import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok
from pemf_testkit.web_bundle import app_json, web_js, web_yaz

KOK = kok()
SURUM = json.loads((KOK / "tools" / "version" / "versions.json").read_text(encoding="utf-8"))["mobile"]
_PWSH = shutil.which("pwsh")


@pytest.fixture(autouse=True)
def _temiz_ortam(monkeypatch):
    for ad in [a for a in os.environ if a.startswith("EXPO_PUBLIC_")]:
        monkeypatch.delenv(ad)


def _kos(*a: str) -> tuple[int, str]:
    r = subprocess.run([sys.executable, "-X", "utf8", str(KOK / "tools" / "build" / "embedded_values_gate.py"), *a], capture_output=True, timeout=120)  # fmt: skip
    return r.returncode, (r.stdout + r.stderr).decode("utf-8", errors="replace")


# ── web çıktısı ──
def test_KRITIK_guncel_web_ciktisi_gecer(tmp_path):
    web_yaz(tmp_path)
    rc, cikti = _kos("web", "--dist", str(tmp_path))
    assert rc == 0, cikti
    assert f"version ({SURUM['name']})" in cikti


def test_KRITIK_ESKI_SURUM_gomulu_web_ciktisi_DURDURUR(tmp_path):
    web_yaz(tmp_path, version="2.4.3")
    rc, cikti = _kos("web", "--dist", str(tmp_path))
    assert rc == 1, f"eski sürüm gömülü çıktı geçti:\n{cikti}"
    assert "2.4.3" in cikti and SURUM["name"] in cikti and "FARKLI" in cikti


def test_app_json_un_KALANI_da_denetlenir_ic_ice_alan_dahil(tmp_path):
    web_yaz(tmp_path, extra={"router": {}, "eas": {"projectId": "eski-proje"}}, scheme="eski")
    rc, cikti = _kos("web", "--dist", str(tmp_path))
    assert rc == 1
    assert "extra.eas.projectId" in cikti and "scheme" in cikti


def test_app_json_da_olan_alan_ciktida_YOKSA_kirmizi_telefon_bolumleri_haric(tmp_path):
    web_yaz(tmp_path, owner=None)
    rc, cikti = _kos("web", "--dist", str(tmp_path))
    assert rc == 1 and "owner" in cikti
    assert "plugins" not in cikti and "android" not in cikti, (
        "web çıktısında hiç bulunmayan telefon bölümleri hata sayıldı"
    )


@pytest.mark.parametrize("tirnak", ['"', "'", "`"])
def test_gomulu_kopya_hangi_tirnakla_yazilirsa_yazilsin_okunur(tmp_path, tirnak):
    """Küçültücü, dizgeyi içindeki tırnak sayısına göre çift / tek tırnakla yazabiliyor."""
    web_yaz(tmp_path, tirnak=tirnak, version="2.4.3", name="Ağrı \"İzleme\" 'x'")
    m = kapi.gomulu_app(kapi.web_metinleri(tmp_path))
    assert [(x["version"], x["name"]) for x in m] == [("2.4.3", "Ağrı \"İzleme\" 'x'")]


def test_KOR_KAPI_YOK_gomulu_kopya_ya_da_cikti_bulunamazsa_kirmizi(tmp_path):
    assert _kos("web", "--dist", str(tmp_path / "yok"))[0] == 1
    d = tmp_path / "_expo" / "static" / "js" / "web"
    d.mkdir(parents=True)
    (d / "entry-1.js").write_text('console.log("{}")', encoding="utf-8")
    rc, cikti = _kos("web", "--dist", str(tmp_path))
    assert rc == 1 and "bulunamadı" in cikti


# ── EXPO_PUBLIC_* ──
def test_KRITIK_sunucu_adresi_farkliysa_kirmizi_DEGER_YAZDIRILMAZ(tmp_path):
    adlar = kapi.ortam_degerleri(KOK)
    assert {"EXPO_PUBLIC_SUPABASE_URL", "EXPO_PUBLIC_SUPABASE_ANON_KEY", "EXPO_PUBLIC_PEMF_API_BASE_URL"} <= set(adlar)
    web_yaz(tmp_path, ortam=False)
    rc, cikti = _kos("web", "--dist", str(tmp_path))
    assert rc == 1 and re.search(r"FARKLI\] EXPO_PUBLIC_SUPABASE_URL", cikti)
    for v in filter(None, adlar.values()):
        assert v not in cikti, "gömülen değer ekrana yazıldı"


def test_ortamdan_verilen_deger_ciktida_aranir(tmp_path, monkeypatch):
    web_yaz(tmp_path)  # çıktı değişken verilmeden üretildi, kapı değişken verilmiş ortamda koşuyor
    monkeypatch.setenv("EXPO_PUBLIC_PEMF_API_BASE_URL", "https://yeni.example/api")
    m = kapi.web_metinleri(tmp_path)
    assert [a for a, ok, _ in kapi.denetle(m, KOK) if not ok] == ["EXPO_PUBLIC_PEMF_API_BASE_URL"]
    m["ek.js"] = 'apiBaseUrl:"https://yeni.example/api"'
    assert all(ok for _, ok, _ in kapi.denetle(m, KOK))


def test_env_dosyasindaki_deger_de_beklenen_sayilir_ortam_degiskeni_onde(tmp_path, monkeypatch):
    ui = tmp_path / "frontend" / "ui"
    (ui / "src").mkdir(parents=True)
    (ui / "src" / "a.ts").write_text(
        'const u = process.env.EXPO_PUBLIC_X ?? "varsayilan";\nconst t = process.env.EXPO_PUBLIC_Y ?? f();\n',
        encoding="utf-8",
    )
    assert kapi.ortam_degerleri(tmp_path) == {"EXPO_PUBLIC_X": "varsayilan", "EXPO_PUBLIC_Y": None}
    (ui / ".env").write_text("# not\nEXPO_PUBLIC_X='dosyadan'\nBASKA=1\n", encoding="utf-8")
    (ui / ".env.production").write_text("EXPO_PUBLIC_X=uretimden\n", encoding="utf-8")
    assert kapi.ortam_degerleri(tmp_path)["EXPO_PUBLIC_X"] == "uretimden"
    monkeypatch.setenv("EXPO_PUBLIC_X", "ortamdan")
    assert kapi.ortam_degerleri(tmp_path)["EXPO_PUBLIC_X"] == "ortamdan"


# ── paket zip'i: dosyanın İÇİNDEN ──
def test_KRITIK_paket_zip_i_ICINDEN_okunur_eski_surum_kirmizi(tmp_path):
    for surum, bek in ((None, 0), ("2.4.3", 1)):
        z = tmp_path / f"base-app-{bek}.zip"
        with zipfile.ZipFile(z, "w") as f:
            f.writestr(
                "PEMF_Backend/_internal/frontend/dist/_expo/static/js/web/entry-1.js",
                web_js(**({"version": surum} if surum else {})),
            )
            f.writestr("PEMF_Backend/_internal/dema-terapi-simülatörü/dist/assets/index.js", '"{\\"slug\\":\\"x\\"}"')
        rc, cikti = _kos("paket", "--zip", str(z))
        assert rc == bek, cikti


# ── APK ──
def _apk(yol: Path, ayar: dict, js: bytes) -> Path:
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as f:
        f.writestr("assets/app.config", json.dumps(ayar, ensure_ascii=False))
        f.writestr("assets/index.android.bundle", js)
    yol.write_bytes(b.getvalue())
    return yol


def _apk_ayari(**deg) -> dict:
    a = {**app_json(), "sdkVersion": "56.0.0"}
    a["android"] = {
        **a["android"],
        "permissions": [*a["android"]["permissions"], "android.permission.VIBRATE"],
    }  # eklentiler izin ekler
    a.update(deg)
    return a


def _hermes(kok_=KOK) -> bytes:
    return b"\xc6\x1f\xbc\x03" + b"\x00ab".join(v.encode() for v in kapi.ortam_degerleri(kok_).values() if v) + b"\x00"


def test_KRITIK_APK_guncelse_gecer_eski_surum_ya_da_eski_surum_KODU_kirmizi(tmp_path):
    assert _kos("apk", "--apk", str(_apk(tmp_path / "a.apk", _apk_ayari(), _hermes())))[0] == 0
    rc, cikti = _kos("apk", "--apk", str(_apk(tmp_path / "b.apk", _apk_ayari(version="2.4.3"), _hermes())))
    assert rc == 1 and "2.4.3" in cikti
    eski = _apk_ayari()
    eski["android"] = {**eski["android"], "versionCode": SURUM["androidVersionCode"] - 1}
    rc, cikti = _kos("apk", "--apk", str(_apk(tmp_path / "c.apk", eski, _hermes())))
    assert rc == 1 and "android.versionCode" in cikti


def test_APK_nin_JS_paketinde_sunucu_adresi_yoksa_kirmizi_izin_eksikse_kirmizi(tmp_path):
    rc, cikti = _kos("apk", "--apk", str(_apk(tmp_path / "a.apk", _apk_ayari(), b"\xc6\x1f\xbc\x03")))
    assert rc == 1 and "EXPO_PUBLIC_SUPABASE_URL" in cikti
    az = _apk_ayari()
    az["android"] = {**az["android"], "permissions": ["android.permission.CAMERA"]}
    rc, cikti = _kos("apk", "--apk", str(_apk(tmp_path / "b.apk", az, _hermes())))
    assert rc == 1 and "android.permissions" in cikti


def test_KOR_KAPI_YOK_APK_bozuksa_kirmizi(tmp_path):
    (tmp_path / "x.apk").write_bytes(b"PK-sahte")
    assert _kos("apk", "--apk", str(tmp_path / "x.apk"))[0] == 1
    assert _kos("apk", "--apk", str(tmp_path / "yok.apk"))[0] == 1


def test_versions_json_ile_app_json_ayrismissa_kirmizi(tmp_path):
    """Kapı iki kaynağı da okur: `sync_versions.ps1` koşmadıysa app.json eskide kalır, çıktı app.json'la aynı olsa da yanlıştır."""
    ui = tmp_path / "frontend" / "ui"
    (ui / "src").mkdir(parents=True)
    (ui / "app.json").write_text(json.dumps({"expo": {**app_json(), "version": "2.4.3"}}), encoding="utf-8")
    shutil.copytree(KOK / "tools" / "version", tmp_path / "tools" / "version")
    bul = [a for a, ok, _ in kapi.denetle({"e.js": web_js(version="2.4.3")}, tmp_path) if not ok]
    assert bul == ["version"]


# ── derleme betikleri kapıyı GERÇEKTEN çağırıyor ──
def _pwsh(betik: str, tmp_path: Path) -> tuple[int, str]:
    if not _PWSH:
        capraz.atla("pwsh gerekir")
    f = tmp_path / "surucu.ps1"
    f.write_text(
        "$ErrorActionPreference = 'Continue'\nfunction Info($m){ Write-Host $m }\nfunction Warn($m){ Write-Host $m }\n"
        "function Die($m){ Write-Host \"DUR: $m\"; exit 3 }\n" + betik + "\nexit 0\n", encoding="utf-8-sig")  # fmt: skip
    r = subprocess.run(
        [_PWSH, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(f)],
        capture_output=True,
        timeout=180,
    )
    return r.returncode, (r.stdout + r.stderr).decode("utf-8", errors="replace")


def test_KRITIK_build_backend_exe_web_ciktisindan_HEMEN_SONRA_denetler_ve_durur(tmp_path):
    metin = (KOK / "tools" / "build" / "build_backend_exe.ps1").read_text(encoding="utf-8-sig")
    son = metin.index("=== PEMF-WEB-CIKTISI-SONU ===")
    bolum = metin[metin.index("\n", son) : metin.index("make_cloud_provision.py", son)]
    bolum = bolum[: bolum.rindex("# --- 4.5 E-stop")]
    for surum, bek in ((None, 0), ("2.4.3", 3)):
        d = tmp_path / f"dist{bek}"
        web_yaz(d, **({"version": surum} if surum else {}))
        rc, cikti = _pwsh(f"Set-Location '{KOK}'\n$PY = '{sys.executable}'\n$PfDist = '{d}'\n{bolum}", tmp_path)
        assert rc == bek, cikti
    assert metin.index("embedded_values_gate.py") < metin.index("-m PyInstaller"), "kapı paketlemeden önce koşmalı"


def test_KRITIK_export_web_ortak_onbellegi_KULLANMAZ():
    """`npm run export:web` ortak önbellekli çıplak `expo export`'a dönerse paket yeniden bayat değer taşır."""
    ui = KOK / "frontend" / "ui"
    komut = json.loads((ui / "package.json").read_text(encoding="utf-8"))["scripts"]["export:web"]
    adimlar = [adim.split() for adim in komut.split(" && ")]
    assert [(a[0], Path(a[1]).name, len(a)) for a in adimlar] == [
        ("node", "export-web.js", 2),
        ("node", "postexport-web.js", 2),
    ], komut
    assert all((ui / a[1]).is_file() for a in adimlar), f"komut olmayan betiği çağırıyor: {komut}"
