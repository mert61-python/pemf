# -*- coding: utf-8 -*-
"""CH2 (istem 99 · Y438 — sahip: "cı nın 1 turu neden bu kadar uzun sürüyor … her kırmızı çıktığında çok vakit kaybediyoruz") — PARÇALI
BACKEND iş akışı sözleşmesi (`.github/workflows/tests.yml`):

· `backend-parca` matrisi: parça 0 = TOPLAMA, 1..K = süit parçaları (K varsayılan 6; elle `parca_sayisi=1` = tek iş karşılaştırması);
  her parça kendi junit'ini + kapsam verisini eser olarak yükler (kırmızıda da); boş parça ağır adımları ATLAR.
· `backend` (gerekli ad `backend (windows-latest)` — sözleşme DEĞİŞMEZ) BİRLEŞTİRME işi: `always()`; sıra = indir → junit birleştir +
  test sayısı → junit eseri / özet → sqlcipher → atlanan defteri → kapsam combine + ratchet → kapsam kilidi → eserler → kip işareti →
  parça sonucu (kırmızı parça = KIRMIZI).
· ÖNBELLEKLER: anahtar = kilit / yapılandırma özeti, `restore-keys` YOK; Python ortamı isabetinde kurulum atlanır ama ortam izi
  (pip freeze) ve sqlcipher bağlayıcısı DOĞRULANIR.
"""

from __future__ import annotations

import json
import re

import pytest
import yaml

from pemf_testkit import kok

KOK = kok()
WF = KOK / ".github" / "workflows" / "tests.yml"


def _wf() -> dict:
    return yaml.safe_load(WF.read_text(encoding="utf-8"))


def _is(ad: str) -> dict:
    return _wf()["jobs"][ad]


def _adim(is_: dict, ad: str) -> dict:
    a = [s for s in is_["steps"] if s.get("name") == ad]
    assert len(a) == 1, (ad, [s.get("name") for s in is_["steps"]])
    return a[0]


def _indis(is_: dict, ad: str) -> int:
    return [s.get("name") for s in is_["steps"]].index(ad)


def test_KRITIK_parca_matrisi_TOPLAMA_ve_K_parca_tek_is_KARSILASTIRMA_kipi():
    p = _is("backend-parca")
    assert (
        p["strategy"]["matrix"]["parca"]
        == "${{ fromJSON(inputs.parca_sayisi == '1' && '[0, 1]' || '[0, 1, 2, 3, 4, 5, 6]') }}"
    )
    assert p["strategy"]["fail-fast"] is False and p["runs-on"] == "windows-latest"
    assert p["env"]["CI_PARCA_TOPLAM"] == "${{ inputs.parca_sayisi || '6' }}"
    assert _is("backend")["env"]["CI_PARCA_TOPLAM"] == p["env"]["CI_PARCA_TOPLAM"], (
        "birleştirme farklı parça sayısı bekliyor"
    )
    assert (
        p["name"]
        == "${{ matrix.parca == 0 && 'backend toplama' || format('backend parça {0}/{1}', matrix.parca, inputs.parca_sayisi || '6') }}"
    )
    assert p["outputs"] == {"kip": "${{ steps.kip.outputs.kip }}", "taban": "${{ steps.kip.outputs.taban }}"}
    t = _wf().get("on", _wf().get(True))
    assert t["workflow_call"]["inputs"]["parca_sayisi"]["default"] == "6"


def test_KRITIK_gerekli_ad_BIRLESTIRME_isinde_parca_isleri_SOZLESMEDE_DEGIL():
    soz = json.loads((KOK / "tools" / "ci" / "ci_contract.json").read_text(encoding="utf-8"))
    adlar = {g["ad"] for g in soz["gerekli_isler"]}
    b = _is("backend")
    assert b["name"] == "backend (${{ matrix.os }})" and b["strategy"]["matrix"]["os"] == ["windows-latest"]
    assert "backend (windows-latest)" in adlar
    assert not any("parça" in a or "toplama" in a for a in adlar), (
        "parça işi gerekli listede (matris adı değişince dal kilitlenir)"
    )
    assert b["needs"] == ["backend-parca"] and b["if"] == "always()", (
        "kırmızı parçada birleştirme ATLANIRSA gerekli iş 'başarılı' sayılır"
    )
    assert b["env"]["CI_KIP"] == "${{ needs.backend-parca.outputs.kip }}"


_BIRLESTIRME_SIRASI = [
    "Kapsam aracı (ürün kilidindeki sürüm)",
    "Parça eserleri (indir)",
    "Junit birleştirme + test sayısı denetimi (KAYBOLAN test yok)",
    "Test raporu (junit) eseri",
    "Test raporu özeti (iş sayfası)",
    "sqlcipher atlama kapısı (A-46)",
    "Atlanan defteri kapısı (CT1 c)",
    "Atlanan defteri kapısı — hızlı küme (kısmi)",
    "Kapsam birleştirme + rapor (toplam kapsam kilidinde — Y439)",
    "Kapsam kilidi (taban + fark kapsamı)",
    "Kapsam raporu eseri",
    "CI kip işareti (yayın kapısı)",
    "CI kip işareti eseri",
    "Parça işleri yeşil mi",
]


def test_KRITIK_birlestirme_ADIM_SIRASI_ve_kirmizi_parcada_TESHIS_kosar():
    b = _is("backend")
    adlar = [s.get("name") for s in b["steps"] if s.get("name")]
    assert adlar == _BIRLESTIRME_SIRASI, adlar
    for ad in _BIRLESTIRME_SIRASI[2:]:
        kosul = str(_adim(b, ad).get("if", ""))
        assert kosul.startswith("${{ !cancelled()") or kosul == "always()", (ad, kosul)
        assert not _adim(b, ad).get("continue-on-error"), ad
    son = _adim(b, "Parça işleri yeşil mi")
    assert son["if"] == "always()" and son["env"]["PARCA_SONUCU"] == "${{ needs.backend-parca.result }}"
    assert '[ "$PARCA_SONUCU" = success ] ||' in son["run"] and "exit 1" in son["run"]
    indir = _adim(b, "Parça eserleri (indir)")
    assert indir["uses"].startswith("actions/download-artifact@") and re.search(r"@[0-9a-f]{40}\b", indir["uses"])
    assert indir["with"] == {"pattern": "backend-parca-*", "path": "parcalar", "merge-multiple": True}
    j = _adim(b, "Junit birleştirme + test sayısı denetimi (KAYBOLAN test yok)")["run"]
    assert j == (
        'python tools/ci/ci_junit_merge.py birlestir --parca-sayisi "$CI_PARCA_TOPLAM" --toplama parcalar/toplama.json '
        "--cikti pytest-junit.xml parcalar/pytest-junit-parca*.xml"
    )
    kur = _adim(b, "Kapsam aracı (ürün kilidindeki sürüm)")["run"]
    assert kur == 'python -m pip install "coverage[toml]" -c tools/build/myenv-requirements.txt', (
        "parçalardan farklı coverage sürümü"
    )
    assert "\ncoverage==" in "\n" + (KOK / "tools" / "build" / "myenv-requirements.txt").read_text(encoding="utf-8")


def test_KRITIK_parca_ESERLERI_kirmizida_da_ve_dosya_adlari_birlestirmeyle_AYNI():
    p = _is("backend-parca")
    e = _adim(p, "Parça eserleri (junit + kapsam verisi / toplama listesi)")
    assert e["if"] == "always()" and e["with"]["name"] == "backend-parca-${{ matrix.parca }}"
    assert e["with"]["if-no-files-found"] == "error"
    yollar = [s.strip() for s in e["with"]["path"].splitlines() if s.strip()]
    assert yollar == [
        "pytest-junit-parca${{ matrix.parca }}.xml",
        "kapsam-parca${{ matrix.parca }}.dat",
        "toplama.json",
    ]
    test = _adim(p, "Kritik-yol testleri (parça)")
    assert test["env"]["COVERAGE_FILE"] == yollar[1] and f"--junitxml={yollar[0]}" in test["run"]
    assert (
        "--toplama parcalar/toplama.json"
        in _adim(_is("backend"), "Junit birleştirme + test sayısı denetimi (KAYBOLAN test yok)")["run"]
    )
    assert (
        "python -m coverage combine parcalar/kapsam-parca*.dat"
        in _adim(_is("backend"), "Kapsam birleştirme + rapor (toplam kapsam kilidinde — Y439)")["run"]
    )
    liste = _adim(p, "Parça listesi (dosya düzeyi, belirlenimci)")["run"]
    assert '--bos-junit "pytest-junit-parca${{ matrix.parca }}.xml"' in liste and "--github-env" in liste
    assert 'python tools/ci/ci_part.py denetle --toplam "$CI_PARCA_TOPLAM"' in liste, (
        "toplama parçası planı denetlemiyor"
    )


#: boş parçada da koşması GEREKEN adımlar (kip, liste, eser) — kalan her adım boş parçada atlanır
_HER_PARCADA = {
    "actions/checkout",
    "actions/setup-python",
    "CI kipi (hızlı küme / tam süit / hedefli)",
    "Parça listesi (dosya düzeyi, belirlenimci)",
    "Parça eserleri (junit + kapsam verisi / toplama listesi)",
    "Toplama (düğüm listesi — KAYBOLAN test denetimi girdisi)",
}


def test_KRITIK_BOS_parca_agir_hazirligi_ATLAR_toplama_atlamaz():
    for a in _is("backend-parca")["steps"]:
        ad = a.get("name") or str(a.get("uses", "")).split("@")[0]
        if ad in _HER_PARCADA:
            assert "CI_PARCA_BOS" not in str(a.get("if", "")), ad
            continue
        assert "env.CI_PARCA_BOS != '1'" in str(a.get("if", "")), (
            f"{ad}: boş parçada da koşuyor (boşuna ~9 dk hazırlık)"
        )
    toplama = _adim(_is("backend-parca"), "Toplama (düğüm listesi — KAYBOLAN test denetimi girdisi)")
    assert toplama["if"] == "runner.os == 'Windows' && matrix.parca == 0"


@pytest.mark.parametrize(
    ("ad", "yol", "anahtar"),
    [
        (
            "Python ortamı önbelleği (kilit özeti)",
            "${{ env.pythonLocation }}",
            "py-ortam-v1-${{ runner.os }}-${{ env.CI_IMAJ }}-3.11.9-${{ hashFiles('tools/build/myenv-requirements.txt', "
            "'tools/python/pins/requirements-test.txt') }}",
        ),
        (
            "node_modules önbelleği (kilit özeti)",
            "frontend/ui/node_modules\nfrontend/web/node_modules\nfrontend/dema-simulator/node_modules\n",
            "nm-v2-${{ runner.os }}-node22-${{ hashFiles('frontend/ui/package.json', 'frontend/ui/package-lock.json', "
            "'frontend/web/package-lock.json', 'frontend/dema-simulator/package-lock.json') }}",
        ),
        (
            "pre-commit / gitleaks önbelleği (yapılandırma özeti)",
            "~/.cache/pre-commit",
            "pre-commit-v1-${{ runner.os }}-${{ hashFiles('tools/ci/pre-commit-config.yaml') }}",
        ),
    ],
)
def test_KRITIK_onbellek_ANAHTARI_kilit_ozeti_RESTORE_KEYS_YOK(ad, yol, anahtar):
    a = _adim(_is("backend-parca"), ad)
    assert re.fullmatch(r"actions/cache@[0-9a-f]{40}", a["uses"].split()[0]), a["uses"]
    assert a["with"] == {"path": yol, "key": anahtar}, a["with"]


def test_KRITIK_node_modules_ANAHTARI_kurulum_komutunun_surumunu_tasir_S245():
    """Kilit aynı kalıp kurulum komutu değişince (`npm install` → `npm ci`) eski komutun yanlış ağacı önbellekten geliyordu: 30d57995d'de kapı
    bu yüzden yeşildi. Komutu değiştiren burayı ve `tests.yml`deki `nm-vN` sayısını BİRLİKTE yeniler."""
    p = _is("backend-parca")
    run = _adim(p, "Arayüz + site bağımlılıkları ve web dışa aktarımı (TypeScript kapıları)")["run"]
    surum = _adim(p, "node_modules önbelleği (kilit özeti)")["with"]["key"].split("-${{")[0]
    assert (surum, re.findall(r"cd (\S+) && (npm (?:ci|install|i)\b[^)]*)", run)) == (
        "nm-v2",
        [
            ("frontend/ui", "npm ci --legacy-peer-deps --no-audit --no-fund"),
            ("frontend/web", "npm ci --no-audit --no-fund"),
            ("frontend/dema-simulator", "npm ci --no-audit --no-fund"),
        ],
    )


def test_KRITIK_pyortam_ISABETINDE_kurulum_ATLANIR_IZ_ve_sqlcipher_DOGRULANIR():
    p = _is("backend-parca")
    for ad in ("SQLCipher kur (Windows)", "Test bağımlılıkları"):
        assert _adim(p, ad)["if"].endswith("&& steps.pyortam.outputs.cache-hit != 'true'"), ad
    iz = _adim(p, "Python ortamı izi (önbellek doğrulaması)")
    assert iz["if"] == "env.CI_PARCA_BOS != '1'" and iz["env"] == {
        "ORTAM_ISABET": "${{ steps.pyortam.outputs.cache-hit }}"
    }
    run = iz["run"]
    assert "set -euo pipefail" in run
    assert 'python -m pip freeze --all | diff "$iz" - || {' in run and "exit 1" in run, "isabette iz karşılaştırılmıyor"
    assert 'python -m pip freeze --all > "$iz"' in run and 'iz="$pythonLocation/pemf-ortam-izi.txt"' in run
    assert "from sqlcipher3 import dbapi2" in run
    # iz, ortamı değiştiren SON kurulumdan (pre-commit) SONRA ve testlerden ÖNCE
    assert _indis(p, "gitleaks ikilisi (pre-commit, sabit rev)") < _indis(p, "Python ortamı izi (önbellek doğrulaması)")
    assert _indis(p, "Python ortamı izi (önbellek doğrulaması)") < _indis(p, "Kritik-yol testleri (parça)")
    assert _indis(p, "Python ortamı önbelleği (kilit özeti)") < _indis(p, "SQLCipher kur (Windows)")
    liste = _adim(p, "Parça listesi (dosya düzeyi, belirlenimci)")["run"]
    assert 'echo "CI_IMAJ=${ImageOS:-bilinmiyor}" >> "$GITHUB_ENV"' in liste, (
        "önbellek anahtarı koşucu imajını taşımıyor"
    )


def test_KRITIK_node_modules_ISABETINDE_yalniz_kurulum_atlanir_disa_aktarim_HER_koşuda():
    a = _adim(_is("backend-parca"), "Arayüz + site bağımlılıkları ve web dışa aktarımı (TypeScript kapıları)")
    assert a["env"] == {"NM_ISABET": "${{ steps.nm.outputs.cache-hit }}"}
    run = a["run"]
    kurulum, sonra = run.split("else", 1)
    for k in (
        "cd frontend/ui && npm ci --legacy-peer-deps",
        "cd frontend/web && npm ci",
        "cd frontend/dema-simulator && npm ci",
    ):
        assert k in kurulum and k not in sonra, k
    for k in (
        "npm run export:web",
        "test -f frontend/ui/dist/index.html",
        "npm run build",
        "test -d frontend/dema-simulator/dist",
    ):
        assert k in sonra, k


def test_KRITIK_eszamanlilik_ELLE_kosu_push_kosusunu_IPTAL_ETMEZ():
    d = _wf()["concurrency"]
    assert "-${{ github.event_name }}-" in d["group"] and d["cancel-in-progress"] is True


def test_KRITIK_ozet_PARCALARI_da_gosterir():
    assert _is("ozet")["needs"] == ["backend-parca", "backend", "sir-taramasi", "launcher", "firmware"]
