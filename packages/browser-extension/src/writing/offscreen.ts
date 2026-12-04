import { checkInWorker } from "./harper.ts";
import { nativeBrowser as host } from "../webextension.ts";
import { writingHostIdentity, isCurrentWritingHost } from "./local-protocol.ts";
import { writingSettingsSchema } from "./core.ts";

navigator.serviceWorker.addEventListener("message", (event) => {
  const port = event.ports[0];
  if (
    !port ||
    !(event.source instanceof ServiceWorker) ||
    event.source.scriptURL !== host.runtime.getURL("background.js")
  )
    return;
  if (!isCurrentWritingHost(event.data)) {
    port.postMessage(null);
    port.close();
    return;
  }
  if (event.data.type === "hello") {
    port.postMessage(writingHostIdentity);
    port.close();
    return;
  }
  const settings = writingSettingsSchema.safeParse(event.data.settings);
  if (
    event.data.type !== "check" ||
    !settings.success ||
    event.data.locale !== settings.data.locale ||
    typeof event.data.text !== "string" ||
    event.data.text.length > 6001
  ) {
    port.postMessage(null);
    port.close();
    return;
  }
  void checkInWorker(event.data.text, settings.data)
    .then(
      (result) =>
        port.postMessage({
          ...writingHostIdentity,
          locale: settings.data.locale,
          result,
        }),
      () => port.postMessage(null),
    )
    .finally(() => port.close());
});
