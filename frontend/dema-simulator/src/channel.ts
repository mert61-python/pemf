/**
 * Uygulama ile tek bağ. Sayfa yalıtılmış çerçevede (web) ya da WebView'da (telefon) koşar; uygulamanın deposuna, kimlik anahtarına ve
 * sunucuya erişemez. İlk iş `pemf.ikiz.hazir` der; web'de uygulama yalnız bu belgeye bir MessageChannel portu verir ve iki yön de o
 * porttan akar. Telefonda port yoktur: iletiler WebView köprüsünden gelir gider.
 *
 * Studio → uygulama: `pemf.studio.elmer`, `.dosya`, `.baglanti`, `.depo`, `.dokunus`, `.sayfa`, `.konum`. Cihaza komut taşıyan ileti YOKTUR.
 */
export type Message = { tur: string; [key: string]: unknown };
type Reply = { tamam: boolean; veri?: unknown; kod?: unknown; ileti?: unknown };
type NativeBridge = { postMessage(text: string): void };

export const REPLY_LIMIT_MS = 30_000;

export class AppError extends Error {
  readonly code: string;
  constructor(message: string, code = '') {
    super(message);
    this.code = code;
  }
}

export function createChannel(host: Window, timeoutText: () => string) {
  const native = (host as unknown as { ReactNativeWebView?: NativeBridge }).ReactNativeWebView;
  const listeners = new Map<string, ((message: Message) => void)[]>();
  const waiting = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
  const early: string[] = [];
  let port: MessagePort | null = null;
  let last = 0;

  const receive = (data: unknown): void => {
    let message: Message;
    try {
      message = JSON.parse(String(data)) as Message;
    } catch {
      return;
    }
    if (!message || typeof message.tur !== 'string') return;
    if (message.tur === 'pemf.studio.yanit') {
      const pending = waiting.get(Number(message.no)), reply = message as unknown as Reply;
      waiting.delete(Number(message.no));
      if (reply.tamam) pending?.resolve(reply.veri);
      else pending?.reject(new AppError(String(reply.ileti ?? ''), String(reply.kod ?? '')));
      return;
    }
    for (const listener of listeners.get(message.tur) ?? []) listener(message);
  };

  const fromHost = (event: Event): void => {
    const { data, source, ports } = event as MessageEvent;
    if (native) {
      receive(data);
      return;
    }
    // Web: üst pencereden yalnız kanal kabul edilir; veri iletileri yalnız porttan gelir.
    if (port || source !== host.parent || !ports?.[0] || !/"pemf\.ikiz\.kanal"/.test(String(data))) return;
    port = ports[0];
    port.onmessage = ({ data: text }) => receive(text);
    for (const text of early.splice(0)) port.postMessage(text);
    receive(data);
  };

  return {
    native: Boolean(native),
    on(type: string, listener: (message: Message) => void): void {
      listeners.set(type, [...(listeners.get(type) ?? []), listener]);
    },
    send(message: Message): void {
      const text = JSON.stringify(message);
      if (native) native.postMessage(text);
      else if (port) port.postMessage(text);
      else early.push(text);
    },
    request<T>(message: Message): Promise<T> {
      const no = ++last;
      return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => {
          waiting.delete(no);
          reject(new AppError(timeoutText(), 'sure'));
        }, REPLY_LIMIT_MS);
        const settle = <A>(done: (value: A) => void) => (value: A) => {
          clearTimeout(timer);
          done(value);
        };
        waiting.set(no, { resolve: settle(resolve as (value: unknown) => void), reject: settle(reject) });
        this.send({ ...message, no });
      });
    },
    connect(): void {
      // Android iletiyi `document`a, tarayıcı ve iOS `window`a verir.
      host.addEventListener('message', fromHost);
      if (native) host.document.addEventListener('message', fromHost);
      const hello = JSON.stringify({ tur: 'pemf.ikiz.hazir', surum: 2, yetenekler: ['sensor'] });
      if (native) native.postMessage(hello);
      else if (host.parent !== host) host.parent.postMessage(hello, '*');
    },
  };
}

export type Channel = ReturnType<typeof createChannel>;
