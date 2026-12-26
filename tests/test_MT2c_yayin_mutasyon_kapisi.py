# -*- coding: utf-8 -*-
"""MT2 c (istem 67 · Y326) — YAYIN MUTASYON KAPISI: güvenlik modüllerinin (ACİL DURDUR · güvenlik sınırları · sürüm uyumu · AI Pro
durdurma) mutasyon skoru `tests/mutasyon_tabani.json` tabanının ALTINDAYSA, sonuç yok / yarımsa, modülün kaynağı son koşudan beri
değiştiyse (artımlı kip) ya da son TAM koşu ayda birden eskiyse yayın DURUR. Taban YALNIZ YUKARI gider.

Ölçüm (ağ YOK): `tools/ci/mutasyon_kapisi.py` sahte sonuç dizinleri + geçici git deposuyla; `yayin_mutasyon_kapisi.ps1` gerçek pwsh
ile gölge depoda; `publish_release.ps1` Y30 sarmalında (süit → CI → MUTASYON → kimlik) mutasyon kırmızısında kimlik adımına GEÇMEZ.
"""

from __future__ import annotations

import datetime as dt
import importlib.util
import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest
from test_yayin_oncesi_suit_Y30_D410 import BETIKLER, _publish_golge, _pwsh_gerekli

KOK = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("mutasyon_kapisi_mt2c", KOK / "tools" / "ci" / "mutasyon_kapisi.py")
mk = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(mk)
SIMDI = dt.datetime(2026, 12, 2, 12, 0, 0)
DORT_BASLIK = {
    "ACİL DURDUR",
    "GÜVENLİK SINIRLARI",
    "SÜRÜM UYUMU",
    "AI PRO DURDURMA",
    "ACİL DURDUR + GÜVENLİK SINIRLARI",
}


def _git(depo: Path, *a: str) -> str:
    return subprocess.run(
        ["git", "-c", "user.name=mt", "-c", "user.email=mt@ornek", "-c", "commit.gpgsign=false", "-C", str(depo), *a],
        capture_output=True, text=True, check=True,
    ).stdout.strip()  # fmt: skip


@pytest.fixture
def depo(tmp_path: Path) -> tuple[Path, str, str]:
    """İki commit: u1 (a.py + b.py) → u2 (yalnız b.py değişti)."""
    d = tmp_path / "depo"
    d.mkdir()
    _git(d, "init", "-q")
    (d / "a.py").write_text("a = 1\n", encoding="utf-8")
    (d / "b.py").write_text("b = 1\n", encoding="utf-8")
    _git(d, "add", "a.py", "b.py")
    _git(d, "commit", "-q", "-m", "u1")
    u1 = _git(d, "rev-parse", "HEAD")
    (d / "b.py").write_text("b = 2\n", encoding="utf-8")
    _git(d, "commit", "-q", "-am", "u2")
    return d, u1, _git(d, "rev-parse", "HEAD")


def _taban(**moduller: tuple[float, list[str]]) -> dict:
    return {
        "tam_kosu_azami_gun": 31,
        "moduller": {ad: {"skor": s, "dosyalar": dsy} for ad, (s, dsy) in moduller.items()},
    }


def _kosu(kok: Path, ad: str, zaman: str, satirlar: list[tuple], dosya: str = "sonuc-py.json") -> None:
    d = kok / ad
    d.mkdir(parents=True, exist_ok=True)
    tablo = [{"modul": m, "skor": s, "uc": u, "bekleyen": b} for m, s, u, b in satirlar]
    (d / dosya).write_text(json.dumps({"zaman": zaman, "tablo": tablo, "hayatta": []}), encoding="utf-8")


def _degerlendir(taban: dict, kok: Path, depo: Path, hedef: str, simdi: dt.datetime = SIMDI) -> list[str]:
    en_yeni, kosular = mk.sonuclari_topla(kok)
    return mk.degerlendir(taban, en_yeni, kosular, depo, hedef, simdi)


# ── 1) karar ────────────────────────────────────────────────────────────────


def test_KRITIK_tabanda_GECER_ONCE_KIRMIZI_sahte_DUSUK_skor_yayini_DURDURUR(depo, tmp_path, capsys):
    d, _, u2 = depo
    taban_yolu = tmp_path / "taban.json"
    taban_yolu.write_text(json.dumps(_taban(X=(100.0, ["a.py"]), Y=(92.5, ["b.py"]))), encoding="utf-8")
    iyi, kotu = tmp_path / "iyi", tmp_path / "kotu"
    _kosu(iyi, "k1", "2026-12-01 10:00:00", [("X", 100.0, u2, 0), ("Y", 92.5, u2, 0)])
    _kosu(kotu, "k1", "2026-12-01 10:00:00", [("X", 99.9, u2, 0), ("Y", 93.0, u2, 0)])
    arg = ["--taban", str(taban_yolu), "--depo", str(d), "--hedef", u2, "--simdi", "2026-12-02 12:00:00"]
    assert mk.main(["--sonuc", str(iyi), *arg]) == 0
    assert "MUTASYON KAPISI: tamam — 2 modül" in capsys.readouterr().out
    assert mk.main(["--sonuc", str(kotu), *arg]) == 1
    cikti = capsys.readouterr().out
    assert "YAYIN DURUR (1 engel" in cikti and "X: skor 99.9 < taban 100.0" in cikti and "Y:" not in cikti, cikti
    assert "taban DÜŞÜRÜLMEZ" in cikti and "kos.sh" in cikti


@pytest.mark.parametrize(
    "satir,beklenen",
    [
        (None, "X: mutasyon sonucu YOK"),
        (("X", 100.0, "U2", 3), "X: koşu YARIM (3 bekleyen"),
        (("X", None, "U2", 0), "X: skor None < taban"),
    ],
)
def test_KRITIK_sonuc_YOK_YARIM_ya_da_SKORSUZ_ise_DURUR(depo, tmp_path, satir, beklenen):
    d, _, u2 = depo
    kok = tmp_path / "s"
    _kosu(
        kok,
        "tam",
        "2026-12-01 10:00:00",
        [("Y", 100.0, u2, 0)] + ([tuple(u2 if x == "U2" else x for x in satir)] if satir else []),
    )
    engel = _degerlendir(_taban(X=(100.0, ["a.py"]), Y=(100.0, ["b.py"])), kok, d, u2)
    assert any(e.startswith(beklenen) for e in engel), engel


def test_KRITIK_artimli_kip_KAYNAK_degismediyse_eski_sonuc_GECERLI_degistiyse_YENIDEN_KOS(depo, tmp_path):
    d, u1, u2 = depo
    kok = tmp_path / "s"
    _kosu(kok, "tam", "2026-12-01 10:00:00", [("X", 100.0, u1, 0), ("Y", 100.0, u1, 0)])
    engel = _degerlendir(_taban(X=(100.0, ["a.py"]), Y=(100.0, ["b.py"])), kok, d, u2)
    assert engel == [f"Y: kaynak {u1} → yayın commit'i arasında DEĞİŞTİ — bu modülü yeniden koş (artımlı kip)"], engel
    # yalnız değişen modülün yeni (artımlı) koşusu yeter — tam koşu yine eski dizinden sayılır
    _kosu(kok, "artimli", "2026-12-02 09:00:00", [("Y", 100.0, u2, 0)], "sonuc-rs.json")
    assert _degerlendir(_taban(X=(100.0, ["a.py"]), Y=(100.0, ["b.py"])), kok, d, u2) == []


def test_KRITIK_sonucun_commiti_BILINMIYORSA_ya_da_git_DUSERSE_DURUR(depo, tmp_path, monkeypatch):
    d, _, u2 = depo
    kok = tmp_path / "s"
    _kosu(kok, "tam", "2026-12-01 10:00:00", [("X", 100.0, "f" * 40, 0)])
    engel = _degerlendir(_taban(X=(100.0, ["a.py"])), kok, d, u2)
    assert engel == [f"X: sonucun commit'i ({'f' * 40}) bu depoda yok — yayın ağacında yeniden koş"], engel
    assert mk.kaynak_degisti_mi(d, "", u2, ["a.py"]) is None
    gercek = mk._git

    def git_diff_duser(depo_, *arg):
        if arg[0] == "diff":
            return subprocess.CompletedProcess(arg, 128, "", "fatal")
        return gercek(depo_, *arg)

    monkeypatch.setattr(mk, "_git", git_diff_duser)
    assert mk.kaynak_degisti_mi(d, u2, u2, ["a.py"]) is None


def test_KRITIK_TAM_kosu_AYDA_BIR_zorunlu(depo, tmp_path):
    d, _, u2 = depo
    taban = _taban(X=(100.0, ["a.py"]), Y=(100.0, ["b.py"]))
    kok = tmp_path / "s"
    _kosu(kok, "x", "2026-12-01 10:00:00", [("X", 100.0, u2, 0)])
    _kosu(kok, "y", "2026-12-01 11:00:00", [("Y", 100.0, u2, 0)], "sonuc-c.json")
    assert _degerlendir(taban, kok, d, u2) == ["TAM koşu yok (tüm modüller tek koşuda) — ayda bir tam koşu zorunlu"]
    _kosu(kok, "tam", "2026-11-01 11:00:00", [("X", 100.0, u2, 0)])
    _kosu(kok, "tam", "2026-11-01 11:30:00", [("Y", 100.0, u2, 0)], "sonuc-rs.json")
    assert _degerlendir(taban, kok, d, u2) == ["son TAM koşu 2026-11-01 — 31 günden eski (ayda bir tam koşu zorunlu)"]
    assert _degerlendir(taban, kok, d, u2, simdi=dt.datetime(2026, 12, 1, 0, 0, 0)) == []


def test_KRITIK_EN_YENI_sonuc_sayilir_en_iyisi_DEGIL_ve_bozuk_dosya_SAYILMAZ(depo, tmp_path):
    d, _, u2 = depo
    kok = tmp_path / "s"
    _kosu(kok, "1-eski", "2026-12-01 10:00:00", [("X", 100.0, u2, 0)])
    _kosu(kok, "2-yeni", "2026-12-01 12:00:00", [("X", 80.0, u2, 0)], "sonuc-ts.json")
    (kok / "3-bozuk").mkdir()
    (kok / "3-bozuk" / "sonuc-py.json").write_text("{bozuk", encoding="utf-8")
    (kok / "4-alansiz").mkdir()
    (kok / "4-alansiz" / "sonuc-rs.json").write_text(json.dumps({"tablo": []}), encoding="utf-8")
    (kok / "dosya.txt").write_text("dizin değil", encoding="utf-8")
    engel = _degerlendir(_taban(X=(100.0, ["a.py"])), kok, d, u2)
    assert engel == [
        "X: skor 80.0 < taban 100.0 (2-yeni) — hayatta kalan mutantı TEST ekleyerek öldür (taban DÜŞÜRÜLMEZ)"
    ], engel
    assert mk.sonuclari_topla(tmp_path / "yok") == ({}, [])


def test_varsayilan_sonuc_koku_ORTAM_degiskeni_ONCELIKLI(monkeypatch, tmp_path):
    monkeypatch.setenv("PEMF_MUTASYON_SONUC", str(tmp_path))
    assert mk.varsayilan_sonuc_koku() == tmp_path
    monkeypatch.delenv("PEMF_MUTASYON_SONUC")
    assert mk.varsayilan_sonuc_koku() == Path.home() / "Desktop" / "DENETIM" / "araclar" / "mutasyon" / "sonuc"


def test_KRITIK_main_GERCEK_taban_sonucsuz_kokte_HER_modul_icin_DURUR(tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("PEMF_MUTASYON_SONUC", str(tmp_path / "bos"))
    assert mk.main([]) == 1
    cikti = capsys.readouterr().out
    for ad in mk.taban_oku()["moduller"]:
        assert f"{ad}: mutasyon sonucu YOK" in cikti, ad


# ── 2) taban dosyası: geçerli + YALNIZ YUKARI ───────────────────────────────


def test_KRITIK_gercek_taban_GECERLI_dort_baslik_ve_YALNIZ_YUKARI():
    taban = mk.taban_oku()
    assert 1 <= taban["tam_kosu_azami_gun"] <= 31
    mod = taban["moduller"]
    assert len(mod) == 14 and {m["dil"] for m in mod.values()} == {"py", "ts", "rust", "c"}
    assert {m["baslik"] for m in mod.values()} <= DORT_BASLIK
    for ad, m in mod.items():
        assert m["dosyalar"] and all((KOK / f).is_file() for f in m["dosyalar"]), (ad, m["dosyalar"])
        gecmis = [g["skor"] for g in m["gecmis"]]
        assert gecmis == sorted(gecmis), f"{ad}: taban DÜŞÜRÜLMÜŞ (gecmis azalıyor: {gecmis}) — YALNIZ YUKARI"
        assert m["skor"] == gecmis[-1] and 0.0 < m["skor"] <= 100.0, (ad, m["skor"], gecmis)
        for g in m["gecmis"]:
            assert len(g["uc"]) >= 8 and all(c in "0123456789abcdef" for c in g["uc"]), (ad, g)
            dt.date.fromisoformat(g["tarih"])


# ── 3) yayın betiklerine bağlantı ───────────────────────────────────────────


@pytest.mark.parametrize(
    "betik,sonraki",
    [
        ("publish_release.ps1", "| git credential fill"),
        ("katmanli_yayin_hazirla.ps1", r"(Join-Path $kok 'tools\release\make_manifest.py')"),
    ],
)
def test_KRITIK_yayin_betikleri_CI_SONRA_MUTASYON_kapisi_kimlik_manifest_ONCE(betik, sonraki):
    t = (BETIKLER / betik).read_text(encoding="utf-8-sig")
    i_y30 = t.index("& (Join-Path $PSScriptRoot 'yayin_oncesi_suit.ps1')")
    i_ci = t.index("& (Join-Path $PSScriptRoot 'yayin_ci_kapisi.ps1')")
    i_mt, i_son = t.index("& (Join-Path $PSScriptRoot 'yayin_mutasyon_kapisi.ps1')"), t.index(sonraki)
    assert i_y30 < i_ci < i_mt < i_son, (betik, i_y30, i_ci, i_mt, i_son)
    blok = t[i_mt : i_mt + 300]
    assert "if ($LASTEXITCODE -ne 0) { throw" in blok and "(MT2 c)" in blok, (
        f"{betik}: mutasyon kapısı yayını DURDURMUYOR"
    )


def test_KRITIK_katmanli_DENETIM_KANCASINDA_atlanir_ve_DAMGALANIR():
    t = (BETIKLER / "katmanli_yayin_hazirla.ps1").read_text(encoding="utf-8-sig")
    i_mt = t.index("& (Join-Path $PSScriptRoot 'yayin_mutasyon_kapisi.ps1')")
    onu = t[t.rindex("if ($kancaVar) {", 0, i_mt) : i_mt]
    assert "MUTASYON KAPISI ATLANDI (denetim kancasi) - bu manifest YAYINLANAMAZ" in onu and "} else {" in onu, onu


def test_KRITIK_yayin_mutasyon_kapisi_ASCII_ve_PS51_kurali():
    for ad in ("yayin_mutasyon_kapisi.ps1", "publish_release.ps1"):
        ham = (BETIKLER / ad).read_bytes()
        assert all(b < 128 for b in ham), f"{ad} ASCII değil (PS 5.1 BOM'suz betiği ANSI okur)"


def _golge_depo(tmp_path: Path) -> tuple[Path, str]:
    d = tmp_path / "golge"
    for grup in ("ci", "release"):
        (d / "tools" / grup).mkdir(parents=True)
    (d / "tests").mkdir()
    # Tek tek kopyalanır: iki dosya adı tek demette gitleaks generic-api-key kuralına takılıyordu (Türkçe kapisi içindeki api).
    shutil.copy2(KOK / "tools" / "ci" / "mutasyon_kapisi.py", d / "tools" / "ci" / "mutasyon_kapisi.py")
    shutil.copy2(BETIKLER / "yayin_mutasyon_kapisi.ps1", d / "tools" / "release" / "yayin_mutasyon_kapisi.ps1")
    (d / "tests" / "mutasyon_tabani.json").write_text(json.dumps(_taban(X=(100.0, ["a.py"]))), encoding="utf-8")
    (d / "a.py").write_text("a = 1\n", encoding="utf-8")
    _git(d, "init", "-q")
    _git(d, "add", ".")
    _git(d, "commit", "-q", "-m", "g")
    return d, _git(d, "rev-parse", "HEAD")


def test_KRITIK_yayin_mutasyon_kapisi_GERCEK_pwsh_dusukte_1_tabandayken_0(tmp_path):
    pwsh = _pwsh_gerekli()
    d, uc = _golge_depo(tmp_path)
    sonuclar = {}
    for ad, skor in (("dusuk", 97.0), ("tamam", 100.0)):
        _kosu(tmp_path / ad, "k", "2026-12-01 10:00:00", [("X", skor, uc, 0)])
        sonuclar[ad] = subprocess.run(
            [pwsh, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File",
             str(d / "tools" / "release" / "yayin_mutasyon_kapisi.ps1"), "-Python", sys.executable, "-Sonuc", str(tmp_path / ad),
             "-Simdi", "2026-12-02 12:00:00"],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120,
        )  # fmt: skip
    r = sonuclar["dusuk"]
    assert r.returncode == 1 and "X: skor 97.0 < taban 100.0" in r.stdout, r.stdout + r.stderr
    r = sonuclar["tamam"]
    assert r.returncode == 0 and "MUTASYON KAPISI: tamam" in r.stdout, r.stdout + r.stderr


def test_KRITIK_publish_MUTASYON_KIRMIZIYKEN_kimlik_ve_aga_DOKUNMADAN_durur(tmp_path):
    rc, kayit, cikti = _publish_golge(tmp_path, suit_rc=0, ci_rc=0, mt_rc=1)
    assert kayit == ["SUIT", "CI", "MT"], (
        f"mutasyon kırmızıyken publish ilerledi ya da sıra bozuk: {kayit}\n{cikti[-800:]}"
    )
    assert rc == 9 and "MT2 c" in cikti and "PUBLISH-BITTI" not in cikti, f"rc={rc}\n{cikti[-800:]}"


def test_KARSIT_publish_MUTASYON_YESILKEN_kimlik_adimina_gecer(tmp_path):
    rc, kayit, cikti = _publish_golge(tmp_path, suit_rc=0, ci_rc=0, mt_rc=0)
    assert kayit[:3] == ["SUIT", "CI", "MT"] and any(s.startswith("GIT credential") for s in kayit[3:]), (
        f"{kayit}\n{cikti[-800:]}"
    )
