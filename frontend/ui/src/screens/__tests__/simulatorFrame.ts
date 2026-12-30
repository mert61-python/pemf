// Author: mertaygn, cglrgrkn
/**
 * Y812 — Simülasyon ekranının web testleri için sahte çerçeve ortamı: pencerenin ileti dinleyicileri, çizilen her `iframe`in penceresi ve
 * açılan her MessageChannel. Sayfanın uygulamaya söylediğini `fromFrame` / `fromPort`, uygulamanın sayfaya söylediğini `sent` verir.
 */
import type React from "react";
import { act, type render } from "@testing-library/react-native";

type Listener = (e: { data: unknown }) => void;
/** Gerçek port gibi: `start()` çağrılmadan dinleyiciye ileti vermez. */
export type FakePort = {
  postMessage: jest.Mock; close: jest.Mock; start: jest.Mock; listeners: Set<Listener>;
  addEventListener(type: "message", f: Listener): void; removeEventListener(type: "message", f: Listener): void;
};
export const fakePort = (): FakePort => {
  const listeners = new Set<Listener>();
  return {
    postMessage: jest.fn(), close: jest.fn(), start: jest.fn(), listeners,
    addEventListener: (_type, f) => void listeners.add(f), removeEventListener: (_type, f) => void listeners.delete(f),
  };
};
export type FakeFrame = { postMessage: jest.Mock };

export const READY = JSON.stringify({ tur: "pemf.ikiz.hazir", surum: 2, yetenekler: ["sensor"] });

export function simulatorFrame() {
  const g = globalThis as unknown as Record<"addEventListener" | "removeEventListener" | "MessageChannel", unknown>;
  const realChannel = g.MessageChannel;
  const frames: FakeFrame[] = [];
  const channels: { port1: FakePort; port2: object }[] = [];
  let listeners: ((e: unknown) => void)[] = [];
  g.addEventListener = jest.fn((type: string, f: (e: unknown) => void) => {
    if (type === "message") listeners.push(f);
  });
  g.removeEventListener = jest.fn((_type: string, f: (e: unknown) => void) => {
    listeners = listeners.filter((x) => x !== f);
  });
  g.MessageChannel = jest.fn(() => {
    const channel = { port1: fakePort(), port2: {} };
    channels.push(channel);
    return channel;
  });
  const last = () => frames[frames.length - 1];
  return {
    frames,
    channels,
    last,
    port: () => channels[channels.length - 1].port1,
    listenerCount: () => listeners.length,
    renderOptions: {
      createNodeMock: (el: { type: unknown }) => {
        if (el.type !== "iframe") return null;
        const frame: FakeFrame = { postMessage: jest.fn() };
        frames.push(frame);
        return { contentWindow: frame };
      },
    },
    frame: (u: ReturnType<typeof render>) => u.UNSAFE_getByType("iframe" as unknown as React.ComponentType),
    /** Çerçeve penceresinden gelen ileti; kaynak ve köken değiştirilerek yabancı iletiler de denenir. */
    fromFrame: (data: unknown, source: unknown = last(), origin = "null") =>
      act(async () => listeners[listeners.length - 1]({ source, origin, data })),
    /** El sıkışmadan sonra sayfanın porttan söylediği. */
    fromPort: (message: object) => act(async () => {
        const { start, listeners: receivers } = channels[channels.length - 1].port1;
        expect(start).toHaveBeenCalled();
        receivers.forEach((f) => f({ data: JSON.stringify(message) }));
      }),
    sent: (port: FakePort) => port.postMessage.mock.calls.map((c) => JSON.parse(c[0])),
    restore() {
      Reflect.deleteProperty(g, "addEventListener");
      Reflect.deleteProperty(g, "removeEventListener");
      g.MessageChannel = realChannel;
    },
  };
}
