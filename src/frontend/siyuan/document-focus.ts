import type { Tab } from "siyuan";

export function createDocumentFocus(initialId?: string) {
    const listeners = new Set<(id: string) => void>();
    let current = initialId;
    return {
        activate(id: string) {
            if (id === current) return;
            current = id;
            for (const listener of listeners) listener(id);
        },
        subscribe(listener: (id: string) => void) {
            listeners.add(listener);
            if (current) listener(current);
            return () => { listeners.delete(listener); };
        },
        dispose() { listeners.clear(); current = undefined; },
    };
}

export function observeDocumentTab(tab: Pick<Tab, "headElement">, activate: () => void) {
    const notify = () => {
        if (tab.headElement.classList.contains("item--focus")) activate();
    };
    const observer = new MutationObserver(notify);
    observer.observe(tab.headElement, { attributes: true, attributeFilter: ["class", "data-activetime"] });
    notify();
    return () => observer.disconnect();
}
