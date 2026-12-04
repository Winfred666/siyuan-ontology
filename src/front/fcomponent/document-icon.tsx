import { AppWindow, BookA, ClipboardList, FileText, Folder, GitBranch, Monitor, type LucideProps } from "lucide-react";

export function DocumentIcon({ nodeType, ...props }: LucideProps & { nodeType?: string }) {
    const Icon = nodeType === "hardware" || nodeType === "runtime" || nodeType === "fleet_stats" ? Monitor
        : nodeType === "ontology" || nodeType === "skill" ? BookA
            : nodeType === "resource" || nodeType === "software" || nodeType === "a2ui" ? AppWindow
                : nodeType === "work" ? ClipboardList : nodeType === "git_cms" ? GitBranch
                    : nodeType === "file_explorer" ? Folder : FileText;
    return <Icon size={18} data-node-type={nodeType || "document"} aria-hidden="true" {...props} />;
}
