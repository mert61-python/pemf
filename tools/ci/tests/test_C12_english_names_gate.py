# Author: mertaygn, cglrgrkn
"""C12 (Y773) — dosya ve klasör adları İngilizce: depoya Türkçe adlı dosya girince `tools/ci/english_names_gate.py` KIRMIZI.

Sahip: "hoca bütün dosya isimleri ingilizce olsun diyor". Kapı olmasa sonraki dal eski alışkanlıkla Türkçe ad ekler, kimse görmez.
"""

from __future__ import annotations

import copy
import json
import subprocess

import pytest

from pemf_testkit import kok
from tools.ci import ci_quick_set
from tools.ci import english_names_gate as kapi

KOK = kok()
KURAL = json.loads(kapi.KURAL.read_text(encoding="utf-8"))
ISTISNASIZ = {**KURAL, "istisnalar": []}


def test_KRITIK_depodaki_butun_adlar_INGILIZCE(capsys):
    assert kapi.main() == 0, capsys.readouterr().out
    assert "adlar İngilizce" in capsys.readouterr().out


@pytest.mark.parametrize(
    "yol",
    [
        "backend/server/tests/test_seans_yeni.py",
        "backend/server/tests/test_D999_ACIL_DURDUR_calisir.py",
        "frontend/ui/src/components/HastaKarti.tsx",
        "frontend/ui/src/i18n/tr/hasta.json",
        "backend/server/src/pemf_backend/moduller/api.py",  # yalnız klasörü Türkçe
        "tools/dev/seanslari_topla.py",  # çekimli biçim listede yok, kökü var
        "docs/kılavuz.md",
        "docs/Ölçüm.md",
    ],
)
def test_KRITIK_turkce_ad_KIRMIZI(yol):
    assert [b for b in kapi.bulgular([yol], ISTISNASIZ) if b.startswith(yol)], yol


@pytest.mark.parametrize(
    "yol",
    [
        "backend/server/tests/test_session_new.py",
        "backend/server/tests/test_D224_INC_A_3_Y128_F2_4_3_UX_061_latch.py",  # bulgu kimlikleri adda kalır
        "frontend/ui/src/screens/PatientCard.tsx",
        "backend/ai/src/pemf_ai/kalman_filter.py",
        "tools/ci/version_modelling_karate.py",
        "docs/es/README.md",
    ],
)
def test_ingilizce_ad_YESIL(yol):
    assert kapi.bulgular([yol], ISTISNASIZ) == []


@pytest.mark.parametrize(
    "ad", ["seans", "bobin", "kabin", "doz", "termal", "durum", "kod", "sade", "skor", "deney", "kedi"]
)
def test_KRITIK_SIK_turkce_sozcuk_TEK_BASINA_KIRMIZI(ad):
    """Sözlük eleği `seans`ı İngilizce sanıyordu ("Sean" + s): açık daldaki `04-seans.jpg` kapıdan geçiyordu."""
    assert kapi.turkce_parcalar(f"frontend/web/public/screenshots/04-{ad}.jpg", KURAL) == [ad]


def test_KRITIK_her_istisna_GEREKLI_ve_gerekceli(monkeypatch):
    """Tek istisna satırı silinince gerçek ağaç kırmızı olur; karşılığı kalmayan satır da kırmızıdır (liste büyüyüp delik olmasın)."""
    yollar = kapi.dosyalar(KOK)
    assert kapi.bulgular(yollar, KURAL) == []
    for i, satir in enumerate(KURAL["istisnalar"]):
        assert len(satir["gerekce"]) > 15, satir
        eksik = copy.deepcopy(KURAL)
        del eksik["istisnalar"][i]
        assert kapi.bulgular(yollar, eksik), f"istisna gereksiz: {satir['desen']}"
    olu = {**KURAL, "istisnalar": [*KURAL["istisnalar"], {"desen": "yok/boyle/dosya", "gerekce": "-"}]}
    assert kapi.bulgular(yollar, olu) == ["ölü istisna (karşılığı kalmadı, satırı silin): yok/boyle/dosya"]


def test_istisna_TAM_yola_uyar_komsu_dosyaya_yayilmaz():
    kural = {**ISTISNASIZ, "istisnalar": [{"desen": r"a/hasta\.json", "gerekce": "-"}]}
    assert kapi.bulgular(["a/hasta.json"], kural) == []
    assert len(kapi.bulgular(["a/hasta.json", "a/hasta.json.yedek", "b/a/hasta.json"], kural)) == 2


def _depo(kok_, *adlar):
    subprocess.run(["git", "init", "-q", str(kok_)], check=True, capture_output=True, timeout=60)
    for ad in adlar:
        (kok_ / ad).write_text("x", encoding="utf-8")
    return kok_


def _kural(tmp_path):
    p = tmp_path / "kural.json"
    p.write_text(json.dumps(ISTISNASIZ), encoding="utf-8")
    return p


def test_KRITIK_komut_HENUZ_EKLENMEMIS_turkce_dosyada_cikis_1(tmp_path, capsys):
    depo = _depo(tmp_path / "d", "session.py", "seans_yeni.py")
    assert kapi.main(depo, _kural(tmp_path), en_az=1) == 1
    cikti = capsys.readouterr().out
    assert "[KIRMIZI] seans_yeni.py" in cikti and "session.py" not in cikti and "FOLDER-LAYOUT-PLAN" in cikti
    (depo / "seans_yeni.py").unlink()
    assert kapi.main(depo, _kural(tmp_path), en_az=1) == 0


def test_KRITIK_eksik_ya_da_okunamayan_liste_TEMIZ_sayilmaz(tmp_path, capsys):
    depo = _depo(tmp_path / "d", "session.py")
    assert kapi.main(depo, _kural(tmp_path)) == 2  # gerçek alt sınır
    assert "yalnız 1 dosya" in capsys.readouterr().out
    assert kapi.EN_AZ_DOSYA >= 4000
    (tmp_path / "bos").mkdir()
    assert kapi.main(tmp_path / "yok", _kural(tmp_path), en_az=0) == 2
    assert "alınamadı" in capsys.readouterr().out


def test_KRITIK_hizli_kume_HER_degisiklikte_bu_kapiyi_kosar():
    """Türkçe adı herhangi bir yere eklenen dosya getirir; küme değişen dosyanın adından seçildiği için kapı sabit olmalı."""
    ad = "zq" * 6  # bitişik yazılırsa küme bu dosyayı ADI İÇİNDE GEÇTİĞİ İÇİN seçer, sabit satır silinse de yeşil kalır
    assert "tools/ci/tests/test_C12_english_names_gate.py" in ci_quick_set.kume([f"docs/{ad}.png"], KOK)


def test_git_hatasi_ACIK_hata(tmp_path, monkeypatch):
    monkeypatch.setenv("GIT_CEILING_DIRECTORIES", str(tmp_path.parent))
    with pytest.raises(RuntimeError, match="not a git repository"):
        kapi.dosyalar(tmp_path)
