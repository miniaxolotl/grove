import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const reviewedGalleries = fileURLToPath(
  new URL("../../../../documentation/design/screenshots/", import.meta.url),
);

/** Explicit captures may be reviewed outside source before replacing a gallery. */
export function galleryDirectory(
  topic: string,
  root = process.env.GROVE_TEST_GALLERY_DIR,
) {
  return resolve(root || reviewedGalleries, topic);
}
