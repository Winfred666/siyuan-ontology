import type { VaultLintConfig, VaultLintResult } from "../../contracts/vault-lint";

export interface LintDocument {
    id: string;
    body: string;
    nodeType?: string;
    links: string[];
}

export const DEFAULT_VAULT_LINT_SCRIPT = String.raw`const advice = "Distill custom entities/protocols. Delete mainstream documentation, leaving a neat link. Split entangled entities into atomic linked notes.";
if (["a2ui", "skill"].includes(doc.nodeType)) return { status: "ok" };
let fence = null;
const lines = [];
for (const line of doc.body.split(/\r?\n/)) {
    const marker = line.match(/^\s*(?:>\s*)*(?:[-+*]\s+|\d+[.)]\s+)?(\x60{3,}|~{3,})(.*)$/);
    if (fence) {
        if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = null;
        continue;
    }
    if (marker && (marker[1][0] !== "\x60" || !marker[2].includes("\x60"))) { fence = marker[1]; continue; }
    lines.push(line);
}
if (lines.length > 50 || lines.some(line => [...line].length > 120)) {
    return { status: "reject", message: "Keep body prose within 50 lines and 120 characters per line. " + advice };
}
if (doc.links.length === 0) return { status: "warn", message: "This note has no links. " + advice };
return { status: "ok" };`;

export function defaultVaultLintConfig(): VaultLintConfig {
    return { enabled: true, script: DEFAULT_VAULT_LINT_SCRIPT };
}

export function evaluateVaultLint(config: VaultLintConfig, doc: LintDocument): VaultLintResult {
    if (!config.enabled) return { status: "ok" };
    try {
        const run = new Function("doc", config.script) as (doc: LintDocument) => unknown;
        const result = run(doc);
        if (!result || typeof result !== "object" || !("status" in result) ||
            !["ok", "warn", "reject"].includes(String(result.status)) ||
            ("message" in result && result.message !== undefined && typeof result.message !== "string")) {
            throw new Error('Return { status: "ok" | "warn" | "reject", message?: string }.');
        }
        return result as VaultLintResult;
    } catch (error) {
        return { status: "reject", message: `Lint script error: ${error instanceof Error ? error.message : String(error)}` };
    }
}
