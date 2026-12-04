import { createContext, useContext, useState, type ReactNode } from "react";

type Search = { query: string; activeId?: string };
export const CanvasSearchContext = createContext<{ search: Search; setSearch: (search: Search) => void }>({
    search: { query: "" }, setSearch: () => {},
});

export function CanvasSearchProvider({ children }: { children: ReactNode }) {
    const [search, setSearch] = useState<Search>({ query: "" });
    return <CanvasSearchContext.Provider value={{ search, setSearch }}>{children}</CanvasSearchContext.Provider>;
}

export function useCanvasSearch() { return useContext(CanvasSearchContext); }

function SearchText({ text, term, active }: { text: string; term: string; active: boolean }) {
    const lower = text.toLowerCase();
    let start = Math.max(0, lower.indexOf(term));
    const parts: ReactNode[] = start ? ["…"] : [];
    for (let index = lower.indexOf(term); index !== -1; index = lower.indexOf(term, start)) {
        parts.push(text.slice(start, index), <mark className={`okf-canvas-search-text${active ? " active" : ""}`} key={index}>
            {text.slice(index, index + term.length)}
        </mark>);
        start = index + term.length;
    }
    parts.push(text.slice(start));
    return <>{parts}</>;
}

export function NodeSearchTitle({ id, label, compact }: { id: string; label: string; compact: boolean }) {
    const { search } = useCanvasSearch();
    const term = search.query.trim().toLowerCase();
    const matches = term ? [...new Set([label, id])].filter(text => text.toLowerCase().includes(term)) : [];
    if (compact && !matches.length) return null;
    return <strong title={matches.length ? matches.join(" · ") : label} className={compact ? "okf-search-icon-title" : undefined}>
        {matches.length ? matches.map((text, index) => <span key={text}>{index > 0 && " · "}
            <SearchText text={text} term={term} active={search.activeId === id} />
        </span>) : label}
    </strong>;
}
