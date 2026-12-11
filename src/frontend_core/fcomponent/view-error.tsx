export function ViewError({ error }: { error: unknown }) {
    return <div className="ontology-view-error" role="alert">{error instanceof Error ? error.message : String(error)}</div>;
}
