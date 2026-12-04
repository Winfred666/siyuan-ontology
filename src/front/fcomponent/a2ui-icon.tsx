import { DynamicIcon, iconNames, type IconName } from "lucide-react/dynamic";
import type { A2UIValue } from "../../contracts/a2ui";

export function renderA2UIIcon(name: A2UIValue | undefined, size = 20, className?: string, fallback?: IconName) {
    if (name && typeof name === "object" && "svgPath" in name && typeof name.svgPath === "string") {
        return <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" className={className} aria-hidden="true">
            <path d={name.svgPath} />
        </svg>;
    }
    if (typeof name !== "string" || !iconNames.includes(name as IconName)) {
        if (!fallback) throw new Error(`Unknown icon: ${String(name)}`);
        name = fallback;
    }
    return <DynamicIcon name={name as IconName} size={size} className={className} aria-hidden="true" />;
}
