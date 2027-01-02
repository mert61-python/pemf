# -*- coding: utf-8 -*-
"""Y877 — yayın kapısı ADAY UCUN GitHub'daki yeşil TAM koşusunu sorar (`tools/ci/ci_state.py` → `aday_sor`).

Eskiden manifest, yerelde koşan ~1 saatlik tam süitin bıraktığı damgayı isterdi; aynı testler GitHub'da zaten koşuyordu. Kapı gevşemedi,
kaynağı değişti. Aday uç = HEAD ya da farkı YALNIZ yayın kimliği (`ci_contract.json` → `yayin_kimligi`) olan atası: paketler
derlendikten sonra atılan manifest + CHANGELOG commit'i yeni bir tam koşu istemez, ürün koduna değen her commit ister.

Ölçüm: gerçek git (geçici depo) + sahte GitHub (`pemf_testkit.shared.fake_github`); ağ YOK. Her DURUR kolu ayrı test; mutant listesi
`DENETIM/ZINCIR/s246/p/mut`.
"""

from __future__ import annotations

import importlib.util
import json
import shutil
import subprocess
from pathlib import Path

import pytest

from pemf_testkit import kok
from pemf_testkit.shared.fake_github import kosu, sahte_gh

KOK = kok()
BETIK = KOK / "tools" / "ci" / "ci_state.py"
MANIFEST = "assets/release/manifest.json"
CHANGELOG = "docs/CHANGELOG.md"
URUN = "backend/urun.py"
SITE = "site (lint + tsc + vitest + build)"
BACKEND = "backend (windows-latest)"

spec = importlib.util.spec_from_file_location("ci_state_y877", BETIK)
cd = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cd)
SOZ = cd.sozlesme_oku()


class Depo:
    """Geçici git deposu + o depoya bakan sahte GitHub."""

    def __init__(self, yol: Path):
        self.yol = yol
        self.tablo: dict = {"uclar": {}, "eserler": {}, "son": {}}

    def bas(self) -> str:
        """HEAD'in sha'sı; alt süreç açmadan (bu dosyada yüzlerce kez sorulur)."""
        # sağlam: kaynak-metni — geçici deponun git kaydı, ürün kodu değil
        ref = (self.yol / ".git" / "HEAD").read_text(encoding="utf-8").strip().removeprefix("ref: ")
        return (self.yol / ".git" / ref).read_text(encoding="utf-8").strip()

    def git(self, *a: str) -> str:
        kimlik = ["-c", "user.name=y877", "-c", "user.email=y877@ornek.invalid", "-c", "commit.gpgsign=false"]
        r = subprocess.run(
            ["git", "-C", str(self.yol), *kimlik, "-c", "core.hooksPath=", "-c", "core.autocrlf=false", *a],
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=60,
        )
        assert r.returncode == 0, f"git {a}: {r.stderr[-400:]}"
        return r.stdout.strip()

    def commit(self, dosyalar: dict[str, str]) -> str:
        for ad, metin in dosyalar.items():
            (self.yol / ad).parent.mkdir(parents=True, exist_ok=True)
            (self.yol / ad).write_text(metin, encoding="utf-8", newline="\n")
        self.git("add", "-A")
        self.git("commit", "-q", "-m", "c")
        return self.bas()

    def kostu(self, sha: str, no: int = 1, **k) -> None:
        kayit, eser = kosu(SOZ, no, **k)
        self.tablo["uclar"].setdefault(sha, []).extend(kayit)
        self.tablo["eserler"].update(eser)

    def sor(self, dal: str | None = "feature/aday"):
        return cd.aday_sor(SOZ, dal=dal, kok=self.yol)


def _git_ortamini_ayir(mp: pytest.MonkeyPatch) -> None:
    """pre-commit kancası altında miras kalan GIT_DIR geçici depo yerine GERÇEK depoya götürürdü."""
    for ad in ("GIT_DIR", "GIT_INDEX_FILE", "GIT_WORK_TREE", "GIT_PREFIX"):
        mp.delenv(ad, raising=False)


@pytest.fixture(scope="module")
def kalip(tmp_path_factory) -> Path:
    """Tek commit'li depo bir kez kurulur, her test kopyasını alır (git'i her testte baştan kurmak süreyi ikiye katlıyordu)."""
    if shutil.which("git") is None:
        pytest.fail("git yok: yayın kapısı ölçülemez")
    d = Depo(tmp_path_factory.mktemp("kalip") / "d")
    d.yol.mkdir()
    with pytest.MonkeyPatch.context() as mp:
        _git_ortamini_ayir(mp)
        d.git("init", "-q")
        d.commit({URUN: "a = 1\n", MANIFEST: "{}\n", CHANGELOG: "# sürümler\n", ".gitignore": "*.zip\n"})
    return d.yol


@pytest.fixture
def depo(tmp_path, monkeypatch, kalip):
    _git_ortamini_ayir(monkeypatch)
    shutil.copytree(kalip, tmp_path / "d")
    d = Depo(tmp_path / "d")
    monkeypatch.setattr(cd, "_gh", sahte_gh(cd, d.tablo))
    return d


# ── geçen yollar ────────────────────────────────────────────────────────────


def test_HEAD_tam_kosuda_yesilse_GECER(depo):
    depo.kostu(depo.bas())
    k = depo.sor()
    assert (k.cikis, k.uc, k.dur) == (0, depo.bas(), []) and len(k.yesil) == 9, k


@pytest.mark.parametrize("itildi", [False, True], ids=["itilmemis", "itilmis_kosusuz"])
def test_yalniz_yayin_kimligi_commitleri_atasinin_yesilini_kullanir(depo, itildi):
    aday = depo.bas()
    depo.kostu(aday)
    for i in range(3):
        sha = depo.commit({MANIFEST: f'{{"v": {i}}}\n', CHANGELOG: f"# sürümler\nbuildId {i}\n"})
        if itildi:
            depo.tablo["uclar"][sha] = []
    k = depo.sor()
    assert (k.cikis, k.uc) == (0, aday), k.dur


def test_yakin_uctaki_yesil_site_kosusu_atada_eksik_sayilmaz(depo):
    """CHANGELOG'u değiştiren commit itilince yalnız site-ci koşar; atadaki tam koşuda site işi yoksa (yol süzgeci) yakın uçtaki yeşil sayılır."""
    aday = depo.bas()
    depo.kostu(aday, yalniz=[g["ad"] for g in SOZ["gerekli_isler"]] + ["frontend (lint + tsc + jest)"])
    sha = depo.commit({CHANGELOG: "# yeni\n"})
    assert depo.sor().cikis == 1  # karşıt: site hiçbir yerde koşmadı
    depo.kostu(sha, no=2, tam=False, yalniz=[SITE])
    k = depo.sor()
    assert (k.cikis, k.uc) == (0, aday), k.dur


def test_izlenmeyen_ama_yok_sayilan_paket_agaci_kirletmez(depo):
    depo.kostu(depo.bas())
    (depo.yol / "assets" / "release" / "base-app.zip").write_bytes(b"paket")
    assert depo.sor().cikis == 0


# ── DURUR kolları ───────────────────────────────────────────────────────────


@pytest.mark.parametrize("degisen", [URUN, CHANGELOG, "yeni.py"], ids=["izlenen", "kimlik_dosyasi", "izlenmeyen"])
def test_KRITIK_agac_KIRLIYSE_durur_ve_GitHuba_sorulmaz(depo, degisen):
    depo.kostu(depo.bas())
    (depo.yol / degisen).write_text("degisti\n", encoding="utf-8")
    k = depo.sor()
    assert k.cikis == 1 and "KİRLİ" in k.dur[0] and degisen in k.dur[0] and "commit'leyip itin" in k.dur[0], k
    assert "sorulan" not in depo.tablo


def test_KRITIK_urun_koduna_degen_commit_atasinin_yesilini_KULLANAMAZ(depo):
    depo.kostu(depo.bas())
    sha = depo.commit({URUN: "a = 2\n", MANIFEST: '{"v": 2}\n'})
    k = depo.sor()
    assert k.cikis == 1 and k.uc == sha and any("KOŞMADI" in s or "koşmadı" in s for s in k.dur), k


def test_KRITIK_arada_degisip_GERI_ALINAN_kod_zinciri_keser(depo):
    """Uçtaki içerik atayla aynı olsa da aradaki commit yayın kimliği değildir: daha eski yeşile atlanmaz."""
    depo.kostu(depo.bas())
    depo.commit({URUN: "a = 2\n"})
    geri = depo.commit({URUN: "a = 1\n"})
    depo.commit({MANIFEST: '{"v": 2}\n'})
    k = depo.sor()
    assert k.cikis == 1, f"geri alınan kodun ötesindeki eski yeşil kullanıldı: {k.uc}"
    assert cd.aday_uclar(depo.yol, SOZ["yayin_kimligi"]["yollar"])[-1] == geri


def test_KRITIK_dosya_TASIMA_kimlik_dosyasi_gibi_gorunemez(depo):
    depo.kostu(depo.bas())
    (depo.yol / URUN).replace(depo.yol / CHANGELOG)
    depo.commit({})
    assert depo.sor().cikis == 1


@pytest.mark.parametrize(
    "durum, kelime",
    [
        ({"conclusion": "failure"}, "YEŞİL DEĞİL"),
        ({"conclusion": "cancelled"}, "YEŞİL DEĞİL"),
        ({"status": "in_progress", "conclusion": None}, "SÜRÜYOR"),
    ],
    ids=["kirmizi", "iptal", "suruyor"],
)
@pytest.mark.parametrize("yer", ["head", "yakin_uc"])
@pytest.mark.parametrize("tam", [True, False], ids=["tam", "hizli"])
def test_KRITIK_kirmizi_ya_da_SUREN_is_durdurur(depo, durum, kelime, yer, tam):
    """Yakın uçtaki kırmızı / süren iş (hızlı koşuda bile) daha eski ucun yeşiliyle örtülmez."""
    if yer == "yakin_uc":
        depo.kostu(depo.bas())
        depo.commit({MANIFEST: '{"v": 2}\n'})
    depo.kostu(depo.bas(), no=2, tam=tam, isler={BACKEND: durum})
    k = depo.sor()
    assert k.cikis == 1 and k.uc == depo.bas(), k
    assert any(kelime in s and BACKEND in s for s in k.dur), k.dur


PARCALAR = ["backend toplama", *(f"backend parça {i}/6" for i in range(1, 7))]


def _parcali(depo, sha: str, no: int, backend: dict | None = None, **durum: dict) -> None:
    """İtmenin başlattığı hızlı koşu: `backend (windows-latest)` işi ancak parçalar bitince DOĞAR (`backend` verilmemişse daha doğmamıştır)."""
    adlar = [g["ad"] for g in SOZ["gerekli_isler"] if g["ad"] != BACKEND or backend is not None]
    depo.kostu(sha, no=no, tam=False, yalniz=adlar, isler={BACKEND: backend or {}})
    url = f"https://github.com/o/r/actions/runs/{no}/job/1"
    biten = {"status": "completed", "conclusion": "success", "html_url": url}
    for i, ad in enumerate(PARCALAR):
        depo.tablo["uclar"][sha].append({"id": no * 100 + 20 + i, "name": ad} | biten | durum.get(f"p{i}", {}))


SURUYOR = {"status": "in_progress", "conclusion": None}


@pytest.mark.parametrize(
    "durum, kelime",
    [
        ({"p3": SURUYOR}, "SÜRÜYOR"),
        ({"p0": {"status": "queued", "conclusion": None}}, "SÜRÜYOR"),
        ({"p2": {"conclusion": "failure"}}, "YEŞİL DEĞİL"),
        ({"p2": {"conclusion": "cancelled"}, "p3": SURUYOR}, "YEŞİL DEĞİL"),
        ({}, "SÜRÜYOR"),  # parçalar bitti, sonucu veren iş henüz doğmadı
    ],
    ids=["parca_suruyor", "toplama_sirada", "parca_kirmizi", "iptal_ve_suren", "hepsi_bitti"],
)
def test_KRITIK_backend_isi_DOGMADAN_once_parcalari_sayilir(depo, durum, kelime):
    """Yayın kimliği commit'i itildi, hızlı koşusu sürüyor: atasının yeşiline o koşu bitmeden geçilmez."""
    aday = depo.bas()
    depo.kostu(aday)
    yakin = depo.commit({MANIFEST: '{"v": 2}\n'})
    _parcali(depo, yakin, 2, **durum)
    k = depo.sor()
    assert k.cikis == 1 and k.uc == yakin and any(kelime in s and BACKEND in s for s in k.dur), k
    # karşıt: iş doğup yeşil bitince atanın tam koşusu geçerlidir
    depo.tablo["uclar"][yakin] = []
    _parcali(depo, yakin, 3, backend={})
    k = depo.sor()
    assert (k.cikis, k.uc) == (0, aday), k.dur


def test_eski_kosunun_bitmemis_parcalari_YENI_yesil_kosuyu_durdurmaz(depo):
    """Yeniden itilince iptal edilen koşunun parçaları kayıtta kalır; karar en yeni koşunundur."""
    sha = depo.bas()
    _parcali(depo, sha, 2, p1={"conclusion": "cancelled"})
    depo.kostu(sha, no=3)
    assert depo.sor().cikis == 0


@pytest.mark.parametrize("sonra", [{"conclusion": "failure"}, SURUYOR], ids=["kirmizi", "suruyor"])
def test_KRITIK_tam_kosu_yesilken_SONRAKI_hizli_kosu_kirmiziysa_durur(depo, sonra):
    depo.kostu(depo.bas())
    assert depo.sor().cikis == 0
    depo.kostu(depo.bas(), no=2, tam=False, isler={BACKEND: sonra})
    k = depo.sor()
    assert k.cikis == 1 and any(BACKEND in s for s in k.dur), k


def test_KRITIK_sozlesmedeki_parca_adlari_is_akisindakilerle_AYNI():
    # sağlam: kaynak-metni — iş adı GitHub'daki kaydın adıdır; akışta değişip sözleşmede kalırsa kapı parçaları görmez
    akis = (KOK / ".github" / "workflows" / "tests.yml").read_text(encoding="utf-8")
    parcalar = next(g["parcalar"] for g in SOZ["gerekli_isler"] if g["ad"] == BACKEND)
    assert parcalar == ["backend toplama", "backend parça "]
    assert "'backend toplama'" in akis and "format('backend parça {0}/{1}'" in akis


def test_KRITIK_yalniz_HIZLI_kosu_yesilse_durur(depo):
    depo.kostu(depo.bas(), tam=False)
    k = depo.sor()
    assert k.cikis == 1 and any("TAM" in s for s in k.dur), k


def test_KRITIK_yesil_BASKA_uctaysa_durur(depo):
    depo.git("checkout", "-q", "-b", "yan")
    depo.kostu(depo.commit({URUN: "yan = 1\n"}))
    depo.git("checkout", "-q", "-")
    depo.commit({URUN: "a = 3\n"})
    k = depo.sor()
    assert k.cikis == 1 and k.uc == depo.bas(), k


def test_KRITIK_hicbir_uc_itilmediyse_durur_ve_ne_yapilacagini_soyler(depo):
    k = depo.sor()
    assert k.cikis == 1 and k.uc == depo.bas() and all("push'lanıp" in s for s in k.dur[:7]), k.dur


@pytest.mark.parametrize(
    "hata", [RuntimeError("gh api düştü: ağ yok"), OSError("ağ"), subprocess.TimeoutExpired("gh", 120), KeyError("id")]
)
def test_KRITIK_yanit_YOKSA_durur(depo, monkeypatch, hata):
    depo.kostu(depo.bas())

    def patla(args):
        raise hata

    monkeypatch.setattr(cd, "_gh", patla)
    k = depo.sor()
    assert k.cikis == 2 and "OKUNAMADI" in k.dur[0] and "gh auth status" in k.dur[0], k


def test_KRITIK_yakin_ucun_yaniti_okunamazsa_atasinin_yesiline_GECILMEZ(depo, monkeypatch):
    """Yalnız «bu commit GitHub'da yok» yanıtı atayı sordurur; sunucu hatası yakın uçtaki kırmızıyı gizliyor olabilir."""
    depo.kostu(depo.bas())
    bas = depo.commit({MANIFEST: '{"v": 1}\n'})
    gh = cd._gh

    def kismen(args):
        if any(bas in a for a in args):
            raise RuntimeError("gh api düştü (çıkış 1): HTTP 502")
        return gh(args)

    monkeypatch.setattr(cd, "_gh", kismen)
    k = depo.sor()
    assert k.cikis == 2 and "502" in k.dur[0], k


def test_KRITIK_bozuk_JSON_yaniti_durur(depo, monkeypatch):
    monkeypatch.setattr(cd, "_gh", lambda args: "{bozuk")
    assert depo.sor().cikis == 2


def test_KRITIK_git_okunamazsa_durur(tmp_path, monkeypatch):
    monkeypatch.setenv("GIT_CEILING_DIRECTORIES", str(tmp_path))
    (tmp_path / "git-olmayan").mkdir()
    k = cd.aday_sor(SOZ, kok=tmp_path / "git-olmayan")
    assert k.cikis == 2 and "OKUNAMADI" in k.dur[0], k


def test_KRITIK_gh_yoksa_durur(depo, monkeypatch):
    monkeypatch.undo()
    monkeypatch.setattr(cd.shutil, "which", lambda ad: None)
    k = depo.sor()
    assert k.cikis == 2 and "gh auth login" in k.dur[0], k


def test_atalara_bakis_sinirlidir(depo, monkeypatch):
    assert cd.ADAY_TAVANI == 20
    monkeypatch.setattr(cd, "ADAY_TAVANI", 2)
    depo.kostu(depo.bas())
    for i in range(3):
        depo.commit({MANIFEST: f'{{"v": {i}}}\n'})
    assert len(cd.aday_uclar(depo.yol, SOZ["yayin_kimligi"]["yollar"])) == 3
    assert depo.sor().cikis == 1


# ── GitHub'ın itilmemiş commit yanıtı ───────────────────────────────────────


@pytest.mark.parametrize(
    "stderr, sinif",
    [
        ("gh: No commit found for SHA: abc (HTTP 422)", "GhCommitYok"),
        ("gh: Validation Failed (HTTP 422)", "RuntimeError"),
        ("gh: Not Found (HTTP 404)", "GhBulunamadi"),
        ("gh: Bad credentials (HTTP 401)", "RuntimeError"),
    ],
)
def test_yalniz_No_commit_found_itilmemis_sayilir(monkeypatch, stderr, sinif):
    monkeypatch.setattr(cd.shutil, "which", lambda ad: "gh")
    monkeypatch.setattr(cd.subprocess, "run", lambda *a, **k: subprocess.CompletedProcess(a, 1, "", stderr))
    with pytest.raises(RuntimeError) as e:
        cd._gh(["api", "repos/o/r"])
    assert type(e.value).__name__ == sinif


# ── tek liste + komut satırı ────────────────────────────────────────────────


def test_KRITIK_yayin_kimligi_listesi_tek_yerde_ve_yalniz_iki_dosya():
    """Liste büyürse ürün kodu GitHub görmeden yayına girebilir: genişletmek bilinçli bir karardır, bu testi de değiştirir."""
    assert SOZ["yayin_kimligi"]["yollar"] == [MANIFEST, CHANGELOG]
    for y in (MANIFEST, CHANGELOG):
        assert (KOK / y).is_file(), y
    assert MANIFEST not in BETIK.read_text(encoding="utf-8"), "liste ci_state.py'de yineleniyor"


def test_komut_satiri_argumansiz_ADAY_ucu_sorar(monkeypatch, capsys):
    sorulan = {}

    def sahte(sozlesme, depo, dal, kok=None):
        sorulan.update(depo=depo, dal=dal)
        return cd.Karar("a" * 40, [], ["gece kırmızı"], ["ruff"], 0)

    monkeypatch.setattr(cd, "aday_sor", sahte)
    assert cd.main(["--dal", "feature/yayin-9.9.9-aday"]) == 0
    assert sorulan == {"depo": SOZ["depo"], "dal": "feature/yayin-9.9.9-aday"}
    cikti = capsys.readouterr().out
    assert "aaaaaaaaaaaa" in cikti and "gece kırmızı" in cikti and "tamam" in cikti


@pytest.mark.parametrize("cikis, ileti", [(1, "YAYIN DURDU"), (2, "fail-closed")])
def test_KRITIK_komut_satiri_DURUR_cikis_kodunu_ve_nedeni_tasir(monkeypatch, capsys, cikis, ileti):
    monkeypatch.setattr(cd, "aday_sor", lambda *a, **k: cd.Karar(None, ["neden-x"], [], [], cikis))
    assert cd.main([]) == cikis
    cikti = capsys.readouterr().out
    assert ileti in cikti and "neden-x" in cikti and "HEAD" in cikti + "HEAD" * (cikis == 2)


def test_sha_verilince_yalniz_o_uc_sorulur(depo, monkeypatch, capsys):
    monkeypatch.setattr(cd, "aday_sor", lambda *a, **k: pytest.fail("--sha aday uç aramamalı"))
    sha = depo.bas()
    depo.kostu(sha)
    assert cd.main(["--sha", sha, "--dal", "x"]) == 0
    assert json.dumps(depo.tablo["sorulan"]).count(sha) == 1, capsys.readouterr().out
