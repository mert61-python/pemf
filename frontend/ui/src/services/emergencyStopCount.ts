// Author: mertaygn, cglrgrkn
/**
 * Bu oturumda ACİL DURDUR kaç kez ve en son ne zaman gönderildi. `useStopPress` bir dokunuşun durdurmasının yola çıkıp çıkmadığını (sonucunu
 * değil), kilit bandı art arda basışın sürüp sürmediğini buradan bilir.
 */
let sent = 0;
let lastAt = -Infinity;

export const emergencyStopsSent = (): number => sent;
export const lastEmergencyStopAt = (): number => lastAt;
/** Yalnız `performEmergencyStop` çağırır, isteklerden önce. */
export const countEmergencyStop = (): void => {
  sent += 1;
  lastAt = Date.now();
};
