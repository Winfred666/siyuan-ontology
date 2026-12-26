import { useSyncExternalStore, type ReactNode } from "react";
import { ViewError } from "./view-error";

export function createLoader<T>(load: () => Promise<T>) {
    let pending: Promise<T> | undefined;
    let result: { value: T } | { failed: true } | undefined;
    const views = new Set<() => void>();
    function publish(next: typeof result) {
        result = next;
        for (const update of views) update();
    }
    function reset() {
        pending = undefined;
        publish({ failed: true });
    }
    function get() {
        if (pending) return pending;
        if (result) publish(undefined);
        return pending = load().then(value => {
            publish({ value });
            return value;
        }, reason => {
            reset();
            throw reason;
        });
    }
    function subscribe(update: () => void) {
        views.add(update);
        void get().catch(() => {});
        return () => views.delete(update);
    }
    return { get, reset, subscribe, snapshot: () => result };
}

export type Resource<T> = ReturnType<typeof createLoader<T>>;

export function Loader<T>({ name, resource, children }: {
    name: string; resource: Resource<T>; children: (value: T) => ReactNode;
}) {
    const result = useSyncExternalStore(resource.subscribe, resource.snapshot);
    if (!result) return <div role="status">Loading {name}…</div>;
    if ("failed" in result) return <ViewError error={`Could not load ${name}. Reopen to try again.`} />;
    return children(result.value);
}
