declare const FILE_BASE_URL: string;

export function isHttpUrl(src: string) {
    return /^https?:\/\//i.test(src) && URL.canParse(src);
}

export function mediaUrl(src: string, runtime?: string) {
    if (isHttpUrl(src)) return src;
    if (!runtime || !/^[\w-]+$/.test(runtime) || !src || /^(?:[a-z][\w+.-]*:|\/\/)/i.test(src)) {
        throw new Error("Expected an HTTP(S) URL or a file path with a named runtime.");
    }
    if (!isHttpUrl(FILE_BASE_URL) || /[?#]/.test(FILE_BASE_URL)) {
        throw new Error("Set FILE_BASE_URL to an HTTP(S) base URL when building the prefab.");
    }
    const segments = src.replace(/^\//, "").split("/");
    if (segments.some(part => part === ".." || part === ".")) throw new Error("Use a resolved file path.");
    return `${FILE_BASE_URL.replace(/\/+$/, "")}/${runtime}/${segments.map(encodeURIComponent).join("/")}`;
}
