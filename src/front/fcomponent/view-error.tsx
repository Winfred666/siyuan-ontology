export function ViewError({ error }: { error: unknown }) {
    return <div className="okf-view-error" role="alert">{error instanceof Error ? error.message : String(error)}</div>;
}
