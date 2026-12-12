import { createParser, type RendererProps } from "@openuidev/react-lang";
import type { NetworkForwardData, NetworkForwardRequestInput } from "siyuan";

function checkStatus(status: number) {
    if (!(status >= 200 && status < 300)) throw new Error(`HTTP ${status}`);
}

export const http = (args: Record<string, unknown>) => requestHttp(args, false);
const readTools = { http };
const writeTools = { http, http_write: (args: Record<string, unknown>) => requestHttp(args, true) };

export function createHttpProvider(library: RendererProps["library"]) {
    let parser: ReturnType<typeof createParser>;
    return (source: string) => {
        if (source.includes("]]>")) return readTools;
        try {
            parser ??= createParser(library.toJSONSchema(), library.root);
            const { meta, queryStatements } = parser.parse(source);
            if (meta.incomplete || meta.errors.length || meta.unresolved.length || queryStatements.some(({ complete, toolAST }) =>
                !complete || toolAST?.k !== "Str" || toolAST.v === "http_write")) return readTools;
            return writeTools;
        } catch { return readTools; }
    };
}

async function requestHttp({ url, method = "GET", headers = {}, body }: Record<string, unknown>, write: boolean) {
    if (typeof url !== "string" || !url.trim()) return "";
    const target = new URL(url, location.origin);
    const direct = url.startsWith("/") && !url.startsWith("//") && target.origin === location.origin;
    const loopback = /^http:\/\/(localhost|127\.0\.0\.1):\d+(?:[/?#]|$)/i.test(url)
        && ["localhost", "127.0.0.1"].includes(target.hostname);
    const secure = /^https:\/\/[^/]/i.test(url) && target.protocol === "https:";
    if ((!direct && !loopback && !secure) || target.username || target.password || /[\\\r\n\t]/.test(url)) {
        throw new Error("Unsupported HTTP URL");
    }

    const sql = direct && method === "POST" && target.pathname === "/api/query/sql";
    if (typeof method !== "string") throw new Error("Invalid HTTP method");
    if (write) {
        const localKernel = loopback && target.protocol === location.protocol && target.port === location.port;
        if (target.origin === location.origin || localKernel || !["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
            throw new Error("http_write requires a proxied write destination and method");
        }
    } else if (method !== "GET" && !sql) throw new Error("OpenUI http is read-only");
    const fields = new Headers(headers as HeadersInit);
    let text: string;
    if (direct) {
        let payload: string | undefined;
        if (sql) {
            const input: unknown = typeof body === "string" ? JSON.parse(body) : body;
            if (!input || typeof input !== "object" || !("stmt" in input) || typeof input.stmt !== "string") {
                throw new Error("SQL requires a statement");
            }
            fields.set("Content-Type", "application/json");
            payload = JSON.stringify({ stmt: input.stmt, mode: "readonly" });
        }
        const response = await fetch(target, { method: sql ? "POST" : "GET", headers: fields, body: payload, redirect: "error" });
        checkStatus(response.status);
        if (sql) {
            const result = await response.json() as { code: number; msg: string };
            if (result.code !== 0) throw new Error(result.msg || `SQL error ${result.code}`);
            return result;
        }
        text = await response.text();
    } else {
        const payload = !write ? undefined : typeof body === "string" ? body : JSON.stringify(body);
        if (payload !== undefined && typeof body !== "string" && !fields.has("Content-Type")) fields.set("Content-Type", "application/json");
        const request: NetworkForwardRequestInput = {
            url: target.href, method, headers: [Object.fromEntries(fields)], payload,
            contentType: fields.get("Content-Type"), redirect: false,
        };
        const response = await fetch("/api/network/forwardProxy", {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request), redirect: "error",
        });
        checkStatus(response.status);
        const result = await response.json() as { code: number; msg: string; data: NetworkForwardData };
        if (result.code !== 0) throw new Error(result.msg || `Proxy error ${result.code}`);
        checkStatus(result.data.status);
        text = result.data.body;
    }
    try { return JSON.parse(text) as unknown; }
    catch { return text; }
}
