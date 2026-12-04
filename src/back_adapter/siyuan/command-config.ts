import type { ISiyuan } from "siyuan/kernel";

interface CommandConfig {
    endpoint: string;
    runtime: string;
    cwd: string;
}

const CONFIG_FILE = "command-runtime/config.json";

export class CommandConfiguration {
    private config: CommandConfig = { endpoint: "", runtime: "", cwd: "" };

    constructor(private readonly api: ISiyuan) {}

    async load(): Promise<void> {
        try {
            this.config = parseConfig(await (await this.api.storage.get(CONFIG_FILE)).json());
        } catch {
            this.config = { endpoint: "", runtime: "", cwd: "" };
        }
    }

    snapshot(): CommandConfig {
        return { ...this.config };
    }

    async update(input: unknown): Promise<CommandConfig> {
        const config = parseConfig(input);
        await this.api.storage.put(CONFIG_FILE, JSON.stringify(config));
        this.config = config;
        return this.snapshot();
    }
}

function parseConfig(input: unknown): CommandConfig {
    if (typeof input !== "object" || input === null || Array.isArray(input)) {
        throw new Error("Expected endpoint and optional runtime/absolute cwd");
    }
    const { endpoint, runtime = "", cwd = "" } = input as Record<string, unknown>;
    if (typeof endpoint !== "string" || typeof runtime !== "string"
        || typeof cwd !== "string" || (cwd !== "" && !cwd.startsWith("/")) || cwd.includes("\0")) {
        throw new Error("Expected endpoint and optional runtime/absolute cwd");
    }
    const url = new URL(endpoint);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.pathname !== "/exec") {
        throw new Error("Expected an HTTP /exec endpoint");
    }
    return { endpoint: url.href, runtime, cwd };
}
