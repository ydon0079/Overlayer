(function bootstrapResourceStore(global) {
  "use strict";

  const host = global.OverlayerHost;
  const resources = new Map();
  const DEFAULT_TTL = 30 * 60 * 1000;

  function cleanup() {
    const now = Date.now();
    for (const [id, entry] of resources.entries()) {
      if (entry.expiresAt !== null && entry.expiresAt <= now) resources.delete(id);
    }
  }

  function create(kind, payload, metadata, ttl) {
    cleanup();
    const id = `uxp://file/${host.utils.makeId(kind || "resource")}`;
    const now = Date.now();
    resources.set(id, {
      id,
      kind,
      payload,
      metadata: metadata || {},
      createdAt: now,
      expiresAt: ttl === Infinity ? null : now + (Number(ttl) > 0 ? Number(ttl) : DEFAULT_TTL),
    });
    return id;
  }

  function get(id, expectedKind) {
    cleanup();
    const entry = resources.get(id);
    if (!entry) throw new host.HostError("RESOURCE_NOT_FOUND", `资源不存在或已释放：${id}`);
    if (expectedKind && entry.kind !== expectedKind) {
      throw new host.HostError("RESOURCE_TYPE_MISMATCH", `资源类型不匹配：${entry.kind}`);
    }
    return entry;
  }

  function release(id) {
    if (!id) return false;
    return resources.delete(id);
  }

  function describe(id) {
    const entry = get(id);
    return {
      id: entry.id,
      kind: entry.kind,
      metadata: entry.metadata,
      createdAt: entry.createdAt,
      expiresAt: entry.expiresAt,
    };
  }

  function stats() {
    cleanup();
    return { count: resources.size };
  }

  host.resources = { create, get, release, describe, stats, cleanup };
})(globalThis);
