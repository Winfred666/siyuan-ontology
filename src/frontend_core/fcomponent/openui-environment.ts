import { createContext } from "react";
import type { PrefabProps } from "./prefab-registry";

export const OpenUIEnvironment = createContext<Pick<PrefabProps, "WebPortal" | "mode" | "interactive"> & { compact?: boolean; icon?: string } | null>(null);
