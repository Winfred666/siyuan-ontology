import type { IHttpResponse, IServerRequest, ISiyuan } from "siyuan/kernel";
import { PrefabDevelopment, type PrefabSnapshot } from "../../backend_core/prefabs";
import { createPrefabCompiler, type PrefabTooling } from "./prefab-compiler";

const FILE = "prefab-development/accepted.json";

export function createPrefabService(api: ISiyuan, defaults: Record<string, string>, tooling: PrefabTooling) {
    const prefabs = new PrefabDevelopment(defaults, {
        async read() {
            const entries = await api.storage.list("");
            if (!entries.some(entry => entry.name === "prefab-development")) return null;
            const files = await api.storage.list("prefab-development");
            if (!files.some(entry => entry.name === "accepted.json")) return null;
            const snapshot = await (await api.storage.get(FILE)).json() as PrefabSnapshot;
            if (!snapshot || typeof snapshot.sources !== "object" || typeof snapshot.compiled !== "object") {
                throw new Error("Invalid accepted prefab snapshot.");
            }
            return snapshot;
        },
        write: snapshot => api.storage.put(FILE, JSON.stringify(snapshot)),
    }, createPrefabCompiler(tooling));
    return {
        load: () => prefabs.load(),
        async handle(request: IServerRequest): Promise<IHttpResponse> {
            const { path } = request.context;
            const { method } = request.request;
            try {
                if (path === "/prefabs" && method === "GET") return json(200, { files: prefabs.files() });
                const match = /^\/prefabs\/(source|compiled)\/([^/]+)$/.exec(path);
                if (!match) return json(404, { error: "Prefab route not found." });
                const [, kind, name] = match;
                const pattern = kind === "source" ? /^[\w-][\w.-]*\.tsx?$/ : /^[A-Z][\w.-]*\.cjs$/;
                if (!pattern.test(name) || name.endsWith(".d.ts")) return json(400, { error: "Expected a flat prefab filename." });
                if (method === "GET") {
                    const content = kind === "source" ? prefabs.source(name) : prefabs.artifact(name);
                    return content === undefined ? json(404, { error: "Prefab not found." }) : {
                        statusCode: 200, headers: { "Cache-Control": ["no-store"], "Content-Type": [kind === "source" ? "text/plain; charset=utf-8" : "application/javascript; charset=utf-8"] },
                        body: { raw: { contentType: kind === "source" ? "text/plain; charset=utf-8" : "application/javascript; charset=utf-8", data: content } },
                    };
                }
                if (method !== "PUT" || kind !== "source") return json(405, { error: "Use GET or PUT on prefab sources." });
                const body = request.request.body.data;
                if (!body) return json(400, { error: "A TS/TSX source body is required." });
                await prefabs.put(name, await body.text());
                return json(200, { source: name, compiled: /^[A-Z]/.test(name) ? name.replace(/\.tsx?$/, ".cjs") : null });
            } catch (error) {
                return json(400, { error: error instanceof Error ? error.message : String(error) });
            }
        },
    };
}

function json(statusCode: number, data: unknown): IHttpResponse {
    return { statusCode, headers: { "Cache-Control": ["no-store"] }, body: { data: { type: "JSON", data } } };
}
