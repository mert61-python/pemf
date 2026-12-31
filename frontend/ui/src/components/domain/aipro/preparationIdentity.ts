// Author: mertaygn, cglrgrkn
/**
 * AI Pro HAZIRLIĞININ KİMLİĞİ: profil + model + hasta (2.4.5 #11 / 34 / 53 / 57). Ekrandaki hedef, ölçüm, görüntü, öneri ve süren hazırlık
 * yalnız bu kimliğindir; kimlik değişince hepsi birden silinir (alan alan değil, `AiProPanel` → `kimlikDegisti`).
 * Hastanın ADI kimliğe yalnız numarası yoksa girer: kaydı düzenlemek hazırlığı kesmez.
 */
export const preparationIdentity = (profile: string, patient: { id?: string; name?: string } | null, model: string): string =>
  [profile, model, patient?.id || patient?.name || ""].join("|");

/** Aynı profil ve hasta, başka model (süren seansın modeli sonradan okunur). */
export const withModel = (identity: string, model: string): string => {
  const [profile, , ...patient] = identity.split("|");
  return [profile, model, ...patient].join("|");
};

export const sameProfile = (a: string, b: string): boolean => a.split("|", 1)[0] === b.split("|", 1)[0];

/** `/ai/pro/status` → `hazirlikKimligi`: sunucuda süren önizleme kimin. null / yok = bilinmiyor (eski sunucu, uzaktan girişsiz okuma). */
export type PreparationOwner = { patient_id?: string; client_mode?: string } | null | undefined;

export const ownsPreparation = (owner: PreparationOwner, patientId: string, profile: string): boolean =>
  !owner || (owner.patient_id === patientId && owner.client_mode === profile);

/** `/hazirlik/durdur` gövdesi (2.4.5 #3): vazgeçilen hazırlığın kimliği. Sunucu, o arada başkasının başlattığı hazırlığı durdurmaz. */
export type StopIdentity = { patient_id?: string; patient_name?: string; client_mode?: string; model?: string };

/** Bu ekranın bıraktığı `identity`nin önizlemesi durdurulurken: hastayı sunucu söylediyse o da gider. */
export const stopIdentityOf = (identity: string, owner: PreparationOwner): StopIdentity => {
  const [client_mode, model] = identity.split("|");
  return { client_mode, model, ...(owner ? { patient_id: owner.patient_id, patient_name: "" } : {}) };
};

/** Süren önizleme, bu ekranın bıraktığı `identity`nin mi (İNC A-1: başkasınınki durdurulmaz). Sunucu kimlik söylemiyorsa yalnız model bakılır. */
export const isPreparationOf = (identity: string, owner: PreparationOwner, model?: string): boolean => {
  const ownModel = identity.split("|")[1];
  if (model && model !== ownModel) return false;
  return !owner || identity === preparationIdentity(owner.client_mode ?? "", { id: owner.patient_id }, ownModel);
};
