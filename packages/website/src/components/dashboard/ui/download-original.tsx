import { Download } from "lucide-react";

export function DownloadOriginal({
  href,
  filename,
}: {
  href: string;
  filename: string;
}) {
  const label = `Download original: ${filename}`;
  return (
    <a
      className="app-icon"
      href={href}
      download
      aria-label={label}
      title={label}
    >
      <Download size={16} aria-hidden="true" />
    </a>
  );
}
