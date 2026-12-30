import { readNiftiCT, readNiftiLabels, readNrrdCT, voxelSlice } from "./nifti.mjs";

let study;
self.onmessage = async ({ data }) => {
  try {
    if (data.type === "load") {
      const { file, mode } = data;
      if (mode === "ct" && file.name.toLowerCase().endsWith(".nrrd")) {
        study = await readNrrdCT(file);
      } else {
        const response = file ? null : await fetch("model/CatSpine3_predicted.nii.gz");
        if (response && !response.ok) throw Error("SPARC örneği yüklenemedi.");
        const raw = file ? file.stream() : response.body;
        const stream = !file || file.name.toLowerCase().endsWith(".gz") ? raw.pipeThrough(new DecompressionStream("gzip")) : raw;
        study = await (mode === "ct" ? readNiftiCT : readNiftiLabels)(stream);
      }
      const { shape, spacing, axes, anatomical, labels, window, slope, intercept } = study;
      self.postMessage({ type: "loaded", shape, spacing, axes, anatomical, labels, window, slope, intercept });
    } else if (data.type === "slice" && study) {
      const slice = voxelSlice(study, data.plane, data.position);
      self.postMessage({ type: "slice", request: data.request, ...slice }, [slice.pixels.buffer]);
    }
  } catch (error) {
    self.postMessage({ type: "error", message: error.message });
  }
};
