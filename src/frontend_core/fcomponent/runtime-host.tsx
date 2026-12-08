import { createContext, useContext, type ReactNode } from 'react';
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

export interface HostProps {
    readonly host: HostCapabilities;
}
