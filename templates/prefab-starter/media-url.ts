export function isHttpUrl(src: string) {
    return /^https?:\/\//i.test(src) && URL.canParse(src);
}

export function absolutePath(cwd: string, path: string) {
    const parts: string[] = [];
    for (const part of (path.startsWith("/") ? path : cwd + "/" + path).split("/")) {
        if (part === "..") parts.pop();
        else if (part && part !== ".") parts.push(part);
    }
    return "/" + parts.join("/");
}

export function runtimeUrls(runtime?: string) {
    if (typeof runtime !== "string" || !/^[A-Za-z][\w-]*$/.test(runtime)) throw new Error("Expected a named runtime.");
    const port = (window as Window & { prefabCompanionPort?: number }).prefabCompanionPort;
    if (port === undefined) {
        const exec = location.origin + "/_svc/exec";
        return { exec, files: exec + "/fs" };
    }
    const url = new URL(location.origin);
    if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || !Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error("Expected a loopback Gallery and a valid companion port.");
    }
    url.port = String(port);
    return { exec: url.origin + "/exec", files: url.origin + "/fs" };
}

export function fileUrl(runtime: string, cwd: string, path: string) {
    const encoded = absolutePath(cwd, path).split("/").map(encodeURIComponent).join("/");
    return `${runtimeUrls(runtime).files}/${runtime}${encoded}`;
}

export function mediaUrl(src: string, runtime?: string) {
    if (isHttpUrl(src)) return src;
    if (!runtime || !src || /^(?:[a-z][\w+.-]*:|\/\/)/i.test(src)) {
        throw new Error("Expected an HTTP(S) URL or a file path with a named runtime.");
    }
    return fileUrl(runtime, "/", src);
}
