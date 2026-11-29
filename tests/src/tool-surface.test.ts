import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryTools } from "../../lib/shared/src/memory-tools.ts";

test("current MCP contract preserves the reviewed public tool surface", () => {
  // Deliberately independent of runtime registration: a removed public tool must
  // require a reviewed contract change, not silently update every expectation.
  const publicNames = [
    "apply_memory_patch",
    "archive_memory",
    "compare_memory_revisions",
    "create_notebook",
    "describe_note_media",
    "forget",
    "get_memory",
    "get_memory_document",
    "list_note_media",
    "memories",
    "memory_history",
    "move_memories",
    "notebook_lifecycle",
    "notebooks",
    "preview_memory_patch",
    "read_media_transcript",
    "recall",
    "remember",
    "restore_memory",
    "update_memory",
    "update_notebook",
  ];
  assert.deepEqual(Object.keys(memoryTools).sort(), publicNames);
});
