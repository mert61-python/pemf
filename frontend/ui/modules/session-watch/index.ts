// Author: mertaygn, cglrgrkn
/**
 * DA-30 (BLD-12, Y771) — seans izleme hizmetinin JavaScript yüzü (Android). Hizmet, uygulama arkadayken React Native zamanlayıcılarının ve
 * canlı bağlantının sürmesini sağlar; kendisi iş yapmaz. Başlatan / bitiren kural: `src/hooks/useSessionWatch.ts`.
 *
 * Hizmet açıkken bir "headless" görev sürer; görev bitince `finish` hizmeti kapatır. React Native bunu 0.85'te yerel tarafa hiç bildirmiyordu, 0.86'dan
 * beri o da bildirir: ilk gelen kapatır, ikincisi bitmiş göreve düşer ve bir şey yapmaz. Durdurma isteği görev başlamadan gelirse görev başlar başlamaz biter; o ana dek `finish` gönderilmez.
 * `requireOptionalNativeModule`: modül yoksa (web, iOS, eski APK) `null` → hiçbir işlev fırlatmaz.
 */
import { requireOptionalNativeModule } from "expo-modules-core";
import { AppRegistry, Platform } from "react-native";

interface SessionWatchNative {
  start(title: string, text: string, channelName: string): Promise<boolean>;
  finish(): void;
}

export interface SessionWatchTexts {
  title: string;
  text: string;
  channelName: string;
}

/** `SessionWatchService.TASK_KEY` ile aynı. */
export const SESSION_WATCH_TASK = "PemfSessionWatch";

const native = Platform.OS === "android" ? requireOptionalNativeModule<SessionWatchNative>("SessionWatch") : null;

let wanted = false;
let finishTask: (() => void) | null = null;
const listeners = new Set<(active: boolean) => void>();
const announce = (active: boolean) => listeners.forEach((f) => f(active));

if (native) {
  AppRegistry.registerHeadlessTask(SESSION_WATCH_TASK, () => () =>
    new Promise<void>((resolve) => {
      if (!wanted) {
        resolve();
        native.finish();
        return;
      }
      finishTask = () => {
        resolve();
        native.finish();
      };
      announce(true);
    }));
}

export function sessionWatchSupported(): boolean {
  return native !== null;
}

/** Hizmet GERÇEKTEN çalışmaya başlayınca `true`, bitince `false` (başlatma isteğinin kabulü yetmez). Dönen işlev dinlemeyi bırakır. */
export function onSessionWatchChange(listener: (active: boolean) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Başlatmayı ister; Android kabul etmezse (uygulama arkada) `false`. */
export async function startSessionWatch(texts: SessionWatchTexts): Promise<boolean> {
  if (!native) return false;
  wanted = true;
  try {
    return await native.start(texts.title, texts.text, texts.channelName);
  } catch {
    return false;
  }
}

export function stopSessionWatch(): void {
  wanted = false;
  if (finishTask === null) return;
  finishTask();
  finishTask = null;
  announce(false);
}
