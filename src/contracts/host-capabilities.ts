export interface DirEntry {
    name: string;
    path: string;
    directory: boolean;
}

export interface HostCapabilities {
    readonly exec: (cmd: string, args: string[], opts?: { cwd?: string }) => Promise<{
        stdout: string;
        stderr: string;
        exitCode: number;
    }>;
    readonly readDir: (path: string) => Promise<DirEntry[]>;
    readonly openPath: (path: string) => Promise<string>;
    readonly readDocument: (id: string) => Promise<string | null>;
}

export interface HostProps {
    readonly host: HostCapabilities;
}
