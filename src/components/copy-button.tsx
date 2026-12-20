"use client";

export function CopyButton({ value, label }: { value: string; label: string }) {
  return (
    <button
      className="btn btn-secondary"
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(value);
      }}
    >
      {label}
    </button>
  );
}
