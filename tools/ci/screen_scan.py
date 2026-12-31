# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""EKRAN TARAMASI KAPISI (SHP-13 KAPI · istem 136 G5-K) — çalışan arayüzde N ekran × 7 boyut (Veteriner, TR).

Kaynak: istem 136 ekran turu (21-12) `araclar/kum243/tara.py` — DEPOYA kapı olarak alındı. Fark: gezinme MENÜ ADIYLA DEĞİL kalıcı testID ile
(`menu-<rota>`, AppShell; UX-072 / UX-078 adları değişince ölçü sahte boş dönmesin), profil kartı katalog anahtarının değeriyle
(`giris.hosGeldin.veterinerProfilEtiketi`), bulgular piksel sayısından arındırılmış KARARLI anahtarla tabanla (`tools/ci/screen_scan_base.json`)
karşılaştırılır. Ölçü (tarayıcıda, her ekran × boyut): yatay taşma · ekran dışına çıkan yazı · kesik yazı · üst üste binen yazı · dokunma
hedefi < 40 px (kısa kenar < 800: telefon / tablet / dizüstü) · sayfa sonu yazısı ACİL DURDUR çubuğunun ALTINDA mı · Y578: GENİŞ boyutta (tablet
ve üstü) hekim / e-posta çipi BAŞLIKTA mı (hekim penceresi 1 dokunuş; ihlal tabana YAZILMAZ — her görüldüğünde YENİ).
Ortam: `kum243` (gerçek backend + sahte kart; seans sürerken) — ⚠️ R243 ORTAK §5: ölçü paralel ya da DY2 sürerken ALINMAZ (SESSİZ-ÖLÇÜM).

INC-A-79 (Y743) `--bosta`: seans BAŞLATILMADAN ayrı koşu — veteriner Ana Ekran'ı "Ayrıntı" AÇIKKEN 360 ve 412'de; iki kart kutusu kesişirse
KIRMIZI (tabana yazılmaz). İş kartları seans sürerken çizilmediği için asıl taramada ölçülemez. ⚠️ Tarayıcı ölçüsüdür: telefondaki 0 yükseklik
(Yoga) burada GÖRÜNMEZ.

Kullanım:
    python tools/ci/screen_scan.py --url http://127.0.0.1:<port>/ [--ekranlar dashboard,control] [--cikti DİZİN] [--taban-yaz]
    python tools/ci/screen_scan.py --url http://127.0.0.1:<port>/ --bosta [--cikti DİZİN]      # seans başlatılmadan ÖNCE
    python tools/ci/screen_scan.py --olcum OLCUM.json            # ölçülmüş sonucu tabanla yeniden değerlendir (tarayıcısız)
    python tools/ci/screen_scan.py --kuru                        # plan: ekranlar × boyutlar + gezinme kimlikleri (tarayıcısız)
Çıkış: 0 temiz (yalnız tabandakiler) · 1 YENİ bulgu · 2 kullanım / altyapı hatası (tarayıcı / sayfa yok) ya da ÖLÇÜLEMEYEN kol (tarayıcı
betiği hata verdi — INC-A-4: sessiz yeşil YOK, taban yazılmaz). Kesik = yatay taşma YA DA satır sınırlı (line-clamp) metnin dikey kırpılması.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import tempfile
from pathlib import Path

KOK = Path(__file__).resolve().parents[2]
TABAN = KOK / "tools" / "ci" / "screen_scan_base.json"
KATALOG = KOK / "frontend" / "ui" / "src" / "i18n" / "tr"

#: (ad, genişlik, yükseklik) — 21-12 ekran turunun 7 boyutu (SURUM-243 SHP-13).
BOYUTLAR = [
    ("telefon", 360, 800),
    ("telefon-yan", 800, 360),
    ("tablet", 768, 1024),
    ("tablet-yan", 1024, 768),
    ("dizustu", 1366, 768),
    ("fullhd", 1920, 1080),
    ("buyuk", 2560, 1340),
]
#: Y578 (sahip 22-12): bu boyutlarda hekim / e-posta çipi başlıkta olmalı (telefon / telefon-yan'da profil menüsünde — SHP-13 a).
GENIS_BOYUTLAR = ("tablet", "tablet-yan", "dizustu", "fullhd", "buyuk")
#: Tabana YAZILMAYAN bulgu türleri → dayanağı (ihlal tabana kilitlenip "bilinen" sayılmasın — her görüldüğünde YENİ).
KALICI_TURLER = {"hekim-iki-dokunus": "Y578", "kart-binen": "INC-A-79"}
#: INC-A-79 (Y743): yalnız BOŞTA ölçülebilen görünüm (`--bosta`) — Ana Ekran, "Ayrıntı" açık — ve boyutları (en dar + geniş telefon).
BOSTA_EKRANLAR = ["dashboard/ayrinti"]
BOSTA_BOYUTLAR = [("telefon", 360, 800), ("telefon-genis", 412, 915)]
#: Veteriner profilinin 17 görünümü (+ aşağıda 5 açılan görünüm): 9 rota (RouteKey — AppShell `menu-<rota>` testID'leri) + B4 Geçmiş'in yapay zekâ SEKMESİ (`rota/sekme`:
#: önce `menu-<rota>`, sonra ekran içi `<rota>-sekme-<sekme>` — eski `ai_history` ekranı artık Geçmiş'in sekmesi, ölçüden düşmesin).
EKRANLAR = [
    "ai",
    "dashboard",
    "control",
    # INC-A-56 (2) (Y701 · R4a16-TD-1 / BUT-1): UX-005'ten beri Kontrol "Hazır ayar" sekmesiyle açılır — Manuel (iki Başlat, Parametreleri
    # Uygula, Gelişmiş ▸, 7 bobin kartı) ve AI Pro sekmesi HİÇ ölçülmüyordu. Düz `control` ÖNCE (Kontrol belleği boşken varsayılan sekme),
    # sonra `kontrol-sekme-<sekme>`.
    "control/manual",
    "control/aipro",
    "control/sablon",  # INC-A-65 (Y717): "Kayıtlı ayarım" (SHP-24)
    "patients",
    "sensors",
    "gecmis",
    "gecmis/yapayZeka",
    "kpi",
    "simulator",
    "settings",
    # INC-A-43 B1 (R4a-12): Ayarlar B5'ten (E:G5b-5) beri seçili TEK bölümü çizer — yalnız `menu-settings` varsayılan "hesap"ı ölçüyordu.
    # Veteriner profilinin KOŞULSUZ bölümleri (`access.ts` AYAR_BOLUMU_SIRASI.uzman; dil — EN bayrağı, bildirimler — telefon bildirimi
    # kuruluma bağlı → kimlik yoksa çıkış 2 olurdu, ölçüye alınmaz): önce `menu-settings`, sonra `ayar-bolum-<bölüm>`.
    "settings/baglanti",
    "settings/yedek",
    "settings/hakkinda",
    "settings/servis",
]
#: DS-20 (INC-D-74 TD-3): dokununca AÇILAN görünümler (`görünüm+adım`) — açık menü, hasta sayfası, "Seç" kipi. Kapalıyken DOM'da yoktur; tarama
#: yalnız sekmelere bastığı için hiçbir boyutta ölçülmüyordu ve taban "düzelmiş" diyordu. Adım: (basılacak testID, açıldığını kanıtlayan testID);
#: sonu `*` olan kimlik ÖNEK'tir (satır başına kimlik: ilk satır). Açılmazsa çıkış 2. Her görünüm Ana Ekran'dan yeniden girilerek ölçülür.
ACILANLAR = {
    "gecmis+disaAktar": ("gecmis-disa-aktar", "gecmis-disa-aktar-menu"),
    "gecmis+satirMenusu": ("gecmis-diger-*", "gecmis-diger-menu-*"),
    "gecmis+sec": ("gecmis-secim-kipi", "gecmis-secim-cubugu"),
    "gecmis/yapayZeka+sec": ("ai-secim-kipi", "ai-secim-cubugu"),
    "patients+hastaSayfasi": ("hasta-kart-*", "hasta-sayfasi"),
}
EKRANLAR += list(ACILANLAR)
#: Ekran içi alt görünüm kimliği (rota → desen); verilmeyen rotada `<rota>-sekme-<alt>` (B4 Geçmiş).
ALT_KIMLIK = {"settings": "ayar-bolum-{}", "control": "kontrol-sekme-{}", "dashboard": "ana-{}"}


#: Geniş ekranda sekmesiz, HEP çizili duran bölüm (onaylı tasarım s. 64: Dil ve Hakkında yan sütunda): sekme düğmesi yoksa kutusu aranır.
ACIK_KIMLIK = {"settings": "ayar-bolumu-{}"}


def _alt_kimlik(rota: str, alt: str) -> str:
    return ALT_KIMLIK.get(rota, rota + "-sekme-{}").format(alt)


#: Profil kartının erişim adı — katalog anahtarı (metin değişse de kapı bağlı kalır).
PROFIL_ANAHTARI = ("giris", "hosGeldin.veterinerProfilEtiketi")

#: testID ile tıklama (react-native-web testID → `data-testid`).
TIK_KIMLIK = r"""((k) => { const e = document.querySelector('[data-testid="' + k + '"]'); if (!e) return false; e.click(); return true; })(%s)"""
#: DS-20: `*` ile biten kimlik önektir → ilk eşleşen öğe. `true` = basılır, `false` = yalnız var mı bakılır.
TIK_ONEK = r"""((k, bas) => { const s = k.endsWith('*') ? '[data-testid^="' + k.slice(0, -1) + '"]' : '[data-testid="' + k + '"]';
  const e = document.querySelector(s); if (!e) return false; if (bas) e.click(); return true; })(%s, %s)"""
#: erişim adıyla tıklama (profil kartı).
TIK_ETIKET = r"""((a) => { for (const e of document.querySelectorAll('[aria-label]')) if (e.getAttribute('aria-label') === a) { e.click(); return true; }
  return false; })(%s)"""

OLC = r"""(() => {
  const W = innerWidth, H = innerHeight, o = {W, H, tasma: 0, disari: [], kesik: [], binen: [], kucuk: []};
  o.tasma = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - W;
  const gor = (e) => { const s = getComputedStyle(e); if (s.visibility === 'hidden' || s.display === 'none' || +s.opacity === 0) return false;
    const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
  const yatayKayar = (e) => { for (let p = e.parentElement; p; p = p.parentElement) { const s = getComputedStyle(p);
      if ((s.overflowX === 'auto' || s.overflowX === 'scroll') && p.scrollWidth > p.clientWidth + 2) return true; } return false; };
  const ad = (e) => (e.innerText || e.getAttribute('aria-label') || e.tagName).trim().replace(/\s+/g, ' ').slice(0, 60);
  const yazi = [];
  for (const e of document.querySelectorAll('body *')) {
    const kendi = [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim().length); if (!kendi || !gor(e)) continue;
    const r = e.getBoundingClientRect(); const s = getComputedStyle(e);
    if ((r.right > W + 1 || r.left < -1) && !yatayKayar(e)) o.disari.push(ad(e) + ' [' + Math.round(r.left) + '–' + Math.round(r.right) + ']');
    if (e.scrollWidth > e.clientWidth + 1 && s.overflowX !== 'visible' && e.clientWidth > 0) o.kesik.push(ad(e) + ' (' + e.clientWidth + '/' + e.scrollWidth + ')');
    else if (s.webkitLineClamp && s.webkitLineClamp !== 'none' && s.overflowY !== 'visible' && e.scrollHeight > e.clientHeight + 1 && e.clientHeight > 0)
      o.kesik.push(ad(e) + ' (' + e.clientHeight + '/' + e.scrollHeight + ')');
    yazi.push({e, r});
  }
  // 2.4.5 #Z10: örtülü ama ulaşılan yazı bulgu DEĞİL — (a) kendi kayan kabının dışında kırpık; (b) opak kutunun altında ve ya kutu açılan bir
  // pencerede (kapanınca çıkar) ya da yazı kaydırılınca kutunun üstüne çıkıyor. Kaydırınca da çıkamayan, saydam zeminle karışan yazı bulgudur.
  const kayan = (e) => { for (let p = e.parentElement; p; p = p.parentElement) { const s = getComputedStyle(p);
      if ((s.overflowY === 'auto' || s.overflowY === 'scroll') && p.scrollHeight > p.clientHeight + 2) return p; } return null; };
  const opak = (u, al, k) => { let kutu = null; for (let p = u; p && !p.contains(al); p = p.parentElement) { const s = getComputedStyle(p), r = p.getBoundingClientRect();
      if (+s.opacity < 1) return null; const m = /rgba?\(([^)]+)\)/.exec(s.backgroundColor || '');
      if (!kutu && m && +(m[1].split(',')[3] ?? 1) > 0.95 && r.left <= k.sol + 1 && r.top <= k.ust + 1 && r.right >= k.sag - 1 && r.bottom >= k.alt - 1) kutu = r; } return kutu; };
  const gizli = (u, al, k) => { const c = kayan(al.e), kap = c && !c.contains(u.e) ? c : null, kr = kap && kap.getBoundingClientRect();
    if (kap && (k.ust >= kr.bottom - 1 || k.alt <= kr.top + 1)) return true;
    const kutu = opak(u.e, al.e, k); if (!kutu) return false;
    const pencere = u.e.closest('[aria-modal="true"]'); if (pencere && !pencere.contains(al.e)) return true;
    return !!kap && kutu.top - kr.top >= al.r.height && kap.scrollHeight - kap.clientHeight - kap.scrollTop >= al.r.bottom - kutu.top; };
  for (let i = 0; i < yazi.length; i++) for (let j = i + 1; j < yazi.length; j++) { const a = yazi[i], b = yazi[j];
    if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
    const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
    if (x > 3 && y > 4 && x * y > 0.15 * Math.min(a.r.width * a.r.height, b.r.width * b.r.height)) {
      const oa = document.elementFromPoint(Math.max(a.r.left, b.r.left) + x / 2, Math.max(a.r.top, b.r.top) + y / 2);
      if (!oa) continue; const ustte = (e) => e.contains(oa) || oa.contains(e), au = ustte(a.e), bu = ustte(b.e); if (!au && !bu) continue;
      const k = {sol: Math.max(a.r.left, b.r.left), ust: Math.max(a.r.top, b.r.top), sag: Math.min(a.r.right, b.r.right), alt: Math.min(a.r.bottom, b.r.bottom)};
      if (au !== bu && gizli(au ? a : b, au ? b : a, k)) continue;
      o.binen.push(ad(a.e) + ' ⨯ ' + ad(b.e)); } }
  if (Math.min(W, H) < 800) for (const e of document.querySelectorAll('[role=button],[role=tab],button,a[href]')) { if (!gor(e)) continue;
    const r = e.getBoundingClientRect(); if (r.height < 39 || r.width < 32) o.kucuk.push(ad(e) + ' ' + Math.round(r.width) + '×' + Math.round(r.height)); }
  return o; })()"""

SON = r"""(() => { let k = null, en = 0; for (const e of document.querySelectorAll('body *')) { const s = getComputedStyle(e);
    if ((s.overflowY === 'auto' || s.overflowY === 'scroll') && e.scrollHeight > e.clientHeight + 4 && e.clientHeight * e.clientWidth > en) { en = e.clientHeight * e.clientWidth; k = e; } }
  if (!k) return {kaydir: false}; k.scrollTop = k.scrollHeight; let alt = 0, metin = '', sol = 0, sag = 0;
  for (const e of k.querySelectorAll('*')) { if (![...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue; const r = e.getBoundingClientRect();
    if (r.height > 1 && r.bottom > alt) { alt = r.bottom; sol = r.left; sag = r.right; metin = (e.innerText ?? e.textContent ?? '').trim().slice(0, 40); } }
  let ust = null, usol = 0, usag = 0; for (const e of document.querySelectorAll('[role=button]')) if (/ACİL DURDUR/.test(e.innerText || '') && !k.contains(e)) { const r = e.getBoundingClientRect(); if (r.height > 5) { ust = r.top; usol = r.left; usag = r.right; } }
  const orten = ust !== null && alt > ust + 2 && sag > usol + 2 && sol < usag - 2; k.scrollTop = 0; return {kaydir: true, sonYazi: metin, orten}; })()"""

#: Y578: başlıktaki (`kabuk-baslik`) hekim çipi (`operator-cipi`) görünür ve ekranın içinde mi. Başlık yoksa ölçü geçersiz (`baslik: false`).
HEKIM = r"""(() => { const b = document.querySelector('[data-testid="kabuk-baslik"]'); if (!b) return {baslik: false, cip: false};
  const c = b.querySelector('[data-testid="operator-cipi"]'); if (!c) return {baslik: true, cip: false};
  const s = getComputedStyle(c), r = c.getBoundingClientRect();
  const cip = s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity !== 0 && r.width > 1 && r.height > 1 && r.left >= -1 && r.right <= innerWidth + 1;
  return {baslik: true, cip}; })()"""

#: INC-A-79: Ana Ekran'ın KART kutuları (en dıştaki kenarlıklı + yuvarlak köşeli kutu; rozet / düğme değil) ikişer ikişer kesişiyor mu.
#: `is` / `olcu`: çizilen iş ("Yeni seans") / ölçü (bobin tablosu) kartı sayısı — biri 0 ise ölçü geçersiz (seans sürüyor ya da "Ayrıntı" kapalı; sessiz yeşil yok).
KARTLAR = r"""(() => { const T = '[data-testid="coil-table"]', kok = document.querySelector('[data-testid="ana-ekran"]'), kart = [];
  if (!kok) return {is: 0, olcu: 0, binen: []};
  for (const e of kok.querySelectorAll('*')) { if (kart.some(k => k.e.contains(e))) continue; const s = getComputedStyle(e), r = e.getBoundingClientRect();
    if (parseFloat(s.borderTopWidth) > 0 && parseFloat(s.borderTopLeftRadius) >= 8 && r.width >= 120 && r.height >= 40 && s.visibility !== 'hidden' && s.display !== 'none') kart.push({e, r}); }
  const ad = (k) => (k.e.innerText || k.e.getAttribute('data-testid') || '?').trim().split('\n')[0].slice(0, 40), binen = [];
  for (let i = 0; i < kart.length; i++) for (let j = i + 1; j < kart.length; j++) { const a = kart[i].r, b = kart[j].r;
    if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2) binen.push(ad(kart[i]) + ' ⨯ ' + ad(kart[j])); }
  return {is: kart.filter(k => k.e.querySelector('[data-testid^="ana-yeni-"]')).length,
    olcu: kart.filter(k => k.e.matches(T) || k.e.querySelector(T)).length, binen}; })()"""

_SAYI = re.compile(r"\s*[\[(]?-?\d+(?:[–/×x]-?\d+)?[\])]?\s*$")
#: Değişken içerik → yer tutucu (22-12 SESSİZ ölçü: kum243 her açılışta yeni cihaz kimliği / saat / kayıt yolu üretir; anahtarda kalırsa taban
#: her koşuda "YENİ" der). Sıra önemli: yol ve e-posta önce (içlerindeki sayı / onaltılık parçalar ayrıca değişmesin).
_DEGISKEN = [
    (re.compile(r"[A-Za-z]:\\\S*"), "<yol>"),
    (re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+"), "<eposta>"),
    (re.compile(r"\b[0-9A-Fa-f]{12,}\b"), "<kimlik>"),
    # G5b-1a (23-12): Ayarlar'daki cihaz eşleştirme kodu (8 büyük harf + rakam, ikisi de var — "TDSX998Q") her kum243 açılışında yeni.
    (re.compile(r"\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{8}\b"), "<kod>"),
    (re.compile(r"\b\d{1,2}\.\d{1,2}\.\d{4}\b"), "<tarih>"),
    (re.compile(r"\b\d{1,3}:\d{2}(?::\d{2})?\b"), "<saat>"),
]


def katalog_degeri(ad_alani: str, anahtar: str, kok: Path = KATALOG) -> str:
    """TR kataloğundan `ad_alani.anahtar` değeri (noktalı yol)."""
    adlar = json.loads((KOK / "tools" / "i18n" / "namespaces.json").read_text(encoding="utf-8"))["arayuz"]
    d = json.loads((kok / f"{adlar.get(ad_alani, ad_alani)}.json").read_text(encoding="utf-8"))
    for parca in anahtar.split("."):
        d = d[parca]
    return d


def _metin(s: str) -> str:
    """Bulgu metnini piksel sayılarından ("Hoş Geldiniz (113/162)" → "Hoş Geldiniz") ve değişken içerikten (cihaz kimliği, tarih, saat,
    dosya yolu, e-posta → `<kimlik>` …) arındır — taban anahtarı ölçekten ve koşudan bağımsız; depoya kişisel yol / e-posta girmez."""
    s = _SAYI.sub("", s).strip()
    for desen, yer in _DEGISKEN:
        s = desen.sub(yer, s)
    return s


def bulgular(olcum: dict) -> list[str]:
    """Tek ölçüden (ekran × boyut) kararlı bulgu anahtarları: `ekran|boyut|tür|metin`."""
    on = f"{olcum['ekran']}|{olcum['boyut']}"
    # INC-A-79 boşta adımı: yalnız kart kesişimi — öteki türleri asıl tarama ölçer (seans sürerken "Ayrıntı" kendiliğinden açık).
    if olcum["ekran"] in BOSTA_EKRANLAR:
        return sorted({f"{on}|kart-binen|{_metin(x)}" for x in (olcum.get("kartlar") or {}).get("binen", [])})
    b = []
    if olcum.get("tasma", 0) > 1:
        b.append(f"{on}|tasma")
    for tur in ("disari", "kesik", "binen", "kucuk"):
        b.extend(f"{on}|{tur}|{_metin(x)}" for x in olcum.get(tur, []))
    # INC-C-25 A kolu (R4a2-TD-2): örtme bulgusu son satırın METNİYLE — taban yalnız bilinen satırı affeder (metinsiz anahtar o hücrenin
    # örtme denetimini kalıcı susturuyordu). Ölçü (SON) artık yatay kesişime de bakar: ray menüsünün sağındaki çubuk "örtmez".
    son = olcum.get("son") or {}
    if son.get("orten"):
        b.append(f"{on}|acil-durdur-ortuyor|{_metin(str(son.get('sonYazi') or ''))}")
    if olcum["boyut"] in GENIS_BOYUTLAR and (olcum.get("hekim") or {}).get("cip") is False:
        b.append(f"{on}|hekim-iki-dokunus")
    return sorted(set(b))


def _kalici(bulgu: str) -> bool:
    """`ekran|boyut|tür[|metin]` — tür KALICI_TURLER'de mi (tabana yazılmaz, tabanda olsa da YENİ)."""
    parca = bulgu.split("|")
    return len(parca) > 2 and parca[2] in KALICI_TURLER


def olcum_eksigi(olcum: dict) -> str | None:
    """Ölçülemeyen kol (INC-A-4): tarayıcıdaki betik istisna atınca `js()` None döner — eskiden boş ölçü "temiz", `son=None` "ACİL DURDUR
    örtmüyor" sayılıyordu (sessiz yeşil). OLC her zaman `W` taşır; SON her zaman `kaydir` taşır (kaydırılan kap yoksa `{kaydir: false}`)."""
    if not isinstance(olcum.get("W"), (int, float)):
        return "OLC (taşma / kesik / binen / küçük hedef)"
    son = olcum.get("son")
    if not isinstance(son, dict) or "kaydir" not in son:
        return "SON (sayfa sonu ACİL DURDUR altında mı)"
    hekim = olcum.get("hekim")
    if olcum.get("boyut") in GENIS_BOYUTLAR and (
        not isinstance(hekim, dict) or "cip" not in hekim or not hekim.get("baslik")
    ):
        return "HEKIM (Y578 hekim çipi başlıkta mı)"
    if olcum.get("ekran") in BOSTA_EKRANLAR:
        kartlar = olcum.get("kartlar")
        if not isinstance(kartlar, dict) or not kartlar.get("is") or not kartlar.get("olcu"):
            return "KARTLAR (INC-A-79: iş ve ölçü kartları birlikte çizilmedi — seans sürüyor ya da Ayrıntı kapalı)"
    return None


def degerlendir(olcumler: list[dict], taban: list[str]) -> tuple[list[str], list[str]]:
    """(yeni bulgular, artık görülmeyen taban girdileri)."""
    hepsi = sorted({x for o in olcumler for x in bulgular(o)})
    bilinen = set(taban)
    return [x for x in hepsi if x not in bilinen or _kalici(x)], sorted(bilinen - set(hepsi))


def taban_oku(yol: Path = TABAN) -> list[str]:
    return json.loads(yol.read_text(encoding="utf-8")).get("bulgular", []) if yol.exists() else []


def taban_yaz(olcumler: list[dict], yol: Path = TABAN) -> None:
    eski = json.loads(yol.read_text(encoding="utf-8")) if yol.exists() else {}
    eski["bulgular"] = sorted({x for o in olcumler for x in bulgular(o) if not _kalici(x)})
    yol.write_text(json.dumps(eski, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")


def plan(ekranlar: list[str], boyutlar: list[tuple[str, int, int]] = BOYUTLAR) -> list[str]:
    """Kuru plan: her ekranın gezinme kimliği + boyutlar (tarayıcı açmadan)."""
    satir = [f"profil: aria-label = {katalog_degeri(*PROFIL_ANAHTARI)!r}"]
    satir += [f"ekran {e}: {_gezinme(e)} × " + ", ".join(f"{a} {w}×{h}" for a, w, h in boyutlar) for e in ekranlar]
    return satir


def _gezinme(ek: str) -> str:
    """Kuru plan satırı: görünümün gezinme kimlikleri (`rota/sekme` → menü + ekran içi sekme)."""
    taban, _, _adim = ek.partition("+")
    rota, _, sekme = taban.partition("/")
    yol = f"[data-testid=menu-{rota}]" + (f" › [data-testid={_alt_kimlik(rota, sekme)}]" if sekme else "")
    return yol + (f" › [data-testid={ACILANLAR[ek][0]}]" if ek in ACILANLAR else "")


def menuye_git(js, ek: str, bekle=None) -> bool:
    """`menu-<ek>`e tıklar. UX-072 (menü 10 → 6): seyrek ekranlar (Sensörler · Raporlar · Simülasyon) kenar çubuğunda KAPALI
    "Daha fazla" grubunun altında — kimlik yoksa grup (`menu-daha-fazla`) açılır, çizim beklenir, bir kez daha denenir. Grup da yoksa False
    (çağıran "gezinme kimliği bulunamadı" der — sahte boş ölçü olmaz). B4: `rota/sekme` önce rotaya gider, çizim beklenir, sonra ekran içi
    sekmeye (`<rota>-sekme-<sekme>`) basar — sekme yoksa False. DS-20: `görünüm+adım` önce Ana Ekran'dan geçip görünüme yeniden girer (önceki
    adımın açık menüsü / seçim kipi kalmasın), sonra adımın öğesine basar ve açıldığını doğrular."""
    bekle = bekle or __import__("time").sleep
    if ek in ACILANLAR:
        bas, kanit = ACILANLAR[ek]
        if not menuye_git(js, "dashboard", bekle):
            return False
        bekle(0.6)
        if not menuye_git(js, ek.partition("+")[0], bekle):
            return False
        bekle(2.5)  # liste sunucudan gelir
        if not js(TIK_ONEK % (json.dumps(bas), "true")):
            return False
        bekle(0.6)
        return bool(js(TIK_ONEK % (json.dumps(kanit), "false")))
    rota, _, sekme = ek.partition("/")
    if not js(TIK_KIMLIK % json.dumps(f"menu-{rota}")):
        if not js(TIK_KIMLIK % json.dumps("menu-daha-fazla")):
            return False
        bekle(0.6)
        if not js(TIK_KIMLIK % json.dumps(f"menu-{rota}")):
            return False
    if not sekme:
        return True
    bekle(0.6)
    if js(TIK_KIMLIK % json.dumps(_alt_kimlik(rota, sekme))):
        return True
    acik = ACIK_KIMLIK.get(rota)
    return bool(acik and js(TIK_ONEK % (json.dumps(acik.format(sekme)), "false")))


def tara(
    url: str, ekranlar: list[str], cikti: Path, boyutlar: list[tuple[str, int, int]] = BOYUTLAR
) -> list[dict]:  # gerçek başsız tarayıcı (kum243 ölçümünde koşar)
    import base64
    import shutil
    import subprocess
    import time
    import urllib.request

    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import responsive_gate as rk

    exe = rk.tarayici_bul(None)
    if not exe:
        raise RuntimeError("tarayıcı yok (Edge / Chrome)")
    cdp = rk.bos_port()
    prof = cikti / "profil"
    br = subprocess.Popen(
        [
            exe,
            "--headless=new",
            "--disable-gpu",
            "--no-first-run",
            "--no-default-browser-check",
            "--lang=tr",
            "--disable-extensions",
            "--window-size=1707,890",
            "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1",
            "--disable-background-networking",
            "--disable-sync",
            f"--remote-debugging-port={cdp}",
            f"--user-data-dir={prof}",
            "about:blank",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        for _ in range(60):
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{cdp}/json/version", timeout=2).read()
                break
            except Exception:  # noqa: BLE001
                time.sleep(0.25)
        ws = rk.CdpWs(rk.sekme_ac(cdp)["webSocketDebuggerUrl"], zaman_asimi=60)
        ws.cagir("Page.enable")

        def js(ifade: str):
            r = ws.cagir("Runtime.evaluate", {"expression": ifade, "returnByValue": True})
            return None if r.get("exceptionDetails") else (r.get("result") or {}).get("value")

        def boy(w: int, h: int) -> None:
            ws.cagir(
                "Emulation.setDeviceMetricsOverride",
                {"width": w, "height": h, "deviceScaleFactor": 1, "mobile": min(w, h) < 800},
            )

        boy(1707, 890)
        ws.cagir("Page.navigate", {"url": url})
        etiket = katalog_degeri(*PROFIL_ANAHTARI)
        for _ in range(40):
            time.sleep(0.5)
            if js(TIK_ETIKET % json.dumps(etiket)):
                break
        time.sleep(3)
        sonuc = []
        for ek in ekranlar:
            boy(1707, 890)
            time.sleep(0.6)
            ok = menuye_git(js, ek)
            time.sleep(2.5)
            for ad, w, h in boyutlar:
                boy(w, h)
                onceki = None
                for _ in range(12):
                    time.sleep(0.35)
                    su = js(
                        "[document.documentElement.scrollWidth, document.body.innerText.length, document.querySelectorAll('*').length].join()"
                    )
                    if su == onceki:
                        break
                    onceki = su
                o = js(OLC) or {}
                o.update(ekran=ek, boyut=ad, tik=ok, son=js(SON), hekim=js(HEKIM))
                if ek in BOSTA_EKRANLAR:
                    o["kartlar"] = js(KARTLAR)
                sonuc.append(o)
                png = ws.cagir("Page.captureScreenshot", {"format": "jpeg", "quality": 70})
                (cikti / f"{ek.replace('/', '-')}__{ad}.jpg").write_bytes(base64.b64decode(png["data"]))
        return sonuc
    finally:
        br.kill()
        time.sleep(0.5)
        shutil.rmtree(prof, ignore_errors=True)


def main(argv: list[str] | None = None) -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description="Ekran taraması kapısı (SHP-13)")
    ap.add_argument("--url")
    ap.add_argument("--olcum", help="önceden ölçülmüş sonuç (JSON listesi) — tarayıcısız değerlendirme")
    ap.add_argument("--ekranlar", default=",".join(EKRANLAR))
    ap.add_argument(
        "--bosta", action="store_true", help="INC-A-79: seans başlatılmadan, Ana Ekran 'Ayrıntı' açık (360 + 412)"
    )
    ap.add_argument("--cikti", default=str(Path(tempfile.gettempdir()) / "ekran_taramasi"))  # depo DIŞI (porcelain 0)
    ap.add_argument("--taban", default=str(TABAN))
    ap.add_argument("--taban-yaz", action="store_true")
    ap.add_argument("--kuru", action="store_true")
    a = ap.parse_args(argv)
    ekranlar = [e for e in a.ekranlar.split(",") if e]
    boyutlar = BOYUTLAR
    if a.bosta:
        if a.taban_yaz:
            print("!!! --bosta tabana yazmaz (asıl taramanın tabanını silerdi)")
            return 2
        ekranlar, boyutlar = BOSTA_EKRANLAR, BOSTA_BOYUTLAR
    if a.kuru:
        print("\n".join(plan(ekranlar, boyutlar)))
        return 0
    if a.olcum:
        olcumler = json.loads(Path(a.olcum).read_text(encoding="utf-8"))
    elif a.url:  # gerçek tarayıcı kolu
        cikti = Path(a.cikti)
        cikti.mkdir(parents=True, exist_ok=True)
        try:
            olcumler = tara(a.url, ekranlar, cikti, boyutlar)
        except Exception as e:  # noqa: BLE001
            print(f"!!! altyapı: {e}")
            return 2
        (cikti / "olcum.json").write_text(json.dumps(olcumler, ensure_ascii=False, indent=1), encoding="utf-8")
    else:
        print("!!! --url, --olcum ya da --kuru gerekli")
        return 2
    tikmayan = [o["ekran"] for o in olcumler if o.get("tik") is False]
    if tikmayan:
        print(f"!!! gezinme kimliği bulunamadı (menu-<rota>): {sorted(set(tikmayan))} — ölçü sahte boş olurdu")
        return 2
    eksik = [(f"{o.get('ekran')}|{o.get('boyut')}", neden) for o in olcumler if (neden := olcum_eksigi(o))]
    if eksik:
        for yer, neden in eksik:
            print(f"!!! ölçülemedi {yer}: {neden} — tarayıcı betiği hata verdi, temiz SAYILMAZ")
        return 2
    if a.taban_yaz:
        taban_yaz(olcumler, Path(a.taban))
        print(f"[OK] taban yazıldı: {Path(a.taban)}")
        kalici = sorted({x for o in olcumler for x in bulgular(o) if _kalici(x)})
        for x in kalici:
            print(f"  ✗ YENİ (tabana yazılmaz — {KALICI_TURLER[x.split('|')[2]]}): {x}")
        return 1 if kalici else 0
    yeni, giden = degerlendir(olcumler, [] if a.bosta else taban_oku(Path(a.taban)))  # boşta adımının tabanı yok
    for x in giden:
        print(f"  ✓ düzelmiş (tabandan çıkarılabilir): {x}")
    for x in yeni:
        print(f"  ✗ YENİ: {x}")
    print(f"{len(olcumler)} ölçü · yeni {len(yeni)} · düzelmiş {len(giden)}")
    return 1 if yeni else 0


if __name__ == "__main__":
    sys.exit(main())
