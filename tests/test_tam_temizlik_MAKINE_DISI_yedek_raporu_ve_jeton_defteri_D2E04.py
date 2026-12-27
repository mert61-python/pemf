# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""D2.E04 (İG-9.88 · A-44 / A-45 / A-87 · Y85 · Y99'un temizlik yarısı) — kaldırma makine dışı yedeklere DOKUNMAZ ve raporda yerlerini
söyler; faturalanmamış AI tüketim defteri ve geçici dizine düşen günlükler yalnız tam temizlikte silinir.

Kusur [D2 aday doğrulaması, gölge koşum]: `-IncludePatientData` raporunun son satırı "HASTA VERİSİ DE SİLİNDİ (tam temizlik)" derken
`PEMF_BACKUP_DIR`'deki makine dışı yedekler + `kurtarma-zarfi.enc` ve `<veri kökü>\\jeton_bekleyen.json` duruyordu; raporda yedek yerini
söyleyen satır YOKTU ve yerin tek kaydı (`%LOCALAPPDATA%\\PEMF Vet Client\\backup_dir.txt`) KVKK-dışı yollarla İLK silinen dizindeydi —
sıradan kaldırmada bile. Veri kökü yazılamayınca backend günlüğünün düştüğü `%TEMP%\\PEMF_GUI` (Y99) footprint'te yoktu.

⛔ GERÇEK makinede HİÇBİR ŞEY silinmez (görev kuralı: kurulum/kaldırma betikleri yalnız gölge koşum). Aparat D2 arşivindeki
`teardown_golge.ps1`'in uyarlamasıdır: teardown dot-source edilmeden ÖNCE iki dosyanın üst düzeyi denetlenir (yalnız işlev tanımı, atama,
footprint dot-source); `Get-PemfFootprint`'in mutlak yolları `C:\\X` → `<kök>\\C\\X`'e eşlenir, profil kökleri klon TEMP'indeki sahte
kullanıcıya çevrilir; servis/görev/güvenlik duvarı/ortam/registry/kimlik adımları ve dış komutlar KAYITÇIDIR; `Get-ItemProperty` gerçek
registry'yi OKUMAZ (sahte makine/servis ortamı döner); SON SAVUNMA: global `Remove-Item` / `Set-Content` / `New-Item` … yalnız `<kök>`
altında gerçek iş yapar, dışarısı ve `HKCU:`/`HKLM:` REDDEDİLİR ve kaydedilir. ARAÇ testi bu reddi koşumdan ÖNCE kanıtlar.
"""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

from pemf_testkit import kok
from pemf_testkit.ortak.tam_temizlik_MAKINE_DISI_yedek_raporu_ve_jeton_defteri_D2E04 import (
    _APARAT,
    _PWSH,
    TEARDOWN,
    _agac,
    _kos,
)

KOK = kok()


def _satirlar(log: list[str], parca: str) -> list[str]:
    return [ln for ln in log if parca in ln]


def test_ARAC_golge_aparati_KOK_DISI_silme_ve_yazmayi_REDDEDER_kayitcilari_GOLGELER_D2E04(tmp_path):
    """Koşumdan ÖNCE: kök dışı silme + `HKCU:` silmesi + kök dışı yazma REDDEDİLİR, kök içi silme yapılır; kasa/görev/servis komutları işlevdir."""
    s = _kos(tmp_path, kanit=True)
    assert s["disarisi_duruyor"] and s["iceri_silindi"] and s["disariya_yazilmadi"], s
    assert s["sc_rc"] == 1 and s["abs_yol_kokte"], s
    assert all(t.endswith("=Function") for t in s["komut_turleri"]), s["komut_turleri"]
    reddedilen = [str(r["ayrinti"]) for r in s["engel"]]
    assert any("DISARIDA_SILINMEMELI" in r for r in reddedilen) and any("HKCU:" in r for r in reddedilen), reddedilen
    assert any("DISARIYA_YAZILMAMALI" in r for r in reddedilen), reddedilen
    assert all(str(k).startswith(str(tmp_path / "kok")) for k in s["profil_kokleri"]), s["profil_kokleri"]


def test_KRITIK_tam_temizlik_MAKINE_DISI_yedege_DOKUNMAZ_yerini_ve_durumunu_SOYLER_D2E04(tmp_path):
    s = _kos(tmp_path)
    y, log = s["agac"], s["log"]
    silinen = [str(p) for p in y["disari"] + y["ortam"] if not p.exists()]
    assert not silinen, f"tam temizlik MAKİNE DIŞI yedeği sildi (A-45): {silinen}"
    assert not s["engel"], f"gölge koşumda kök dışı işlem denendi: {s['engel']}"
    e = _satirlar(log, str(y["disari_dizin"]))
    assert len(e) == 1 and "DURUYOR" in e[0] and "4 dosya" in e[0] and "kurtarma-zarfi.enc VAR" in e[0], (
        f"rapor launcher kaydındaki (backup_dir.txt) makine dışı yedeğin yerini/durumunu SÖYLEMİYOR: {e}\n"
        + "\n".join(log)
    )
    f = _satirlar(log, str(y["ortam_dizin"]))
    assert len(f) == 1 and "2 dosya" in f[0] and "kurtarma-zarfi.enc YOK" in f[0], (
        f"makine ortamındaki PEMF_BACKUP_DIR raporlanmadı: {f}"
    )
    g = _satirlar(log, str(y["servis_dizin"]))
    assert len(g) == 1 and "ERİŞİLEMİYOR" in g[0], f"servis ortamındaki erişilemeyen hedef raporlanmadı: {g}"
    son = log[-1]
    assert "HASTA VERİSİ DE SİLİNDİ" not in son and "BU MAKİNEDEN SİLİNDİ" in son and "DURUYOR" in son, (
        f"son satır makinede doğrulanandan fazlasını söylüyor (A-44): {son!r}"
    )
    assert s["donus"] is True and not y["hasta_db"].exists(), s


def test_KARSIT_tam_temizlik_YEREL_yedek_ve_yerel_zarfi_SILER_D2E04(tmp_path):
    """A-45 yalnız MAKİNE DIŞINI korur: veri kökündeki yedekler ve yanlarındaki zarf hasta verisidir, silinir ve doğrulanır."""
    s = _kos(tmp_path)
    y = s["agac"]
    assert not y["yerel_yedek"].exists() and not y["yerel_zarf"].exists(), "yerel yedek/zarf tam temizlikte kaldı"
    assert _satirlar(s["log"], "silindi (HASTA-VERİSİ)"), s["log"]


def test_KRITIK_Y85_jeton_defteri_YALNIZ_tam_temizlikte_silinir_ve_DOGRULANIR_D2E04(tmp_path):
    s = _kos(tmp_path / "tam")
    assert not s["agac"]["jeton"].exists(), "tam temizlik jeton_bekleyen.json'ı bıraktı (Y85)"
    assert [ln for ln in s["log"] if "silindi (HASTA-VERİSİ)" in ln and ln.endswith("jeton_bekleyen.json")], (
        "jeton defterinin silindiği DOĞRULANARAK raporlanmadı:\n" + "\n".join(s["log"])
    )
    sade = _kos(tmp_path / "sade", hasta=False)
    assert sade["agac"]["jeton"].exists(), (
        "sıradan kaldırma jeton defterini SİLDİ (faturalanmamış tüketim kaybolur — Y85)"
    )


def test_KRITIK_Y99_gecici_dizine_dusen_gunlukler_TAM_temizlikte_SILINIR_sade_kaldirmada_KALIR_D2E04(tmp_path):
    s = _kos(tmp_path / "tam")
    kalan = [str(t) for t in s["agac"]["gecici"] if t.exists()]
    assert not kalan, f"tam temizlik %TEMP%\\PEMF_GUI günlüklerini bıraktı (Y99): {kalan}"
    sade = _kos(tmp_path / "sade", hasta=False)
    assert all(t.exists() for t in sade["agac"]["gecici"]), "sıradan kaldırma KVKK günlüklerini sildi"


def test_KRITIK_sade_kaldirma_da_yedek_YERINI_kaydi_SILINMEDEN_once_okur_ve_RAPORLAR_D2E04(tmp_path):
    """Sıradan kaldırma (`-Scope all`, bayraksız) kurulum kökünü — yerin TEK kaydı backup_dir.txt ile — siler; rapor yeri yine söyler."""
    s = _kos(tmp_path, hasta=False)
    y = s["agac"]
    assert not y["kayit"].exists(), "aparat: kayıt dosyası silinmedi, kol anlamsız"
    e = _satirlar(s["log"], str(y["disari_dizin"]))
    assert len(e) == 1 and "DURUYOR" in e[0], f"kaydı silinen makine dışı yedeğin yeri raporda YOK: {s['log']}"
    assert "KORUNDU" in s["log"][-1] and y["hasta_db"].exists(), s["log"][-1]


def test_KRITIK_kayit_OKUNAMAZSA_yedek_yeri_BILINMIYOR_der_D2E04(tmp_path):
    import msvcrt

    kok = tmp_path / "kok"
    y = _agac(kok)
    boyut = y["kayit"].stat().st_size
    with open(y["kayit"], "rb+") as fh:
        msvcrt.locking(fh.fileno(), msvcrt.LK_NBLCK, boyut)
        try:
            s = _kos_hazir(tmp_path, y)
        finally:
            fh.seek(0)
            msvcrt.locking(fh.fileno(), msvcrt.LK_UNLCK, boyut)
    satir = [ln for ln in s["log"] if "BİLİNMİYOR" in ln and str(y["kayit"]) in ln]
    assert len(satir) == 1, "okunamayan yedek kaydı için 'yedek yeri bilinmiyor' denmedi:\n" + "\n".join(s["log"])


def _kos_hazir(tmp_path: Path, y: dict) -> dict:
    """Ağaç ZATEN kurulu (kilit testi): yalnız aparatı koşturur."""
    kok = tmp_path / "kok"
    aparat = tmp_path / "aparat.ps1"
    aparat.write_text(_APARAT, encoding="utf-8-sig")
    kayit_dosyasi, cikti = tmp_path / "golge.jsonl", tmp_path / "cikti.json"
    arg = [_PWSH, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(aparat), "-Kok", str(kok),
           "-Betik", str(TEARDOWN), "-Kayit", str(kayit_dosyasi), "-Cikti", str(cikti), "-IncludePatientData"]  # fmt: skip
    p = subprocess.run(arg, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=180)
    assert p.returncode == 0 and cikti.exists(), (
        f"aparat düştü (rc={p.returncode}):\n{p.stdout[-2000:]}\n{p.stderr[-2000:]}"
    )
    s = json.loads(cikti.read_text(encoding="utf-8-sig"))
    s["agac"] = y
    return s


def test_KRITIK_kayitli_hedef_YOKSA_son_satir_yalniz_BU_MAKINEYI_soyler_D2E04(tmp_path):
    s = _kos(tmp_path, kayit=False, ortam=False, servis=False)
    son = s["log"][-1]
    assert "BU MAKİNEDEN SİLİNDİ" in son and "kayıtlı makine dışı yedek hedefi yok" in son, son
