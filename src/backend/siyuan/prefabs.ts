import { openuiLibrary as official } from "@openuidev/react-ui/genui-lib";
import type { NetworkForwardData } from "siyuan";
import type { ISiyuan } from "siyuan/kernel";
import { extendPrefabs } from "../../backend_core/prefabs";
import { PrefabBundle } from "../../contracts/prefab-bundle";
import { createKernelRequest } from "./api";

const FILE = "prefabs/bundle.json";

function createSlot(api: ISiyuan) {
    const request = createKernelRequest(api);
    async function refinementFetch(url: string, { method = "GET", body }: RequestInit = {}) {
        if (typeof url !== "string" || !/^http:\/\/(?:127\.0\.0\.1|localhost):\d{1,5}\/[^\s\\#]*$/.test(url) ||
            !(method === "GET" || method === "POST") || (body !== undefined && typeof body !== "string")) {
            throw new Error("Expected a loopback HTTP validation request.");
        }
        const { status, body: text } = await request<NetworkForwardData>("/api/network/forwardProxy", {
            url, method, payload: body, contentType: "application/json", redirect: false, timeout: 2000,
        });
        if (status >= 300 && status < 400) throw new Error("Validation redirects are not allowed.");
        return { status, ok: status >= 200 && status < 300, json: async () => JSON.parse(text) as unknown, text: async () => text };
    }

    function validate(input: unknown) {
        const bundle = PrefabBundle.parse(input);
        return { bundle, library: extendPrefabs(official, bundle.schemasCjs, refinementFetch) };
    }

    let active: ReturnType<typeof validate> | undefined;
    let pending = Promise.resolve();
    function replace(next?: typeof active) {
        const operation = pending.then(async () => {
            if (next) await api.storage.put(FILE, JSON.stringify(next.bundle));
            else if (active) await api.storage.remove(FILE);
            active = next;
        });
        pending = operation.catch(() => {});
        return operation;
    }
    return {
        async load() {
            const file = await api.storage.get(FILE).catch(() => undefined);
            active = file && validate(await file.json());
        },
        snapshot: () => active?.bundle,
        library: () => active?.library ?? official,
        put: (input: unknown) => replace(validate(input)),
        delete: () => replace(),
    };
}

const slots = new WeakMap<ISiyuan, ReturnType<typeof createSlot>>();
export function prefabSlot(api: ISiyuan) {
    let slot = slots.get(api);
    if (!slot) {
        slot = createSlot(api);
        slots.set(api, slot);
    }
    return slot;
}
