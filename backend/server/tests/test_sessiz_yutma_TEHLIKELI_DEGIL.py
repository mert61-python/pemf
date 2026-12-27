# Author: mertaygn, cglrgrkn
r"""SESSİZ `except: pass` TEHLİKELİ BİR İŞİ YUTMASIN (triyaj, 2026-09-20).

NE ÖLÇÜLDÜ. `backend/server/src/pemf_backend` altında **911 except handler**'ın **188'inin** gövdesi tek
`pass`tı (%21). Çıplak sayı bir ölçüt DEĞİL: bir `conn.close()`u yutmak zararsızdır,
bir `shutil.move`u yutmak bu depoda **gerçek veri kaybına** yol açtı.

ÖLÇÜT — "sessiz yutma tehlikeli mi?" iki koşulun KESİŞİMİ:
  1. `try` gövdesi **durum değiştiren** bir iş mi yapıyor (yazma/taşıma/silme/ACL/DB/yayın)?
  2. Başarısızlık **başka türlü görünür mü**?

Triyaj 188'i dörde ayırdı: **8 tehlikeli** · 49 şüpheli · 104 belirsiz · 27 zararsız.
Sekizi tek tek okundu; **dördü gerçek** çıktı ve düzeltildi (akış değişmedi, yalnız
başarısızlık loga düşer oldu):

    sqlcipher_util  ACL kilidi yutuluyordu       → ŞİFRELEME ANAHTARI dosyası Users'a
                                                   açık kalabilir, hiçbir yer söylemezdi
    sqlcipher_util  anahtar dosyası yazımı       → sebebi kayboluyordu; keyring tek kopya
                                                   kalırsa veri KALICI OKUNAMAZ
    sqlcipher_util  WAL/SHM temizliği            → kodun KENDİ yorumu "açık handle/çakışma
                                                   → BOZULMA önle" diyor, hatası sessizdi
    backend_service sır dosyası ACL döngüsü      → istisna ile "zaten kilitli" ayırt
                                                   edilemiyordu

⚠️ BU KAPI TOPLU DÜZELTME DAYATMAZ. Amaç "sıfır `except: pass`" değil — meşru temizlik
vardır. Amaç: **durum değiştiren bir işin riskli bir bağlamda sessizce yutulması yeni
eklenemesin.** Yeni bir tane gerekiyorsa aşağıdaki listeye GEREKÇESİYLE yazılır.
"""

from __future__ import annotations

import ast
import subprocess

import pytest

import pemf_testkit

KOK = pemf_testkit.kok()

#: Durum değiştiren işler — başarısızlığı ürünün davranışını değiştirir.
YIKICI = frozenset(
    {
        "move",
        "copy",
        "copy2",
        "copyfile",
        "remove",
        "unlink",
        "rename",
        "replace",
        "rmtree",
        "mkdir",
        "makedirs",
        "write_text",
        "write_bytes",
        "write",
        "chmod",
        "lock_down_file",
        "_kilidi_gevset",
        "icacls",
        "commit",
        "execute",
        "executemany",
        "executescript",
        "publish",
        "post",
        "put",
        "send",
        "connect",
        "start",
        "terminate",
        "kill",
    }
)
#: Kaynak bırakma — yutulması zararsız.
ZARARSIZ = frozenset(
    {
        "close",
        "join",
        "shutdown",
        "stop",
        "disconnect",
        "loop_stop",
        "cancel",
        "flush",
        "unregister",
        "removeHandler",
        "clear",
        "collect",
        "release",
    }
)
#: Fonksiyon adı bunları taşıyorsa bağlam RİSKLİ (veri/kurtarma/güvenlik yolu).
RISKLI_BAGLAM = (
    "goc",
    "migrate",
    "karantina",
    "kurtar",
    "yedek",
    "backup",
    "escrow",
    "emanet",
    "acl",
    "sir",
    "secret",
    "anahtar",
    "key",
    "estop",
    "stop",
    "seans",
    "session",
    "toparla",
    "restore",
)

#: ⚠️ MUAFİYETLER — her biri OKUNARAK meşru bulundu. Yeni satır GEREKÇE ister.
#: Biçim: (dosya, fonksiyon) -> neden meşru
#: ⚠️ SAYAÇLI MUAFİYET — bir mutasyonla (S1) ortaya çıktı. İlk hâl yalnız
#: `(dosya, fonksiyon)` çiftini muaf tutuyordu; o fonksiyona **YENİ** bir tehlikeli
#: yutma eklense de kapı görmüyordu. Artık SAYI da pinli: fazlası KIRMIZI.
MUAF: dict[tuple[str, str], tuple[int, str]] = {
    (
        "backend/server/src/pemf_backend/database/sqlcipher_util.py",
        "migrate_to_encrypted_if_needed",
    ): (
        3,
        "(a) PROB: 'şifreli açılıyor mu' denemesi — başarısızlık BEKLENEN sinyaldir "
        "(açılmadı → göç et). (b) geri-alma sonrası `.enc.tmp` temizliği — sonraki göç "
        "onu `_kilit_direncli_sil` ile zaten siler. (c) `return  # bilinmeyen format -> DOKUNMA` "
        "(D1.20 · B-10.157 genişletmesiyle görünür oldu): düz-metin olarak da açılamayan dosyaya "
        "DOKUNULMAZ, göç atlanır — sahip kararı 'düz-metin DB karantina YOK'; raise'e ÇEVRİLMEZ",
    ),
    (
        "backend/server/src/pemf_backend/api/ai_router.py",
        "analyze_histopath",
    ): (
        1,
        "geçici dosya `unlink`i `finally` içinde; kalması yalnız disk sızdırır, analiz sonucunu etkilemez",
    ),
    # ⚠️ D2.63 (B-3.20): `headless_db_maintenance._cleanup_backups` muafiyeti KALDIRILDI — rotasyon artık silinemeyen yedeği
    # WARNING ile söylüyor (sessiz `pass` yok). Kapı: backend/server/tests/test_yerel_yedek_penceresi_KORUNUR_D263.py
}


# ═════════════════════════════════════════════════════════════════════════════════════════
# SINIFLANDIRICI
# ═════════════════════════════════════════════════════════════════════════════════════════


def _sessiz_govde(govde: list[ast.stmt]) -> bool:
    """Tek deyimli "hiçbir şey yapma" gövdesi: `pass`, `...`/tek sabit ifade, `continue`, `break`, `return`,
    `return <sabit>` (`-1` gibi tekli işaretli sabit ve `[]`/`{}`/`()` gibi yalnız sabit içeren kaplar dahil).

    ⚠️ D1.20 (B-10.157): eskiden YALNIZ `pass` sayılıyordu — aynı yutma `...`, `return None` ya da
    `continue` ile yazılınca riskli bağlamda `shutil.move` yutulsa da kapı YEŞİL kalıyordu. Bağımsız
    inceleme (r5): `break`, `return []` ve `return -1` biçimleri de kör kalıyordu."""
    if len(govde) != 1:
        return False
    s = govde[0]
    if isinstance(s, (ast.Pass, ast.Continue, ast.Break)):
        return True
    if isinstance(s, ast.Expr) and isinstance(s.value, ast.Constant):
        return True
    return isinstance(s, ast.Return) and (s.value is None or _sabit_deger(s.value))


def _sabit_deger(d: ast.expr) -> bool:
    """Çalışma anı bilgisi taşımayan dönüş değeri: sabit, tekli işaretli sabit (`-1`), yalnız sabit
    içeren kap (`[]`, `{}`, `()`, `[0]`)."""
    if isinstance(d, ast.Constant):
        return True
    if isinstance(d, ast.UnaryOp) and isinstance(d.operand, ast.Constant):
        return True
    if isinstance(d, (ast.List, ast.Tuple, ast.Set)):
        return all(_sabit_deger(e) for e in d.elts)
    if isinstance(d, ast.Dict):
        return all(k is not None and _sabit_deger(k) for k in d.keys) and all(_sabit_deger(v) for v in d.values)
    # 1-B inceleme (i6): `set()`, `dict()` gibi yerleşik BOŞ-KAP/sabit çağrıları da sabittir (`return set()` /
    # `return dict()` taşıma handler'ı `tara()` çıktısına HİÇ girmiyordu).
    if isinstance(d, ast.Call) and isinstance(d.func, ast.Name) and d.func.id in _SABIT_CAGRILAR and not d.keywords:
        return all(_sabit_deger(a) for a in d.args)
    return False


_SABIT_CAGRILAR = frozenset({"set", "dict", "list", "tuple", "frozenset", "str", "int", "float", "bool", "bytes"})


def _sessiz_mi(h: ast.ExceptHandler) -> bool:
    return _sessiz_govde(h.body)


def _suppress_mi(w: ast.With | ast.AsyncWith) -> bool:
    """`with contextlib.suppress(...)` / `with suppress(...)` — gövdesi SESSİZ yutulan bir `try`dır."""
    for oge in w.items:
        c = oge.context_expr
        if isinstance(c, ast.Call):
            f = c.func
            ad = f.attr if isinstance(f, ast.Attribute) else f.id if isinstance(f, ast.Name) else None
            if ad == "suppress":
                return True
    return False


def _cagrilar(govde: list[ast.stmt]) -> list[str]:
    """Gövdedeki çağrılar — AMA kendi (sessiz olmayan) handler'ı olan iç `try`lar HARİÇ.

    ⚠️ BU AYRIM BİR YANLIŞ-POZİTİFLE DOĞDU: `path_utils._kullanicidan_makineye_gocur`
    dıştan sessiz görünüyor ama içerideki `copy2` hatası zaten `exc_info` ile loglanıyor.
    Ayrım olmadan kapı meşru kodu tehlikeli sayar ve güveni kaybeder.
    """
    modul = ast.Module(body=govde, type_ignores=[])
    ele_alinmis: set[int] = set()
    for d in ast.walk(modul):
        if isinstance(d, ast.Try) and any(not _sessiz_mi(h) for h in d.handlers):
            for alt in ast.walk(ast.Module(body=d.body, type_ignores=[])):
                ele_alinmis.add(id(alt))
    out = []
    for d in ast.walk(modul):
        if isinstance(d, ast.Call) and id(d) not in ele_alinmis:
            f = d.func
            if isinstance(f, ast.Attribute):
                out.append(f.attr)
            elif isinstance(f, ast.Name):
                out.append(f.id)
    return out


def siniflandir(govde: list[ast.stmt], fn_adi: str) -> str:
    if govde and all(isinstance(s, (ast.Import, ast.ImportFrom)) for s in govde):
        return "ZARARSIZ"
    c = _cagrilar(govde)
    if c and all(x in ZARARSIZ for x in c):
        return "ZARARSIZ"
    if any(x in YIKICI for x in c):
        return "TEHLIKELI" if any(k in fn_adi.lower() for k in RISKLI_BAGLAM) else "SUPHELI"
    return "BELIRSIZ"


def tara(kaynak: str, rel: str) -> list[tuple[str, str, int, str]]:
    """[(dosya, fonksiyon, satır, sınıf)]

    ⚠️ `SyntaxError` SESSİZCE ATLANMAZ — bir mutasyonla ölçüldü (S1, 2026-09-20).
    İlk hâl `except SyntaxError: return []` yapıyordu; ayrıştırılamayan dosya taramadan
    **sessizce düşüyor** ve kapı o dosya için sonsuza dek yeşil kalıyordu. Bu depoda
    aynı sınıf (`kapı çözülemeyeni sessizce düşürüyordu`) daha önce yarım kapsamla
    yeşil kalmaya yol açtı.
    """
    try:
        agac = ast.parse(kaynak)
    except SyntaxError as e:
        raise AssertionError(f"{rel} ayrıştırılamadı ({e}) — kapı o dosyayı TARAYAMAZ") from e
    ad: dict[int, str] = {}
    for d in ast.walk(agac):
        if isinstance(d, (ast.FunctionDef, ast.AsyncFunctionDef)):
            for alt in ast.walk(d):
                ad.setdefault(id(alt), d.name)
    out = []
    for d in ast.walk(agac):
        if isinstance(d, ast.Try):
            for h in d.handlers:
                if _sessiz_mi(h):
                    fn = ad.get(id(h), "<modul>")
                    out.append((rel, fn, h.lineno, siniflandir(d.body, fn)))
        elif isinstance(d, (ast.With, ast.AsyncWith)) and _suppress_mi(d):
            fn = ad.get(id(d), "<modul>")
            out.append((rel, fn, d.lineno, siniflandir(d.body, fn)))
    return out


def _backend_dosyalari() -> list[str]:
    ch = subprocess.run(
        # D5.31 (B-10.209): `tools/build/*.py` de (sır yedeği / geri yükleme / paket kapıları — riskli bağlam). Eskiden
        # yalnız `backend/server/src/pemf_backend` taranıyordu; `secrets_backup.cmd_restore`a eklenen sessiz `shutil.move` yutması YEŞİLDİ.
        ["git", "ls-files", "backend/server/src/pemf_backend/*.py", "tools/build/*.py"],
        cwd=KOK,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=180,
    )
    if ch.returncode != 0:
        pytest.skip("git deposu değil")
    return [a for a in ch.stdout.splitlines() if a and not pemf_testkit.suit_yolu_mu(a)]


# ═════════════════════════════════════════════════════════════════════════════════════════
# 1. ASIL SÖZLEŞME
# ═════════════════════════════════════════════════════════════════════════════════════════


def test_KRITIK_riskli_baglamda_SESSIZ_yutma_YOK():
    """🔴 Durum değiştiren bir iş, veri/kurtarma/güvenlik bağlamında sessizce yutulmasın."""
    dosyalar = _backend_dosyalari()
    assert len(dosyalar) > 50, f"tarama çok dar ({len(dosyalar)}) — kapı boş dönüyor olabilir"
    for kok in (
        "backend/server/src/pemf_backend/",
        "tools/build/",
    ):  # D5.31: her kök gerçekten taranıyor (kök düşerse kapı sessizce daralır)
        assert any(d.startswith(kok) for d in dosyalar), f"tarama kökü BOŞ: {kok}"

    hepsi = []
    for rel in dosyalar:
        try:
            hepsi += tara((KOK / rel).read_text(encoding="utf-8", errors="replace"), rel)
        except OSError:
            continue
    # ⚠️ VAKUM KAPISI: sınıflandırıcı bozulursa hiç handler bulamaz ve sonsuza dek yeşil kalır.
    assert len(hepsi) > 100, f"yalnız {len(hepsi)} sessiz handler bulundu — tarayıcı körelmiş olabilir"

    tehlikeli = [(f, fn, n) for f, fn, n, s in hepsi if s == "TEHLIKELI"]

    # 1) Muaf OLMAYAN her tehlikeli yutma ihlaldir.
    ihlal = [t for t in tehlikeli if (t[0], t[1]) not in MUAF]
    assert not ihlal, (
        "Riskli bağlamda SESSİZ yutma:\n"
        + "\n".join(f"  {f}:{n}  {fn}()" for f, fn, n in ihlal)
        + "\nÇözüm: akışı değiştirme — başarısızlığı LOGLA. Meşruysa `MUAF`a GEREKÇESİYLE yaz."
    )

    # 2) ⚠️ Muaf fonksiyonda SAYI da pinli — yoksa o fonksiyona yeni bir tehlikeli
    #    yutma eklenir ve kapı görmez (mutasyon S1 tam bunu gösterdi).
    from collections import Counter

    say = Counter((f, fn) for f, fn, _ in tehlikeli)
    for anahtar, (beklenen, _gerekce) in MUAF.items():
        bulunan = say.get(anahtar, 0)
        assert bulunan == beklenen, (
            f"{anahtar[0]}  {anahtar[1]}(): {bulunan} tehlikeli sessiz yutma var, "
            f"muafiyet {beklenen} diyor. Arttıysa YENİ bir tane eklenmiş — okuyup ya düzeltin "
            "ya da sayıyı GEREKÇEYLE güncelleyin. Azaldıysa sayıyı düşürün (muafiyet bayatlar)."
        )


def test_KRITIK_muafiyetler_GERCEKTEN_var_ve_gerekceli():
    """Muafiyet listesi bayatlarsa kapı sessizce genişler."""
    dosyalar = set(_backend_dosyalari())
    for (f, fn), (adet, gerekce) in MUAF.items():
        assert f in dosyalar, f"muaf dosya artık yok: {f} — listeyi temizleyin"
        assert adet >= 1, f"{f}:{fn} muafiyeti 0 adet — satırı SİLİN"
        assert len(gerekce) > 40, f"{f}:{fn} muafiyeti gerekçesiz (kısa) — neden meşru?"
    assert len(MUAF) <= 6, f"muafiyet listesi şişmiş ({len(MUAF)}) — her satır okunarak eklenmeli"


# ═════════════════════════════════════════════════════════════════════════════════════════
# 2. KARŞIT-KANITLAR — sınıflandırıcı gerçekten ayırıyor mu
# ═════════════════════════════════════════════════════════════════════════════════════════


@pytest.mark.parametrize(
    ("kaynak", "beklenen", "aciklama"),
    [
        (
            "\n".join(
                ["def goc_yap():", "    try:", "        shutil.move(a, b)", "    except Exception:", "        pass"]
            ),
            "TEHLIKELI",
            "veri taşıma + göç bağlamı (bu depoda GERÇEKTEN yaşandı)",
        ),
        (
            "\n".join(["def temizle():", "    try:", "        conn.close()", "    except Exception:", "        pass"]),
            "ZARARSIZ",
            "kaynak bırakma",
        ),
        (
            "\n".join(["try:", "    import paho.mqtt.client as mqtt", "except ImportError:", "    pass"]),
            "ZARARSIZ",
            "opsiyonel import",
        ),
        (
            "\n".join(["def bir_sey():", "    try:", "        os.remove(f)", "    except Exception:", "        pass"]),
            "SUPHELI",
            "durum değiştiren ama bağlam nötr",
        ),
        (
            "\n".join(
                [
                    "def goc_yap():",
                    "    try:",
                    "        try:",
                    "            shutil.copy2(a, b)",
                    "        except Exception:",
                    "            log.warning(1)",
                    "    except Exception:",
                    "        pass",
                ]
            ),
            "BELIRSIZ",
            "İÇ handler ele alıyor → dış sessizlik tehlikeli DEĞİL",
        ),
        # ── D1.20 (B-10.157): `pass` dışındaki sessiz gövde biçimleri ──
        (
            "\n".join(
                ["def goc_yap():", "    try:", "        shutil.move(a, b)", "    except Exception:", "        ..."]
            ),
            "TEHLIKELI",
            "Ellipsis gövdesi",
        ),
        (
            "\n".join(
                [
                    "def goc_yap():",
                    "    try:",
                    "        shutil.move(a, b)",
                    "    except Exception:",
                    "        return None",
                ]
            ),
            "TEHLIKELI",
            "return-sabit gövdesi",
        ),
        (
            "\n".join(
                [
                    "def yedek_al(dosyalar):",
                    "    for f in dosyalar:",
                    "        try:",
                    "            shutil.move(f, h)",
                    "        except Exception:",
                    "            continue",
                ]
            ),
            "TEHLIKELI",
            "continue gövdesi",
        ),
        (
            "\n".join(["def goc_yap():", "    with contextlib.suppress(Exception):", "        shutil.move(a, b)"]),
            "TEHLIKELI",
            "contextlib.suppress bloğu",
        ),
        # ── Bağımsız inceleme (r5): break, sabit kap dönüşü, tekli işaretli sabit ──
        (
            "\n".join(
                [
                    "def yedek_al(dosyalar):",
                    "    for f in dosyalar:",
                    "        try:",
                    "            shutil.move(f, h)",
                    "        except Exception:",
                    "            break",
                ]
            ),
            "TEHLIKELI",
            "break gövdesi",
        ),
        (
            "\n".join(
                [
                    "def goc_yap():",
                    "    try:",
                    "        shutil.move(a, b)",
                    "    except Exception:",
                    "        return []",
                ]
            ),
            "TEHLIKELI",
            "boş liste dönüşü",
        ),
        (
            "\n".join(
                [
                    "def anahtar_gocu():",
                    "    try:",
                    "        os.replace(a, b)",
                    "    except Exception:",
                    "        return -1",
                ]
            ),
            "TEHLIKELI",
            "eksi bir dönüşü",
        ),
        (
            "\n".join(
                [
                    "def yedek_goc():",
                    "    try:",
                    "        shutil.move(a, b)",
                    "    except Exception:",
                    "        return set()",
                ]
            ),
            "TEHLIKELI",
            "boş set() çağrısı dönüşü",
        ),
        (
            "\n".join(
                [
                    "def anahtar_goc():",
                    "    try:",
                    "        os.replace(a, b)",
                    "    except Exception:",
                    "        return dict()",
                ]
            ),
            "TEHLIKELI",
            "boş dict() çağrısı dönüşü",
        ),
    ],
    ids=[
        "tehlikeli",
        "kaynak_birakma",
        "opsiyonel_import",
        "notr_baglam",
        "ic_handler_var",
        "ellipsis",
        "return_sabit",
        "continue",
        "suppress",
        "break",
        "bos_liste_donus",
        "eksi_bir_donus",
        "bos_set_cagrisi",
        "bos_dict_cagrisi",
    ],
)
def test_KARSIT_KANIT_siniflandirici_AYIRIYOR(kaynak: str, beklenen: str, aciklama: str):
    """Kapının tamamı bu ayrıma dayanıyor; ayrım bozulursa kapı ya kör ya da gürültü olur."""
    b = tara(kaynak, "<sinav>")
    assert b, f"sessiz handler bulunamadı: {aciklama}"
    assert b[0][3] == beklenen, f"{aciklama}: beklenen {beklenen}, bulunan {b[0][3]}"


def test_KARSIT_KANIT_DUZELTILEN_dortu_artik_sessiz_DEGIL():
    """2026-09-20'de düzeltilen dört nokta geri `pass`e dönerse yakalansın.

    ⚠️ Çıpa KODA pinli: her birinin `except` dalında artık bir `logger` çağrısı var.
    ⚠️ D2.45 (Karar 6): `sqlcipher_util`'deki iki nokta ("ACL kilidi UYGULANAMADI", "anahtar dosyasi YAZILAMADI")
    eski anahtar-üretim yolundaydı (yeni anahtarı `.sqlcipher_key`e yazıp kilitleyen dal); o yol bütünüyle SİLİNDİ —
    sır okunamazken yeni anahtar üretilmediği DAVRANIŞLA ölçülür: test_anahtar_yolu_FAIL_CLOSED_Karar6_D245.py.
    """
    hedefler = {
        "backend/server/src/pemf_backend/database/sqlcipher_util.py": [
            "temizlenemedi",
        ],
        "backend/server/src/pemf_backend/backend_service.py": [
            "ACL kilidi uygulanamadi",
        ],
    }
    for rel, izler in hedefler.items():
        metin = (KOK / rel).read_text(encoding="utf-8")
        for iz in izler:
            assert iz in metin, f"{rel}: '{iz}' log'u kaybolmuş — sessiz yutma geri gelmiş olabilir"


def test_KARSIT_KANIT_sabit_OLMAYAN_return_ve_cok_deyimli_govde_SESSIZ_sayilmaz():
    """D1.20: genişletme "her kısa handler sessizdir" biçiminde bozulmasın — sonuç döndüren ya da iş
    yapan gövde (ör. yedeğe düşüş) sessiz yutma DEĞİLDİR."""
    yedege_dusus = "\n".join(
        ["def goc_yap():", "    try:", "        shutil.move(a, b)", "    except Exception:", "        return yedek(a)"]
    )
    loglayan = "\n".join(
        [
            "def goc_yap():",
            "    try:",
            "        shutil.move(a, b)",
            "    except Exception:",
            "        log.warning(1)",
            "        return None",
        ]
    )
    assert tara(yedege_dusus, "<sinav>") == []
    assert tara(loglayan, "<sinav>") == []
    # Yerleşik çağrı ama ÇALIŞMA ANI bilgisi taşıyor (`set(kalanlar)`) → sabit değil, sessiz sayılmaz.
    bilgili = yedege_dusus.replace("return yedek(a)", "return set(kalanlar)")
    assert tara(bilgili, "<sinav>") == []
