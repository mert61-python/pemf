// Author: mertaygn, cglrgrkn
/** Bu oturumda ACİL DURDUR kaç kez gönderildi. `useStopPress` bir dokunuşun durdurmasının yola çıkıp çıkmadığını buradan bilir (sonucunu değil). */
let sent = 0;

export const emergencyStopsSent = (): number => sent;
/** Yalnız `performEmergencyStop` çağırır, isteklerden önce. */
export const countEmergencyStop = (): void => { sent += 1; };
