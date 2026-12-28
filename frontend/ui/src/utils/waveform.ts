// Author: mertaygn, cglrgrkn
/**
 * Ses dosyasının dalga çizgisi (tasarım s. 55): örnekler `bars` parçaya bölünür, her parçanın en yüksek değeri 0–1 arasına getirilir.
 * Yalnız sesi çözebilen ortamda (tarayıcı / masaüstü); çözülemezse null döner ve ekran dosyanın adını gösterir — uydurma dalga çizilmez.
 */
import { korunanFetch } from "@/services/duzHttpKapisi";

export interface Waveform { peaks: number[]; seconds: number }

export function peaksOf(samples: ArrayLike<number>, bars: number): number[] {
  const size = Math.max(1, Math.floor(samples.length / bars));
  const raw = Array.from({ length: Math.min(bars, samples.length) }, (_, b) => {
    let top = 0;
    for (let i = b * size; i < (b + 1) * size; i++) top = Math.max(top, Math.abs(samples[i]));
    return top;
  });
  const loudest = Math.max(0, ...raw);
  return loudest > 0 ? raw.map((v) => v / loudest) : raw;
}

export async function readWaveform(source: string | Blob, bars: number): Promise<Waveform | null> {
  const Context = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
  if (!Context) return null;
  const context = new Context();
  try {
    const audio = await context.decodeAudioData(await (typeof source === "string" ? await korunanFetch(source) : source).arrayBuffer());
    return { peaks: peaksOf(audio.getChannelData(0), bars), seconds: audio.duration };
  } catch {
    return null;
  } finally {
    void context.close();
  }
}
