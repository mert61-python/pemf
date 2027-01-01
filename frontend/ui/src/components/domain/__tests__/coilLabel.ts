// Author: mertaygn, cglrgrkn
/**
 * Bobin satırının alanları ve düğmeleri hangi bobinin olduğunu da söyler (YE-12): «Bobin 3 · Frekans (Hz)». Testler satırı sıraya göre seçer;
 * üst satırın adı önsüz kalır. Adın sonu aranır, ikisi de bulunur.
 */
export const anyCoil = (name: string) => new RegExp(`(^| · )${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
