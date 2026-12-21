'use client'

import { Globe } from "lucide-react"

/** A real hyperlink to an item, labelled with the site it goes to. */
export function ItemLink({ href, name }: { href: string; name: string }) {
    let url: URL | null = null;
    try {
        const parsed = new URL(href);
        if (parsed.protocol === "http:" || parsed.protocol === "https:") url = parsed;
    } catch { }

    // Show unusable links (possible on older orders) as text so they can still be read.
    if (!url) {
        return href ? <span className="max-w-48 truncate text-sm text-zinc-300" title={href}>{href}</span> : null;
    }

    return (
        <a
            href={url.href}
            target="_blank"
            rel="noopener noreferrer"
            title={url.href}
            aria-label={`Open ${name} on ${url.hostname} (opens in a new tab)`}
            onClick={(event) => event.stopPropagation()}
            className="flex max-w-48 items-center gap-1 text-sm text-zinc-100 underline underline-offset-2 hover:text-zinc-300"
        >
            <Globe className="size-4 shrink-0" />
            <span className="truncate">{url.hostname.replace(/^www\./, "")}</span>
        </a>
    );
}
