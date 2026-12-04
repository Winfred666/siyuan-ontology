import type { Plugin } from "siyuan";
import type { VaultLintConfig } from "../../contracts/vault-lint";
import { defaultVaultLintConfig } from "../../front/fgeneral/vault-lint";

const KEY = "vault_lint";

export function createVaultLintSettings(plugin: Pick<Plugin, "loadData" | "saveData">) {
    let config = defaultVaultLintConfig();
    const listeners = new Set<() => void>();
    const loaded = plugin.loadData(KEY).then((value: unknown) => {
        if (value && typeof value === "object" && "enabled" in value && typeof value.enabled === "boolean" &&
            "script" in value && typeof value.script === "string") config = { enabled: value.enabled, script: value.script };
    });
    let pending = loaded;
    const update = (next: VaultLintConfig) => {
        const operation = pending.then(async () => {
            const result: unknown = await plugin.saveData(KEY, next);
            if (result && typeof result === "object" && "code" in result && result.code !== 0) {
                throw new Error("Could not save vault lint settings.");
            }
            config = { ...next };
            for (const listener of listeners) listener();
        });
        pending = operation.catch(() => {});
        return operation;
    };
    return { loaded, read: () => ({ ...config }), update, reset: () => update(defaultVaultLintConfig()),
        subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
        dispose() { listeners.clear(); },
    };
}
