declare const FILE_BASE_URL: string;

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

export function fileUrl(runtime: string, cwd: string, path: string) {
    if (!/^[A-Za-z][\w-]*$/.test(runtime)) throw new Error("Expected a named runtime.");
    if (!FILE_BASE_URL) throw new Error("Set FILE_BASE_URL or EXEC_BASE_URL when building the prefab.");
    const encoded = absolutePath(cwd, path).split("/").map(encodeURIComponent).join("/");
    return `${FILE_BASE_URL}/${runtime}${encoded}`;
}

export function mediaUrl(src: string, runtime?: string) {
    if (isHttpUrl(src)) return src;
    if (!runtime || !src || /^(?:[a-z][\w+.-]*:|\/\/)/i.test(src)) {
        throw new Error("Expected an HTTP(S) URL or a file path with a named runtime.");
    }
    return fileUrl(runtime, "/", src);
}
