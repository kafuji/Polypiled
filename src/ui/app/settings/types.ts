import type {
  Nh3dClientOptions
} from "../../../game/ui-types";

/** Client option descriptors, keys, tabs and safe-zone preview contracts. */
export type TilesetBackgroundRemovalMode =
  Nh3dClientOptions["tilesetBackgroundRemovalMode"];

export type ClientOptionToggle = {
  key: ClientOptionToggleKey;
  label: string;
  description: string;
  type: "boolean";
  developerOnly?: boolean;
};

export type ClientOptionSelect = {
  key:
  | "locale"
  | "tilesetMode"
  | "asciiColorMode"
  | "minimapColorMode"
  | "tilesetPath"
  | "antialiasing"
  | "inventoryFixedTileSize"
  | "desktopTouchInterfaceMode"
  | "bloodDetail"
  | "musicPack";
  label: string;
  description: string;
  type: "select";
  disabled?: boolean;
  developerOnly?: boolean;
  options: {
    value: string;
    label: string;
  }[];
};

export type ClientOptionSlider = {
  key:
  | "brightness"
  | "contrast"
  | "gamma"
  | "minimapScale"
  | "uiFontScale"
  | "liveMessageLogFontScale"
  | "desktopMessageLogWindowScale"
  // nh3d-plus: desktop message log background opacity slider.
  | "desktopMessageLogBackgroundOpacity"
  | "controllerFpsMoveRepeatMs"
  | "fpsFov"
  | "fpsLookSensitivityX"
  | "fpsLookSensitivityY"
  | "bloodStrength"
  | "liveMessageDisplayTimeMs"
  | "liveMessageFadeOutTimeMs"
  | "manualMobileBottomSafeZoneVerticalPx"
  | "manualMobileBottomSafeZoneHorizontalPx"
  | "manualMobileRightSafeZoneHorizontalPx"
  | "musicVolume";
  label: string;
  description: string;
  type: "slider";
  min: number;
  max: number;
  step: number;
  developerOnly?: boolean;
};

export type ClientOptionColor = {
  key: "bloodColorLightHex" | "bloodColorDarkHex" | "bloodMistColorHex";
  label: string;
  description: string;
  type: "color";
  developerOnly?: boolean;
};

export type ClientOptionGroupHeader = {
  key: string;
  label: string;
  type: "group";
  developerOnly?: boolean;
};

export type ClientOptionSectionHeader = {
  key: string;
  label: string;
  type: "section";
  developerOnly?: boolean;
};

export type ClientOption =
  | { key: "uiFontFamily"; label: string; description: string; type: "font"; developerOnly?: boolean }
  | ClientOptionGroupHeader
  | ClientOptionSectionHeader
  | ClientOptionToggle
  | ClientOptionSelect
  | ClientOptionSlider
  | ClientOptionColor;

export type ClientOptionsTabId =
  | "buttons"
  | "display"
  | "mobile"
  | "controls"
  | "sound"
  | "combat"
  | "compatibility"
  | "updates"
  | "saves"
  | "vr";

export type ClientOptionsTab = {
  id: ClientOptionsTabId;
  label: string;
  description: string;
  groupKey: string;
};

export type ManualSafeZonePreview = {
  side: "bottom" | "right";
  sizePx: number;
};

export type ClientOptionToggleKey =
  | "asciiTilesForWalls"
  | "asciiTilesForFloors"
  | "fpsMode"
  | "lightingEnabled"
  | "smoothExploredEdges"
  | "roundedWalls"
  | "darkWallTops"
  | "dynamicLighting"
  | "fpsFlattenEntityBillboards"
  | "fpsHeldWeaponVisible"
  | "playerHeldWeaponOverlayVisible"
  | "fpsWasdKeyboardMovementEnabled"
  | "showItemsUnderPlayerInOverheadTilesMode"
  | "controllerEnabled"
  | "invertLookYAxis"
  | "cameraRelativeMovement"
  | "snapCameraYawToNearest45"
  | "invertTouchPanningDirection"
  | "animatedMovement"
  | "uiAnimations"
  | "uiTileBackgroundRemoval"
  | "tilesetUseTileAspectRatio"
  | "tilesetUseHiResTiles"
  | "tilesetUse3dTerrainModels"
  | "minimap"
  | "reduceInventoryMotion"
  | "inventoryTileOnlyMotion"
  | "inventoryScreen"
  | "damageNumbers"
  | "displayStatChangesAbovePlayer"
  | "displayXpGainsAbovePlayer"
  | "tileShakeOnHit"
  | "bloodMist"
  | "bloodGround"
  | "monsterShatter"
  | "monsterShatterBloodBorders"
  | "liveMessageLog"
  | "wikiLinks"
  | "hudMessageBanners"
  | "hudLevelTitleCards"
  | "hudImpactEffects"
  | "hudLowHpPulse"
  | "hudPlaceAtmosphere"
  | "hudLineOfFire"
  | "hudDeathRecap"
  | "hudFirstTimeHints"
  | "hudMonsterMoods"
  | "hudPetHearts"
  | "hudConditionNotices"
  | "hudActionButtons"
  | "hudStopReason"
  | "hudAchievementNotices"
  | "hudMapJournalButtons"
  | "hudFootsteps"
  | "hudAmbientSound"
  | "portraitDialog"
  | "showPersistentMobileMessageLog"
  | "rumbleEnabled"
  | "manualMobileBottomSafeZoneEnabled"
  | "showVersionNotificationsOnLaunch"
  | "soundEnabled"
  | "blockAmbientOcclusion"
  | "overrideNh5DarkCorridorWallTiles"
  | "darkCorridorWallTileOverrideEnabled"
  | "darkCorridorWallSolidColorOverrideEnabled";

export type ClientOptionLookSensitivityKey =
  | "fpsLookSensitivityX"
  | "fpsLookSensitivityY";
