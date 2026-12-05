export interface DirEntry {
    name: string;
    path: string;
    directory: boolean;
}

export interface CommandAction {
    runtime?: string;
    cwd?: string;
    argv: string[];
    stdin?: string;
    stream?: boolean;
}

export interface CommandResult {
    stdout: string;
    stderr: string;
    exit_code: number;
}

export type CommandEvent = { type: "stdout" | "stderr"; text: string }
    | { type: "exit"; exit_code: number }
    | { type: "error"; error: string };

export interface HostCapabilities {
    readonly exec: (action: CommandAction) => Promise<CommandResult | AsyncIterable<CommandEvent>>;
    readonly readDir: (path: string) => Promise<DirEntry[]>;
    readonly openPath: (path: string) => Promise<string>;
    readonly readDocument: (id: string) => Promise<string | null>;
    readonly getNodeState: (nodeId: string) => Promise<Record<string, unknown> | null>;
    readonly setNodeState: (nodeId: string, state: Record<string, unknown> | null) => Promise<void>;
}

export interface HostProps {
    readonly host: HostCapabilities;
}
