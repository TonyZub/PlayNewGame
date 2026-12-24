export {
  LOCALE_STORAGE_KEY,
  MESSAGES,
  applyDocumentLocale,
  detectInitialLocale,
  getLocalizedGameSubtitle,
  getMessages,
  persistLocale,
} from './i18n';
export type { DetectLocaleOptions, I18nStrings, Locale, StageStateKey } from './i18n';
export {
  CREATE_GAME_AI_PROMPT,
  CREATE_GAME_SKILL_URL,
  PLAYNEWGAME_REPO_URL,
  copyTextToClipboard,
  createAiPromptSection,
} from './ai-prompt';
export type { AiPromptSectionHandle, AiPromptSectionOptions } from './ai-prompt';
export {
  LIVING_PHOTO_HOLD_MS,
  LIVING_PHOTO_SCAN_MS,
  LIVING_PHOTO_TOTAL_MS,
  LivingPhotoTransition,
  attachDropzone,
  drawScanOverlayFrame,
  loadGalleryManifest,
  parseGalleryManifest,
  renderGallery,
} from './dropzone';
export type {
  DropzoneOptions,
  GalleryCartridge,
  GalleryManifest,
  GalleryRenderOptions,
  LivingPhotoCallbacks,
  LivingPhotoTimings,
  StageState,
} from './dropzone';
export {
  MAX_CARTRIDGE_BYTES,
  SANDBOX_ATTRIBUTES,
  SandboxHost,
  buildSandboxSrcdoc,
  inspectCartridgeBytes,
  triggerCartridgeDownload,
} from './sandbox-host';
export type { InspectCartridgeOptions, LoadedCartridge } from './sandbox-host';
export {
  XRayInspector,
  buildXRayReport,
  formatBytes,
  formatHexOffset,
  formatPercent,
} from './xray-inspector';
export type {
  XRayBudgetBreakdown,
  XRayChunkRow,
  XRayCrcStatus,
  XRayInspectorOptions,
  XRayReport,
} from './xray-inspector';
