import type { ISiyuan } from "siyuan/kernel";

export function createKernelRequest(api: ISiyuan) {
    return async <T>(path: `/${string}`, body: object): Promise<T> => {
        const response = await api.client.fetch(path, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        });
        if (!response.ok) throw new Error(`SiYuan API ${path} returned HTTP ${response.status}`);
        const result = await response.json() as { code: number; msg?: string; data: T; truncated?: boolean };
        if (result.code !== 0) throw new Error(result.msg || `SiYuan API ${path} failed with code ${result.code}`);
        if (result.truncated) throw new Error("The vault index query was truncated.");
        return result.data;
    };
}
