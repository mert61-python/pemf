// Author: mertaygn, cglrgrkn
/**
 * NEDEN KİLİTLİ — TEK İŞLEV (2.4.5 · Y839): menü, kart, sekme, düğme ve reddedilen istek aynı kararı ve aynı cümleyi kullanır. Karar
 * sunucunundur (`AccessInfo`); burada yalnız hangisinin söyleneceği seçilir. Sıra sunucunun karar sırasıdır: giriş → klinik → rol → modül →
 * parça. Metin ne yapılacağını söyler; fiyat ve satış sözü yazmaz.
 */
import type { TFunction } from "i18next";
import type { HedefModeli } from "@/components/domain/aiProProfiles";
import { MODULE_OF_AI_PRO, MODULE_OF_PART, PART_OF_AI_PRO, moduleName, partName, roleName, type ModuleId, type PermissionId } from "@/config/moduleCatalog";
import type { AccessInfo, AccessRefusal } from "@/services/accessInfo";
import { tarihMetni } from "@/utils/dateFormat";

/** Bir öğenin istediği haklar; olmayan alan sorulmaz. */
export interface LockAsk {
  module?: ModuleId;
  part?: string | null;
  permission?: PermissionId;
}

/** AI Pro hedefinin sorusu: petri ve fantom kendi parçasını, kedi modülün bütününü sorar. */
export const aiProAsk = (model: HedefModeli): LockAsk => ({ module: MODULE_OF_AI_PRO[model], part: PART_OF_AI_PRO[model] });

/** Bu öğe kapalı mı, neden? `view` yoksa (kilit kapalı, bilgi gelmedi, tanıtım) → `null` = açık. */
export function lockReason(ask: LockAsk, view: AccessInfo | null): AccessRefusal | null {
  if (!view) return null;
  const { part = null, permission = null } = ask;
  const module = ask.module ?? (part ? MODULE_OF_PART[part] : null) ?? null;
  // Modülü kapalı olan parça modülün nedenini `partLocks`ta taşır.
  const lock = (part && view.partLocks[part]) || (module && view.locks[module]) || null;
  const about = { module, part, permission };
  if (lock && (lock.code === "sign_in_required" || lock.code === "clinic_inactive")) return { ...lock, ...about };
  if (permission && view.denied.includes(permission)) {
    const code = !view.signedIn ? "sign_in_required" : view.clinic?.active === false ? "clinic_inactive" : "forbidden";
    return { code, reason: null, until: null, ...about };
  }
  return lock && { ...lock, ...about };
}

/** Kilidin kullanıcıya söylenen cümlesi. `view` verilmezse (istek reddi) rol listesi ve yöneticiye özel metin yazılmaz. */
export function lockText(t: TFunction, lock: AccessRefusal, view: AccessInfo | null): string {
  const clinicless = !!view?.signedIn && view.source !== "none" && !view.clinic;
  switch (lock.code) {
    case "sign_in_required": return t("module.lock.signIn");
    case "clinic_inactive": return t("module.lock.clinicInactive");
    case "forbidden": {
      if (clinicless) return t("module.lock.noClinic");
      const roles = (lock.permission && view?.rolesOf[lock.permission]) || [];
      if (view?.role && roles.includes(view.role)) return t("module.lock.personal"); // rolü yeterli, izin bu kişide kapatılmış
      return roles.length ? t("module.lock.roleList", { roller: roles.map((r) => roleName(t, r)).join(", ") }) : t("module.lock.role");
    }
    default: return licenseText(t, lock, view?.role === "clinic_admin", clinicless);
  }
}

function licenseText(t: TFunction, lock: AccessRefusal, admin: boolean, clinicless: boolean): string {
  const ad = (lock.code === "part_not_licensed" && lock.part && partName(t, lock.part)) || (lock.module && moduleName(t, lock.module)) || t("module.lock.thisPart");
  switch (lock.reason) {
    case "clinic_not_licensed":
      if (clinicless) return t("module.lock.noClinic");
      return admin ? t("module.lock.notInClinicAdmin", { ad }) : t("module.lock.notInClinic", { ad });
    case "user_not_granted": return t("module.lock.notGiven", { ad });
    case "expired": {
      if (!lock.until) return admin ? t("module.lock.expiredAdmin", { ad }) : t("module.lock.expired", { ad });
      const tarih = tarihMetni(lock.until);
      return admin ? t("module.lock.expiredOnAdmin", { ad, tarih }) : t("module.lock.expiredOn", { ad, tarih });
    }
    default: return t("module.lock.unknown");
  }
}

/** Kilit yalnız YENİ işi mi kapatıyor? Parçası kapalı analizde ve rolü yetmeyen kişide eski sonuçlar açık kalır. */
export const readOnlyLock = (lock: AccessRefusal): boolean => lock.code === "part_not_licensed" || lock.code === "forbidden";
