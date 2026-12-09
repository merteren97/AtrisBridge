import type { RemoteMcpClientRecord, RemoteMcpGrantClient } from "../ai-gateway-types";

// Only the AtrisHub grant list establishes whether a remote client is
// currently authorized. Observed clients are untrusted process-local telemetry.
export function combineAuthorizedRemoteMcpClients(
  grants: RemoteMcpGrantClient[],
  observed: RemoteMcpClientRecord[],
): RemoteMcpClientRecord[] {
  const observations = new Map(observed.map((client) => [client.principal, client]));

  return grants.map((grant): RemoteMcpClientRecord => {
    const seen = observations.get(grant.principal);
    return {
      principal: grant.principal,
      displayName: grant.displayName,
      firstSeenAt: seen?.firstSeenAt ?? "",
      lastSeenAt: seen?.lastSeenAt ?? "",
      observed: Boolean(seen),
      activeOnThisDevice: grant.activeOnThisDevice,
      relayReadyOnThisDevice: grant.relayReadyOnThisDevice,
      authorizedAt: grant.authorizedAt,
      authorizationUpdatedAt: grant.updatedAt,
    };
  }).sort((left, right) => {
    if (left.relayReadyOnThisDevice !== right.relayReadyOnThisDevice) {
      return left.relayReadyOnThisDevice === true
        ? -1
        : right.relayReadyOnThisDevice === true
          ? 1
          : 0;
    }
    if (left.activeOnThisDevice !== right.activeOnThisDevice) {
      return left.activeOnThisDevice === true ? -1 : right.activeOnThisDevice === true ? 1 : 0;
    }
    if (left.observed !== right.observed) return left.observed ? -1 : 1;
    const leftUpdated = left.authorizationUpdatedAt ?? "";
    const rightUpdated = right.authorizationUpdatedAt ?? "";
    if (leftUpdated !== rightUpdated) return rightUpdated.localeCompare(leftUpdated);
    return left.displayName.localeCompare(right.displayName);
  });
}

export function createRemoteMcpGrantStore(load: () => Promise<RemoteMcpClientRecord[]>) {
  let snapshot: { clients: RemoteMcpClientRecord[]; error: string | null } = {
    clients: [],
    error: null,
  };
  let generation = 0;
  let pending: Promise<typeof snapshot> | undefined;
  let mutations = 0;
  const listeners = new Set<() => void>();

  function publish(next: typeof snapshot) {
    snapshot = next;
    listeners.forEach((listener) => listener());
  }

  function invalidate() {
    generation += 1;
    pending = undefined;
  }

  function refresh() {
    if (mutations > 0) return Promise.resolve(snapshot);
    if (pending) return pending;
    const requestedGeneration = generation;
    pending = load().then(
      (clients) => {
        if (requestedGeneration === generation) publish({ clients, error: null });
        return snapshot;
      },
      (error: unknown) => {
        if (requestedGeneration === generation) publish({ clients: [], error: String(error) });
        return snapshot;
      },
    ).finally(() => {
      if (requestedGeneration === generation) pending = undefined;
    });
    return pending;
  }

  async function mutate<T>(operation: () => Promise<T>, revokedPrincipal?: string): Promise<T> {
    invalidate();
    mutations += 1;
    try {
      const result = await operation();
      if (revokedPrincipal) {
        publish({
          ...snapshot,
          clients: snapshot.clients.filter((client) => client.principal !== revokedPrincipal),
        });
      }
      return result;
    } finally {
      mutations -= 1;
      await refresh();
    }
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    refresh,
    mutate,
    clear() {
      invalidate();
      publish({ clients: [], error: null });
    },
  };
}
