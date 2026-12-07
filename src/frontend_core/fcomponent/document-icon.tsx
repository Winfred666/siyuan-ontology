import { createContext, type ComponentType } from "react";

export interface DocumentIconProps {
    icon?: string;
    size: number;
    className?: string;
}

export const DocumentIconRenderer = createContext<ComponentType<DocumentIconProps>>(() => null);
