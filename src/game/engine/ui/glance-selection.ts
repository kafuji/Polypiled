import * as THREE from "three";
import { TILE_SIZE } from "../../constants";
import { setGlanceSelection } from "../../../plus/monster-glance/store";
import type { Camera } from "../camera/camera";
import type { RenderPipeline } from "../rendering/render-pipeline";
import type { MouseInput } from "../input/mouse-input";
import type { MovementInput } from "../input/movement-input";
import type { PointerTargeting } from "../input/pointer-targeting";
import type { PositionSelection } from "../input/position-selection";
import type { TileContextActions } from "./tile-context-actions";

/**
 * Polypiled: the map-square label (src/plus/monster-glance) for more than
 * the mouse. While a tile menu is open (a long press, the gamepad, the FPS
 * crosshair) or a position is being chosen, the label describes that
 * square, beside it on screen. Every frame the mouse label is also looked
 * up again, so it follows the square under the pointer as the camera moves.
 */
export interface GlanceSelectionDependencies {
  readonly renderPipeline: Pick<RenderPipeline, "scene" | "renderer">;
  readonly camera: Pick<Camera, "getActiveCamera">;
  readonly tileContextActions: Pick<TileContextActions, "selectedContextHighlightTile" | "fpsCrosshairContextMenuOpen">;
  readonly positionSelection: Pick<PositionSelection, "positionInputModeActive" | "positionCursor">;
  readonly pointerTargeting: Pick<PointerTargeting, "getTileUnderFpsCrosshair">;
  readonly movementInput: Pick<MovementInput, "isFpsMode">;
  readonly mouseInput: Pick<MouseInput, "refreshMonsterGlancePointer">;
}

export class GlanceSelection {
  private readonly point = new THREE.Vector3();
  /** The mouse lookup raycasts, so a resting pointer is looked up again a few times a second, not every frame. */
  private nextPointerRefreshMs = 0;

  constructor(private readonly dependencies: GlanceSelectionDependencies) {}

  /** The square a menu or a position cursor is on, if any. */
  selectedTile(): { x: number; y: number } | null {
    const { tileContextActions, positionSelection } = this.dependencies;
    if (tileContextActions.fpsCrosshairContextMenuOpen && this.dependencies.movementInput.isFpsMode()) {
      const target = tileContextActions.selectedContextHighlightTile ?? this.dependencies.pointerTargeting.getTileUnderFpsCrosshair();
      return target ? { x: target.x, y: target.y } : null;
    }
    if (tileContextActions.selectedContextHighlightTile) return tileContextActions.selectedContextHighlightTile;
    if (positionSelection.positionInputModeActive) return positionSelection.positionCursor;
    return null;
  }

  update(nowMs: number = performance.now()): void {
    const tile = this.selectedTile();
    const screen = tile ? this.toScreen(tile.x, tile.y) : null;
    setGlanceSelection(tile && screen ? { tileX: tile.x, tileY: tile.y, clientX: screen.x, clientY: screen.y } : null);
    if (!tile && nowMs >= this.nextPointerRefreshMs) {
      this.nextPointerRefreshMs = nowMs + 100;
      this.dependencies.mouseInput.refreshMonsterGlancePointer();
    }
  }

  private toScreen(tileX: number, tileY: number): { x: number; y: number } | null {
    const camera = this.dependencies.camera.getActiveCamera();
    if (!camera) return null;
    const point = this.point.set(tileX * TILE_SIZE, -tileY * TILE_SIZE, 0);
    this.dependencies.renderPipeline.scene.localToWorld(point);
    point.project(camera);
    if (point.z > 1 || point.z < -1) return null;
    const rect = this.dependencies.renderPipeline.renderer.domElement.getBoundingClientRect();
    return {
      x: Math.round(rect.left + ((point.x + 1) / 2) * rect.width),
      y: Math.round(rect.top + ((1 - point.y) / 2) * rect.height),
    };
  }

  dispose(): void {
    setGlanceSelection(null);
  }
}
