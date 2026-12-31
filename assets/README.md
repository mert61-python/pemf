# assets/ — Görseller, model ağırlıkları, yayın hazırlığı

| Klasör | İçerik | git |
|---|---|---|
| [`icons/`](icons/README.md) | Uygulama simgesinin kaynak görselleri | izlenir |
| `brand/` | EXE / kurucu simgesi (`brand/icons/pemf_heart_emf_icon.ico`), resimler, kullanım kılavuzu (`brand/docs/User_Guide.pdf`) | izlenir |
| `models/` | AI ağırlıklarının tek kaynağı (`ai_models/`, ~3,9 GB) + bütünlük listesi `ai_models_sha256.json` | yalnız küçük dosyalar + liste |
| [`release/`](release/README.md) | Yayın hazırlığı: `manifest.json`, `firmware_uyum.json`, paket zip'leri, APK, kurucu EXE | yalnız JSON + README + uyum kuralının önerdiği kart yazılımı imajı |

Ağırlıklar yeni klonda / worktree'de YOKTUR: `tools/dev/setup.ps1 -ModelKaynagi <dizin>` ya da `tools/release/restore_assets.ps1` getirir. Pakete giren
yollar (`_internal/ai_models` …) bu düzenden bağımsızdır (`tools/build/package_contract.py`).

---
İlgili: [docs/BUILD.md](../docs/BUILD.md) · [pemf_ai/](../backend/ai/src/pemf_ai/README.md) · [proje geneli](../.github/README.md)
