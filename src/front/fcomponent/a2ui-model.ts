import type { A2UIComponent, A2UIPayload, A2UIValue } from "../../contracts/a2ui";

export interface A2UISurface {
    id: string;
    catalogId?: string;
    components: Map<string, A2UIComponent>;
    data: A2UIValue;
}

type ObjectValue = Record<string, unknown>;
const owns = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key);
const object = (value: unknown): value is ObjectValue => !!value && typeof value === "object" && !Array.isArray(value);

function pointer(path: string): string[] {
    if (!path.startsWith("/") || /~(?![01])/u.test(path)) throw new Error(`Invalid data path: ${path}`);
    return path.slice(1).split("/").map(key => key.replace(/~1/g, "/").replace(/~0/g, "~"));
}

export function dataAt(data: A2UIValue, path: string): A2UIValue | undefined {
    if (path === "" || path === "/") return data;
    let current: A2UIValue | undefined = data;
    for (const key of pointer(path)) {
        if (!current || typeof current !== "object" || !owns(current, key)) return undefined;
        current = (current as Record<string, A2UIValue>)[key];
    }
    return current;
}

export function resolveData(data: A2UIValue, path: string, scope = data): A2UIValue | undefined {
    return path.startsWith("/") ? dataAt(data, path) : dataAt(scope, path ? "/" + path : "");
}

function updateAt(data: A2UIValue, keys: string[], value: A2UIValue, deleteNull = true): A2UIValue {
    if (!keys.length) return structuredClone(value);
    const [key, ...rest] = keys;
    if (Array.isArray(data)) {
        const index = Number(key);
        if (!/^(0|[1-9]\d*)$/.test(key) || index > data.length) throw new Error(`Invalid array index: ${key}`);
        const next: A2UIValue[] = [...data as readonly A2UIValue[]];
        if (!rest.length && value === null && deleteNull) next.splice(index, 1);
        else next[index] = updateAt(next[index] ?? {}, rest, value, deleteNull);
        return next;
    }
    const next: Record<string, A2UIValue> = object(data) ? { ...data } as Record<string, A2UIValue> : {};
    if (!rest.length && value === null && deleteNull) delete next[key];
    else return { ...next, [key]: updateAt(owns(next, key) ? next[key] : {}, rest, value, deleteNull) };
    return next;
}

function components(surface: A2UISurface, values: unknown) {
    if (!Array.isArray(values) || !values.length) throw new Error("Expected a non-empty flat component list.");
    for (const value of values as unknown[]) {
        if (!object(value) || typeof value.id !== "string" || typeof value.component !== "string") {
            throw new Error("Each component needs an id and component name.");
        }
        surface.components.set(value.id, value as A2UIComponent);
    }
}

export function readA2UISurfaces(payload: A2UIPayload): A2UISurface[] {
    const raw = typeof payload === "string" ? payload.trim() : payload;
    if (!raw.length) throw new Error("No A2UI payload. Add a json or jsonl code block.");
    const messages: unknown = typeof raw === "string"
        ? raw.startsWith("[") ? JSON.parse(raw) : raw.split(/\r?\n/).filter(line => line.trim()).map(line => JSON.parse(line) as unknown)
        : raw;
    if (!Array.isArray(messages)) throw new Error("Expected an A2UI message array or JSONL stream.");
    const surfaces = new Map<string, A2UISurface>();
    for (const message of messages as unknown[]) {
        if (!object(message) || message.version !== "1.0") throw new Error('Expected A2UI version "1.0".');
        const kinds = Object.keys(message).filter(key => key !== "version");
        const kind = kinds[0];
        if (kinds.length !== 1 || !["createSurface", "updateComponents", "updateDataModel"].includes(kind)) {
            throw new Error("Expected exactly one supported A2UI message per envelope.");
        }
        const body = message[kind];
        if (!object(body) || typeof body.surfaceId !== "string") throw new Error("A2UI message needs a surfaceId.");
        if (kind === "createSurface") {
            if (surfaces.has(body.surfaceId)) throw new Error(`Duplicate surface: ${body.surfaceId}`);
            if (body.catalogId !== undefined && typeof body.catalogId !== "string") throw new Error("Invalid catalogId.");
            if (body.dataModel !== undefined && !object(body.dataModel)) throw new Error("Expected a root data model object.");
            const surface: A2UISurface = { id: body.surfaceId, catalogId: body.catalogId,
                components: new Map(), data: structuredClone(body.dataModel ?? {}) as A2UIValue };
            if (body.components !== undefined) components(surface, body.components);
            surfaces.set(surface.id, surface);
        } else {
            const surface = surfaces.get(body.surfaceId);
            if (!surface) throw new Error(`Surface not created: ${body.surfaceId}`);
            if (kind === "updateComponents") components(surface, body.components);
            else {
                if (!owns(body, "value")) throw new Error("updateDataModel needs a value.");
                if (body.path !== undefined && typeof body.path !== "string") throw new Error("Invalid data path.");
                const path = body.path as string | undefined;
                surface.data = updateAt(surface.data, !path || path === "/" ? [] : pointer(path), body.value as A2UIValue);
            }
        }
    }
    if (!surfaces.size) throw new Error("No A2UI surfaces.");
    return [...surfaces.values()];
}

export function modelPath(path: string, scopePath = ""): string {
    const absolute = path === "" ? scopePath || "/" : path.startsWith("/") ? path : `${scopePath}/${path}`;
    pointer(absolute);
    return absolute;
}

export function bindingPath(value: A2UIValue | undefined, scopePath = ""): string {
    if (!object(value) || typeof value["@path"] !== "string") throw new Error("Expected an @path binding.");
    return modelPath(value["@path"], scopePath);
}

export function writeData(data: A2UIValue, path: string, value: A2UIValue): A2UIValue {
    return updateAt(data, !path || path === "/" ? [] : pointer(path), value, false);
}

export function evaluate(value: A2UIValue | undefined, data: A2UIValue, scope = data): A2UIValue {
    if (value === undefined) throw new Error("Missing component value.");
    if (Array.isArray(value)) return value.map(item => evaluate(item, data, scope));
    if (!object(value)) return value;
    if ("@path" in value) {
        if (typeof value["@path"] !== "string") throw new Error("Invalid @path binding.");
        const result = resolveData(data, value["@path"], scope);
        if (result === undefined) throw new Error(`Missing binding: ${value["@path"]}`);
        return result;
    }
    if ("@call" in value) {
        if (typeof value["@call"] !== "string" || !object(value.args)) throw new Error("Invalid function call.");
        const args = evaluate(value.args as A2UIValue, data, scope) as Record<string, A2UIValue>;
        const basic = ["required", "numeric", "length"];
        const catalog = basic.includes(value["@call"]) ? "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json" : "urn:okf:canvas:catalog:1";
        if (value.catalogId !== undefined && value.catalogId !== catalog) throw new Error("Unsupported function catalog.");
        return evaluateFunction(value["@call"], args);
    }
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, evaluate(item as A2UIValue, data, scope)]));
}

function evaluateFunction(name: string, args: Record<string, A2UIValue>): A2UIValue {
    const value = args.value;
    switch (name) {
        case "required": return { valid: value !== undefined && value !== null && value !== "" && (!Array.isArray(value) || value.length > 0) };
        case "numeric": {
            const number = typeof value === "number" ? value : typeof value === "string" && /^[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/.test(value.trim()) ? Number(value) : NaN;
            return { valid: Number.isFinite(number) && (args.min === undefined || number >= Number(args.min)) && (args.max === undefined || number <= Number(args.max)) };
        }
        case "length": {
            if (typeof value !== "string" && !Array.isArray(value)) throw new Error("length needs text or a list.");
            return { valid: (args.min === undefined || value.length >= Number(args.min)) && (args.max === undefined || value.length <= Number(args.max)) };
        }
        default: throw new Error(`Unsupported component function: ${name}`);
    }
}

export function textValue(value: A2UIValue | undefined, data: A2UIValue, scope = data): string {
    const result = evaluate(value, data, scope);
    if (typeof result !== "string") throw new Error("Expected text or a text binding.");
    return result;
}

export function booleanValue(value: A2UIValue | undefined, data: A2UIValue, scope = data): boolean {
    const result = evaluate(value, data, scope);
    if (typeof result !== "boolean") throw new Error("Expected a boolean or a boolean binding.");
    return result;
}
