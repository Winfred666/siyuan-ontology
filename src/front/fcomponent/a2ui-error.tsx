export function A2UIError({ error, invalidControl = false }: { error: unknown; invalidControl?: boolean }) {
    return <div className="okf-a2ui-error" role="alert" data-a2ui-error="true" data-a2ui-invalid-input={invalidControl || undefined}>
        {error instanceof Error ? error.message : String(error)}
    </div>;
}
