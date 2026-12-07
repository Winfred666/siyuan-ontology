import type { CaptureRequest, CaptureServiceConfig } from "../contracts/capture";

const MAX_CAPTURE_TEXT_LENGTH = 100_000;

export function parseCaptureConfig(input: unknown): CaptureServiceConfig {
    if (!isRecord(input)) throw new Error("Configuration must be a JSON object");
    return { notebookId: readOptionalString(input.notebookId), notebookName: readOptionalString(input.notebookName) };
}

export function parseCaptureRequest(input: unknown): CaptureRequest {
    if (!isRecord(input)) {
        throw new Error("Capture request must be a JSON object");
    }

    const text = readOptionalString(input.text).trim();
    if (!text) {
        throw new Error("Capture text is required");
    }
    if (text.length > MAX_CAPTURE_TEXT_LENGTH) {
        throw new Error(`Capture text exceeds ${MAX_CAPTURE_TEXT_LENGTH} characters`);
    }

    return {
        text,
        source: readOptionalString(input.source).trim(),
        title: readOptionalString(input.title).trim(),
        url: readOptionalString(input.url).trim(),
        commit: input.commit === true,
        openUi: input.openUi === true,
    };
}

export function formatCaptureMarkdown(request: CaptureRequest): string {
    const quote = request.text
        .split(/\r?\n/)
        .map((line) => `> ${line}`)
        .join("\n");
    const attribution = [
        request.title && request.url ? `[${request.title}](${request.url})` : request.title,
        request.source,
    ].filter(Boolean).join(" · ");

    return attribution ? `${quote}\n\n— ${attribution}` : quote;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readOptionalString(value: unknown): string {
    if (value === undefined || value === null) {
        return "";
    }
    if (typeof value !== "string") {
        throw new Error("Capture fields must be strings");
    }
    return value;
}
