import type { ReactNode } from "react";
import { Dialog } from "../dialog";

/** Auxiliary note controls share native modal focus, dismissal and viewport fitting. */
export function InspectorDialog({
  title,
  close,
  children,
  onDismissed,
  header,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  onDismissed?: () => void;
  header?: ReactNode;
}) {
  return (
    <Dialog
      title={title}
      close={close}
      variant="inspector"
      onDismissed={onDismissed}
      header={header}
    >
      <div className="inspector-body">{children}</div>
    </Dialog>
  );
}
