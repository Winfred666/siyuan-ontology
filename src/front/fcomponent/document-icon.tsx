import type { ReactNode } from "react";

const monitor = <><rect x="2" y="3" width="20" height="14" rx="2" /><path d="M8 21h8m-4-4v4" /></>;
const book = <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z" /><path d="m8 13 3-7 3 7m-5-2h4" /></>;
const noteIcons: Readonly<Record<string, ReactNode>> = {
    hardware: monitor,
    runtime: monitor,
    ontology: book,
    skill: book,
    resource: <><rect x="2" y="3" width="20" height="18" rx="2" /><path d="M2 9h20M6 6h.01M10 6h.01" /></>,
    work: <><rect x="8" y="2" width="8" height="4" rx="1" /><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2m0 7h8m-8 4h8m-8 4h5" /></>,
};

export function DocumentIcon({ nodeType }: { nodeType?: string }) {
    const glyph = Object.prototype.hasOwnProperty.call(noteIcons, nodeType ?? "") ? noteIcons[nodeType!] : undefined;
    return <svg className="okf-document-icon" data-node-type={nodeType || "document"} aria-hidden="true"
        width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round">
        {glyph ?? <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Zm0 0v6h6M8 13h8m-8 4h6" /></>}
    </svg>;
}
