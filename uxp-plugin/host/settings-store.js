(function bootstrapSettingsStore(global) {
  "use strict";

  const host = global.OverlayerHost;
  const { storage } = require("uxp");
  const localStorage = global.localStorage || (global.window && global.window.localStorage);
  const DEFAULT_SETTINGS = {
    providerId: "grsai",
    nodeId: "global",
    token: "",
    timeout: "10",
    themeMode: "system",
    locale: "zh-CN",
  };

  function credentialKey(providerId) {
    return `overlayer.credentials.${providerId}.apiKey`;
  }

  function providerNodeKey(providerId) {
    return `overlayer.provider.${providerId}.nodeId`;
  }

  function validateProviderId(value) {
    const id = String(value || DEFAULT_SETTINGS.providerId).trim();
    const match = host.providers.list().find((provider) => provider.id === id);
    if (!match) throw new host.HostError("INVALID_PROVIDER", `不支持的 API 供应商：${id}`);
    return match;
  }

  function validateNodeId(providerInfo, value) {
    const id = String(value || providerInfo.defaultNodeId).trim();
    if (!providerInfo.nodes.some((node) => node.id === id)) {
      throw new host.HostError("INVALID_PROVIDER_NODE", `不支持的服务节点：${id}`);
    }
    return id;
  }

  async function readSecureValue(key) {
    try {
      const value = await storage.secureStorage.getItem(key);
      if (!value || !value.byteLength) return "";
      if (typeof value === "string") return value;
      if (typeof global.TextDecoder === "function") {
        return new global.TextDecoder().decode(value);
      }
      let decoded = "";
      for (let index = 0; index < value.length; index += 1) {
        decoded += String.fromCharCode(value[index]);
      }
      return decoded;
    } catch (_) {
      return "";
    }
  }

  async function writeSecureValue(key, value) {
    await storage.secureStorage.setItem(key, String(value));
  }

  async function removeSecureValue(key) {
    try { await storage.secureStorage.removeItem(key); }
    catch (_) { /* the credential may already be empty */ }
  }

  async function readToken(providerId) {
    const key = credentialKey(providerId);
    const current = await readSecureValue(key);
    if (current || providerId !== "grsai") return current;

    const legacy = await readSecureValue("overlayer.token");
    if (!legacy) return "";
    try {
      await writeSecureValue(key, legacy);
      await removeSecureValue("overlayer.token");
    } catch (_) {
      return legacy;
    }
    return legacy;
  }

  function tokenHint(token) {
    if (!token) return "";
    const suffix = token.slice(-4);
    return `key ·•••• ${suffix}`;
  }

  async function read(options) {
    const requestedProviderId = options && options.providerId;
    const storedProviderId = localStorage.getItem("overlayer.provider.active");
    const providerInfo = validateProviderId(requestedProviderId || storedProviderId || DEFAULT_SETTINGS.providerId);
    const nodeId = validateNodeId(
      providerInfo,
      localStorage.getItem(providerNodeKey(providerInfo.id)) || providerInfo.defaultNodeId,
    );
    const token = await readToken(providerInfo.id);
    const includeToken = Boolean(options && options.includeToken);
    const credentialKind = token ? "live" : "none";
    return {
      providerId: providerInfo.id,
      nodeId,
      apiBaseUrl: includeToken ? host.providers.resolveBaseUrl(providerInfo.id, nodeId) : "",
      token: includeToken ? token : "",
      hasToken: Boolean(token),
      tokenHint: tokenHint(token),
      credentialKind,
      timeout: localStorage.getItem("overlayer.timeout") || DEFAULT_SETTINGS.timeout,
      themeMode: ["system", "dark", "light"].includes(localStorage.getItem("overlayer.themeMode"))
        ? localStorage.getItem("overlayer.themeMode")
        : DEFAULT_SETTINGS.themeMode,
      locale: ["zh-CN", "en-US"].includes(localStorage.getItem("overlayer.locale"))
        ? localStorage.getItem("overlayer.locale")
        : DEFAULT_SETTINGS.locale,
      transport: token ? "provider-api" : "unconfigured",
    };
  }

  async function save(next) {
    const providerInfo = validateProviderId(next && next.providerId);
    const nodeId = validateNodeId(providerInfo, next && next.nodeId);
    const timeout = ["5", "10", "20"].includes(String(next && next.timeout))
      ? String(next.timeout)
      : DEFAULT_SETTINGS.timeout;
    localStorage.setItem("overlayer.provider.active", providerInfo.id);
    localStorage.setItem(providerNodeKey(providerInfo.id), nodeId);
    localStorage.setItem("overlayer.timeout", timeout);
    const themeMode = ["system", "dark", "light"].includes(String(next && next.themeMode))
      ? String(next.themeMode)
      : DEFAULT_SETTINGS.themeMode;
    localStorage.setItem("overlayer.themeMode", themeMode);
    const locale = ["zh-CN", "en-US"].includes(String(next && next.locale))
      ? String(next.locale)
      : DEFAULT_SETTINGS.locale;
    localStorage.setItem("overlayer.locale", locale);

    if (next && typeof next.token === "string" && next.token.trim()) {
      await writeSecureValue(credentialKey(providerInfo.id), next.token.trim());
    }
    if (next && next.clearToken === true) {
      await removeSecureValue(credentialKey(providerInfo.id));
    }
    return read({ providerId: providerInfo.id });
  }

  async function deleteCredential(providerId) {
    const providerInfo = validateProviderId(providerId);
    await removeSecureValue(credentialKey(providerInfo.id));
    return read({ providerId: providerInfo.id });
  }

  host.settings = {
    read,
    save,
    readToken,
    deleteCredential,
    DEFAULT_SETTINGS,
  };
})(globalThis);
