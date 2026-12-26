# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""OF1 f (istem 64) · Y322 (+ Y80 · Y321) — KART TUTARLILIK KAPISI, yayın ön denetim listesinde (CT2 `on_denetim`).

Sahip (Y322): kart yalnız uyumsuzsa yazılır; yeni kart sürümünü dağıtmak = `firmware-uyum` kuralını yükseltmek. Kural yükseltilip ikili /
`firmware.stm32` girdisi unutulursa sahadaki her makine "ileri gidilemez" görür ve launcher istemciyi GERİ ALIR (Y16) → yayın DURMALI.
Ölçü: GERÇEK kapı (`tools/release/kart_tutarlilik_kapisi.py`) depodaki uyum kaynağı (`assets/release/firmware_uyum.json` = canlı varlık) ve
sahte girdilerle; yakıcı denetimi GERÇEK `stm32prog_paket.zip_hatalari` (sahte sabit listeyle, `PEMF_STM32PROG_LISTE`). Yayın betiği
bağlantısı (CT2 kapısından SONRA, manifestten ÖNCE, sürüm ManifestArgs'tan) metin + denetim kancası kipinde gerçek koşuyla ölçülür.
OF1b c: kural ≥ 2.7 durumu da sınanır (2.7 girdisi yoksa DUR, varsa geçer).
"""

from __future__ import annotations

import hashlib
import json
import os
import sys
import zipfile
from pathlib import Path

import pytest

KOK = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(KOK / "tools" / "release"))
sys.path.insert(0, str(KOK / "tools" / "build"))
import kart_tutarlilik_kapisi as kk  # noqa: E402
import stm32prog_paket as sp  # noqa: E402

DEPO_UYUM = KOK / "assets" / "release" / "firmware_uyum.json"
_YAKICI = {sp.EXE_REL: b"MZ-cli", sp.SLA_REL: b"<html>SLA0048"}


@pytest.fixture(autouse=True)
def _stlink_listesi_DOGRULANMAMIS(tmp_path_factory):
    """OF2 (istem 64, 02-12) depodaki st-flash listesini tezgâhta DOĞRULANDI yaptı → kapı yayın kipinde st-flash'ı pakette ŞART koşar.
    Bu dosyanın konusu kart kuralı ↔ ikili tutarlılığı (st-flash değil); st-flash'ın iki durumu `test_OF1c_stlink_PAKETLEME_ve_KART_KAPISI_
    Y347.py`'de (KAPI_TABLOSU). Liste DOĞRULANMAMIŞ kopyaya sabitlenir → bu testler depodaki bayrağa bağlı kalmaz. `monkeypatch` YOK:
    ortam elle kaydedilip geri yüklenir (autouse + monkeypatch yıkım sırası dersi)."""
    veri = json.loads((KOK / "tools" / "build" / "stlink_dosyalari.json").read_text(encoding="utf-8"))
    veri["tezgah_dogrulamasi"] = {
        "dogrulandi": False,
        "neden": "test: doğrulanmamış liste (bu dosyanın konusu st-flash değil)",
    }
    yol = tmp_path_factory.mktemp("stlink_liste") / "stlink_dosyalari.json"
    yol.write_text(json.dumps(veri, ensure_ascii=False), encoding="utf-8")
    once = os.environ.get("PEMF_STLINK_LISTE")
    os.environ["PEMF_STLINK_LISTE"] = str(yol)
    try:
        yield
    finally:
        if once is None:
            os.environ.pop("PEMF_STLINK_LISTE", None)
        else:
            os.environ["PEMF_STLINK_LISTE"] = once


@pytest.fixture()
def paket(tmp_path, monkeypatch):
    """Sahte paket dizini: sabit listeyle BİREBİR yakıcı taşıyan base-deps (yeniden dağıtım İZİNLİ liste) + (istenirse) uyum / ikili."""
    liste = tmp_path / "liste.json"
    liste.write_text(
        json.dumps(
            {
                "surum": "2.18.0",
                "yeniden_dagitim": {"izin": True, "neden": "sahte"},  # S-OF.7 izinsiz kol: test_OF1_SOF7_SEGGER_izni_…
                "dosyalar": {r: {"sha256": hashlib.sha256(b).hexdigest(), "boyut": len(b)} for r, b in _YAKICI.items()},
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setenv("PEMF_STM32PROG_LISTE", str(liste))
    d = tmp_path / "assets" / "release"
    d.mkdir(parents=True)
    with zipfile.ZipFile(d / "base-deps.zip", "w") as z:
        for r, b in _YAKICI.items():
            z.writestr(sp.ARC_ONEKI + r, b)
        z.writestr(sp.ARC_ONEKI + sp.LISTE_ADI, liste.read_bytes())
    return d


def _uyum(d: Path, kural_min="2.5", fw_surum: str | None = "2.6", **fw_ek) -> Path:
    veri: dict = {"uyumluluk": [{"clientMin": "1.9.51", "clientMax": "", "firmwareMin": kural_min, "firmwareMax": ""}]}
    if fw_surum is not None:
        veri["firmware"] = {
            "stm32": {
                "version": fw_surum,
                "url": f"https://github.com/mert61-python/pemf-update/releases/download/firmware-uyum/pemf-stm32-DDS-v{fw_surum}.bin",
                "sha256": "a" * 64,
                "size": 36920,
                **fw_ek,
            }
        }
    p = d / "firmware_uyum.json"
    p.write_text(json.dumps(veri), encoding="utf-8")
    return p


def _kos(d: Path, istemci="1.9.56", **kw) -> tuple[int, list[str], list[str]]:
    bulgu, bilgi = kk.denetle(kw.pop("uyum", d / "firmware_uyum.json"), istemci, d, kw.pop("deps", None))
    return (1 if bulgu else 0), bulgu, bilgi


def test_KRITIK_OF1f_DEPODAKI_canli_uyum_kaynagi_bugunku_yayinla_GECER(paket):
    """Depodaki kaynak (canlı `cfd8d7ae…` ile aynı içerik: kural ≥ 2.5, ikili 2.6) + sonraki istemci → geçer."""
    rc, bulgu, bilgi = _kos(paket, uyum=DEPO_UYUM)
    assert rc == 0, bulgu
    assert any("kart ≥ 2.5" in b and "2.6" in b for b in bilgi), bilgi


def test_KRITIK_OF1f_kural_YUKSELTILIP_ikili_UNUTULURSA_yayin_DURUR(paket):
    rc, bulgu, _ = _kos(paket, uyum=_uyum(paket, kural_min="2.7", fw_surum="2.6"))
    assert rc == 1 and any("GERİ ALIR" in b and "2.7" in b and "2.6" in b for b in bulgu), bulgu


def test_KRITIK_OF1f_kural_var_firmware_GIRDISI_YOKSA_durur(paket):
    rc, bulgu, _ = _kos(paket, uyum=_uyum(paket, fw_surum=None))
    assert rc == 1 and any("`firmware.stm32.version` YOK" in b for b in bulgu), bulgu
    rc, bulgu, _ = _kos(paket, uyum=_uyum(paket, fw_surum="bozuk"))
    assert rc == 1 and any("YOK / bozuk" in b for b in bulgu), bulgu


def test_KRITIK_OF1b_c_kural_2_7_durumu_ikili_2_7_ile_gecer(paket):
    rc, bulgu, bilgi = _kos(paket, uyum=_uyum(paket, kural_min="2.7", fw_surum="2.7"))
    assert rc == 0, bulgu
    assert any("kart ≥ 2.7" in b for b in bilgi), bilgi


def test_OF1f_kural_ISTEMCIYE_uymuyorsa_denetlenmez_ust_sinir_asilirsa_durur(paket):
    p = _uyum(paket)
    veri = json.loads(p.read_text(encoding="utf-8"))
    veri["uyumluluk"][0]["clientMax"] = "1.9.50"
    p.write_text(json.dumps(veri), encoding="utf-8")
    rc, bulgu, bilgi = _kos(paket)
    assert rc == 0 and any("kural YOK" in b for b in bilgi), (bulgu, bilgi)
    veri["uyumluluk"][0].update(clientMax="", firmwareMax="2.5")
    p.write_text(json.dumps(veri), encoding="utf-8")
    rc, bulgu, _ = _kos(paket)
    assert rc == 1 and any("üst sınırının" in b for b in bulgu), bulgu


def test_KRITIK_OF1f_Y80_ikili_YERELDEYSE_sha_boyut_ve_BANNER_dizesi(paket):
    ikili_dizin = paket / "firmware-uyum"
    ikili_dizin.mkdir()
    ikili = ikili_dizin / "pemf-stm32-DDS-v2.6.bin"
    dogru = b"\x00" * 100 + b"-> STM_READY: DDS v2.6 (%u-ch %s ...) Waiting for commands...\r\n" + b"\x00" * 50
    ikili.write_bytes(dogru)
    rc, bulgu, _ = _kos(paket, uyum=_uyum(paket, sha256=hashlib.sha256(dogru).hexdigest(), size=len(dogru)))
    assert rc == 0, bulgu
    yanlis = dogru.replace(b"DDS v2.6", b"DDS v2.5")  # banner hedefi SÖYLEMİYOR (main.c dizesi artırılmamış)
    ikili.write_bytes(yanlis)
    rc, bulgu, _ = _kos(paket, uyum=_uyum(paket, sha256=hashlib.sha256(yanlis).hexdigest(), size=len(yanlis)))
    assert rc == 1 and any("banner dizesi 'DDS v2.6' DEĞİL" in b for b in bulgu), bulgu
    rc, bulgu, _ = _kos(paket, uyum=_uyum(paket, sha256="b" * 64, size=1))
    assert rc == 1 and any("sha256 girdiyle AYNI değil" in b for b in bulgu) and any("boyut" in b for b in bulgu), bulgu


@pytest.mark.parametrize(
    "ek,ifade",
    [
        ({"sha256": "kisa"}, "64 hane"),
        ({"size": 0}, "pozitif tamsayı"),
        ({"url": "https://example.com/x.bin"}, "kaynak pininin dışında"),
        (
            {"url": "http://github.com/mert61-python/pemf-update/releases/download/firmware-uyum/x.bin"},
            "kaynak pininin dışında",
        ),
        (
            {"url": "https://github.com/mert61-python/pemf-update/releases/download/baska/x.bin"},
            "kaynak pininin dışında",
        ),
    ],
)
def test_OF1f_girdi_BICIMI_ve_kaynak_PINI(paket, ek, ifade):
    rc, bulgu, _ = _kos(paket, uyum=_uyum(paket, **ek))
    assert rc == 1 and any(ifade in b for b in bulgu), bulgu


def test_KRITIK_OF1f_deps_katmaninda_YAKICI_yoksa_durur(paket, tmp_path):
    _uyum(paket)
    rc, bulgu, _ = _kos(paket, deps=tmp_path / "yok.zip")
    assert rc == 1 and any("base-deps katmanı yok" in b for b in bulgu), bulgu
    bos = tmp_path / "bos.zip"
    with zipfile.ZipFile(bos, "w") as z:
        z.writestr("PEMF_Backend/x", b"x")
    rc, bulgu, _ = _kos(paket, deps=bos)
    assert rc == 1 and any("yakıcısını sabit listeyle taşımıyor" in b for b in bulgu), bulgu


def test_OF1f_uyum_OKUNAMAZ_ya_da_istemci_bozuksa_durur(paket):
    assert _kos(paket, uyum=paket / "yok.json")[0] == 1
    (paket / "b.json").write_text("{bozuk", encoding="utf-8")
    assert _kos(paket, uyum=paket / "b.json")[0] == 1
    (paket / "c.json").write_text("[1]", encoding="utf-8")
    rc, bulgu, _ = _kos(paket, uyum=paket / "c.json")
    assert rc == 1 and "JSON nesnesi değil" in bulgu[0]
    rc, bulgu, _ = _kos(paket, istemci="yok", uyum=DEPO_UYUM)
    assert rc == 1 and "ayrıştırılamadı" in bulgu[0]


def test_OF1f_komut_satiri_cikis_kodlari(paket, capsys, monkeypatch):
    _uyum(paket)
    assert kk.main(["--istemci", "1.9.56", "--paket-dizini", str(paket)]) == 0
    assert "GECTI" in capsys.readouterr().out
    _uyum(paket, kural_min="2.9")
    assert (
        kk.main(
            [
                "--istemci",
                "1.9.56",
                "--paket-dizini",
                str(paket),
                "--uyum",
                str(paket / "firmware_uyum.json"),
                "--deps",
                str(paket / "base-deps.zip"),
            ]
        )
        == 1
    )
    assert "!!! DUR" in capsys.readouterr().out
    assert kk.main([]) == 2
    assert kk.main(["--help"]) == 0

    class _Akis:
        def __init__(self, g):
            self.g = g

        def reconfigure(self, **_k):
            raise OSError("konsol yok")

        def write(self, x):
            return self.g.write(x)

        def flush(self):
            return self.g.flush()

    import runpy

    monkeypatch.setattr(sys, "stdout", _Akis(sys.stdout))
    monkeypatch.setattr(sys, "argv", ["kart_tutarlilik_kapisi.py", "--istemci", "1.9.56", "--paket-dizini", str(paket)])
    with pytest.raises(SystemExit) as ci:
        runpy.run_path(str(KOK / "tools" / "release" / "kart_tutarlilik_kapisi.py"), run_name="__main__")
    assert ci.value.code == 1


def test_KRITIK_OF1f_kapi_URUNUN_uyum_adresiyle_AYNI_pini_konusur():
    from servers import firmware_manager as fm

    assert fm.UYUM_URL == f"https://github.com/{kk.DEPO}/releases/download/{kk.ETIKET}/{kk.UYUM_ADI}"
    veri = json.loads(DEPO_UYUM.read_text(encoding="utf-8"))
    assert veri["firmware"]["stm32"]["url"].startswith(fm.UYUM_URL.rsplit("/", 1)[0] + "/"), (
        "depodaki girdi ürünün okuduğu varlıkla aynı yerde değil"
    )


def test_KRITIK_OF1f_yayin_betigi_KAPIYI_CT2_den_SONRA_manifestten_ONCE_kosar_ve_LISTEDE():
    betik = (KOK / "tools" / "release" / "katmanli_yayin_hazirla.ps1").read_text(encoding="utf-8-sig")
    i_ci = betik.index("yayin_ci_kapisi.ps1')")
    i_kart = betik.index("kart_tutarlilik_kapisi.py')")
    i_man = betik.index("tools\\release\\make_manifest.py')")
    assert i_ci < i_kart < i_man, "kart kapısı CT2 CI kapısından SONRA ve manifest yazılmadan ÖNCE koşmalı"
    assert "--istemci $kartSurum" in betik and "$ManifestArgs[$i] -eq '--version'" in betik, (
        "sürüm ManifestArgs'tan geçmiyor"
    )
    assert "throw \"Kart tutarlilik kapisi GECMEDI" in betik
    soz = json.loads((KOK / "tools" / "ci" / "ci_sozlesmesi.json").read_text(encoding="utf-8"))
    satir = next(s for s in soz["on_denetim"] if "kart" in s)
    assert "istem 64 OF1" in satir and "kart_tutarlilik_kapisi.py" in satir and "kurulmadı" not in satir, satir


def test_OF1f_yayin_betigi_DENETIM_KANCASI_kipinde_kart_kapisini_DAMGALAR():
    """Gerçek betik koşusu (denetim kancası — dar süit, manifest YAYINLANAMAZ): kart kapısı CI kapısı gibi damgalanıp atlanır."""
    import tempfile

    from test_katmanli_yayin_Y30_SUITI_once_kosar_4A_devir4 import _kos as katmanli_kos

    with tempfile.TemporaryDirectory(dir=str(Path(tempfile.gettempdir()))) as t:
        r, _manifest = katmanli_kos(Path(t), kirmizi=False)
    cikti = r.stdout + r.stderr
    assert r.returncode == 0 and "KART KAPISI ATLANDI (denetim kancasi)" in cikti, cikti[-1500:]


def test_KRITIK_OF1f_istemciye_uyan_BIRDEN_COK_kuralda_EN_YUKSEK_kart_alt_siniri(paket):
    """İki kural istemciye uyar (≥ 2.4 eski, ≥ 2.7 yeni) → gereken = 2.7; ikili 2.6 → DUR (en düşüğü almak kuralı sessizce gevşetirdi)."""
    p = _uyum(paket)
    veri = json.loads(p.read_text(encoding="utf-8"))
    veri["uyumluluk"] = [
        {"clientMin": "1.9.0", "clientMax": "", "firmwareMin": "2.4", "firmwareMax": ""},
        {"clientMin": "1.9.56", "clientMax": "", "firmwareMin": "2.7", "firmwareMax": ""},
        "bozuk-kural",
    ]
    p.write_text(json.dumps(veri), encoding="utf-8")
    rc, bulgu, _ = _kos(paket)
    assert rc == 1 and any("kart ≥ 2.7" in b for b in bulgu), bulgu
    rc, bulgu, bilgi = _kos(paket, istemci="1.9.55")  # yalnız eski kural uyar → ≥ 2.4 → geçer
    assert rc == 0 and any("kart ≥ 2.4" in b for b in bilgi), (bulgu, bilgi)


@pytest.mark.parametrize("cikis", [0, 1])
def test_KRITIK_OF1f_yayin_betigi_0c_BLOGU_kapi_DUSERSE_DURUR_surum_ve_dizin_GECER(tmp_path, cikis):
    r"""DAVRANIŞ: betiğin GERÇEK 0c bloğu (metinden kesilir) pwsh'ta koşar; `kart_tutarlilik_kapisi.py` yerine aynı dizinde KAYITÇI sahte
    (argv'yi yazar, `cikis` ile döner). 1 → betik `throw` ile DURUR; 0 → sürer. Argüman: `--istemci <ManifestArgs --version>` +
    `--paket-dizini <kök>\<--dir>` (göreli dizin köke bağlanır)."""
    import subprocess

    from test_yayin_oncesi_suit_Y30_D410 import _pwsh_gerekli

    pwsh = _pwsh_gerekli()
    betik = (KOK / "tools" / "release" / "katmanli_yayin_hazirla.ps1").read_text(encoding="utf-8-sig")
    # C0 (istem 91): 0c'den sonra 0d (paket yol tabanı) geldi → blok bir SONRAKİ adım başlığında biter (yalnız 0c).
    bas = betik.index("# --- 0c)")
    blok = betik[bas : betik.index("# --- ", bas + 1)]
    assert "kart_tutarlilik_kapisi.py" in blok and "paket_yol_tabani" not in blok
    (tmp_path / "kart_tutarlilik_kapisi.py").write_text(
        "import json, sys\nopen(sys.argv[0] + '.argv', 'w', encoding='utf-8').write(json.dumps(sys.argv[1:]))\n"
        f"sys.exit({cikis})\n",
        encoding="utf-8",
    )
    kok = tmp_path / "kok"
    kok.mkdir()
    surucu = (
        "$ErrorActionPreference = 'Stop'\n"
        f"$Python = '{sys.executable}'\n$kok = '{kok}'\n$kancaVar = $false\n"
        "$ManifestArgs = @('--dir', 'assets/release', '--version', '9.9.9', '--tag', 'client-app-v9.9.9')\n"
        + blok
        + "\nWrite-Host 'BLOK-SONRASI'\n"
    )
    (tmp_path / "blok.ps1").write_text(surucu, encoding="utf-8-sig")
    r = subprocess.run(
        [pwsh, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(tmp_path / "blok.ps1")],
        capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120,
    )  # fmt: skip
    argv = json.loads((tmp_path / "kart_tutarlilik_kapisi.py.argv").read_text(encoding="utf-8"))
    assert argv == ["--istemci", "9.9.9", "--paket-dizini", str(kok / "assets" / "release")], argv
    if cikis:
        assert (
            r.returncode != 0
            and "Kart tutarlilik kapisi GECMEDI" in (r.stdout + r.stderr)
            and "BLOK-SONRASI" not in r.stdout
        ), r.stdout[-800:] + r.stderr[-800:]
    else:
        assert r.returncode == 0 and "BLOK-SONRASI" in r.stdout, r.stdout[-800:] + r.stderr[-800:]
