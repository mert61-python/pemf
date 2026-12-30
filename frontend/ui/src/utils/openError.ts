// Author: mertaygn, cglrgrkn
import type { AppNotification } from "@/types/domain";

/** Hâlâ geçerli hata: okunmadı ve nedeni ortadan kalkmadı. Ana Ekran yalnız bunları uyarı sayar. */
export const isOpenError = (n: AppNotification): boolean => n?.level === "error" && n.read !== true && n.cozuldu !== true;
