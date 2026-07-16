(function bootstrapTaskManager(global) {
  "use strict";

  const host = global.OverlayerHost;
  const tasks = new Map();
  const HISTORY_KEY = "overlayer.history.v1";
  const HISTORY_LIMIT = 200;
  const RECENT_TASK_LIMIT = 50;
  const historyRecords = loadHistory();
  let emit = () => undefined;
  let initializePromise = null;

  function loadHistory() {
    try {
      const parsed = JSON.parse(global.localStorage.getItem(HISTORY_KEY) || "[]");
      return Array.isArray(parsed) ? parsed.slice(0, HISTORY_LIMIT) : [];
    } catch (_) {
      return [];
    }
  }

  function saveHistory() {
    try {
      global.localStorage.setItem(HISTORY_KEY, JSON.stringify(historyRecords));
    } catch (_) {
      // Keep an in-memory history when localStorage is unavailable in the host runtime.
    }
  }

  function modelLabel(value) {
    return String(value || "Generation Model");
  }

  function normalizeOutputResolution(value) {
    return ["1K", "2K", "4K"].includes(value) ? value : "1K";
  }

  function providerName(providerId) {
    const match = host.providers.list().find((item) => item.id === providerId);
    return match ? match.name : String(providerId || "API");
  }

  function publicTask(task) {
    return {
      id: task.id,
      status: task.status,
      progress: task.progress,
      stage: task.stage || "",
      model: task.model,
      modelValue: task.modelValue,
      providerId: task.providerId,
      prompt: task.prompt,
      size: task.size,
      outputResolution: task.outputResolution,
      aspectMode: task.aspectMode,
      aspectRatio: task.aspectRatio,
      quality: task.quality,
      error: [task.error, task.persistenceWarning].filter(Boolean).join("；") || null,
      transport: task.transport || null,
      recoverable: task.status === "paused",
      createdAt: task.createdAt,
      completedAt: task.completedAt || null,
      time: host.utils.formatDateTime(task.createdAt),
    };
  }

  function list() {
    return Array.from(tasks.values())
      .sort((left, right) => right.createdAt - left.createdAt)
      .map(publicTask);
  }

  function history() {
    return historyRecords.map((record) => ({
      ...record,
      time: host.utils.formatDateTime(record.completedAt),
    }));
  }

  function clearHistory() {
    const cleared = historyRecords.length;
    historyRecords.splice(0, historyRecords.length);
    saveHistory();
    notifyHistory();
    return { cleared, count: 0, limit: HISTORY_LIMIT };
  }

  function notify() {
    emit("tasks.changed", list());
  }

  function notifyHistory() {
    emit("history.changed", history());
  }

  function update(task, patch) {
    Object.assign(task, patch);
    notify();
  }

  function setEmitter(next) {
    emit = typeof next === "function" ? next : () => undefined;
  }

  function recordHistory(task) {
    if (historyRecords.some((record) => record.taskId === task.id)) return;
    historyRecords.unshift({
      id: host.utils.makeId("history"),
      taskId: task.id,
      completedAt: task.completedAt || Date.now(),
      status: task.status,
      model: task.model,
      modelValue: task.modelValue,
      providerId: task.providerId,
      prompt: task.prompt,
      size: task.size,
      outputResolution: task.outputResolution,
      aspectMode: task.aspectMode,
      aspectRatio: task.aspectRatio,
      quality: task.quality,
      timeout: task.timeout,
      error: task.error || null,
    });
    historyRecords.splice(HISTORY_LIMIT);
    saveHistory();
    notifyHistory();
  }

  function pruneTerminalTasks() {
    const terminal = Array.from(tasks.values())
      .filter((task) => ["inserted", "failed", "cancelled"].includes(task.status))
      .sort((left, right) => (right.completedAt || right.createdAt) - (left.completedAt || left.createdAt));
    for (const task of terminal.slice(RECENT_TASK_LIMIT)) tasks.delete(task.id);
    if (terminal.length > RECENT_TASK_LIMIT) notify();
  }

  function releaseTaskResources(task) {
    host.resources.release(task.resultResourceId);
    host.resources.release(task.captureResourceId);
    task.resultResourceId = null;
    task.captureResourceId = null;
  }

  async function removePersistedTask(task) {
    try { await host.taskStore.remove(task.id); }
    catch (_) { /* terminal task state is still valid even if private-file cleanup fails */ }
  }

  async function persistRemoteTask(task, capture) {
    try {
      const result = await host.taskStore.saveRemote(task, capture, task.input);
      task.persistenceWarning = result.persisted ? null : "当前运行环境无法保存任务恢复信息";
    } catch (error) {
      task.persistenceWarning = `任务恢复信息保存失败：${host.utils.errorMessage(error)}`;
    }
  }

  async function persistReadyTask(task, capture, result) {
    try {
      const saved = await host.taskStore.saveReady(task, capture, result, task.input);
      task.persistenceWarning = saved.persisted ? null : "当前运行环境无法保存待回传结果";
    } catch (error) {
      task.persistenceWarning = `生成结果恢复信息保存失败：${host.utils.errorMessage(error)}`;
    }
  }

  function layerName(task, timestamp) {
    const model = String(task.modelValue || task.model || "generation")
      .replace(/[\r\n\t]+/g, " ")
      .trim()
      .slice(0, 160) || "generation";
    return `Overlayer · ${model} · ${host.utils.formatCompactTimestamp(timestamp)}`;
  }

  function createResultResource(payload, transport) {
    return host.resources.create("generation-result", payload, {
      width: payload.width,
      height: payload.height,
      components: payload.components,
      byteLength: payload.pixels.byteLength,
      transport,
    }, Infinity);
  }

  async function buildRemoteResult(task, settings, capture, input) {
    let created;
    if (task.generationId) {
      update(task, { transport: "provider-api", progress: Math.max(28, task.progress || 0), stage: "恢复远程任务查询" });
      created = { generation_id: task.generationId, status: "running", progress: null, poll_after_ms: 300 };
    } else {
      update(task, { transport: "provider-api", progress: 28, stage: `编码并提交 ${providerName(task.providerId)}` });
      created = await host.api.createGeneration(settings, capture, input, task.id, task.controller.signal);
      task.generationId = created.generation_id;
      if (!task.generationId) {
        throw new host.HostError("INVALID_API_RESPONSE", "API 未返回 generation_id");
      }
      task.deadlineAt = Date.now() + Number(task.timeout) * 60 * 1000;
      await persistRemoteTask(task, capture);
    }
    const deadline = Number(task.deadlineAt) || (Date.now() + Number(task.timeout) * 60 * 1000);
    let state = created;
    while (!["succeeded", "failed", "cancelled"].includes(state.status)) {
      if (task.controller.signal.aborted) throw new host.HostError("CANCELLED", "任务已取消");
      if (Date.now() >= deadline) throw new host.HostError("GENERATION_TIMEOUT", "生成任务等待超时");
      const remoteProgress = typeof state.progress === "number"
        ? Math.round(Math.max(0, Math.min(1, state.progress)) * 60) + 25
        : Math.min(85, task.progress + 2);
      update(task, { status: "generating", progress: remoteProgress, stage: "模型生成中" });
      await host.utils.sleep(Math.max(300, Math.min(5000, Number(state.poll_after_ms) || 1000)), task.controller.signal);
      state = await host.api.getGeneration(settings, task.generationId, task.controller.signal);
    }
    if (state.status === "cancelled") throw new host.HostError("CANCELLED", "远程任务已取消");
    if (state.status === "failed") {
      const apiError = state.error || {};
      throw new host.HostError(apiError.code || "GENERATION_FAILED", apiError.message || "模型生成失败");
    }
    update(task, {
      progress: 90,
      stage: ["grsai", "kie"].includes(task.providerId) ? "下载生成结果" : "解析生成结果",
    });
    return host.api.downloadResult(
      settings,
      task.generationId,
      state.output,
      { width: capture.width, height: capture.height },
      task.controller.signal,
    );
  }

  async function run(task, input, recoveredCapture) {
    try {
      let capture = recoveredCapture || null;
      if (!capture) {
        update(task, { status: "generating", progress: 8, stage: "捕获选区" });
        const captured = await host.photoshop.captureSelection();
        task.captureResourceId = captured.resourceId;
        capture = host.resources.get(captured.resourceId, "selection-capture").payload;
        task.size = `${capture.width} × ${capture.height}`;
        update(task, { progress: 24, stage: "选区已捕获", size: task.size });
      } else {
        update(task, { status: "generating", progress: Math.max(24, task.progress || 0), stage: "恢复远程任务" });
      }

      const settings = await host.settings.read({ providerId: task.providerId, includeToken: true });
      if (!settings.token) {
        throw new host.HostError("PROVIDER_CREDENTIAL_MISSING", `请先在设置中保存 ${providerName(task.providerId)} API Key`);
      }
      task.transport = "provider-api";
      const result = await buildRemoteResult(task, settings, capture, input);
      if (task.controller.signal.aborted) throw new host.HostError("CANCELLED", "任务已取消");

      task.resultResourceId = createResultResource(result, task.transport);
      await persistReadyTask(task, capture, result);
      await host.api.cleanupGeneration(settings, task.generationId);
      update(task, { progress: 96, stage: "回传 Photoshop" });
      try {
        const writebackAt = Date.now();
        const inserted = await host.photoshop.insertResult(
          task.resultResourceId,
          task.captureResourceId,
          layerName(task, writebackAt),
        );
        update(task, {
          status: "inserted",
          progress: 100,
          stage: "已自动回传",
          layerId: inserted.layerId,
          completedAt: writebackAt,
        });
        recordHistory(task);
        releaseTaskResources(task);
        await removePersistedTask(task);
        pruneTerminalTasks();
      } catch (error) {
        if (error && error.code === "TARGET_DOCUMENT_NOT_ACTIVE") {
          update(task, {
            status: "ready-to-insert",
            progress: 100,
            stage: "等待回传",
            error: error.message,
          });
          return;
        }
        throw error;
      }
    } catch (error) {
      const recoverable = task.generationId && [
        "GENERATION_TIMEOUT",
        "NETWORK_TIMEOUT",
        "NETWORK_ERROR",
        "PROVIDER_CREDENTIAL_MISSING",
      ].includes(error && error.code);
      if (recoverable && !task.controller.signal.aborted) {
        update(task, {
          status: "paused",
          progress: Math.max(25, task.progress || 0),
          stage: "查询已暂停",
          error: `${host.utils.errorMessage(error)}；远程任务信息已保留，可继续查询`,
          completedAt: null,
        });
        await persistRemoteTask(task, host.resources.get(task.captureResourceId, "selection-capture").payload);
        notify();
        return;
      }
      if ((error && error.code === "CANCELLED") || task.controller.signal.aborted) {
        update(task, { status: "cancelled", progress: 0, stage: "已取消", error: null, completedAt: Date.now() });
      } else {
        update(task, {
          status: "failed",
          progress: 0,
          stage: "任务失败",
          error: host.utils.errorMessage(error),
          completedAt: Date.now(),
        });
      }
      recordHistory(task);
      releaseTaskResources(task);
      await removePersistedTask(task);
      pruneTerminalTasks();
    }
  }

  function create(input) {
    const selection = host.photoshop.getSelectionSummary();
    if (selection.state !== "ready") {
      throw new host.HostError("NO_SELECTION", selection.detail || "请先创建选区");
    }
    const providerId = String(input.providerId || "grsai").trim();
    if (!host.providers.list().some((provider) => provider.id === providerId)) {
      throw new host.HostError("INVALID_PROVIDER", `不支持的 API 供应商：${providerId}`);
    }
    const modelValue = String(input.model || "").trim();
    if (!modelValue || modelValue.length > 200) {
      throw new host.HostError("INVALID_MODEL_ID", "请选择有效的生成模型");
    }
    const prompt = String(input.prompt || "").trim();
    if (!prompt) throw new host.HostError("EMPTY_PROMPT", "Prompt 不能为空");
    if (prompt.length > host.limits.maxPromptLength) {
      throw new host.HostError("PROMPT_TOO_LONG", `Prompt 不能超过 ${host.limits.maxPromptLength} 个字符`);
    }
    const timeout = ["5", "10", "20"].includes(String(input.timeout)) ? String(input.timeout) : "10";
    const createdAt = Date.now();
    const normalizedInput = {
      ...input,
      providerId,
      model: modelValue,
      prompt,
      timeout,
      outputResolution: normalizeOutputResolution(input.outputResolution),
      aspectRatio: String(input.aspectRatio || "1:1").slice(0, 16),
      quality: input.quality ? String(input.quality).slice(0, 32) : null,
    };
    const task = {
      id: host.utils.makeId("task"),
      createdAt,
      status: "queued",
      progress: 2,
      stage: "等待捕获",
      model: modelLabel(modelValue),
      modelValue,
      providerId,
      prompt,
      size: `${selection.width} × ${selection.height}`,
      error: null,
      controller: new AbortController(),
      captureResourceId: null,
      resultResourceId: null,
      generationId: null,
      transport: null,
      outputResolution: normalizedInput.outputResolution,
      aspectMode: input.aspectMode || "selection",
      aspectRatio: normalizedInput.aspectRatio,
      quality: normalizedInput.quality,
      timeout,
      deadlineAt: null,
      input: normalizedInput,
    };
    tasks.set(task.id, task);
    notify();
    Promise.resolve().then(() => run(task, normalizedInput));
    return publicTask(task);
  }

  async function cancel(id) {
    const task = tasks.get(id);
    if (!task) throw new host.HostError("TASK_NOT_FOUND", "任务不存在");
    if (!["queued", "generating", "paused"].includes(task.status)) return { cancelled: false };
    if (task.resultResourceId) return { cancelled: false };
    if (task.controller) task.controller.abort();
    if (task.generationId) {
      try {
        const settings = await host.settings.read({ providerId: task.providerId, includeToken: true });
        await host.api.cancelGeneration(settings, task.generationId);
      } catch (_) {
        // Local cancellation remains authoritative when the provider has no cancel endpoint.
      }
    }
    update(task, { status: "cancelled", progress: 0, stage: "已取消", error: null, completedAt: Date.now() });
    recordHistory(task);
    releaseTaskResources(task);
    await removePersistedTask(task);
    pruneTerminalTasks();
    return { cancelled: true };
  }

  async function insert(id) {
    const task = tasks.get(id);
    if (!task) throw new host.HostError("TASK_NOT_FOUND", "任务不存在");
    if (!task.resultResourceId || !task.captureResourceId) {
      throw new host.HostError("RESULT_NOT_READY", "任务结果尚未准备好");
    }
    update(task, { status: "generating", progress: 98, stage: "正在回传", error: null });
    try {
      const writebackAt = Date.now();
      const inserted = await host.photoshop.insertResult(
        task.resultResourceId,
        task.captureResourceId,
        layerName(task, writebackAt),
      );
      update(task, {
        status: "inserted",
        progress: 100,
        stage: "已回传",
        layerId: inserted.layerId,
        error: null,
        completedAt: writebackAt,
      });
      recordHistory(task);
      releaseTaskResources(task);
      await removePersistedTask(task);
      pruneTerminalTasks();
      return inserted;
    } catch (error) {
      update(task, {
        status: "ready-to-insert",
        progress: 100,
        stage: "等待回传",
        error: host.utils.errorMessage(error),
      });
      throw error;
    }
  }

  async function resume(id) {
    const task = tasks.get(id);
    if (!task) throw new host.HostError("TASK_NOT_FOUND", "任务不存在");
    if (task.status !== "paused" || !task.generationId || !task.captureResourceId) {
      throw new host.HostError("TASK_NOT_RESUMABLE", "当前任务无法继续查询");
    }
    task.controller = new AbortController();
    task.deadlineAt = Date.now() + Number(task.timeout) * 60 * 1000;
    task.error = null;
    const capture = host.resources.get(task.captureResourceId, "selection-capture").payload;
    await persistRemoteTask(task, capture);
    update(task, { status: "queued", progress: Math.max(25, task.progress || 0), stage: "准备继续查询" });
    Promise.resolve().then(() => run(task, task.input, capture));
    return publicTask(task);
  }

  function restoreTask(record) {
    const snapshot = record.task || {};
    const input = record.input || snapshot.input || {};
    if (!snapshot.id || !snapshot.generationId || !record.capture) return null;
    if (!host.providers.list().some((provider) => provider.id === snapshot.providerId)) return null;
    const task = {
      ...snapshot,
      status: record.result ? "ready-to-insert" : "queued",
      progress: record.result ? 100 : 28,
      stage: record.result ? "等待回传" : "等待恢复查询",
      error: record.result ? "请切回生成任务对应的原文档后回传" : null,
      completedAt: null,
      controller: new AbortController(),
      captureResourceId: null,
      resultResourceId: null,
      input,
    };
    task.captureResourceId = host.resources.create("selection-capture", record.capture, {
      documentId: record.capture.documentId,
      bounds: record.capture.bounds,
      width: record.capture.width,
      height: record.capture.height,
      components: record.capture.components,
      byteLength: record.capture.mask.byteLength,
    }, Infinity);
    if (record.result) task.resultResourceId = createResultResource(record.result, task.transport || "provider-api");
    return task;
  }

  async function initialize() {
    if (initializePromise) return initializePromise;
    initializePromise = (async () => {
      const records = await host.taskStore.loadAll();
      for (const record of records) {
        const task = restoreTask(record);
        if (!task || tasks.has(task.id)) continue;
        tasks.set(task.id, task);
        if (record.result) {
          Promise.resolve().then(() => insert(task.id).catch(() => undefined));
        } else {
          const capture = host.resources.get(task.captureResourceId, "selection-capture").payload;
          if (Number(task.deadlineAt) > Date.now()) {
            Promise.resolve().then(() => run(task, task.input, capture));
          } else {
            update(task, {
              status: "paused",
              stage: "查询已暂停",
              error: "原等待时间已到；远程任务信息仍保留，可继续查询",
            });
          }
        }
      }
      notify();
      return { restored: records.length };
    })();
    return initializePromise;
  }

  host.tasks = {
    list,
    history,
    clearHistory,
    create,
    cancel,
    resume,
    insert,
    initialize,
    setEmitter,
    HISTORY_LIMIT,
    RECENT_TASK_LIMIT,
  };
})(globalThis);
