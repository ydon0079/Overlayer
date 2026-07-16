import { Buffer } from "buffer";
import { Jimp } from "jimp";

(function bootstrapImageCodec(global) {
  "use strict";

  const host = global.OverlayerHost;

  function assertDimensions(widthValue, heightValue, label) {
    const width = Number(widthValue);
    const height = Number(heightValue);
    if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
      throw new host.HostError("INVALID_IMAGE_DIMENSIONS", `${label || "图片"}尺寸无效`);
    }
    if (
      width > host.limits.maxImageEdge
      || height > host.limits.maxImageEdge
      || width * height > host.limits.maxSelectionPixels
    ) {
      throw new host.HostError(
        "IMAGE_DIMENSIONS_TOO_LARGE",
        `${label || "图片"}不能超过 1678 万像素，且单边不能超过 ${host.limits.maxImageEdge} px`,
      );
    }
    return { width, height };
  }

  function uint16be(bytes, offset) {
    return (bytes[offset] << 8) | bytes[offset + 1];
  }

  function uint32be(bytes, offset) {
    return ((bytes[offset] * 0x1000000) + (bytes[offset + 1] << 16) + (bytes[offset + 2] << 8) + bytes[offset + 3]) >>> 0;
  }

  function encodedImageDimensions(bytes) {
    if (
      bytes.length >= 24
      && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
      && bytes[12] === 0x49 && bytes[13] === 0x48 && bytes[14] === 0x44 && bytes[15] === 0x52
    ) {
      return { width: uint32be(bytes, 16), height: uint32be(bytes, 20), format: "PNG" };
    }

    if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
      let offset = 2;
      while (offset + 8 < bytes.length) {
        if (bytes[offset] !== 0xff) { offset += 1; continue; }
        while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
        const marker = bytes[offset];
        offset += 1;
        if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
        if (offset + 1 >= bytes.length) break;
        const length = uint16be(bytes, offset);
        if (length < 2 || offset + length > bytes.length) break;
        const isStartOfFrame = (marker >= 0xc0 && marker <= 0xc3)
          || (marker >= 0xc5 && marker <= 0xc7)
          || (marker >= 0xc9 && marker <= 0xcb)
          || (marker >= 0xcd && marker <= 0xcf);
        if (isStartOfFrame && length >= 7) {
          return { width: uint16be(bytes, offset + 5), height: uint16be(bytes, offset + 3), format: "JPEG" };
        }
        offset += length;
      }
    }

    const ascii = (offset, value) => value.split("").every((character, index) => bytes[offset + index] === character.charCodeAt(0));
    if (bytes.length >= 30 && ascii(0, "RIFF") && ascii(8, "WEBP")) {
      if (ascii(12, "VP8X") && bytes.length >= 30) {
        return {
          width: 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16),
          height: 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16),
          format: "WebP",
        };
      }
      if (ascii(12, "VP8 ") && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
        return {
          width: (bytes[26] | (bytes[27] << 8)) & 0x3fff,
          height: (bytes[28] | (bytes[29] << 8)) & 0x3fff,
          format: "WebP",
        };
      }
      if (ascii(12, "VP8L") && bytes[20] === 0x2f && bytes.length >= 25) {
        const bits = bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24);
        return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1, format: "WebP" };
      }
    }
    throw new host.HostError("UNSUPPORTED_RESULT_IMAGE", "生成结果必须是 PNG、JPEG 或 WebP 图片");
  }

  function assertEncodedImage(bytes) {
    if (!(bytes instanceof Uint8Array) || !bytes.byteLength) {
      throw new host.HostError("EMPTY_RESULT_IMAGE", "生成结果图片为空");
    }
    if (bytes.byteLength > host.limits.maxResultBytes) {
      throw new host.HostError("RESULT_IMAGE_TOO_LARGE", `生成结果不能超过 ${Math.round(host.limits.maxResultBytes / 1024 / 1024)}MB`);
    }
    const dimensions = encodedImageDimensions(bytes);
    assertDimensions(dimensions.width, dimensions.height, `${dimensions.format} 生成结果`);
    return dimensions;
  }

  function rgbaPixels(pixels, width, height, components) {
    assertDimensions(width, height, "选区参考图");
    const expected = width * height * components;
    if (!(pixels instanceof Uint8Array) || pixels.byteLength !== expected) {
      throw new host.HostError("INVALID_SOURCE_PIXELS", "选区像素长度与宽高不一致");
    }
    if (components === 4) return new Uint8Array(pixels);
    if (components !== 3) {
      throw new host.HostError("UNSUPPORTED_PIXEL_FORMAT", "参考图必须是 RGB 或 RGBA");
    }
    const output = new Uint8Array(width * height * 4);
    for (let source = 0, target = 0; source < pixels.length; source += 3, target += 4) {
      output[target] = pixels[source];
      output[target + 1] = pixels[source + 1];
      output[target + 2] = pixels[source + 2];
      output[target + 3] = 255;
    }
    return output;
  }

  function bytesToBase64(bytes) {
    return Buffer.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).toString("base64");
  }

  function base64ToBytes(value) {
    const normalized = String(value || "").replace(/^data:[^,]+,/, "").replace(/\s+/g, "").trim();
    if (!normalized) throw new host.HostError("INVALID_BASE64_IMAGE", "图片响应中缺少 Base64 数据");
    if (normalized.length > Math.ceil(host.limits.maxResultBytes * 4 / 3) + 4) {
      throw new host.HostError("RESULT_IMAGE_TOO_LARGE", `生成结果不能超过 ${Math.round(host.limits.maxResultBytes / 1024 / 1024)}MB`);
    }
    const bytes = new Uint8Array(Buffer.from(normalized, "base64"));
    assertEncodedImage(bytes);
    return bytes;
  }

  async function encodePngBytes(pixels, width, height, components) {
    try {
      const rgba = rgbaPixels(pixels, width, height, components);
      const image = new Jimp({
        width,
        height,
        data: Buffer.from(rgba),
      });
      const encoded = await image.getBuffer("image/png");
      const bytes = new Uint8Array(encoded);
      assertEncodedImage(bytes);
      return bytes;
    } catch (error) {
      if (error && error.code) throw error;
      throw new host.HostError("REFERENCE_IMAGE_ENCODE_FAILED", `无法编码选区参考图：${host.utils.errorMessage(error)}`);
    }
  }

  async function encodePngDataUrl(pixels, width, height, components) {
    return `data:image/png;base64,${bytesToBase64(await encodePngBytes(pixels, width, height, components))}`;
  }

  async function encodePngBase64(pixels, width, height, components) {
    return bytesToBase64(await encodePngBytes(pixels, width, height, components));
  }

  async function encodeEditMaskPng(mask, width, height) {
    try {
      assertDimensions(width, height, "选区蒙版");
      if (!(mask instanceof Uint8Array) || mask.byteLength !== width * height) {
        throw new host.HostError("INVALID_SELECTION_MASK", "选区蒙版长度与宽高不一致");
      }
      const rgba = new Uint8Array(width * height * 4);
      for (let source = 0, target = 0; source < mask.length; source += 1, target += 4) {
        rgba[target] = 255;
        rgba[target + 1] = 255;
        rgba[target + 2] = 255;
        // OpenAI Images Edit replaces transparent mask regions. Photoshop uses
        // white for selected pixels, so invert the selection into alpha.
        rgba[target + 3] = 255 - mask[source];
      }
      const image = new Jimp({ width, height, data: Buffer.from(rgba) });
      const bytes = new Uint8Array(await image.getBuffer("image/png"));
      assertEncodedImage(bytes);
      return bytes;
    } catch (error) {
      if (error && error.code) throw error;
      throw new host.HostError("SELECTION_MASK_ENCODE_FAILED", `无法编码选区蒙版：${host.utils.errorMessage(error)}`);
    }
  }

  async function encodeSelectionMaskPng(mask, width, height) {
    try {
      assertDimensions(width, height, "选区蒙版");
      if (!(mask instanceof Uint8Array) || mask.byteLength !== width * height) {
        throw new host.HostError("INVALID_SELECTION_MASK", "选区蒙版长度与宽高不一致");
      }
      const rgba = new Uint8Array(width * height * 4);
      for (let source = 0, target = 0; source < mask.length; source += 1, target += 4) {
        const value = mask[source];
        rgba[target] = value;
        rgba[target + 1] = value;
        rgba[target + 2] = value;
        rgba[target + 3] = 255;
      }
      const image = new Jimp({ width, height, data: Buffer.from(rgba) });
      const bytes = new Uint8Array(await image.getBuffer("image/png"));
      assertEncodedImage(bytes);
      return bytes;
    } catch (error) {
      if (error && error.code) throw error;
      throw new host.HostError("SELECTION_MASK_ENCODE_FAILED", `无法编码选区蒙版：${host.utils.errorMessage(error)}`);
    }
  }

  function sample(source, width, height, x, y, component) {
    const clampedX = Math.max(0, Math.min(width - 1, x));
    const clampedY = Math.max(0, Math.min(height - 1, y));
    return source[(clampedY * width + clampedX) * 4 + component];
  }

  function coverRgba(source, sourceWidth, sourceHeight, targetWidth, targetHeight) {
    assertDimensions(sourceWidth, sourceHeight, "生成结果");
    assertDimensions(targetWidth, targetHeight, "目标选区");
    if (sourceWidth === targetWidth && sourceHeight === targetHeight) {
      return new Uint8Array(source);
    }
    const output = new Uint8Array(targetWidth * targetHeight * 4);
    const scale = Math.max(targetWidth / sourceWidth, targetHeight / sourceHeight);
    const scaledWidth = sourceWidth * scale;
    const scaledHeight = sourceHeight * scale;
    const cropX = (scaledWidth - targetWidth) / 2;
    const cropY = (scaledHeight - targetHeight) / 2;

    for (let y = 0; y < targetHeight; y += 1) {
      const sourceY = (y + cropY + 0.5) / scale - 0.5;
      const y0 = Math.floor(sourceY);
      const y1 = y0 + 1;
      const fy = sourceY - y0;
      for (let x = 0; x < targetWidth; x += 1) {
        const sourceX = (x + cropX + 0.5) / scale - 0.5;
        const x0 = Math.floor(sourceX);
        const x1 = x0 + 1;
        const fx = sourceX - x0;
        const target = (y * targetWidth + x) * 4;
        for (let component = 0; component < 4; component += 1) {
          const top = sample(source, sourceWidth, sourceHeight, x0, y0, component) * (1 - fx)
            + sample(source, sourceWidth, sourceHeight, x1, y0, component) * fx;
          const bottom = sample(source, sourceWidth, sourceHeight, x0, y1, component) * (1 - fx)
            + sample(source, sourceWidth, sourceHeight, x1, y1, component) * fx;
          output[target + component] = Math.round(top * (1 - fy) + bottom * fy);
        }
      }
    }
    return output;
  }

  async function decodeAndFit(encoded, targetWidth, targetHeight) {
    try {
      const bytes = encoded instanceof Uint8Array ? encoded : new Uint8Array(encoded);
      const header = assertEncodedImage(bytes);
      assertDimensions(targetWidth, targetHeight, "目标选区");
      const image = await Jimp.read(Buffer.from(bytes));
      const sourceWidth = Number(image.bitmap.width);
      const sourceHeight = Number(image.bitmap.height);
      if (sourceWidth !== header.width || sourceHeight !== header.height) {
        throw new host.HostError("IMAGE_DIMENSION_MISMATCH", "生成图片头部尺寸与解码尺寸不一致");
      }
      if (!(sourceWidth > 0 && sourceHeight > 0 && targetWidth > 0 && targetHeight > 0)) {
        throw new Error("invalid image dimensions");
      }
      const pixels = coverRgba(
        image.bitmap.data,
        sourceWidth,
        sourceHeight,
        targetWidth,
        targetHeight,
      );
      return {
        pixels,
        width: targetWidth,
        height: targetHeight,
        components: 4,
        colorProfile: "sRGB IEC61966-2.1",
        sourceWidth,
        sourceHeight,
      };
    } catch (error) {
      if (error && error.code) throw error;
      throw new host.HostError("RESULT_IMAGE_DECODE_FAILED", `无法解析生成结果：${host.utils.errorMessage(error)}`);
    }
  }

  host.imageCodec = {
    encodePngBytes,
    encodePngDataUrl,
    encodePngBase64,
    encodeEditMaskPng,
    encodeSelectionMaskPng,
    bytesToBase64,
    base64ToBytes,
    encodedImageDimensions,
    decodeAndFit,
  };
})(globalThis);
