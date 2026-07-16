(function bootstrapPhotoshopAdapter(global) {
  "use strict";

  const host = global.OverlayerHost;
  const photoshop = require("photoshop");
  const { app, core, imaging, constants } = photoshop;
  let modalChain = Promise.resolve();

  try { core.setExecutionMode({ enableErrorStacktraces: true }); }
  catch (_) { /* older compatible hosts do not expose this helper */ }

  function numberValue(value) {
    if (typeof value === "number") return value;
    if (value && typeof value.value === "number") return value.value;
    const converted = Number(value);
    return Number.isFinite(converted) ? converted : 0;
  }

  function normalizeBounds(value) {
    const left = Math.round(numberValue(value && value.left));
    const top = Math.round(numberValue(value && value.top));
    const rightValue = value && value.right !== undefined
      ? numberValue(value.right)
      : left + numberValue(value && value.width);
    const bottomValue = value && value.bottom !== undefined
      ? numberValue(value.bottom)
      : top + numberValue(value && value.height);
    const right = Math.round(rightValue);
    const bottom = Math.round(bottomValue);
    return {
      left,
      top,
      right,
      bottom,
      width: Math.max(0, right - left),
      height: Math.max(0, bottom - top),
    };
  }

  function findDocument(documentId) {
    for (const document of app.documents) {
      if (document.id === documentId) return document;
    }
    return null;
  }

  function findLayerById(layers, layerId) {
    if (!layers || layerId === null || layerId === undefined) return null;
    for (const layer of layers) {
      if (layer.id === layerId) return layer;
      const nested = findLayerById(layer.layers, layerId);
      if (nested) return nested;
    }
    return null;
  }

  function getSelectionSummary() {
    try {
      if (!app.documents || app.documents.length === 0) {
        return { state: "no-document", label: "没有打开的文档", detail: "请先打开 Photoshop 文档" };
      }
      const document = app.activeDocument;
      const selectionBounds = document.selection && document.selection.bounds;
      if (!selectionBounds) {
        return {
          state: "no-selection",
          label: "尚未创建选区",
          detail: document.title || document.name || "当前文档",
          documentId: document.id,
        };
      }
      const raw = normalizeBounds(selectionBounds);
      const documentWidth = Math.round(numberValue(document.width));
      const documentHeight = Math.round(numberValue(document.height));
      const bounds = {
        left: Math.max(0, Math.min(documentWidth, raw.left)),
        top: Math.max(0, Math.min(documentHeight, raw.top)),
        right: Math.max(0, Math.min(documentWidth, raw.right)),
        bottom: Math.max(0, Math.min(documentHeight, raw.bottom)),
      };
      bounds.width = Math.max(0, bounds.right - bounds.left);
      bounds.height = Math.max(0, bounds.bottom - bounds.top);
      if (!bounds.width || !bounds.height) {
        return {
          state: "no-selection",
          label: "选区不在画布内",
          detail: document.title || document.name || "当前文档",
          documentId: document.id,
        };
      }
      const pixelCount = bounds.width * bounds.height;
      if (
        bounds.width > host.limits.maxImageEdge
        || bounds.height > host.limits.maxImageEdge
        || pixelCount > host.limits.maxSelectionPixels
      ) {
        return {
          state: "selection-too-large",
          label: "选区过大",
          detail: `当前 ${bounds.width} × ${bounds.height} px；请选择不超过 1678 万像素、单边不超过 ${host.limits.maxImageEdge} px 的区域`,
          width: bounds.width,
          height: bounds.height,
          bounds,
          documentId: document.id,
        };
      }
      return {
        state: "ready",
        label: "当前选区",
        detail: `${bounds.width} × ${bounds.height} px`,
        width: bounds.width,
        height: bounds.height,
        bounds,
        documentId: document.id,
        documentWidth,
        documentHeight,
        documentTitle: document.title || document.name || "当前文档",
        anchorLayerId: document.activeLayers && document.activeLayers[0]
          ? document.activeLayers[0].id
          : null,
      };
    } catch (error) {
      return { state: "error", label: "无法读取选区", detail: host.utils.errorMessage(error) };
    }
  }

  async function waitUntilAvailable() {
    const started = Date.now();
    while (typeof core.isModal === "function" && core.isModal()) {
      if (Date.now() - started > 30000) {
        throw new host.HostError("PHOTOSHOP_BUSY", "Photoshop 正在执行其他操作，请稍后重试");
      }
      await host.utils.sleep(50);
    }
  }

  function runModal(commandName, callback, options) {
    const next = modalChain.catch(() => undefined).then(async () => {
      await waitUntilAvailable();
      return core.executeAsModal(async (executionContext) => {
        let suspensionId = null;
        if (options && options.suspendHistory && options.documentId) {
          try {
            suspensionId = await executionContext.hostControl.suspendHistory({
              documentID: options.documentId,
              name: commandName,
            });
          } catch (_) {
            suspensionId = null;
          }
        }
        try {
          return await callback(executionContext);
        } finally {
          if (suspensionId) {
            await executionContext.hostControl.resumeHistory(suspensionId);
          }
        }
      }, { commandName });
    });
    modalChain = next;
    return next;
  }

  function copyAligned(source, sourceWidth, sourceHeight, components, actualBounds, desiredBounds) {
    const expectedLength = desiredBounds.width * desiredBounds.height * components;
    if (
      sourceWidth === desiredBounds.width &&
      sourceHeight === desiredBounds.height &&
      source.length === expectedLength
    ) {
      return new Uint8Array(source);
    }

    const output = new Uint8Array(expectedLength);
    const offsetX = Math.round(numberValue(actualBounds.left) - desiredBounds.left);
    const offsetY = Math.round(numberValue(actualBounds.top) - desiredBounds.top);
    for (let sourceY = 0; sourceY < sourceHeight; sourceY += 1) {
      const targetY = sourceY + offsetY;
      if (targetY < 0 || targetY >= desiredBounds.height) continue;
      for (let sourceX = 0; sourceX < sourceWidth; sourceX += 1) {
        const targetX = sourceX + offsetX;
        if (targetX < 0 || targetX >= desiredBounds.width) continue;
        const sourceIndex = (sourceY * sourceWidth + sourceX) * components;
        const targetIndex = (targetY * desiredBounds.width + targetX) * components;
        for (let component = 0; component < components; component += 1) {
          output[targetIndex + component] = source[sourceIndex + component];
        }
      }
    }
    return output;
  }

  function convertToUint8(data, componentSize) {
    if (componentSize === 8 && data instanceof Uint8Array) return data;
    const output = new Uint8Array(data.length);
    const divisor = componentSize === 16 ? 32768 : 1;
    for (let index = 0; index < data.length; index += 1) {
      const normalized = componentSize === 32 ? data[index] * 255 : (data[index] * 255) / divisor;
      output[index] = Math.max(0, Math.min(255, Math.round(normalized)));
    }
    return output;
  }

  async function readImageResult(result, desiredBounds) {
    const imageData = result.imageData;
    if (!imageData) throw new host.HostError("PIXELS_UNAVAILABLE", "Photoshop 未返回图像数据");
    try {
      if (imageData.componentSize !== 8) {
        throw new host.HostError("UNSUPPORTED_COMPONENT_SIZE", `仅支持 8 位图像，当前为 ${imageData.componentSize} 位`);
      }
      const data = convertToUint8(
        await imageData.getData({ chunky: true, fullRange: false }),
        imageData.componentSize,
      );
      const components = imageData.components;
      if (components !== 3 && components !== 4) {
        throw new host.HostError("UNSUPPORTED_PIXEL_FORMAT", `仅支持 RGB/RGBA，当前通道数为 ${components}`);
      }
      return {
        pixels: copyAligned(
          data,
          imageData.width,
          imageData.height,
          components,
          normalizeBounds(result.sourceBounds || desiredBounds),
          desiredBounds,
        ),
        components,
        colorProfile: imageData.colorProfile || "sRGB IEC61966-2.1",
      };
    } finally {
      imageData.dispose();
    }
  }

  async function readMaskResult(result, desiredBounds) {
    const imageData = result.imageData;
    if (!imageData) throw new host.HostError("SELECTION_UNAVAILABLE", "Photoshop 未返回选区蒙版");
    try {
      const data = convertToUint8(
        await imageData.getData({ chunky: true, fullRange: false }),
        imageData.componentSize,
      );
      return {
        mask: copyAligned(
          data,
          imageData.width,
          imageData.height,
          1,
          normalizeBounds(result.sourceBounds || desiredBounds),
          desiredBounds,
        ),
        colorProfile: imageData.colorProfile || "Gray Gamma 2.2",
      };
    } finally {
      imageData.dispose();
    }
  }

  async function captureSelection() {
    const summary = getSelectionSummary();
    if (summary.state !== "ready") {
      throw new host.HostError("NO_SELECTION", summary.detail || "请先创建选区");
    }
    const document = findDocument(summary.documentId);
    if (!document || app.activeDocument.id !== summary.documentId) {
      throw new host.HostError("DOCUMENT_CHANGED", "捕获前活动文档已发生变化");
    }

    const captured = await runModal("Overlayer 捕获选区", async () => {
      const latest = getSelectionSummary();
      if (latest.state !== "ready" || latest.documentId !== summary.documentId) {
        throw new host.HostError("SELECTION_CHANGED", "选区在捕获前发生了变化，请重新生成");
      }
      const bounds = latest.bounds;
      const [pixelsResult, maskResult] = await Promise.all([
        imaging.getPixels({
          documentID: latest.documentId,
          sourceBounds: bounds,
          colorSpace: "RGB",
          colorProfile: "sRGB IEC61966-2.1",
          componentSize: 8,
          applyAlpha: false,
        }),
        imaging.getSelection({
          documentID: latest.documentId,
          sourceBounds: bounds,
        }),
      ]);
      const image = await readImageResult(pixelsResult, bounds);
      const selection = await readMaskResult(maskResult, bounds);
      return { latest, image, selection };
    }, { suspendHistory: false });

    const payload = {
      documentId: captured.latest.documentId,
      documentWidth: captured.latest.documentWidth,
      documentHeight: captured.latest.documentHeight,
      documentTitle: captured.latest.documentTitle,
      anchorLayerId: captured.latest.anchorLayerId,
      bounds: captured.latest.bounds,
      width: captured.latest.width,
      height: captured.latest.height,
      components: captured.image.components,
      colorProfile: captured.image.colorProfile,
      pixels: captured.image.pixels,
      mask: captured.selection.mask,
      maskColorProfile: captured.selection.colorProfile,
    };
    const resourceId = host.resources.create("selection-capture", payload, {
      documentId: payload.documentId,
      bounds: payload.bounds,
      width: payload.width,
      height: payload.height,
      components: payload.components,
      byteLength: payload.pixels.byteLength + payload.mask.byteLength,
    }, Infinity);
    return { resourceId, snapshot: host.resources.describe(resourceId).metadata };
  }

  async function createMaskImageData(mask, capture) {
    const profiles = [capture.maskColorProfile, "Gray Gamma 2.2", "Generic Gray Profile"]
      .filter((value, index, list) => value && list.indexOf(value) === index);
    let lastError;
    for (const colorProfile of profiles) {
      try {
        return await imaging.createImageDataFromBuffer(mask, {
          width: capture.width,
          height: capture.height,
          components: 1,
          chunky: false,
          colorSpace: "Grayscale",
          colorProfile,
        });
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError;
  }

  async function insertResult(resultResourceId, captureResourceId, label) {
    const result = host.resources.get(resultResourceId, "generation-result").payload;
    const capture = host.resources.get(captureResourceId, "selection-capture").payload;
    if (result.width !== capture.width || result.height !== capture.height) {
      throw new host.HostError("RESULT_SIZE_MISMATCH", "生成结果尺寸与原选区不一致");
    }
    if (result.components !== 3 && result.components !== 4) {
      throw new host.HostError("UNSUPPORTED_PIXEL_FORMAT", "生成结果必须是 RGB 或 RGBA");
    }

    const document = findDocument(capture.documentId);
    if (!document) throw new host.HostError("TARGET_DOCUMENT_CLOSED", "原文档已关闭，无法自动回传");
    if (app.activeDocument.id !== capture.documentId) {
      throw new host.HostError("TARGET_DOCUMENT_NOT_ACTIVE", "请切回生成任务对应的原文档后再回传");
    }
    if (
      Math.round(numberValue(document.width)) !== capture.documentWidth ||
      Math.round(numberValue(document.height)) !== capture.documentHeight
    ) {
      throw new host.HostError("TARGET_CANVAS_CHANGED", "原文档画布尺寸已改变，无法安全回传");
    }

    return runModal("Overlayer 回传生成结果", async () => {
      let layer = null;
      let imageData = null;
      let maskData = null;
      try {
        layer = await document.createPixelLayer({ name: label || "Overlayer 生成结果" });
        const anchorLayer = findLayerById(document.layers, capture.anchorLayerId);
        if (anchorLayer && anchorLayer.id !== layer.id && constants && constants.ElementPlacement) {
          await layer.move(anchorLayer, constants.ElementPlacement.PLACEBEFORE);
        }
        imageData = await imaging.createImageDataFromBuffer(result.pixels, {
          width: result.width,
          height: result.height,
          components: result.components,
          chunky: true,
          colorSpace: "RGB",
          colorProfile: result.colorProfile || "sRGB IEC61966-2.1",
        });
        await imaging.putPixels({
          documentID: document.id,
          layerID: layer.id,
          imageData,
          replace: true,
          targetBounds: { left: capture.bounds.left, top: capture.bounds.top },
        });
        imageData.dispose();
        imageData = null;

        maskData = await createMaskImageData(capture.mask, capture);
        await imaging.putLayerMask({
          documentID: document.id,
          layerID: layer.id,
          kind: "user",
          imageData: maskData,
          replace: true,
          targetBounds: { left: capture.bounds.left, top: capture.bounds.top },
        });
        maskData.dispose();
        maskData = null;
        return { layerId: layer.id, documentId: document.id };
      } catch (error) {
        if (imageData) imageData.dispose();
        if (maskData) maskData.dispose();
        if (layer) {
          try { await layer.delete(); }
          catch (_) { /* preserve the original writeback error */ }
        }
        throw error;
      }
    }, { suspendHistory: true, documentId: document.id });
  }

  host.photoshop = {
    app,
    getSelectionSummary,
    captureSelection,
    insertResult,
    findDocument,
  };
})(globalThis);
