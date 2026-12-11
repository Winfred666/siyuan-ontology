import type { ButtonHTMLAttributes } from "react";

export function IconButton({ label, className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
    return <button type="button" {...props} className={`ontology-card-icon ${className}`} title={label} aria-label={label} />;
}
