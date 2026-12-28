# -*- coding: utf-8 -*-
"""I18N ortak tanımlar — yüzeyler, katalog yolları, katalog okuma / düzleştirme, yer tutucu ve doğal dil sezgisi.

TEK KAYNAK: araçlar (`cikar`, `uygula`, `katalog`, `bayrak`) ve kapılar (`tools/i18n/tests/test_i18n_*.py`, `tools/testkit/src/pemf_testkit/i18n_helper.py`) bu modülü
kullanır. Yüzey / katalog yolu burada değişirse hepsi birlikte değişir.

⚠️ `dogal_mi` JS karşılığı `tools/i18n/pull_ts.cjs::dogalMi` ile AYNI kuralı uygular; `tools/i18n/tests/test_i18n_tools.py` iki
uygulamayı aynı örnek listesiyle karşılaştırır (sürüklenme kapısı).
"""

from __future__ import annotations

import json
import os
import re
import subprocess
from pathlib import Path

KOK = Path(__file__).resolve().parents[2]
DILLER = ("tr", "en")
YEDEK_DIL = "tr"


#: TR tabanının denetim klasöründeki göreli yeri (depo DIŞINDA).
TABAN_GORELI = Path("DENETIM") / "I18N" / "taban-tr-metinler.json"


def varsayilan_taban(kok: Path | None = None) -> Path:
    """Göç öncesi TR tabanı (`pull.py --taban` çıktısı) — depo DIŞINDA, denetim klasöründe. Sıra: `PEMF_I18N_TABAN` > deponun ÜST
    dizinlerinde (en çok 4 düzey — `KÖK\\guii`, `KÖK\\is\\<worktree>`) `DENETIM/I18N/taban-tr-metinler.json` > eski Masaüstü yolu.
    HU-242.4 (istem 120 R2): DENETIM 01-12'de depo köküne taşındı, varsayılan hâlâ Masaüstü'nü gösteriyordu → ortam değişkeni verilmeyen
    her yerel koşuda K4 SESSİZCE atlıyordu. Bulunamazsa (CI, TEMP klonu) K4 yolu söyleyerek atlar. Kullanıcı adı / mutlak yol gömülmez."""
    acik = os.environ.get("PEMF_I18N_TABAN")
    if acik:
        return Path(acik)
    for ust in list(Path(kok or KOK).resolve().parents)[:4]:
        if (ust / TABAN_GORELI).is_file():
            return ust / TABAN_GORELI
    return Path.home() / "Desktop" / TABAN_GORELI


#: Klasör taşımaları (eski önek → yeni önek; C6, istem 91). TR tabanı depo DIŞINDA ve göç öncesi (eski) yollarla mühürlü: okurken çevrilir —
#: çevrilmezse taşınan dosyaların metinleri `catalog.py taban` / K-4 kıyasından SESSİZCE düşer (ölçüldü: 5 695 metnin 3 627'si).
TASINAN_ONEKLER = (
    ("apps/ui/", "frontend/ui/"),
    ("apps/web/", "frontend/web/"),
    ("dema-terapi-simülatörü/", "frontend/dema-simulator/"),
    # C8: sunucu dosyaları işe göre alt klasörlere (dosya dosya; tabanda metni olanlar)
    ("apps/backend/backend_service.py", "backend/server/src/pemf_backend/backend_service.py"),
    (
        "apps/backend/controllers/hardware_controller.py",
        "backend/server/src/pemf_backend/device/hardware_controller.py",
    ),
    ("apps/backend/database/auth_db.py", "backend/server/src/pemf_backend/security/auth_db.py"),
    ("apps/backend/database/patient_database.py", "backend/server/src/pemf_backend/database/patient_database.py"),
    ("apps/backend/database/session_manager.py", "backend/server/src/pemf_backend/session/session_manager.py"),
    ("apps/backend/database/sqlcipher_util.py", "backend/server/src/pemf_backend/database/sqlcipher_util.py"),
    ("apps/backend/database/thdb_ai_gecmisi.py", "backend/server/src/pemf_backend/database/thdb_ai_history.py"),
    ("apps/backend/database/thdb_bakim.py", "backend/server/src/pemf_backend/database/thdb_maint.py"),
    ("apps/backend/database/thdb_pii.py", "backend/server/src/pemf_backend/database/thdb_pii.py"),
    ("apps/backend/database/thdb_seans.py", "backend/server/src/pemf_backend/database/thdb_session.py"),
    ("apps/backend/database/thdb_sema.py", "backend/server/src/pemf_backend/database/thdb_schema.py"),
    ("apps/backend/database/thdb_telemetri.py", "backend/server/src/pemf_backend/database/thdb_telemetry.py"),
    (
        "apps/backend/database/treatment_history_db.py",
        "backend/server/src/pemf_backend/database/treatment_history_db.py",
    ),
    ("apps/backend/database/yedek_dosyasi.py", "backend/server/src/pemf_backend/database/backup_file.py"),
    ("apps/backend/headless_core.py", "backend/server/src/pemf_backend/headless_core.py"),
    ("apps/backend/servers/ai_approval.py", "backend/server/src/pemf_backend/ai/ai_approval.py"),
    ("apps/backend/servers/ai_client.py", "backend/server/src/pemf_backend/ai/ai_client.py"),
    ("apps/backend/servers/ai_pro_hedef.py", "backend/server/src/pemf_backend/ai/ai_pro_target.py"),
    ("apps/backend/servers/ai_router.py", "backend/server/src/pemf_backend/api/ai_router.py"),
    ("apps/backend/servers/api_server.py", "backend/server/src/pemf_backend/api/api_server.py"),
    ("apps/backend/servers/auth.py", "backend/server/src/pemf_backend/security/auth.py"),
    ("apps/backend/servers/auth_router.py", "backend/server/src/pemf_backend/api/auth_router.py"),
    ("apps/backend/servers/efield_live.py", "backend/server/src/pemf_backend/field/efield_live.py"),
    ("apps/backend/servers/entitlement.py", "backend/server/src/pemf_backend/security/entitlement.py"),
    ("apps/backend/servers/firmware_manager.py", "backend/server/src/pemf_backend/update/firmware_manager.py"),
    ("apps/backend/servers/history_router.py", "backend/server/src/pemf_backend/api/history_router.py"),
    ("apps/backend/servers/jeton.py", "backend/server/src/pemf_backend/security/token.py"),
    ("apps/backend/servers/live_state.py", "backend/server/src/pemf_backend/device/live_state.py"),
    ("apps/backend/servers/operator_tokens.py", "backend/server/src/pemf_backend/security/operator_tokens.py"),
    ("apps/backend/servers/patient_router.py", "backend/server/src/pemf_backend/api/patient_router.py"),
    ("apps/backend/servers/seans_alan_kaydi.py", "backend/server/src/pemf_backend/session/session_field_log.py"),
    ("apps/backend/servers/sensor_kaydedici.py", "backend/server/src/pemf_backend/device/sensor_recorder.py"),
    ("apps/backend/servers/session_router.py", "backend/server/src/pemf_backend/api/session_router.py"),
    ("apps/backend/servers/silme_yetkisi.py", "backend/server/src/pemf_backend/security/delete_auth.py"),
    ("apps/backend/servers/sync_worker.py", "backend/server/src/pemf_backend/network/sync_worker.py"),
    ("apps/backend/servers/system_router.py", "backend/server/src/pemf_backend/api/system_router.py"),
    ("apps/backend/servers/tunnel_manager.py", "backend/server/src/pemf_backend/network/tunnel_manager.py"),
    ("apps/backend/servers/update_manager.py", "backend/server/src/pemf_backend/update/update_manager.py"),
    ("apps/backend/servers/update_router.py", "backend/server/src/pemf_backend/api/update_router.py"),
    ("apps/backend/services/credential_manager.py", "backend/server/src/pemf_backend/security/credential_manager.py"),
    (
        "apps/backend/services/headless_db_maintenance.py",
        "backend/server/src/pemf_backend/maintenance/headless_db_maintenance.py",
    ),
    ("apps/backend/services/headless_services.py", "backend/server/src/pemf_backend/network/headless_services.py"),
    (
        "apps/backend/services/kvkk_anonimlestirme.py",
        "backend/server/src/pemf_backend/maintenance/kvkk_anonymization.py",
    ),
    ("apps/backend/services/mdns_service.py", "backend/server/src/pemf_backend/network/mdns_service.py"),
    ("apps/backend/utils/ai_rapor_ogeleri.py", "backend/server/src/pemf_backend/reports/ai_report_items.py"),
    ("apps/backend/utils/backup_recovery.py", "backend/server/src/pemf_backend/maintenance/backup_recovery.py"),
    ("apps/backend/utils/data_export.py", "backend/server/src/pemf_backend/maintenance/data_export.py"),
    ("apps/backend/utils/dongu_disi_yazim.py", "backend/server/src/pemf_backend/common/off_loop_write.py"),
    ("apps/backend/utils/encrypted_import.py", "backend/server/src/pemf_backend/security/encrypted_import.py"),
    ("apps/backend/utils/estop_mandali.py", "backend/server/src/pemf_backend/device/estop_latch.py"),
    ("apps/backend/utils/file_acl.py", "backend/server/src/pemf_backend/security/file_acl.py"),
    (
        "apps/backend/utils/firmware_yakma_penceresi.py",
        "backend/server/src/pemf_backend/device/firmware_flash_window.py",
    ),
    ("apps/backend/utils/image_domain.py", "backend/server/src/pemf_backend/ai/image_domain.py"),
    ("apps/backend/utils/klinik_asgari.py", "backend/server/src/pemf_backend/ai/clinical_min.py"),
    ("apps/backend/utils/model_downloader.py", "backend/server/src/pemf_backend/ai/model_downloader.py"),
    ("apps/backend/utils/mqtt_kimlik.py", "backend/server/src/pemf_backend/network/mqtt_id.py"),
    ("apps/backend/utils/mt_duzeltme.py", "backend/server/src/pemf_backend/database/mt_fix.py"),
    ("apps/backend/utils/panel_yayin.py", "backend/server/src/pemf_backend/ai/panel_publish.py"),
    ("apps/backend/utils/path_utils.py", "backend/server/src/pemf_backend/common/path_utils.py"),
    ("apps/backend/utils/pdf_report_generator.py", "backend/server/src/pemf_backend/reports/pdf_report_generator.py"),
    (
        "apps/backend/utils/production_config_manager.py",
        "backend/server/src/pemf_backend/common/production_config_manager.py",
    ),
    ("apps/backend/utils/profil.py", "backend/server/src/pemf_backend/database/profile.py"),
    ("apps/backend/utils/seans_durum.py", "backend/server/src/pemf_backend/session/session_status.py"),
    ("apps/backend/utils/secrets_manager.py", "backend/server/src/pemf_backend/security/secrets_manager.py"),
    ("apps/backend/utils/ses_kalitesi.py", "backend/server/src/pemf_backend/ai/sound_quality.py"),
    ("apps/backend/utils/simple_signal.py", "backend/server/src/pemf_backend/common/simple_signal.py"),
    ("apps/backend/utils/source_crypto.py", "backend/server/src/pemf_backend/security/source_crypto.py"),
    ("apps/backend/utils/stm32_kimlik.py", "backend/server/src/pemf_backend/device/stm32_id.py"),
    ("apps/backend/utils/stm32_transport.py", "backend/server/src/pemf_backend/device/stm32_transport.py"),
    ("apps/backend/utils/stm_yakma.py", "backend/server/src/pemf_backend/update/stm_flash.py"),
    ("apps/backend/utils/support_bundle.py", "backend/server/src/pemf_backend/maintenance/support_bundle.py"),
    ("apps/backend/utils/surum_uyumu.py", "backend/server/src/pemf_backend/update/version_compat.py"),
)


#: C12 (istem 145): adı İngilizceye çevrilen ve tabanda metni olan dosyalar (C6–C11 sonrası yol → bugünkü yol).
ADI_DEGISEN: dict[str, str] = json.loads(Path(__file__).with_name("renamed_files.json").read_text(encoding="utf-8"))


def guncel_yol(dosya: str) -> str:
    """Tabandaki eski depo yolu → bugünkü yol (zaten yeniyse aynen)."""
    for eski, yeni in TASINAN_ONEKLER:
        if dosya.startswith(eski):
            dosya = yeni + dosya[len(eski) :]
            break
    return ADI_DEGISEN.get(dosya, dosya)


def taban_metinleri(taban_yolu: Path) -> list[dict]:
    """TR tabanının metin kayıtları; `dosya` alanı bugünkü depo yoluna çevrilmiş."""
    taban = json.loads(Path(taban_yolu).read_text(encoding="utf-8"))
    return [
        {**m, "dosya": guncel_yol(m["dosya"]), **{k: _arac_adlari(m[k]) for k in ("metin", "ham") if m.get(k)}}
        for m in taban["metinler"]
    ]


#: C12: ekran metninin İÇİNDE anılan ve adı çevrilen araçlar (mühürlü taban eski adla durur; metnin kalanı bayt bayt aynıdır).
METINDEKI_ARAC = {"stm_yak.py": "stm_flash_cli.py", "stm_firmware_kimligi.py": "stm_firmware_id.py"}


def _arac_adlari(metin: str) -> str:
    for eski, yeni in METINDEKI_ARAC.items():
        metin = metin.replace(eski, yeni)
    return metin


#: Yüzey → katalog düzeni. "dizin": {dil}/<ad-alanı>.json (ad alanı = dosya adı, kök anahtar) · "dosya": {dil}.json (tek dosya).
KATALOGLAR = {
    "arayuz": {"kok": "frontend/ui/src/i18n", "duzen": "dizin"},
    "site": {"kok": "frontend/web/src/i18n", "duzen": "dizin"},
    "sunucu": {"kok": "backend/server/src/pemf_backend/i18n", "duzen": "dosya"},
    "launcher": {"kok": "launcher/i18n", "duzen": "dosya"},
    "dema": {"kok": "frontend/dema-simulator/src/i18n", "duzen": "dosya"},
}

#: Yüzey → izlenen kaynak dosya desenleri (git ls-files yol önekleri + uzantılar) ve dışlananlar.
YUZEYLER = {
    "arayuz": {
        # I18NI-A2.13: `frontend/ui/modules/` (Expo yerli modülleri — APK kurucu köprüsü) de arayüz yüzeyidir; Kotlin çıkarıcı YOK → yerli
        # metin JS katalogundan Intent ile gelir (kapı tools/i18n/tests/test_I18NI_android_notice_text_from_catalog.py).
        "onek": ("frontend/ui/src/", "frontend/ui/app/", "frontend/ui/auth-pages/", "frontend/ui/modules/"),
        "uzanti": (".ts", ".tsx", ".html"),
    },
    "sunucu": {
        "onek": ("backend/server/src/pemf_backend/",),
        "uzanti": (".py",),
    },
    "launcher": {
        "onek": ("launcher/app/ui/", "launcher/app/src/", "launcher/core/src/", "launcher/app/windows/"),
        "uzanti": (".html", ".rs", ".nsi"),
    },
    "site": {
        "onek": ("frontend/web/src/", "frontend/web/api/", "frontend/web/index.html"),
        "uzanti": (".ts", ".tsx", ".html"),
    },
    "dema": {
        "onek": ("frontend/dema-simulator/src/", "frontend/dema-simulator/index.html"),
        "uzanti": (".ts", ".tsx", ".html"),
    },
}
#: Hiçbir yüzeyde kaynak sayılmayanlar: testler, tür bildirimleri, i18n altyapısının KENDİ katalog dosyaları.
DISLA = re.compile(
    r"(/__tests__/|\.test\.(ts|tsx)$|\.spec\.(ts|tsx)$|\.d\.ts$|/i18n/(tr|en)(/|\.json$)|/tests?/|_test\.py$|/test_[^/]*\.py$|/pemf_backend/(config|recovery|support_cli)\.py$)"
)


def yuzey_dosyalari(yuzey: str, kok: Path | None = None) -> list[str]:
    """Yüzeyin izlenen (git) kaynak dosyaları — depo-göreli, '/' ayraçlı, sıralı. git yoksa dosya sistemi taranır."""
    kok = kok or KOK
    tanim = YUZEYLER[yuzey]
    try:
        cikti = subprocess.run(
            ["git", "-c", "core.quotepath=off", "ls-files", "-z", "--", *[o.rstrip("/") for o in tanim["onek"]]],
            cwd=kok,
            capture_output=True,
            check=True,
        ).stdout.decode("utf-8")
        yollar = [y for y in cikti.split("\0") if y]
    except Exception:
        yollar = []
        for o in tanim["onek"]:
            p = kok / o
            if p.is_file():
                yollar.append(o)
            elif p.is_dir():
                yollar += [
                    x.relative_to(kok).as_posix() for x in p.rglob("*") if x.is_file() and "node_modules" not in x.parts
                ]
    secilen = sorted({y for y in yollar if y.endswith(tanim["uzanti"]) and not DISLA.search("/" + y)})
    return secilen


def dosyanin_yuzeyi(yol: str) -> str | None:
    y = yol.replace("\\", "/")
    for ad, tanim in YUZEYLER.items():
        if any(y.startswith(o) for o in tanim["onek"]) and y.endswith(tanim["uzanti"]):
            return ad
    return None


# ── Katalog ─────────────────────────────────────────────────────────────────────────────────────────────────


#: Ad alanı → katalog dosyası gövdesi (C12: dosya adı İngilizce, anahtar aynen). Tabloda olmayan ad alanı dosyasıyla aynı adı taşır.
AD_ALANI_DOSYASI: dict[str, dict[str, str]] = {
    k: v
    for k, v in json.loads(Path(__file__).with_name("namespaces.json").read_text(encoding="utf-8")).items()
    if not k.startswith("_")
}


def katalog_yolu(yuzey: str, dil: str, ad_alani: str, kok: Path | None = None) -> Path:
    """Dizin düzeninde bir ad alanının katalog dosyası (`hasta` → `…/tr/patient.json`)."""
    dosya = AD_ALANI_DOSYASI.get(yuzey, {}).get(ad_alani, ad_alani)
    return (kok or KOK) / KATALOGLAR[yuzey]["kok"] / dil / f"{dosya}.json"


def katalog_dosyalari(yuzey: str, dil: str, kok: Path | None = None) -> dict[str, Path]:
    """{ad_alanı | "": dosya yolu}. "dizin" düzeninde ad alanı = dosya adı (`namespaces.json` dışında); "dosya" düzeninde tek anahtar ""."""
    kok = kok or KOK
    t = KATALOGLAR[yuzey]
    taban = kok / t["kok"]
    if t["duzen"] == "dizin":
        d = taban / dil
        ters = {dosya: ad for ad, dosya in AD_ALANI_DOSYASI.get(yuzey, {}).items()}
        return dict(sorted((ters.get(p.stem, p.stem), p) for p in d.glob("*.json"))) if d.is_dir() else {}
    p = taban / f"{dil}.json"
    return {"": p} if p.exists() else {}


def json_oku(yol: Path) -> dict:
    return json.loads(Path(yol).read_text(encoding="utf-8"))


def katalog_yukle(yuzey: str, dil: str, kok: Path | None = None) -> dict:
    """İç içe katalog. "dizin" düzeninde {ad_alanı: içerik} birleşimi (anahtar `adalani.x.y`)."""
    sonuc: dict = {}
    for ns, yol in katalog_dosyalari(yuzey, dil, kok).items():
        icerik = json_oku(yol)
        if ns:
            sonuc[ns] = icerik
        else:
            sonuc.update(icerik)
    return sonuc


def duzlestir(d: dict, onek: str = "") -> dict[str, str]:
    """{'a': {'b': 'x'}} → {'a.b': 'x'}. Yaprak dizgi değilse (sayı / liste) değer str'e çevrilmez — kapı bunu ayrıca yakalar."""
    duz: dict[str, str] = {}
    for k, v in d.items():
        tam = f"{onek}.{k}" if onek else str(k)
        if isinstance(v, dict):
            duz.update(duzlestir(v, tam))
        else:
            duz[tam] = v
    return duz


COGUL_SONEKLERI = ("_zero", "_one", "_two", "_few", "_many", "_other")


def cogul_koku(anahtar: str) -> str | None:
    for s in COGUL_SONEKLERI:
        if anahtar.endswith(s):
            return anahtar[: -len(s)]
    return None


#: i18next v4 dili için gereken çoğul biçimleri (CLDR): tr ve en ikisi de one / other.
COGUL_BICIMLERI = {"tr": ("_one", "_other"), "en": ("_one", "_other")}

YER_TUTUCU = re.compile(r"\{\{\s*-?\s*([A-Za-z_][\w.]*)\s*(?:,[^}]*)?\}\}")


def yer_tutuculari(metin) -> set[str]:
    return set(YER_TUTUCU.findall(str(metin))) if isinstance(metin, str) else set()


def yer_tutucu_normal(metin: str) -> str:
    """Yer tutucu ADLARI yok sayılarak karşılaştırma için: `{{gun}}` ≡ `{{days}}` → `{{}}` (göçte anlamlı ad verilir, metin aynı kalır)."""
    return YER_TUTUCU.sub("{{}}", str(metin))


#: Kaynakta katalog anahtarı kullanımı: t("…") / t('…') / i18n.t("…") / ceviri.t("…") / kritikMetin("…") / lang::t("…") / t_ile("…" /
#: tf("…") / data-i18n="…" / <Trans i18nKey="…"> (zengin metin, I18N-P1) / NSIS $(PEMF_…) — ilk argüman DEĞİŞMEZ dizgi (dinamik anahtar K-3 izin listesinde). TEK KAYNAK: araçlar
#: (`catalog.py taban`) ve kapılar (`tools/testkit/src/pemf_testkit/i18n_helper.py`).
ANAHTAR_KULLANIMI = re.compile(
    r"""(?:\b(?:t|tf|kritikMetin|t_ile)|\bi18n\.t|\bceviri\.t|\blang::t|\blang::t_ile)\(\s*["']([A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)+)["']"""
    r"""|(?:data-i18n(?:-[a-z]+)?|\bi18nKey)=\{?["']([A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)+)["']"""
    r"""|\$\(PEMF_([A-Za-z0-9_]+)\)"""
)


def kullanilan_anahtarlar(metin: str) -> set[str]:
    sonuc = set()
    for m in ANAHTAR_KULLANIMI.finditer(metin):
        if m.group(1) or m.group(2):
            sonuc.add(m.group(1) or m.group(2))
        elif m.group(3):
            sonuc.add("nsis." + m.group(3).replace("_", "."))
    return sonuc


def anahtar_kullanilabilir(anahtar: str, duz: dict[str, str]) -> bool:
    """Anahtar katalogda var mı (çoğul anahtar `x` için `x_one` / `x_other` de sayılır)."""
    if anahtar in duz:
        return True
    return any(anahtar + s in duz for s in COGUL_SONEKLERI)


# ── Doğal dil sezgisi (pull_ts.cjs::dogalMi ile AYNI kural) ──────────────────────────────────────────────────

TR_HARF = re.compile(r"[çğıöşüÇĞİÖŞÜâîûÂÎÛ]")
_HARF = re.compile(r"[^\W\d_]")
_HARF2 = re.compile(r"[^\W\d_]{2,}")


def _alnum_mi(c: str) -> bool:
    return c.isalpha() or c.isdigit()


def dogal_mi(ham) -> bool:
    s0 = str(ham).strip()
    if len(s0) < 2 or not _HARF.search(s0):
        return False
    ilk = s0[0]
    sus = (not _alnum_mi(ilk) and not ilk.isspace() and ilk not in "\"'`([{</\\#@$_.-") or s0[-1] in "✓✔✗✕…!?"
    i, j = 0, len(s0)
    while i < j and not _alnum_mi(s0[i]):
        i += 1
    while j > i and not _alnum_mi(s0[j - 1]):
        j -= 1
    s = s0[i:j] or s0
    if sus and _HARF2.search(s):
        return True
    if TR_HARF.search(s):
        if re.fullmatch(
            r"[\w.\-/\\:çğıöşüÇĞİÖŞÜ]+\.(tsx?|jsx?|json|py|rs|md|png|jpe?g|pdf|csv|zip|exe|log|db)", s, re.I
        ):
            return False
        return True
    if re.match(r"^[a-z][a-z0-9+.\-]*://", s, re.I) or re.match(r"^(mailto|tel|data|blob):", s, re.I):
        return False
    if re.fullmatch(r"/[\w\-./:{}?=&%]*", s):
        return False
    if re.fullmatch(r"[\w\-]+/[\w\-+.]+(;.*)?", s) and not re.search(r"\s", s):
        return False
    if re.fullmatch(r"#[0-9a-f]{3,8}", s, re.I) or re.match(r"^(rgba?|hsla?)\(", s, re.I):
        return False
    if re.fullmatch(r"[\w.\-]+@[\w.\-]+", s):
        return False
    if re.fullmatch(r"[A-ZÇĞİÖŞÜ]{3,}[.!?…:]", s0):  # "UYARI:", "DURDURULUYOR…" (sabit adı değil, noktalamalı vurgu)
        return True
    if re.fullmatch(r"[A-Z0-9_]+", s):
        return False
    if re.fullmatch(r"[a-z][A-Za-z0-9_]*", s):
        return False
    if re.fullmatch(r"[a-z0-9]+([_\-.:][a-z0-9]+)+", s, re.I) and not re.search(r"\s", s):
        return False
    if re.fullmatch(r"[\d\s.,:;%+\-*/()=<>xX°]+[a-zA-Zµ°%]{0,3}", s):
        return False
    if re.fullmatch(r"(mT|Hz|kHz|MHz|ms|sn|dk|sa|°C|µT|uT|V/m|mA|A|V|W|kg|g|mm|cm|m|px|dp|pt|em|rem|vh|vw|fr|%)", s):
        return False
    if re.search(r"\s", s):
        sozcuk = [w for w in re.split(r"\s+", s) if _HARF2.search(w)]
        return len(sozcuk) >= 2 or bool(re.match(r"[A-ZÇĞİÖŞÜ]", s))
    if re.fullmatch(r"[A-ZÇĞİÖŞÜ][a-zçğıöşü]{2,}[.!?…:]?", s):
        return True
    return False


_KATLA = str.maketrans(
    {
        "ç": "c",
        "ğ": "g",
        "ı": "i",
        "ö": "o",
        "ş": "s",
        "ü": "u",
        "Ç": "C",
        "Ğ": "G",
        "İ": "I",
        "Ö": "O",
        "Ş": "S",
        "Ü": "U",
        "â": "a",
        "î": "i",
        "û": "u",
    }
)


def anahtar_parcasi(metin: str) -> str:
    """Öneri anahtar parçası — ASCII camelCase, ilk 4 sözcük (pull_ts.cjs::anahtarParcasi ile aynı)."""
    s = YER_TUTUCU.sub(" ", str(metin)).translate(_KATLA)
    s = re.sub(r"[^A-Za-z0-9 ]+", " ", s).strip()
    soz = [w for w in s.split() if w][:4]
    if not soz:
        return "metin"
    return "".join(
        w[:1].lower() + w[1:].lower() if i == 0 else w[:1].upper() + w[1:].lower() for i, w in enumerate(soz)
    )


def tek_satir(s: str) -> str:
    return re.sub(r"\s+", " ", str(s)).strip()


#: Düzenli ifade değişmezi bu karakterlerden SONRA başlar (bölme işareti değil). `<` / `>` YOK: TSX kapanış etiketi `</Text>`.
_REGEX_ONCESI = set("(,=:[!&|?{};+-*%~^\n")


def ts_yorumsuz(s: str) -> str:
    """TS / TSX / JS yorumlarını soyar — DİZGİYİ YORUM SAYMAZ (I18NI-A2.5). Konum korunur: yorum karakterleri boşluk, satır sonları kalır.

    `re.sub(r"/\\*.*?\\*/", …, re.S)` dizgideki `/*`'ı (`input.accept = 'image/*'`) yorum başlangıcı sayıp bir SONRAKİ `*/`'a kadar KODU
    yutuyordu (ölçüldü: AiHubScreen 1024 kod satırı / 100 çeviri çağrısı K-3 ve K-5'e görünmüyordu). Kurallar: `'…'` / `"…"` aynı satırda
    kapanmazsa dizgi değildir (JSX metnindeki kesme işareti: `Wi-Fi'de`); şablon `` `…` `` içindeki `${…}` atlanır; `/` önceki anlamlı
    karakter bir işleç / ayraçsa düzenli ifade değişmezidir (aynı satırda kapanır)."""
    out = list(s)
    n = len(s)
    i = 0
    while i < n:
        c = s[i]
        nx = s[i + 1] if i + 1 < n else ""
        if c == "/" and nx == "/":
            j = s.find("\n", i)
            j = n if j < 0 else j
            for k in range(i, j):
                out[k] = " "
            i = j
            continue
        if c == "/" and nx == "*":
            j = s.find("*/", i + 2)
            j = n if j < 0 else j + 2
            for k in range(i, j):
                if out[k] != "\n":
                    out[k] = " "
            i = j
            continue
        if c in "\"'":
            j = i + 1
            while j < n and s[j] not in (c, "\n"):
                j += 2 if s[j] == "\\" else 1
            i = j + 1 if j < n and s[j] == c else i + 1
            continue
        if c == "`":
            j = i + 1
            while j < n and s[j] != "`":
                if s[j] == "\\":
                    j += 2
                elif s[j] == "$" and j + 1 < n and s[j + 1] == "{":
                    derinlik, j = 1, j + 2
                    while j < n and derinlik:
                        derinlik += {"{": 1, "}": -1}.get(s[j], 0)
                        j += 1
                else:
                    j += 1
            i = j + 1
            continue
        if c == "/":
            k = i - 1
            while k >= 0 and s[k] in " \t":
                k -= 1
            if k < 0 or s[k] in _REGEX_ONCESI or s[max(0, k - 5) : k + 1] == "return":
                j, sinif = i + 1, False
                while j < n and s[j] != "\n":
                    if s[j] == "\\":
                        j += 2
                        continue
                    if s[j] == "[":
                        sinif = True
                    elif s[j] == "]":
                        sinif = False
                    elif s[j] == "/" and not sinif:
                        break
                    j += 1
                if j < n and s[j] == "/":
                    i = j + 1
                    continue
        i += 1
    return "".join(out)
