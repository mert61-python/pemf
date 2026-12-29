# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""AI ÇIKARIMI ZAMAN AŞIMI — tek kaynak + anlaşılır iptal mesajı (saha hatası 2026-08-12).

ARIZA: Ev kullanıcısı profilinde fps + hastalık + ses analizleri PEŞ PEŞE başlatıldı. İlk ikisi
sonuç döndürdü, ses analizi `AbortError: signal is aborted without reason` ile düştü ve bu ham
DOM metni kullanıcıya olduğu gibi gösterildi. Hemen ardından ses analizi TEK BAŞINA denendiğinde
ANINDA sonuçlandı.

SEBEP: `cat_sound` ilk çağrıda numba/librosa JIT derlemesi yapar — projenin kendi ölçümü
(`apiClient.ts`): `/ai/sound/cat` ilk çağrı **28,0 sn**, sonraki **0,06 sn**. Üç analiz aynı anda
koştuğunda CPU çekişmesi bu süreyi çağrı yerinde ELLE YAZILMIŞ 60 sn'lik sınırın üstüne çıkarıyor
→ `AbortController` isteği iptal ediyor. Kuyruk suçlu DEĞİL: `ai_queue_gate` yalnız
`PEMF_TIER_ENFORCED` açıkken çalışır ve varsayılan KAPALI, yani üç istek gerçekten eşzamanlı.

⚠️ AYNI ARIZA 2026-08-06'da `/ai/disease` için bildirilmiş ve `AI_TIMEOUT_MS` ile düzeltilmişti —
ama YALNIZ `apiPost` yolunda. Ham `fetch` kullanan 10 modül (ses, CT, patoloji, petri, fantom,
RNA, landmark, organ) atlandığı için hata ses modülünde AYNEN tekrarladı. Bu dosyanın varlık
sebebi budur: düzeltmenin TÜM çağrı yerlerini kapsadığını kilitler, tek tek değil.

Kilitlenen değişmezler:
  1) Tek-seferlik AI çıkarımı çağrılarında zaman aşımı `AI_TIMEOUT_MS`ten gelir; elle yazılmış
     sayı YASAK. İstisna yalnız CANLI KAMERA döngüleridir (uzun sınır kamera akışını kilitler)
     ve açıkça `CANLI-DONGU` ile işaretlenmelidir — istisna sessiz olamaz.
  2) İptal (`AbortError`) kullanıcıya HAM DOM METNİ olarak gösterilmez; zaman aşımı ile ağ
     hatası ayrılır. Ayrım işlevseldir: zaman aşımında TEKRAR DENEMEK işe yarar (model artık
     bellekte), ağ hatasında yaramaz. Kullanıcı bunu ayırt edemezse ürünü bozuk sanır.
"""

import re

from pemf_testkit import kok

KOK = kok()
from pemf_testkit import (
    cross as capraz,  # noqa: E402  — `frontend/ui/` bu depoda izlenmez; yoksa atla (zorunlu kipte düşür)
)

EKRAN = "frontend/ui/src/screens/AiHubScreen.tsx"
YARDIMCI = "frontend/ui/src/services/apiClient.ts"  # aiHataMesaji + AI_ZAMAN_ASIMI_MESAJI tek kaynağı (2026-09-08)

#: `setTimeout(() => ctrl.abort(), <X>)` — X sayı ise elle yazılmış sınır demektir.
_IPTAL_DESENI = re.compile(r"ctrl\.abort\(\),\s*([A-Za-z_][A-Za-z0-9_]*|\d+)\s*\)")


#: Ortak istek işlevlerinin ekrandaki geçişi (tanım + çağrı); yeni modül eklenince BİLİNÇLİ güncellenir.
BEKLENEN_ORTAK_ISTEK = {"analizGonder": 3, "goruntuGonder": 7}


def _iptal_sinirlari(src: str):
    """(satır_no, değer) listesi döndürür."""
    out = []
    for i, satir in enumerate(src.splitlines(), start=1):
        m = _IPTAL_DESENI.search(satir)
        if m:
            out.append((i, m.group(1)))
    return out


def test_KRITIK_cikarim_zaman_asimi_TEK_KAYNAKTAN():
    """Elle yazılmış sınır, tek bir modülü sessizce eski değerde bırakır — arızanın kök sebebi."""
    src = capraz.oku(EKRAN)
    satirlar = src.splitlines()
    sayisal = []
    for no, deger in _iptal_sinirlari(src):
        if not deger.isdigit():
            continue
        # İstisna: canlı kamera döngüsü — hemen ÜSTÜNDE açıkça işaretlenmiş olmalı.
        onceki = satirlar[no - 2] if no >= 2 else ""
        if "CANLI-DONGU" in onceki:
            continue
        sayisal.append((no, deger))
    assert not sayisal, (
        "AI cagrisinda ELLE YAZILMIS zaman asimi var (AI_TIMEOUT_MS kullanilmali): "
        + repr(sayisal)
        + " — canli kamera dongusu ise ustune `// CANLI-DONGU:` isareti koyun."
    )


def test_KRITIK_cikarim_cagrilari_AI_TIMEOUT_MS_kullanir():
    """Pozitif taraf: sabit gerçekten kullanılıyor mu (hepsi silinip sorun 'çözülmüş' görünmesin)."""
    src = capraz.oku(EKRAN)
    kullanan = [no for no, d in _iptal_sinirlari(src) if d == "AI_TIMEOUT_MS"]
    # 2.4.4 DA2 (BG38'in hekim eşi): hekim Kedi Sesi kendi kopyası yerine ev sahibiyle ORTAK `sesiDegerlendir`i kullanıyor → 10 → 9.
    # `>= 10` yerine TAM SAYI: gevşek eşik tek bir çağrının sessizce kopmasını göstermiyordu.
    # 2.4.4 DA4 (Y779, DS-06): yedi modülün kendi kopyası ortak `analizGonder`de birleşti → 9 → 3 (ev sahibi fotoğrafı · ses · analizGonder).
    assert len(kullanan) == 3, (
        f"AI_TIMEOUT_MS kullanan cagri sayisi beklenen 3 degil ({len(kullanan)}) — "
        "cikarim cagrilarindan biri tek kaynaktan koparilmis olabilir"
    )
    # Süre artık ortak işlevde olduğu için modüllerin ONDAN geçtiği de sayılır (tanım + çağrılar): biri kendi isteğine dönerse kırmızı.
    gecis = {ad: len(re.findall(rf"\b{ad}\(", _kod(src))) for ad in ("analizGonder", "goruntuGonder")}
    assert gecis == BEKLENEN_ORTAK_ISTEK, (
        f"ortak istek işlevlerinin geçiş sayısı değişti: {gecis} (bilerekse sayıyı güncelle)"
    )
    # ⚠️ D5.56 (B-10.109): eskiden `"AI_TIMEOUT_MS" in src.split("\n")[0] or "AI_TIMEOUT_MS" in src` — kullanım sayısı ≥ 10
    # olduğu sürece HER ZAMAN doğru (totoloji): import silinip `const AI_TIMEOUT_MS = 60000` YEREL tanım yazılsa da YEŞİLDİ
    # (ölçüldü) — tek kaynak (`apiClient.ts`) koparılmış olurdu. Artık yorum-soyulmuş KODDA: sabit apiClient'tan import edilir,
    # ekranda yerel tanımı YOK; `ctrl.abort()` sınırı olarak kullanılan adlandırılmış yerel sabitler AÇIK izin listesinde.
    kod = _kod(src)
    assert re.search(r'import \{[^}]*\bAI_TIMEOUT_MS\b[^}]*\} from "@/services/apiClient"', kod), (
        "AI_TIMEOUT_MS apiClient'tan IMPORT edilmiyor — tek kaynak koptu"
    )
    assert not re.search(r"\b(?:const|let|var)\s+AI_TIMEOUT_MS\b", kod), "AiHubScreen'de YEREL AI_TIMEOUT_MS tanımı var"
    _YEREL_IZINLI = {"AI_TIMEOUT_MS", "SCRATCH_TIMEOUT_MS"}  # SCRATCH: yara-kapanma 300 sn (bilinçli, ayrı süre)
    adlar = {d for _, d in _iptal_sinirlari(src) if not d.isdigit()}
    assert adlar <= _YEREL_IZINLI, (
        f"izin listesinde OLMAYAN adlandırılmış iptal sınırı: {sorted(adlar - _YEREL_IZINLI)}"
    )


def test_KRITIK_canli_dongu_KISA_kalir():
    """Ters yön: canlı kamera döngüsüne 2 dakikalık sınır konursa akış kilitlenir. İstisnalar
    işaretli DURMALI — yani `CANLI-DONGU` işareti hem gerekli hem yeterli olmalı."""
    src = capraz.oku(EKRAN)
    satirlar = src.splitlines()
    isaretli = [(no, d) for no, d in _iptal_sinirlari(src) if no >= 2 and "CANLI-DONGU" in satirlar[no - 2]]
    assert isaretli, "canli-dongu istisnasi kayboldu — desen degistiyse test guncellenmeli"
    for no, d in isaretli:
        assert d.isdigit() and int(d) <= 30000, (
            f"satir {no}: canli kamera dongusu sinirlari kisa kalmali (<=30sn), bulunan {d}"
        )


def _kod(src: str) -> str:
    """Yorum SATIRLARINI eler; geriye kod kalır.

    ⚠️ İKİ KEZ hata yapıldı, ikisi de burada kayıtlı:
      1. İlk yazımda `"AbortError" in src` deniyordu → mutasyon turunda kontrolü `if (false)`
         yapmak testi GEÇTİ, çünkü "AbortError" kelimesi bu dosyanın KENDİ AÇIKLAMA BLOĞUNDA
         da geçiyor. Kaynak-metin iddiası kodu belgeden AYIRT ETMELİ (aynı tuzağa
         `test_hotspot_autostart` SSID testinde de düşülmüştü).
      2. Düzeltirken `re.sub(r"/\\*.*?\\*/", ...)` kullanıldı → TSX'te JSX içi `{/* … */}`
         parçaları yüzünden eşleşme KOD BÖLGELERİNİ de yuttu: 10 çağrının 7'si kayboldu ve
         test bu kez yanlış-KIRMIZI verdi. Blok regex'i bu dosyada güvenilir değil.
    Bu yüzden ayıklama SATIR TABANLI ve öngörülebilir: yorum olduğu belli satırlar atılır,
    kod satırlarına dokunulmaz.
    """
    out = []
    for satir in src.splitlines():
        t = satir.lstrip()
        if t.startswith("//") or t.startswith("*") or t.startswith("/*"):
            continue
        out.append(satir)
    return "\n".join(out)


def test_KRITIK_iptal_HAM_DOM_METNI_gostermez():
    """`AbortError: signal is aborted without reason` kullanıcıya gösterilmemeli — saha hatası."""
    src = capraz.oku(EKRAN)
    kod = _kod(src)
    # ⚠️ "kodda bir yerde `=== \"AbortError\"` geçiyor mu" YETMEZ: mutasyon turunda yardımcının
    # kontrolü `if (false)` yapıldı ve test GEÇTİ, çünkü BAŞKA iki modülde satır-içi kontroller
    # vardı. (Onlar da bu düzeltmede `aiHataMesaji`ye devredildi; ama iddia yine de yere
    # BAĞLI olmalı, yoksa aynı boşluk tekrar açılır.) Kontrol YARDIMCININ İÇİNDE aranır.
    # 2026-09-08: yardımcı saf fonksiyon olarak `services/apiClient.ts`e taşındı (fetch reddi /
    # geçersiz yanıt sınıfları eklendi; Jest `aiErrorMessage.test.ts`). Ekran onu ORADAN alır.
    kod_y = _kod(capraz.oku(YARDIMCI))
    i = kod_y.find("function aiHataMesaji")
    assert i >= 0, "aiHataMesaji yardimcisi yok (apiClient.ts) → iptal ayrimi yapilamaz"
    assert re.search(r'import \{[^}]*\baiHataMesaji\b[^}]*\} from "@/services/apiClient"', kod), (
        "AiHubScreen aiHataMesaji'yi apiClient'tan ALMIYOR — yerel kopya/ayrisma"
    )
    govde = kod_y[i : kod_y.find("\n}", i) + 2]
    assert re.search(r'===\s*"AbortError"', govde), (
        "aiHataMesaji ICINDE AbortError kontrolu yok → ham DOM metni "
        '("signal is aborted without reason") kullaniciya gosterilir'
    )
    assert "aiZamanAsimiMesaji()" in govde, "yardimci zaman asimi mesajini DONDURMUYOR"
    # Yardımcı GERÇEKTEN kullanılmalı; tanımlı ama çağrılmayan bir fonksiyon boş güvencedir.
    #
    # ⚠️ TAM SAYI aranır, `>=` DEĞİL. İlk yazımda `>= 10` idi ve mutasyon turunda bir çağrıyı
    # eski sabit metne geri çevirmek testi GEÇTİ (11 hâlâ ≥ 10). Gevşek eşik, tek bir modülün
    # sessizce kopmasına izin verir — arızanın kök sebebi zaten tam olarak buydu.
    # 12 = 1 tanım + 11 çağrı (AI modüllerinin `catch` blokları). Yeni bir AI modülü
    # eklenince bu sayı BİLİNÇLİ güncellenmeli; `/simulator` rota sözleşmesiyle aynı mantık.
    # 2026-09-08: tanım apiClient.ts'e taşındı → ekranda yalnız 12 ÇAĞRI kalır (eski 13 = 1 tanım + 12).
    # 2026-10-14 (SG.G5): 12 → 14 — VisionModule ve Kedi Organ CANLI döngüleri kare hatasını artık YUTMUYOR (eskiden `catch {}`),
    # nedeni `aiHataMesaji` ile son kare durum satırında gösteriyor.
    # 2026-10-24 (T3 · Y190): 14 → 17 — petri / fantom kabin karesi (`useKabinKaresi`), canlı döngü kare hatası ve canlı başlatma
    # hatası (`useEmCanli`; kabin ucunun EYLEM metni varsa o, yoksa `aiHataMesaji`).
    # 2.4.4 DA2 (BG38'in hekim eşi): 17 → 16 — hekim ve ev sahibi Kedi Sesi tek `sesiDegerlendir`de (iki kopya bire indi).
    # 2.4.4 DA4 (Y779, DS-06): 16 → 10 — yedi modülün `catch` bloğu ortak `goruntuGonder`de tek satıra indi.
    # 2.4.4 DB2B: 10 → 9 — kabin canlı başlatması yalnız `KabinKamerasiHatasi` fırlatır (`kabinIstegi` her hatayı ona çevirir), öteki kol ölüydü.
    BEKLENEN_GECIS = 9
    kullanim = len(re.findall(r"aiHataMesaji\(", kod))
    assert kullanim == BEKLENEN_GECIS, (
        f"aiHataMesaji gecis sayisi {kullanim}, beklenen {BEKLENEN_GECIS} — bir AI modulu "
        "tek kaynaktan KOPMUS ya da yeni modul eklenmis olabilir (bilerekse sayiyi guncelle)"
    )


def test_zaman_asimi_mesaji_TEKRAR_DENEMEYI_soyler():
    """Zaman aşımında tekrar denemek İŞE YARAR (model artık bellekte). Kullanıcı bunu bilmeli;
    aksi hâlde ürünü bozuk sanıp vazgeçer — asıl şikâyet buydu."""
    src = capraz.oku(YARDIMCI)  # 2026-09-08: sabit de yardımcıyla birlikte apiClient.ts'te
    # ⚠️ `(.+?);` KULLANMAYIN: mesaj çok satırlı `"..." + "..."` birleştirmesidir ve non-greedy
    # eşleşme ilk satırda kesiliyordu (test yanlış-kırmızı verdi). Sabitten sonraki pencereye bak.
    # I18N: mesaj katalogda — `aiZamanAsimiMesaji()` anahtari KULLANIR; TR degeri ne oldugunu + ne yapacagini soyler, EN de ayni (ölçüt YER DEĞİŞTİRDİ).
    from pemf_testkit import i18n_helper as iy

    kod = _kod(src)
    i = kod.find("const aiZamanAsimiMesaji")
    assert i >= 0, "aiZamanAsimiMesaji tanimi bulunamadi (apiClient.ts)"
    assert '"ortak.hata.aiZamanAsimi"' in kod[i : i + 200], "aiZamanAsimiMesaji katalog anahtarini KULLANMIYOR"
    tr = iy.katalog("arayuz", "tr")["ortak.hata.aiZamanAsimi"]
    en = iy.katalog("arayuz", "en")["ortak.hata.aiZamanAsimi"]
    assert "zaman aşımı" in tr.lower(), "mesaj ne oldugunu SOYLEMIYOR"
    assert "Tekrar deneyin" in tr, "mesaj kullaniciya NE YAPACAGINI soylemiyor"
    assert "timed out" in en and "Try again" in en, f"EN mesaj ayni seyi soylemiyor: {en!r}"
