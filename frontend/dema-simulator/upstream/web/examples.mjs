// Ready-made example cards on the home page. Uses el, notice, setView, activateProject, catModel, reference and CAT_MODEL from workspace.js.
const scenario = (phases = [0, 0, 0, 0, 0, 0, 0], currents = [1, 1, 1, 1, 1, 1, 1]) =>
  currents.map((current, k) => ({ on: true, current, phase: phases[k] }));
const IN_PHASE = { placement: "coils", coils: scenario() };

// Currents and phases come from the PODO VET seven-coil study; the same profiles are in the cabinet driver firmware.
export const EXAMPLES = [
  {
    id: "vet-drive", device: "PODO VET · 7 bobin", name: "Cihazın gerilim sürüşü",
    text: "Kabin simülasyonundan alınan akım ve fazlar. Kedi alt bobinlerin üzerinde, vücut ortalaması 0,50 mT.",
    project: { placement: "coils", coils: scenario([0, 3, 3, 10, 348, 349, 341], [1.009, 1.156, 0.721, 0.67, 0.686, 0.548, 0.525]) },
  },
  {
    id: "vet-placements", device: "PODO VET · Karşılaştırma", name: "Konum 2 ile Konum 1",
    text: "Bütün bobinler 1 A ve aynı fazda. Vücut ortalaması Konum 2’de 0,52 mT, Konum 1’de 0,63 mT.",
    project: { placement: "frame", coils: scenario(), compare: IN_PHASE },
  },
  {
    id: "vet-even", device: "PODO VET · Karşılaştırma", name: "En düzgün dağılım",
    text: "Akımlar 1 A, yalnızca fazlar farklı. Ortalama değişmeden en yüksek değer 1,36 mT’den 1,12 mT’ye iner.",
    project: { placement: "coils", coils: scenario([0, 300, 0, 315, 355, 55, 225]), compare: IN_PHASE },
  },
  {
    id: "vet-mean", device: "PODO VET · Karşılaştırma", name: "En yüksek ortalama",
    text: "Akımlar 1 A, yalnızca fazlar farklı. Vücut ortalaması 0,52 mT’den 0,56 mT’ye çıkar.",
    project: { placement: "coils", coils: scenario([0, 125, 40, 60, 65, 350, 115]), compare: IN_PHASE },
  },
  {
    id: "vet-torso", device: "PODO VET · Karşılaştırma", name: "Gövdeye odak",
    text: "Akımlar 1 A, yalnızca fazlar farklı. Gövde ortalaması 0,44 mT’den 0,55 mT’ye çıkar.",
    project: { placement: "coils", region: "torso", coils: scenario([0, 170, 20, 155, 115, 355, 170]), compare: IN_PHASE },
  },
  {
    id: "spft-lower", device: "SP-FT-180 · Karşılaştırma", name: "Alt bobinlerin yerinde",
    text: "Kedinin altındaki iki bobin SP-FT-180 olur, hepsi 1 A. Vücut ortalaması 0,52 mT’den 0,16 mT’ye iner.",
    project: { placement: "coils", lower: "spft", coils: scenario(), compare: IN_PHASE },
  },
  {
    id: "cw-ft-50", device: "CW-FT-50 · Torus bobin", name: "Hazır Elmer çözümü",
    text: "100 Hz ve 1 A için çözülmüş örnek. Alan kesitleri yeniden hesap gerekmeden açılır.",
  },
];

function open(example) {
  if (el("solve").disabled) return;
  if (example.project) {
    if (!catModel) return;
    activateProject({
      model: CAT_MODEL, view: "3d", region: "", ...example.project, name: `${example.device.split(" · ")[0]} – ${example.name}`,
    }, undefined, false);
  } else {
    if (!reference) return;
    activateProject({
      model: "CW-FT-50", name: `CW-FT-50 – ${example.name}`, settings: reference.settings, result: reference, measurements: {},
    }, undefined, false);
    setView("b");
  }
  notice("Örnek açıldı. Ayarları değiştirip kendi projeniz olarak kaydedebilirsiniz.");
}

if (globalThis.document) {
  el("example-list").replaceChildren(...EXAMPLES.map(example => {
    const item = document.createElement("li"), button = document.createElement("button");
    button.type = "button";
    button.dataset.example = example.id;
    for (const [tag, text] of [["small", example.device], ["strong", example.name], ["span", example.text]]) {
      const part = document.createElement(tag);
      part.textContent = text;
      button.append(part);
    }
    button.addEventListener("click", () => open(example));
    item.append(button);
    return item;
  }));
}
