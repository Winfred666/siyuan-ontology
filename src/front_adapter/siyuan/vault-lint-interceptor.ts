import { evaluateVaultLint } from "../../front/fgeneral/vault-lint";
import { proposedLintDocument, type NativeRead } from "./vault-lint-document";
import type { createVaultLintSettings } from "./vault-lint-settings";

const ROUTES = new Set(["/api/block/insertBlock", "/api/block/prependBlock", "/api/block/appendBlock",
    "/api/block/updateBlock", "/api/attr/setBlockAttrs"]);

export function installVaultLintInterceptor(settings: ReturnType<typeof createVaultLintSettings>,
    notify: (message: string, error: boolean) => void) {
    const original = window.fetch;
    const warned = new Set<string>();
    let active = true;
    let pending = Promise.resolve();
    const read: NativeRead = async <T>(route: string, data: object): Promise<T> => {
        const response = await original.call(window, route, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
        });
        if (!response.ok) throw new Error(`Could not read proposed document (HTTP ${response.status}).`);
        const result = await response.json() as { code: number; msg?: string; data: T };
        if (result.code !== 0) throw new Error(result.msg || "Could not read proposed document.");
        return result.data;
    };
    const intercept: typeof fetch = (input, init) => {
        const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href);
        const method = init?.method ?? (input instanceof Request ? input.method : "GET");
        if (!active || url.origin !== location.origin || method.toUpperCase() !== "POST" || !ROUTES.has(url.pathname)) {
            return original.call(window, input, init);
        }
        const request = new Request(input instanceof Request ? input.clone() : url, init);
        const operation = pending.then(async () => {
            let message: string | undefined;
            try {
                await settings.loaded;
                if (!active || !settings.read().enabled) return original.call(window, input, init);
                const proposal = await request.json() as Parameters<typeof proposedLintDocument>[1];
                const doc = await proposedLintDocument(url.pathname, proposal, read);
                if (!active) return original.call(window, input, init);
                const result = evaluateVaultLint(settings.read(), doc);
                if (result.status === "ok") warned.delete(doc.id);
                if (result.status === "warn" && !warned.has(doc.id)) {
                    warned.add(doc.id);
                    notify(result.message || "Vault lint warning: this note needs attention.", false);
                }
                if (result.status === "reject") message = result.message || "Vault lint rejected the proposed document.";
            } catch (error) {
                message = `Vault lint rejected the write: ${error instanceof Error ? error.message : String(error)}`;
            }
            if (message) {
                notify(message, true);
                return new Response(JSON.stringify({ code: -1, msg: message, data: null }), {
                    status: 200, headers: { "Content-Type": "application/json" },
                });
            }
            return original.call(window, input, init);
        });
        pending = operation.then(() => {}, () => {});
        return operation;
    };
    window.fetch = intercept;
    return () => {
        active = false;
        if (window.fetch === intercept) window.fetch = original;
        warned.clear();
    };
}
