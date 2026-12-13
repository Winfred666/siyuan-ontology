import type { IHttpResponse, IServerRequest, ISiyuan } from "siyuan/kernel";
import { PrefabDevelopment, type PrefabSnapshot } from "../../backend_core/prefabs";
import { createValidationLibrary } from "./prefab-schemas";
import { createRefinementFetch } from "./refinement-fetch";
import { compilePrefab } from "./prefab-compiler";
import { agentURI, BEFORE_AGENT, AGENT_URI, NEW_BLOCK } from "./host_capa/notes";

const FILE = "prefab-development/accepted.json";

export function createPrefabService(api: ISiyuan, defaults: Record<string, string>, officialSource: string) {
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
    }, compilePrefab);
    let pending = Promise.resolve();
    function develop(name: string, source: string, uri?: string) {
        const operation = pending.then(async () => {
            if (uri !== undefined) agentURI(uri);
            compilePrefab(name, source);
            const path = `agent-prefabs/${name}.json`;
            let previous: { [BEFORE_AGENT]?: string; pending?: boolean } = {};
            if (uri !== undefined && (await api.storage.list("")).some(entry => entry.name === "agent-prefabs")
                && (await api.storage.list("agent-prefabs")).some(entry => entry.name === `${name}.json`)) {
                previous = await (await api.storage.get(path)).json() as typeof previous;
            }
            const before = previous.pending ? previous[BEFORE_AGENT]! : prefabs.source(name) ?? NEW_BLOCK;
            await prefabs.put(name, source);
            if (uri !== undefined) await api.storage.put(path, JSON.stringify({
                [BEFORE_AGENT]: source === before ? "" : before, [AGENT_URI]: uri, pending: source !== before,
            }));
            return { source: name, compiled: name.replace(/\.tsx?$/, ".cjs"), warnings: [] };
        });
        pending = operation.then(() => {}, () => {});
        return operation;
    }
    return {
        library: createValidationLibrary(prefabs, officialSource, createRefinementFetch(api)),
        files: () => prefabs.files(),
        source: (name: string) => prefabs.source(name),
        develop,
        load: () => prefabs.load(),
        async handle(request: IServerRequest): Promise<IHttpResponse> {
            const { path } = request.context;
            const { method } = request.request;
            try {
                if (path === "/prefabs" && method === "GET") return json(200, { files: prefabs.files() });
                if (path === "/prefabs/compiled" && method === "GET") return json(200, { files: prefabs.files(), compiled: prefabs.artifacts() });
                const match = /^\/prefabs\/(source|compiled)\/([^/]+)$/.exec(path);
                if (!match) return json(404, { error: "Prefab route not found." });
                const [, kind, name] = match;
                const pattern = kind === "source" ? /^[\w-][\w.-]*\.(?:tsx?|css)$/ : /^[\w-][\w.-]*\.(?:cjs|css)$/;
                if (!pattern.test(name) || name.endsWith(".d.ts")) return json(400, { error: "Expected a flat prefab filename." });
                const contentType = name.endsWith(".css") ? "text/css; charset=utf-8"
                    : kind === "source" ? "text/plain; charset=utf-8" : "application/javascript; charset=utf-8";
                if (method === "GET") {
                    const content = kind === "source" ? prefabs.source(name) : prefabs.artifact(name);
                    return content === undefined ? json(404, { error: "Prefab not found." }) : {
                        statusCode: 200, headers: { "Cache-Control": ["no-store"], "Content-Type": [contentType] },
                        body: { raw: { contentType, data: content } },
                    };
                }
                if (method !== "PUT" || kind !== "source") return json(405, { error: "Use GET or PUT on prefab sources." });
                const source = await request.request.body.data?.text();
                if (source === undefined || !source && !name.endsWith(".css")) return json(400, { error: "A TS/TSX/CSS source body is required." });
                return json(200, await develop(name, source));
            } catch (error) {
                return json(400, { error: error instanceof Error ? error.message : String(error) });
            }
        },
    };
}

function json(statusCode: number, data: unknown): IHttpResponse {
    return { statusCode, headers: { "Cache-Control": ["no-store"] }, body: { data: { type: "JSON", data } } };
}
