export interface VaultLintConfig {
    enabled: boolean;
    script: string;
}

export interface VaultLintResult {
    status: "ok" | "warn" | "reject";
    message?: string;
}
