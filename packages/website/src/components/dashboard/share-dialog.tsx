"use client";

import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import type { ShareTarget } from "@lib/shared/sharing";
import { Dialog } from "./dialog";
import { deferredFeature } from "./deferred-feature";
import "./share-dialog.css";

const ShareSettings = deferredFeature(
  () => import("./share-settings"),
  "Opening sharing settings…",
);

export function ShareDialog({
  target,
  blocked = false,
  close,
}: {
  target: ShareTarget;
  blocked?: boolean;
  close: () => void;
}) {
  const [ancestors, setAncestors] = useState<ShareTarget[]>([]);
  const [busy, setBusy] = useState(false);
  const current = ancestors.at(-1) ?? target;
  return (
    <Dialog title={`Share ${current.kind}`} close={close} busy={busy}>
      <div className="share-settings" data-private>
        {!!ancestors.length && (
          <button
            className="text-button share-back"
            disabled={busy}
            onClick={() => setAncestors((items) => items.slice(0, -1))}
          >
            <ArrowLeft size={15} /> Back to{" "}
            {ancestors.at(-2)?.kind ?? target.kind}
          </button>
        )}
        <ShareSettings
          key={`${current.kind}:${current.id}`}
          target={current}
          blocked={blocked && !ancestors.length}
          close={close}
          onBusy={setBusy}
          openNotebook={(id) =>
            setAncestors((items) => [...items, { kind: "notebook", id }])
          }
        />
      </div>
    </Dialog>
  );
}
