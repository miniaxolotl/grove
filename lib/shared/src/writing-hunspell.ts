// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- Ambient module declarations must enter consumers' narrower type graphs without a runtime import.
/// <reference path="./writing-hunspell-runtime.d.ts" />
// The package's browser map selects its equivalent browser-native build. Do not
// import the wrapper: its ESM callable namespace imports are not browser-safe.
import initialize from "hunspell-asm/dist/cjs/lib/node/hunspell.js";

export interface NativeSpeller {
  spell(word: string): boolean;
  suggest(word: string): string[];
  dispose(): void;
}
type Native = {
  FS: {
    writeFile(path: string, data: Uint8Array): void;
    unlink(path: string): void;
  };
  cwrap(
    name: string,
    result: "number" | null,
    args: string[],
  ): (...args: (string | number)[]) => number;
  _malloc(size: number): number;
  _free(pointer: number): void;
  getValue(pointer: number, type: string): number;
  UTF8ToString(pointer: number): string;
};

export async function loadNativeSpelling() {
  let runtime: Native;
  await new Promise<void>((resolve, reject) => {
    runtime = initialize({
      onRuntimeInitialized: resolve,
      onAbort: () => reject(new Error("Local writing checks are unavailable.")),
      print() {},
      printErr() {},
    }) as Native;
  });
  const native = runtime!;
  const create = native.cwrap("Hunspell_create", "number", [
    "string",
    "string",
  ]);
  const destroy = native.cwrap("Hunspell_destroy", null, ["number"]);
  const spell = native.cwrap("Hunspell_spell", "number", ["number", "string"]);
  const suggest = native.cwrap("Hunspell_suggest", "number", [
    "number",
    "number",
    "string",
  ]);
  const freeList = native.cwrap("Hunspell_free_list", null, [
    "number",
    "number",
    "number",
  ]);
  let sequence = 0;
  return {
    mountBuffer(bytes: Uint8Array) {
      const path = `/grove-dictionary-${++sequence}`;
      native.FS.writeFile(path, bytes);
      return path;
    },
    unmount(path: string) {
      native.FS.unlink(path);
    },
    create(aff: string, dic: string): NativeSpeller {
      const handle = create(aff, dic);
      if (!handle) throw new Error("Local writing checks are unavailable.");
      let closed = false;
      return {
        spell(word) {
          if (closed) throw new Error("Local writing checks are unavailable.");
          return Boolean(spell(handle, word));
        },
        suggest(word) {
          if (closed) throw new Error("Local writing checks are unavailable.");
          const list = native._malloc(4);
          if (!list) throw new Error("Local writing checks are unavailable.");
          let count = 0;
          try {
            count = suggest(handle, list, word);
            const pointer = native.getValue(list, "*");
            const values: string[] = [];
            for (let index = 0; index < Math.min(count, 32); index++)
              values.push(
                native.UTF8ToString(native.getValue(pointer + index * 4, "*")),
              );
            return values;
          } finally {
            if (count > 0) freeList(handle, list, count);
            native._free(list);
          }
        },
        dispose() {
          if (!closed) {
            closed = true;
            destroy(handle);
          }
        },
      };
    },
  };
}
