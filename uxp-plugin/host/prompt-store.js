(function bootstrapPromptStore(global) {
  "use strict";

  const host = global.OverlayerHost;
  const STORAGE_KEY = "overlayer.promptLibrary.v1";
  const MAX_PROMPT_LENGTH = 4000;
  const MAX_TITLE_LENGTH = 80;
  const localStorage = global.localStorage || (global.window && global.window.localStorage);
  let emit = () => undefined;

  function cleanContent(value) {
    const content = String(value || "").trim();
    if (!content) throw new host.HostError("EMPTY_PROMPT", "提示词内容不能为空");
    if (content.length > MAX_PROMPT_LENGTH) {
      throw new host.HostError("PROMPT_TOO_LONG", `提示词不能超过 ${MAX_PROMPT_LENGTH} 个字符`);
    }
    return content;
  }

  function defaultTitle(content) {
    const firstLine = content.split(/\r?\n/).find((line) => line.trim()) || "未命名提示词";
    return firstLine.trim().slice(0, MAX_TITLE_LENGTH);
  }

  function cleanTitle(value, content) {
    return (String(value || "").trim() || defaultTitle(content)).slice(0, MAX_TITLE_LENGTH);
  }

  function normalizeItem(item) {
    if (!item || typeof item !== "object") return null;
    const content = String(item.content || item.prompt || "").trim();
    if (!content) return null;
    const createdAt = Number(item.createdAt) || Date.now();
    return {
      id: String(item.id || host.utils.makeId("prompt")),
      title: cleanTitle(item.title, content),
      content: content.slice(0, MAX_PROMPT_LENGTH),
      createdAt,
      updatedAt: Number(item.updatedAt) || createdAt,
    };
  }

  function load() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(parsed) ? parsed.map(normalizeItem).filter(Boolean) : [];
    } catch (_) {
      return [];
    }
  }

  const items = load();

  function ordered() {
    return items
      .slice()
      .sort((left, right) => right.updatedAt - left.updatedAt)
      .map((item) => ({ ...item }));
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch (error) {
      throw new host.HostError("PROMPT_LIBRARY_SAVE_FAILED", `提示词库保存失败：${host.utils.errorMessage(error)}`);
    }
  }

  function notify() {
    emit("prompts.changed", ordered());
  }

  function duplicate(content, exceptId) {
    return items.find((item) => item.id !== exceptId && item.content === content);
  }

  function create(input) {
    const content = cleanContent(input && input.content);
    const existing = duplicate(content);
    if (existing) throw new host.HostError("PROMPT_ALREADY_EXISTS", `“${existing.title}”已经保存了相同提示词`);
    const now = Date.now();
    const item = {
      id: host.utils.makeId("prompt"),
      title: cleanTitle(input && input.title, content),
      content,
      createdAt: now,
      updatedAt: now,
    };
    items.push(item);
    save();
    notify();
    return { ...item };
  }

  function update(id, input) {
    const item = items.find((entry) => entry.id === String(id || ""));
    if (!item) throw new host.HostError("PROMPT_NOT_FOUND", "提示词不存在");
    const content = cleanContent(input && input.content);
    const existing = duplicate(content, item.id);
    if (existing) throw new host.HostError("PROMPT_ALREADY_EXISTS", `“${existing.title}”已经保存了相同提示词`);
    item.title = cleanTitle(input && input.title, content);
    item.content = content;
    item.updatedAt = Date.now();
    save();
    notify();
    return { ...item };
  }

  function remove(id) {
    const index = items.findIndex((entry) => entry.id === String(id || ""));
    if (index < 0) throw new host.HostError("PROMPT_NOT_FOUND", "提示词不存在");
    const [removed] = items.splice(index, 1);
    save();
    notify();
    return { removed: true, id: removed.id };
  }

  function setEmitter(next) {
    emit = typeof next === "function" ? next : () => undefined;
  }

  host.prompts = { list: ordered, create, update, remove, setEmitter };
})(globalThis);
