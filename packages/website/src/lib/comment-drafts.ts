import type { CommentMutation } from "@lib/shared/note-comments";

/** Owned by one signed-in workspace, never checkpointed or broadcast. */
export class CommentDrafts {
  private notes = new Map<
    string,
    Map<string, { text: string; pending?: CommentMutation }>
  >();
  get(note: string, key: string) {
    return this.notes.get(note)?.get(key);
  }
  get noteIds() {
    return this.notes.keys();
  }
  set(
    note: string,
    key: string,
    text: string,
    pending = this.get(note, key)?.pending,
  ) {
    let entries = this.notes.get(note);
    if (!entries) this.notes.set(note, (entries = new Map()));
    if (text || pending) entries.set(key, { text, pending });
    else entries.delete(key);
    if (!entries.size) this.notes.delete(note);
  }
  settle(
    note: string,
    key: string,
    operation: CommentMutation,
    success: boolean,
  ) {
    const entry = this.get(note, key);
    if (entry?.pending?.operationId !== operation.operationId) return;
    const unchanged = "body" in operation && operation.body === entry.text;
    this.notes.get(note)?.delete(key);
    this.set(note, key, success && unchanged ? "" : entry.text);
  }
  forget(note?: string) {
    if (note) this.notes.delete(note);
    else this.notes.clear();
  }
}
