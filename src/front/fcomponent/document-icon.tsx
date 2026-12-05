import { AppWindow, BookA, ClipboardList, FileText, Monitor, type LucideProps } from "lucide-react";

export function DocumentIcon({ nodeType, ...props }: LucideProps & { nodeType?: string }) {
    const Icon = nodeType === "hardware" || nodeType === "runtime" ? Monitor
        : nodeType === "ontology" || nodeType === "skill" ? BookA
            : nodeType === "resource" || nodeType === "a2ui" ? AppWindow
                : nodeType === "work" ? ClipboardList : FileText;
    return <Icon size={18} data-node-type={nodeType || "document"} aria-hidden="true" {...props} />;
}
