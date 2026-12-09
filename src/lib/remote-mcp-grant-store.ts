import { useSyncExternalStore } from "react";
import { listRemoteMcpClients } from "./ai-gateway";
import { createRemoteMcpGrantStore } from "./remote-mcp-grants";

export const remoteMcpGrants = createRemoteMcpGrantStore(listRemoteMcpClients);

export function useRemoteMcpGrants() {
  return useSyncExternalStore(remoteMcpGrants.subscribe, remoteMcpGrants.getSnapshot);
}
