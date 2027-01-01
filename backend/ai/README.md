# backend/ai/ — AI kodu

| Paket | İçerik |
|---|---|
| [`src/pemf_ai/`](src/pemf_ai/README.md) | Teşhis modelleri, kabin görüntü katmanı, ODAK; eski adı `ai_hub`. Kurulu üründe derlenmiş (`.pyd`) olarak `_internal/pemf_ai/` |
| [`src/pemf_ai/recommendation/`](src/pemf_ai/recommendation/README.md) | Tedavi parametresi önerisi (kural tabanlı; eski adı `ai`) |
| [`src/pemf_ai_service/`](src/pemf_ai_service/README.md) | İsteğe bağlı ayrı GPU servisi (eski adı `ai_service`) — kurulu üründe yok |

İçe aktarma kökü `backend/ai/src` (`import pemf_ai.focus.field`). Testler: `tools/dev/test.ps1 -Alan ai`.

İlgili: [proje geneli](../../.github/README.md) · [backend/server](../server/README.md)
