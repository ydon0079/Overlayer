import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  BookmarkPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Clock3,
  Code2,
  Coins,
  History,
  Inbox,
  Info,
  KeyRound,
  Layers3,
  ListTodo,
  LoaderCircle,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Scan,
  Search,
  Settings,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  WandSparkles,
  X,
} from "lucide-react";
import { isUxpWebView, runtimeBridge } from "./bridge.js";
import { createTranslator, localizeRuntimeText, normalizeLocale } from "./i18n.js";

const GPT_ASPECT_RATIOS = ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "5:4", "4:5", "21:9", "9:21", "2:1", "1:2"];
const BANANA_ASPECT_RATIOS = ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "5:4", "4:5", "21:9"];
const BANANA_2_EXTRA_ASPECT_RATIOS = ["1:4", "4:1", "1:8", "8:1"];
const APP_VERSION = "0.6.0";
const MODEL_GROUPS = [
  { key: "gpt", label: "GPT Image" },
  { key: "banana", label: "Gemini / Nano Banana" },
  { key: "seedream", label: "Seedream" },
  { key: "flux", label: "Flux" },
  { key: "other", labelKey: "otherModels" },
  { key: "advanced", labelKey: "advancedRoutes" },
];

function modelGroup(modelId) {
  if (/-(?:cl|vt|vip)$/.test(modelId)) return "advanced";
  if (modelId.startsWith("gpt-image-")) return "gpt";
  return "banana";
}

function resolutionValues(model) {
  const id = model.id;
  if (id === "gpt-image-2") return ["1K"];
  if (id === "gpt-image-2-vip" && /不支持\s*2k.*4k/i.test(model.maintenance || "")) return ["1K"];
  if (id === "nano-banana" || id === "nano-banana-fast" || id === "nano-banana-2-lite") return ["1K"];
  if (id === "nano-banana-pro-cl" || id === "nano-banana-2-cl") return ["1K"];
  if (id === "nano-banana-2-2k-cl") return ["2K"];
  if (id === "nano-banana-2-4k-cl" || id === "nano-banana-pro-4k-vip") return ["4K"];
  if (id === "nano-banana-pro-vip") return ["1K", "2K"];
  return ["1K", "2K", "4K"];
}

function profileModel(model) {
  const capabilities = model.capabilities || null;
  const values = capabilities && Array.isArray(capabilities.resolutions) && capabilities.resolutions.length
    ? capabilities.resolutions
    : resolutionValues(model);
  const banana = model.id === "nano-banana" || model.id.startsWith("nano-banana-");
  const banana2 = /^nano-banana-2(?:-|$)/.test(model.id);
  const defaultResolution = capabilities && values.includes(capabilities.defaultResolution)
    ? capabilities.defaultResolution
    : values.includes("2K") ? "2K" : values[0];
  return {
    ...model,
    value: model.id,
    apiModel: model.id,
    label: model.name,
    group: (capabilities && capabilities.group) || modelGroup(model.id),
    defaultResolution,
    resolutions: values.map((value) => ({ value })),
    resolutionLocked: values.length === 1,
    resolutionSummary: values.length === 1 ? values[0] : `${values[0]}–${values[values.length - 1]}`,
    resolutionLimits: capabilities && capabilities.resolutionLimits ? capabilities.resolutionLimits : {},
    aspectRatios: capabilities && Array.isArray(capabilities.aspectRatios)
      ? capabilities.aspectRatios
      : banana
        ? [...BANANA_ASPECT_RATIOS, ...(banana2 ? BANANA_2_EXTRA_ASPECT_RATIOS : [])]
        : GPT_ASPECT_RATIOS,
    qualities: capabilities && Array.isArray(capabilities.qualities) ? capabilities.qualities : [],
    qualityLabels: capabilities && capabilities.qualityLabels ? capabilities.qualityLabels : {},
    defaultQuality: capabilities ? capabilities.defaultQuality : null,
    parameterHint: capabilities && capabilities.parameterHint
      ? capabilities.parameterHint
      : "最终修改范围由 Photoshop 选区蒙版控制；可用线路与状态来自 Grsai 实时接口。",
  };
}

function resolutionLabel(value, t) {
  const key = { "1K": "standard", "2K": "detailed", "4K": "ultra" }[value];
  return key ? `${value} · ${t(key)}` : value;
}

function modelSummary(model, providerName, locale) {
  const description = String(model.description || "").trim();
  if (locale === "zh-CN" && /[\u3400-\u9fff]/.test(description)) return description;
  if (model.group === "gpt" || model.apiModel.startsWith("gpt-image-")) return locale === "en-US" ? "GPT Image generation and editing model" : "GPT Image 图像生成与编辑模型";
  if (model.group === "banana" || model.apiModel.includes("banana")) return locale === "en-US" ? "Gemini / Nano Banana image generation and editing model" : "Gemini / Nano Banana 图像生成与编辑模型";
  return locale === "en-US" ? `${providerName} image generation model` : `${providerName} 图像生成模型`;
}

function modelDisplayName(model, locale) {
  const name = String(model.name || model.label || model.apiModel || model.value || "");
  if (locale !== "en-US") return name;
  return name
    .replace(/图生图/g, "Edit")
    .replace(/图片编辑/g, "Edit")
    .replace(/图像编辑/g, "Edit");
}

function modelParameterHint(model, providerId, locale) {
  if (locale !== "en-US") return model.parameterHint;
  if (providerId === "openai") return "The reference image and Photoshop selection mask are submitted through OpenAI Images Edit.";
  if (providerId === "google") return "The selection reference is submitted through Google Gemini; the Photoshop mask controls the final edit area.";
  if (providerId === "kie") return "The current Photoshop selection is submitted to Kie.ai as the reference image; the original mask controls the returned layer.";
  return localizeRuntimeText(model.parameterHint, locale);
}

function resolutionOptions(currentModel, aspectRatio) {
  if (!currentModel) return [];
  const limited = currentModel.resolutionLimits && currentModel.resolutionLimits[aspectRatio];
  return Array.isArray(limited) && limited.length
    ? currentModel.resolutions.filter((option) => limited.includes(option.value))
    : currentModel.resolutions;
}

function normalizeResolution(currentModel, resolution, aspectRatio) {
  if (!currentModel) return "1K";
  const options = resolutionOptions(currentModel, aspectRatio);
  return options.some((option) => option.value === resolution)
    ? resolution
    : options.some((option) => option.value === currentModel.defaultResolution)
      ? currentModel.defaultResolution
      : (options[0] && options[0].value) || "1K";
}

function normalizeAspectRatio(currentModel, value) {
  if (value === "auto") return "auto";
  return currentModel && currentModel.aspectRatios.includes(value) ? value : "auto";
}

function legacyResolution(record) {
  if (record.outputResolution) return record.outputResolution;
  if (record.modelValue === "banana-edit") return record.quality === "standard" ? "1K" : "2K";
  return "1K";
}

function formatDateTime(timestamp, fallback = "—") {
  const value = Number(timestamp);
  if (!Number.isFinite(value) || value <= 0) return fallback;
  const date = new Date(value);
  const pad = (part) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function closestAspectRatio(selection, currentModel, fallback = "跟随选区") {
  const width = Number(selection && selection.width);
  const height = Number(selection && selection.height);
  if (!(width > 0 && height > 0)) return fallback;
  const target = width / height;
  if (!currentModel || !currentModel.aspectRatios.length) return fallback;
  return currentModel.aspectRatios.reduce((best, candidate) => {
    const [left, right] = candidate.split(":").map(Number);
    const distance = Math.abs(Math.log(target / (left / right)));
    return distance < best.distance ? { label: candidate, distance } : best;
  }, { label: currentModel.aspectRatios[0], distance: Number.POSITIVE_INFINITY }).label;
}

const TASK_META = {
  queued: { labelKey: "queued", icon: Clock3 },
  generating: { labelKey: "generating", icon: LoaderCircle },
  paused: { labelKey: "queryPaused", icon: Clock3 },
  "ready-to-insert": { labelKey: "awaitingInsert", icon: Inbox },
  inserted: { labelKey: "autoInserted", icon: CheckCircle2 },
  cancelled: { labelKey: "cancelled", icon: X },
  failed: { labelKey: "generationFailed", icon: CircleAlert },
};

const HISTORY_META = {
  inserted: { labelKey: "completed", icon: CheckCircle2 },
  cancelled: { labelKey: "cancelled", icon: X },
  failed: { labelKey: "failed", icon: CircleAlert },
};

const EMPTY_SELECTION = {
  state: "loading",
  label: "正在读取选区",
  detail: "正在连接 Photoshop…",
};

const DEFAULT_SETTINGS = {
  providerId: "grsai",
  nodeId: "global",
  token: "",
  timeout: "10",
  themeMode: "system",
  locale: "zh-CN",
  hasToken: false,
  tokenHint: "",
  credentialKind: "none",
  transport: "unconfigured",
};

const query = new URLSearchParams(window.location.search);
const queryView = ["create", "tasks", "history", "prompts"].includes(query.get("view")) ? query.get("view") : "create";
const queryWidth = ["300", "340", "400"].includes(query.get("width")) ? query.get("width") : "340";
const queryModel = query.get("model") || "gpt-image-2";
const queryProvider = query.get("provider") || "";
const queryAspectRatio = query.get("ratio") || "auto";
const queryParametersOpen = query.get("parameters") === "1";
const isPanelPreview = query.get("embed") === "1";
const queryLocale = ["zh-CN", "en-US"].includes(query.get("lang")) ? query.get("lang") : "";
const I18nContext = createContext({ locale: "zh-CN", t: createTranslator("zh-CN") });

function useI18n() {
  return useContext(I18nContext);
}

function Brand() {
  return (
    <div className="ol-brand">
      <span className="ol-logo" aria-hidden="true"><Layers3 size={17} strokeWidth={1.8} /></span>
      <span>
        <strong>Overlayer</strong>
        <small>Selection-based AI editing</small>
      </span>
    </div>
  );
}

function SelectControl({ children, ...props }) {
  return (
    <span className="ol-select-control">
      <select {...props}>{children}</select>
      <ChevronDown className="ol-select-chevron" size={15} aria-hidden="true" />
    </span>
  );
}

function AppTabs({ current, tasks, onChange }) {
  const { t } = useI18n();
  const activeCount = tasks.filter((task) => ["queued", "generating", "paused", "ready-to-insert"].includes(task.status)).length;

  return (
    <nav className="ol-tabs" aria-label={t("appFeatures")}>
      <button className={current === "create" ? "is-active" : ""} type="button" onClick={() => onChange("create")}>
        <WandSparkles size={15} /><span>{t("generate")}</span>
      </button>
      <button className={current === "tasks" ? "is-active" : ""} type="button" onClick={() => onChange("tasks")}>
        <ListTodo size={15} /><span>{t("tasks")}</span>{activeCount > 0 && <span className="ol-tab-count" aria-label={t("unfinishedTasks", { count: activeCount })}>{activeCount}</span>}
      </button>
      <button className={current === "history" ? "is-active" : ""} type="button" onClick={() => onChange("history")}>
        <History size={15} /><span>{t("history")}</span>
      </button>
      <button className={current === "prompts" ? "is-active" : ""} type="button" onClick={() => onChange("prompts")}>
        <BookOpen size={15} /><span>{t("promptLibraryShort")}</span>
      </button>
    </nav>
  );
}

function SelectionSummary({ selection }) {
  const { locale, t } = useI18n();
  const ready = selection.state === "ready";
  return (
    <section className={`ol-selection is-${selection.state}`}>
      <span className="ol-selection-icon" aria-hidden="true"><Scan size={16} /></span>
      <span>
        <small>{localizeRuntimeText(selection.label, locale)}</small>
        <strong>{localizeRuntimeText(selection.detail, locale)}</strong>
      </span>
      <span className={`ol-ready-dot${ready ? "" : " is-muted"}`} aria-label={ready ? t("selectionAvailable") : t("selectionUnavailable")} />
    </section>
  );
}

function GenerateView({
  selection,
  prompt,
  setPrompt,
  providers,
  providerId,
  setProviderId,
  models,
  catalogState,
  onRefreshModels,
  model,
  setModel,
  modelStatus,
  outputResolution,
  setOutputResolution,
  aspectRatio,
  setAspectRatio,
  quality,
  setQuality,
  timeout,
  setTimeoutValue,
  onQueue,
  onSavePrompt,
  notice,
}) {
  const { locale, t } = useI18n();
  const [advanced, setAdvanced] = useState(queryParametersOpen);
  const currentModel = models.find((option) => option.value === model) || null;
  const canQueue = Boolean(
    prompt.trim()
      && selection.state === "ready"
      && currentModel
      && modelStatus.state === "ready"
      && modelStatus.available,
  );
  const selectedAspectRatio = normalizeAspectRatio(currentModel, aspectRatio);
  const matchedAspectRatio = closestAspectRatio(selection, currentModel, t("followSelection"));
  const effectiveAspectRatio = selectedAspectRatio === "auto" ? matchedAspectRatio : selectedAspectRatio;
  const availableResolutions = resolutionOptions(currentModel, effectiveAspectRatio);
  const effectiveResolution = normalizeResolution(currentModel, outputResolution, effectiveAspectRatio);
  const currentProvider = providers.find((provider) => provider.id === providerId) || null;
  const providerName = currentProvider ? currentProvider.name : t("provider");
  const aspectSummary = selectedAspectRatio === "auto" ? `Auto ${matchedAspectRatio}` : selectedAspectRatio;
  const groupedModels = MODEL_GROUPS
    .map((group) => ({ ...group, label: group.label || t(group.labelKey), models: models.filter((option) => option.group === group.key) }))
    .filter((group) => group.models.length > 0);
  const qualitySummary = currentModel && currentModel.qualities.length ? ` · ${quality || "auto"}` : "";

  return (
    <div className="ol-view">
      <SelectionSummary selection={selection} />

      <div className="ol-model-source">
        <label className="ol-field">
          <span className="ol-field-label"><Server size={13} />{t("provider")}</span>
          <SelectControl value={providerId} disabled={!providers.length} onChange={(event) => setProviderId(event.target.value)}>
            {!providers.length && <option value="">{t("noProviders")}</option>}
            {providers.map((provider) => <option key={provider.id} value={provider.id}>{provider.name}</option>)}
          </SelectControl>
        </label>
        <div className="ol-field ol-model-field">
          <span className="ol-field-label ol-field-label-actions">
            <span><Sparkles size={13} />{t("model")}</span>
            <button type="button" title={t("refreshModelsTitle")} aria-label={t("refreshModels")} disabled={catalogState.state === "loading"} onClick={onRefreshModels}>
              <RefreshCw size={12} className={catalogState.state === "loading" ? "ol-rotate" : ""} />
            </button>
          </span>
          <SelectControl
            value={currentModel ? model : ""}
            disabled={catalogState.state !== "ready" || !models.length}
            onChange={(event) => setModel(event.target.value)}
          >
            {catalogState.state === "loading" && <option value="">{t("loadingModels", { provider: providerName })}</option>}
            {catalogState.state === "error" && <option value="">{t("modelLoadFailed")}</option>}
            {groupedModels.map((group) => (
              <optgroup key={group.key} label={group.label}>
                {group.models.map((option) => <option key={option.value} value={option.value}>{modelDisplayName(option, locale)}</option>)}
              </optgroup>
            ))}
          </SelectControl>
        </div>
      </div>

      {catalogState.state === "error" && (
        <div className="ol-provider-error">
          <CircleAlert size={14} />
          <span><strong>{t("cannotLoadModels", { provider: providerName })}</strong><small>{localizeRuntimeText(catalogState.error, locale)}</small></span>
          <button type="button" onClick={onRefreshModels}>{t("retry")}</button>
        </div>
      )}

      {currentModel && (
        <span className="ol-model-profile">
          <span>
            <strong>{currentModel.apiModel}</strong>
            <small>{modelSummary(currentModel, providerName, locale)}</small>
          </span>
          <span className="ol-model-profile-side">
            <b>{currentModel.resolutionSummary}</b>
            {currentModel.credits !== null && <small>{t("creditsPerRun", { credits: currentModel.credits })}</small>}
          </span>
        </span>
      )}

      {currentModel && (
        <div className={`ol-model-status is-${modelStatus.state}${modelStatus.available ? " is-available" : ""}`}>
          {["idle", "loading"].includes(modelStatus.state) ? <LoaderCircle size={13} className="ol-rotate" /> : modelStatus.available ? <CheckCircle2 size={13} /> : <CircleAlert size={13} />}
          <span>
            {["idle", "loading"].includes(modelStatus.state) && t("checkingModel")}
            {modelStatus.state === "ready" && modelStatus.available && localizeRuntimeText(modelStatus.message || t("modelAvailable"), locale)}
            {modelStatus.state === "ready" && !modelStatus.available && localizeRuntimeText(modelStatus.message || t("modelUnavailable"), locale)}
            {modelStatus.state === "error" && t("statusCheckFailed", { message: localizeRuntimeText(modelStatus.message, locale) })}
          </span>
        </div>
      )}

      <label className="ol-field ol-prompt-field">
        <span className="ol-label-row">
          <span>{t("prompt")}</span>
          <span className="ol-prompt-label-actions">
            <small>{prompt.length} / 4000</small>
            <button type="button" disabled={!prompt.trim()} onClick={() => onSavePrompt(prompt)} title={t("savePromptTitle")}>
              <BookmarkPlus size={12} />{t("save")}
            </button>
          </span>
        </span>
        <textarea
          rows="5"
          maxLength={4000}
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          placeholder={t("promptPlaceholder")}
        />
      </label>

      <button className="ol-advanced-toggle" type="button" onClick={() => setAdvanced((value) => !value)} aria-expanded={advanced}>
        <span><SlidersHorizontal size={14} />{t("generationParameters")}</span>
        <span className="ol-parameter-summary">{effectiveResolution} · {aspectSummary}{qualitySummary} · {t("minutes", { count: timeout })} <ChevronDown size={14} className={advanced ? "is-open" : ""} /></span>
      </button>

      {advanced && currentModel && (
        <section className="ol-advanced-panel">
          <div className="ol-two-fields">
            <label>
              {t("outputResolution")}
              {availableResolutions.length === 1 ? (
                <span className="ol-static-control"><strong>{effectiveResolution}</strong><small>{t("currentRoute")}</small></span>
              ) : (
                <SelectControl value={effectiveResolution} onChange={(event) => setOutputResolution(event.target.value)}>
                  {availableResolutions.map((option) => <option key={option.value} value={option.value}>{resolutionLabel(option.value, t)}</option>)}
                </SelectControl>
              )}
            </label>
            <label>
              {t("maximumWait")}
              <SelectControl value={timeout} onChange={(event) => setTimeoutValue(event.target.value)}>
                <option value="5">{t("minutes", { count: 5 })}</option>
                <option value="10">{t("minutes", { count: 10 })}</option>
                <option value="20">{t("minutes", { count: 20 })}</option>
              </SelectControl>
            </label>
          </div>
          {currentModel.qualities.length > 0 && (
            <label>
              {t("generationQuality")}
              <SelectControl value={quality || currentModel.defaultQuality} onChange={(event) => setQuality(event.target.value)}>
                {currentModel.qualities.map((option) => (
                  <option key={option} value={option}>{locale === "en-US" ? ({ auto: t("qualityAuto"), low: t("qualityLow"), medium: t("qualityMedium"), high: t("qualityHigh") }[option] || option) : (currentModel.qualityLabels[option] || ({ auto: t("qualityAuto"), low: t("qualityLow"), medium: t("qualityMedium"), high: t("qualityHigh") }[option] || option))}</option>
                ))}
              </SelectControl>
            </label>
          )}
          <label className="ol-aspect-field">
            <span><Scan size={13} />{t("outputAspect")}</span>
            <SelectControl value={selectedAspectRatio} onChange={(event) => setAspectRatio(event.target.value)}>
              <option value="auto">{t("autoFollowSelection", { ratio: matchedAspectRatio })}</option>
              {currentModel.aspectRatios.map((ratio) => <option key={ratio} value={ratio}>{ratio}</option>)}
            </SelectControl>
            <small className="ol-aspect-note">
              {selectedAspectRatio === "auto"
                ? t("autoAspectNote", { ratio: matchedAspectRatio })
                : t("manualAspectNote", { ratio: selectedAspectRatio })}
            </small>
          </label>
          <span className="ol-parameter-hint"><Info size={12} /><span>{modelParameterHint(currentModel, providerId, locale)}</span></span>
        </section>
      )}

      <button className="ol-primary-action" type="button" disabled={!canQueue} onClick={() => onQueue({ outputResolution: effectiveResolution, aspectMode: selectedAspectRatio === "auto" ? "selection" : "manual", aspectRatio: effectiveAspectRatio, quality: currentModel && currentModel.qualities.length ? (quality || currentModel.defaultQuality) : null, timeout })}>
        <WandSparkles size={16} />{t("addToQueue")}
      </button>
      <p className="ol-footnote"><Layers3 size={12} />{t("autoReturnNote")}</p>
      {notice && <p className="ol-inline-notice"><Check size={13} />{localizeRuntimeText(notice, locale)}</p>}
    </div>
  );
}

function TaskItem({ task, onCancel, onInsert, onResume }) {
  const { locale, t } = useI18n();
  const meta = TASK_META[task.status] || TASK_META.queued;
  const statusLabel = t(meta.labelKey);
  const StatusIcon = meta.icon;
  const busy = ["queued", "generating"].includes(task.status);
  const cancellable = (busy && !["回传 Photoshop", "正在回传"].includes(task.stage)) || task.status === "paused";
  const hasFooter = task.status === "ready-to-insert" || task.status === "paused" || cancellable || ["inserted", "failed"].includes(task.status);
  const outputResolution = legacyResolution(task);
  const outputSpec = task.aspectRatio ? `${outputResolution} · ${task.aspectRatio}` : outputResolution;

  return (
    <article className={`ol-task is-${task.status}`}>
      <header>
        <span className="ol-task-state">
          <StatusIcon size={14} className={task.status === "generating" ? "ol-rotate" : ""} />{statusLabel}
        </span>
        <small>{formatDateTime(task.createdAt, task.time)}</small>
      </header>
      <p className="ol-task-prompt">{task.prompt}</p>
      <div className="ol-task-meta"><span>{task.model}</span><span>{outputSpec}</span><span>{task.size || "1024 × 768"}</span></div>
      {busy && task.stage && localizeRuntimeText(task.stage, locale) !== statusLabel && <small className="ol-task-stage">{t("currentStage", { stage: localizeRuntimeText(task.stage, locale) })}</small>}
      {task.error && <p className={["ready-to-insert", "paused"].includes(task.status) ? "ol-task-note" : "ol-task-error"}>{localizeRuntimeText(task.error, locale)}</p>}
      {hasFooter && (
        <footer>
          {task.status === "inserted" && <span><Check size={13} />{t("layerCreated")}</span>}
          {task.status === "failed" && <span><CircleAlert size={13} />{t("checkSettingsRetry")}</span>}
          <span className="ol-task-actions">
            {task.status === "ready-to-insert" && <button className="secondary outline" type="button" onClick={() => onInsert(task.id)}><Layers3 size={13} />{t("insertLayer")}</button>}
            {task.status === "paused" && <button className="secondary outline" type="button" onClick={() => onResume(task.id)}><RotateCcw size={13} />{t("resumeQuery")}</button>}
            {cancellable && <button className="secondary outline" type="button" onClick={() => onCancel(task.id)}><X size={13} />{t("cancel")}</button>}
          </span>
        </footer>
      )}
    </article>
  );
}

function TasksView({ tasks, onCancel, onInsert, onResume }) {
  const { t } = useI18n();
  const active = tasks.filter((task) => ["queued", "generating", "paused", "ready-to-insert"].includes(task.status)).length;
  const groups = [
    { key: "running", label: t("running"), items: tasks.filter((task) => ["queued", "generating"].includes(task.status)) },
    { key: "waiting", label: t("waitingAction"), items: tasks.filter((task) => ["paused", "ready-to-insert"].includes(task.status)) },
    { key: "recent", label: t("recentlyCompleted"), items: tasks.filter((task) => ["inserted", "cancelled", "failed"].includes(task.status)) },
  ].filter((group) => group.items.length > 0);

  return (
    <div className="ol-view ol-list-view">
      <div className="ol-view-heading">
        <span><strong>{t("generationTasks")}</strong><small>{t("unfinishedTasks", { count: active })}</small></span>
      </div>
      <div className="ol-auto-return"><span className="ol-ready-dot" />{t("autoReturnCompatible")}</div>
      <div className="ol-task-groups">
        {groups.map((group) => (
          <section className={`ol-task-group is-${group.key}`} key={group.key}>
            <div className="ol-group-label"><span>{group.label}</span><small>{group.items.length}</small></div>
            <div className="ol-task-list">
              {group.items.map((task) => <TaskItem key={task.id} task={task} onCancel={onCancel} onInsert={onInsert} onResume={onResume} />)}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

function HistoryView({ records, limit, onUse, onClear }) {
  const { t } = useI18n();
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const clearAll = async () => {
    setBusy(true);
    setError("");
    try {
      await onClear();
      setConfirmingClear(false);
    } catch (clearError) {
      setError(clearError.message || String(clearError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ol-view ol-list-view">
      <div className="ol-view-heading">
        <span><strong>{t("generationHistory")}</strong><small>{t("historyCount", { count: records.length, limit })}</small></span>
        <button className="ol-heading-action is-danger" type="button" disabled={!records.length || busy} onClick={() => setConfirmingClear(true)}>
          <Trash2 size={12} />{t("clear")}
        </button>
      </div>
      {confirmingClear && (
        <section className="ol-confirm-strip">
          <span><strong>{t("clearAllHistory")}</strong><small>{t("clearHistoryNote")}</small></span>
          <span className="ol-confirm-actions">
            <button type="button" disabled={busy} onClick={() => setConfirmingClear(false)}>{t("cancel")}</button>
            <button className="is-danger" type="button" disabled={busy} onClick={clearAll}>{busy ? t("clearing") : t("confirmClear")}</button>
          </span>
        </section>
      )}
      {error && <p className="ol-library-error"><CircleAlert size={13} />{error}</p>}
      {records.length === 0 ? (
        <div className="ol-empty-state">
          <History size={19} />
          <strong>{t("noHistory")}</strong>
          <small>{t("historyEmptyHint")}</small>
        </div>
      ) : (
        <div className="ol-history-list">
          {records.map((record) => {
            const meta = HISTORY_META[record.status] || HISTORY_META.inserted;
            const StatusIcon = meta.icon;
            return (
              <article className={`ol-history-item is-${record.status}`} key={record.id}>
                <header>
                  <span className="ol-history-state"><StatusIcon size={13} />{t(meta.labelKey)}</span>
                  <small>{formatDateTime(record.completedAt, record.time)}</small>
                </header>
                <p>{record.prompt}</p>
                <div className="ol-history-meta">
                  <span>{record.model}</span>
                  <span>{record.size}</span>
                  <span>{record.aspectRatio ? `${legacyResolution(record)} · ${record.aspectRatio}` : legacyResolution(record)}</span>
                </div>
                <footer>
                  <button className="secondary outline" type="button" onClick={() => onUse(record)}><RotateCcw size={13} />{t("reuseInGenerate")}</button>
                </footer>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function PromptLibraryView({ items, onUse, onCreate, onUpdate, onDelete }) {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const [editor, setEditor] = useState(null);
  const [deleteId, setDeleteId] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const normalizedSearch = search.trim().toLowerCase();
  const filtered = items.filter((item) => !normalizedSearch
    || item.title.toLowerCase().includes(normalizedSearch)
    || item.content.toLowerCase().includes(normalizedSearch));

  const openCreate = () => {
    setMessage("");
    setDeleteId("");
    setEditor({ id: "", title: "", content: "" });
  };

  const openEdit = (item) => {
    setMessage("");
    setDeleteId("");
    setEditor({ id: item.id, title: item.title, content: item.content });
  };

  const saveEditor = async () => {
    if (!editor || !editor.content.trim()) return;
    setBusy(true);
    setMessage("");
    try {
      if (editor.id) await onUpdate(editor.id, { title: editor.title, content: editor.content });
      else await onCreate({ title: editor.title, content: editor.content });
      setEditor(null);
    } catch (error) {
      setMessage(error.message || String(error));
    } finally {
      setBusy(false);
    }
  };

  const removeItem = async (id) => {
    setBusy(true);
    setMessage("");
    try {
      await onDelete(id);
      setDeleteId("");
    } catch (error) {
      setMessage(error.message || String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ol-view ol-list-view">
      <div className="ol-view-heading">
        <span><strong>{t("promptLibrary")}</strong><small>{t("savedPrompts", { count: items.length })}</small></span>
        <button className="ol-heading-action" type="button" onClick={openCreate}><Plus size={12} />{t("new")}</button>
      </div>

      <label className="ol-search-field">
        <Search size={13} />
        <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("searchPrompts")} />
      </label>

      {editor && (
        <section className="ol-prompt-editor">
          <div className="ol-editor-heading">
            <span><strong>{editor.id ? t("editPrompt") : t("newPrompt")}</strong><small>{t("autoTitleHint")}</small></span>
            <button type="button" aria-label={t("closeEditor")} onClick={() => setEditor(null)}><X size={13} /></button>
          </div>
          <label>{t("name")}<input maxLength={80} value={editor.title} onChange={(event) => setEditor((current) => ({ ...current, title: event.target.value }))} placeholder={t("namePlaceholder")} /></label>
          <label>{t("prompt")}<textarea rows="5" maxLength={4000} value={editor.content} onChange={(event) => setEditor((current) => ({ ...current, content: event.target.value }))} placeholder={t("savedPromptPlaceholder")} /></label>
          <div className="ol-editor-footer">
            <small>{editor.content.length} / 4000</small>
            <button type="button" disabled={busy || !editor.content.trim()} onClick={saveEditor}><Save size={12} />{busy ? t("saving") : t("save")}</button>
          </div>
        </section>
      )}

      {message && <p className="ol-library-error"><CircleAlert size={13} />{message}</p>}

      {!items.length ? (
        <div className="ol-empty-state">
          <BookOpen size={19} />
          <strong>{t("noSavedPrompts")}</strong>
          <small>{t("noSavedPromptsHint")}</small>
        </div>
      ) : !filtered.length ? (
        <div className="ol-empty-state">
          <Search size={19} />
          <strong>{t("noMatches")}</strong>
          <small>{t("tryAnotherKeyword")}</small>
        </div>
      ) : (
        <div className="ol-prompt-list">
          {filtered.map((item) => (
            <article className="ol-prompt-item" key={item.id}>
              <header>
                <span><strong>{item.title}</strong><small>{t("updatedAt", { time: formatDateTime(item.updatedAt) })}</small></span>
                <button type="button" aria-label={t("editNamed", { name: item.title })} onClick={() => openEdit(item)}><Pencil size={12} /></button>
              </header>
              <p>{item.content}</p>
              {deleteId === item.id ? (
                <div className="ol-item-confirm">
                  <small>{t("deletePromptConfirm")}</small>
                  <span><button type="button" disabled={busy} onClick={() => setDeleteId("")}>{t("cancel")}</button><button className="is-danger" type="button" disabled={busy} onClick={() => removeItem(item.id)}>{t("delete")}</button></span>
                </div>
              ) : (
                <footer>
                  <button type="button" onClick={() => onUse(item)}><RotateCcw size={12} />{t("useInGenerate")}</button>
                  <button className="is-danger" type="button" aria-label={t("deleteNamed", { name: item.title })} onClick={() => setDeleteId(item.id)}><Trash2 size={12} /></button>
                </footer>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

function SettingsView({ settings, providers, onChange, onProviderChange, onSave, onBack, onAbout, onDeleteCredential, credentialBusy, balanceState, onRefreshBalance, notice }) {
  const { locale, t } = useI18n();
  const currentProvider = providers.find((provider) => provider.id === settings.providerId) || providers[0] || null;
  const credentialLabel = settings.hasToken ? t("credentialSaved") : t("credentialMissing");
  const balanceValue = balanceState.state === "ready"
    ? t("credits", { credits: new Intl.NumberFormat(locale).format(balanceState.credits) })
    : balanceState.state === "loading"
      ? t("reading")
      : balanceState.state === "error"
        ? t("queryFailed")
        : "—";
  return (
    <div className="ol-view ol-settings-view">
      <button className="ol-back" type="button" onClick={onBack}><ArrowLeft size={14} />{t("back")}</button>
      <div className="ol-view-heading">
        <span><strong>{t("settings")}</strong><small>{t("settingsSubtitle")}</small></span>
      </div>
      <div className="ol-two-fields">
        <label>
          {t("provider")}
          <SelectControl
            value={settings.providerId}
            onChange={(event) => onProviderChange(event.target.value)}
          >
            {providers.map((provider) => <option key={provider.id} value={provider.id}>{provider.name}</option>)}
          </SelectControl>
        </label>
        <label>
          {t("serviceNode")}
          <SelectControl value={settings.nodeId} onChange={(event) => onChange({ nodeId: event.target.value })}>
            {(currentProvider ? currentProvider.nodes : []).map((node) => <option key={node.id} value={node.id}>{localizeRuntimeText(node.name, locale)}</option>)}
          </SelectControl>
        </label>
      </div>

      <section className={`ol-credential-card is-${settings.hasToken ? "live" : "none"}`}>
        <span className="ol-credential-icon"><KeyRound size={15} /></span>
        <span>
          <strong>{credentialLabel}</strong>
          <small>{settings.tokenHint || t("enterProviderKey")}</small>
        </span>
        {settings.hasToken && <ShieldCheck size={14} className="ol-credential-shield" />}
      </section>

      <label>
        {currentProvider ? t("providerAccessKey", { provider: currentProvider.name }) : t("accessKey")}
        <input
          type="password"
          autoComplete="off"
          value={settings.token}
          placeholder={settings.hasToken ? t("replaceCredential") : t("pasteCredential")}
          onChange={(event) => onChange({ token: event.target.value, clearToken: false })}
        />
      </label>
      {settings.hasToken && (
        <div className="ol-credential-actions">
          <button className="is-danger" type="button" disabled={credentialBusy} onClick={onDeleteCredential}>
            <Trash2 size={12} />{t("deleteCredential")}
          </button>
        </div>
      )}
      {currentProvider && currentProvider.supportsBalance ? (
        <section className={`ol-balance-card is-${balanceState.state}`}>
          <span className="ol-balance-icon"><Coins size={15} /></span>
          <span>
            <small>{t("remainingCredits")}</small>
            <strong>{balanceValue}</strong>
            {balanceState.state === "error" && <em>{localizeRuntimeText(balanceState.error, locale)}</em>}
            {balanceState.state === "idle" && !settings.hasToken && <em>{t("saveKeyForBalance")}</em>}
          </span>
          <button type="button" title={t("refreshCredits")} aria-label={t("refreshCredits")} disabled={!settings.hasToken || balanceState.state === "loading"} onClick={onRefreshBalance}>
            <RefreshCw size={13} className={balanceState.state === "loading" ? "ol-rotate" : ""} />
          </button>
        </section>
      ) : (
        <small className="ol-settings-hint">{currentProvider ? t("noBalanceApi", { provider: currentProvider.name }) : ""}</small>
      )}
      <label>{t("defaultTimeout")}<SelectControl value={settings.timeout} onChange={(event) => onChange({ timeout: event.target.value })}><option value="5">{t("minutes", { count: 5 })}</option><option value="10">{t("minutes", { count: 10 })}</option><option value="20">{t("minutes", { count: 20 })}</option></SelectControl></label>
      <div className="ol-two-fields">
        <label>{t("appearance")}<SelectControl value={settings.themeMode} onChange={(event) => onChange({ themeMode: event.target.value })}><option value="system">{t("followPhotoshop")}</option><option value="dark">{t("dark")}</option><option value="light">{t("light")}</option></SelectControl></label>
        <label>{t("language")}<SelectControl value={settings.locale} onChange={(event) => onChange({ locale: event.target.value })}><option value="zh-CN">{t("simplifiedChinese")}</option><option value="en-US">{t("english")}</option></SelectControl></label>
      </div>
      <button className="ol-primary-action" type="button" onClick={onSave}><Save size={15} />{t("saveSettings")}</button>
      {notice && <p className="ol-settings-notice"><Check size={13} />{localizeRuntimeText(notice, locale)}</p>}
      <button className="ol-about-entry" type="button" onClick={onAbout}>
        <span className="ol-about-entry-icon"><Info size={15} /></span>
        <span><strong>{t("aboutOverlayer")}</strong><small>{t("aboutSubtitle")}</small></span>
        <ChevronRight size={14} />
      </button>
    </div>
  );
}

function AboutView({ onBack }) {
  const { t } = useI18n();
  return (
    <div className="ol-view ol-about-view">
      <button className="ol-back" type="button" onClick={onBack}><ArrowLeft size={14} />{t("backToSettings")}</button>

      <section className="ol-about-hero">
        <span className="ol-about-logo" aria-hidden="true"><Layers3 size={22} strokeWidth={1.8} /></span>
        <span>
          <strong>Overlayer</strong>
          <small>Selection-based AI editing</small>
        </span>
        <b>v{APP_VERSION}</b>
      </section>

      <p className="ol-about-intro">
        {t("aboutIntro")}
      </p>

      <div className="ol-about-features">
        <section>
          <span><Scan size={15} /></span>
          <p><strong>{t("selectionFirst")}</strong><small>{t("selectionFirstHint")}</small></p>
        </section>
        <section>
          <span><Layers3 size={15} /></span>
          <p><strong>{t("nondestructiveReturn")}</strong><small>{t("nondestructiveReturnHint")}</small></p>
        </section>
        <section>
          <span><Server size={15} /></span>
          <p><strong>{t("multiProviderWorkflow")}</strong><small>{t("multiProviderWorkflowHint")}</small></p>
        </section>
      </div>

      <section className="ol-about-note">
        <ShieldCheck size={15} />
        <span><strong>{t("contentNotice")}</strong><small>{t("contentNoticeHint")}</small></span>
      </section>

      <section className="ol-about-open-source">
        <Code2 size={16} />
        <span><strong>{t("openSourceProject")}</strong><small>{t("openSourceHint")}</small></span>
      </section>

      <section className="ol-about-author">
        <span><strong>Yiming Dong</strong><small>Creator &amp; Developer</small></span>
        <span><Mail size={13} />dongyiming14@gmail.com</span>
      </section>
    </div>
  );
}

export default function App() {
  const panelMode = isUxpWebView || isPanelPreview;
  const [view, setView] = useState(queryView);
  const [settingsOpen, setSettingsOpen] = useState(query.get("settings") === "1" || query.get("about") === "1");
  const [aboutOpen, setAboutOpen] = useState(query.get("about") === "1");
  const [panelWidth, setPanelWidth] = useState(queryWidth);
  const [viewportWidth, setViewportWidth] = useState(window.innerWidth);
  const [selection, setSelection] = useState(EMPTY_SELECTION);
  const [prompt, setPrompt] = useState("");
  const [providers, setProviders] = useState([]);
  const [providerId, setProviderId] = useState("");
  const [models, setModels] = useState([]);
  const [catalogState, setCatalogState] = useState({ state: "idle", error: "", fetchedAt: null });
  const [catalogRefresh, setCatalogRefresh] = useState(0);
  const [modelStatus, setModelStatus] = useState({ state: "idle", available: false, message: "" });
  const [model, setModel] = useState(queryModel);
  const modelRef = useRef(queryModel);
  const [outputResolution, setOutputResolution] = useState("1K");
  const [aspectRatio, setAspectRatio] = useState(queryAspectRatio);
  const [quality, setQuality] = useState(null);
  const [generationTimeout, setGenerationTimeout] = useState(DEFAULT_SETTINGS.timeout);
  const [tasks, setTasks] = useState([]);
  const [history, setHistory] = useState([]);
  const [historyLimit, setHistoryLimit] = useState(200);
  const [promptLibrary, setPromptLibrary] = useState([]);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [hostTheme, setHostTheme] = useState(() => (window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"));
  const [credentialBusy, setCredentialBusy] = useState(false);
  const [balanceState, setBalanceState] = useState({ state: "idle", credits: null, error: "" });
  const [balanceRefresh, setBalanceRefresh] = useState(0);
  const [notice, setNotice] = useState("");
  const locale = normalizeLocale(settings.locale);
  const t = useMemo(() => createTranslator(locale), [locale]);
  const i18n = useMemo(() => ({ locale, t }), [locale, t]);

  const activeCount = useMemo(
    () => tasks.filter((task) => ["queued", "generating", "paused", "ready-to-insert"].includes(task.status)).length,
    [tasks],
  );
  const activeProvider = useMemo(
    () => providers.find((provider) => provider.id === providerId) || null,
    [providers, providerId],
  );
  const activeNodeId = settings.providerId === providerId
    ? settings.nodeId
    : (activeProvider && activeProvider.defaultNodeId) || "";

  useEffect(() => {
    let mounted = true;
    runtimeBridge.bootstrap().then((state) => {
      if (!mounted) return;
      setSelection(state.selection || EMPTY_SELECTION);
      setTasks(state.tasks || []);
      setHistory(state.history || []);
      setHistoryLimit(Number(state.historyLimit) || 200);
      setPromptLibrary(state.promptLibrary || []);
      const nextProviders = Array.isArray(state.providers) ? state.providers : [];
      const previewProvider = isPanelPreview && nextProviders.find((provider) => provider.id === queryProvider);
      const nextSettings = {
        ...DEFAULT_SETTINGS,
        ...(state.settings || {}),
        ...(previewProvider ? { providerId: previewProvider.id, nodeId: previewProvider.defaultNodeId } : {}),
        ...(isPanelPreview && queryLocale ? { locale: queryLocale } : {}),
      };
      setProviders(nextProviders);
      setProviderId((current) => nextProviders.some((provider) => provider.id === current)
        ? current
        : previewProvider
          ? previewProvider.id
        : nextProviders.some((provider) => provider.id === nextSettings.providerId)
          ? nextSettings.providerId
          : (nextProviders[0] && nextProviders[0].id) || "");
      setSettings(nextSettings);
      setGenerationTimeout(nextSettings.timeout);
      if (state.theme && ["light", "dark"].includes(state.theme.hostTheme)) setHostTheme(state.theme.hostTheme);
    }).catch((error) => {
      if (!mounted) return;
      setSelection({ state: "error", label: t("cannotConnectPhotoshop"), detail: error.message });
      setNotice(error.message);
    });

    const unsubscribe = runtimeBridge.subscribe(({ type, payload }) => {
      if (type === "selection.changed") setSelection(payload);
      if (type === "tasks.changed") setTasks(payload);
      if (type === "history.changed") setHistory(payload);
      if (type === "prompts.changed") setPromptLibrary(payload);
      if (type === "settings.changed") {
        setSettings((current) => ({ ...current, ...payload, token: "" }));
        if (payload && payload.providerId) setProviderId(payload.providerId);
      }
      if (type === "theme.changed" && payload && ["light", "dark"].includes(payload.hostTheme)) {
        setHostTheme(payload.hostTheme);
      }
    });

    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => {
      mounted = false;
      unsubscribe();
      window.removeEventListener("resize", onResize);
    };
  }, []);

  useEffect(() => {
    modelRef.current = model;
  }, [model]);

  useEffect(() => {
    if (!providerId) return undefined;
    let cancelled = false;
    setModels([]);
    setModelStatus({ state: "idle", available: false, message: "" });
    setCatalogState({ state: "loading", error: "", fetchedAt: null });
    runtimeBridge.listModels(providerId, activeNodeId).then((catalog) => {
      if (cancelled) return;
      const nextModels = (catalog.models || []).map(profileModel);
      if (!nextModels.length) throw new Error(t("providerNoModels"));
      const preferredId = nextModels.some((option) => option.value === modelRef.current)
        ? modelRef.current
        : nextModels.some((option) => option.value === queryModel)
          ? queryModel
          : nextModels.some((option) => option.value === "gpt-image-2")
            ? "gpt-image-2"
            : nextModels[0].value;
      const preferred = nextModels.find((option) => option.value === preferredId);
      setModels(nextModels);
      setModel(preferredId);
      setOutputResolution(preferred.defaultResolution);
      setAspectRatio((current) => normalizeAspectRatio(preferred, current));
      setQuality(preferred.defaultQuality);
      setCatalogState({ state: "ready", error: "", fetchedAt: catalog.fetchedAt || Date.now() });
    }).catch((error) => {
      if (cancelled) return;
      setModels([]);
      setCatalogState({ state: "error", error: error.message || String(error), fetchedAt: null });
    });
    return () => { cancelled = true; };
  }, [providerId, activeNodeId, catalogRefresh]);

  useEffect(() => {
    if (!providerId || !model || !models.some((option) => option.value === model)) return undefined;
    let cancelled = false;
    setModelStatus({ state: "loading", available: false, message: "" });
    runtimeBridge.getModelStatus(providerId, activeNodeId, model).then((status) => {
      if (cancelled) return;
      setModelStatus({
        state: "ready",
        available: status.available === true,
        message: status.message || "",
        verification: status.verification || "live",
        checkedAt: status.checkedAt,
      });
    }).catch((error) => {
      if (cancelled) return;
      setModelStatus({ state: "error", available: false, message: error.message || String(error) });
    });
    return () => { cancelled = true; };
  }, [providerId, activeNodeId, model, models]);

  useEffect(() => {
    const settingsProvider = providers.find((provider) => provider.id === settings.providerId);
    if (!settingsOpen || aboutOpen || !settings.hasToken || !settings.providerId || !settingsProvider || !settingsProvider.supportsBalance) {
      setBalanceState({ state: "idle", credits: null, error: "" });
      return undefined;
    }
    let cancelled = false;
    setBalanceState((current) => ({ ...current, state: "loading", error: "" }));
    runtimeBridge.getBalance(settings.providerId).then((balance) => {
      if (cancelled) return;
      setBalanceState({
        state: "ready",
        credits: balance.credits,
        checkedAt: balance.checkedAt,
        error: "",
      });
    }).catch((error) => {
      if (cancelled) return;
      setBalanceState({ state: "error", credits: null, error: error.message || String(error) });
    });
    return () => { cancelled = true; };
  }, [settingsOpen, aboutOpen, settings.hasToken, settings.providerId, settings.tokenHint, balanceRefresh, providers]);

  const queueTask = async (parameters) => {
    setNotice("");
    try {
      await runtimeBridge.createTask({ providerId, model, prompt, ...parameters });
      setView("tasks");
    } catch (error) {
      setNotice(t("cannotCreateTask", { message: localizeRuntimeText(error.message, locale) }));
    }
  };

  const changeModel = (nextModel) => {
    const nextProfile = models.find((option) => option.value === nextModel);
    if (!nextProfile) return;
    setModel(nextModel);
    setOutputResolution(nextProfile.defaultResolution);
    setAspectRatio((current) => normalizeAspectRatio(nextProfile, current));
    setQuality(nextProfile.defaultQuality);
  };

  const cancelTask = async (id) => {
    try { await runtimeBridge.cancelTask(id); }
    catch (error) { setNotice(t("cannotCancelTask", { message: localizeRuntimeText(error.message, locale) })); }
  };

  const insertTask = async (id) => {
    try { await runtimeBridge.insertTask(id); }
    catch (error) { setNotice(t("cannotInsertLayer", { message: localizeRuntimeText(error.message, locale) })); }
  };

  const resumeTask = async (id) => {
    try { await runtimeBridge.resumeTask(id); }
    catch (error) { setNotice(t("cannotResume", { message: localizeRuntimeText(error.message, locale) })); }
  };

  const useHistoryRecord = (record) => {
    setPrompt(record.prompt || "");
    const requestedId = record.modelValue === "banana-edit" ? "nano-banana-2" : record.modelValue;
    const nextProfile = models.find((option) => option.value === requestedId);
    if (nextProfile) {
      setModel(nextProfile.value);
      setOutputResolution(normalizeResolution(nextProfile, legacyResolution(record), record.aspectRatio));
      setAspectRatio(record.aspectMode === "manual" ? normalizeAspectRatio(nextProfile, record.aspectRatio) : "auto");
      setQuality(nextProfile.qualities.includes(record.quality) ? record.quality : nextProfile.defaultQuality);
    }
    if (["5", "10", "20"].includes(String(record.timeout))) setGenerationTimeout(String(record.timeout));
    setNotice(nextProfile ? t("historyRestored") : t("historyPromptOnly"));
    setSettingsOpen(false);
    setView("create");
  };

  const savePromptFromGenerate = async (content) => {
    setNotice("");
    try {
      await runtimeBridge.createPrompt({ content });
      setNotice(t("promptSaved"));
    } catch (error) {
      setNotice(t("savePromptFailed", { message: localizeRuntimeText(error.message, locale) }));
    }
  };

  const clearHistory = async () => {
    try {
      const result = await runtimeBridge.clearHistory();
      setHistory([]);
      return result;
    } catch (error) {
      setNotice(t("clearHistoryFailed", { message: localizeRuntimeText(error.message, locale) }));
      throw error;
    }
  };

  const useLibraryPrompt = (item) => {
    setPrompt(item.content || "");
    setNotice(t("promptUsed", { title: item.title }));
    setSettingsOpen(false);
    setView("create");
  };

  const createLibraryPrompt = (input) => runtimeBridge.createPrompt(input);
  const updateLibraryPrompt = (id, input) => runtimeBridge.updatePrompt(id, input);
  const deleteLibraryPrompt = (id) => runtimeBridge.deletePrompt(id);

  const saveSettings = async () => {
    try {
      const saved = await runtimeBridge.saveSettings(settings);
      setSettings((current) => ({ ...current, ...saved, token: "" }));
      setProviderId(saved.providerId || providerId);
      setGenerationTimeout(saved.timeout || DEFAULT_SETTINGS.timeout);
      setNotice(t("settingsSaved"));
      setBalanceRefresh((value) => value + 1);
    } catch (error) {
      setNotice(t("settingsSaveFailed", { message: localizeRuntimeText(error.message, locale) }));
    }
  };

  const changeSettingsProvider = async (nextProviderId) => {
    const nextProvider = providers.find((provider) => provider.id === nextProviderId);
    setNotice("");
    setBalanceState({ state: "idle", credits: null, error: "" });
    try {
      const stored = await runtimeBridge.getSettings(nextProviderId);
      setSettings({ ...DEFAULT_SETTINGS, ...stored, token: "" });
    } catch (error) {
      setSettings((current) => ({
        ...current,
        providerId: nextProviderId,
        nodeId: nextProvider ? nextProvider.defaultNodeId : "",
        token: "",
        hasToken: false,
        tokenHint: "",
      }));
      setNotice(t("providerSettingsFailed", { message: localizeRuntimeText(error.message, locale) }));
    }
  };

  const deleteCredential = async () => {
    setCredentialBusy(true);
    try {
      const saved = await runtimeBridge.deleteCredential(settings.providerId);
      setSettings((current) => ({ ...current, ...saved, token: "" }));
      setBalanceState({ state: "idle", credits: null, error: "" });
      setNotice(t("keyDeleted"));
    } catch (error) {
      setNotice(t("deleteKeyFailed", { message: localizeRuntimeText(error.message, locale) }));
    } finally {
      setCredentialBusy(false);
    }
  };

  const isNarrow = panelMode
    ? (isPanelPreview ? Number(panelWidth) <= 320 : viewportWidth <= 320)
    : panelWidth === "300";
  const panelStyle = isPanelPreview
    ? { width: `${panelWidth}px` }
    : panelMode
      ? undefined
      : { "--ol-panel-width": `${panelWidth}px` };
  const resolvedTheme = settings.themeMode === "light" || settings.themeMode === "dark"
    ? settings.themeMode
    : hostTheme;

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
  }, [resolvedTheme]);

  useEffect(() => {
    document.documentElement.lang = locale;
    setNotice("");
  }, [locale]);

  const panel = (
    <div className={`ol-panel${isNarrow ? " is-narrow" : ""}`} style={panelStyle} data-theme={resolvedTheme}>
      {!panelMode && <div className="ol-panel-chrome"><span>Overlayer</span><span>{aboutOpen ? t("about") : settingsOpen ? t("settings") : view === "create" ? t("generate") : view === "tasks" ? t("tasks") : view === "history" ? t("history") : t("promptLibrary")}</span></div>}
      <header className="ol-app-header"><Brand /><button className="ol-icon-button" type="button" aria-label={t("settings")} onClick={() => { setAboutOpen(false); setSettingsOpen(true); }}><Settings size={16} /></button></header>
      {!settingsOpen && <AppTabs current={view} tasks={tasks} onChange={setView} />}
      {aboutOpen ? (
        <AboutView onBack={() => setAboutOpen(false)} />
      ) : settingsOpen ? (
        <SettingsView
          settings={settings}
          providers={providers}
          onChange={(patch) => setSettings((current) => ({ ...current, ...patch }))}
          onProviderChange={changeSettingsProvider}
          onSave={saveSettings}
          onBack={() => setSettingsOpen(false)}
          onAbout={() => setAboutOpen(true)}
          onDeleteCredential={deleteCredential}
          credentialBusy={credentialBusy}
          balanceState={balanceState}
          onRefreshBalance={() => setBalanceRefresh((value) => value + 1)}
          notice={notice}
        />
      ) : view === "create" ? (
        <GenerateView
          selection={selection}
          prompt={prompt}
          setPrompt={setPrompt}
          providers={providers}
          providerId={providerId}
          setProviderId={setProviderId}
          models={models}
          catalogState={catalogState}
          onRefreshModels={() => setCatalogRefresh((value) => value + 1)}
          model={model}
          setModel={changeModel}
          modelStatus={modelStatus}
          outputResolution={outputResolution}
          setOutputResolution={setOutputResolution}
          aspectRatio={aspectRatio}
          setAspectRatio={setAspectRatio}
          quality={quality}
          setQuality={setQuality}
          timeout={generationTimeout}
          setTimeoutValue={setGenerationTimeout}
          onQueue={queueTask}
          onSavePrompt={savePromptFromGenerate}
          notice={notice}
        />
      ) : view === "tasks" ? (
        <TasksView tasks={tasks} onCancel={cancelTask} onInsert={insertTask} onResume={resumeTask} />
      ) : view === "history" ? (
        <HistoryView records={history} limit={historyLimit} onUse={useHistoryRecord} onClear={clearHistory} />
      ) : (
        <PromptLibraryView
          items={promptLibrary}
          onUse={useLibraryPrompt}
          onCreate={createLibraryPrompt}
          onUpdate={updateLibraryPrompt}
          onDelete={deleteLibraryPrompt}
        />
      )}
    </div>
  );

  if (panelMode) return <I18nContext.Provider value={i18n}><main className="ol-prototype is-embedded">{panel}</main></I18nContext.Provider>;

  return (
    <I18nContext.Provider value={i18n}>
      <main className="ol-prototype">
        <section className="ol-reviewbar" aria-label={t("prototypeControls")}>
          <div><span className="ol-kicker">UI Prototype · v0.7</span><strong>{t("prototypeSummary")}</strong></div>
          <label>{t("page")}<SelectControl value={view} onChange={(event) => { setSettingsOpen(false); setView(event.target.value); }}><option value="create">{t("generate")}</option><option value="tasks">{t("tasks")} ({activeCount})</option><option value="history">{t("history")} ({history.length})</option><option value="prompts">{t("promptLibraryShort")} ({promptLibrary.length})</option></SelectControl></label>
          <label>{t("panelWidth")}<SelectControl value={panelWidth} onChange={(event) => setPanelWidth(event.target.value)}><option value="300">{t("narrowWidth")}</option><option value="340">{t("standardWidth")}</option><option value="400">{t("wideWidth")}</option></SelectControl></label>
        </section>
        <section className="ol-canvas">{panel}</section>
      </main>
    </I18nContext.Provider>
  );
}
