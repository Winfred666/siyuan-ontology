import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { HostCapabilities } from "../../contracts/host-capabilities";
import { createWorkspace } from './scm-workspace/workspace';

const RuntimeHost = createContext<HostCapabilities | null>(null);

export function RuntimeHostProvider({ host, children }: { host: HostCapabilities; children: ReactNode }) {
  return <RuntimeHost.Provider value={host}>{children}</RuntimeHost.Provider>;
}

export function useRuntimeHost() {
  const host = useContext(RuntimeHost);
  if (!host) throw new Error('Runtime prefab requires the host command port');
  return host;
}

export function useWorkspace() {
  const host = useRuntimeHost();
  return useMemo(() => createWorkspace(host), [host]);
}

export interface HostProps {
    readonly host: HostCapabilities;
}
