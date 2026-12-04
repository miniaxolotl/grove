import { nativeBrowser as host, extensionConfig } from "../webextension.ts";
import { checkInWorker } from "./harper.ts";
import type { WritingResult, WritingSettings } from "./core.ts";
import {
  compatibleWritingHost,
  writingHostIdentity,
  isCurrentWritingHost,
  acceptLocalWritingReply,
} from "./local-protocol.ts";

// The Chromium MV3 service worker cannot create a Worker. Address only the
// private offscreen document, never broadcast a draft to other extension pages.
type DocumentClient = {
  url: string;
  postMessage(message: unknown, ports: MessagePort[]): void;
};
declare const clients: {
  matchAll(options: {
    type: "window";
    includeUncontrolled: true;
  }): Promise<DocumentClient[]>;
};
let opening: Promise<DocumentClient> | undefined;
async function probe(document: DocumentClient) {
  const { port1, port2 } = new MessageChannel();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), 1000);
      port1.onmessage = (event) => resolve(isCurrentWritingHost(event.data));
      port1.onmessageerror = () => resolve(false);
      document.postMessage({ ...writingHostIdentity, type: "hello" }, [port2]);
    });
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    port1.close();
    port2.close();
  }
}
async function workerHost() {
  const url = host.runtime.getURL("offscreen.html");
  const find = async () =>
    (
      await clients.matchAll({ type: "window", includeUncontrolled: true })
    ).find((client) => client.url === url);
  return compatibleWritingHost({
    find,
    probe,
    close: host.offscreen?.closeDocument?.bind(host.offscreen),
    create: () =>
      host.offscreen!.createDocument({
        url,
        reasons: ["WORKERS"],
        justification:
          "Run the bundled offline grammar worker outside the editor.",
      }),
  });
}

export async function checkLocally(
  text: string,
  settings: WritingSettings,
): Promise<WritingResult> {
  if (extensionConfig.target === "firefox")
    return checkInWorker(text, settings);
  const document = await (opening ??= workerHost().finally(() => {
    opening = undefined;
  }));
  const { port1, port2 } = new MessageChannel();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<WritingResult>((resolve, reject) => {
      const fail = () =>
        reject(new Error("Local writing checks are unavailable."));
      timer = setTimeout(fail, 20000);
      port1.onmessage = (event) => {
        try {
          resolve(acceptLocalWritingReply(event.data, settings));
        } catch {
          fail();
        }
      };
      port1.onmessageerror = fail;
      document.postMessage(
        {
          ...writingHostIdentity,
          type: "check",
          locale: settings.locale,
          text: text.slice(0, 6001),
          settings,
        },
        [port2],
      );
    });
  } finally {
    clearTimeout(timer);
    port1.close();
    port2.close();
  }
}
