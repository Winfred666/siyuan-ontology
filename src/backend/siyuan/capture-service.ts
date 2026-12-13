import type * as kernel from "siyuan/kernel";
import { createPluginBackend } from "./backend";
import { createKernelRequest } from "./api";
import { PrefabBundleMethod, PrefabBundlePath } from "../../contracts/prefab-bundle";
import { prefabSlot } from "./prefabs";
import { CommandConfiguration } from "./command-config";
import { createAgentCapabilities } from "./host_capa/capabilities";
import type {
    CaptureBroadcast,
    CaptureRecord,
    CaptureResult,
    CaptureServiceConfig,
    CaptureServiceSnapshot,
} from "../../contracts/capture";

import { parseCaptureConfig, parseCaptureRequest, formatCaptureMarkdown } from "../../backend_core/capture";

interface AppendBlockResult { doOperations?: Array<{ id?: string }> }

const CONFIG_FILE = "capture-service/config.json";
const HISTORY_FILE = "capture-service/history.json";
const MAX_HISTORY_LENGTH = 20;

export class CaptureService {
    private readonly startedAt = new Date().toISOString();
    private config: CaptureServiceConfig = { notebookId: "", notebookName: "" };
    private recentCaptures: CaptureRecord[] = [];
    private stopped = false;
    private readonly boundMethods: string[] = [];

    private readonly prefabs;
    private readonly commands: CommandConfiguration;
    private readonly capabilities: ReturnType<typeof createAgentCapabilities>;

    constructor(private readonly api: kernel.ISiyuan) {
        this.prefabs = prefabSlot(api);
        this.commands = new CommandConfiguration(api);
        this.capabilities = createAgentCapabilities(api);
    }

    async start(): Promise<void> {
        this.stopped = false;
        await this.prefabs.load();
        await this.commands.load();
        this.config = await this.readJson(CONFIG_FILE, this.config);
        this.recentCaptures = await this.readJson(HISTORY_FILE, []);
        if (this.stopped) return;

        try {
            const methods = {
                ...createPluginBackend(this.api),
                "capture-status": () => this.snapshot(),
                "capture-config": (input: unknown) => this.updateConfig(input),
                capture: (input: unknown) => this.capture(input),
            };
            for (const [name, handler] of Object.entries(methods)) {
                await this.api.rpc.bind(name, handler);
                this.boundMethods.push(name);
                if (this.stopped) {
                    await this.stop();
                    return;
                }
            }
            await this.capabilities.start();
            if (this.stopped) { await this.stop(); return; }
            this.api.server.private.http.handler = (request) => this.handleHttpRequest(request);
        } catch (error) {
            await this.stop();
            throw error;
        }
    }

    async stop(): Promise<void> {
        this.stopped = true;
        this.api.server.private.http.handler = null;
        await this.capabilities.stop();
        await Promise.all(this.boundMethods.map((name) => this.api.rpc.unbind(name)));
        this.boundMethods.length = 0;
    }

    private async handleHttpRequest(request: kernel.IServerRequest): Promise<kernel.IHttpResponse> {
        const { method } = request.request;
        const { path } = request.context;

        try {
            if (path === PrefabBundlePath.value) {
                const verb = PrefabBundleMethod.parse(method);
                if (verb === "GET") {
                    const bundle = this.prefabs.snapshot();
                    return bundle ? jsonResponse(200, bundle) : jsonResponse(404, { error: "No prefab bundle" });
                }
                if (verb === "PUT") await this.prefabs.put(await readJsonBody(request));
                else await this.prefabs.delete();
                return { statusCode: 204 };
            }
            if (path === "/agent/capabilities" && method === "GET") return jsonResponse(200, this.capabilities.contract());
            if (path === "/command/config" && method === "GET") {
                return jsonResponse(200, this.commands.snapshot());
            }
            if (path === "/command/config" && method === "PUT") {
                return jsonResponse(200, await this.commands.update(await readJsonBody(request)));
            }
            if (method === "GET" && path === "/status") {
                return jsonResponse(200, this.snapshot());
            }
            if (method === "GET" && path === "/capture") {
                return jsonResponse(200, this.snapshot());
            }
            if (method === "PUT" && path === "/capture/config") {
                return jsonResponse(200, await this.updateConfig(await readJsonBody(request)));
            }
            if (method === "POST" && path === "/capture") {
                return jsonResponse(200, await this.capture(await readJsonBody(request)));
            }
            return jsonResponse(404, { error: "Capture service route not found" });
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            await this.api.logger.warn("Capture service request rejected", { method, path, message });
            return jsonResponse(400, { error: message });
        }
    }

    private snapshot(): CaptureServiceSnapshot {
        return {
            status: "running",
            pluginName: this.api.plugin.name,
            platform: this.api.plugin.platform,
            startedAt: this.startedAt,
            config: this.config,
            recentCaptures: this.recentCaptures,
        };
    }

    private async updateConfig(input: unknown): Promise<CaptureServiceConfig> {
        this.config = parseCaptureConfig(input);
        await this.api.storage.put(CONFIG_FILE, JSON.stringify(this.config, null, 2));
        return this.config;
    }

    private async capture(input: unknown): Promise<CaptureResult> {
        const request = parseCaptureRequest(input);
        const capturedAt = new Date().toISOString();
        const result: CaptureResult = {
            mode: request.commit ? "committed" : "preview",
            markdown: formatCaptureMarkdown(request),
            capturedAt,
            source: request.source || "External capture",
            title: request.title || "",
        };

        if (request.commit) {
            if (!this.config.notebookId) {
                throw new Error("Configure a target notebook before writing");
            }

            const dailyNote = await createKernelRequest(this.api)<{ id: string }>("/api/filetree/createDailyNote", {
                notebook: this.config.notebookId,
            });
            const appended = await createKernelRequest(this.api)<AppendBlockResult[]>("/api/block/appendBlock", {
                dataType: "markdown",
                data: result.markdown,
                parentID: dailyNote.id,
            });
            const blockId = appended[0]?.doOperations?.[0]?.id || "";

            result.documentId = dailyNote.id;
            result.blockId = blockId;
            await this.recordCapture(result);
        }

        const event: CaptureBroadcast = { openUi: request.openUi === true, result };
        await this.api.rpc.broadcast("capture-received", [event]);
        return result;
    }

    private async recordCapture(result: CaptureResult): Promise<void> {
        const record: CaptureRecord = {
            id: result.blockId || `${Date.now()}`,
            capturedAt: result.capturedAt,
            source: result.source,
            title: result.title,
            markdown: result.markdown,
            notebookId: this.config.notebookId,
            documentId: result.documentId || "",
            blockId: result.blockId || "",
        };

        this.recentCaptures = [record, ...this.recentCaptures].slice(0, MAX_HISTORY_LENGTH);
        await this.api.storage.put(HISTORY_FILE, JSON.stringify(this.recentCaptures, null, 2));
    }

    private async readJson<T>(path: string, fallback: T): Promise<T> {
        try {
            const data = await this.api.storage.get(path);
            return await data.json() as T;
        } catch {
            return fallback;
        }
    }
}

async function readJsonBody(request: kernel.IServerRequest): Promise<unknown> {
    const data = request.request.body.data;
    if (!data) {
        throw new Error("A JSON request body is required");
    }
    return data.json();
}

function jsonResponse(statusCode: number, data: unknown): kernel.IHttpResponse {
    return {
        statusCode,
        body: {
            data: {
                type: "JSON",
                data,
            },
        },
    };
}

