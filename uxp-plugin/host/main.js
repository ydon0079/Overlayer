(function startOverlayerHost(global) {
  "use strict";

  const host = global.OverlayerHost;
  const { CHANNEL, PROTOCOL_VERSION } = host.protocol;
  const webview = document.getElementById("overlayer-webview");
  const sessionId = host.utils.makeId("session");
  const responseCache = new Map();
  let connected = false;
  let lastSelection = "";
  let lastHostTheme = "";

  function hostTheme() {
    try {
      const style = global.getComputedStyle(document.documentElement);
      const background = String(style.getPropertyValue("--uxp-host-background-color") || "").trim();
      let channels = background.match(/[\d.]+/g);
      const hex = background.match(/^#([0-9a-f]{6})$/i);
      if (hex) {
        channels = [
          Number.parseInt(hex[1].slice(0, 2), 16),
          Number.parseInt(hex[1].slice(2, 4), 16),
          Number.parseInt(hex[1].slice(4, 6), 16),
        ];
      }
      if (channels && channels.length >= 3) {
        const luminance = (Number(channels[0]) * 0.2126 + Number(channels[1]) * 0.7152 + Number(channels[2]) * 0.0722) / 255;
        return luminance >= 0.55 ? "light" : "dark";
      }
      const explicit = String(style.getPropertyValue("--overlayer-host-theme") || "").trim();
      if (explicit === "light" || explicit === "dark") return explicit;
    } catch (_) { /* use the safe default */ }
    return "dark";
  }

  function resizeWebview() {
    const width = Math.max(1, Math.round(window.innerWidth || 340));
    const height = Math.max(1, Math.round(window.innerHeight || 720));
    webview.width = `${width}px`;
    webview.height = `${height}px`;
  }

  function post(message) {
    try {
      webview.postMessage(message);
    } catch (error) {
      console.error("Overlayer WebView postMessage failed", error);
    }
  }

  function emit(type, payload) {
    if (!connected) return;
    post({
      channel: CHANNEL,
      protocolVersion: PROTOCOL_VERSION,
      sender: "uxp",
      kind: "event",
      type,
      payload,
      sessionId,
    });
  }

  host.tasks.setEmitter(emit);
  host.prompts.setEmitter(emit);

  async function dispatch(method, params) {
    switch (method) {
      case "bridge.connect": {
        if (Number(params.protocolVersion) !== PROTOCOL_VERSION) {
          throw new host.HostError(
            "PROTOCOL_MISMATCH",
            `WebView 协议为 ${params.protocolVersion}，UXP Host 需要 ${PROTOCOL_VERSION}`,
          );
        }
        connected = true;
        return {
          protocolVersion: PROTOCOL_VERSION,
          sessionId,
          capabilities: [
            "selection.capture",
            "generation.remote-api",
            "generation.provider-adapters",
            "result.pixel-layer",
            "result.selection-mask",
            "history.clear",
            "prompt-library.crud",
            "tasks.resume",
            "theme.follow-host",
          ],
        };
      }
      case "bridge.ping":
        return { sessionId, now: Date.now() };
      case "app.bootstrap":
        await host.tasks.initialize();
        return {
          selection: host.photoshop.getSelectionSummary(),
          tasks: host.tasks.list(),
          history: host.tasks.history(),
          historyLimit: host.tasks.HISTORY_LIMIT,
          promptLibrary: host.prompts.list(),
          settings: await host.settings.read(),
          theme: { hostTheme: hostTheme() },
          providers: host.providers.list(),
          runtime: "uxp-webview",
          photoshopVersion: host.photoshop.app.version,
          bridge: { protocolVersion: PROTOCOL_VERSION, sessionId },
        };
      case "settings.save": {
        const settings = await host.settings.save(params || {});
        emit("settings.changed", settings);
        return settings;
      }
      case "settings.read":
        return host.settings.read({ providerId: params && params.providerId });
      case "providers.models": {
        const settings = await host.settings.read({
          providerId: params && params.providerId,
          includeToken: true,
        });
        return host.providers.listModels(
          settings.providerId,
          (params && params.nodeId) || settings.nodeId,
          settings.token,
        );
      }
      case "providers.modelStatus": {
        const settings = await host.settings.read({
          providerId: params && params.providerId,
          includeToken: true,
        });
        return host.providers.getModelStatus(
          settings.providerId,
          (params && params.nodeId) || settings.nodeId,
          params && params.modelId,
          settings.token,
        );
      }
      case "settings.deleteCredential": {
        const settings = await host.settings.deleteCredential(params && params.providerId);
        emit("settings.changed", settings);
        return settings;
      }
      case "providers.balance": {
        const settings = await host.settings.read({
          providerId: params && params.providerId,
          includeToken: true,
        });
        return host.providers.getBalance(
          settings.providerId,
          settings.nodeId,
          settings.token,
        );
      }
      case "tasks.create":
        return host.tasks.create(params || {});
      case "tasks.cancel":
        return host.tasks.cancel(params && params.id);
      case "tasks.resume":
        return host.tasks.resume(params && params.id);
      case "tasks.insert":
        return host.tasks.insert(params && params.id);
      case "history.clear":
        return host.tasks.clearHistory();
      case "prompts.create":
        return host.prompts.create(params || {});
      case "prompts.update":
        return host.prompts.update(params && params.id, params || {});
      case "prompts.delete":
        return host.prompts.remove(params && params.id);
      case "resources.stats":
        return host.resources.stats();
      default:
        throw new host.HostError("UNKNOWN_METHOD", `未知 Bridge 方法：${method}`);
    }
  }

  async function handleBridgeMessage(event) {
    if (event.source && event.source !== webview) return;
    const request = host.utils.normalizeMessage(event.data);
    if (
      !request
      || request.channel !== CHANNEL
      || request.kind !== "request"
      || request.sender !== "webview"
      || Number(request.protocolVersion) !== PROTOCOL_VERSION
    ) {
      return;
    }
    const cacheKey = `${request.method === "bridge.connect" ? "connect" : sessionId}:${request.id}`;
    if (responseCache.has(cacheKey)) {
      post(responseCache.get(cacheKey));
      return;
    }

    let response;
    try {
      if (request.method !== "bridge.connect" && !connected) {
        throw new host.HostError("BRIDGE_NOT_CONNECTED", "WebView 尚未与 UXP Host 建立连接");
      }
      if (request.method !== "bridge.connect" && request.sessionId !== sessionId) {
        throw new host.HostError("BRIDGE_SESSION_MISMATCH", "WebView 会话已经失效，请重新连接");
      }
      const result = await dispatch(request.method, request.params || {});
      response = {
        channel: CHANNEL,
        protocolVersion: PROTOCOL_VERSION,
        sender: "uxp",
        kind: "response",
        id: request.id,
        result,
        sessionId,
      };
    } catch (error) {
      response = {
        channel: CHANNEL,
        protocolVersion: PROTOCOL_VERSION,
        sender: "uxp",
        kind: "response",
        id: request.id,
        error: host.utils.serializeError(error),
        sessionId,
      };
    }

    responseCache.set(cacheKey, response);
    if (responseCache.size > 300) responseCache.delete(responseCache.keys().next().value);
    post(response);
  }

  resizeWebview();
  window.addEventListener("resize", resizeWebview);
  window.addEventListener("message", handleBridgeMessage);

  webview.addEventListener("loadstop", () => {
    connected = false;
    responseCache.clear();
  });

  webview.addEventListener("loaderror", (event) => {
    connected = false;
    console.error(`Overlayer WebView load failed: ${event.message || event.code || "unknown error"}`);
  });

  window.setInterval(() => {
    const selection = host.photoshop.getSelectionSummary();
    const serialized = JSON.stringify(selection);
    if (serialized === lastSelection) return;
    lastSelection = serialized;
    emit("selection.changed", selection);
  }, 750);

  window.setInterval(() => {
    const current = hostTheme();
    if (current === lastHostTheme) return;
    lastHostTheme = current;
    emit("theme.changed", { hostTheme: current });
  }, 750);
})(globalThis);
