# -*- coding: utf-8 -*-
"""PAKET İÇİ YOLLAR — TEK TABLO (C0 · Y364 · PLAN-C §b C0-2).

Donmuş EXE'de (`PEMF_Backend/_internal/` = `sys._MEIPASS`) neyin NEREDE durduğunu söyleyen tek kaynak. İki taraf AYNI sabitleri okur:
  * derleme: `tools/build/PEMF_Backend_onedir.spec` (datas HEDEFLERİ) + kod koruma zinciri (`tools/build/package_contract.py` üzerinden)
  * çalışma anı: `ai/model_downloader.py` · `common/translate.py` · `common/path_utils.py` · `api/api_server.py`

NEDEN: C planı kaynak klasörlerini taşıyacak. Eskiden spec bazı hedefleri KAYNAK yolundan türetiyordu (`os.path.relpath(root, project_path)`)
→ kaynak taşınınca paket içi yol SESSİZCE değişir, sahadaki başlatıcı (`_internal/frontend/dist/index.html`, `_internal/bin/mosquitto`) ve
çalışma anı okuyucusu eski yolu arar. Paket içi yol artık kaynak düzeninden BAĞIMSIZ sabittir; değişmesi bilinçli bir karardır ve
`tools/ci/package_path_base.json` (paket yol tabanı) farkı İZİN LİSTESİ olmadan kabul etmez.

⚠️ Bu modül içe aktarma YAPMAZ (yalnız sabit): derleme araçları onu dosya yolundan yükler (`package_contract.py`), ürün
`pemf_backend.common.package_paths` olarak toplar. Değer değiştirmek = paket içi yol değiştirmek = sahadaki güncelleme uyumu (PLAN-C §b tablo) yeniden kanıtlanır.
Kapı: tools/ci/tests/test_C0_package_contract_one_table.py
"""

# Kod koruması uygulanan birinci taraf paket (PYZ DIŞI; diskte yalnız `.pyd` / `.pyenc`). C9 (Y366-1): eski adı `ai_hub`.
KORUMALI_PAKET = "pemf_ai"
# C9 MEZAR TAŞI (PLAN-C §b 5b): korumalı paketin 2.4.x'e kadarki adı. Bu sürümde pakette YOK; app sınırında (`make_base_zip.APP_ROOTS`) KALIR ki
# sahadaki kurulumda duran `_internal/ai_hub` güncellemede yedeğe taşınsın — kalırsa eski .pyd'ler diskte ve içe aktarılabilir durur.
ESKI_KORUMALI_PAKET = "ai_hub"
# Model VERİ ad alanı: ağırlık adları (`ai_hub/<modül>/<dosya>` — `ai_models/` ağacı, model zipleri, `ai_models_sha256.json` anahtarları).
# Kod paketinin adı DEĞİLDİR ve C9'da DEĞİŞMEDİ: değişseydi sahadaki ~2,5 GB model yeniden inerdi. Modülün YANINDAKİ dosyaya
# `ai/model_downloader.py:modul_yani_yolu` çevirir.
MODEL_AD_ALANI = "ai_hub"
# C12: model adındaki modül klasörü → kod klasörü. Ad (`ai_hub/odak/veri/…`) manifestte, model zip'lerinde ve sahadaki diskte AYNEN kalır;
# kodun klasörü İngilizcedir. Yeni modülde ikisi aynı adı taşır, buraya satır EKLENMEZ.
MODEL_KOD_KLASORU = {
    "inference_em_fantom": "inference_em_phantom",
    "inference_paper_dilek_hoca": "inference_scratch_assay",
    "odak/veri": "focus/data",
}


def _onek_cevir(alt_yol: str, tablo: dict[str, str]) -> str:
    for eski, yeni in tablo.items():
        if alt_yol == eski or alt_yol.startswith(eski + "/"):
            return yeni + alt_yol[len(eski) :]
    return alt_yol


def kod_klasoru(model_alt_yolu: str) -> str:
    """Model adının `ai_hub/` sonrası (`odak/veri/x.npz`) → korumalı paketteki yeri (`focus/data/x.npz`)."""
    return _onek_cevir(model_alt_yolu, MODEL_KOD_KLASORU)


def model_klasoru(kod_alt_yolu: str) -> str:
    """Korumalı paketteki yer (`focus/data/x.npz`) → model adının `ai_hub/` sonrası (`odak/veri/x.npz`)."""
    return _onek_cevir(kod_alt_yolu, {kod: ad for ad, kod in MODEL_KOD_KLASORU.items()})


# Web arayüzü (FastAPI '/' + başlatıcının "kurulum sağlam mı" denetimi `flow.rs` → `_internal/frontend/dist/index.html`).
FRONTEND_DIST = "frontend/dist"
# DEMA simülatörü (FastAPI '/simulator'). APP katmanı (`make_base_zip.APP_ROOTS` `_internal/dema-simulator`): DEPS'te dururken simülatördeki
# tek satırlık düzeltme sahada ~1,49 GB indirtirdi.
DEMA_DIST = "dema-simulator/dist"
# 2.4.3 ve öncesinin adı (DEPS katmanı). Sunucu bunu 2.4.4 boyunca ikinci sırada okur; bir sonraki yayında silinir.
ESKI_DEMA_DIST = "dema-terapi-simülatörü/dist"
# DI2 (istem 98 · Y436): dijital ikiz — öğrencinin çevrimdışı derlemesi (FastAPI '/ikiz'). APP katmanı (`make_base_zip.APP_ROOTS`
# `_internal/ikiz`). Kaynak `frontend/digital-twin/dist` varsa ve `ikiz-paketi.json` tutarsa gömülür; yoksa pakette yok.
IKIZ_DIST = "ikiz/dist"
# Y809 (2.4.5): kart yazılımı uyum kuralı (`firmware_uyum.json`) + kuralın önerdiği imaj (`firmware-images/<ad>.bin`) — internetsiz klinikte de
# kart denetlenir ve güncellenir (`update/firmware_manager.paket_kurali`). APP katmanı: DEPS'te dursaydı her kural değişikliği sahada ~1,4 GB
# indirtirdi. Kaynakta ikisi `assets/release/` altındadır (KAYNAK_DIZINI).
KART_YAZILIMI = "board_firmware"
# C6 (istem 91): paket içi yol → kaynaktaki DERLEME ÇIKTISI (depo köküne göre). Kaynaktan koşan sunucu (`path_utils.packaged_resource_path`,
# yalnız donmamış kip) ve derleme tarafı (`package_contract.URETILEN_GIRDILER`) AYNI tabloyu okur → kök `frontend/dist` aynası kalktı:
# ayna bayatladığında kaynaktan koşan sunucu ESKİ arayüzü sunardı. Donmuş EXE bu tabloyu HİÇ kullanmaz.
KAYNAK_KARSILIGI = {
    FRONTEND_DIST: "frontend/ui/dist",
    DEMA_DIST: "frontend/dema-simulator/dist",
}
# C8: paket içi üst klasör → kaynaktaki yeri (izlenen girdiler; paket HEDEFİ değişmez). Donmuş EXE bu tabloyu HİÇ kullanmaz.
KAYNAK_DIZINI = {
    "config": "backend/server/config",
    "bin": "backend/server/bin",
    "moduller": "backend/server/modules",
    KORUMALI_PAKET: "backend/ai/src/pemf_ai",
    "board_firmware": "assets/release",
}
# Model bütünlük manifesti (D3.48) — korumalı paketin dizininde (APP katmanı).
MODEL_MANIFESTI = KORUMALI_PAKET + "/ai_models_sha256.json"
# Gömülü / çekirdek model ağacı (`assets/models/ai_models/**`).
AI_MODELLERI = "ai_models"
# Sunucu çeviri katalogları (`common/translate.py`).
I18N = "i18n"
# Sürüm dosyaları (başlatıcı `install::kurulu_surum` → `_internal/VERSION`; `path_utils.get_app_version`).
SURUM_DOSYASI = "VERSION"
FRONTEND_SURUM_DOSYASI = "frontend_version.json"
# Y840: paketin kökündeki tek dosya → kaynaktaki yeri (paket HEDEFİ değişmez: eski başlatıcılar `_internal/VERSION` okur). Donmuş EXE bu
# tabloyu HİÇ kullanmaz.
KAYNAK_DOSYASI = {
    SURUM_DOSYASI: "tools/version/VERSION",
    FRONTEND_SURUM_DOSYASI: "tools/version/frontend_version.json",
}
# Yapılandırma şablonları (credentials HARİÇ) · dağıtım profilleri (APP kökü).
CONFIG = "config"
DEPLOY = "deploy"
# İkililer: mosquitto (başlatıcı güvenlik duvarı kuralı `firewall.rs` → `_internal\bin\mosquitto\mosquitto.exe`) · cloudflared · nssm.
MOSQUITTO = "bin/mosquitto"
CLOUDFLARED = "bin/cloudflared"
NSSM = "bin/nssm"
# Kaynak şifreleme parolası (`_internal/_static_password.py`, `source_crypto.read_password` İLK arar).
STATIK_PAROLA = "_static_password.py"
