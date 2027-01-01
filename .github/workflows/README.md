# .github/workflows/ — Sürekli Entegrasyon (CI) & Dependabot

GitHub Actions iş akışları + bağımlılık güncelleme. Her workflow kendi başlık yorumunda kendini belgeler.
Deponun ana sayfası bir üst klasördedir: [`.github/README.md`](../README.md).

## Dosyalar
| Yol | Görev |
|---|---|
| `../dependabot.yml` | Haftalık + TOPLU (ekosistem başına tek sürüm PR'ı) pip · npm (`frontend/ui`, `frontend/web`) · cargo · github-actions — Y3 pinleri dışlı (CT2 e) |
| `tests.yml` | **Kritik-yol** (push/PR; yalnız `windows-latest` — Y320; Python **3.11.9** = ürün yaması, CT2 b; Rust **1.99.1** = ürünün derlendiği rustc, `urun_rust` — CY2): `backend` (pytest — push'ta **hızlı küme**, production-hardening / main push'u + gece + elle `kip=tam` **tam süit + paket toplamı**; fark kapsamı %100 her kipte — CT2 c) · `launcher` (cargo; hızlı kipte launcher/ değişmediyse atlanır) · `firmware` (STM32 Arm GNU 12.3.rel1 derlemesi + koşum takımı gcc/gcov — CT2 f) · `sir-taramasi` · `ozet` (dal başına tek tablo — CT2 d). Gerekli işler: `tools/ci/ci_contract.json` → [testler](../../tools/testkit/README.md) |
| `lint.yml` | Ruff `F+E9+I` kontrolü + bloklamayan format kontrolü |
| `frontend.yml` | **frontend/ui/** (mobil+web istemci): tsc + jest-expo + web dışa aktarımı üzerinde görünüm kapısı (`responsive_gate.py --hedef pf`: giriş + kayıt × TR + EN × 8 görünüm, dil sabit — INC-A-26; SHP-13 KAPI) — yol filtreli (`frontend/ui/**` + sunucu / site / ortak metin katalogları (`backend/server/src/pemf_backend/i18n`, `frontend/web/src/i18n`, `i18n`, `tools/i18n`) + `api_server.py` / `live_state.py` + `docs/RUNBOOK.md` / `backend/server/modules/README.md` + kapıların betiği / tabanı) |
| `site.yml` | **frontend/web/** (ödeme sitesi): check:legal + oxlint + tsc + vitest + build — yol filtreli; **Node 22 şart** |
| `security.yml` | `pip-audit` (sevk kilidi + test bağımlılıkları) + `npm-audit` (ui · web · DEMA) **BLOKLAYICI** — yalnız `tools/ci/audit_debt.json` gerekçeli listesi kabul edilir (cargo audit deseni; bilinen borç cırcırı, [SAHİBE] yükseltme; pip: listede olmayan açık VE kapanmış ama silinmemiş borç satırı KIRMIZI — BY1 b); haftalık cron (CT2 e) |
| ~~`linux-backend.yml`~~ · ~~`mac-backend.yml`~~ | **KALDIRILDI** (Y320, 2026-11-26): CI yalnız Windows ürün hattı — Linux / macOS backend paketleme kapsam dışı (Docker da silindi, Y317). Geri: `git log --diff-filter=D -- .github/workflows/linux-backend.yml` ile son sürüm bulunur. Kapı: `tools/ci/tests/test_ci_workflow_gate.py` (Y320) |
| `launcher.yml` | Tauri launcher **yalnız Windows** paketi (etiket `launcher-v*` / elle; Y320 · CT2 g — macOS / Linux matrisi kaldırıldı) |
| ~~`upload-testflight.yml`~~ | **ARŞİVLENDİ** (S-4B.4, 2026-10-11): test süitini koşturmadan sırlarla TestFlight'a yükleyen, Y30 DIŞI dağıtım yolu; dalı 2026-08-18'de arşivlenmişti, yüklediği `.ipa` izlenmiyordu. Geri: `git show 83ee5d12:.github/workflows/upload-testflight.yml`. Kapı: dış dağıtım işi pytest/Y30 işine `needs:` ile bağlı olmalı (`tools/ci/tests/test_ci_external_ship_job_needs_test_S4B4.py`) |
| `supabase-ping.yml` | **Supabase hareketsizlik koruması**: günlük cron (`03:17 UTC`) `resolve_device` RPC'siyle Free-plan projeyi uyanık tutar (~7-gün otomatik durdurmayı önler). 3 denemede de 5xx/540 → iş KIRMIZI = "girişler çökmek üzere" erken uyarısı. Yalnız varsayılan dalda koşar |
| `nightly.yml` | **Gece tam koşu** (cron 00:30 UTC + elle): `tests.yml`'i `kip: tam` ile çağırır — tam süit + gerçek modeller + kapsam raporu eseri. Uç itme, elle ya da gece koşusuyla zaten yeşil TAM koşmuşsa zamanlanmış koşu hemen yeşil biter: «atlandı, zaten yeşil: <koşu no>» (Y877; `tools/ci/ci_night_no.py`); elle tetikleme her zaman koşar. Gerekli DEĞİL (yayın commit'ine durum yazmaz); kırmızısı yayın betiğinde UYARI (CT2 c) |
| `nightly-conditions.yml` | **Koşullu gece koşusu** (cron 02:30 UTC + elle): üç süit bir yıl ileri tarihte, karışık sırada ve başka saat diliminde koşar; seneye kırılacak test bugün görünür. Uç bu koşullarda zaten yeşil koştuysa atlanır; kırmızı uç her gece yeniden koşar. Gecelerde bir düşüp bir kalkan testler iş özetinde adıyla. Gerekli DEĞİL ([koşullar](../../tools/testkit/README.md)) |
| `codeql.yml` | **CodeQL** Python + JavaScript/TypeScript, haftalık (CT2 e) |

## Not
- ⚠️ **Workflow'lar YALNIZ kök `.github/` altından okunur** (tek-depo, 2026-08-18): alt dizine
  (`frontend/ui/.github/` gibi) konan yapılandırmayı GitHub sessizce YOK SAYAR.
  `tools/ci/tests/test_ci_workflow_gate.py` bunu kilitler.
- macOS/imzalama sırları GitHub **Secrets**'tadır — depo klasöründe yerel kopya tutulmaz (`apple-mac-cert/` yine de gitignore'lu).
- Windows launcher **yerel** derlenip elle yayınlanır (self-update); `launcher.yml` yalnız Windows (Y320). Yayın betikleri (`publish_release.ps1`, `layered_release_prep.ps1`) aday ucun **TAM koşusu (`kip: tam`) ve gerekli işleri yeşil değilse DURUR** (`tools/release/release_ci_gate.ps1` → `tools/ci/ci_state.py`, CT2 a). Her `uses:` tam SHA (yorumda sürüm, CT2 e).

---
İlgili: [testler](../../tools/testkit/README.md) · [launcher/](../../launcher/README.md) · [docs/BUILD.md](../../docs/BUILD.md)
