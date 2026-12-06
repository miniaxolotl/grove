"use client";
import { ChevronDown, HardDrive } from "lucide-react";
import type { FileStorage } from "@lib/shared/files";

export function fileBytes(value: number) {
  if (value < 1024) return `${value} B`;
  const unit = value < 1024 ** 2 ? 1 : value < 1024 ** 3 ? 2 : 3;
  return `${(value / 1024 ** unit).toLocaleString("en", { maximumFractionDigits: 1 })} ${["B", "KiB", "MiB", "GiB"][unit]}`;
}
export function FilesStorageSummary({ usage }: { usage: FileStorage }) {
  return (
    <details className="files-storage">
      <summary>
        <HardDrive size={18} aria-hidden="true" />
        <span>
          <strong>Account storage</strong>
          <span>
            {usage.fileCount} accessible{" "}
            {usage.fileCount === 1 ? "upload" : "uploads"}
            {usage.stagingBytes
              ? ` · ${fileBytes(usage.stagingBytes)} temporary`
              : ""}
          </span>
        </span>
        <span className="files-storage-value">
          {fileBytes(usage.budgetBytes)}{" "}
          <span>of {fileBytes(usage.byteLimit)}</span>
        </span>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <div className="files-storage-detail">
        <dl>
          <div>
            <dt>Retained storage</dt>
            <dd>
              {fileBytes(usage.budgetBytes)}{" "}
              <span>of {fileBytes(usage.byteLimit)}</span>
            </dd>
          </div>
          <div>
            <dt>Temporary uploads</dt>
            <dd>
              {fileBytes(usage.stagingBytes)}{" "}
              <span>of {fileBytes(usage.stagingLimit)}</span>
            </dd>
          </div>
          <div>
            <dt>Available originals</dt>
            <dd>
              {fileBytes(usage.visibleBytes)} <span>available to download</span>
            </dd>
          </div>
        </dl>
        <meter
          aria-label="Retained storage"
          value={usage.budgetBytes}
          max={usage.byteLimit}
        />
        <p>
          <strong>
            Removing a file or deleting a note doesn’t free retained storage.
          </strong>{" "}
          Usage can include files no longer listed and repeated upload attempts.
        </p>
        <p>
          {usage.attempts.toLocaleString()} of{" "}
          {usage.attemptLimit.toLocaleString()} upload attempts used.
        </p>
        <p>
          Unsaved document uploads expire after 24 hours. Temporary space is
          freed after cleanup.
        </p>
      </div>
    </details>
  );
}
