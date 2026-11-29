import assert from "node:assert/strict";
import { test } from "node:test";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { galleryDirectory } from "../fixtures/gallery";

test("explicit gallery destinations are topic-scoped and default to reviewed source paths", () => {
  const reviewRoot = resolve("capture-review");
  assert.equal(
    galleryDirectory("ask-documents", reviewRoot),
    resolve(reviewRoot, "ask-documents"),
  );
  assert.equal(
    galleryDirectory("structured-documents", ""),
    fileURLToPath(
      new URL(
        "../../../../documentation/design/screenshots/structured-documents",
        import.meta.url,
      ),
    ),
  );
  assert.equal(
    galleryDirectory("ask-documents", "capture-review"),
    resolve("capture-review", "ask-documents"),
  );
});
