import { useState } from "react";

export function CopyBlock({ title, code, onChange }: { title: string; code: string; onChange?: (code: string) => void }) {
    const [error, setError] = useState("");
    return <div className="ontology-setup__copy">
        <div className="ontology-setup__copy-actions">
            {error && <span role="alert">{error}</span>}
            <button type="button" className="b3-button b3-button--outline" onClick={() => {
                void navigator.clipboard.writeText(code).then(
                    () => setError(""),
                    () => setError("Copy unavailable — select and copy manually."),
                );
            }}>Copy {title}</button>
        </div>
        <textarea className="b3-text-field fn__block" aria-label={`${title} script`} rows={Math.min(12, Math.max(2, code.split("\n").length))} spellCheck={false}
            value={code} readOnly={!onChange} onChange={event => { onChange?.(event.currentTarget.value); setError(""); }} />
    </div>;
}

