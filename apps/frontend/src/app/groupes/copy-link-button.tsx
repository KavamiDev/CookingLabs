"use client";
// An activation link the admin sends by hand (when the e-mail could not be sent):
// shown in a read-only field, with a button that copies it

import { useState } from "react";
import { Button } from "@/components/ui/button";

export function CopyLinkButton({ link, label }: { link: string; label: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      // The clipboard only works on https (or localhost): fine on vercel.app
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // Clipboard refused: the admin can still select the link in the field
      setCopied(false);
    }
  }

  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <input
        readOnly
        aria-label={label}
        value={link}
        className="min-w-0 flex-1 rounded-lg border px-3 py-2 font-mono text-xs"
        // A click selects the whole link, to copy it by hand
        onFocus={(event) => event.target.select()}
      />
      <Button type="button" variant="outline" size="sm" onClick={copy}>
        {copied ? "Lien copié ✓" : "Copier le lien"}
      </Button>
    </div>
  );
}
