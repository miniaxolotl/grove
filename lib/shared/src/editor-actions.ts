export enum EditorFormat {
  Bold = "bold",
  Italic = "italic",
  Code = "code",
}

export const editorFormatting = {
  [EditorFormat.Bold]: { marker: "**", startsGroup: true },
  [EditorFormat.Italic]: { marker: "_", startsGroup: false },
  [EditorFormat.Code]: { marker: "`", startsGroup: false },
} as const satisfies Record<
  EditorFormat,
  { marker: string; startsGroup: boolean }
>;
