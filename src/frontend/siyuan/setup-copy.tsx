import { useState } from "react";

export function CopyBlock({ title, code, onChange }: { title: string; code: string; onChange: (code: string) => void }) {
    const [copied, setCopied] = useState("");
    return <div className="ontology-setup__copy">
        <div className="ontology-setup__copy-head">
            <strong>{title}</strong>
            <div className="ontology-setup__copy-actions">
                {copied && <span role="status">{copied}</span>}
                <button type="button" className="b3-button b3-button--outline" onClick={() => {
                    void navigator.clipboard.writeText(code).then(
                        () => setCopied("Copied"),
                        () => setCopied("Copy unavailable — select and copy manually."),
                    );
                }}>Copy {title}</button>
            </div>
        </div>
        <textarea className="b3-text-field fn__block" aria-label={`${title} script`} rows={Math.min(12, Math.max(2, code.split("\n").length))} spellCheck={false}
            value={code} onChange={event => { onChange(event.currentTarget.value); setCopied(""); }} />
    </div>;
}

