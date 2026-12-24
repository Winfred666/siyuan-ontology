import { createContext, useContext, type ReactNode } from 'react';
import type { RendererProps } from "@openuidev/react-lang";
import type { HostCapabilities } from "../../contracts/host-capabilities";

const RuntimeHost = createContext<HostCapabilities | null>(null);

export function RuntimeHostProvider({ host, children }: { host: HostCapabilities; children: ReactNode }) {
  return <RuntimeHost.Provider value={host}>{children}</RuntimeHost.Provider>;
}

export function useRuntimeHost() {
  const host = useContext(RuntimeHost);
  if (!host) throw new Error('Runtime view requires native host capabilities');
  return host;
}

export interface OpenUIHost extends HostCapabilities {
    readonly library: RendererProps["library"];
    readonly toolsForSource?: (source: string) => RendererProps["toolProvider"];
    readonly renderD2: (source: string) => Promise<string>;
    readonly openLink: (href: string) => void;
    readonly onAction?: RendererProps["onAction"];
}

export interface HostProps {
    readonly host: OpenUIHost;
}
