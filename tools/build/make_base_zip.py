# Author: mertaygn, cglrgrkn
# base paketlerini frozen backend'den kur + YAPI DOGRULA (client-kirmasin).
#
# KATMANLI PAKET (2026-08-08, sahip karari "en profesyonel hali"):
#   Eskiden tek base.zip (~1,25 GB) vardi ve TEK SATIRLIK bir yazi degisikligi bile her klinige
#   1,25 GB indiriyordu. Olculdu: paketin ~1,19 GB'i HIC DEGISMEYEN bagimliliklar (torch 271 MB,
#   xgboost 137, cv2 111, llvmlite 85, ffmpeg 84, scipy 63, mosquitto/cloudflared 60...),
#   yalniz ~68 MB'i bizim kodumuz (exe + pemf_ai .pyd + web arayuzu). Paket ikiye bolundu:
#     base-app.zip   ~68 MB   -> HER surumde degisir (bizim kod)
#     base-deps.zip  ~1,19 GB -> yalniz requirements degisince
#   Siradan bir surum artik 1,25 GB yerine ~68 MB iner.
#
# KENDINI TANIMLAYAN SINIR: app zip'i kendi koklerini `_app_roots.json` icinde tasir. Launcher
# app katmanini guncellerken DISKTEKI eski marker'i okur, o kokleri SILER, sonra yeni app'i acar.
# Boylece yeni surumde KALDIRILAN dosyalar (eski .pyd, eski web bundle parcalari) diskte yasamaz
# ve sinir degisirse launcher'i elle guncellemek gerekmez.
#
# Yapi: zip koku = PEMF_Backend/  (launcher runtime/'e acar -> runtime/PEMF_Backend/PEMF_Backend.exe)
# _internal/ai_models HARIC (profil-zip'lerinde ayri). ZIP_STORED.
#
# TASINABILIR: tum yollar bu scriptin konumundan turetilir; hard-code C:\ YOK.
# Kullanim:  python make_base_zip.py [DIST_YOLU] [--monolith]
#
# ⚠️ DENETIM 2026-08-09 (ENGEL) — TEK SURUM, TEK YAZILIM (TARIHSEL; 1.9.48'de asildi).
# `--monolith` ESKIDEN OPSIYONELDI ve yorumda "normalde GEREKMEZ" yaziyordu. Sonuc olculdu:
# yayindaki base.zip ile base-app+base-deps 53 dosyada FARKLIYDI — PEMF_Backend.exe DAHIL.
# Yani ayni surum numarasi altinda IKI FARKLI YAZILIM dagitiliyordu:
#     client <=1.9.12  -> `runtimes`/`base` okur -> ESKI (bayat) backend
#     client >=1.9.13  -> `layers` okur          -> YENI backend
# O gun cozum monolith'i VARSAYILAN yapmakti.
# ⚠️ D4.32 (B-9.5 · B-11.4): 1.9.48'de (2026-09-11, sahip karari) tek-parca base.zip KALICI olarak YAYINLANMAZ oldu —
# canli manifestte `runtimes` bos, v1 `base` yok. Varsayilan o karardan beri TERSTI: bayraksiz kosu 1,5 GB'lik base.zip
# uretiyor, docs/BUILD.md'yi harfiyen izleyen operator onu da yuklemeye yoneliyordu. Artik VARSAYILAN YALNIZ katmanlardir ve
# PASS'ten sonra DISKTEKI bayat base.zip SILINIR (`gh release upload *.zip` jokeri onu gormesin). `--monolith` yalniz
# bilincli inceleme icindir: o zaman base.zip katmanlarla AYNI kumeden uretilir ve `base.zip == app+deps` dogrulanir.
# `--no-monolith` geriye uyum icin kabul edilir (artik varsayilan). Kapi: tools/build/tests/test_monolith_not_default_runtimes_empty_D432.py
import hashlib
import io
import json
import os
import shutil
import sys
import tempfile
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
GUII = os.path.dirname(os.path.dirname(HERE))
# 18K K4: sır taraması tek kaynaktan; gömülü Python (._pth) betik dizinini sys.path'e KENDİLİĞİNDEN eklemez.
sys.path.insert(0, HERE)
import embedded_values_gate  # noqa: E402 — GK6 YENI-A1
import package_secrets  # noqa: E402
import stlink_pack as stlink_paket  # noqa: E402 — OF1c: acik lisansli kart yazilimi yakicisi st-flash (deps katmani)
import stm32prog_pack  # noqa: E402 — OF1 b: kart yazilimi yakicisi (deps katmani)
from package_contract import KORUMALI_PAKET, KORUMALI_UZANTILAR  # noqa: E402 — C0: korumali paket adi TEK sabitten

# Bulgu satırları Türkçe / "—" taşır: OEM 857 / cp1252 konsolda `print` UnicodeEncodeError ile düşmesin (make_manifest ile aynı).
for _akis in (sys.stdout, sys.stderr):
    try:
        _akis.reconfigure(encoding='utf-8', errors='replace')
    except Exception:  # noqa: BLE001
        pass
_args = [a for a in sys.argv[1:] if not a.startswith('--')]
# D4.32: tek-parca monolit YALNIZ acik `--monolith` ile (1.9.48'den beri YAYINLANMAZ); `--no-monolith` = varsayilan.
MONOLITH = '--monolith' in sys.argv
DIST = _args[0] if _args else os.environ.get('PEMF_DIST') or os.path.join(GUII, 'PEMF_BUILD', 'dist', 'PEMF_Backend')
PARENT = os.path.dirname(DIST)  # arcname'e PEMF_Backend/ oneki gelsin
# ⚠️ DENETIM 2026-08-15: cikti dizini SABITTI ve testler betigi gercek `assets/release/`
# uzerinde kosuyordu; test fixture'i YAYIN ZIPLERINI gecici olarak EZIP sonra geri yaziyordu.
# Bu, yukleme/yayin ile AYNI ANDA test kosulursa bozuk asset yayinlanmasina yol acabilir
# (bu turda gercekten yakalandi: 1,4 GB'lik base-deps yuklenirken test kosulacakti).
# `PEMF_PKG_OUT` ile cikti yonlendirilebilir -> testler tmp_path'e yazar, yayin dosyalarina
# HIC dokunmaz. Varsayilan davranis degismedi.
OUTDIR = os.environ.get('PEMF_PKG_OUT') or os.path.join(GUII, 'assets', 'release')
os.makedirs(OUTDIR, exist_ok=True)
OUT_APP = os.path.join(OUTDIR, 'base-app.zip')
OUT_DEPS = os.path.join(OUTDIR, 'base-deps.zip')
# LN L10 (ortak build kimligi): bu kosunun IKI katmaninin sha'lari — make_manifest muhurlerken ikisinin AYNI kosudan geldigini
# bununla olcer. Katmanlarin ICINE yazilmaz: deps sha'si (paket belirlenimciligi) her yayinda degisir, kliniklere 1,4 GB indirtirdi.
OUT_SET = os.path.join(OUTDIR, 'base-katman-seti.json')
OUT_MONO = os.path.join(OUTDIR, 'base.zip')
SCRIPTS = os.path.join(GUII, 'backend', 'server', 'scripts')
EXCLUDE = 'pemf_backend/_internal/ai_models/'  # kucuk-harf karsilastirma

# ── CEKIRDEGE ALINAN ORTAK MODEL (2026-08-10, sahip karari) ──────────────────────────────────
# `inference_cat_organ` (3 ONNX, ~200 MB) AI Pro'nun ORGAN LOKALIZASYONUNU calistirir ve
# `home.zip` icindeydi. Bu yuzden "Veteriner" profili "Ev Sahibi"ne BAGIMLIYDI: vet-only kurmak
# isteyen kullanici gereksiz ~503 MB indirmek zorunda kaliyordu.
#
# Dogru cozum, ORTAK modeli profil paketinden cikarip CEKIRDEGE almaktir — kullaniciyi istemedigi
# profili kurmaya zorlamak degil. Boylece profiller arasi bagimlilik TAMAMEN kalkar.
#
# ⚠️ NEDEN DEPS KATMANI: app katmani HER surumde iner (~71 MB). 200 MB'lik modeli oraya koymak
# siradan bir yayini 271 MB'a cikarirdi. Modeller seyrek degisir → yerleri DEPS katmanidir
# (yilda birkac kez). `_app_katmaninda_mi` bu yolu app'e ALMAZ, dolayisiyla deps'e duser.
CORE_MODELS = ('pemf_backend/_internal/ai_models/ai_hub/inference_cat_organ/',)
ADD_SCRIPTS = [
    'setup_services.ps1',
    'start_hotspot.ps1',
    # 2026-09-10: hotspot keep-alive gorevini KULLANICI kapsaminda kurar. Bu betik olmadan
    # launcher ile kurulan makineler gorevi hic almiyordu (yalniz Inno/servis yolu kuruyordu)
    # -> hotspot dusunce geri gelmiyor, ESP bobinleri (6-8) baglanamiyordu.
    'install_hotspot_task.ps1',
    'pemf_footprint.ps1',
    'pemf_teardown.ps1',
    'pemf_uninstall_all.ps1',
]
# TA (i) · sahip 19-11 (OYZ4): LISANS DAGITIMI — atif envanteri (NOTICE) + kopyleft TAM metinleri kurulu uygulamanin yaninda
# (`PEMF_Backend/THIRD_PARTY_LICENSES.md` + `PEMF_Backend/licenses/`). LGPL bilesenleri (pi-heif icindeki libheif / libde265 DLL'leri,
# soxr, zeroconf) IKILI olarak dagitiliyor → lisans metni ikiliyle birlikte gitmeli; eskiden yalniz depodaydi. Kaynak depo koku
# (`tools/release/license_inventory.py` uretir). Dosya YOKSA paketleme DURUR (sessizce metinsiz paket yayinlanmaz). APP katmani:
# envanter her bagimlilik / crate degisikliginde degisir — DEPS'te olsaydi her degisiklik kliniklere ~1,5 GB indirtirdi.
# Baslatici kurucusu ayni dosyalari `launcher/app/tauri.conf.json::bundle.resources` ile kurulum dizinine koyar.
# Kapi: tools/build/tests/test_OYZ4_TA_license_texts_in_pack_and_setup.py.
# Adlar PAKET İÇİ yoldur; depodaki yer `_lisans_kaynagi` (Y366-9 + Y802: hepsi `docs/licenses/` altında; pakette envanter EXE'nin yanında, metinler `licenses/` içinde KALIR).
LISANS_DOSYALARI = ['THIRD_PARTY_LICENSES.md', 'licenses/GPL-3.0.txt', 'licenses/LGPL-2.1.txt', 'licenses/LGPL-3.0.txt']

# ── APP KATMANI SINIRI ────────────────────────────────────────────────────────────────────────
# Bizim urettigimiz, HER surumde degisen seyler. Geri kalan her sey deps'tir.
# NOT: backend/server/src/pemf_backend/ backend/server/src/pemf_backend/database/ backend/server/src/pemf_backend/ ayri dizin olarak GORUNMEZ — PyInstaller onlari .pyc olarak
# PEMF_Backend.exe'nin icine gomer; bu yuzden exe app katmanindadir.
APP_ROOTS_FILE = 'PEMF_Backend/_app_roots.json'
APP_ROOTS = [
    'PEMF_Backend/PEMF_Backend.exe',
    'PEMF_Backend/_internal/pemf_ai',
    # C9 · Y2 "AD ALANI YAYINI" MEZAR TASI (Y366-1 · PLAN-C §b 5b): korumali paketin ESKI adi. Bu surumde pakette YOK → baslatici
    # yerlestirmede ATLAR (`if !src.exists() continue`), ama yedekleme adimi sahadaki kurulumda duran `_internal/ai_hub`i yedege TASIR.
    # Listeden dusurulurse eski .pyd'ler kurulumda KALIR (sinir disi) ve ice aktarilabilir durur. Geri almada yedekten geri konur.
    # En az iki yayin daha KALIR. Literal kalmali: upgrade_drill.rs + D4.29 kapisi listeyi metinden okur; deger
    # `package_contract.ESKI_KORUMALI_PAKET`e kapida baglanir. Kapi: tools/ci/tests/test_C0_app_roots_next_root_Y1.py
    'PEMF_Backend/_internal/ai_hub',
    'PEMF_Backend/_internal/frontend',
    # DI2 (istem 98 · Y436): dijital ikiz (ogrencinin cevrimdisi derlemesi, '/ikiz') APP katmaninda — DEPS'e duserse her ikiz surumu
    # sahada ~1,4 GB indirtirdi. Pakette yoksa (ikiz kabul edilmeden once) baslatici koku atlar (mezar tasi deseni).
    'PEMF_Backend/_internal/ikiz',
    # DEMA simulatoru ('/simulator'). 2.4.3'e dek DEPS'teydi (`_internal/dema-terapi-simülatörü`): simulatordeki tek satirlik duzeltme
    # kliniklere ~1,49 GB indirtirdi.
    'PEMF_Backend/_internal/dema-simulator',
    # ⚠️ SURUM DOSYASI APP KATMANINDA OLMALI (2026-08-09 denetimi, Tier 3 tatbikati bulundu).
    # `_internal/VERSION` app kokleri arasinda DEGILDI → deps'e dusuyordu. Sonuc: siradan bir
    # yayin (yalniz app katmani, ~71 MB) surum dosyasini TAZELEMIYORDU. Launcher'in
    # `install::kurulu_surum()`u tam bu dosyayi okur; yani cihaz aylarca eski bir surum numarasi
    # bildirebilir ve GERI CAGIRMA (`min_supported_version`) yanlis surume bakar — duzeltilmis
    # bir cihaz "destek disi" sanilip zorla guncellenir ya da tersi. Surum, tanimi geregi APP'e
    # aittir. Bkz. launcher/core/tests/upgrade_drill.rs::surum_dosyasi_APP_katmaninda.
    'PEMF_Backend/_internal/VERSION',
    # E-stop bulut-aynasi provizyonu: 18K K4 · Y38 (sahip) ile ARTIK PAKETE GOMULMEZ (spec eklemez; sir taramasi
    # `package_secrets` gorurse FAIL). Kok listede KALIR: launcher app guncellemesinde kokleri silip yeniden acar →
    # onceki surumlerin gomdugu dosya sahadan da kalkar. (Eski not, 2026-08-19: APP katmanina aitti; DEPS'e duserse
    # her degisiklik 1,4 GB indirtirdi.)
    'PEMF_Backend/_internal/data/cloud_mqtt_provision.json',
    # Dagitim profilleri (2026-08-22, olculerek bulundu): PEMF_ALLOWED_HOSTS eklenince deps
    # sha'si degisti — Range-merkezi-dizin kiyasi 6154 dosyadan yalniz 3 deploy/*.env'in
    # farkli oldugunu gosterdi. Bu dosyalar BIZIM yapilandirmamizdir ve surumle degisir →
    # VERSION/provision emsaliyle APP katmanina aittir. DEPS'te kalsalardi her profil
    # degisikligi kliniklere 1,4 GB indirtirdi (katmanli paketin varlik sebebi bozulur).
    'PEMF_Backend/_internal/deploy',
    # Frontend OTA surum dosyasi (2026-09-05, AYNI yontemle olculdu: Range-merkezi-dizin kiyasi
    # 7021 dosyadan YALNIZ BUNUN farkli oldugunu gosterdi — 7020 girdi bayt-bayt ayniydi).
    # `sync_versions.ps1` bunu versions.json->frontendOta'dan HER yayinda yazar; VERSION'in
    # ikizidir (backend/server/src/pemf_backend/common/path_utils.py surumu once VERSION'dan, sonra BURADAN okur). DEPS'te
    # kaldigi surece frontendOta her degistiginde 1,49 GB'lik deps katmani "bayat" gorunur ve
    # HER KLINIK HER YAYINDA 1,49 GB indirir — katmanli paketin varlik sebebi tam olarak budur.
    'PEMF_Backend/_internal/frontend_version.json',
    # I18N-0 (Y157, 2026-10-19): sunucu ceviri kataloglari (`backend/server/src/pemf_backend/i18n` -> `_internal/i18n`; `common/translate.py` okur). HER
    # yayinda degisir (goc partileri anahtar ekler) ve KODLA birlikte gitmeli: deps'te kalsalardi (1) her katalog degisikligi kliniklere
    # 1,49 GB indirtirdi, (2) yalniz app katmani guncellenince yeni kod ESKI katalogu okur, yeni anahtarlar anahtar adiyla gorunurdu.
    'PEMF_Backend/_internal/i18n',
    # Y809 (2.4.5): kart yazilimi uyum kurali + onerilen imaj (~37 KB). DEPS'te kalsaydi kart surumu / kural her degistiginde kliniklere
    # ~1,4 GB indirtirdi.
    'PEMF_Backend/_internal/board_firmware',
    # TA (i) (OYZ4): lisans envanteri + tam metinler (LISANS_DOSYALARI) — exe'nin yaninda, her yayinda app katmaniyla tazelenir.
    'PEMF_Backend/THIRD_PARTY_LICENSES.md',
    'PEMF_Backend/licenses',
    # Sinir dosyasi KENDISI de app katmanina aittir. Listede olmazsa launcher onu yedege almaz
    # ve geri alma sinirini okuyamaz -> basarisiz guncelleme geri alinamaz (2026-08-08'de test
    # yakaladi). Launcher ayrica savunma amacli marker'i yedege KOPYALAR; bu satir tutarlilik icin.
    APP_ROOTS_FILE,
] + ['PEMF_Backend/' + s for s in ADD_SCRIPTS]


def _app_katmaninda_mi(arc: str) -> bool:
    a = arc.replace('\\', '/')
    return any(a == r or a.startswith(r + '/') for r in APP_ROOTS)


if not os.path.isdir(DIST):
    sys.exit('HATA: frozen build yok: %s\n  Once: tools\\build\\build_backend_exe.ps1 (cikti guii\\PEMF_BUILD)' % DIST)

# ── 1) Dosyalari topla ve KATMANA AYIR ────────────────────────────────────────────────────────
app_items, deps_items, n_skip = [], [], 0
for root, dirs, files in os.walk(DIST):
    for f in files:
        full = os.path.join(root, f)
        arc = os.path.relpath(full, PARENT).replace('\\', '/')
        _al = arc.lower()
        if _al.startswith(EXCLUDE) and not _al.startswith(CORE_MODELS):
            n_skip += 1
            continue
        (app_items if _app_katmaninda_mi(arc) else deps_items).append((full, arc))
for s in ADD_SCRIPTS:
    sp = os.path.join(SCRIPTS, s)
    if os.path.exists(sp):
        app_items.append((sp, 'PEMF_Backend/' + s))


def _lisans_kaynagi(s):
    return 'docs/licenses/' + s.removeprefix('licenses/')


_lisans_eksik = [
    _lisans_kaynagi(s)
    for s in LISANS_DOSYALARI
    if not os.path.isfile(os.path.join(GUII, *_lisans_kaynagi(s).split('/')))
]
if _lisans_eksik:
    sys.exit(
        'HATA: lisans dosyasi yok: ' + ', '.join(_lisans_eksik) + f' ({GUII}) — lisans metni olmadan paket uretilmez '
        '(TA i; envanter: `python tools/release/license_inventory.py`)'
    )
for s in LISANS_DOSYALARI:
    app_items.append((os.path.join(GUII, *_lisans_kaynagi(s).split('/')), 'PEMF_Backend/' + s))

# OF1 b (istem 64) · Y321: kart yazilimi yakicisi (STM32CubeProgrammer CLI, SLA0048) DEPS katmaninda `PEMF_Backend/tools/stm32prog/`.
# Kaynak depo DISI (`assets/release/stm32prog/` ya da PEMF_STM32PROG_KAYNAK), sabit liste `tools/build/stm32prog_dosyalari.json` ile
# BIREBIR olmali (degilse paket URETILMEZ). Kaynak yoksa UYARI (gelistirici derlemesi) — yayin kapisi `tools/release/board_consistency_gate.py`
# deps'te yakici yoksa yayini DURDURUR. Kapi: tools/build/tests/test_OF1b_flasher_packing_make_base_zip.py
if any(a.lower().startswith(stm32prog_pack.ARC_ONEKI.lower()) for _f, a in app_items + deps_items):
    sys.exit(
        f'HATA: {stm32prog_pack.ARC_ONEKI} DIST icinde zaten var — yakiciyi YALNIZ stm32prog_pack ekler (cift girdi olurdu)'
    )
try:
    YAKICI_ITEMS, _yakici_durum = stm32prog_pack.paket_ogeleri()
except stm32prog_pack.YakiciKaynakHatasi as e:
    sys.exit(f'HATA: kart yazilimi yakicisi kaynagi bozuk — paket uretilmez: {e}')
deps_items.extend(YAKICI_ITEMS)
print(f'  yakici (tools/stm32prog, deps): {_yakici_durum}', flush=True)
# S-OF.7: yeniden dagitim izni (SEGGER JLink_x64.dll) kayitli degilse yakicisiz paket NORMALDIR (musteri makinesine bagimsiz
# STM32CubeProgrammer); izinsiz yakici yalniz ic test derlemesinde (PEMF_STM32PROG_IC_TEST=1) pakete girer ve YAYINLANAMAZ.
_yakici_izni = stm32prog_pack.dagitim_izni(stm32prog_pack.liste_oku())
if not YAKICI_ITEMS and _yakici_izni:
    print(
        '  !! UYARI: kart yazilimi yakicisi PAKETTE YOK — bu paket YAYINLANAMAZ (tools/release/board_consistency_gate.py durdurur)',
        flush=True,
    )
if YAKICI_ITEMS and not _yakici_izni:
    print(
        '  !! UYARI: IC TEST — izinsiz yakici (SEGGER JLink_x64.dll) PAKETTE — bu paket YAYINLANAMAZ (board_consistency_gate.py durdurur)',
        flush=True,
    )

# OF1c (istem 64) · Y347: ACIK LISANSLI kart yazilimi yakicisi (stlink `st-flash`, BSD-3) DEPS katmaninda `PEMF_Backend/tools/stlink/`.
# Kaynak depo DISI (`assets/release/stlink/` ya da PEMF_STLINK_KAYNAK; `stlink_pack.py hazirla <resmi zip>`), sabit liste
# `tools/build/stlink_dosyalari.json` ile BIREBIR olmali. Tezgahta (OF2) dogrulanmadan YALNIZ ic test derlemesine (PEMF_STLINK_IC_TEST=1)
# girer — yayin kapisi `tools/release/board_consistency_gate.py` o paketi DURDURUR. Kapi: tools/build/tests/test_OF1c_stlink_packing_and_board_gate_Y347.py
if any(a.lower().startswith(stlink_paket.ARC_ONEKI.lower()) for _f, a in app_items + deps_items):
    sys.exit(
        f'HATA: {stlink_paket.ARC_ONEKI} DIST icinde zaten var — st-flash YALNIZ stlink_paket ekler (cift girdi olurdu)'
    )
try:
    STLINK_ITEMS, _stlink_durum = stlink_paket.paket_ogeleri()
except stm32prog_pack.YakiciKaynakHatasi as e:
    sys.exit(f'HATA: st-flash kaynagi bozuk — paket uretilmez: {e}')
deps_items.extend(STLINK_ITEMS)
print(f'  yakici (tools/stlink, deps): {_stlink_durum}', flush=True)
_stlink_dogrulandi = stlink_paket.tezgah_dogrulandi(stlink_paket.liste_oku())
if STLINK_ITEMS and not _stlink_dogrulandi:
    print(
        '  !! UYARI: IC TEST — tezgahta dogrulanmamis st-flash PAKETTE — bu paket YAYINLANAMAZ (board_consistency_gate.py durdurur)',
        flush=True,
    )
if not STLINK_ITEMS and _stlink_dogrulandi:
    print(
        '  !! UYARI: st-flash (tezgahta dogrulanmis) PAKETTE YOK — bu paket YAYINLANAMAZ (board_consistency_gate.py durdurur)',
        flush=True,
    )

print('Katmanli paket kuruluyor (ZIP_STORED, ai_models haric)...', flush=True)
print('  DIST =', DIST, flush=True)
print(f'  app  : {len(app_items)} dosya', flush=True)
print(f'  deps : {len(deps_items)} dosya   (atlandi ai_models: {n_skip})', flush=True)

# ⚠️ KAYIP DOSYA KAPISI: her dosya TAM BIR katmana gitmeli. Ikisine de girmeyen bir dosya
# kurulumdan SESSIZCE dusper ve backend sahada calismaz. Ayrilma tanim geregi kesisimsiz
# (`_app_katmaninda_mi` ikili karar) — burada TOPLAMI dogruluyoruz.
_toplam = len(app_items) + len(deps_items)
_beklenen = sum(
    1
    for r, d, fs in os.walk(DIST)
    for f in fs
    if not (lambda a: a.startswith(EXCLUDE) and not a.startswith(CORE_MODELS))(
        os.path.relpath(os.path.join(r, f), PARENT).replace('\\', '/').lower()
    )
)
_beklenen += sum(1 for s in ADD_SCRIPTS if os.path.exists(os.path.join(SCRIPTS, s)))
_beklenen += len(LISANS_DOSYALARI)
_beklenen += len(YAKICI_ITEMS)
_beklenen += len(STLINK_ITEMS)
if _toplam != _beklenen:
    sys.exit(f'HATA: katmanlara ayirma dosya KAYBETTI/COGALTTI: {_toplam} != {_beklenen}')


# ── BELIRLENIMCI (deterministic) ZIP ──────────────────────────────────────────────────────────
# ⚠️ 2026-08-08'de OLCULDU: base-deps.zip'in BOYUTU birebir ayni kaldigi halde SHA'si her backend
# rebuild'inde DEGISIYORDU. Sebep: zip, dosyalarin MTIME'ini saklar ve PyInstaller her build'de
# tum bagimlilik agacini yeniden yazar (9 farkli zaman damgasi, hepsi o build'in saati).
# Sonuc: icerik hic degismese bile deps katmani "bayat" gorunur ve KATMANLI PAKETIN ASIL KAZANCI
# kaybolur — siradan bir surumde 71 MB yerine yine 1,3 GB yuklemek/indirmek gerekirdi.
# Cozum: girdileri SIRALA + SABIT zaman damgasi + sabit izin bitleri yaz. Boylece sha YALNIZ
# icerige bagli olur. (Zaman damgasi kurulumda kullanilmiyor; acilan dosyalarin tarihi onemsiz.)
SABIT_TARIH = (1980, 1, 1, 0, 0, 0)  # zip formatinin taban tarihi

# ⚠️ DENETIM 2026-08-15 — KATMANLI PAKETIN AMACINI BOSA CIKARAN BELIRLENIMSIZLIK.
# Bu paketleyici DIS katmanda zaten belirlenimciydi (sirali girdi + SABIT_TARIH), AMA
# PyInstaller'in URETTIGI `_internal/base_library.zip` bir IC ZIP'tir ve ICERIGI kosudan
# kosuya degisiyordu. Olculdu (ayni kaynaktan iki build, 6303 ortak dosya):
#     FARKLI olan yalnizca 2 dosya -> PEMF_Backend.exe (kod korumasi; APP katmani)
#                                  -> _internal/base_library.zip (AYNI BOYUT, farkli icerik)
# base_library.zip DEPS katmanindadir; icerigi degisince deps sha'si da degisir ve
# `layers.deps` her yayinda yenilenir -> HER KLINIK HER SURUMDE ~1,4 GB indirir. Oysa
# katmanli paketin tek amaci "deps yalniz requirements degisince insin" idi.
#
# Sebep zaman damgasi DEGIL (PyInstaller onlari zaten 1980'e sabitliyor): GIRDI SIRASI.
# Iki kosuda ilk girdi sirasiyla `abc.pyc` ve `functools.pyc` cikti — dosya sistemi
# siralamasi. Fark ISLEVSEL DEGILDIR (zipimport girdi sirasina bakmaz), bu yuzden ic zip'i
# sirali + sabit-tarihli yeniden yazmak icerigi degistirmeden sha'yi SABITLER.
_IC_ZIPLER = ('base_library.zip',)


def _ic_zip_belirlenimci(yol):
    """PyInstaller'in urettigi ic zip'i belirlenimci bicimde yeniden yaz (icerik AYNI)."""
    tampon = io.BytesIO()
    with zipfile.ZipFile(yol) as kaynak, zipfile.ZipFile(tampon, 'w', allowZip64=True) as hedef:
        for ad in sorted(kaynak.namelist()):
            gi = kaynak.getinfo(ad)
            zi = zipfile.ZipInfo(ad, date_time=SABIT_TARIH)
            zi.compress_type = gi.compress_type  # sikistirma bicimi KORUNUR
            zi.external_attr = 0o644 << 16  # izinler normalize (zipimport umursamaz)
            hedef.writestr(zi, kaynak.read(ad))
    return tampon.getvalue()


def _yaz(out, items, extra=None):
    # ⚠️ ATOMIK YAZIM (DENETIM 2026-08-17, bulgu 15'in yan bulgusu): yarim kalan bir kosu ONCEKI
    # GECERLI zip'i BOZMAMALI. Eskiden hedef dogrudan 'w' ile acilip KIRPILIYORDU; yazim ortasinda
    # bir hata olusursa (bozuk ic-zip, disk dolmasi, Ctrl-C) zipfile'in __exit__'i merkezi dizini
    # YAZDIGI icin diskte "GECERLI ama EKSIK" bir arsiv kaliyordu — olculdu: testzip() -> None.
    # tools/release/make_manifest.py o dosyayi yalnizca [UYARI] ile gecip sha'sini MUHURLER ve EXIT=0
    # verir, yani taze bir kurulum acilma asamasinda duser.
    # Cozum: .tmp'ye yaz + fsync + os.replace (ayni dizin/birim -> atomik yer degistirme).
    # ⚠️ '.tmp' UZANTISI BILEREK: make_manifest.py sabit ad tablosu kullanir ve
    # `gh release upload ... *.zip` joker'i bu adi GORMEZ. Uzantiyi '.new.zip' gibi bir seye
    # cevirmek yarim dosyayi yayina sokabilirdi (testle kilitli).
    # ⚠️ D4.31 (B-9.3): bu islev artik YALNIZ <out>.tmp'yi yazar ve yolunu dondurur — yayin dizinindeki
    # gecerli zip'e DOKUNMAZ. Eskiden burada `os.replace` vardi ve YAPI DOGRULAMASI yazimdan SONRA kosuyordu:
    # EXE'siz / korumasiz bir dist ile kosu once gecerli base-app.zip'i EZIYOR, sonra "VALIDATION: FAIL"
    # diyordu (olculdu: nobetci base-app.zip'in sha'si degisti). Yerine koyma dogrulama PASS'ten sonra
    # `_yerlestir`de yapilir. Kapi: tools/build/tests/test_packing_release_dir_not_overrun_before_check_D431.py
    gecici = str(out) + '.tmp'
    try:
        with open(gecici, 'wb') as fh:
            with zipfile.ZipFile(fh, 'w', zipfile.ZIP_STORED, allowZip64=True) as z:
                for full, arc in sorted(items, key=lambda x: x[1]):  # sira da belirlenimci olmali
                    zi = zipfile.ZipInfo(arc, date_time=SABIT_TARIH)
                    zi.compress_type = zipfile.ZIP_STORED
                    zi.external_attr = 0o644 << 16
                    if os.path.basename(arc) in _IC_ZIPLER:
                        z.writestr(zi, _ic_zip_belirlenimci(full))
                        continue
                    with open(full, 'rb') as src, z.open(zi, 'w', force_zip64=True) as dst:
                        shutil.copyfileobj(src, dst, 1 << 20)
                if extra:
                    for arc in sorted(extra):
                        zi = zipfile.ZipInfo(arc, date_time=SABIT_TARIH)
                        zi.compress_type = zipfile.ZIP_STORED
                        zi.external_attr = 0o644 << 16
                        z.writestr(zi, extra[arc])
            fh.flush()
            os.fsync(fh.fileno())  # elektrik kesintisinde rename'den ONCE veri diskte olsun
    except BaseException:
        if os.path.exists(gecici):
            os.remove(gecici)  # basarisiz kosudan artik birakma (git status temiz kalir)
        raise
    return gecici, os.path.getsize(gecici), _sha256(gecici)


def _sha256(yol):
    h = hashlib.sha256()
    with open(yol, 'rb') as fp:
        for chunk in iter(lambda: fp.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def _gecicileri_sil():
    for g in _GECICILER:
        if os.path.exists(g):
            os.remove(g)


def _icerik_ozeti(items):
    """YH-A4 (Tezgah-2 listesi 5): app katmaninin ICERIK kimligi — siralı (yol, icerik sha256) ciftlerinin sha256'si.

    Zip kendi sha'sini tasiyamaz; `buildId` (bkz. pemf_backend.common.path_utils.get_build_id) launcher KAYDINDAN gelir ve runtime kayit disi
    degisince (yerel deneme kurulumu, elle kopya) ESKI paketi soyler (T2Y 13-11: ODK yerel runtime'i yayindaki buildId ile
    gorundu). Bu ozet katmanin KENDI sinir dosyasina (`_app_roots.json` → `icerik`) yazilir; backend `/api/health`
    `paketIcerigi` olarak verir. Belirlenimci: yazilan baytlarla AYNI kaynak (ic zip normallestirilmis), zaman damgasi yok;
    yalniz app katmanina baglidir (deps degisince degismez). Sinir dosyasinin KENDISI ozete girmez (dongu olmasin)."""
    h = hashlib.sha256()
    for full, arc in sorted(items, key=lambda x: x[1]):
        d = hashlib.sha256()
        if os.path.basename(arc) in _IC_ZIPLER:
            d.update(_ic_zip_belirlenimci(full))
        else:
            with open(full, 'rb') as fp:
                for chunk in iter(lambda: fp.read(1 << 20), b''):
                    d.update(chunk)
        h.update(f'{arc}\0{d.hexdigest()}\n'.encode('utf-8'))
    return h.hexdigest()


APP_ICERIK = _icerik_ozeti(app_items)
print(f'  app icerik kimligi: {APP_ICERIK}  (_app_roots.json "icerik"; /api/health paketIcerigi = ilk 12)', flush=True)

# app zip'i kendi sinirini tasir → launcher eski kokleri buradan ogrenir. YH-A4: + katmanin icerik kimligi (`icerik`);
# launcher `read_app_roots` yalniz `roots`u okur (bilinmeyen alan yok sayilir) — sinir sozlesmesi DEGISMEZ.
_roots_json = json.dumps({'roots': APP_ROOTS, 'icerik': APP_ICERIK}, indent=2)
_GECICILER = []
try:
    app_tmp, app_size, app_sha = _yaz(OUT_APP, app_items, extra={APP_ROOTS_FILE: _roots_json})
    _GECICILER.append(app_tmp)
    deps_tmp, deps_size, deps_sha = _yaz(OUT_DEPS, deps_items)
    _GECICILER.append(deps_tmp)
    print(f'  base-app.zip  : {app_size} bayt  sha256 {app_sha}', flush=True)
    print(f'  base-deps.zip : {deps_size} bayt  sha256 {deps_sha}', flush=True)

    mono_tmp = mono_size = mono_sha = None
    if MONOLITH:
        print('  tek-parca base.zip (eski client <=1.9.12 icin) uretiliyor...', flush=True)
        mono_tmp, mono_size, mono_sha = _yaz(OUT_MONO, app_items + deps_items, extra={APP_ROOTS_FILE: _roots_json})
        _GECICILER.append(mono_tmp)
        print(f'  base.zip      : {mono_size} bayt  sha256 {mono_sha}', flush=True)
except BaseException:
    _gecicileri_sil()  # yarim kosu: yayin dizini DEGISMEDI, .tmp artigi da kalmaz
    raise


def _korumasiz_ai_hub(names):
    """Pakette KORUMASIZ (düz .py) pemf_ai modülü var mı? Varsa listesini döner.

    `__init__.py` HARİÇ: paket keşfi ona isimden bakar, derlenmez/şifrelenmez — kasıtlı.
    Bunlar zaten boş/önemsiz dosyalardır, fikri mülkiyet taşımazlar.
    """
    kotu = [
        n
        for n in names
        if f'/_internal/{KORUMALI_PAKET}/' in n.replace('\\', '/').lower()
        and n.lower().endswith('.py')
        and not n.replace('\\', '/').lower().endswith('/__init__.py')
    ]
    if kotu:
        print('\n' + '!' * 74, flush=True)
        print('!! KORUMASIZ KAYNAK: pemf_ai icinde duz .py var — PAKETLEME DURDURULDU.', flush=True)
        for n in kotu[:10]:
            print(f'!!   {n}', flush=True)
        if len(kotu) > 10:
            print(f'!!   … +{len(kotu) - 10} dosya', flush=True)
        print('!! Cozum:  python tools/build/compile_pyd.py', flush=True)
        print('!!         (derlenemeyenler icin ayrica: python tools/build/encrypt_sources.py)', flush=True)
        print('!' * 74 + '\n', flush=True)
    return kotu


def _crc_haritasi(yol):
    """zip icindeki ad -> CRC32. Icerik esitligini acmadan, ucuza karsilastirmak icin."""
    with zipfile.ZipFile(yol) as z:
        return {i.filename: i.CRC for i in z.infolist() if not i.is_dir()}


def _monolith_esit(mono_yol, app_yol, deps_yol):
    """base.zip, base-app + base-deps ile BIREBIR ayni icerigi mi tasiyor?

    Karsilastirma isim kumesi + CRC32 uzerinden yapilir (zip'i acmaya gerek yok). Zaman
    damgalari zaten SABIT_TARIH ile sabitlendiginden, fark = GERCEK icerik farki demektir.
    Monolith uretilmediyse (--no-monolith) `mono_yol` None'dir (diskteki bayat kopya PASS'ten
    sonra SILINIR) → karsilastirilacak bir sey yok, kapi gecer.
    D4.31: once yazilan .tmp'ler, yerlestirmeden sonra YAYIN DIZINI icin iki kez cagrilir.
    """
    if mono_yol is None or not os.path.exists(mono_yol):
        return True
    try:
        mono = _crc_haritasi(mono_yol)
        katman = _crc_haritasi(app_yol)
        katman.update(_crc_haritasi(deps_yol))
    except Exception as e:
        print(f'  !! monolith karsilastirmasi yapilamadi: {e}', flush=True)
        return False
    if mono == katman:
        return True
    eksik = sorted(set(katman) - set(mono))
    fazla = sorted(set(mono) - set(katman))
    farkli = sorted(n for n in (set(mono) & set(katman)) if mono[n] != katman[n])
    print('\n' + '!' * 74, flush=True)
    print('!! base.zip ile base-app+base-deps AYNI DEGIL — ayni surum altinda IKI FARKLI', flush=True)
    print('!! yazilim yayinlanirdi (eski client base.zip, yeni client layers okur).', flush=True)
    for etiket, liste in (('yalniz katmanlarda', eksik), ('yalniz base.zip\'te', fazla), ('ICERIGI FARKLI', farkli)):
        if liste:
            print(f'!!   {etiket}: {len(liste)} dosya', flush=True)
            for n in liste[:5]:
                print(f'!!     {n}', flush=True)
            if len(liste) > 5:
                print(f'!!     … +{len(liste) - 5}', flush=True)
    print('!' * 74 + '\n', flush=True)
    return False


def _katman_seti_yaz(app_sha, deps_sha):
    """LN L10: iki katman yayin dizinine YERLESIP sha'lari dogrulandiktan sonra set kimligini yazar (atomik). Basarisizsa False →
    VALIDATION FAIL; diskteki eski kimlik yeni zip'lerle tutmayacagi icin make_manifest bu dizini MUHURLEMEZ (fail-closed)."""
    kayit = {
        'aciklama': 'make_base_zip ayni kosuda uretti — make_manifest iki katmanin AYNI build oldugunu bununla olcer',
        # YH-A4: `icerik` = app katmaninin icerik kimligi (_app_roots.json ile AYNI) — yerel kurulumda /api/health
        # `paketIcerigi` ile karsilastirilir ("runtime = bu derleme mi?"). make_manifest yalniz `sha256`yi okur.
        'app': {'dosya': os.path.basename(OUT_APP), 'sha256': app_sha, 'icerik': APP_ICERIK},
        'deps': {'dosya': os.path.basename(OUT_DEPS), 'sha256': deps_sha},
    }
    gecici = OUT_SET + '.tmp'
    try:
        with open(gecici, 'w', encoding='utf-8') as f:
            json.dump(kayit, f, indent=2)
        os.replace(gecici, OUT_SET)
        return True
    except OSError as e:
        print(f'  !! katman seti kimligi yazilamadi: {e}', flush=True)
        try:
            os.remove(gecici)
        except OSError:
            pass
        return False


def _yerlestir(ciftler):
    """D4.31: DOGRULANMIS .tmp'leri yayin dizinine koyar (ayni dizin → atomik `os.replace`) — HEPSI YA DA HICBIRI.

    Sira deps → app → base.zip: en buyuk (yukleme sirasinda kilitli olma olasiligi en yuksek) once; biri
    yerine oturamazsa hata YUTULMAZ, `yayin dizinine yerlesti` kontrolu FAIL olur ve cikis 1 verilir.
    ⚠️ 4-B incelemesi (4B-4.2): eskiden her dosya ayri `os.replace` ediliyordu — deps yerlesip app yerlesemeyince yayin dizini
    ESKI app + YENI deps (iki farkli build) kaliyor, `make_manifest` bu KARMA seti cikis 0 ile muhurluyordu. Artik: (1) eski
    dosyalarin HEPSININ yedegi `<ad>.onceki` olarak alinir (NTFS sabit baglantisi — aninda, ek yer yok; desteklenmezse kopya);
    yedek alinamazsa hicbir sey degismez; (2) yeniler yerlestirilir ve sha'lari dogrulananla karsilastirilir; biri tutmazsa
    ESKILERIN HEPSI geri konur. `.onceki` uzantisi `gh release upload *.zip` jokerine GIRMEZ. Donus: True = yeni set yerinde;
    False = eski set yerinde (geri alma da duserse ileti bunu AYRICA soyler).
    Kapi: tools/build/tests/test_packing_release_dir_not_overrun_before_check_D431.py
    """
    yedekler = []  # (out, onceki) — onceki None: hedef yoktu
    try:
        for _g, out, _s in ciftler:
            if not os.path.exists(out):
                yedekler.append((out, None))
                continue
            onceki = out + '.onceki'
            if os.path.exists(onceki):
                os.remove(onceki)  # onceki kosunun artigi
            try:
                os.link(out, onceki)
            except OSError:
                shutil.copy2(out, onceki)
            yedekler.append((out, onceki))
    except OSError as e:
        print(f'  !! onceki paketlerin yedegi alinamadi: {e} — yayin dizinine DOKUNULMADI', flush=True)
        _yedekleri_sil(yedekler)
        return False
    for gecici, out, sha in ciftler:
        try:
            os.replace(gecici, out)
            if os.path.isfile(out) and _sha256(out) == sha:
                continue
            print(f'  !! {os.path.basename(out)} yerine oturmadi (sha dogrulananla ayni degil)', flush=True)
        except OSError as e:
            print(f'  !! {os.path.basename(out)} yayin dizinine konulamadi: {e}', flush=True)
        if _geri_koy(yedekler):
            print('  !! yerlesme TAMAMLANAMADI — onceki paketler geri donduruldu (karma set birakilmadi)', flush=True)
        return False
    _yedekleri_sil(yedekler)
    return True


def _yedekleri_sil(yedekler):
    for _o, onceki in yedekler:
        if onceki and os.path.exists(onceki):
            os.remove(onceki)


def _ayni_dosya(a, b):
    return os.path.isfile(a) and os.path.isfile(b) and (os.path.samefile(a, b) or _sha256(a) == _sha256(b))


def _geri_koy(yedekler):
    """Onceki seti geri koyar; True = tamamı geri geldi."""
    tamam = True
    for out, onceki in reversed(yedekler):
        try:
            if onceki is None:
                if os.path.exists(out):
                    os.remove(out)  # once yoktu: yeni build'in tek basina kalan dosyasi da kalmasin
                continue
            if not _ayni_dosya(
                out, onceki
            ):  # hedef hic degismediyse (yerlesme o dosyada dustuyse) geri koymaya gerek yok
                os.replace(onceki, out)
            if os.path.exists(onceki):
                if not _ayni_dosya(out, onceki):
                    raise OSError('onceki kopya yerine konamadi')
                os.remove(onceki)
        except OSError as e:
            tamam = False
            print(
                f'  !! GERI ALINAMADI: {os.path.basename(out)} ({e}) — yayin dizini KARMA olabilir, YUKLEMEYIN; '
                f'onceki kopya: {onceki}',
                flush=True,
            )
    return tamam


# --- YAPI DOGRULAMA: zip-integrity + iki katmani BIRLIKTE ac + kilit yollar ---
# ⚠️ D4.31: dogrulama YAYIN DIZININDEKI dosyalarda degil, bu kosunun .tmp'lerinde yapilir; yerine koyma
# yalniz PASS'ten sonra. FAIL'de onceki gecerli zip'ler bayt bayt aynen kalir, .tmp'ler silinir.
print('DOGRULAMA: zip integrity + katmanli extract...', flush=True)
tmp = tempfile.mkdtemp(prefix='basezip_val_')
try:
    app_names, deps_names = set(), set()
    zip_bozuk = []
    for out, bucket in ((app_tmp, app_names), (deps_tmp, deps_names)):
        with zipfile.ZipFile(out) as z:
            bad = z.testzip()
            if bad is not None:
                zip_bozuk.append(f'{os.path.basename(out)}: {bad}')
            bucket |= set(z.namelist())
    # Kurulum sirasi: once deps, sonra app (launcher da boyle yapar).
    for out in (deps_tmp, app_tmp):
        with zipfile.ZipFile(out) as z:
            z.extractall(tmp)
    names = app_names | deps_names
    # 18K K4 · D3.43 · Y38: yayın zip'leri herkese açık depoya çıkar — sır (ad / belirteç deseni) TÜM katmanlarda aranır; isabet
    # FAIL → yayın dizinine DOKUNULMAZ. Değer yazdırılmaz (yalnız konum + tür).
    sir_bulgulari, _sir_sayi = package_secrets.tara([p for p in (app_tmp, deps_tmp, mono_tmp) if p])
    for b in sir_bulgulari:
        print(f'  !! SIR: {b}', flush=True)
    # GK6 YENI-A1: arayuze gomulen surum / app.json / sunucu adresi zip'in ICINDEN okunur (dist dogru olsa da paket eski kalabilir).
    try:
        gomulu = embedded_values_gate.denetle(embedded_values_gate.paket_metinleri(app_tmp))
    except embedded_values_gate.Okunamadi as h:
        gomulu = [(str(h), False, '')]
    for ad, ok, ek in gomulu:
        if not ok:
            print(f'  !! GOMULU DEGER: {ad} {ek}', flush=True)
    checks = {
        'zip butunlugu (testzip)': not zip_bozuk,
        'arayuze gomulu degerler kaynakla ayni (surum, app.json, EXPO_PUBLIC_*)': all(ok for _, ok, _ in gomulu),
        f'paket SIR icermiyor (ad + belirtec deseni; {_sir_sayi} dosya, tum katmanlar)': not sir_bulgulari,
        'PEMF_Backend/PEMF_Backend.exe (backend_path)': os.path.isfile(
            os.path.join(tmp, 'PEMF_Backend', 'PEMF_Backend.exe')
        ),
        'PEMF_Backend/_internal/frontend/dist/index.html (frontend)': os.path.isfile(
            os.path.join(tmp, 'PEMF_Backend', '_internal', 'frontend', 'dist', 'index.html')
        ),
        'PEMF_Backend/_internal/bin/mosquitto/mosquitto.exe': os.path.isfile(
            os.path.join(tmp, 'PEMF_Backend', '_internal', 'bin', 'mosquitto', 'mosquitto.exe')
        ),
        # ai_models HARIC — TEK ISTISNA cekirdege alinan ortak model (inference_cat_organ).
        'ai_models HARIC (cekirdek model disinda)': not any(
            '/_internal/ai_models/' in n.lower() and 'inference_cat_organ' not in n.lower() for n in names
        ),
        'cekirdek model (cat_organ) VAR': any('inference_cat_organ' in n.lower() for n in names),
        'setup_services.ps1 bundled': 'PEMF_Backend/setup_services.ps1' in names,
        # ── KOD KORUMASI KAPISI (2026-08-08, sahip ilkesi: "onefile da olsa onedir de olsa
        # client de olsa pyd olmalı") ───────────────────────────────────────────────────
        # Koruma, birinin `compile_pyd.py`'yi çalıştırmayı HATIRLAMASINA bağlı kalmamalı:
        # unutulursa korumasız bir build SESSİZCE yayınlanır ve bunu ancak sahada fark ederiz.
        # Bu kontrol paketlemeyi DURDURUR → koruma prosedürel değil YAPISAL olur.
        'pemf_ai KORUMALI (duz .py YOK — pyd/pyenc)': not _korumasiz_ai_hub(names),
        # ── KATMAN KAPILARI (2026-08-08) ────────────────────────────────────────────────
        # Kesisim: ayni dosya iki katmanda olursa hangi surumun kazandigi indirme sirasina
        # kalir — sessiz, teshis edilmesi zor bir karisik-kurulum uretir.
        'katmanlar KESISMIYOR': not (app_names & deps_names - {APP_ROOTS_FILE}),
        # exe app katmaninda olmali; deps'e kacarsa siradan bir surum yine 1,19 GB indirir.
        'exe APP katmaninda': 'PEMF_Backend/PEMF_Backend.exe' in app_names,
        'web arayuzu APP katmaninda': any(n.startswith('PEMF_Backend/_internal/frontend/') for n in app_names),
        'pemf_ai APP katmaninda': any(n.startswith(f'PEMF_Backend/_internal/{KORUMALI_PAKET}/') for n in app_names),
        # C0 (PLAN-C §b C0-3): BOS HEDEF KIRMIZI — korumali paket dizininde .pyd / .pyenc / .so modul 0 ise "duz .py yok" kapisi
        # bir sey olcmuyordur (yanlis ad / tasinmis hedef / paketlenmemis kaynak eskiden YESILDI).
        'korumali paket BOS DEGIL (.pyd / .pyenc > 0)': any(
            n.startswith(f'PEMF_Backend/_internal/{KORUMALI_PAKET}/') and n.endswith(KORUMALI_UZANTILAR)
            for n in app_names
        ),
        'torch DEPS katmaninda': any(n.startswith('PEMF_Backend/_internal/torch/') for n in deps_names),
        'app sinir dosyasi (_app_roots.json) var': APP_ROOTS_FILE in app_names,
        # TA (i): LGPL / GPL tam metinleri + NOTICE exe'nin yaninda (kurulu dizinde `PEMF_Backend/licenses/`).
        'lisans metinleri APP katmaninda (THIRD_PARTY_LICENSES.md + GPL-3.0 / LGPL-2.1 / LGPL-3.0)': all(
            ('PEMF_Backend/' + s) in app_names for s in LISANS_DOSYALARI
        ),
        # ── TEK SURUM, TEK YAZILIM KAPISI (2026-08-09 denetimi, ENGEL) ──────────────────
        # Yayindaki base.zip ile base-app+base-deps 53 dosyada FARKLI olcuulmustu (exe dahil):
        # eski client'lar (<=1.9.12) `runtimes`/`base`, yeni client'lar `layers` okudugu icin
        # AYNI surum numarasi altinda IKI FARKLI yazilim dagitiliyordu. Bu kontrol, monolith'in
        # katmanlarin BIREBIR ayni icerigi oldugunu ISPATLAR (isim kumesi + CRC).
        'base.zip == app+deps (icerik birebir)': _monolith_esit(mono_tmp, app_tmp, deps_tmp),
    }
    for b in zip_bozuk:
        print(f'  !! BOZUK zip girdisi ({b})', flush=True)
    if all(checks.values()):
        # ── YALNIZ PASS: yayin dizinine koy + YERLESME denetimi ─────────────────────────────
        # Diskteki dosyalarin DOGRULANANLARLA ayni oldugu ayrica olculur: bir dosya yerine oturmadiysa (kilit,
        # antivirus, es zamanli yukleme) yayin dizininde ONCEKI build'in kopyasi kalir ve iki farkli yazilim
        # ayni surum altinda yayinlanirdi (D4.30 testlerinin modeli).
        ciftler = [(deps_tmp, OUT_DEPS, deps_sha), (app_tmp, OUT_APP, app_sha)]
        if mono_tmp:
            ciftler.append((mono_tmp, OUT_MONO, mono_sha))
        yerlesti = _yerlestir(ciftler)
        if yerlesti and not MONOLITH and os.path.exists(OUT_MONO):
            # BAYAT MONOLITH BIRAKMA: diskte kalan eski base.zip, yayin adiminda yanlislikla
            # yuklenirse eski client'lara BAYAT backend gider (bkz. bastaki denetim notu).
            os.remove(OUT_MONO)
            print(
                '  (monolit yok — varsayilan) diskteki BAYAT base.zip silindi (1.9.48\'den beri YAYINLANMAZ).',
                flush=True,
            )
        for _g, o, s in ciftler:
            checks[f'yayin dizinine yerlesti: {os.path.basename(o)} (sha == dogrulanan)'] = (
                os.path.isfile(o) and _sha256(o) == s
            )
        # LN L10: set kimligi YALNIZ iki katman da yerlesip dogrulandiysa (geri almada eski kimlik eski zip'lerle tutarli kalir).
        checks['katman seti kimligi yazildi (base-katman-seti.json)'] = (
            yerlesti
            and all(os.path.isfile(o) and _sha256(o) == s for _g, o, s in ciftler)
            and _katman_seti_yaz(app_sha, deps_sha)
        )
        checks['base.zip == app+deps (icerik birebir)'] = _monolith_esit(
            OUT_MONO if os.path.exists(OUT_MONO) else None, OUT_APP, OUT_DEPS
        )
    else:
        print('  (DOGRULAMA FAIL: yayin dizinine DOKUNULMADI — onceki zip\'ler aynen duruyor)', flush=True)
    allok = all(checks.values())
    for k, v in checks.items():
        print(f'  [{"OK" if v else "FAIL"}] {k}', flush=True)
    print('VALIDATION:', 'PASS' if allok else 'FAIL', flush=True)
    print('APPZIP_SHA=' + app_sha, flush=True)
    print('APPZIP_SIZE=' + str(app_size), flush=True)
    print('DEPSZIP_SHA=' + deps_sha, flush=True)
    print('DEPSZIP_SIZE=' + str(deps_size), flush=True)
    if mono_sha:
        print('BASEZIP_SHA=' + mono_sha, flush=True)
        print('BASEZIP_SIZE=' + str(mono_size), flush=True)
    sys.exit(0 if allok else 1)
finally:
    shutil.rmtree(tmp, ignore_errors=True)
    _gecicileri_sil()  # FAIL'de (ya da yerine oturmayan dosyada) .tmp artigi kalmaz
