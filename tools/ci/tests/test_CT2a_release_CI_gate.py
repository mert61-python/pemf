# -*- coding: utf-8 -*-
"""CT2 a (istem 66 · Y326 katman 1) — YAYIN CI KAPISI: uç commit'in GitHub CI'ında GEREKLİ işlerin hepsi yeşil değilse ya da biri
koşmadıysa yayın DURUR; liste TEK yerde (`tools/ci/ci_contract.json`, CT3 dal koruması da onu kullanır); gece kırmızısı UYARI.

Ölçüm (ağ YOK): `tools/ci/ci_state.py` değerlendirmesi sahte check-run kayıtlarıyla; `release_ci_gate.ps1` gerçek pwsh ile sahte JSON
dosyalarıyla; `publish_release.ps1` Y30 sarmalında (süit → CI kapısı → kimlik sırası) CI kırmızısında kimlik adımına GEÇMEZ.
Sözleşme ↔ iş akışları: her gerekli iş HER push'ta koşan (yol süzgeçsiz, iş düzeyi koşulsuz) bir işin GERÇEK adıdır.
"""

from __future__ import annotations

import importlib.util
import json
import re
import subprocess
import sys
from pathlib import Path

import pytest
import yaml

from pemf_testkit import kok
from pemf_testkit.shared.prerelease_suite_Y30_D410 import BETIKLER, _publish_golge, _pwsh_gerekli

KOK = kok()
W = KOK / ".github" / "workflows"
_spec = importlib.util.spec_from_file_location("ci_durum_ct2a", KOK / "tools" / "ci" / "ci_state.py")
cd = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(cd)
SOZ = cd.sozlesme_oku()


#: CH2 · S-CH1.1 (istem 99): gerekli backend işinin yeşili yalnız TAM kip koşusundan (eser `ci-kip-tam`) sayılır
ISARET = SOZ.get("tam_kip_isareti") or {}


def _tam_akis(ad: str) -> bool:
    """İşaret işiyle AYNI iş akışında mı (critical-path-tests: backend, sır taraması, launcher, firmware) — tam koşunun eserini taşır."""
    akis = {g["ad"]: g["is_akisi"] for g in SOZ["gerekli_isler"]}
    return akis.get(ad) is not None and akis.get(ad) == akis.get(ISARET.get("ad"))


def _hepsi_yesil(ek: list[dict] | None = None) -> list[dict]:
    kayit = [
        {"id": 100 + i, "name": g["ad"], "status": "completed", "conclusion": "success", "html_url": f"u{i}"}
        | ({"eserler": [ISARET["eser"], "pytest-junit-windows-latest"]} if _tam_akis(g["ad"]) else {})
        # GI3 · GB-C3: "hepsi yeşil" = yol süzgeçli işler de UÇTA yeşil koştu (koşmayanın son koşusu ayrıca sorulur)
        for i, g in enumerate(SOZ["gerekli_isler"] + SOZ["kosulluysa_gerekli"])
    ]
    return kayit + (ek or [])


GECE_YESIL = {"conclusion": "success", "html_url": "g", "created_at": "t"}


def test_KRITIK_hepsi_yesil_DURMAZ():
    dur, uyari, yesil = cd.degerlendir(SOZ, _hepsi_yesil(), GECE_YESIL)
    assert not dur and len(yesil) == len(SOZ["gerekli_isler"]) + len(SOZ["kosulluysa_gerekli"])


@pytest.mark.parametrize("bozuk", ["eksik", "suruyor", "kirmizi", "iptal"])
def test_KRITIK_gerekli_is_eksik_SURUYOR_kirmizi_ise_DURUR(bozuk):
    kayit = _hepsi_yesil()
    hedef = SOZ["gerekli_isler"][0]["ad"]
    if bozuk == "eksik":
        kayit = [k for k in kayit if k["name"] != hedef]
    else:
        k = next(k for k in kayit if k["name"] == hedef)
        k.update(
            {"suruyor": {"status": "in_progress", "conclusion": None}, "kirmizi": {"conclusion": "failure"}}.get(
                bozuk, {"conclusion": "cancelled"}
            )
        )
    dur, _, _ = cd.degerlendir(SOZ, kayit, GECE_YESIL)
    assert len(dur) == 1 and hedef in dur[0], dur


def test_yeniden_kosu_EN_SON_kayit_gecerli():
    hedef = SOZ["gerekli_isler"][0]["ad"]
    # CH2 · S-CH1.1: tam kip işaretli işin kaydı koşusunun eserini taşır (yeniden koşu da tam kip)
    tam = {"eserler": [ISARET["eser"]]} if _tam_akis(hedef) else {}
    kayit = _hepsi_yesil([{"id": 1, "name": hedef, "status": "completed", "conclusion": "failure", **tam}])
    assert not cd.degerlendir(SOZ, kayit, GECE_YESIL)[0], "eski kırmızı, sonraki yeşil yeniden koşuyu gölgeledi"
    kayit = _hepsi_yesil([{"id": 999, "name": hedef, "status": "completed", "conclusion": "failure", **tam}])
    assert cd.degerlendir(SOZ, kayit, GECE_YESIL)[0], "son koşu kırmızıyken yayın geçti"


def test_KRITIK_kosulluysa_gerekli_KOSMADIYSA_SON_KOSUSUNA_bakilir_KOSTUYSA_yesil_olmali():
    """GI3 · GB-C3: eskiden uçta koşmayan yol süzgeçli iş yalnız UYARI'ydı (önceki commit'in kırmızısı kör geçiyordu). Artık bilgisiz
    → DUR; daldaki son koşu yeşil + alan aynı → geçer. Ayrıntı: tools/ci/tests/test_GI3_GBC3_release_CI_gate_path_filtered_job_not_ok.py"""
    ad = SOZ["kosulluysa_gerekli"][0]["ad"]
    eksik = [k for k in _hepsi_yesil() if k["name"] != ad]
    assert any(ad in d for d in cd.degerlendir(SOZ, eksik, GECE_YESIL)[0])
    son = {ad: {"conclusion": "success", "html_url": "r", "head_sha": "e" * 40, "alan_degisti": False}}
    assert not cd.degerlendir(SOZ, eksik, GECE_YESIL, son)[0]
    kirmizi = _hepsi_yesil([{"id": 5000, "name": ad, "status": "completed", "conclusion": "failure", "html_url": "x"}])
    assert any(ad in d for d in cd.degerlendir(SOZ, kirmizi, GECE_YESIL)[0])


def test_KRITIK_gece_kirmizisi_UYARI_yayini_DURDURMAZ():
    dur, uyari, _ = cd.degerlendir(SOZ, _hepsi_yesil(), {"conclusion": "failure", "html_url": "g", "created_at": "t"})
    assert not dur and any("GECE" in u for u in uyari)
    dur, uyari, _ = cd.degerlendir(SOZ, _hepsi_yesil(), None)
    assert not dur and any("gece" in u for u in uyari)


def test_CRITICAL_workflow_that_never_ran_is_not_reported_as_failed(monkeypatch):
    """Hiç koşu yokken `gh --jq` alanları null bir nesne basar; "KIRMIZI (None, None)" uyarısı çıkıyordu."""
    monkeypatch.setattr(cd, "_gh", lambda a: '{"conclusion":null,"created_at":null,"head_sha":null,"html_url":null}\n')
    gece = cd.gece_son_kosu("o/r", "nightly.yml")
    assert gece is None and cd.is_akisi_son_kosu("o/r", "frontend.yml", "dal") is None
    dur, uyari, _ = cd.degerlendir(SOZ, _hepsi_yesil(), gece)
    assert not dur and len(uyari) == 1 and "henüz hiç koşmadı" in uyari[0] and "has never run" in uyari[0]
    monkeypatch.setattr(cd, "_gh", lambda a: "\n")
    assert cd.gece_son_kosu("o/r", "nightly.yml") is None


def _json(tmp_path: Path, ad: str, veri) -> Path:
    p = tmp_path / ad
    p.write_text(json.dumps(veri) if not isinstance(veri, str) else veri, encoding="utf-8")
    return p


def test_KRITIK_main_sahte_durumla_cikis_kodlari(tmp_path, capsys):
    gece = _json(tmp_path, "g.json", GECE_YESIL)
    yesil = _json(tmp_path, "y.json", "\n".join(json.dumps(k) for k in _hepsi_yesil()))
    assert cd.main(["--sha", "a" * 40, "--checks-json", str(yesil), "--gece-json", str(gece)]) == 0
    kirmizi = _hepsi_yesil()
    kirmizi[1]["conclusion"] = "failure"
    k = _json(tmp_path, "k.json", kirmizi)
    assert cd.main(["--sha", "a" * 40, "--checks-json", str(k), "--gece-json", str(gece)]) == 1
    assert "YAYIN DURDU" in capsys.readouterr().out
    assert (
        cd.main(
            ["--sha", "a" * 40, "--checks-json", str(_json(tmp_path, "b.json", "{bozuk")), "--gece-json", str(gece)]
        )
        == 2
    )


def test_KRITIK_gh_YOKSA_fail_closed(monkeypatch, capsys):
    monkeypatch.setattr(cd.shutil, "which", lambda ad: None)
    assert cd.main(["--sha", "b" * 40]) == 2
    assert "OKUNAMADI" in capsys.readouterr().out


def test_gh_sorgusu_check_runs_ve_gece_dosyasi(monkeypatch):
    cagri = []

    def sahte(args, **k):
        cagri.append(args)
        cikti = json.dumps(_hepsi_yesil()[0]) if "check-runs" in " ".join(args) else json.dumps(GECE_YESIL)
        return subprocess.CompletedProcess(args, 0, cikti + "\n", "")

    monkeypatch.setattr(cd.shutil, "which", lambda ad: "gh")
    monkeypatch.setattr(cd.subprocess, "run", sahte)
    assert cd.check_runlari_getir("o/r", "c" * 40)[0]["name"] == SOZ["gerekli_isler"][0]["ad"]
    assert cd.gece_son_kosu("o/r", "nightly.yml")["conclusion"] == "success"
    assert "repos/o/r/commits/" + "c" * 40 + "/check-runs?per_page=100" in cagri[0]
    assert "repos/o/r/actions/workflows/nightly.yml/runs?per_page=1&status=completed" in cagri[1]
    monkeypatch.setattr(cd.subprocess, "run", lambda a, **k: subprocess.CompletedProcess(a, 1, "", "HTTP 401"))
    with pytest.raises(RuntimeError, match="401"):
        cd.check_runlari_getir("o/r", "c" * 40)


# ── sözleşme ↔ iş akışları ───────────────────────────────────────────────────


def _akislar() -> dict[str, tuple[str, dict]]:
    sonuc = {}
    for p in sorted(W.glob("*.yml")):
        d = yaml.safe_load(p.read_text(encoding="utf-8"))
        sonuc[d["name"]] = (p.name, d)
    return sonuc


def _is_adlari(is_id: str, is_: dict) -> list[str]:
    ad = str(is_.get("name") or is_id)
    if "${{ matrix.os }}" in ad:
        return [ad.replace("${{ matrix.os }}", os_) for os_ in is_["strategy"]["matrix"]["os"]]
    return [ad]


def test_KRITIK_her_GEREKLI_is_HER_pushta_kosan_gercek_is():
    akis = _akislar()
    for g in SOZ["gerekli_isler"]:
        assert g["is_akisi"] in akis, f"sözleşmedeki iş akışı yok: {g}"
        dosya, d = akis[g["is_akisi"]]
        tetik = d.get("on", d.get(True))
        assert "push" in tetik and "production-hardening" in tetik["push"]["branches"], f"{dosya}: push'ta koşmuyor"
        assert "paths" not in tetik["push"], (
            f"{dosya}: yol süzgeçli iş GEREKLİ olamaz (koşmadığında durum yazmaz → dal kilitlenir)"
        )
        eslesen = [(i, j) for i, j in d["jobs"].items() if g["ad"] in _is_adlari(i, j)]
        assert len(eslesen) == 1, f"{dosya}: '{g['ad']}' adlı iş {len(eslesen)} (tam bir olmalı)"
        # CH2 (istem 99): parçalı backend'in birleştirme işi `needs` zincirinde → `if: always()` ŞART (kırmızı parçada atlanırsa durum
        # "skipped" olur ve dal korumasında BAŞARILI sayılır). İzin verilen TEK koşul `always()` — hiçbir durumda atlamaz.
        assert eslesen[0][1].get("if", "always()") == "always()", (
            f"{dosya}: gerekli iş '{g['ad']}' iş düzeyinde koşullu (atlanırsa durum yazmaz)"
        )


def test_KRITIK_kosulluysa_gerekli_isler_YOL_SUZGECLI_ve_gece_GEREKLI_DEGIL():
    akis = _akislar()
    for g in SOZ["kosulluysa_gerekli"]:
        dosya, d = akis[g["is_akisi"]]
        assert "paths" in d.get("on", d.get(True))["push"], f"{dosya}: yol süzgeci yok — gerekli listeye alınmalı"
        assert any(g["ad"] in _is_adlari(i, j) for i, j in d["jobs"].items()), g
    gece_dosya, gece = akis[SOZ["gece"]["is_akisi"]]
    assert gece_dosya == SOZ["gece"]["dosya"] and "schedule" in gece.get("on", gece.get(True))
    assert SOZ["gece"]["is_akisi"] not in {g["is_akisi"] for g in SOZ["gerekli_isler"]}
    assert "istem 64 OF1" in " ".join(SOZ["on_denetim"]), "64'ün ekleyeceği ön denetim satırı belgelenmemiş (Y322)"


# ── yayın betikleri ──────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "betik,sonraki",
    [
        ("publish_release.ps1", "| git credential fill"),
        ("layered_release_prep.ps1", r"(Join-Path $kok 'tools\release\make_manifest.py')"),
    ],
)
def test_KRITIK_yayin_betikleri_Y30_SONRA_CI_kapisi_kimlik_manifest_ONCE(betik, sonraki):
    t = (BETIKLER / betik).read_text(encoding="utf-8-sig")
    i_y30 = t.index("& (Join-Path $PSScriptRoot 'prerelease_suite.ps1')")
    i_ci, i_son = t.index("& (Join-Path $PSScriptRoot 'release_ci_gate.ps1')"), t.index(sonraki)
    assert i_y30 < i_ci < i_son, (betik, i_y30, i_ci, i_son)
    blok = t[i_ci : i_ci + 400]
    assert "if ($LASTEXITCODE -ne 0) { throw" in blok, f"{betik}: CI kapısı çıkış kodu yayını DURDURMUYOR"


def test_KRITIK_yayin_ci_kapisi_ASCII_ve_PS51_kurali():
    ham = (BETIKLER / "release_ci_gate.ps1").read_bytes()
    assert all(b < 128 for b in ham), "release_ci_gate.ps1 ASCII değil (PS 5.1 BOM'suz betiği ANSI okur)"


def _kapi_kos(tmp_path: Path, kayit: list[dict]) -> subprocess.CompletedProcess:
    pwsh = _pwsh_gerekli()
    c = _json(tmp_path, "c.json", kayit)
    g = _json(tmp_path, "g.json", GECE_YESIL)
    return subprocess.run(
        [pwsh, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(BETIKLER / "release_ci_gate.ps1"),
         "-Python", sys.executable, "-Sha", "d" * 40, "-ChecksJson", str(c), "-GeceJson", str(g)],
        capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120,
    )  # fmt: skip


def test_KRITIK_yayin_ci_kapisi_GERCEK_pwsh_kirmizida_1_yesilde_0(tmp_path):
    kirmizi = _hepsi_yesil()
    kirmizi[2]["conclusion"] = "failure"
    (tmp_path / "k").mkdir()
    r = _kapi_kos(tmp_path / "k", kirmizi)
    assert r.returncode == 1 and kirmizi[2]["name"] in r.stdout, r.stdout + r.stderr
    (tmp_path / "y").mkdir()
    r = _kapi_kos(tmp_path / "y", _hepsi_yesil())
    assert r.returncode == 0 and "CI kapısı: tamam" in r.stdout, r.stdout + r.stderr


def test_KRITIK_publish_CI_KIRMIZIYKEN_kimlik_ve_aga_DOKUNMADAN_durur(tmp_path):
    rc, kayit, cikti = _publish_golge(tmp_path, suit_rc=0, ci_rc=1)
    assert kayit == ["SUIT", "CI"], f"CI kırmızıyken publish ilerledi ya da sıra bozuk: {kayit}\n{cikti[-800:]}"
    assert rc == 9 and "CT2 a" in cikti and "PUBLISH-BITTI" not in cikti, f"rc={rc}\n{cikti[-800:]}"


def test_KARSIT_publish_CI_YESILKEN_kimlik_adimina_gecer(tmp_path):
    rc, kayit, cikti = _publish_golge(tmp_path, suit_rc=0, ci_rc=0)
    assert kayit[:2] == ["SUIT", "CI"] and any(s.startswith("GIT credential") for s in kayit[2:]), (
        f"{kayit}\n{cikti[-800:]}"
    )


def test_sozlesme_bicimi():
    assert re.fullmatch(r"\d+\.\d+\.\d+", SOZ["urun_python"])
    adlar = [g["ad"] for g in SOZ["gerekli_isler"]]
    assert len(adlar) == len(set(adlar)) >= 5


# ── CH2 · S-CH1.1 (istem 99 · Y438): hızlı / HEDEFLİ yeşil tam süitin yerine GEÇMEZ ───────────────────────────────────────────────


def _backend(kimlik: int, sonuc: str, kip: str) -> dict:
    return {
        "id": kimlik, "name": ISARET["ad"], "status": "completed", "conclusion": sonuc,
        "html_url": f"h{kimlik}", "eserler": [f"ci-kip-{kip}", "pytest-junit-windows-latest"],
    }  # fmt: skip


def _isaretsiz(kayit: list[dict]) -> list[dict]:
    return [k for k in kayit if k["name"] != ISARET["ad"]]


def test_KRITIK_tam_kip_isareti_SOZLESMEDE_gerekli_backend_isinde():
    assert ISARET.get("ad") == "backend (windows-latest)" and ISARET.get("eser") == "ci-kip-tam", ISARET
    assert ISARET["ad"] in {g["ad"] for g in SOZ["gerekli_isler"]}
    birlestirme = yaml.safe_load((W / "tests.yml").read_text(encoding="utf-8"))["jobs"]["backend"]
    eser = [a for a in birlestirme["steps"] if str((a.get("with") or {}).get("name", "")).startswith("ci-kip-")]
    assert len(eser) == 1 and eser[0]["if"] == "always()", "kip işareti eseri kırmızıda da yüklenmeli"
    assert eser[0]["with"]["name"] == "ci-kip-${{ env.CI_KIP || 'bilinmiyor' }}"
    assert int(eser[0]["with"]["retention-days"]) >= 90, "işaret, yayın kapısı okuyana dek yaşamalı"
    assert birlestirme["env"]["CI_KIP"] == "${{ needs.backend-parca.outputs.kip }}"


@pytest.mark.parametrize("kip", ["hizli", "hedefli", "bilinmiyor"])
def test_KRITIK_yalniz_HIZLI_ya_da_HEDEFLI_yesil_varken_DURUR(kip):
    dur, _, yesil = cd.degerlendir(SOZ, _isaretsiz(_hepsi_yesil()) + [_backend(900, "success", kip)], GECE_YESIL)
    assert any("TAM KİPTE KOŞMADI" in d and ISARET["ad"] in d for d in dur), dur
    assert ISARET["ad"] not in yesil


def test_KRITIK_eser_bilgisi_YOKSA_fail_closed_DURUR():
    kayit = _isaretsiz(_hepsi_yesil()) + [
        {"id": 901, "name": ISARET["ad"], "status": "completed", "conclusion": "success", "html_url": "h"}
    ]
    assert any(ISARET["ad"] in d for d in cd.degerlendir(SOZ, kayit, GECE_YESIL)[0])


@pytest.mark.parametrize(
    ("kayitlar", "durmali"),
    [
        ([("success", "tam", 200), ("failure", "hedefli", 300)], False),  # tam yeşil, sonra hedefli kırmızı → geçer
        ([("failure", "tam", 200), ("success", "hedefli", 300)], True),  # tam kırmızı, hedefli yeşil onu ÖRTMEZ
        ([("success", "tam", 200), ("failure", "tam", 300)], True),  # en son TAM koşu belirleyici
        ([("failure", "tam", 200), ("success", "tam", 300)], False),  # tam yeniden koşu yeşil
        ([("success", "hizli", 200), ("success", "tam", 150)], False),  # kimlik sırası: tek tam koşu yeşil
    ],
)
def test_KRITIK_en_son_TAM_koşu_belirleyici_hizli_hedefli_sayilmaz(kayitlar, durmali):
    kayit = _isaretsiz(_hepsi_yesil()) + [_backend(i, s, k) for s, k, i in kayitlar]
    dur = cd.degerlendir(SOZ, kayit, GECE_YESIL)[0]
    assert bool(dur) is durmali, (kayitlar, dur)


def test_KRITIK_eserler_KOSUDAN_okunur_kosu_basina_bir_sorgu(monkeypatch):
    cagri = []

    def sahte(args, **k):
        cagri.append(" ".join(args))
        return subprocess.CompletedProcess(args, 0, "ci-kip-tam\npytest-junit-windows-latest\n", "")

    monkeypatch.setattr(cd.shutil, "which", lambda ad: "gh")
    monkeypatch.setattr(cd.subprocess, "run", sahte)
    u = "https://github.com/o/r/actions/runs/{}/job/{}"
    kayit = [
        {"id": 1, "name": ISARET["ad"], "details_url": u.format(777, 1), "html_url": "x"},
        {"id": 2, "name": ISARET["ad"], "details_url": u.format(777, 2), "html_url": "x"},
        {"id": 3, "name": ISARET["ad"], "details_url": "https://example.invalid/baska", "html_url": "y"},
        {"id": 4, "name": "ruff", "details_url": u.format(888, 4)},
    ]
    sonuc = cd.eserleri_ekle(SOZ, "o/r", kayit)
    assert sonuc[0]["eserler"] == sonuc[1]["eserler"] == ["ci-kip-tam", "pytest-junit-windows-latest"]
    assert sonuc[2]["eserler"] == [] and "eserler" not in sonuc[3], "koşu kimliği yoksa eser YOK (fail-closed)"
    assert cagri == ["gh api --paginate repos/o/r/actions/runs/777/artifacts?per_page=100 --jq .artifacts[].name"], (
        cagri
    )
    assert cd.kosu_kimligi({"details_url": "https://github.com/o/r/actions/runs/123"}) == "123"


#: CH2 (ölçüldü: hedefli koşu 47583352343 @ f7dfbcb0) — hızlı / hedefli kipte launcher / firmware alanı değişmediyse ağır adımlarını
#: ATLAYIP yeşil biter; `ci_state` o yeşili ✓ saydı. Eser koşu başınadır → işaret işinin İŞ AKIŞINDAKİ bütün gerekli işler tam koşudan.
AYNI_AKIS = [
    g["ad"]
    for g in SOZ["gerekli_isler"]
    if g["is_akisi"] == next(x["is_akisi"] for x in SOZ["gerekli_isler"] if x["ad"] == ISARET["ad"])
]


def test_KRITIK_tam_kip_suzgeci_ISARET_isinin_akisindaki_TUM_gerekli_islere():
    assert set(AYNI_AKIS) == {"backend (windows-latest)", "sır taraması (gitleaks)", "launcher (cargo)",
                              "firmware (STM32 + bilgisayar)"}, AYNI_AKIS  # fmt: skip
    assert cd.tam_kip_isleri(SOZ) == set(AYNI_AKIS)
    assert cd.tam_kip_isleri({**SOZ, "tam_kip_isareti": {}}) == set()
    # işaretsiz sözleşme (CH2 öncesi biçim): süzgeç yok, eser istenmez — eski davranış
    isaretsiz = {k: v for k, v in SOZ.items() if k != "tam_kip_isareti"}
    kayit = [{k: v for k, v in x.items() if k != "eserler"} for x in _hepsi_yesil()]
    assert cd.tam_kip_suz(isaretsiz, kayit) == (kayit, {})
    assert not cd.degerlendir(isaretsiz, kayit, GECE_YESIL)[0]


@pytest.mark.parametrize("ad", ["launcher (cargo)", "firmware (STM32 + bilgisayar)", "sır taraması (gitleaks)"])
def test_KRITIK_tam_kosuda_KIRMIZI_is_sonraki_HEDEFLI_yesille_ORTULMEZ(ad):
    """Tam koşuda kırmızı launcher; sonra hedefli koşu (alan değişmedi → cargo ATLANDI) yeşil → yayın DURUR."""
    kayit = _hepsi_yesil()
    next(k for k in kayit if k["name"] == ad)["conclusion"] = "failure"
    hedefli = {"id": 9000, "name": ad, "status": "completed", "conclusion": "success", "html_url": "hd",
               "eserler": ["ci-kip-hedefli"]}  # fmt: skip
    dur, _, yesil = cd.degerlendir(SOZ, [*kayit, hedefli], GECE_YESIL)
    assert any("YEŞİL DEĞİL" in d and ad in d for d in dur), dur
    assert ad not in yesil


def test_KRITIK_yalniz_HEDEFLI_launcher_yesili_TAM_KIPTE_KOSMADI_der():
    kayit = [k for k in _hepsi_yesil() if k["name"] != "launcher (cargo)"]
    hedefli = {
        "id": 9001,
        "name": "launcher (cargo)",
        "status": "completed",
        "conclusion": "success",
        "eserler": ["ci-kip-hedefli"],
    }
    dur = cd.degerlendir(SOZ, [*kayit, hedefli], GECE_YESIL)[0]
    assert any("TAM KİPTE KOŞMADI" in d and "launcher (cargo)" in d for d in dur), dur


def test_KARSIT_baska_akistaki_gerekli_is_ESER_istemez():
    """lint / security-audit işleri kip işareti taşımaz (eser yalnız critical-path-tests koşusunda) — süzgeç onlara uygulanmaz."""
    kayit = _hepsi_yesil()
    disari = [k for k in kayit if k["name"] not in AYNI_AKIS]
    assert disari and all("eserler" not in k for k in disari)
    assert not cd.degerlendir(SOZ, kayit, GECE_YESIL)[0]


def test_KRITIK_eserler_AYNI_AKISTAKI_her_is_icin_okunur(monkeypatch):
    monkeypatch.setattr(cd.shutil, "which", lambda ad: "gh")
    monkeypatch.setattr(cd.subprocess, "run", lambda a, **k: subprocess.CompletedProcess(a, 0, "ci-kip-hedefli\n", ""))
    u = "https://github.com/o/r/actions/runs/{}/job/{}"
    kayit = [{"id": i, "name": ad, "details_url": u.format(40 + i, i)} for i, ad in enumerate([*AYNI_AKIS, "ruff"])]
    sonuc = cd.eserleri_ekle(SOZ, "o/r", kayit)
    assert all(k["eserler"] == ["ci-kip-hedefli"] for k in sonuc[:-1]) and "eserler" not in sonuc[-1], sonuc


def test_KRITIK_check_run_sorgusu_details_url_TASIR(monkeypatch):
    cagri = []
    monkeypatch.setattr(cd.shutil, "which", lambda ad: "gh")
    monkeypatch.setattr(
        cd.subprocess, "run", lambda a, **k: cagri.append(a) or subprocess.CompletedProcess(a, 0, "", "")
    )
    cd.check_runlari_getir("o/r", "e" * 40)
    assert "details_url" in cagri[0][-1], "koşu kimliği details_url'den okunur — sorgu onu getirmeli"
