// Author: mertaygn, cglrgrkn
/**
 * BG2 — AYNI ADLI İKİ HAYVAN: seçicide, seçili şeritte, seans kartında ve Geçmiş'te ad tek başına ayırt etmez ("Zeytin · Köpek" iki kez) →
 * yanında sahibi (araştırmada örneğin grubu) yazar. Ev sahibinde yazılmaz: hepsi kendi hayvanı.
 */
import type { TFunction } from "i18next";
import type { SelectedPatient } from "@/context/AppNavContext";
import type { UserMode } from "@/context/UserModeContext";
import { isRemoved } from "@/utils/removedValue";

/** `/patients` öğesinin seçime taşınan alanları (sunucu boş alanı "" ya da null verir). */
export interface HastaKaydi {
  id?: string;
  name: string;
  species?: string | null;
  breed?: string | null;
  owner?: string | null;
  age?: string | number | null;
  weight?: string | number | null;
  vet_contact?: string | null;
}

/** Hayvan kaydı → uygulamanın seçili hastası. Seçim YAPAN HER YER bunu kullanır (alanlar bir yerde eksik kalmasın). */
export const secilenHasta = (h: HastaKaydi): SelectedPatient => ({
  id: h.id,
  name: h.name,
  species: h.species || undefined,
  breed: h.breed || undefined,
  owner: h.owner || undefined,
  age: h.age ? String(h.age) : undefined,
  weight: h.weight ? String(h.weight) : undefined,
  vetContact: h.vet_contact || undefined,
});

/** "Sahip: Ayşe" / araştırmada "Grup: Deney"; ev sahibinde ya da bilinmiyorsa "". */
export function sahipYazisi(t: TFunction, owner: string | null | undefined, profil: UserMode): string {
  const ad = (owner ?? "").trim();
  if (!ad || isRemoved(ad) || profil === "pet_owner") return "";
  return profil === "researcher" ? t("hasta.kart.grup", { grup: ad }) : `${t("hasta.kart.sahip")}${ad}`;
}

/** Cümle içinde: "Zeytin (Ayşe)" — "… için seans sürüyor". */
export function adVeSahip(ad: string, owner: string | null | undefined, profil: UserMode): string {
  const sahip = (owner ?? "").trim();
  return ad && sahip && !isRemoved(sahip) && profil !== "pet_owner" ? `${ad} (${sahip})` : ad;
}
