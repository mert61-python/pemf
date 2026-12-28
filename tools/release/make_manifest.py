#!/usr/bin/env python3
# Author: mertaygn, cglrgrkn
"""manifest.json üretici — elle düzenlemeyi bitirir.

NEDEN: manifest bugüne kadar elle güncelleniyordu ve `publish.ps1` yorumunda kayda
geçtiği üzere bir kez `base_linux` eksik kalıp Linux istemcisi sessizce Windows
paketini indirmişti. Digest/boyut da elle yazılıyordu → yanlış sha256 = kullanıcıda
"doğrulama başarısız". Bu betik ikisini de dosyalardan ÜRETİR.

Şema v2 yazar, v1 alanlarını da GERİYE UYUM için korur (sahadaki v1.8.0 istemcileri
`base`/`base_linux`/`base_mac` okur; yeni launcher `runtimes`/`models` okur).

Kullanım:
  python tools/release/make_manifest.py \
      --dir assets/release \
      --version 1.8.0 \
      --tag client-app-v1.8.0 \
      --repo mert61-python/pemf-update
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import sys
import time
import zipfile
from pathlib import Path

# ⚠️ CIKTI KODLAMASI SABITLENIR (denetim 2026-08-18): betigin Turkce mesajlari (`Yazıldı:` vb.)
# konsol kod sayfasi `ı`yi kodlayamayan bir Windows makinesinde `UnicodeEncodeError` firlatiyordu.
# Manifest DOSYASI yazildiktan SONRA, yalnizca yazdirma sirasinda cokuyordu → dosya diskte dogru
# ama cikis kodu 1: yayin otomasyonu adimi "basarisiz" sanip durur. Sahibin makinesinde kod sayfasi
# cp1254 oldugu icin hic gorunmedi; GitHub Windows runner'inda (cp1252) `test_manifest_degismeyen_
# paket_url.py` bunu yakaladi. `bootstrap.ps1`in vaadi "herhangi bir laptopta build+publish" oldugu
# icin bu tasinabilirlik hatasidir.
for _akis in (sys.stdout, sys.stderr):
    try:
        _akis.reconfigure(encoding="utf-8", errors="replace")  # type: ignore[union-attr]
    except Exception:  # noqa: BLE001 — eski/yonlendirilmis akisda reconfigure yoksa sessizce gec
        pass

# dosya adı -> (v2 bölümü, v2 anahtarı, v1 anahtarı)
# ⚠️ D4.32 (B-9.5 · B-11.4): Windows tek-parçası (`base.zip` → `runtimes.win-x64` + v1 `base`) bu tablodan ÇIKTI. 1.9.48'de
# (2026-09-11, sahip kararı) monolit KALICI olarak YAYINLANMAZ oldu ve canlı manifestte `runtimes` boş; ama satır durduğu
# sürece klasörde bir `base.zip` (bayraksız `make_base_zip` onu üretiyordu) yayınlanmamış bir URL'ye bağlanıyordu, önceki
# manifestteki win-x64 tek-parçası ise "bayat" diye yayını durduruyordu. linux/mac tek-parçaları (ayrı runner'lar) AYNEN kalır.
# Kapı: tools/build/tests/test_monolit_VARSAYILAN_DEGIL_runtimes_BOS_D432.py
WIN_TEK_PARCA = "base.zip"
ASSETS = {
    "base-linux.zip": ("runtimes", "linux-x64", "base_linux"),
    "base-mac.zip": ("runtimes", "mac-arm64", "base_mac"),
    "home.zip": ("models", "home", None),
    "vet.zip": ("models", "vet", None),
    "research.zip": ("models", "research", None),
}

# ── FAZ 4.5 (2026-08-26, docs/scratch-entegrasyon-plani.md): PROFIL EK PARCALARI ─────
# 2 GiB asset siniri (OLCULDU: HTTP 422) buyuk PT'leri research.zip'e sokamiyor.
# Parca zip'leri manifest'in OPSIYONEL `model_parts` alaninda gider — YALNIZ
# launcher >=1.9.39 okur; eski launcher'lar alani yok sayar (deny_unknown_fields
# yok — manifest.rs kaniti) ve davranislari bit degismeden surer. Bu yuzden
# v1 `profiles`e ASLA aynalanmaz. dosya adi -> (profil, parca sirasi 0-tabanli).
PARCA_ASSETS = {
    "research-2.zip": ("research", 0),
}

# ── KATMANLI PAKETLER (v1.9.13+) ─────────────────────────────────────────────────────────
# ⚠️ DENETİM 2026-08-09 (ENGEL): bu betik `layers`i ne ÜRETİYOR ne de TAŞIYORDU. Manifest her
# yeniden üretildiğinde bölüm DÜŞÜYOR ve client >=1.9.13 tek-parça `runtimes`e geri dönüyordu:
# sıradan bir sürümde 71 MB yerine 1,25 GB indirme. Sessiz, çünkü her şey "çalışmaya" devam eder.
# dosya adı -> (platform anahtarı, katman adı)
LAYER_ASSETS = {
    "base-app.zip": ("win-x64", "app"),
    "base-deps.zip": ("win-x64", "deps"),
    "base-linux-app.zip": ("linux-x64", "app"),
    "base-linux-deps.zip": ("linux-x64", "deps"),
    "base-mac-app.zip": ("mac-arm64", "app"),
    "base-mac-deps.zip": ("mac-arm64", "deps"),
}

# Bu betiğin ÜRETEMEYECEĞİ, yalnızca ÖNCEKİ manifest'ten TAŞINAN bloklar. Hepsi ayrı bir yayın
# kanalında (launcher-v* tag'i) üretilir; burada dosyaları YOKTUR. Taşınmazlarsa sessizce ölürler.
#   launcher → client'ın kendi oto-güncellemesi
#   mobile   → APK'nın kendi oto-güncellemesi (versionCode karşılaştırması)
CARRY_ONLY = ("launcher", "mobile")

# ── D4.31 (B-9.4): APP KATMANI KURULABİLİR Mİ ───────────────────────────────────────────────
# Bu betik yereldeki base-app.zip'in sha'sını İÇERİĞİNE BAKMADAN mühürlüyordu. Ölçüldü: guii'deki
# yerel base-app.zip 7 girdilik bir taslaktı (6 betik + _app_roots.json, EXE YOK) ve `make_manifest`
# onu çıkış 0 ile canlı URL'ye bağlardı → taze kurulum, "Onar" ve geri çağırma (min_supported_version)
# launcher'da `backend_path` bulunamadığı için fail-closed düşer. Acil geri çekme (`--rollout 0`) bu
# klasörle koşulduğunda gerçekçi bir yol. Kontrol yalnız YEREL app paketine bakar (taşınan katmana değil).
# Kapı: tools/build/tests/test_paketleme_DOGRULAMADAN_once_YAYIN_DIZINI_EZILMEZ_D431.py
APP_ASGARI_YAPI = {
    "win-x64": ("PEMF_Backend/PEMF_Backend.exe", "PEMF_Backend/_app_roots.json"),
    "linux-x64": ("PEMF_Backend/PEMF_Backend", "PEMF_Backend/_app_roots.json"),
    "mac-arm64": ("PEMF_Backend/PEMF_Backend", "PEMF_Backend/_app_roots.json"),
}


# ── Y176 (S-YH.7 = S-4BI.9): YAYIN DİZİNİNE YAZIM YEŞİL-SÜİT DAMGASI İSTER ─────────────────────────────────────────
# Bu betik yayın dizinine (`assets/release`) doğrudan çağrıyla da yazabiliyordu → Y30 (yayın öncesi ZORUNLU tam süit) atlanırdı
# (BUILD.md §6 uyarısı yalnız sözdü). Artık yayın dizinine yazmak `tools/release/yayin_oncesi_suit.ps1`'in TAM kipte (kancasız) geçince
# git dizinine yazdığı damgayı ister: AYNI HEAD · ≤ 24 sa · kip TAM. TEK İSTİSNA — ACİL FREN: paket kimliği (url / sha256 / size /
# sürüm / etiket …) ÖNCEKİ manifestle AYNI ve yalnız `--rollout` / `--launcher-rollout` DÜŞÜRÜLÜYORSA damgasız yazılır ve bu yüksek
# sesle günlüğe yazılır (bozuk bir yayını durdurmak ~1,5 sa süit beklemez — BUILD.md "Bozuk bir yayını geri çekmek"). Testler geçici
# dizine yazar → etkilenmez. Kapı: tools/build/tests/test_Y176_yesil_suit_damgasi.py
KOK_DIZINI = Path(__file__).resolve().parents[2]
YAYIN_DIZINI = KOK_DIZINI / "assets" / "release"
# 18K K4 · D3.43 · Y38: paket sır taraması tek kaynaktan (make_base_zip / Inno ile AYNI kural); gömülü Python (._pth) yolu kendisi eklemez.
sys.path.insert(0, str(KOK_DIZINI / "tools" / "build"))
import paket_sir_taramasi  # noqa: E402

DAMGA_ADI = "pemf-y30-damga.json"
DAMGA_AZAMI_SN = 24 * 3600
#: Paket kimliği: bu adlı yaprakların (yol + değer) kümesi değişmiyorsa yayın YENİ bir yazılım taşımıyordur. Açıklama alanları
#: (`_…`, `notes`) ve `rollout` kimliğe GİRMEZ.
_KIMLIK_ANAHTARLARI = frozenset(
    {
        "url",
        "sha256",
        "size",
        "kind",
        "installer_url",
        "version",
        "versionCode",
        "tag",
        "schema",
        "min_supported_version",
    }
)


def yayin_dizinine_mi(yol: Path, yayin: Path | None = None) -> bool:
    """`yol` yayın dizininin (bağlantılar çözülerek, büyük / küçük harf duyarsız) içinde mi."""
    hedef = os.path.normcase(os.path.realpath(str(yol)))
    kok = os.path.normcase(os.path.realpath(str(yayin if yayin is not None else YAYIN_DIZINI)))
    try:
        return os.path.commonpath([hedef, kok]) == kok
    except ValueError:  # farklı sürücü
        return False


def _git_bilgisi(kok: Path) -> tuple[Path, str] | None:
    """(git dizini, HEAD) — okunamazsa None (fail-closed: damga doğrulanamaz)."""
    try:
        gd = subprocess.run(
            ["git", "-C", str(kok), "rev-parse", "--absolute-git-dir"], capture_output=True, text=True, timeout=30
        )
        hd = subprocess.run(["git", "-C", str(kok), "rev-parse", "HEAD"], capture_output=True, text=True, timeout=30)
    except (OSError, subprocess.SubprocessError):
        return None
    if gd.returncode or hd.returncode or not gd.stdout.strip() or not hd.stdout.strip():
        return None
    return Path(gd.stdout.strip()), hd.stdout.strip()


def _agac_ozeti(kok: Path) -> str | None:
    """GI3 · GI2-C.1: İZLENEN dosyalardaki commit'lenmemiş farkın sha256'sı (`git diff HEAD --binary`; temiz ağaç = boş farkın özeti).
    `yayin_oncesi_suit.ps1` süit BAŞINDA aynı bayt dizisini (`--output`) özetleyip damgaya `agac` yazar. Okunamazsa None (fail-closed).
    İzlenmeyen dosyalar (derleme çıktısı) özete girmez."""
    try:
        r = subprocess.run(
            ["git", "-C", str(kok), "diff", "HEAD", "--binary", "--no-color", "--no-ext-diff"],
            capture_output=True,
            timeout=120,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    return None if r.returncode else hashlib.sha256(r.stdout).hexdigest()


def damga_hatasi(kok: Path, simdi: float, git_bilgisi=None, git_agaci=None) -> str | None:
    """Y30 yeşil-süit damgası geçerli mi — geçerliyse None, değilse NEDEN (eylem söyleyen ileti çağıranda)."""
    bilgi = (git_bilgisi or _git_bilgisi)(kok)
    if bilgi is None:
        return "git dizini / HEAD okunamadi"
    gitdir, head = bilgi
    yol = Path(gitdir) / DAMGA_ADI
    try:
        d = json.loads(yol.read_text(encoding="utf-8-sig"))
    except FileNotFoundError:
        return f"damga YOK ({yol})"
    except (OSError, ValueError):
        return f"damga okunamadi / bozuk ({yol})"
    if not isinstance(d, dict):
        return "damga bicimi bozuk"
    if d.get("kip") != "TAM":
        return f"damga kipi TAM degil ({d.get('kip')!r})"
    if d.get("head") != head:
        return f"damga baska bir HEAD icin ({str(d.get('head'))[:12]} != {head[:12]})"
    z = d.get("zaman")
    if isinstance(z, bool) or not isinstance(z, (int, float)):
        return "damga zamani yok / bozuk"
    yas = simdi - z
    if yas < -300:
        return "damga zamani GELECEKTE (saat?)"
    if yas > DAMGA_AZAMI_SN:
        return f"damga BAYAT ({int(yas // 3600)} sa > {DAMGA_AZAMI_SN // 3600} sa)"
    # GI3 · GI2-C.1: süitten SONRA izlenen dosya değiştiyse paket test edilmemiş kodla derlenmiş olabilir (eskiden yalnız HEAD bakılıyordu).
    agac = (git_agaci or _agac_ozeti)(kok)
    if agac is None:
        return "calisma agaci farki okunamadi (git diff HEAD)"
    if d.get("agac") != agac:
        return "calisma agaci (izlenen dosyalar) suitteki halinden FARKLI ya da damgada yok - degisikligi commit'leyip suiti yeniden kosun"
    return None


def _yapraklar(o, yol=()):
    if isinstance(o, dict):
        for k, v in o.items():
            yield from _yapraklar(v, yol + (str(k),))
    elif isinstance(o, list):
        for i, v in enumerate(o):
            yield from _yapraklar(v, yol + (str(i),))
    else:
        yield yol, o


def paket_kimligi(m: dict) -> list:
    """Paketi tanımlayan yaprakların sıralı listesi (yol, değer) — açıklamalar (`_…`) ve `rollout` HARİÇ."""
    return sorted(
        ("/".join(y), json.dumps(v, sort_keys=True))
        for y, v in _yapraklar(m)
        if y and y[-1] in _KIMLIK_ANAHTARLARI and not any(p.startswith("_") for p in y)
    )


def _rolloutlar(m: dict) -> dict:
    return {"/".join(y): v for y, v in _yapraklar(m) if y and y[-1] == "rollout"}


def acil_fren_mi(manifest: dict, onceki: dict, rollout_verildi: bool) -> bool:
    """Y176 istisnası: paket kimliği AYNI + her rollout ≤ önceki (yoksa 100) + en az biri DÜŞTÜ + rollout açıkça verildi."""
    if not rollout_verildi or not onceki:
        return False
    if paket_kimligi(manifest) != paket_kimligi(onceki):
        return False
    yeni, eski = _rolloutlar(manifest), _rolloutlar(onceki)
    if any(y not in yeni for y in eski):  # önceki rollout alanı kayboldu = %100'e dönüş → fren DEĞİL
        return False
    dustu = False
    for y, r in yeni.items():
        o = eski.get(y, 100)
        if (
            isinstance(r, bool)
            or isinstance(o, bool)
            or not isinstance(r, (int, float))
            or not isinstance(o, (int, float))
        ):
            return False
        if r > o:
            return False
        if r < o:
            dustu = True
    return dustu


def app_katmani_eksikleri(path: Path, plat: str) -> list[str]:
    """Kurulabilir bir app katmanında olması gerekenlerden EKSİK olanlar (boş liste = tamam)."""
    try:
        with zipfile.ZipFile(path) as z:
            adlar = {i.filename.replace("\\", "/"): i.file_size for i in z.infolist()}
            bozuk = z.testzip()  # app katmanı küçük (~71 MB); yarım yazılmış/bozuk girdi burada görünür
    except (zipfile.BadZipFile, OSError, EOFError) as e:
        return [f"zip acilamadi ({e.__class__.__name__}: {e})"]
    eksik = [ad for ad in APP_ASGARI_YAPI[plat] if ad not in adlar]
    ikili = APP_ASGARI_YAPI[plat][0]
    if adlar.get(ikili) == 0:
        eksik.append(f"{ikili} 0 BAYT")  # 4B-2.2: bos ikili de kurulamaz
    if bozuk is not None:
        eksik.append(f"BOZUK girdi: {bozuk}")
    return eksik


def deps_katmani_eksikleri(path: Path) -> list[str]:
    """4B-2.2: deps katmanı en azından AÇILABİLİR bir zip mi (merkezi dizin + en az bir girdi)?

    testzip YOK (~1,2 GB; içerik bütünlüğü `make_base_zip`'in .tmp doğrulamasında) — 0 bayt / kesik / zip olmayan dosya
    burada görünür. Mühürlenen sha yüklenenle aynı olacağı için launcher'ın sha denetimi geçer, AÇMA düşerdi."""
    try:
        with zipfile.ZipFile(path) as z:
            n = len(z.infolist())
    except (zipfile.BadZipFile, OSError, EOFError) as e:
        return [f"zip acilamadi ({e.__class__.__name__}: {e})"]
    return [] if n else ["BOS zip (girdi yok)"]


# ── LN L10 (ortak build kimliği · D4B-İNCELEME §9 #7): İKİ KATMAN AYNI KOŞUDAN MI ─────────────────────────────────────────
# `make_base_zip` iki katmanı yerleştirip doğruladıktan sonra `base-katman-seti.json`'a ikisinin sha'sını yazar (katmanların İÇİNE
# değil — deps sha'sı sabit kalmalı). Bu betik iki katmanın AYNI build'den geldiğini ölçemiyordu: elle kurulmuş karma dizin
# (yeni app + eski deps) çıkış 0 ile mühürlenirdi — app yeni koda, deps eski kütüphanelere bakar. Yalnız win-x64 (kaydı üreten
# `make_base_zip` Windows'ta koşar); yerelde tek katman varsa taşıma kuralı geçerlidir (karma taşıma zaten engelli).
KATMAN_SETI = "base-katman-seti.json"


def katman_seti_tutarsizligi(dizin: Path) -> str | None:
    """Yereldeki win-x64 app + deps AYNI make_base_zip koşusundan mı? `None` = tutarlı / denetlenecek çift yok / kimlik YOK
    (karar S-LN.6: bu değişiklikten önceki çıktı dizini — yüksek sesli UYARI, RED değil; `make_base_zip` artık her başarılı
    koşuda yazar, karışık bir kopyada kimlik tutmaz → RED). Aksi: nedeni."""
    app, deps = dizin / "base-app.zip", dizin / "base-deps.zip"
    if not (app.exists() and deps.exists()):
        return None
    try:
        kayit = json.loads((dizin / KATMAN_SETI).read_text(encoding="utf-8"))
    except FileNotFoundError:
        print(
            f"[UYARI] {KATMAN_SETI} YOK — iki katmanin ayni `make_base_zip` kosusundan geldigi DENETLENEMEDI "
            "(eski cikti dizini?). Emin degilseniz `python tools/build/make_base_zip.py` ile yeniden uretin.",
            file=sys.stderr,
        )
        return None
    except (OSError, ValueError) as e:
        return f"{KATMAN_SETI} okunamadi ({e.__class__.__name__})"
    if not isinstance(kayit, dict):
        return f"{KATMAN_SETI} bicimi bozuk"
    beklenen = {k: (kayit.get(k) or {}).get("sha256") for k in ("app", "deps")}
    gercek = {"app": sha256(app), "deps": sha256(deps)}
    farkli = [k for k in ("app", "deps") if beklenen[k] != gercek[k]]
    if farkli:
        return f"KARMA set: {', '.join(farkli)} katmani bu dizindeki kimlikle (son make_base_zip kosusu) TUTMUYOR"
    return None


def yerel_paket_sir_bulgulari(dizin: Path) -> list[str]:
    """18K K4 · D3.43 · Y38: mühürlenecek YEREL paketlerin (katmanlar, profil ve parça zip'leri) sır bulguları (boş = temiz).

    Yayın dosyaları herkese açık depoya çıkar; yayımlanan sır geri alınamaz. Kural `tools/build/paket_sir_taramasi.py`'de (make_base_zip
    ve Inno ile AYNI). Bulgu değer TAŞIMAZ (konum + tür). Yerelde paket yoksa (acil fren / taşıma) tarama da yoktur."""
    yerel = [dizin / ad for ad in sorted({*ASSETS, *PARCA_ASSETS, *LAYER_ASSETS}) if (dizin / ad).exists()]
    return paket_sir_taramasi.tara(yerel)[0] if yerel else []


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", required=True, type=Path, help="paketlerin bulunduğu klasör")
    ap.add_argument("--version", required=True)
    ap.add_argument("--tag", required=True)
    ap.add_argument("--repo", required=True, help="örn. mert61-python/pemf-update")
    ap.add_argument("--out", type=Path, default=None, help="varsayılan: <dir>/manifest.json")
    ap.add_argument(
        "--drop-missing",
        action="store_true",
        help="Yerelde olmayan paketleri manifest'ten DÜŞÜR (varsayılan: mevcut manifest'ten taşı)",
    )
    ap.add_argument(
        "--allow-missing-launcher",
        action="store_true",
        help="'launcher' blogu olmadan manifest yazmaya IZIN VER (varsayilan: HATA). Blok "
        "duserse sahadaki tum client'larin oto-guncellemesi sessizce olur.",
    )
    ap.add_argument(
        "--allow-missing-mobile",
        action="store_true",
        help="'mobile' blogu olmadan manifest yazmaya IZIN VER (varsayilan: onceki manifest'te "
        "VARSA hata). Blok duserse sahadaki tum APK'larin oto-guncellemesi sessizce olur.",
    )
    ap.add_argument(
        "--rollout",
        type=int,
        default=None,
        metavar="0-100",
        help="Dagitim yuzdesi (layers.<platform>.rollout). SAHIP KARARI 2026-08-19: kademeli "
        "dagitim KALDIRILDI — verilmezse 100. Istisna: onceki manifest 0 (geri cekme) ise "
        "SESSIZCE 100'e donmez, acikca --rollout 100 gerekir. 0 = acil fren (hala gecerli).",
    )
    ap.add_argument(
        "--min-supported-version",
        default=None,
        metavar="X.Y.Z",
        help="GERI CAGIRMA: bu surumden ESKI kurulumlar destek disi → guncelleme rollout "
        "dilimine BAKILMAKSIZIN uygulanir. `--rollout 0` yalniz YENI dagitimi durdurur, "
        "sahadaki cihaza dokunmaz; bir bobin-guvenligi hatasinda asil gereken budur. "
        "Bos string ('') vererek KALDIRILIR.",
    )
    ap.add_argument(
        "--drop-platform",
        action="append",
        default=[],
        metavar="PLATFORM",
        help="Bu platformu manifest'ten TAMAMEN cikar (runtimes + layers + v1 anahtari). "
        "Ornek: --drop-platform mac-arm64 --drop-platform linux-x64. "
        "SEBEP: paketi bayat/desteklenmeyen bir platformu manifest'te tutmak, o platformda "
        "ESKI ve KENDINI GUNCELLEYEMEYEN bir cihaz kurulmasina yol acar; client 'paket yok' "
        "deyip DURMASI daha iyidir. `--drop-missing`ten farki: yalnizca SECILEN platformu "
        "kaldirir, digerlerinin tasinmasini bozmaz.",
    )
    ap.add_argument(
        "--launcher-rollout",
        type=int,
        default=None,
        metavar="0-100",
        help="LAUNCHER self-update yuzdesi (launcher.rollout). Bozuk bir client yayinindan "
        "donmenin TEK yolu budur: yeni launcher kurulduktan sonra eskisi calistirilamaz. "
        "0 = yayini ANINDA durdur. Runtime rollout'undan AYRI bir karardir.",
    )
    args = ap.parse_args()

    if args.rollout is not None and not (0 <= args.rollout <= 100):
        print("[HATA] --rollout 0-100 araliginda olmali.", file=sys.stderr)
        return 1
    if args.launcher_rollout is not None and not (0 <= args.launcher_rollout <= 100):
        print("[HATA] --launcher-rollout 0-100 araliginda olmali.", file=sys.stderr)
        return 1

    # D4.31: yereldeki app paketi kurulabilir değilse HİÇBİR ŞEY yazılmaz (sha mühürlenmeden ÖNCE).
    kurulamaz = []
    for _ad, (_plat, _katman) in LAYER_ASSETS.items():
        _yol = args.dir / _ad
        if _yol.exists():
            _eksik = app_katmani_eksikleri(_yol, _plat) if _katman == "app" else deps_katmani_eksikleri(_yol)
            if _eksik:
                kurulamaz.append((_ad, _eksik))
    if kurulamaz:
        print("[HATA] app katmani KURULABILIR DEGIL — manifest YAZILMADI:", file=sys.stderr)
        for _ad, _eksik in kurulamaz:
            print(f"  - {_ad}: {', '.join(_eksik)}", file=sys.stderr)
        print(
            "  Bu paket yayinlansaydi taze kurulum, 'Onar' ve geri cagirma launcher'da backend bulunamadigi icin dusuyordu.\n"
            "  Cozum: `python tools/build/make_base_zip.py` ile paketleri YENIDEN uretin (VALIDATION: PASS gorun).\n"
            "  Acil geri cekme (--rollout 0 / --launcher-rollout 0) icin yeni paket GEREKMEZ: base-app.zip ve\n"
            "  base-deps.zip'i bu klasorden kaldirin, katmanlar ONCEKI manifestten aynen tasinir.",
            file=sys.stderr,
        )
        return 1

    # LN L10: iki katman AYNI koşudan değilse HİÇBİR ŞEY yazılmaz (sha mühürlenmeden ÖNCE).
    _karma = katman_seti_tutarsizligi(args.dir)
    if _karma:
        print(f"[HATA] {_karma} — manifest YAZILMADI.", file=sys.stderr)
        print(
            "  Cozum: `python tools/build/make_base_zip.py` ile IKI katmani birlikte yeniden uretin (VALIDATION: PASS).\n"
            "  Acil geri cekme icin paket GEREKMEZ: base-app.zip ve base-deps.zip'i bu klasorden kaldirin.",
            file=sys.stderr,
        )
        return 1

    # 18K K4 · D3.43 · Y38: mühürlenecek HER yerel paket sır taramasından geçer; isabet → HİÇBİR ŞEY yazılmaz (sha mühürlenmeden ÖNCE).
    _sir = yerel_paket_sir_bulgulari(args.dir)
    if _sir:
        print(
            "[HATA] pakette SIR bulundu — manifest YAZILMADI (deger yazdirilmaz; yalniz konum ve tur):", file=sys.stderr
        )
        for _b in _sir:
            print(f"  - {_b}", file=sys.stderr)
        print(
            "  Cozum: dosyayi derleme agacindan cikarin (spec / `tools/build/paket_sir_taramasi.py` kurallari) ve\n"
            "  `python tools/build/make_base_zip.py` ile paketleri yeniden uretin (VALIDATION: PASS).",
            file=sys.stderr,
        )
        return 1

    base_url = f"https://github.com/{args.repo}/releases/download/{args.tag}"
    out_path = args.out or (args.dir / "manifest.json")

    manifest: dict = {
        "schema": 2,
        "version": args.version,
        "tag": args.tag,
        "runtimes": {},
        # Katmanlı paketler (client >=1.9.13 bunu TERCİH EDER; `runtimes` eski client'lar için kalır).
        "layers": {},
        "models": {},
        # v1 geriye uyum: profiles + base/base_linux/base_mac aşağıda doldurulur.
        "profiles": {},
    }

    # Önceki manifest TEK KEZ okunur: taşıma, rollout korunumu ve "sessizce kaybetme" denetiminin
    # üçü de ona bakar. (Eskiden iki ayrı yerde okunuyordu.)
    prev_path = out_path if out_path.exists() else (args.dir / "manifest.json")
    prev: dict = {}
    if prev_path.exists():
        try:
            prev = json.loads(prev_path.read_text(encoding="utf-8"))
        except Exception as e:  # bozuk önceki manifest sessizce yutulmamalı
            print(f"[HATA] mevcut manifest okunamadı ({prev_path}): {e}", file=sys.stderr)
            return 1

    found, missing, url_korundu = [], [], []
    for name, (section, key, v1_key) in ASSETS.items():
        path = args.dir / name
        if not path.exists():
            missing.append(name)
            continue
        _sha = sha256(path)
        _url = f"{base_url}/{name}"
        # ══════════════════════════════════════════════════════════════════════════════════════
        # ICERIK DEGISMEDIYSE URL'yi TASIMA (DENETIM 2026-08-17) — SESSIZ 404.
        #
        # Burada URL kosulsuz `--tag`ten yeniden kuruluyordu. Ama BUILD.md bolum 6'nin yukleme
        # listesi yalniz base-app.zip / base-deps.zip / manifest.json iceriyor: `home.zip` paket
        # klasorunde DURUYOR ve yayindakiyle BIREBIR AYNI. Siradan bir app yayininda
        # `--tag client-app-v1.9.16` verilince `models.home`/`profiles.home` URL'si o etikete
        # tasiniyor, o etikete home.zip YUKLENMIYOR → 404. Sonuc: "Ev Sahibi" profilini secen her
        # YENI kurulum ve her "Onar" hata ile duser (net.rs 404'u deterministik sayar, tekrar
        # denemez). vet.zip/research.zip yerelde olmadigi icin TASINIR ve URL'leri korunur →
        # uc profilden TAM OLARAK BIRI kirilir.
        #
        # HICBIR MEVCUT KAPI GOREMEZ: `sha256` DEGISMEDIGI icin test_manifest_consistency,
        # manifest.rs::depodaki_gercek_manifest_ayristirilir ve URL-pin kontrolu yesil kalir.
        # `--drop-missing` de ise yaramaz — dosya *var*.
        #
        # DOGRU DAVRANIS: sha onceki manifest'tekiyle AYNIYSA URL KORUNUR (asset o eski etikette
        # zaten yayinda ve bayt-bayt ayni). sha DEGISTIYSE URL yeni etikete tasinir.
        # Kilit: tools/build/tests/test_manifest_degismeyen_paket_url.py
        # ══════════════════════════════════════════════════════════════════════════════════════
        _onceki = (prev.get(section) or {}).get(key) or {}
        _onceki_url = str(_onceki.get("url") or "")
        if _onceki_url and str(_onceki.get("sha256") or "") == _sha and _onceki_url != _url:
            _url = _onceki_url
            # ⚠️ ASCII: bu betigin cikisi cp1254 konsola yaziliyor; ok karakteri (→)
            # UnicodeEncodeError ile SUREC COKMESINE yol acar (olculdu).
            # ⚠️ Etiket cikarimi SAVUNMALI: elle duzenlenmis/bozuk bir URL'de `rsplit('/', 2)[-2]`
            # IndexError verir ve manifest uretimini COKERTIRDI — oysa bu yalnizca bir LOG etiketi.
            _parca = _onceki_url.rsplit("/", 2)
            _etiket = _parca[-2] if len(_parca) >= 2 else "?"
            url_korundu.append(f"{name} (sha ayni, etiket: {_etiket})")
        entry = {
            "url": _url,
            "sha256": _sha,
            "size": path.stat().st_size,
            "kind": "zip",
        }
        manifest[section][key] = entry
        # v1 alanları
        if section == "models":
            manifest["profiles"][key] = entry
        elif v1_key:
            manifest[v1_key] = entry
        found.append(f"{name} -> {section}.{key}")

    # --- Eksikleri mevcut manifest'ten TAŞI (varsayılan davranış) ----------------
    # Paketler farklı runner'larda üretilip doğrudan release'e yüklenir (ör. base-linux.zip
    # Linux CI'da üretilir, bu makinede HİÇ bulunmaz). Yerelde yok diye düşürülürse o
    # platformun istemcisi kurulum yapamaz hale gelir — sessiz regresyon. Bu yüzden
    # varsayılan MERGE'dir; kasten silmek için --drop-missing gerekir.
    carried = []
    if missing and not args.drop_missing and prev:
        for name in list(missing):
            section, key, v1_key = ASSETS[name]
            # v2'den, yoksa v1 alanından al.
            entry = (prev.get(section) or {}).get(key)
            if entry is None and v1_key:
                entry = prev.get(v1_key)
            if entry is None and section == "models":
                entry = (prev.get("profiles") or {}).get(key)
            if entry is not None:
                manifest[section][key] = entry
                if section == "models":
                    manifest["profiles"][key] = entry
                elif v1_key:
                    manifest[v1_key] = entry
                missing.remove(name)
                carried.append(f"{name} -> {section}.{key} (mevcut manifest'ten)")

    # D4.32: Windows tek-parçası ne üretilir ne taşınır — ama SESSİZ değil.
    if (prev.get("runtimes") or {}).get("win-x64") or prev.get("base"):
        print(
            "[manifest] NOT: onceki manifestteki runtimes.win-x64 / v1 `base` (tek-parca) TASINMADI — 1.9.48'den beri "
            "YAYINLANMAZ; client <=1.9.12 kuramaz (launcher >=1.9.51 katmanlari kullanir).",
            file=sys.stderr,
        )
    if (args.dir / WIN_TEK_PARCA).exists():
        print(
            f"[UYARI] klasorde {WIN_TEK_PARCA} var: 1.9.48'den beri YAYINLANMAZ ve manifeste GIRMEZ — yuklemeyin "
            "(`gh release upload *.zip` jokeri onu da alir). `python tools/build/make_base_zip.py` bayraksiz kosuda siler.",
            file=sys.stderr,
        )

    # ── FAZ 4.5: PROFIL PARCALARI (model_parts) — ASSETS ile AYNI kurallar ──────────────────
    # URL-koruma: sha ayniysa eski etiket URL'i KORUNUR (ayni sessiz-404 dersi).
    # Yerelde yoksa oncekinden AYNEN tasinir (--drop-missing dusurur). Ne yerelde ne
    # oncekinde varsa alan HIC yazilmaz -> bugunku manifest bit degismez.
    for name, (profil, idx) in PARCA_ASSETS.items():
        path = args.dir / name
        _onceki_liste = (prev.get("model_parts") or {}).get(profil) or []
        _onceki = _onceki_liste[idx] if idx < len(_onceki_liste) else {}
        if not path.exists():
            if _onceki and not args.drop_missing:
                _liste = manifest.setdefault("model_parts", {}).setdefault(profil, [])
                while len(_liste) <= idx:
                    _liste.append(None)
                _liste[idx] = _onceki
                carried.append(f"{name} -> model_parts.{profil}[{idx}] (mevcut manifest'ten)")
            continue
        _sha = sha256(path)
        _url = f"{base_url}/{name}"
        _onceki_url = str(_onceki.get("url") or "")
        if _onceki_url and str(_onceki.get("sha256") or "") == _sha and _onceki_url != _url:
            _url = _onceki_url
            _parca = _onceki_url.rsplit("/", 2)
            _etiket = _parca[-2] if len(_parca) >= 2 else "?"
            url_korundu.append(f"{name} (sha ayni, etiket: {_etiket})")
        _liste = manifest.setdefault("model_parts", {}).setdefault(profil, [])
        while len(_liste) <= idx:
            _liste.append(None)
        _liste[idx] = {"url": _url, "sha256": _sha, "size": path.stat().st_size, "kind": "zip"}
        found.append(f"{name} -> model_parts.{profil}[{idx}]")
    # Parca zinciri KESINTISIZ olmali: [None, parca2] gibi delikli liste launcher'da
    # serde hatasi -> TUM manifest reddi demektir. Uretimde yakala.
    for _profil, _liste in (manifest.get("model_parts") or {}).items():
        if any(e is None for e in _liste):
            raise SystemExit(
                f"[HATA] model_parts.{_profil} icinde eksik parca (None) — "
                "parca dosyalari/tasima zinciri kesintisiz olmali"
            )

    # ── KATMANLAR: yereldeki app/deps paketlerinden ÜRET, eksikleri ÖNCEKİNDEN taşı ──────────
    for name, (plat, katman) in LAYER_ASSETS.items():
        path = args.dir / name
        if not path.exists():
            continue
        _sha = sha256(path)
        _url = f"{base_url}/{name}"
        # ICERIK DEGISMEDIYSE URL'yi TASIMA — yukaridaki ASSETS kuralinin KATMANLARA uyarlanmasi
        # (2026-08-19 yayininda yakalandi): deps sha'si paket-belirlenimciligi sayesinde yayinlar
        # arasi SABIT kaliyor; URL kosulsuz yeni etikete tasininca iki kotu secenek doguyordu:
        # deps yeni etikete YUKLENMEZSE her taze kurulum 404 alir; YUKLENIRSE her yayinda 1,4 GB
        # gereksiz yukleme. sha onceki manifest'tekiyle AYNIYSA asset eski etikette bayt-bayt
        # ayni yayindadir -> URL korunur. Kilit: tools/build/tests/test_manifest_degismeyen_paket_url.py
        _onceki = ((prev.get("layers") or {}).get(plat) or {}).get(katman) or {}
        _onceki_url = str(_onceki.get("url") or "")
        if _onceki_url and str(_onceki.get("sha256") or "") == _sha and _onceki_url != _url:
            _url = _onceki_url
            _parca = _onceki_url.rsplit("/", 2)
            _etiket = _parca[-2] if len(_parca) >= 2 else "?"
            url_korundu.append(f"{name} (sha ayni, etiket: {_etiket})")
        manifest["layers"].setdefault(plat, {})[katman] = {
            "url": _url,
            "sha256": _sha,
            "size": path.stat().st_size,
            "kind": "zip",
        }
        found.append(f"{name} -> layers.{plat}.{katman}")

    # `--drop-missing` "öncekinden HİÇBİR ŞEY taşıma" demektir. Katmanlar yerelde ÜRETİLEBİLDİĞİ
    # için diğer varlıklarla aynı sınıftadır ve bu bayrağa uyar. (`launcher`/`mobile` uymaz:
    # onlar burada üretilemez, taşınmazlarsa hiç var olamazlar.)
    for plat, onceki in ({} if args.drop_missing else (prev.get("layers") or {})).items():
        if not isinstance(onceki, dict):
            continue
        yeni = manifest["layers"].setdefault(plat, {})
        # Bir katman yerelde üretildiyse DİĞERİ de aynı yayından olmalı: karışık bir set
        # (yeni `app` + eski `deps`) tutarsız kurulum demektir — app yeni koda, deps eski
        # kütüphanelere bakar. Bu yüzden taşıma YALNIZ bu platform için yerelde HİÇBİR katman
        # üretilmediğinde yapılır. Karar döngüden ÖNCE alınmalı: `app` taşındıktan sonra
        # sözlük dolduğu için aynı koşul `deps`i sessizce atlıyordu.
        yerelde_uretildi = bool(yeni)
        if not yerelde_uretildi:
            for katman in ("app", "deps"):
                if katman in onceki:
                    yeni[katman] = onceki[katman]
                    carried.append(f"layers.{plat}.{katman} (mevcut manifest'ten)")
        if not yeni:
            manifest["layers"].pop(plat, None)

    # rollout: dosyalardan TÜRETİLEMEZ, bir YAYIN KARARIDIR.
    # SAHİP KARARI (2026-08-19 gece): KADEMELİ DAĞITIM KALDIRILDI — bayrak verilmezse VARSAYILAN
    # ARTIK 100 (eskiden önceki değer korunuyordu; %10'da unutulmuş yayınlar oluyordu, bkz.
    # pemf-yayin-2026-08-18 "ROLLOUT %10'DA AÇIK KALDI").
    # ⚠️ TEK İSTİSNA — GERİ ÇEKME FRENİ KORUNUR: önceki manifest'te rollout=0 (bilinçli geri
    # çekme; bozuk yayından dönüşün TEK yolu) ise bayraksız yeniden-üretim onu SESSİZCE 100'e
    # DÖNDÜREMEZ — 0 korunur ve yüksek sesle uyarılır. %100'e dönüş ancak açıkça `--rollout 100`
    # ile olur. Kilit: tools/build/tests/test_make_manifest.py::test_KRITIK_geri_cekilmis_rollout_SIFIRLANMAZ.
    for plat, katmanlar in manifest["layers"].items():
        if args.rollout is not None:
            katmanlar["rollout"] = args.rollout
        else:
            onceki_r = ((prev.get("layers") or {}).get(plat) or {}).get("rollout")
            if onceki_r == 0:
                katmanlar["rollout"] = 0
                print(
                    f"[UYARI] layers.{plat}.rollout=0 KORUNDU (geri cekilmis yayin) — "
                    "%100'e donmek icin acikca --rollout 100 verin."
                )
            else:
                katmanlar["rollout"] = 100

    # ── AÇIKÇA ÇIKARILAN PLATFORMLAR ────────────────────────────────────────────────────────
    # ⚠️ 2026-08-09 (Tier 1): bayat/desteklenmeyen bir platformu manifest'te tutmak, o platformda
    # ESKİ ve KENDİNİ GÜNCELLEYEMEYEN bir cihaz kurulmasına yol açar (self-update Windows'a özel;
    # `layers` yoksa rollout freni de yok → bozuk yayın geri çekilemez). Client'ın "bu platform
    # için paket yok" deyip DURMASI, sessizce kilitli bir cihaz kurmasından iyidir.
    dusurulen = []
    for plat in args.drop_platform or []:
        vardi = plat in manifest["runtimes"] or plat in manifest["layers"]
        manifest["runtimes"].pop(plat, None)
        manifest["layers"].pop(plat, None)
        for _name, (_sec, _key, _v1) in ASSETS.items():
            if _sec == "runtimes" and _key == plat and _v1:
                manifest.pop(_v1, None)
        if vardi:
            dusurulen.append(plat)

    # ── GERİ ÇAĞIRMA EŞİĞİ ──────────────────────────────────────────────────────────────────
    # Verilmezse ÖNCEKİ değer korunur: yeniden üretim, yürürlükteki bir geri çağırmayı sessizce
    # kaldırmamalı (rollout geri-çekmesiyle aynı gerekçe).
    if args.min_supported_version is not None:
        if args.min_supported_version.strip():
            manifest["min_supported_version"] = args.min_supported_version.strip()
    elif prev.get("min_supported_version"):
        manifest["min_supported_version"] = prev["min_supported_version"]

    # ── Açıklama notları (_*) ve YALNIZCA-TAŞINAN bloklar ───────────────────────────────────
    for k, v in prev.items():
        if k.startswith("_") and k not in manifest:
            manifest[k] = v

    # ── launcher bloğu: ÜRETİLMEZ, TAŞINIR (denetim 2026-08-04, P2) ──────────────
    # `launcher{version,url,installer_url,sha256,size}` client'ın KENDİ oto-güncellemesini
    # besler: launcher/app/src/main.rs `manifest.launcher.as_ref().and_then(...)` — alan
    # Option olduğu için YOKSA kontrol SESSİZCE atlanır, hiçbir hata görünmez.
    # Bu blok ASSETS tablosunda YOK ve yukarıdaki taşıma döngüsü yalnız ASSETS'i geziyor →
    # manifest her yeniden üretildiğinde launcher bloğu DÜŞÜYORDU. Sonuç: sahadaki TÜM
    # client'lar oto-güncellemeyi kalıcı olarak kaybeder. Setup.exe ayrı bir yayın kanalı
    # (launcher-v* tag'i) olduğundan burada üretilemez → mevcut manifest'ten AYNEN taşınır.
    # ⚠️ 2026-08-09: `mobile` de aynı sınıfa eklendi (bkz. CARRY_ONLY) — o da ayrı bir tag'de
    # yayınlanır, burada üretilemez ve taşınmazsa sahadaki TÜM APK'lar güncellemeyi kaybeder.
    for _blok in CARRY_ONLY:
        _deger = prev.get(_blok)
        if _deger:
            manifest[_blok] = _deger
            # ⚠️ 2026-08-09 (Tier 1): launcher self-update'inin geri-çekme anahtarı. Runtime'da
            # bu fren vardı ama güncellemeyi YÖNETEN bileşende yoktu; bozuk bir client yayını
            # sahadaki her cihaza gidiyor ve dönüş yolu kalmıyordu.
            if _blok == "launcher":
                if args.launcher_rollout is not None:
                    manifest[_blok] = {**_deger, "rollout": args.launcher_rollout}
                else:
                    # SAHİP KARARI (2026-08-19): kademeli dağıtım yok — bayraksız üretimde
                    # launcher.rollout da 100'e çekilir; TEK istisna bilinçli geri çekme (0),
                    # o SESSİZCE dirilmez (uyarıyla korunur; dönüş ancak --launcher-rollout 100).
                    _onceki_lr = _deger.get("rollout")
                    if _onceki_lr == 0:
                        print(
                            "[UYARI] launcher.rollout=0 KORUNDU (geri cekilmis yayin) — "
                            "%100'e donmek icin acikca --launcher-rollout 100 verin."
                        )
                    else:
                        manifest[_blok] = {**_deger, "rollout": 100}
            _s = _deger.get("version") or (_deger.get("android") or {}).get("version") or "?"
            carried.append(f"{_blok} v{_s} (mevcut manifest'ten)")
        elif prev_path.exists():
            print(
                f"[UYARI] mevcut manifest'te '{_blok}' bloğu YOK → ilgili oto-güncelleme "
                f"ÇALIŞMAYACAK. İlgili yayından sonra bloğu elle ekleyin.",
                file=sys.stderr,
            )
    if not prev_path.exists():
        print(
            "[UYARI] önceki manifest bulunamadı → 'launcher'/'mobile' blokları taşınamadı; "
            "client ve APK oto-güncellemesi ÇALIŞMAYACAK.",
            file=sys.stderr,
        )

    # ── MONOLİT KALDIRMANIN 2. FAZI (2026-09-11, sahip onayı) ───────────────────────────────
    # ⚠️ ESKİ KOŞUL `if not manifest["runtimes"]` İDİ ve monolit (`base.zip`) yayından
    # çıkarılınca manifest ÜRETİLEMİYORDU. Bu, launcher 1.9.51'de düzeltilen hatanın
    # YAYINCI TARAFINDAKİ AYNISI: orada `platform_supported` yalnız `runtimes`e bakıyor,
    # katmanları saymıyordu ve "bu platform için paket yayınlanmadı" deyip kurulumu
    # kilitliyordu. Burada da tek-parça kopya, kurulabilirliğin TEK ölçütü sanılmış.
    #
    # Doğru kural: bir platform `runtimes` YA DA `layers` üzerinden kurulabiliyorsa paket
    # VARDIR. İkisi de boşsa gerçekten kurulacak bir şey yok → hata.
    if not manifest["runtimes"] and not manifest["layers"]:
        print(
            "[HATA] hiçbir kurulabilir paket yok (ne runtimes ne layers) — manifest yazılmadı.",
            file=sys.stderr,
        )
        return 1
    if not manifest["runtimes"]:
        # ⚠️ SESSİZ DEĞİL: tek-parça kopya olmadan client <=1.9.12 kuramaz (o sürümler yalnız
        # `base`/`runtimes` okur). Sahada 1.9.51 var, ama bu bilgi yayın çıktısında GÖRÜNMELİ —
        # bir gün eski bir cihaz ortaya çıkarsa sebebi burada yazılı olsun.
        print(
            "[manifest] NOT: tek-parça `base.zip` YOK, kurulum yalnız KATMANLI yoldan yapılır. "
            "client <=1.9.12 bu manifestle kuramaz (>=1.9.13 katmanları tercih eder, "
            "launcher >=1.9.51 platform kontrolünde katmanları da sayar).",
            file=sys.stderr,
        )

    # ⚠️ DENETİM 2026-08-04 (P3): `launcher` bloğu düşerse yalnızca stderr'e UYARI basılıp ÇIKIŞ
    # KODU 0 ile manifest yazılıyordu. Yayın akışı (publish_release.ps1 / CI) sıfır çıkışı
    # "başarılı" sayar → sahadaki TÜM client'lar için oto-güncelleme SESSİZCE ölür ve bu ancak
    # kimse güncelleme alamayınca fark edilir. Uyarı, sessiz bir üretim arızasını durdurmaz.
    # Bilerek launcher'sız manifest üretmek isteyen açıkça `--allow-missing-launcher` demeli.
    if not manifest.get("launcher") and not args.allow_missing_launcher:
        print(
            "[HATA] 'launcher' bloğu YOK — client oto-güncellemesi ÇALIŞMAZDI, manifest "
            "yazılmadı. Bilerek istiyorsanız --allow-missing-launcher verin.",
            file=sys.stderr,
        )
        return 1

    # ── ⚠️ DENETİM 2026-08-09 (ENGEL): SESSİZ KAYIP KAPISI ──────────────────────────────────
    # Yukarıdaki `launcher` kontrolü doğru fikrin TEK bir bölüme uygulanmış hâliydi. Asıl kural
    # şudur: ÖNCEKİ manifest'te olan bir bölüm, yenisinde SEBEPSİZ kaybolmamalı. `layers` ve
    # `mobile` tam olarak böyle düştü — ikisi de betiğe hiç eklenmemişti ve kayıp, herkes
    # 1,25 GB indirmeye başlayana / kimse APK güncellemesi almayana kadar GÖRÜNMEZ.
    # `--drop-missing` bunu bilerek yapmanın açık yoludur.
    if prev and not args.drop_missing:
        kayip = []
        if (
            (prev.get("layers") or {})
            and not manifest["layers"]
            and not any(p in (args.drop_platform or []) for p in (prev.get("layers") or {}))
        ):
            kayip.append("layers (client >=1.9.13 tek-parça base.zip'e düşer: ~71 MB yerine 1,25 GB)")
        # ⚠️ DENETİM 2026-08-23 (Y5): bu kapı ULAŞILAMAZDI. Yukarıdaki CARRY_ONLY taşıması
        # `manifest["mobile"]`ı `prev`ten zaten dolduruyor → `not manifest.get("mobile")` hiçbir
        # zaman doğru olamıyordu; `--allow-missing-mobile` bayrağı da fiilen işlevsizdi (testi
        # bile bayrağı hiç geçirmeden EXIT=0 bekliyordu). Yayıncı çalışan bir koruma sandı.
        # Doğru ölçüm: `prev`te VARDI ama çıktıya GEÇMEDİYSE — taşıma kodu bozulursa yakalanır.
        if prev.get("mobile") and not manifest.get("mobile"):
            if args.allow_missing_mobile:
                print("[manifest] UYARI: mobile bloğu bilerek düşürüldü (--allow-missing-mobile)")
            else:
                kayip.append("mobile (sahadaki tüm APK'lar oto-güncellemeyi kaybeder)")
        for plat in prev.get("layers") or {}:
            if plat in manifest["layers"] or plat in (args.drop_platform or []):
                continue
            kayip.append(f"layers.{plat}")
        # FAZ 4.5 (dusman-dogrulama 2026-08-27): model_parts da ayni kurala tabi —
        # PARCA_ASSETS tablosundan bir girdi silinirse/yeniden adlandirilirsa prev'teki
        # parca SESSIZCE duserdi; launcher >=1.9.39 tarafinda hedef birlesik-sha ana-sha'ya
        # doner, kurulu kayit 'ana+parca' oldugundan sahte guncelleme tetiklenir.
        for profil in prev.get("model_parts") or {}:
            if profil not in (manifest.get("model_parts") or {}):
                kayip.append(f"model_parts.{profil} (parca zip'leri sahadan sessizce kaybolur)")
        if kayip:
            print("[HATA] önceki manifest'te olan bölümler kayboluyor — manifest YAZILMADI:", file=sys.stderr)
            for k in kayip:
                print(f"  - {k}", file=sys.stderr)
            print("  Bilerek siliyorsanız --drop-missing (ya da --allow-missing-mobile) verin.", file=sys.stderr)
            return 1

    # ── YARIM KATMAN SETI: app VAR, deps YOK (ya da tersi) ─────────────────────────────────
    # Karisik set (yeni app + ESKI deps) URETMEME karari DEGISMEDI; burada yalnizca SONUCU
    # gorunur kiliyoruz. Yarim set SESSIZ bir eksiklik degil: launcher tarafinda RuntimeLayers'in
    # `app`/`deps` alanlari ZORUNLU (Option da default da yok) ve ayristirma hatasi yukari tasiniyor
    # -> client TUM manifest'i "missing field" ile reddeder. Kayip o platformla da sinirli degil:
    # `layers` bir harita oldugu icin mac icin yazilmis yarim set WINDOWS istemcisini de kirar.
    # Sonuc: kurulum, guncelleme ve min_supported_version geri cagirmasi TOPYEKUN durur.
    # Bu yuzden UYARI YETMEZ -> cikis kodu 1 ve manifest YAZILMAZ.
    yarim = [
        (plat, [k for k in ("app", "deps") if k not in katmanlar]) for plat, katmanlar in manifest["layers"].items()
    ]
    yarim = [(plat, eksik) for plat, eksik in yarim if eksik]
    if yarim:
        print("[HATA] YARIM KATMAN SETI - manifest YAZILMADI:", file=sys.stderr)
        for plat, eksik in yarim:
            print(f"  - layers.{plat}: {', '.join(eksik)} EKSIK", file=sys.stderr)
        print(
            "  Karisik set (yeni app + eski deps) BILEREK uretilmez; ama yarim set de YAYINLANAMAZ:\n"
            "  client ZORUNLU 'deps'/'app' alanini bulamayinca TUM manifest'i reddeder\n"
            "  (her platformda kurulum, guncelleme ve geri cagirma durur).\n"
            "  Cozum: eksik katmani da uretip pakete koyun ya da --drop-platform ile o platformu\n"
            "  manifestten tamamen cikarin.",
            file=sys.stderr,
        )
        return 1

    # ── ⚠️ DENETİM 2026-08-09 (ENGEL): TEK SÜRÜM, TEK YAZILIM ───────────────────────────────
    # Katmanlar bu yayında YENİ üretilmiş ama tek-parça `runtimes` ÖNCEKİ manifest'ten taşınmışsa,
    # ikisi FARKLI build'lerdendir. Sahada ölçüldü: 53 dosya farklı, `PEMF_Backend.exe` dahil →
    # client <=1.9.12 base.zip'ten ESKİ backend'i, >=1.9.13 layers'tan YENİ backend'i kuruyordu.
    # Aynı sürüm numarası altında iki farklı yazılım: bir arızanın hangi kodda olduğu bilinemez.
    # (D4.32: Windows tek-parçası 1.9.48'den beri yayınlanmaz ve ASSETS'te yok → bu kapı yalnız linux/mac tek-parçalarını
    # denetler; onlar ayrı runner'larda üretilir.)
    #
    # ⚠️ 2026-09-11 DÜZELTME — AYNI KÖR NOKTA **DÖRDÜNCÜ** YERDE.
    # Bu kapı "yerelde base.zip yok" ile "önceki manifest'ten BAYAT bir base TAŞINIYOR"u aynı
    # şey sanıyordu. Monolit 1.9.48'de KALICI olarak yayından çıkarıldı → `base.zip` bir daha
    # ASLA üretilmiyor → kapı her yayını bloke etmeye başladı. Oysa taşınacak bir tek-parça
    # YOKSA ayrışacak iki yazılım da yoktur; kapının koruduğu şey gerçekleşemez.
    # Aynı hata daha önce üç yerde bulunmuştu (hepsi 1.9.48'de): launcher `platform_supported`,
    # bu dosyadaki "hiçbir base paketi yok" kapısı ve `test_manifest_consistency` sayacı.
    # Ortak kök: **tek-parça kopyayı kurulabilirliğin/ tazeliğin TEK ölçütü saymak.**
    # Doğru ölçüt: önceki manifest o platform için gerçekten bir `runtimes` girdisi taşıyor mu?
    taze_katman = {p for p, _ in ((plat, k) for name, (plat, k) in LAYER_ASSETS.items() if (args.dir / name).exists())}
    bayat_ciftler = []
    for plat in taze_katman:
        for name, (section, key, _v1) in ASSETS.items():
            if section != "runtimes" or key != plat or (args.dir / name).exists():
                continue
            # Taşınacak bir tek-parça YOKSA ayrışma da yok → kapı susar.
            if not ((prev.get("runtimes") or {}).get(plat)):
                continue
            bayat_ciftler.append((plat, name))
    if bayat_ciftler and not args.drop_missing:
        print(
            "[HATA] katmanlar YENİ ama tek-parça base ESKİ manifest'ten taşınıyor — aynı sürüm "
            "altında İKİ FARKLI yazılım yayınlanırdı. Manifest YAZILMADI:",
            file=sys.stderr,
        )
        for plat, name in bayat_ciftler:
            print(f"  - layers.{plat} taze, runtimes.{plat} ({name}) bayat", file=sys.stderr)
        print(
            "  Çözüm: o platformun tek-parça paketini de aynı build'den üretip "
            f"({', '.join(n for _, n in bayat_ciftler)}) bu klasöre koyun ya da --drop-platform ile platformu çıkarın.",
            file=sys.stderr,
        )
        return 1

    # (D4.32: buradaki "base.zip == base-app + base-deps" İÇERİK SAĞLAMASI kaldırıldı — Windows tek-parçası 1.9.48'den beri
    # yayınlanmaz ve manifeste girmez; eşitlik yalnız `make_base_zip.py --monolith` koşusunda doğrulanır.)

    # Y176: yayın dizinine yazım Y30 yeşil-süit damgası ister (acil fren HARİÇ) — damga denetimi YAZMADAN ÖNCE.
    if yayin_dizinine_mi(out_path):
        if acil_fren_mi(manifest, prev, args.rollout is not None or args.launcher_rollout is not None):
            print(
                "[ACIL FREN] Y176 istisnasi: paket kimligi ONCEKI manifestle AYNI ve yalniz rollout DUSURULUYOR -> Y30 "
                "yesil-suit damgasi ARANMADAN yaziliyor. Bu bir GERI CEKMEDIR; yeni paket yayinlamak icin tam suit sart.",
                file=sys.stderr,
            )
        else:
            _damga = damga_hatasi(KOK_DIZINI, time.time())
            if _damga:
                print(
                    f"[HATA] Y30 yesil-suit damgasi gecersiz: {_damga} - yayin dizinine manifest YAZILMADI (Y176).",
                    file=sys.stderr,
                )
                print(
                    "  Cozum: `pwsh -File tools\\release\\yayin_oncesi_suit.ps1` (TAM kip, kancasiz) bu HEAD'de gecsin ya da\n"
                    "  `pwsh -File tools\\release\\katmanli_yayin_hazirla.ps1 ...` kullanin (suiti kendisi kosar). Acil geri cekme icin\n"
                    "  yalniz --rollout / --launcher-rollout DUSURUN (paketler ayni kalsin) - damga istenmez.",
                    file=sys.stderr,
                )
                return 1

    out_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print(f"Yazıldı: {out_path}")
    for line in found:
        print(f"  + {line}")
    for line in carried:
        print(f"  = {line}")
    # SESSİZ OLMAZ: yayıncı, hangi paketin URL'sinin ESKİ etikette bırakıldığını görmeli — aksi
    # halde diff'te "neden bu URL değişmedi?" sorusu cevapsız kalır (bkz. URL taşıma notu).
    for line in url_korundu:
        print(f"  ~ URL KORUNDU: {line} - bu etikete yeniden YUKLEMEK GEREKMEZ")
    for plat in dusurulen:
        print(f"  - {plat} MANIFEST'TEN CIKARILDI (--drop-platform)")
    if missing:
        # SESSİZ ATLAMA YOK: eksik base = o platformun istemcisi kurulum yapamaz.
        # Yeni launcher sert hata verir (sessizce yanlış paketi İNDİRMEZ), ama
        # yayıncının bunu bilerek yapması gerekir.
        print("\n[UYARI] Bu paketler bulunamadı, manifest'e GİRMEDİ:", file=sys.stderr)
        for m in missing:
            print(f"  - {m}", file=sys.stderr)
        print("  Eksik platformun istemcisi 'paket yayınlanmamış' hatası verecek.", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
