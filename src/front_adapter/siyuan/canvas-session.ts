import type { CanvasSession, CanvasSessionState } from "../../contracts/canvas-session";
import { CanvasFileMissing, type CanvasStore } from "../../contracts/canvas-store";
import type { CanvasDocument } from "../../contracts/document";

export function createCanvasSession(store: CanvasStore,
    askDiscard = () => Promise.resolve(window.confirm("Discard unsaved canvas changes?")),
): CanvasSession & { dispose(): void } {
    let state: Readonly<CanvasSessionState> = { path: "", document: null, dirty: false, busy: false, error: "" };
    let disposed = false;
    let edits = 0;
    const listeners = new Set<() => void>();
    const update = (patch: Partial<CanvasSessionState>) => {
        if (disposed) return;
        state = { ...state, ...patch };
        listeners.forEach(listener => listener());
    };
    const confirmDiscard = () => disposed ? Promise.resolve(false) : state.dirty ? askDiscard() : Promise.resolve(true);
    async function load(path: string, create: boolean) {
        if (disposed || state.busy) return;
        update({ busy: true, error: "" });
        try {
            if (!await confirmDiscard() || disposed) return;
            path = path.trim();
            if (!state.document) update({ path });
            let document: CanvasDocument;
            let created = false;
            try { document = await store.readCanvas(path); }
            catch (error) {
                if (!create || !(error instanceof CanvasFileMissing)) throw error;
                document = { nodes: [], edges: [] };
                created = true;
            }
            update({ path, document, dirty: created });
        } catch (error) { update({ error: error instanceof Error ? error.message : String(error) }); }
        finally { update({ busy: false }); }
    }
    return {
        getSnapshot: () => state,
        subscribe(listener) {
            if (!disposed) listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        open: path => load(path, false),
        newDocument: path => load(path, true),
        async save(document) {
            if (disposed || state.busy || !state.document) return;
            const revision = edits;
            update({ busy: true, error: "" });
            try {
                await store.writeCanvas(state.path, document);
                update({ dirty: edits !== revision });
            } catch (error) { update({ error: error instanceof Error ? error.message : String(error) }); }
            finally { update({ busy: false }); }
        },
        markDirty() {
            edits++;
            if (!state.dirty) update({ dirty: true });
        },
        confirmDiscard,
        dispose() { disposed = true; listeners.clear(); },
    };
}
