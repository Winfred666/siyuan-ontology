let delayMs = 500;

export const getDebounceMs = () => delayMs;
export function setDebounceMs(value: number) {
    if (!Number.isFinite(value) || value < 0) throw new Error("Debounce delay must be a non-negative number.");
    delayMs = value;
}

export function debounce<Args extends unknown[]>(callback: (...args: Args) => void | Promise<void>) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let args: Args | undefined;
    let pending: Promise<void> | undefined;
    let resolve: () => void;
    let reject: (reason: unknown) => void;
    let running = Promise.resolve();
    const flush = () => {
        clearTimeout(timer);
        if (!args) return running;
        const next = args, done = resolve, fail = reject;
        args = undefined;
        pending = undefined;
        running = running.catch(() => {}).then(() => callback(...next));
        void running.then(done, fail);
        return running;
    };
    const schedule = (...next: Args) => {
        args = next;
        clearTimeout(timer);
        pending ??= new Promise<void>((yes, no) => { resolve = yes; reject = no; });
        timer = setTimeout(() => { void flush().catch(() => {}); }, delayMs);
        return pending;
    };
    return Object.assign(schedule, { flush });
}
