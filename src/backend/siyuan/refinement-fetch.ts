import type { ISiyuan } from "siyuan/kernel";
import { createKernelRequest } from "./api";

const timeout = 2000;
const maxBytes = 64 * 1024;

export function createRefinementFetch(api: ISiyuan) {
    const request = createKernelRequest(api);
    return async (input: string, init?: RequestInit) => {
        const url = new URL(input);
        if (url.protocol !== "http:" || !["127.0.0.1", "[::1]"].includes(url.hostname) || url.username || url.password
            || init?.method !== "POST" || typeof init.body !== "string") {
            throw new Error("OpenUI refinements require a loopback HTTP JSON POST.");
        }
        if (Buffer.from(init.body).length > maxBytes) throw new Error("OpenUI refinement request exceeds 64 KiB.");
        const payload: unknown = JSON.parse(init.body);
        const result = await request<{ status: number; body: string }>("/api/network/forwardProxy", {
            url: url.href, method: "POST", payload, contentType: "application/json", timeout, redirect: false,
        });
        if (result.status >= 300 && result.status < 400) throw new Error("OpenUI refinement redirects are forbidden.");
        if (Buffer.from(result.body).length > maxBytes) throw new Error("OpenUI refinement response exceeds 64 KiB.");
        return { status: result.status, ok: result.status >= 200 && result.status < 300,
            text: async () => result.body, json: async () => JSON.parse(result.body) as unknown };
    };
}
