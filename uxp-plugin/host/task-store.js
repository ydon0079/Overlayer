(function bootstrapTaskStore(global) {
  "use strict";

  const host = global.OverlayerHost;
  const { storage } = require("uxp");
  const DIRECTORY_NAME = "overlayer-active-tasks";
  let folderPromise = null;

  function safeId(value) {
    const id = String(value || "");
    if (!/^[a-z0-9_-]{8,120}$/i.test(id)) {
      throw new host.HostError("INVALID_TASK_ID", "任务 ID 无效");
    }
    return id;
  }

  function assertDimensions(widthValue, heightValue, label) {
    const width = Number(widthValue);
    const height = Number(heightValue);
    if (
      !Number.isInteger(width)
      || !Number.isInteger(height)
      || width <= 0
      || height <= 0
      || width > host.limits.maxImageEdge
      || height > host.limits.maxImageEdge
      || width * height > host.limits.maxSelectionPixels
    ) {
      throw new host.HostError("INVALID_IMAGE_DIMENSIONS", `${label || "任务图片"}尺寸无效`);
    }
    return { width, height };
  }

  async function folder() {
    if (folderPromise) return folderPromise;
    folderPromise = (async () => {
      try {
        if (!storage || !storage.localFileSystem) return null;
        const data = await storage.localFileSystem.getDataFolder();
        try { return await data.getEntry(DIRECTORY_NAME); }
        catch (_) { return data.createFolder(DIRECTORY_NAME); }
      } catch (_) {
        return null;
      }
    })();
    return folderPromise;
  }

  async function entry(name) {
    const current = await folder();
    if (!current) return null;
    try { return await current.getEntry(name); }
    catch (_) { return null; }
  }

  async function write(name, value, format) {
    const current = await folder();
    if (!current) return false;
    const file = await current.createFile(name, { overwrite: true });
    await file.write(value, { format });
    return true;
  }

  async function read(name, format) {
    const file = await entry(name);
    if (!file) return null;
    return file.read({ format });
  }

  async function removeFile(name) {
    const file = await entry(name);
    if (!file) return false;
    try { await file.delete(); return true; }
    catch (_) { return false; }
  }

  function taskSnapshot(task, input) {
    return {
      id: task.id,
      createdAt: task.createdAt,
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
      transport: task.transport,
      generationId: task.generationId,
      deadlineAt: task.deadlineAt,
      input: {
        providerId: input.providerId,
        model: input.model,
        prompt: input.prompt,
        outputResolution: input.outputResolution,
        aspectMode: input.aspectMode,
        aspectRatio: input.aspectRatio,
        quality: input.quality,
        timeout: input.timeout,
      },
    };
  }

  function captureSnapshot(capture) {
    return {
      documentId: capture.documentId,
      documentWidth: capture.documentWidth,
      documentHeight: capture.documentHeight,
      documentTitle: capture.documentTitle,
      anchorLayerId: capture.anchorLayerId,
      bounds: capture.bounds,
      width: capture.width,
      height: capture.height,
      components: capture.components,
      colorProfile: capture.colorProfile,
      maskColorProfile: capture.maskColorProfile,
    };
  }

  async function saveRemote(task, capture, input) {
    const id = safeId(task.id);
    const captureSize = assertDimensions(capture.width, capture.height, "选区蒙版");
    if (!(capture.mask instanceof Uint8Array) || capture.mask.byteLength !== captureSize.width * captureSize.height) {
      throw new host.HostError("INVALID_SELECTION_MASK", "无法保存远程任务：选区蒙版无效");
    }
    const maskName = `${id}.mask.bin`;
    const jsonName = `${id}.json`;
    const formats = storage.formats || { binary: "binary", utf8: "utf8" };
    if (!await write(maskName, capture.mask, formats.binary)) return { persisted: false };
    const record = {
      version: 1,
      savedAt: Date.now(),
      task: taskSnapshot(task, input),
      capture: captureSnapshot(capture),
      files: { mask: maskName, result: null },
      result: null,
    };
    await write(jsonName, JSON.stringify(record), formats.utf8);
    return { persisted: true };
  }

  async function saveReady(task, capture, result, input) {
    const saved = await saveRemote(task, capture, input);
    if (!saved.persisted) return saved;
    const id = safeId(task.id);
    const resultSize = assertDimensions(result.width, result.height, "生成结果");
    const components = Number(result.components);
    if (
      ![3, 4].includes(components)
      || !(result.pixels instanceof Uint8Array)
      || result.pixels.byteLength !== resultSize.width * resultSize.height * components
      || result.pixels.byteLength > host.limits.maxResultBytes
    ) {
      throw new host.HostError("INVALID_RESULT_PIXELS", "无法保存生成结果：像素数据无效");
    }
    const formats = storage.formats || { binary: "binary", utf8: "utf8" };
    const resultName = `${id}.result.bin`;
    await write(resultName, result.pixels, formats.binary);
    const recordText = await read(`${id}.json`, formats.utf8);
    const record = JSON.parse(String(recordText || "{}"));
    record.savedAt = Date.now();
    record.files.result = resultName;
    record.result = {
      width: result.width,
      height: result.height,
      components: result.components,
      colorProfile: result.colorProfile,
      sourceWidth: result.sourceWidth,
      sourceHeight: result.sourceHeight,
    };
    await write(`${id}.json`, JSON.stringify(record), formats.utf8);
    return { persisted: true };
  }

  function bytes(value) {
    if (value instanceof Uint8Array) return new Uint8Array(value);
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (value && value.buffer instanceof ArrayBuffer) {
      return new Uint8Array(value.buffer, value.byteOffset || 0, value.byteLength);
    }
    return null;
  }

  async function loadRecord(file, formats) {
    const text = await file.read({ format: formats.utf8 });
    const record = JSON.parse(String(text || "{}"));
    const id = safeId(record && record.task && record.task.id);
    if (record.version !== 1 || !record.files || record.files.mask !== `${id}.mask.bin`) {
      throw new host.HostError("INVALID_TASK_RECORD", `任务 ${id} 的恢复记录无效`);
    }
    const capture = record.capture || {};
    const captureSize = assertDimensions(capture.width, capture.height, "选区蒙版");
    const mask = bytes(await read(record.files && record.files.mask, formats.binary));
    if (!mask || mask.byteLength !== captureSize.width * captureSize.height) {
      throw new host.HostError("INVALID_SELECTION_MASK", `任务 ${id} 的选区蒙版已损坏`);
    }
    let result = null;
    if (record.result && record.files && record.files.result) {
      if (record.files.result !== `${id}.result.bin`) {
        throw new host.HostError("INVALID_TASK_RECORD", `任务 ${id} 的结果记录无效`);
      }
      const resultSize = assertDimensions(record.result.width, record.result.height, "生成结果");
      if (![3, 4].includes(Number(record.result.components))) {
        throw new host.HostError("INVALID_RESULT_PIXELS", `任务 ${id} 的生成结果通道数无效`);
      }
      const pixels = bytes(await read(record.files.result, formats.binary));
      const expected = resultSize.width * resultSize.height * Number(record.result.components);
      if (!pixels || pixels.byteLength !== expected || pixels.byteLength > host.limits.maxResultBytes) {
        throw new host.HostError("INVALID_RESULT_PIXELS", `任务 ${id} 的生成结果已损坏`);
      }
      result = { ...record.result, pixels };
    }
    return {
      task: record.task,
      input: record.task.input,
      capture: { ...capture, pixels: new Uint8Array(0), mask },
      result,
    };
  }

  async function loadAll() {
    const current = await folder();
    if (!current) return [];
    const formats = storage.formats || { binary: "binary", utf8: "utf8" };
    let entries;
    try { entries = await current.getEntries(); }
    catch (_) { return []; }
    const records = [];
    for (const file of entries.filter((item) => item && item.name && item.name.endsWith(".json"))) {
      try { records.push(await loadRecord(file, formats)); }
      catch (_) {
        const id = String(file.name).replace(/\.json$/, "");
        await remove(id);
      }
    }
    return records;
  }

  async function remove(taskId) {
    let id;
    try { id = safeId(taskId); }
    catch (_) { return false; }
    const results = await Promise.all([
      removeFile(`${id}.json`),
      removeFile(`${id}.mask.bin`),
      removeFile(`${id}.result.bin`),
    ]);
    return results.some(Boolean);
  }

  host.taskStore = { loadAll, saveRemote, saveReady, remove };
})(globalThis);
