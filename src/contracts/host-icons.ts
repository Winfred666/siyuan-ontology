import type { ReactNode } from "react";

export type IconRole =
    | "document"
    | "hardware"
    | "runtime"
    | "ontology"
    | "skill"
    | "resource"
    | "work"
    | "folder"
    | "graph"
    | "new-file"
    | "new-folder"
    | "expand"
    | "collapse"
    | "open-document"
    | "copy-link"
    | "open-in-tab"
    | "edit-node-type"
    | "zoom-in"
    | "zoom-out"
    | "fit-view"
    | "fullscreen"
    | "exit-fullscreen";

export type HostIconProvider = (role: IconRole) => ReactNode;
