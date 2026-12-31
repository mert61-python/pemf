/**
 * Hocanın dosyalarına elle dokunulan HER yer burada durur; `upstream/` altındaki kopyalar değişmez.
 *
 * `find` metni dosyada TAM BİR KEZ geçmelidir. Kaynağın yeni sürümünde tutmayan yama derlemeyi durdurur: ya yama yeni metne göre yazılır ya
 * da artık gerekmiyorsa silinir. `EXPECTED` satırları değiştirilmez, yalnız yerinde durduğu denetlenir (uyarlama katmanı onlara yaslanır).
 */
export type Patch = { file: string; why: string; find: string; replace: string };

const LINK = 'target="_blank" rel="noopener noreferrer"';
const REPOSITORY = "https://github.com/cellular1973-ai/pemf-dema-studio";

export const PATCHES: Patch[] = [
  // Sayfa -------------------------------------------------------------------------------------------------------------------------------
  {
    file: "index.html", why: "içerik güvenlik politikası sunucudan gelir (yalıtılmış çerçevede 'self' güvenilmez)",
    find: `  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; object-src 'none'">\n`, replace: "",
  },
  {
    file: "index.html", why: "uyarlama katmanı hocanın betiklerinden önce kurulur",
    find: `  <script src="waveforms.js" defer></script>`,
    replace: `  <link rel="stylesheet" href="app/studio.css">\n  <script src="app/bridge.js" type="module" crossorigin></script>\n  <script src="waveforms.js" defer></script>`,
  },
  {
    file: "index.html", why: "uygulamanın ekleri (canlı seans, Elmer, kaynak satırı) hocanın betiklerinden sonra kurulur",
    find: `  <script src="voxel.js" defer></script>`,
    replace: `  <script src="voxel.js" defer></script>\n  <script src="app/panels.js" type="module" crossorigin></script>`,
  },
  {
    file: "index.html", why: "GitHub öneri ve kod katkısı bağlantıları ürüne girmez",
    find: `    <nav class="project-feedback" aria-label="GitHub geri bildirim ve katkı">
      <a href="${REPOSITORY}/issues/new" ${LINK}>Öneri veya hata bildir <span aria-hidden="true">↗</span></a>
      <a href="${REPOSITORY}/pulls" ${LINK}>Kod katkısı <span aria-hidden="true">↗</span></a>
    </nav>\n`,
    replace: "",
  },
  {
    file: "index.html", why: "WhatsApp paylaşımı ürüne girmez",
    find: `          <a id="puzzle-whatsapp" class="primary" ${LINK}>WhatsApp’ta paylaş</a>\n`, replace: "",
  },
  {
    file: "index.html", why: "H köprüsü sayfası bağlantısı ürüne girmez",
    find: `              <a href="https://cellular1973-ai.github.io/kutu-h-koprusu/" ${LINK}>H köprüsü kartını ve devre animasyonunu aç</a>\n`,
    replace: "",
  },
  {
    file: "index.html", why: "GitHub kurulum bağlantısı ürüne girmez (kedi hesabı)",
    find: `          <p class="muted web-only">Elmer hesabı yalnızca bilgisayara kurulan sürümde çalışır. <a href="${REPOSITORY}">Kurulum</a></p>\n`,
    replace: "",
  },
  {
    file: "index.html", why: "GitHub kurulum bağlantısı ürüne girmez (CW-FT-50)",
    find: `          <p class="muted web-only own-note">Bu bobinin Elmer hesabı yalnızca bilgisayara kurulan sürümde çalışır. <a href="${REPOSITORY}">Kurulum</a></p>\n`,
    replace: "",
  },
  {
    file: "index.html", why: "başlangıç sayfası bizimdir (`src/home.ts`): 211 KB'lık resim ilk iş inmesin (oyunda kalır)",
    find: `      <figure class="hero-model">
        <img src="cat-hero.webp" width="1120" height="701" alt="Ön patilerini uzatmış tekir kedi" fetchpriority="high">
        <figcaption>Yetişkin kedi · Sfenks pozisyonu</figcaption>
      </figure>\n`,
    replace: "",
  },
  {
    file: "index.html", why: "kafes çizgileri kedinin önünden geçer: başta kapalı, bir dokunuşla açılır",
    find: `<input type="checkbox" id="scene-frame" checked>`, replace: `<input type="checkbox" id="scene-frame">`,
  },
  // Bulmaca -----------------------------------------------------------------------------------------------------------------------------
  {
    file: "puzzle-play.mjs", why: "kopyalanan sonuçta github.io adresi olmaz",
    find: `const ADDRESS = "https://cellular1973-ai.github.io/pemf-dema-studio/#bulmaca";`, replace: `const ADDRESS = "PEMF Vet";`,
  },
  {
    file: "puzzle-play.mjs", why: "WhatsApp düğmesi yok",
    find: `for (const id of ["puzzle-whatsapp", "puzzle-copy", "puzzle-next"])`, replace: `for (const id of ["puzzle-copy", "puzzle-next"])`,
  },
  {
    file: "puzzle-play.mjs", why: "WhatsApp düğmesi yok",
    find: `  el("puzzle-whatsapp").href = \`https://wa.me/?text=\${encodeURIComponent(text)}\`;\n`, replace: "",
  },
  {
    file: "puzzle-play.mjs", why: "bobinler cihazdaki numaralarıyla yazılır (`src/coil-map.json`)",
    find: "${next.coil + 1} numaralı", replace: "${studioScene.coilNumber(next.coil)} numaralı",
  },
  {
    file: "puzzle-play.mjs", why: "bobinler cihazdaki numaralarıyla yazılır (`src/coil-map.json`)",
    find: "${faulty + 1} numaralı", replace: "${studioScene.coilNumber(faulty)} numaralı",
  },
  {
    file: "puzzle-play.mjs", why: "bobinler cihazdaki numaralarıyla yazılır (`src/coil-map.json`)",
    find: "`${k + 1} ${state > 0", replace: "`${studioScene.coilNumber(k)} ${state > 0",
  },
  {
    file: "puzzle-play.mjs", why: "bobinler cihazdaki numaralarıyla yazılır (`src/coil-map.json`)",
    find: `.filter(Boolean).join(", ")`, replace: `.filter(Boolean).sort().join(", ")`,
  },
  {
    file: "puzzle-play.mjs", why: "bobinler cihazdaki numaralarıyla yazılır (`src/coil-map.json`)",
    find: "[k + 1, broken", replace: "[studioScene.coilNumber(k), broken",
  },
  {
    file: "puzzle-play.mjs", why: "bobinler cihazdaki numaralarıyla yazılır (`src/coil-map.json`)",
    find: "`Bobin ${k + 1}, ${PLACES[k]}", replace: "`Bobin ${studioScene.coilNumber(k)}, ${PLACES[k]}",
  },
  // 3B sahne ----------------------------------------------------------------------------------------------------------------------------
  {
    file: "cat-scene.mjs", why: "|E| yedi bobinin alan dosyasından; farklı frekanslar kareler toplamıyla",
    find: `torusFields, torusRings, unitFields } from "./coil-field.mjs";`, replace: `torusFields, torusRings, unitFields } from "./app/field-source.js";`,
  },
  {
    file: "cat-scene.mjs", why: "canlı seans görünümü kullanıcının ayarını bozmadan sahneye kendi senaryosunu verir",
    find: `const shown = [live(), pinned].filter(Boolean);`, replace: `const shown = studioScene.shown(live(), pinned, cabinet, body);`,
  },
  {
    file: "cat-scene.mjs", why: "canlı seansta karşılaştırma yarısı çizilmez; hangi alanın çizildiği ekrana yazılır",
    find: `  if (!pinned) remove(1);`, replace: `  if (shown.length < 2) remove(1);\n  studioScene.drawn(shown);`,
  },
  {
    file: "cat-scene.mjs", why: "|E| tablosunda «en yüksek» yerine yüzde 99'luk değer: başlık bunu söyler",
    find: `: ["Bölge", "Ortalama", "En yüksek"]).map(text => {`, replace: `: ["Bölge", "Ortalama", "En yüksek"]).map(studioScene.heading).map(text => {`,
  },
  {
    file: "cat-scene.mjs", why: "|B| yanında |E| seçilebilir (birim)",
    find: "limit ? `≥ ${number.format(limit)} mT` : \"—\"", replace: "limit ? `≥ ${number.format(limit)} ${studioScene.unit()}` : \"—\"",
  },
  {
    file: "cat-scene.mjs", why: "bobinler cihazdaki numaralarıyla yazılır (`src/coil-map.json`)",
    find: "label.textContent = k + 1;", replace: "label.textContent = studioScene.coilNumber(k);",
  },
  {
    file: "cat-scene.mjs", why: "bobinler cihazdaki numaralarıyla yazılır (`src/coil-map.json`)",
    find: "name.textContent = `${k + 1} · ${", replace: "name.textContent = `${studioScene.coilNumber(k)} · ${",
  },
  {
    file: "cat-scene.mjs", why: "bobinler cihazdaki numaralarıyla yazılır (`src/coil-map.json`)",
    find: "`Bobin ${k + 1} ${label}`", replace: "`Bobin ${studioScene.coilNumber(k)} ${label}`",
  },
  {
    file: "cat-scene.mjs", why: "bobinler cihazdaki numaralarıyla yazılır (`src/coil-map.json`)",
    find: "name.textContent = k + 1;", replace: "name.textContent = studioScene.coilNumber(k);",
  },
  {
    file: "cat-scene.mjs", why: "bobin satırları cihazın numara sırasındadır",
    find: `el("coil-rows").replaceChildren(...coils.map((_, k) => {`, replace: `el("coil-rows").replaceChildren(...studioScene.coilOrder.map((k) => {`,
  },
  {
    file: "cat-scene.mjs", why: "bobin satırları cihazın numara sırasındadır",
    find: `querySelectorAll("tr").forEach((row, k) => {`, replace: `querySelectorAll("tr").forEach((row, i) => {\n    const k = studioScene.coilOrder[i];`,
  },
  {
    file: "cat-scene.mjs", why: "bobin satırları cihazın numara sırasındadır",
    find: `querySelectorAll("[data-name]").forEach((name, k) => {`, replace: `querySelectorAll("[data-name]").forEach((name, i) => {\n    const k = studioScene.coilOrder[i];`,
  },
  {
    file: "cat-scene.mjs", why: "telefonda `mediump` 16 bittir: üçgen alanı kadar uzun dikme (4291) taşar, kedi bembeyaz çizilir",
    find: `      vNormal = rotation * normal; vColor = color;`,
    replace: `      float size = length(normal);\n      vNormal = rotation * (size > 0.0 ? normal / size : normal); vColor = color;`,
  },
  {
    file: "cat-scene.mjs", why: "sahne ekranda değilken hesaplanmaz: zayıf bilgisayarda başlangıç sayfası beklemeden açılır",
    find: `if (catView !== "3d" || !cabinet || !catModel) return;`, replace: `if (catView !== "3d" || !cabinet || !catModel || !studioScene.visible()) return;`,
  },
  {
    file: "cat-scene.mjs", why: "Yandan / Üstten / Önden düğmeleri sahneyi çevirir (`src/cabin.ts`); ağır hesap sayfa boştayken yapılır (`src/warm-up.ts`)",
    find: `window.catScene = { render, load,`, replace: `window.catScene = { look: view => { Object.assign(camera, HOME, view); draw(); }, works: () => Boolean(gl), prepare: [
    () => { if (catModel && !body) bodySurface(); return Boolean(body); },
    () => { if (cabinet && body) scenarioFields({ placement: "coils" }); return Boolean(cabinet && body); },
  ], render, load,`,
  },
  {
    file: "cat-scene.mjs", why: "karşılaştırmanın iki yanı adıyla yazılır",
    find: "`${\"AB\"[i]} · ${scenarioTitle(scenario)}`", replace: "studioScene.sideTitle(i, scenario.placement, scenarioTitle(scenario), scenario.cat)",
  },
  {
    file: "cat-scene.mjs", why: "karşılaştırmanın başlıkları kendi şeridinde: bobinlerin üstüne binmez",
    find: `    drawScene(scenes[1], 0, 0, w, h, dpr);
    drawScene(scenes[0], width - w, height - h, w, h, dpr);`,
    replace: `    const strip = 48;
    drawScene(scenes[1], 0, strip, w, h - strip, dpr);
    drawScene(scenes[0], width - w, height - h + strip, w, h - strip, dpr);`,
  },
  {
    file: "cat-scene.mjs", why: "dar ekranda ve karşılaştırmada kenardaki bobin kesilmez",
    find: "Math.min(width / 860, height / 760)", replace: "Math.min(width / 960, height / 760)",
  },
  {
    file: "cat-scene.mjs", why: "kafes çizilmediği için kedi ve bobinler sahneyi doldurur",
    find: `const HOME = { yaw: -0.6, pitch: 0.32, zoom: 1 };`, replace: `const HOME = { yaw: -0.6, pitch: 0.32, zoom: 1.12 };`,
  },
  {
    file: "cat-scene.mjs", why: "sahnenin zemini programın zeminidir",
    find: `gl.clearColor(17 / 255, 26 / 255, 35 / 255, 1);`, replace: `gl.clearColor(7 / 255, 26 / 255, 28 / 255, 1);`,
  },
  {
    file: "cat-scene.mjs", why: "«Kedimin ölçüsü»: sahnedeki kedi ölçüye göre biçimlenir (`src/scene-cats.ts`); kedi seçimi ayarın parçasıdır",
    find: `const live = () => ({ placement: el("cat-placement").value, lower: el("coil-lower").value, coils });`,
    replace: `const live = () => ({ placement: el("cat-placement").value, lower: el("coil-lower").value, coils, ...(studioScene.cat && { cat: studioScene.cat }) });`,
  },
  {
    file: "cat-scene.mjs", why: "«Kedimin ölçüsü»: sahnedeki kedi ölçüye göre biçimlenir (`src/scene-cats.ts`); saklanan ayar kediyi de taşır",
    find: `coils: scenario.coils.map(({ on, current, phase }) => ({ on, current, phase })) };`,
    replace: `coils: scenario.coils.map(({ on, current, phase }) => ({ on, current, phase })), ...(scenario.cat && { cat: { ...scenario.cat } }) };`,
  },
  {
    file: "cat-scene.mjs", why: "«Kedimin ölçüsü»: sahnedeki kedi ölçüye göre biçimlenir (`src/scene-cats.ts`); her kedinin alanı ayrı saklanır",
    find: `key = torus ? "torus" : placement;`,
    replace: `own = studioScene.catKey(scenario), key = (torus ? "torus" : placement) + (own && \`|\${own}\`);\n  studioScene.trimFields(fieldCache, key);`,
  },
  {
    file: "cat-scene.mjs", why: "«Kedimin ölçüsü»: sahnedeki kedi ölçüye göre biçimlenir (`src/scene-cats.ts`)",
    find: `fieldCache[key] = { surface: make(body.points), volume: make(grid.points) };`,
    replace: `fieldCache[key] = { surface: make(studioScene.catPoints(scenario, body.points)), volume: make(studioScene.catPoints(scenario, grid.points)) };`,
  },
  {
    file: "cat-scene.mjs", why: "«Kedimin ölçüsü»: sahnedeki kedi ölçüye göre biçimlenir (`src/scene-cats.ts`)",
    find: `const rings = scenarioFields({ placement });`,
    replace: `const rings = scenarioFields({ placement, cat: scenario.cat });`,
  },
  {
    file: "cat-scene.mjs", why: "«Kedimin ölçüsü»: sahnedeki kedi ölçüye göre biçimlenir (`src/scene-cats.ts`)",
    find: `[...fieldCache.torus[name], ...rings[name].slice(2)]`,
    replace: `[...fieldCache[key][name], ...rings[name].slice(2)]`,
  },
  {
    file: "cat-scene.mjs", why: "«Kedimin ölçüsü»: sahnedeki kedi ölçüye göre biçimlenir (`src/scene-cats.ts`)",
    find: `if (scenes[slot]?.placement === placement && scenes[slot].torus === torus) return scenes[slot];`,
    replace: `const own = studioScene.catKey(scenario);\n  if (scenes[slot]?.placement === placement && scenes[slot].torus === torus && scenes[slot].own === own) return scenes[slot];`,
  },
  {
    file: "cat-scene.mjs", why: "«Kedimin ölçüsü»: sahnedeki kedi ölçüye göre biçimlenir (`src/scene-cats.ts`)",
    find: `cat: upload(body.points, body.normals, body.indices),`,
    replace: `cat: upload(studioScene.catPoints(scenario, body.points), studioScene.catNormals(scenario, body), body.indices),`,
  },
  {
    file: "cat-scene.mjs", why: "«Kedimin ölçüsü»: sahnedeki kedi ölçüye göre biçimlenir (`src/scene-cats.ts`)",
    find: `scenes[slot] = { placement, torus, buffers,`,
    replace: `scenes[slot] = { placement, torus, own, buffers,`,
  },
  {
    file: "cat-scene.mjs", why: "«Kedimin ölçüsü»: sahnedeki kedi ölçüye göre biçimlenir (`src/scene-cats.ts`); iki yan yer değiştirince kediler de değişir",
    find: `  coils = next.coils;\n`,
    replace: `  coils = next.coils;\n  studioScene.cat = next.cat;\n`,
  },
  {
    file: "cat-model.js", why: "«Kedimin ölçüsü»: sahnedeki kedi ölçüye göre biçimlenir (`src/scene-cats.ts`); ölçekli çizim de aynı kediyi çizer",
    find: `const mesh = catPrimitive(kind, parameters);`,
    replace: `const mesh = studioScene.outline(catPrimitive(kind, parameters));`,
  },
  {
    file: "workspace.js", why: "«Kedimin ölçüsü»: sahnedeki kedi ölçüye göre biçimlenir (`src/scene-cats.ts`); kayıt dosyası ölçüyü taşır",
    find: `({ coils: data.coils, lower: data.lower } = window.catScene.state());`,
    replace: `({ coils: data.coils, lower: data.lower, cat: data.cat } = window.catScene.state());`,
  },
  {
    file: "workspace.js", why: "«Kedimin ölçüsü»: sahnedeki kedi ölçüye göre biçimlenir (`src/scene-cats.ts`); bozuk ölçülü dosya açılmaz, ölçüsüz eski dosya açılır",
    find: `      (data.coils === undefined || validCoils(data.coils)) &&\n`,
    replace: `      (data.coils === undefined || validCoils(data.coils)) && studioScene.validCat(data) &&\n`,
  },
  {
    file: "voxel.js", why: "doku kesiti boş çevresiyle değil, dokunun çevresiyle çizilir: omurga siyah alanın ortasında küçücük kalıyordu",
    find: `    slice = message;`, replace: `    slice = mode === "labels" ? studioScene.frameSlice(message, study, plane) : message;`,
  },
  // Çalışma alanı -----------------------------------------------------------------------------------------------------------------------
  {
    file: "workspace.js", why: "hazır örneğin adı veri dosyasından gelir, sayfa dilinde yazılır",
    find: `el("result-label").textContent = result?.label ?? "—";`, replace: `el("result-label").textContent = __t(result?.label ?? "—");`,
  },
];

/** Uyarlama katmanının yaslandığı adlar (`src/bridge.ts`, `src/panels.ts`): biri yeni sürümde yoksa derleme durur. */
export const EXPECTED: [file: string, text: string][] = [
  ["workspace.js", "const el = (id) => document.getElementById(id);"],
  ["workspace.js", "async function api(url, options) {"],
  ["workspace.js", "function download(name, content, type) {"],
  ["workspace.js", "function setPage(page) {"],
  ["workspace.js", "function renderCat() {"],
  ["workspace.js", "function listRecent() {"],
  ["workspace.js", "function validProject(data) {"],
  ["workspace.js", "let recent = [];"],
  ["workspace.js", `let catView = "3d";`],
  ["workspace.js", `JSON.parse(localStorage.getItem("pemf-recent-v2") || "[]")`],
  ["workspace.js", `api("api/status").then(({ solver, web, shared }) => {`],
  ["cat-photo.js", `const { id } = await api("api/cat-runs", {`],
  ["cat-photo.js", "const endpoint = `api/runs/${id}`;"],
  ["cat-photo.js", "let catFieldBusy = false;"],
  ["cat-photo.js", "function updateFit() {"],
  ["cat-scene.mjs", "window.catScene = { render, load, state: () => copy(live()), compared: () => pinned && copy(pinned) };"],
  ["cat-scene.mjs", "const b = statistics(current, grid.regions, row.dataset.region);"],
  ["workspace.js", `let currentPage = "home";`],
  ["workspace.js", `let activeWorkspace = "cat";`],
  ["workspace.js", "let projectName = CAT_NAME;"],
  ["workspace.js", "function openResults() {"],
  ["cat-scene.mjs", "function scenarioFields(scenario) {"],
  ["voxel.js", `new Worker("voxel-worker.mjs", { type: "module" })`],
  ["puzzle-play.mjs", `const STORE = "pemf-puzzle-v1";`],
];

/** Sayfalarımızın (`src/layout.ts`, `home.ts`, `cabin.ts`, `views.ts` …) kullandığı hoca öğeleri: biri yeni sürümde yoksa derleme durur. */
export const EXPECTED_IDS = `
  brand-home cat-caption cat-coil cat-coils cat-drive-settings cat-field-form cat-field-result cat-frequency cat-length cat-notice
  cat-page cat-placement cat-region cat-results-go cat-results-page cat-results-title cat-scene cat-settings cat-title cat-view-title
  cat-voxel-toggle cat-voxels coil-equal coil-rows home-notice home-page menu-new nav-home nav-play nav-results nav-work new-project
  notice photo-fit play-stage play-start plot project-file puzzle-canvas recent-projects save-cat save-dialog scene-home scene-out
  scene-pin-note scene-summary solve-cat-field voxel-slice work-page
`.trim().split(/\s+/);
EXPECTED.push(...EXPECTED_IDS.map((id): [string, string] => ["index.html", `id="${id}"`]));

export function applyPatches(file: string, source: string, patches: Patch[] = PATCHES, expected = EXPECTED): string {
  let text = source;
  for (const patch of patches.filter((item) => item.file === file)) {
    const count = text.split(patch.find).length - 1;
    if (count !== 1) throw Error(`Yama tutmuyor: ${file} — ${patch.why} (aranan metin ${count} kez bulundu, 1 olmalı). Bkz. UPSTREAM.md`);
    text = text.split(patch.find).join(patch.replace);
  }
  for (const [name, line] of expected) {
    if (name === file && !source.includes(line)) throw Error(`Uyarlama katmanının beklediği satır yok: ${file} — ${line}. Bkz. UPSTREAM.md`);
  }
  return text;
}
