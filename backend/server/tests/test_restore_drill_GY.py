# Author: mertaygn, cglrgrkn
"""GY1 (istem 69 · Y334) — "MAKİNE ÖLDÜ" GERİ YÜKLEME TATBİKATI, sentetik veride, ÜRÜNÜN KENDİ YOLUYLA.

Endüstri pratiği (BitLocker kurtarma anahtarı deseni + 3-2-1 kuralı): geri yüklemesi denenmemiş yedek yedek sayılmaz. Vault
emaneti kaldırıldığından beri (Y317) hasta verisini başka makinede açmanın TEK yolu kurtarma kodu + kurtarma zarfı + şifreli
yedeklerdir (B-9.25). `test_backup_recovery_e2e.py` zarfı bellek içi sahte sır deposuyla ve ham SQLCipher bağlantısıyla açar; bu
tatbikat ise operatörün felaket günü yürüyeceği yolu baştan sona koşar:

    kök A (klinik cihazı): gerçek SecretsManager + PEMF_ENCRYPT_AT_REST=1 → hasta / seans / AI / operatör kaydı → günlük yedek
    (`HeadlessDBMaintenance._run_backup`) → makine dışı hedef (`PEMF_BACKUP_DIR` = "harici" klasör, Y11)
    → kök A ve sır deposu YOK EDİLİR (disk / anakart kaybı)
    → boş kök B (yeni makine): `backend/server/src/pemf_backend/recovery.py --zarf … --kod … --yaz` (kod insanın yazacağı biçimde: küçük harf, boşluklu)
    → aracın KENDİ yazdırdığı yönergeyle yedekler veri dizinine kopyalanır → `--hesap-yedegi` → uygulama veritabanlarını açar
    → kayıt sayıları + içerik A ile AYNI.

⚠️ Her makine AYRI SÜREÇTİR. Süreç içi tekil nesneler (`pemf_backend.config` alan anahtarı, `secrets_manager._cache`, DB tekilleri)
A'nın anahtarını bellekte tutar: aynı süreçte B, zarf alan anahtarını hiç taşımasa da A'nın bellekteki anahtarıyla "açılırdı"
(sahte yeşil). Kod sentetiktir, testin içinde ürünün kendisi üretir (A'nın `KURTARMA-KODU.txt`i) — gerçek kod hiçbir yerde yok.

Önce-KIRMIZI (yedek + cmp, rapor `DENETIM\\GERI-YUKLEME.md`): zarf alan anahtarını taşımazsa (`RECOVERY_SECRET_KEYS`) · kod büyük
harfe çevrilmeden normalleşirse (`normalize_code`) · araç hasta yedeğinin hedef adını yanlış yazdırırsa (2026-08-15 sınıfı).
"""

import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import textwrap
from pathlib import Path

import pytest

from pemf_testkit import kok

pytest.importorskip("sqlcipher3.dbapi2", reason="SQLCipher yoksa şifreli yedek tatbikatı anlamsız")

KOK = kok()
ARAC = KOK / "backend" / "server" / "src" / "pemf_backend" / "recovery.py"
ZARF = "kurtarma-zarfi.enc"
HASTALAR = (("Boncuk", "Ayşe Yılmaz", "kedi"), ("Karamel", "Mehmet Çelik", "köpek"), ("Zeytin", "Şule Öztürk", "kedi"))
OPERATOR = "hekim@tatbikat.invalid"

# Klinik cihazı ("kur") ve yeni makine ("oku") AYNI özet kodunu koşar → karşılaştırma aynı ölçütle yapılır.
_COCUK = textwrap.dedent(
    r"""
    import json, re, sys
    sys.path.insert(0, sys.argv[1])
    kip = sys.argv[2]
    from pemf_backend.common.path_utils import get_app_data_directory
    from pemf_backend.security.auth_db import AuthDB
    from pemf_backend.database.patient_database import get_patient_database
    from pemf_backend.database.treatment_history_db import get_treatment_db

    kok = get_app_data_directory()
    tdb = get_treatment_db(kok)
    pdb = get_patient_database(kok)
    kod = ""
    if kip == "kur":
        for ad, sahip, tur in json.loads(sys.argv[3]):
            pid = pdb.add_patient({"name": ad, "owner": sahip, "species": tur})
            sid = tdb.start_session("Manuel", patient_name=ad)
            tdb.end_session(sid, duration_minutes=10)
            tdb.add_ai_analysis(mode="vet", module_id="yara", patient_name=ad, result_summary=ad + " iyilesiyor", patient_uuid=pid)
        AuthDB(kok).enroll_operator(sys.argv[4], "Hekim Tatbikat", "482915")
    if kip != "oku":  # "kur" + "yedekle": ürünün günlük yedek turu (kod + zarf + makine dışı kopya)
        from pemf_backend.maintenance.headless_db_maintenance import HeadlessDBMaintenance

        HeadlessDBMaintenance(kok)._run_backup()
        kod = re.search(r"[A-Z2-7]{5}(?:-[A-Z2-7]{5}){5}", (kok / "KURTARMA-KODU.txt").read_text(encoding="utf-8")).group(0)
    ozet = {
        "hasta": sorted([h["name"], h["owner"], h["species"]] for h in pdb.get_all_patients()),
        "seans": sorted([s["patient_name"], s["session_status"]] for s in tdb.get_session_history(limit=1000)),
        "ai": sorted([a["patient_name"], a["module_id"], a["result_summary"]] for a in tdb.get_ai_analyses(limit=1000)),
        "operator": sorted(o["email"] for o in AuthDB(kok).list_operators()),
        "sifreli": [bool(tdb.at_rest_encrypted), bool(pdb.at_rest_encrypted)],
        "karantina": sorted(p.name for p in kok.iterdir() if "acilamadi" in p.name),
    }
    print("OZET:" + json.dumps({"ozet": ozet, "kod": kod}, ensure_ascii=False))
    """
)


def _ortam(makine: Path, harici: Path | None = None) -> dict:
    """Bir "makine"nin ortamı: kendi veri kökü + boş APPDATA / ProgramData / kimlik dizini (eski kökten VERİ GÖÇÜ olmaz — hafıza
    `pemf-data-dir-kafes-disi-veri-gocu-tetikler`), null keyring, üretimdeki at-rest bayrağı. Dış `PEMF_*` sızmaz."""
    env = {k: v for k, v in os.environ.items() if not k.startswith("PEMF_")}
    for alt in ("veri", "appdata", "programdata", "kimlik"):
        (makine / alt).mkdir(parents=True, exist_ok=True)
    env.update(
        PEMF_DATA_DIR=str(makine / "veri"),
        APPDATA=str(makine / "appdata"),
        PROGRAMDATA=str(makine / "programdata"),
        ALLUSERSPROFILE=str(makine / "programdata"),
        PEMF_DEVICE_IDENTITY_DIR=str(makine / "kimlik"),
        PEMF_ENCRYPT_AT_REST="1",
        PEMF_BACKUP_DIR=str(harici or ""),
        PEMF_AI_WARMUP="0",
        PEMF_SCRATCH_WARMUP="0",
        PYTHON_KEYRING_BACKEND="keyring.backends.null.Keyring",
        PYTHONIOENCODING="utf-8",
    )
    # Kafes (kullanıcı site dizini) APPDATA'ya bağlıdır; APPDATA değişince alt süreç kafessiz kalmasın.
    env.setdefault("PYTHONUSERBASE", str(Path(os.environ["PEMF_TEST_ORIJINAL_APPDATA"]) / "Python"))
    return env


def _kos(args: list, env: dict) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, *args], env=env, capture_output=True, text=True, encoding="utf-8", timeout=600
    )


def _cocuk(kip: str, env: dict) -> dict:
    r = _kos(["-c", _COCUK, str(KOK / "backend" / "server" / "src"), kip, json.dumps(HASTALAR), OPERATOR], env)
    assert r.returncode == 0, r.stdout[-3000:] + r.stderr[-3000:]
    return json.loads([s for s in r.stdout.splitlines() if s.startswith("OZET:")][-1][5:])


def _arac(env: dict, *args: str) -> subprocess.CompletedProcess:
    return _kos([str(ARAC), *map(str, args)], env)


def _insan_yazimi(kod: str) -> str:
    """Operatörün parola yöneticisinden bakıp elle yazacağı biçim: küçük harf, tire yerine boşluk."""
    return kod.lower().replace("-", " ")


def _en_yeni(harici: Path, aile: str) -> Path:
    return sorted(harici.glob(f"{aile}_*.db"))[-1]


@pytest.fixture(scope="module")
def tatbikat(tmp_path_factory):
    """Kök A'da kurulum + kayıt + günlük yedek + makine dışı kopya; sonra A YOK EDİLİR. Kalan: yalnız "harici" klasör + kod."""
    kok = tmp_path_factory.mktemp("gy")
    harici = kok / "harici"
    a = _cocuk("kur", _ortam(kok / "A", harici))
    ozet_a, kod = a["ozet"], a["kod"]
    # Alanlar ÇÖZÜLMÜŞ (patient_fernet_key) — boş / "enc:" değil.
    assert ozet_a["hasta"] == sorted(map(list, HASTALAR)), ozet_a
    assert len(ozet_a["seans"]) == len(ozet_a["ai"]) == len(HASTALAR), ozet_a
    assert ozet_a["operator"] == [OPERATOR] and ozet_a["sifreli"] == [True, True] and ozet_a["karantina"] == [], ozet_a
    adlar = {p.name for p in harici.iterdir()}
    assert {ZARF, "OKU-KURTARMA.txt"} <= adlar, adlar
    for aile in ("pemf_treatment_history", "pemf_patients", "pemf_auth_users"):
        assert _en_yeni(harici, aile).stat().st_size > 0
    # Kod (ve sır deposu) makine dışı kopyaya GİRMEZ — zarf + kod aynı yerde = koruma yok.
    assert not {"KURTARMA-KODU.txt", "pemf_secrets.json"} & adlar, adlar
    norm = kod.replace("-", "").encode("ascii")
    assert not [p.name for p in harici.iterdir() if norm in p.read_bytes()], "kurtarma kodu makine dışı kopyaya sızdı"
    # ── MAKİNE ÖLDÜ: veri kökü, sır deposu (pemf_secrets.json), APPDATA / ProgramData / kimlik — hepsi gider ─────────────
    shutil.rmtree(kok / "A")
    assert not (kok / "A").exists()
    return {"kok": kok, "harici": harici, "kod": kod, "ozet": ozet_a}


def test_KRITIK_makine_oldu_yeni_kokte_kurtarma_araci_ile_veri_AYNEN_geri_gelir(tatbikat):
    kok, harici = tatbikat["kok"], tatbikat["harici"]
    env = _ortam(kok / "B")
    veri = kok / "B" / "veri" / "PEMF_GUI"
    r = _arac(env, "--zarf", harici / ZARF, "--kod", _insan_yazimi(tatbikat["kod"]), "--yaz")
    assert r.returncode == 0 and "Zarf ACILDI" in r.stdout, r.stdout + r.stderr
    # Yedekler aracın KENDİ yazdırdığı yönergeyle kopyalanır (operatörün göreceği tek talimat; 2026-08-15'te hasta hedef adı yanlıştı).
    yonerge = dict(re.findall(r"^\s+(pemf_[a-z_]+)_<tarih>\.db\s+->\s+(\S+)\s*$", r.stdout, re.M))
    assert set(yonerge) == {"pemf_treatment_history", "pemf_patients"}, r.stdout
    for aile, hedef in yonerge.items():
        shutil.copy2(_en_yeni(harici, aile), veri / hedef)
    r = _arac(env, "--hesap-yedegi", _en_yeni(harici, "pemf_auth_users"), "--cikti", veri / "auth_users.db")
    assert r.returncode == 0 and "cozuldu ve dogrulandi" in r.stdout, r.stdout + r.stderr
    ozet_b = _cocuk("oku", env)["ozet"]
    assert ozet_b == tatbikat["ozet"], (
        f"yeni makinede veri FARKLI → kurtarma çalışmıyor\nA: {tatbikat['ozet']}\nB: {ozet_b}"
    )


def test_KRITIK_uygulama_yeni_makinede_ONCE_acildiysa_rehberin_yolu_veriyi_ve_hesaplari_geri_getirir(tatbikat):
    """Sahadaki gerçek sıra: launcher kurulumu bitirince uygulamayı AÇAR (`install_and_launch`) → yeni makinede YENİ (boş) anahtarlar
    ve boş DB'ler / `auth_users.db` oluşur; RUNBOOK'un "kur ama başlatma" adımı sahada tutmaz. Rehber (`DENETIM\\GERI-YUKLEME-REHBERI.md`):
    araç DURUR (rc 3) ve zorlama satırını yazar → uygulama kapalıyken zorla → ilk açılışın boş dosyaları KENARA → yedekler + hesap
    yedeği → AYNI veri. Kenara alınmazsa `--hesap-yedegi` boş `auth_users.db` yüzünden durur (ölçüldü: hesaplar geri gelmez).
    Sonra: bu makine YENİ bir kurtarma kodu üretir (kod zarfa girmez) — yeni kod aynı anahtarları açar, eski kod yeni zarfı AÇMAZ."""
    from pemf_backend.maintenance.backup_recovery import open_envelope

    kok, harici, kod = tatbikat["kok"], tatbikat["harici"], tatbikat["kod"]
    env = _ortam(kok / "E")
    veri = kok / "E" / "veri" / "PEMF_GUI"
    ilk = _cocuk("oku", env)["ozet"]  # yeni makinede uygulamanın ilk açılışı: boş klinik, yeni anahtarlar
    assert ilk["hasta"] == [] and (veri / "auth_users.db").exists(), ilk
    # GY-B4 (Y337 · istem 61 5b): araç "uygulama önce açıldı" hâlini KENDİSİ tanır — tehlikeli zorlama satırı ÖNERİLMEZ, `--ilk-acilis`
    # ile ilk açılışın boş dosyalarını kendisi kenara alır (eskiden: zorlama satırı + elle kenara alma).
    r = _arac(env, "--zarf", harici / ZARF, "--kod", kod, "--yaz")
    assert r.returncode == 3 and "--ilk-acilis" in r.stdout and "PEMF_KURTARMA_USTUNE_YAZ" not in r.stdout, r.stdout
    r = _arac(env, "--zarf", harici / ZARF, "--kod", kod, "--yaz", "--ilk-acilis")
    assert r.returncode == 0 and "kenara alindi" in r.stdout, r.stdout + r.stderr
    kenar = [p for p in veri.iterdir() if p.name.startswith("ilk-acilisin-bos-dosyalari-")]
    assert len(kenar) == 1 and {"pemf_treatment_history.db", "patients.db", "auth_users.db"} <= {
        p.name for p in kenar[0].iterdir()
    }
    shutil.copy2(_en_yeni(harici, "pemf_treatment_history"), veri / "pemf_treatment_history.db")
    shutil.copy2(_en_yeni(harici, "pemf_patients"), veri / "patients.db")
    r = _arac(env, "--hesap-yedegi", _en_yeni(harici, "pemf_auth_users"), "--cikti", veri / "auth_users.db")
    assert r.returncode == 0, r.stdout + r.stderr
    assert _cocuk("oku", env)["ozet"] == tatbikat["ozet"]
    yeni = _cocuk("yedekle", env)  # kurtarılan makinenin ilk günlük yedeği
    assert yeni["ozet"] == tatbikat["ozet"] and yeni["kod"] != kod
    yeni_zarf = (veri / "backups" / ZARF).read_bytes()
    assert open_envelope(yeni["kod"], yeni_zarf) == open_envelope(kod, (harici / ZARF).read_bytes())
    with pytest.raises(ValueError, match="YANLIS"):
        open_envelope(kod, yeni_zarf)


def test_KRITIK_B4_VERI_olan_kokte_ilk_acilis_REDDEDER_hicbir_sey_degismez(tatbikat):
    """GY-B4 karşıt kanıt: klinik verisi DOLU bir kökte `--ilk-acilis` hiçbir dosyayı taşımaz, anahtarların üstüne YAZMAZ (rc 3) —
    veri olduğu gibi okunur kalır."""
    kok, harici, kod = tatbikat["kok"], tatbikat["harici"], tatbikat["kod"]
    env = _ortam(kok / "F")
    veri = kok / "F" / "veri" / "PEMF_GUI"
    dolu = _cocuk("kur", env)["ozet"]  # bu makinenin KENDİ hasta / seans / hekim kaydı
    once = sorted(p.name for p in veri.iterdir())
    sir = (veri / "pemf_secrets.json").read_bytes()
    r = _arac(env, "--zarf", harici / ZARF, "--kod", kod, "--yaz", "--ilk-acilis")
    assert r.returncode == 3 and "VERI var" in r.stdout and "HICBIR sey degismedi" in r.stdout, r.stdout + r.stderr
    assert sorted(p.name for p in veri.iterdir()) == once, "veri olan kökte dosya taşındı"
    assert (veri / "pemf_secrets.json").read_bytes() == sir, "veri olan kökte anahtarların üstüne yazıldı"
    assert _cocuk("oku", env)["ozet"] == dolu


def test_gizli_istemde_insan_yazimi_kod_zarfi_ACAR_ve_yazmaz(tatbikat, monkeypatch, capsys, tmp_path):
    """GY2'nin yolu: `--kod` VERİLMEZ → kod `getpass` gizli isteminden (süreç listesine / kabuk geçmişine girmez)."""
    import getpass

    import pemf_backend.recovery as kurtarma

    monkeypatch.setenv("PEMF_DATA_DIR", str(tmp_path / "C"))
    monkeypatch.setattr(getpass, "getpass", lambda istem="": _insan_yazimi(tatbikat["kod"]))
    assert kurtarma.main(["--zarf", str(tatbikat["harici"] / ZARF)]) == 0
    cikti = capsys.readouterr().out
    assert "Zarf ACILDI" in cikti and "YAZILMADI (--yaz verilmedi)" in cikti, cikti
    assert not (tmp_path / "C").exists(), "--yaz verilmeden diske yazıldı"


def test_yanlis_kod_ACIK_hata_ve_HICBIR_sey_yazilmaz(tatbikat, monkeypatch, capsys, tmp_path):
    import pemf_backend.recovery as kurtarma
    from pemf_backend.maintenance.backup_recovery import generate_recovery_code

    monkeypatch.setenv("PEMF_DATA_DIR", str(tmp_path / "C"))
    rc = kurtarma.main(["--zarf", str(tatbikat["harici"] / ZARF), "--kod", generate_recovery_code(), "--yaz"])
    assert rc == 2 and "Kurtarma kodu YANLIS" in capsys.readouterr().out
    assert not (tmp_path / "C").exists(), "yanlış kodla diske yazıldı"


def test_bozuk_zarf_ACIK_hata(tatbikat, capsys, tmp_path):
    import pemf_backend.recovery as kurtarma

    bozuk = tmp_path / ZARF
    bozuk.write_bytes((tatbikat["harici"] / ZARF).read_bytes()[:200])  # yarım kopya (USB çekildi / disk doldu)
    assert kurtarma.main(["--zarf", str(bozuk), "--kod", tatbikat["kod"]]) == 2
    assert "Zarf okunamadi (bozuk dosya?)" in capsys.readouterr().out


def test_baska_kurulumun_zarfi_yedegi_ACMAZ_ve_BASKA_ANAHTAR_der(tatbikat):
    """Klinikte iki cihaz: B cihazının zarfı + kodu, A cihazının yedeğine uygulanırsa araç bunu "başka anahtar" diye söyler."""
    from cryptography.fernet import Fernet
    from pemf_backend.maintenance.backup_recovery import build_envelope, generate_recovery_code

    kok, harici = tatbikat["kok"], tatbikat["harici"]
    kod2 = generate_recovery_code()
    zarf2 = kok / "baska-cihaz" / ZARF
    zarf2.parent.mkdir()
    zarf2.write_bytes(
        build_envelope(
            kod2,
            {
                "sqlcipher_key": secrets.token_urlsafe(32),  # başka cihazın anahtarı (sabit metin yok — gitleaks)
                "patient_fernet_key": Fernet.generate_key().decode(),
            },
        )
    )
    env = _ortam(kok / "D")
    cikti = kok / "D" / "veri" / "PEMF_GUI" / "auth_users.db"
    assert _arac(env, "--zarf", zarf2, "--kod", kod2, "--yaz").returncode == 0
    r = _arac(env, "--hesap-yedegi", _en_yeni(harici, "pemf_auth_users"), "--cikti", cikti)
    assert r.returncode == 4 and "baska bir anahtarla" in r.stdout, r.stdout + r.stderr
    assert not cikti.exists()
