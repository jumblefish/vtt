/* Interactive map: base/overlay images, grid, fog of war, notes, tokens, tooltips. */

import { BUILTIN_MAPS, clamp, uid } from "./core.js";
import { MODE_LABELS, RULER_MODES, measure, rulerGeometry, rulerSummary } from "./ruler.js";
import { lightingForPhase, phaseForClock } from "./world-clock.js";
import { conditionHasEffect } from "./weather.js";
import {
  confirmDialog,
  copyImage,
  copyText,
  escapeHtml,
  isBitmapImageFile,
  openFormDialog,
  optimizeImageFile,
  toast,
} from "./ui.js";
import { MAP_MAX_EDGE, OVERLAY_MAX_EDGE } from "./image-optimizer.js";

const MIN_FOG_RADIUS = 8;
const MAX_FOG_RADIUS = 320;
const NOTE_HIT_RADIUS = 13;

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Image failed to load"));
    img.src = src;
  });
}

function normalizeRect(x1, y1, x2, y2) {
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    w: Math.abs(x2 - x1),
    h: Math.abs(y2 - y1),
  };
}

function hexToRgba(hex, alpha) {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!match) return `rgba(224,177,92,${alpha})`;
  const n = parseInt(match[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

function sourceSignature(source) {
  if (!source) return "none";
  return `${source.kind}|${source.key || ""}|${source.name || ""}|${source.dataUrl ? source.dataUrl.length : 0}|${source.dataUrl ? source.dataUrl.slice(0, 48) : ""}`;
}

function fogSignature(fog) {
  const ops = fog?.ops ?? [];
  return `${fog?.enabled ? 1 : 0}|${ops.length}|${ops[0]?.id ?? ""}|${ops[ops.length - 1]?.id ?? ""}`;
}

function overlaySignature(overlay) {
  if (!overlay) return "none";
  return `${overlay.name || ""}|${overlay.dataUrl ? overlay.dataUrl.length : 0}|${overlay.dataUrl ? overlay.dataUrl.slice(0, 48) : ""}`;
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateText(text, max = 26) {
  const value = String(text || "");
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

export class MapView {
  constructor(store) {
    this.store = store;

    this.canvas = document.getElementById("map-canvas");
    this.wrap = document.getElementById("map-wrap");
    this.ctx = this.canvas.getContext("2d");
    this.tooltipEl = document.getElementById("token-tooltip");
    this.loadingEl = document.getElementById("map-loading");
    this.emptyEl = document.getElementById("map-empty");
    this.toolHintEl = document.getElementById("map-tool-hint");
    this.fogHintEl = document.getElementById("player-fog-hint");
    this.zoomLabel = document.getElementById("zoom-label");
    this.fogSizeLabel = document.getElementById("fog-size-label");
    this.statusMap = document.getElementById("status-map");
    this.statusCursor = document.getElementById("status-cursor");
    this.statusTokens = document.getElementById("status-tokens");
    this.statusFog = document.getElementById("status-fog");

    this.img = null;
    this.imgW = 1600;
    this.imgH = 1000;
    this.overlayImg = null;
    this.overlayImgSrc = null;
    this.overlaySig = null;
    this.sourceSig = null;
    this.scaleOnNextLoad = false;

    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;
    this.fitScale = 1;
    this.hasFitted = false;
    this.pendingViewport = null;

    this.viewMode = "gm";
    this.tool = "select";
    this.fogShape = "brush";
    this.fogMode = "reveal";
    this.fogRadius = 80;
    this.rulerMode = "distance";
    this.ruler = null;
    this.rulerDrag = null;
    this.weatherTimer = null;

    this.selectedTokenId = null;
    this.drag = null;
    this.hoverTokenId = null;
    this.rectStart = null;
    this.rectCurrent = null;
    this.polyPoints = null;
    this.polyCursor = null;
    this.brushPoints = null;
    this.pointer = { x: 0, y: 0, inside: false };
    this.tooltipTokenId = null;
    this.tooltipPinned = false;
    this.tooltipHideTimer = null;

    this.dpr = 1;
    this.raf = 0;
    this.fogCanvas = document.createElement("canvas");
    this.fogCtx = this.fogCanvas.getContext("2d", { willReadFrequently: true });
    this.fogScale = 1;
    this.fogDirty = true;
    this.lastFogOpsCount = -1;
    this.lastFogSig = null;

    this.tokenImageCache = new Map();
    this.loadSerial = 0;

    this.bindCanvas();
    this.bindToolbar();
    this.bindTooltip();
    this.observeSize();

    this.store.on("map", () => this.syncFromState());
    this.store.on("tokens", () => {
      if (this.selectedTokenId && !this.store.state.tokens.some((t) => t.id === this.selectedTokenId)) {
        this.selectedTokenId = null;
      }
      this.syncStatus();
      this.requestRender();
    });
    this.store.on("notes", () => {
      this.updateFogHint();
      this.requestRender();
    });
    this.store.on("world", () => {
      this.requestRender();
      this.syncWeatherLoop();
    });
    this.store.on("replaced", () => {
      this.selectedTokenId = null;
      this.closeTooltip();
      this.scaleOnNextLoad = false;
      this.resetTransientTools();
      this.syncFromState();
    });

    this.syncFromState(true);
    this.syncWeatherLoop();
  }

  get state() { return this.store.state; }
  get mapState() { return this.store.state.map; }

  /* ========================================================================
     Setup
     ======================================================================== */

  observeSize() {
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.wrap);
    this.handleResize();
  }

  handleResize() {
    const rect = this.wrap.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    const oldWidth = this.canvas.clientWidth;
    const oldHeight = this.canvas.clientHeight;
    let centerImage = null;
    if (this.img && oldWidth > 0 && oldHeight > 0 && this.hasFitted) {
      centerImage = {
        x: (oldWidth / 2 - this.offsetX) / this.scale,
        y: (oldHeight / 2 - this.offsetY) / this.scale,
      };
    }
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.canvas.width = Math.max(1, Math.round(rect.width * this.dpr));
    this.canvas.height = Math.max(1, Math.round(rect.height * this.dpr));
    if (!this.img) {
      this.requestRender();
      return;
    }
    if (!this.hasFitted) {
      this.fitToView();
    } else if (centerImage) {
      this.offsetX = rect.width / 2 - centerImage.x * this.scale;
      this.offsetY = rect.height / 2 - centerImage.y * this.scale;
      this.requestRender();
    }
  }

  bindCanvas() {
    const canvas = this.canvas;
    canvas.addEventListener("pointerdown", (event) => this.onPointerDown(event));
    canvas.addEventListener("pointermove", (event) => this.onPointerMove(event));
    canvas.addEventListener("pointerup", (event) => this.onPointerUp(event));
    canvas.addEventListener("pointercancel", (event) => this.onPointerUp(event));
    canvas.addEventListener("pointerleave", () => {
      this.pointer.inside = false;
      if (this.statusCursor) this.statusCursor.textContent = "—";
      if (!this.drag) this.scheduleTooltipHide(240);
      this.updateCanvasCursor();
      this.requestRender();
    });
    canvas.addEventListener("pointerenter", () => {
      this.pointer.inside = true;
    });
    canvas.addEventListener("wheel", (event) => {
      event.preventDefault();
      const point = this.eventScreenPoint(event);
      const factor = clamp(Math.exp(-event.deltaY * 0.0014), 0.55, 1.9);
      this.zoomAt(factor, point.x, point.y);
    }, { passive: false });
    canvas.addEventListener("contextmenu", (event) => event.preventDefault());
    canvas.addEventListener("dblclick", (event) => {
      event.preventDefault();
      if (this.viewMode !== "gm") return;
      if (this.tool === "fog" && this.fogShape === "poly") this.finishPolygon();
    });
  }

  bindToolbar() {
    const on = (id, event, handler) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener(event, handler);
    };

    on("tool-select", "click", () => this.setTool("select"));
    on("tool-pan", "click", () => this.setTool("pan"));
    on("tool-fog", "click", () => this.setTool(this.tool === "fog" ? "select" : "fog"));
    on("tool-note", "click", () => this.setTool(this.tool === "note" ? "select" : "note"));
    on("tool-ruler", "click", () => this.setTool(this.tool === "ruler" ? "select" : "ruler"));
    on("ruler-mode", "change", (event) => {
      this.rulerMode = RULER_MODES.includes(event.target.value) ? event.target.value : "distance";
      this.ruler = null;
      this.setTool("ruler");
      this.updateToolHint();
      this.requestRender();
    });

    on("fog-shape", "change", (event) => {
      this.fogShape = event.target.value;
      this.cancelFogGesture();
      this.setTool("fog");
      this.updateToolHint();
      this.requestRender();
    });
    const fogMode = document.getElementById("fog-mode");
    fogMode?.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-fog-mode]");
      if (!btn) return;
      this.fogMode = btn.dataset.fogMode === "hide" ? "hide" : "reveal";
      fogMode.querySelectorAll("[data-fog-mode]").forEach((el) => {
        el.classList.toggle("is-active", el.dataset.fogMode === this.fogMode);
      });
      this.setTool("fog");
      this.updateToolHint();
      this.requestRender();
    });
    on("fog-size", "input", (event) => {
      this.fogRadius = clamp(Number(event.target.value) || 80, MIN_FOG_RADIUS, MAX_FOG_RADIUS);
      if (this.fogSizeLabel) this.fogSizeLabel.textContent = String(Math.round(this.fogRadius));
      this.requestRender();
    });

    on("fog-undo", "click", () => this.undoFog());
    on("fog-clear", "click", () => this.clearFog());
    on("zoom-out", "click", () => this.zoomBy(0.8));
    on("zoom-in", "click", () => this.zoomBy(1.25));
    on("zoom-fit", "click", () => this.fitToView());
    on("zoom-label", "click", () => this.resetToHundred());

    const layersBtn = document.getElementById("btn-layers");
    const layersPanel = document.getElementById("layers-panel");
    const setLayersOpen = (open) => {
      if (!layersPanel || !layersBtn) return;
      layersPanel.hidden = !open;
      layersBtn.setAttribute("aria-expanded", String(open));
    };
    layersBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      setLayersOpen(layersPanel.hidden);
      this.syncToolbar();
    });
    document.addEventListener("pointerdown", (event) => {
      if (!layersPanel || layersPanel.hidden) return;
      if (layersPanel.contains(event.target) || layersBtn?.contains(event.target)) return;
      setLayersOpen(false);
    });

    on("layer-grid", "change", (event) => {
      this.mapState.grid.enabled = event.target.checked;
      this.store.commit("map");
    });
    on("grid-size", "input", (event) => {
      const value = clamp(Number(event.target.value) || 40, 5, 400);
      this.mapState.grid.size = value;
      this.requestRender();
      this.store.saveSoon(500);
    });
    on("layer-notes", "change", (event) => {
      this.mapState.notes.enabled = event.target.checked;
      this.store.commit("map");
    });
    on("layer-overlay", "change", (event) => {
      if (!this.mapState.overlay.dataUrl) {
        event.target.checked = false;
        toast("Upload an overlay image first.", "warning");
        return;
      }
      this.mapState.overlay.enabled = event.target.checked;
      this.store.commit("map");
    });
    on("overlay-opacity", "input", (event) => {
      this.mapState.overlay.opacity = clamp(Number(event.target.value) / 100, 0, 1);
      this.requestRender();
      this.store.saveSoon(500);
    });
    on("layer-fog", "change", (event) => {
      this.mapState.fog.enabled = event.target.checked;
      if (!event.target.checked) {
        toast("Fog is disabled — players can see the entire map.", "warning", 4500);
      }
      this.store.commit("map");
      this.updateFogHint();
    });

    on("btn-upload-map", "click", () => document.getElementById("file-map")?.click());
    on("map-empty-upload", "click", () => document.getElementById("file-map")?.click());
    on("file-map", "change", (event) => this.handleMapUpload(event.target.files?.[0]));
    on("btn-upload-overlay", "click", () => document.getElementById("file-overlay")?.click());
    on("file-overlay", "change", (event) => this.handleOverlayUpload(event.target.files?.[0]));
    on("btn-clear-overlay", "click", () => this.clearOverlay());

    document.querySelectorAll("[data-map-key]").forEach((btn) => {
      btn.addEventListener("click", () => this.chooseBuiltinMap(btn.dataset.mapKey));
    });

    // Keyboard commands that belong to the map itself.
    document.addEventListener("keydown", (event) => {
      if (event.defaultPrevented) return;
      const tag = event.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || event.target?.isContentEditable) return;
      if (event.key === "Escape") {
        if (this.polyPoints) {
          this.cancelFogGesture();
          this.requestRender();
          event.preventDefault();
        } else if (!this.tooltipEl.hidden) {
          this.closeTooltip();
          event.preventDefault();
        } else if (this.selectedTokenId) {
          this.selectToken(null);
          event.preventDefault();
        } else if (!layersPanel?.hidden) {
          setLayersOpen(false);
        }
      } else if (event.key === "Enter" && this.polyPoints) {
        this.finishPolygon();
        event.preventDefault();
      }
    });
  }

  bindTooltip() {
    if (!this.tooltipEl) return;
    this.tooltipEl.addEventListener("pointerenter", () => {
      clearTimeout(this.tooltipHideTimer);
    });
    this.tooltipEl.addEventListener("pointerleave", () => {
      if (!this.tooltipPinned) this.scheduleTooltipHide(180);
    });
    this.tooltipEl.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-tt-action]");
      if (!btn) return;
      this.handleTooltipAction(btn.dataset.ttAction);
    });
  }

  /* ========================================================================
     State synchronisation
     ======================================================================== */

  syncFromState(force = false) {
    const mapState = this.mapState;
    const sig = sourceSignature(mapState.source);
    if (force || sig !== this.sourceSig) {
      this.loadSource();
    }
    const overlaySig = overlaySignature(mapState.overlay);
    if (force || overlaySig !== this.overlaySig) {
      this.overlaySig = overlaySig;
      this.loadOverlayImage();
    }
    const fogSig = fogSignature(mapState.fog);
    if (force || fogSig !== this.lastFogSig) {
      this.lastFogSig = fogSig;
      this.buildFog();
    }
    const badge = document.getElementById("map-view-badge");
    if (badge) badge.textContent = this.mapState.fog.enabled ? "Player view · fog active" : "Player view · fog off";
    this.syncToolbar();
    this.syncStatus();
    this.updateFogHint();
    this.updateToolHint();
    this.updateCanvasCursor();
    this.requestRender();
  }

  syncToolbar() {
    const mapState = this.mapState;
    const setChecked = (id, value) => {
      const el = document.getElementById(id);
      if (el) el.checked = Boolean(value);
    };
    const setValue = (id, value) => {
      const el = document.getElementById(id);
      if (el && document.activeElement !== el) el.value = String(value);
    };

    setChecked("layer-grid", mapState.grid.enabled);
    setValue("grid-size", Math.round(mapState.grid.size));
    setChecked("layer-notes", mapState.notes.enabled);
    setChecked("layer-overlay", mapState.overlay.enabled);
    setValue("overlay-opacity", Math.round(mapState.overlay.opacity * 100));
    setChecked("layer-fog", mapState.fog.enabled);
    setValue("fog-size", this.fogRadius);
    setValue("ruler-mode", this.rulerMode);
    if (this.fogSizeLabel) this.fogSizeLabel.textContent = String(Math.round(this.fogRadius));
    const overlayName = document.getElementById("overlay-name");
    if (overlayName) overlayName.textContent = mapState.overlay.dataUrl ? (mapState.overlay.name || "Overlay image") : "No overlay loaded";
    const sourceName = document.getElementById("map-source-name");
    if (sourceName) sourceName.textContent = mapState.source.name || "Untitled map";

    document.querySelectorAll("[data-map-key]").forEach((btn) => {
      btn.classList.toggle("is-current", mapState.source.kind === "builtin" && mapState.source.key === btn.dataset.mapKey);
    });

    if (this.zoomLabel) this.zoomLabel.textContent = `${Math.round(this.scale * 100)}%`;
    this.updateToolHint();
  }

  syncStatus() {
    if (this.statusMap) {
      this.statusMap.textContent = this.img
        ? `${this.mapState.source.name} · ${this.imgW}×${this.imgH}`
        : "No map loaded";
    }
    if (this.statusTokens) {
      const count = this.state.tokens.length;
      this.statusTokens.textContent = `${count} token${count === 1 ? "" : "s"}`;
    }
    if (this.statusFog) {
      const count = this.mapState.fog.ops.length;
      this.statusFog.textContent = `${count} fog mark${count === 1 ? "" : "s"}`;
    }
  }

  updateFogHint() {
    if (!this.fogHintEl) return;
    const hasReveal = this.mapState.fog.ops.some((op) => op.mode === "reveal");
    const show = this.viewMode === "player" && this.img && this.mapState.fog.enabled && !hasReveal;
    this.fogHintEl.hidden = !show;
  }

  updateToolHint() {
    if (!this.toolHintEl) return;
    if (this.viewMode !== "gm" || (this.tool !== "fog" && this.tool !== "note" && this.tool !== "ruler")) {
      this.toolHintEl.hidden = true;
      this.toolHintEl.innerHTML = "";
      return;
    }
    let html = "";
    if (this.tool === "ruler") {
      const summary = this.getRuler()?.summary;
      const shape = MODE_LABELS[this.rulerMode] || "Distance";
      html = `<span>Drag to measure · ${shape}${summary ? ` · ${summary}` : ""}</span><kbd>Esc</kbd>`;
    } else if (this.tool === "note") {
      html = '<span>Click the map to pin a GM note</span><kbd>Esc</kbd>';
    } else if (this.fogShape === "brush") {
      html = `<span>Drag to ${this.fogMode} · brush ${Math.round(this.fogRadius)}px</span><kbd>Esc</kbd>`;
    } else if (this.fogShape === "rect") {
      html = `<span>Drag a rectangle to ${this.fogMode}</span><kbd>Esc</kbd>`;
    } else {
      html = `<span>Click points to ${this.fogMode} · double-click or</span><kbd>Enter</kbd><span>to finish</span><kbd>Esc</kbd>`;
    }
    this.toolHintEl.innerHTML = html;
    this.toolHintEl.hidden = false;
  }

  /* ========================================================================
     Source / overlay loading
     ======================================================================== */

  async loadSource() {
    const source = this.mapState.source;
    const sig = sourceSignature(source);
    const previous = this.img ? { w: this.imgW, h: this.imgH } : null;
    this.sourceSig = sig;
    this.loadSerial += 1;
    const serial = this.loadSerial;

    const src = source.kind === "builtin"
      ? BUILTIN_MAPS[source.key]?.src
      : source.dataUrl;

    if (!src) {
      this.img = null;
      this.emptyEl.hidden = false;
      this.loadingEl.hidden = true;
      this.buildFog();
      this.requestRender();
      this.syncStatus();
      return;
    }

    this.loadingEl.hidden = false;
    this.emptyEl.hidden = true;
    try {
      const img = await loadImage(src);
      if (serial !== this.loadSerial) return;
      this.img = img;
      this.imgW = img.naturalWidth || img.width;
      this.imgH = img.naturalHeight || img.height;
      if (previous && this.scaleOnNextLoad && previous.w > 0 && previous.h > 0) {
        this.scaleOverlay(previous.w, previous.h, this.imgW, this.imgH);
      }
      this.scaleOnNextLoad = false;
      this.hasFitted = false;
      this.buildFog();
      if (this.pendingViewport) {
        this.fitToView();
        this.applyPendingViewport({ consume: true });
      } else {
        this.fitToView();
      }
      this.loadingEl.hidden = true;
      this.emptyEl.hidden = true;
      this.syncStatus();
      this.syncToolbar();
      this.updateFogHint();
      this.requestRender();
    } catch (error) {
      if (serial !== this.loadSerial) return;
      console.error("[OSR VTT] map failed to load", error);
      this.img = null;
      this.loadingEl.hidden = true;
      this.emptyEl.hidden = false;
      if (this.sourceSig) this.sourceSig = null;
      toast("Could not load that map image. Try another file.", "error", 5000);
      this.requestRender();
      this.syncStatus();
    }
  }

  async loadOverlayImage() {
    const overlay = this.mapState.overlay;
    const src = overlay.dataUrl;
    if (!src) {
      this.overlayImg = null;
      this.overlayImgSrc = null;
      this.requestRender();
      return;
    }
    if (src === this.overlayImgSrc) return;
    try {
      const img = await loadImage(src);
      if (this.mapState.overlay.dataUrl !== src) return;
      this.overlayImg = img;
      this.overlayImgSrc = src;
      this.requestRender();
    } catch (error) {
      console.warn("[OSR VTT] overlay failed", error);
      this.overlayImg = null;
      this.overlayImgSrc = null;
      this.requestRender();
      toast("Could not load the overlay image.", "error");
    }
  }

  scaleOverlay(oldW, oldH, newW, newH) {
    const rx = newW / oldW;
    const ry = newH / oldH;
    if (!Number.isFinite(rx) || !Number.isFinite(ry) || rx <= 0 || ry <= 0) return;
    const rAvg = Math.sqrt(rx * ry);
    let touched = false;

    for (const token of this.state.tokens) {
      token.x = clamp(token.x * rx, 0, newW);
      token.y = clamp(token.y * ry, 0, newH);
      token.r = clamp(token.r * rAvg, 4, 2000);
      touched = true;
    }
    for (const note of this.mapState.notes.items) {
      note.x = clamp(note.x * rx, 0, newW);
      note.y = clamp(note.y * ry, 0, newH);
      touched = true;
    }
    for (const op of this.mapState.fog.ops) {
      if (op.shape.type === "rect") {
        op.shape.x *= rx;
        op.shape.y *= ry;
        op.shape.w *= rx;
        op.shape.h *= ry;
      } else {
        for (const p of op.shape.points) {
          p.x *= rx;
          p.y *= ry;
        }
        if (op.shape.radius) op.shape.radius *= rAvg;
      }
      touched = true;
    }
    if (touched) {
      this.store.touch();
      this.store.saveSoon(500);
      this.store.emit("tokens");
      this.store.emit("notes");
      toast("Overlay positions scaled to the new map. Use undo or reload a session if it looks off.", "info", 5000);
    }
  }

  chooseBuiltinMap(key) {
    const builtin = BUILTIN_MAPS[key];
    if (!builtin) return;
    if (this.mapState.source.kind === "builtin" && this.mapState.source.key === key && this.img) {
      this.fitToView();
      return;
    }
    this.scaleOnNextLoad = Boolean(this.img);
    this.mapState.source = { kind: "builtin", key, src: builtin.src, dataUrl: null, name: builtin.name };
    this.closeTooltip();
    this.selectToken(null);
    this.store.commit("map");
    toast(`Loaded ${builtin.name}.`, "success", 2600);
  }

  async handleMapUpload(file) {
    if (!file) return;
    if (!isBitmapImageFile(file)) {
      toast("Choose a bitmap image file (PNG, JPG, WebP, GIF, or AVIF).", "warning");
      return;
    }
    if (file.size > 24 * 1024 * 1024) {
      toast("That image is too large (24 MB maximum).", "warning", 5000);
      return;
    }
    try {
      const optimized = await optimizeImageFile(file, { maxEdge: MAP_MAX_EDGE, label: "Map" });
      this.scaleOnNextLoad = Boolean(this.img);
      this.mapState.source = { kind: "data", key: null, src: null, dataUrl: optimized.dataUrl, name: file.name || "Uploaded map" };
      this.closeTooltip();
      this.selectToken(null);
      this.store.commit("map");
      toast(`Map loaded: ${file.name}`, "success", 3200);
      if (optimized.changed) toast(optimized.message, "info", 6500);
    } catch (error) {
      console.error(error);
      toast("Could not read that image.", "error");
    } finally {
      const input = document.getElementById("file-map");
      if (input) input.value = "";
    }
  }

  async handleOverlayUpload(file) {
    if (!file) return;
    if (!isBitmapImageFile(file)) {
      toast("Choose a bitmap image file for the overlay.", "warning");
      return;
    }
    if (file.size > 24 * 1024 * 1024) {
      toast("That overlay is too large (24 MB maximum).", "warning", 5000);
      return;
    }
    try {
      const optimized = await optimizeImageFile(file, { maxEdge: OVERLAY_MAX_EDGE, label: "Overlay" });
      this.mapState.overlay = {
        enabled: true,
        name: file.name || "Overlay image",
        dataUrl: optimized.dataUrl,
        opacity: this.mapState.overlay.opacity || 0.55,
      };
      this.store.commit("map");
      toast(`Overlay loaded: ${file.name}. Use the Layers panel to adjust opacity.`, "success", 4000);
      if (optimized.changed) toast(optimized.message, "info", 6500);
    } catch (error) {
      console.error(error);
      toast("Could not read that overlay image.", "error");
    } finally {
      const input = document.getElementById("file-overlay");
      if (input) input.value = "";
    }
  }

  async clearOverlay() {
    if (!this.mapState.overlay.dataUrl) return;
    const ok = await confirmDialog({
      title: "Remove overlay image?",
      message: "The base map, fog, tokens, and notes will stay. This only removes the overlay image.",
      confirmLabel: "Remove overlay",
      danger: true,
    });
    if (!ok) return;
    this.mapState.overlay = { enabled: false, name: "", dataUrl: null, opacity: 0.55 };
    this.overlayImg = null;
    this.overlayImgSrc = null;
    this.overlaySig = null;
    this.store.commit("map");
    toast("Overlay removed.", "info");
  }

  /* ========================================================================
     Fog of war
     ======================================================================== */

  buildFog() {
    if (!this.img) {
      this.fogDirty = false;
      return;
    }
    const maxDim = 2400;
    this.fogScale = Math.min(1, maxDim / Math.max(this.imgW, this.imgH));
    this.fogCanvas.width = Math.max(1, Math.round(this.imgW * this.fogScale));
    this.fogCanvas.height = Math.max(1, Math.round(this.imgH * this.fogScale));
    const g = this.fogCtx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.fogCanvas.width, this.fogCanvas.height);
    g.setTransform(this.fogScale, 0, 0, this.fogScale, 0, 0);
    g.fillStyle = "#05070b";
    g.fillRect(0, 0, this.imgW, this.imgH);
    for (const op of this.mapState.fog.ops) {
      this.drawFogShape(g, op);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = "source-over";
    this.fogDirty = false;
    this.lastFogOpsCount = this.mapState.fog.ops.length;
  }

  drawFogShape(g, op) {
    const reveal = op.mode === "reveal";
    g.save();
    g.globalCompositeOperation = reveal ? "destination-out" : "source-over";
    g.fillStyle = "#05070b";
    g.strokeStyle = "#05070b";
    g.lineCap = "round";
    g.lineJoin = "round";
    const shape = op.shape;
    if (shape.type === "rect") {
      const rect = normalizeRect(shape.x, shape.y, shape.x + shape.w, shape.y + shape.h);
      g.fillRect(rect.x, rect.y, rect.w, rect.h);
    } else if (shape.type === "brush") {
      const pts = shape.points;
      g.lineWidth = shape.radius * 2;
      if (pts.length === 1) {
        g.beginPath();
        g.arc(pts[0].x, pts[0].y, shape.radius, 0, Math.PI * 2);
        g.fill();
      } else {
        g.beginPath();
        g.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i += 1) g.lineTo(pts[i].x, pts[i].y);
        g.stroke();
      }
    } else if (shape.type === "poly") {
      g.beginPath();
      g.moveTo(shape.points[0].x, shape.points[0].y);
      for (let i = 1; i < shape.points.length; i += 1) g.lineTo(shape.points[i].x, shape.points[i].y);
      g.closePath();
      g.fill();
    }
    g.restore();
  }

  async undoFog() {
    if (!this.mapState.fog.ops.length) {
      toast("There are no fog changes to undo.", "info", 2200);
      return;
    }
    this.mapState.fog.ops.pop();
    this.buildFog();
    this.store.commit("map");
    this.updateFogHint();
    toast("Fog change undone.", "info", 2000);
  }

  async clearFog() {
    if (!this.mapState.fog.ops.length) return;
    const ok = await confirmDialog({
      title: "Clear all fog?",
      message: "Every reveal and hide mark will be removed. The map will be fully covered for players again.",
      confirmLabel: "Clear fog",
      danger: true,
    });
    if (!ok) return;
    this.mapState.fog.ops = [];
    this.buildFog();
    this.store.commit("map");
    this.updateFogHint();
    toast("Fog cleared — the map is fully covered for players.", "info", 3200);
  }

  addFogOp(mode, shape) {
    this.mapState.fog.ops.push({ id: uid("fog"), mode, shape });
    this.buildFog();
    this.store.commit("map");
    this.updateFogHint();
  }

  isPointFogged(imageX, imageY) {
    if (!this.mapState.fog.enabled || !this.img) return false;
    if (!this.mapState.fog.ops.length) return true;
    const x = Math.floor(imageX * this.fogScale);
    const y = Math.floor(imageY * this.fogScale);
    if (x < 0 || y < 0 || x >= this.fogCanvas.width || y >= this.fogCanvas.height) return true;
    try {
      const data = this.fogCtx.getImageData(x, y, 1, 1).data;
      return data[3] > 24;
    } catch {
      return true;
    }
  }

  cancelFogGesture() {
    this.brushPoints = null;
    this.rectStart = null;
    this.rectCurrent = null;
    this.polyPoints = null;
    this.polyCursor = null;
    this.requestRender();
  }

  resetTransientTools() {
    this.brushPoints = null;
    this.rectStart = null;
    this.rectCurrent = null;
    this.polyPoints = null;
    this.polyCursor = null;
    this.drag = null;
    this.hoverTokenId = null;
    this.ruler = null;
    this.rulerDrag = null;
    this.setTool("select");
  }

  finishPolygon() {
    if (!this.polyPoints || this.polyPoints.length < 3) {
      toast("A fog polygon needs at least three points.", "warning", 2400);
      return;
    }
    const shape = { type: "poly", points: this.polyPoints.map((p) => ({ ...p })) };
    this.polyPoints = null;
    this.polyCursor = null;
    this.addFogOp(this.fogMode, shape);
    this.updateToolHint();
    this.requestRender();
  }

  /* ========================================================================
     Notes
     ======================================================================== */

  async createNoteAt(imageX, imageY) {
    const values = await openFormDialog({
      title: "Pin a note",
      subtitle: "Notes are anchored to a point on the map.",
      submitLabel: "Pin note",
      fields: [
        {
          name: "text",
          label: "Note",
          type: "textarea",
          rows: 4,
          required: true,
          autofocus: true,
          placeholder: "Secret door behind the tapestry…",
        },
        {
          name: "showToPlayers",
          label: "Show this pin in player view",
          type: "checkbox",
          value: false,
          help: "The pin appears for players, but its text is only visible in the Notes tab (which is GM-only).",
        },
      ],
    });
    if (!values) return;
    this.mapState.notes.items.push({
      id: uid("note"),
      x: clamp(imageX, 0, this.imgW),
      y: clamp(imageY, 0, this.imgH),
      text: values.text,
      showToPlayers: values.showToPlayers,
      createdAt: new Date().toISOString(),
    });
    this.mapState.notes.enabled = true;
    this.store.commit(["map", "notes"]);
    this.updateFogHint();
    toast("Note pinned to the map.", "success", 2400);
  }

  async editNote(noteOrId) {
    const note = typeof noteOrId === "string"
      ? this.mapState.notes.items.find((n) => n.id === noteOrId)
      : noteOrId;
    if (!note) return;
    const values = await openFormDialog({
      title: "Edit map note",
      submitLabel: "Save note",
      fields: [
        { name: "text", label: "Note", type: "textarea", rows: 5, value: note.text, required: true, autofocus: true },
        {
          name: "showToPlayers",
          label: "Show this pin in player view",
          type: "checkbox",
          value: note.showToPlayers,
        },
      ],
    });
    if (!values) return;
    note.text = values.text;
    note.showToPlayers = values.showToPlayers;
    this.store.commit(["map", "notes"]);
    toast("Note updated.", "success", 2000);
  }

  async centerOnNote(noteId) {
    const note = this.mapState.notes.items.find((n) => n.id === noteId);
    if (!note) return;
    this.centerOn(note.x, note.y);
  }

  async addNoteAtCenter() {
    const center = this.getViewCenterImage();
    await this.createNoteAt(center.x, center.y);
  }

  /* ========================================================================
     Pointer interactions
     ======================================================================== */

  eventScreenPoint(event) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  pointerImagePoint(event) {
    const p = this.eventScreenPoint(event);
    return this.screenToImage(p.x, p.y);
  }

  screenToImage(x, y) {
    return { x: (x - this.offsetX) / this.scale, y: (y - this.offsetY) / this.scale };
  }

  imageToScreen(x, y) {
    return { x: x * this.scale + this.offsetX, y: y * this.scale + this.offsetY };
  }

  getViewCenterImage() {
    const rect = this.wrap.getBoundingClientRect();
    return this.screenToImage(rect.width / 2, rect.height / 2);
  }

  /** Current pan/zoom, shaped for the sync channel. */
  getViewport() {
    return { scale: this.scale, x: this.offsetX, y: this.offsetY };
  }

  /** Apply a viewport from the GM window, deferring until the map has loaded. */
  applyViewport(viewport) {
    if (!viewport) return;
    const scale = Number(viewport.scale);
    const x = Number(viewport.x);
    const y = Number(viewport.y);
    if (!Number.isFinite(scale) || scale <= 0 || !Number.isFinite(x) || !Number.isFinite(y)) return;
    this.pendingViewport = { scale, x, y };
    if (this.img) this.applyPendingViewport();
  }

  applyPendingViewport({ consume = false } = {}) {
    if (!this.pendingViewport || !this.img) return;
    const { scale, x, y } = this.pendingViewport;
    if (consume) this.pendingViewport = null;
    this.scale = clamp(scale, Math.max(0.015, this.fitScale * 0.18), 10);
    this.offsetX = x;
    this.offsetY = y;
    this.hasFitted = true;
    if (this.zoomLabel) this.zoomLabel.textContent = `${Math.round(this.scale * 100)}%`;
    this.requestRender();
  }

  /** Tell listeners (the sync manager) that the viewport moved. */
  notifyViewport() {
    this.store.emit("viewport", this.getViewport());
  }

  centerOn(imageX, imageY) {
    const rect = this.wrap.getBoundingClientRect();
    this.offsetX = rect.width / 2 - imageX * this.scale;
    this.offsetY = rect.height / 2 - imageY * this.scale;
    this.requestRender();
    this.notifyViewport();
  }

  onPointerDown(event) {
    if (event.button === 1 || event.button === 2) {
      event.preventDefault();
      this.startPan(event);
      return;
    }
    if (event.button !== 0) return;
    this.canvas.focus({ preventScroll: true });
    const screen = this.eventScreenPoint(event);
    const image = this.screenToImage(screen.x, screen.y);

    if (this.viewMode !== "gm") {
      this.startPan(event);
      return;
    }

    if (this.tool === "ruler") {
      event.preventDefault();
      this.ruler = null;
      this.rulerDrag = { start: { x: image.x, y: image.y }, current: { x: image.x, y: image.y } };
      this.drag = { type: "ruler", pointerId: event.pointerId };
      this.closeTooltip();
      this.canvas.setPointerCapture?.(event.pointerId);
      this.updateToolHint();
      this.requestRender();
      return;
    }

    if (this.tool === "fog") {
      event.preventDefault();
      if (this.fogShape === "poly") {
        if (!this.polyPoints) this.polyPoints = [];
        this.polyPoints.push({ x: image.x, y: image.y });
        this.polyCursor = { x: image.x, y: image.y };
        this.requestRender();
        return;
      }
      if (this.fogShape === "rect") {
        this.rectStart = { x: image.x, y: image.y };
        this.rectCurrent = { x: image.x, y: image.y };
      } else {
        this.brushPoints = [{ x: image.x, y: image.y }];
      }
      this.drag = { type: "fog", pointerId: event.pointerId, moved: false };
      this.closeTooltip();
      this.canvas.setPointerCapture?.(event.pointerId);
      this.requestRender();
      return;
    }

    if (this.tool === "note") {
      event.preventDefault();
      this.createNoteAt(image.x, image.y);
      return;
    }

    if (this.tool === "pan") {
      this.startPan(event);
      return;
    }

    const noteHit = this.mapState.notes.enabled ? this.hitTestNote(screen.x, screen.y) : null;
    if (noteHit) {
      event.preventDefault();
      this.editNote(noteHit);
      return;
    }

    const selected = this.getSelectedToken();
    if (selected && this.hitResizeHandle(selected, screen.x, screen.y)) {
      event.preventDefault();
      this.drag = {
        type: "resize",
        pointerId: event.pointerId,
        tokenId: selected.id,
        moved: false,
      };
      this.closeTooltip();
      this.canvas.setPointerCapture?.(event.pointerId);
      this.updateCanvasCursor();
      return;
    }

    const token = this.hitTestToken(screen.x, screen.y);
    if (token) {
      event.preventDefault();
      this.selectToken(token.id);
      this.drag = {
        type: "token",
        pointerId: event.pointerId,
        tokenId: token.id,
        startImage: image,
        originalX: token.x,
        originalY: token.y,
        moved: false,
      };
      this.closeTooltip();
      this.canvas.setPointerCapture?.(event.pointerId);
      this.updateCanvasCursor();
      this.requestRender();
      return;
    }

    this.selectToken(null);
    this.startPan(event);
  }

  startPan(event) {
    const screen = this.eventScreenPoint(event);
    this.drag = {
      type: "pan",
      pointerId: event.pointerId,
      startScreen: screen,
      startOffsetX: this.offsetX,
      startOffsetY: this.offsetY,
      moved: false,
    };
    this.closeTooltip();
    this.canvas.setPointerCapture?.(event.pointerId);
    this.updateCanvasCursor();
  }

  onPointerMove(event) {
    const screen = this.eventScreenPoint(event);
    this.pointer = { x: screen.x, y: screen.y, inside: true };
    const image = this.screenToImage(screen.x, screen.y);

    if (this.statusCursor) {
      this.statusCursor.textContent = `${Math.round(image.x)}, ${Math.round(image.y)}`;
    }

    if (this.drag) {
      const dx = screen.x - (this.drag.lastScreen?.x ?? this.drag.startScreen?.x ?? screen.x);
      const dy = screen.y - (this.drag.lastScreen?.y ?? this.drag.startScreen?.y ?? screen.y);
      this.drag.lastScreen = screen;

      if (this.drag.type === "pan") {
        const totalX = screen.x - this.drag.startScreen.x;
        const totalY = screen.y - this.drag.startScreen.y;
        if (Math.abs(totalX) > 2 || Math.abs(totalY) > 2) this.drag.moved = true;
        this.offsetX = this.drag.startOffsetX + totalX;
        this.offsetY = this.drag.startOffsetY + totalY;
        this.requestRender();
        this.notifyViewport();
        return;
      }

      if (this.drag.type === "ruler") {
        if (this.rulerDrag) {
          this.rulerDrag.current = { x: image.x, y: image.y };
          this.updateToolHint();
          this.requestRender();
        }
        return;
      }

      if (this.drag.type === "token") {
        const token = this.state.tokens.find((t) => t.id === this.drag.tokenId);
        if (!token) return;
        const offsetX = image.x - this.drag.startImage.x;
        const offsetY = image.y - this.drag.startImage.y;
        if (Math.abs(offsetX) * this.scale > 2 || Math.abs(offsetY) * this.scale > 2) this.drag.moved = true;
        token.x = clamp(this.drag.originalX + offsetX, 0, this.imgW);
        token.y = clamp(this.drag.originalY + offsetY, 0, this.imgH);
        this.requestRender();
        return;
      }

      if (this.drag.type === "resize") {
        const token = this.state.tokens.find((t) => t.id === this.drag.tokenId);
        if (!token) return;
        const distance = Math.hypot(image.x - token.x, image.y - token.y);
        token.r = clamp(distance, 8, 600);
        this.drag.moved = true;
        this.requestRender();
        return;
      }

      if (this.drag.type === "fog") {
        this.drag.moved = true;
        if (this.fogShape === "rect" && this.rectStart) {
          this.rectCurrent = { x: image.x, y: image.y };
        } else if (this.fogShape === "brush" && this.brushPoints) {
          const last = this.brushPoints[this.brushPoints.length - 1];
          const spacing = Math.max(2, this.fogRadius * 0.12);
          if (!last || Math.hypot(image.x - last.x, image.y - last.y) >= spacing) {
            this.brushPoints.push({ x: image.x, y: image.y });
          }
        }
        this.requestRender();
        return;
      }
    }

    // Hover / cursor feedback.
    if (this.viewMode === "gm" && this.tool === "ruler") {
      this.hoverTokenId = null;
      this.scheduleTooltipHide(80);
      this.updateCanvasCursor();
      this.requestRender();
      return;
    }
    if (this.viewMode === "gm" && this.tool === "fog") {
      this.hoverTokenId = null;
      this.requestRender();
      return;
    }
    if (this.viewMode === "gm" && this.tool === "note") {
      this.hoverTokenId = null;
      this.scheduleTooltipHide(80);
      this.requestRender();
      return;
    }
    if (this.tool === "pan") {
      this.hoverTokenId = null;
      this.scheduleTooltipHide(120);
      this.requestRender();
      return;
    }

    const token = this.hitTestToken(screen.x, screen.y);
    const newHover = token?.id || null;
    if (newHover !== this.hoverTokenId) {
      this.hoverTokenId = newHover;
      this.updateCanvasCursor();
    }
    if (token && !this.tooltipPinned) {
      this.showTooltip(token);
    } else if (!token) {
      this.scheduleTooltipHide(240);
    }
    if (this.tool === "fog" || this.tool === "note") this.requestRender();
  }

  onPointerUp(event) {
    try { this.canvas.releasePointerCapture?.(event.pointerId); } catch { /* ignore */ }
    const drag = this.drag;
    this.drag = null;
    if (!drag) {
      this.updateCanvasCursor();
      return;
    }

    if (drag.type === "ruler") {
      if (this.rulerDrag) {
        this.ruler = {
          mode: this.rulerMode,
          start: { ...this.rulerDrag.start },
          end: { ...this.rulerDrag.current },
        };
        this.rulerDrag = null;
      }
      this.updateToolHint();
      this.requestRender();
      return;
    }

    if (drag.type === "token" || drag.type === "resize") {
      if (drag.moved) {
        this.store.commit("tokens");
      } else {
        this.requestRender();
      }
    } else if (drag.type === "fog") {
      if (this.fogShape === "rect" && this.rectStart && this.rectCurrent) {
        const rect = normalizeRect(this.rectStart.x, this.rectStart.y, this.rectCurrent.x, this.rectCurrent.y);
        this.rectStart = null;
        this.rectCurrent = null;
        if (rect.w * this.scale > 3 && rect.h * this.scale > 3) {
          this.addFogOp(this.fogMode, { type: "rect", ...rect });
        }
      } else if (this.fogShape === "brush" && this.brushPoints?.length) {
        const points = this.brushPoints.map((p) => ({ ...p }));
        this.brushPoints = null;
        this.addFogOp(this.fogMode, { type: "brush", points, radius: this.fogRadius });
      }
      this.requestRender();
    }
    this.hoverTokenId = this.hitTestToken(this.pointer.x, this.pointer.y)?.id || null;
    this.updateCanvasCursor();
  }

  updateCanvasCursor() {
    const canvas = this.canvas;
    canvas.classList.toggle("is-crosshair", this.viewMode === "gm" && (this.tool === "fog" || this.tool === "note" || this.tool === "ruler"));
    canvas.classList.toggle("is-panning", this.drag?.type === "pan");
    canvas.classList.toggle("is-moving-token", Boolean(this.hoverTokenId) && this.tool === "select" && !this.drag);
    canvas.classList.toggle("is-pannable", this.tool === "pan" || this.viewMode === "player");
  }

  drawAmbientLighting(ctx) {
    const world = this.state.world;
    if (!world?.lightingEnabled) return;
    const light = lightingForPhase(phaseForClock(world.clock));
    if (!light || light.alpha <= 0) return;
    const width = this.wrap.clientWidth;
    const height = this.wrap.clientHeight;
    if (width < 2 || height < 2) return;
    ctx.save();
    ctx.fillStyle = light.css;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  syncWeatherLoop() {
    const weather = this.state.world?.weather;
    const active = Boolean(weather?.enabled && weather.showCanvasEffect && conditionHasEffect(weather.condition));
    if (active && !this.weatherTimer) {
      this.weatherTimer = setInterval(() => this.requestRender(), 120);
    } else if (!active && this.weatherTimer) {
      clearInterval(this.weatherTimer);
      this.weatherTimer = null;
    }
  }

  drawWeather(ctx) {
    const weather = this.state.world?.weather;
    if (!weather?.enabled || !weather.showCanvasEffect) return;
    const width = this.wrap.clientWidth;
    const height = this.wrap.clientHeight;
    if (width < 2 || height < 2) return;

    const condition = weather.condition;
    const tint = {
      overcast: "rgba(70, 80, 95, 0.12)",
      rain: "rgba(60, 80, 110, 0.14)",
      storm: "rgba(40, 50, 70, 0.24)",
      fog: "rgba(180, 190, 200, 0.22)",
      snow: "rgba(220, 230, 245, 0.10)",
      ash: "rgba(120, 110, 100, 0.16)",
    }[condition];
    if (tint) {
      ctx.save();
      ctx.fillStyle = tint;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }

    const time = Date.now() / 1000;
    if (condition === "fog") {
      ctx.save();
      ctx.fillStyle = "rgba(205, 214, 224, 0.07)";
      for (let index = 0; index < 3; index += 1) {
        ctx.fillRect(0, (time * 6 + (index * height) / 3) % height, width, 46);
      }
      ctx.restore();
      return;
    }

    ctx.save();
    if (condition === "rain" || condition === "storm") {
      const count = condition === "storm" ? 70 : 45;
      ctx.strokeStyle = "rgba(150, 180, 220, 0.45)";
      ctx.lineWidth = 1;
      for (let index = 0; index < count; index += 1) {
        const px = (index * 73 + time * 38) % width;
        const py = (index * 137 + time * 160) % height;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px - 3, py + 14);
        ctx.stroke();
      }
    } else if (condition === "snow") {
      ctx.fillStyle = "rgba(240, 246, 255, 0.75)";
      for (let index = 0; index < 55; index += 1) {
        const px = (index * 61 + Math.sin(time + index) * 20 + width) % width;
        const py = (index * 97 + time * 26) % height;
        ctx.beginPath();
        ctx.arc(px, py, 1.4 + (index % 3) * 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (condition === "ash") {
      ctx.fillStyle = "rgba(150, 140, 130, 0.6)";
      for (let index = 0; index < 45; index += 1) {
        const px = (index * 53 + time * 12) % width;
        const py = (index * 89 + time * 18) % height;
        ctx.beginPath();
        ctx.arc(px, py, 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  drawRuler(ctx) {
    if (this.viewMode !== "gm") return;
    const active = this.rulerDrag
      ? { mode: this.rulerMode, start: this.rulerDrag.start, end: this.rulerDrag.current }
      : this.ruler;
    if (!active || !this.img) return;

    const gridSize = clamp(this.mapState.grid.size, 4, 500);
    const measurement = measure(active.start, active.end, { gridSize });
    const geometry = rulerGeometry(active.mode, active.start, active.end, { gridSize });
    const toScreen = (point) => this.imageToScreen(point.x, point.y);
    const accent = "#e0b15c";

    ctx.save();
    ctx.lineWidth = 2;
    ctx.strokeStyle = accent;
    ctx.fillStyle = "rgba(224,177,92,0.16)";
    ctx.lineJoin = "round";

    if (geometry.kind === "circle") {
      const center = toScreen(geometry.center);
      const radius = geometry.radius * this.scale;
      ctx.beginPath();
      ctx.arc(center.x, center.y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      this.drawRulerLabel(ctx, rulerSummary(active.mode, measurement), center.x, center.y - radius - 16);
    } else if (geometry.kind === "cone") {
      const apex = toScreen(geometry.apex);
      const radius = geometry.radius * this.scale;
      ctx.beginPath();
      ctx.moveTo(apex.x, apex.y);
      ctx.arc(apex.x, apex.y, radius, geometry.direction - geometry.halfAngle, geometry.direction + geometry.halfAngle);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      this.drawRulerLabel(
        ctx,
        rulerSummary(active.mode, measurement),
        apex.x + Math.cos(geometry.direction) * radius * 0.6,
        apex.y + Math.sin(geometry.direction) * radius * 0.6,
      );
    } else if (geometry.kind === "rect") {
      const corners = geometry.corners.map(toScreen);
      ctx.beginPath();
      ctx.moveTo(corners[0].x, corners[0].y);
      for (let index = 1; index < corners.length; index += 1) ctx.lineTo(corners[index].x, corners[index].y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      const start = toScreen(active.start);
      const end = toScreen(active.end);
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const length = Math.hypot(dx, dy) || 1;
      const offset = (geometry.width * this.scale) / 2 + 16;
      this.drawRulerLabel(
        ctx,
        rulerSummary(active.mode, measurement),
        (start.x + end.x) / 2 + (-dy / length) * offset,
        (start.y + end.y) / 2 + (dx / length) * offset,
      );
    } else {
      const points = geometry.points.map(toScreen);
      const dx = points[1].x - points[0].x;
      const dy = points[1].y - points[0].y;
      const length = Math.hypot(dx, dy) || 1;
      const nx = -dy / length;
      const ny = dx / length;
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      ctx.lineTo(points[1].x, points[1].y);
      ctx.stroke();
      for (const point of points) {
        ctx.beginPath();
        ctx.moveTo(point.x + nx * 6, point.y + ny * 6);
        ctx.lineTo(point.x - nx * 6, point.y - ny * 6);
        ctx.stroke();
      }
      this.drawRulerLabel(
        ctx,
        rulerSummary(active.mode, measurement),
        (points[0].x + points[1].x) / 2 + nx * 18,
        (points[0].y + points[1].y) / 2 + ny * 18,
      );
    }

    const origin = toScreen(active.start);
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(origin.x, origin.y, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawRulerLabel(ctx, text, x, y) {
    ctx.save();
    ctx.font = '600 12px "Inter", system-ui, -apple-system, sans-serif';
    const width = ctx.measureText(text).width + 14;
    const height = 22;
    ctx.fillStyle = "rgba(9, 12, 17, 0.9)";
    ctx.strokeStyle = "rgba(224, 177, 92, 0.55)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    roundRect(ctx, x - width / 2, y - height / 2, width, height, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#f0d9a8";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  getRuler() {
    const active = this.rulerDrag
      ? { mode: this.rulerMode, start: this.rulerDrag.start, end: this.rulerDrag.current }
      : this.ruler;
    if (!active) return null;
    const gridSize = clamp(this.mapState.grid.size, 4, 500);
    const measurement = measure(active.start, active.end, { gridSize });
    return {
      mode: active.mode,
      start: { ...active.start },
      end: { ...active.end },
      gridSize,
      measurement,
      summary: rulerSummary(active.mode, measurement),
    };
  }

  clearRuler() {
    const had = Boolean(this.ruler || this.rulerDrag || this.drag?.type === "ruler");
    this.ruler = null;
    this.rulerDrag = null;
    if (this.drag?.type === "ruler") this.drag = null;
    this.updateToolHint();
    this.requestRender();
    return had;
  }

  zoomBy(factor) {
    const rect = this.wrap.getBoundingClientRect();
    this.zoomAt(factor, rect.width / 2, rect.height / 2);
  }

  zoomAt(factor, screenX, screenY) {
    if (!this.img) return;
    const image = this.screenToImage(screenX, screenY);
    const minScale = Math.max(0.015, this.fitScale * 0.18);
    const maxScale = 10;
    const next = clamp(this.scale * factor, minScale, maxScale);
    if (Math.abs(next - this.scale) < 0.0001) return;
    this.scale = next;
    this.offsetX = screenX - image.x * this.scale;
    this.offsetY = screenY - image.y * this.scale;
    if (this.zoomLabel) this.zoomLabel.textContent = `${Math.round(this.scale * 100)}%`;
    this.requestRender();
    this.notifyViewport();
  }

  fitToView(padding = 34) {
    if (!this.img) return;
    const rect = this.wrap.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    const availableW = Math.max(20, rect.width - padding * 2);
    const availableH = Math.max(20, rect.height - padding * 2);
    this.fitScale = Math.min(availableW / this.imgW, availableH / this.imgH);
    this.scale = this.fitScale;
    this.offsetX = (rect.width - this.imgW * this.scale) / 2;
    this.offsetY = (rect.height - this.imgH * this.scale) / 2;
    this.hasFitted = true;
    if (this.zoomLabel) this.zoomLabel.textContent = `${Math.round(this.scale * 100)}%`;
    this.requestRender();
    this.notifyViewport();
  }

  resetToHundred() {
    if (!this.img) return;
    const rect = this.wrap.getBoundingClientRect();
    const center = this.getViewCenterImage();
    this.scale = 1;
    this.offsetX = rect.width / 2 - center.x;
    this.offsetY = rect.height / 2 - center.y;
    if (this.zoomLabel) this.zoomLabel.textContent = "100%";
    this.requestRender();
    this.notifyViewport();
  }

  setTool(tool) {
    if (this.tool !== tool) {
      this.brushPoints = null;
      this.rectStart = null;
      this.rectCurrent = null;
      this.polyPoints = null;
      this.polyCursor = null;
    }
    if (tool !== "ruler") {
      this.ruler = null;
      this.rulerDrag = null;
      if (this.drag?.type === "ruler") this.drag = null;
    }
    this.tool = tool;
    for (const [id, value] of [["tool-select", "select"], ["tool-pan", "pan"], ["tool-fog", "fog"], ["tool-note", "note"], ["tool-ruler", "ruler"]]) {
      document.getElementById(id)?.classList.toggle("is-active", tool === value);
    }
    this.updateToolHint();
    this.updateCanvasCursor();
    this.requestRender();
  }

  setViewMode(mode) {
    this.viewMode = mode === "player" ? "player" : "gm";
    this.closeTooltip();
    this.selectToken(null);
    this.setTool("select");
    this.updateFogHint();
    this.updateToolHint();
    this.updateCanvasCursor();
    this.requestRender();
  }

  /* ========================================================================
     Hit testing
     ======================================================================== */

  hitTestToken(screenX, screenY) {
    for (let i = this.state.tokens.length - 1; i >= 0; i -= 1) {
      const token = this.state.tokens[i];
      if (this.viewMode === "player") {
        if (token.hidden) continue;
        if (this.isPointFogged(token.x, token.y)) continue;
      }
      const p = this.imageToScreen(token.x, token.y);
      const radius = Math.max(token.r * this.scale, 6);
      if (Math.hypot(screenX - p.x, screenY - p.y) <= radius + 3) return token;
    }
    return null;
  }

  hitTestNote(screenX, screenY) {
    if (!this.mapState.notes.enabled) return null;
    const notes = this.mapState.notes.items;
    for (let i = notes.length - 1; i >= 0; i -= 1) {
      const note = notes[i];
      if (this.viewMode === "player" && !note.showToPlayers) continue;
      const p = this.imageToScreen(note.x, note.y);
      if (Math.hypot(screenX - p.x, screenY - p.y) <= NOTE_HIT_RADIUS) return note;
    }
    return null;
  }

  hitResizeHandle(token, screenX, screenY) {
    const p = this.imageToScreen(token.x, token.y);
    const radius = token.r * this.scale;
    const handleX = p.x + radius * 0.72;
    const handleY = p.y + radius * 0.72;
    return Math.hypot(screenX - handleX, screenY - handleY) <= 9;
  }

  getSelectedToken() {
    if (!this.selectedTokenId) return null;
    return this.state.tokens.find((t) => t.id === this.selectedTokenId) || null;
  }

  selectToken(id, { emit = true } = {}) {
    const next = id || null;
    if (this.selectedTokenId === next) {
      this.requestRender();
      return;
    }
    this.selectedTokenId = next;
    if (emit) this.store.emit("token-select", next);
    this.requestRender();
  }

  /* ========================================================================
     Token images
     ======================================================================== */

  tokenImage(token) {
    if (!token.image) return null;
    const cached = this.tokenImageCache.get(token.image);
    if (cached) return cached === "error" ? null : cached;
    const img = new Image();
    this.tokenImageCache.set(token.image, null);
    img.onload = () => {
      this.tokenImageCache.set(token.image, img);
      this.requestRender();
    };
    img.onerror = () => {
      this.tokenImageCache.set(token.image, "error");
      this.requestRender();
    };
    img.src = token.image;
    return null;
  }

  /* ========================================================================
     Rendering
     ======================================================================== */

  requestRender() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.render();
    });
  }

  render() {
    const ctx = this.ctx;
    const canvas = this.canvas;
    const dpr = this.dpr;
    const width = canvas.width / dpr;
    const height = canvas.height / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = "#090b10";
    ctx.fillRect(0, 0, width, height);

    if (!this.img) {
      return;
    }

    const x = this.offsetX;
    const y = this.offsetY;
    const w = this.imgW * this.scale;
    const h = this.imgH * this.scale;

    // Map drop shadow / plate.
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.72)";
    ctx.shadowBlur = 28;
    ctx.fillStyle = "#000";
    ctx.fillRect(x, y, w, h);
    ctx.restore();

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(this.img, x, y, w, h);

    if (this.mapState.grid.enabled) this.drawGrid(ctx);
    if (this.mapState.overlay.enabled && this.overlayImg) {
      ctx.save();
      ctx.globalAlpha = clamp(this.mapState.overlay.opacity, 0, 1);
      ctx.drawImage(this.overlayImg, x, y, w, h);
      ctx.restore();
    }

    ctx.strokeStyle = "rgba(224,177,92,0.24)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

    this.drawAmbientLighting(ctx);

    if (this.viewMode === "player") {
      this.drawTokens(ctx, false);
      this.drawNotes(ctx, false);
      if (this.mapState.fog.enabled) this.drawFog(ctx, 1);
      this.drawWeather(ctx);
    } else {
      if (this.mapState.fog.enabled) this.drawFog(ctx, 0.62);
      this.drawTokens(ctx, true);
      this.drawNotes(ctx, true);
      this.drawSelection(ctx);
      this.drawToolPreview(ctx);
      this.drawRuler(ctx);
      this.drawWeather(ctx);
    }

    this.positionTooltip();
  }

  drawFog(ctx, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(this.fogCanvas, this.offsetX, this.offsetY, this.imgW * this.scale, this.imgH * this.scale);
    ctx.restore();
  }

  drawGrid(ctx) {
    const grid = this.mapState.grid;
    const size = clamp(grid.size, 4, 500);
    const screenCell = size * this.scale;
    if (screenCell < 4) return;
    const x = this.offsetX;
    const y = this.offsetY;
    const w = this.imgW * this.scale;
    const h = this.imgH * this.scale;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.lineWidth = 1;
    const minor = hexToRgba(grid.color, grid.opacity);
    const major = hexToRgba(grid.color, Math.min(0.9, grid.opacity * 2.1));
    for (let i = 0; i * size <= this.imgW; i += 1) {
      const sx = Math.round(x + i * screenCell) + 0.5;
      ctx.strokeStyle = i % 5 === 0 ? major : minor;
      ctx.beginPath();
      ctx.moveTo(sx, y);
      ctx.lineTo(sx, y + h);
      ctx.stroke();
    }
    for (let j = 0; j * size <= this.imgH; j += 1) {
      const sy = Math.round(y + j * screenCell) + 0.5;
      ctx.strokeStyle = j % 5 === 0 ? major : minor;
      ctx.beginPath();
      ctx.moveTo(x, sy);
      ctx.lineTo(x + w, sy);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawTokens(ctx, includeHidden) {
    for (const token of this.state.tokens) {
      const hidden = token.hidden;
      if (!includeHidden && hidden) continue;
      const p = this.imageToScreen(token.x, token.y);
      const radius = Math.max(token.r * this.scale, 4);
      if (p.x + radius < -80 || p.y + radius < -80 || p.x - radius > this.wrap.clientWidth + 80 || p.y - radius > this.wrap.clientHeight + 80) {
        continue;
      }
      this.drawToken(ctx, token, p.x, p.y, radius, includeHidden && hidden);
    }
    this.drawTokenLabels(ctx, includeHidden);
  }

  drawToken(ctx, token, x, y, radius, hiddenGhost) {
    const isMonster = token.type === "monster";
    const selected = token.id === this.selectedTokenId && this.viewMode === "gm";
    const ring = token.defeated ? "#7d828c" : isMonster ? "#d0524b" : "#6fa8ff";
    const badge = isMonster ? "#d0524b" : "#6fa8ff";
    const alpha = hiddenGhost ? 0.72 : 1;

    ctx.save();
    ctx.globalAlpha = alpha;

    // Shadow.
    ctx.beginPath();
    ctx.arc(x, y + 2, radius + 1, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.fill();

    // Base disc.
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = isMonster ? "#2a1517" : "#111d2d";
    ctx.fill();

    // Portrait / initial.
    const img = this.tokenImage(token);
    if (img) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, Math.max(1, radius - 1.8), 0, Math.PI * 2);
      ctx.clip();
      const scale = Math.max((radius * 2) / img.naturalWidth, (radius * 2) / img.naturalHeight);
      const dw = img.naturalWidth * scale;
      const dh = img.naturalHeight * scale;
      ctx.drawImage(img, x - dw / 2, y - dh / 2, dw, dh);
      ctx.restore();
    } else {
      const initial = (token.name || "?").trim().charAt(0).toUpperCase() || "?";
      ctx.fillStyle = isMonster ? "#f3cfcb" : "#dbe8ff";
      ctx.font = `700 ${Math.max(10, Math.min(radius * 0.92, 24))}px "Segoe UI", sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(initial, x, y + 0.5);
    }

    // HP arc.
    if (token.maxHp && token.maxHp > 0) {
      const frac = clamp((token.hp ?? 0) / token.maxHp, 0, 1);
      const arcRadius = radius + 3.5;
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(x, y, arcRadius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
      ctx.strokeStyle = frac <= 0.25 ? "#d0524b" : frac <= 0.5 ? "#e0b15c" : "#6fc3a1";
      ctx.stroke();
    }

    // Ring.
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.lineWidth = selected ? 3 : 2.2;
    ctx.strokeStyle = selected ? "#f4d58d" : ring;
    if (selected) {
      ctx.setLineDash([4, 3]);
      ctx.shadowColor = "rgba(224,177,92,0.7)";
      ctx.shadowBlur = 9;
    } else if (hiddenGhost) {
      ctx.setLineDash([4, 3]);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.shadowBlur = 0;

    // Type badge.
    const badgeRadius = clamp(radius * 0.34, 5.5, 9);
    const bx = x + radius * 0.72;
    const by = y + radius * 0.72;
    ctx.beginPath();
    ctx.arc(bx, by, badgeRadius, 0, Math.PI * 2);
    ctx.fillStyle = "#0a0d13";
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = badge;
    ctx.stroke();
    ctx.fillStyle = badge;
    ctx.font = `800 ${Math.max(7, badgeRadius * 1.15)}px "Segoe UI", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(isMonster ? "M" : "P", bx, by + 0.5);

    // Hidden marker.
    if (hiddenGhost) {
      ctx.fillStyle = "rgba(9,12,17,0.9)";
      ctx.beginPath();
      ctx.arc(x + radius * 0.72, y - radius * 0.72, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#c9a55c";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = "#c9a55c";
      ctx.font = '9px "Segoe UI", sans-serif';
      ctx.fillText("⊘", x + radius * 0.72, y - radius * 0.72 + 0.5);
    }

    // Defeated mark.
    if (token.defeated) {
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(7,8,11,0.52)";
      ctx.fill();
      ctx.strokeStyle = "rgba(208,82,75,0.9)";
      ctx.lineWidth = 2;
      const s = radius * 0.42;
      ctx.beginPath();
      ctx.moveTo(x - s, y - s);
      ctx.lineTo(x + s, y + s);
      ctx.moveTo(x + s, y - s);
      ctx.lineTo(x - s, y + s);
      ctx.stroke();
    }

    ctx.restore();
  }

  drawTokenLabels(ctx, includeHidden) {
    for (const token of this.state.tokens) {
      if (!includeHidden && token.hidden) continue;
      const p = this.imageToScreen(token.x, token.y);
      const radius = token.r * this.scale;
      if (radius < 5) continue;
      if (p.x + 100 < 0 || p.y + 100 < 0 || p.x - 100 > this.wrap.clientWidth || p.y - 100 > this.wrap.clientHeight) continue;
      if (this.viewMode === "player" && this.isPointFogged(token.x, token.y)) continue;
      const name = truncateText(token.name, 24);
      ctx.font = '600 10.5px "Segoe UI", sans-serif';
      const textWidth = ctx.measureText(name).width;
      const padX = 6;
      const labelW = textWidth + padX * 2;
      const labelH = 17;
      const lx = p.x - labelW / 2;
      const ly = p.y + radius + 6;
      roundRect(ctx, lx, ly, labelW, labelH, 5);
      ctx.fillStyle = token.hidden && includeHidden ? "rgba(30,24,14,0.86)" : "rgba(7,10,15,0.82)";
      ctx.fill();
      ctx.strokeStyle = token.hidden && includeHidden ? "rgba(201,165,92,0.42)" : "rgba(255,255,255,0.1)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = token.hidden && includeHidden ? "#d8bd85" : "#ece6da";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(name, p.x, ly + labelH / 2 + 0.5);
    }
  }

  drawSelection(ctx) {
    const token = this.getSelectedToken();
    if (!token) return;
    const p = this.imageToScreen(token.x, token.y);
    const radius = Math.max(token.r * this.scale, 4);
    const hx = p.x + radius * 0.72;
    const hy = p.y + radius * 0.72;
    ctx.save();
    ctx.beginPath();
    ctx.arc(hx, hy, 6, 0, Math.PI * 2);
    ctx.fillStyle = "#f4d58d";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#1a150b";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(hx, hy, 10, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(244,213,141,0.35)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }

  drawNotes(ctx, gmView) {
    if (!this.mapState.notes.enabled) return;
    const notes = this.mapState.notes.items;
    for (let i = 0; i < notes.length; i += 1) {
      const note = notes[i];
      if (!gmView && !note.showToPlayers) continue;
      const p = this.imageToScreen(note.x, note.y);
      if (p.x < -30 || p.y < -30 || p.x > this.wrap.clientWidth + 30 || p.y > this.wrap.clientHeight + 30) continue;
      if (this.viewMode === "player" && this.isPointFogged(note.x, note.y)) continue;
      const color = note.showToPlayers ? "#6fc3a1" : "#e0b15c";
      ctx.save();
      // Pin stem.
      ctx.beginPath();
      ctx.moveTo(p.x - 4, p.y + 7);
      ctx.lineTo(p.x + 4, p.y + 7);
      ctx.lineTo(p.x, p.y + 15);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(p.x, p.y, 11, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(11,14,20,0.94)";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = color;
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.font = '700 10px "Segoe UI", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(i + 1), p.x, p.y + 0.5);
      ctx.restore();
    }
  }

  drawToolPreview(ctx) {
    if (this.viewMode !== "gm" || !this.pointer.inside) return;
    const fogColor = this.fogMode === "hide" ? "#d0524b" : "#e0b15c";

    if (this.tool === "fog" && this.fogShape === "brush") {
      if (this.brushPoints?.length) {
        ctx.save();
        ctx.beginPath();
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.lineWidth = this.fogRadius * this.scale * 2;
        ctx.strokeStyle = this.fogMode === "reveal" ? "rgba(224,177,92,0.22)" : "rgba(208,82,75,0.22)";
        const first = this.imageToScreen(this.brushPoints[0].x, this.brushPoints[0].y);
        ctx.moveTo(first.x, first.y);
        for (let i = 1; i < this.brushPoints.length; i += 1) {
          const p = this.imageToScreen(this.brushPoints[i].x, this.brushPoints[i].y);
          ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
        ctx.restore();
      }
      ctx.save();
      ctx.beginPath();
      ctx.arc(this.pointer.x, this.pointer.y, this.fogRadius * this.scale, 0, Math.PI * 2);
      ctx.strokeStyle = fogColor;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (this.tool === "fog" && this.fogShape === "rect" && this.rectStart && this.rectCurrent) {
      const a = this.imageToScreen(this.rectStart.x, this.rectStart.y);
      const b = this.imageToScreen(this.rectCurrent.x, this.rectCurrent.y);
      const rx = Math.min(a.x, b.x);
      const ry = Math.min(a.y, b.y);
      const rw = Math.abs(b.x - a.x);
      const rh = Math.abs(b.y - a.y);
      ctx.save();
      ctx.fillStyle = this.fogMode === "hide" ? "rgba(208,82,75,0.18)" : "rgba(224,177,92,0.16)";
      ctx.strokeStyle = fogColor;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx + 0.5, ry + 0.5, rw, rh);
      ctx.restore();
      return;
    }

    if (this.tool === "fog" && this.fogShape === "poly" && this.polyPoints?.length) {
      const pts = this.polyPoints.map((p) => this.imageToScreen(p.x, p.y));
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
      if (this.polyCursor) {
        const c = this.imageToScreen(this.polyCursor.x, this.polyCursor.y);
        ctx.lineTo(c.x, c.y);
      }
      ctx.strokeStyle = fogColor;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "rgba(224,177,92,0.12)";
      ctx.fill();
      for (const p of pts) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = fogColor;
        ctx.fill();
      }
      ctx.restore();
      return;
    }

    if (this.tool === "note") {
      ctx.save();
      ctx.beginPath();
      ctx.arc(this.pointer.x, this.pointer.y, 8, 0, Math.PI * 2);
      ctx.strokeStyle = "#e0b15c";
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.restore();
    }
  }

  /* ========================================================================
     Token tooltip
     ======================================================================== */

  showTooltip(token) {
    if (!this.tooltipEl) return;
    if (this.viewMode === "player" && (token.hidden || this.isPointFogged(token.x, token.y))) {
      this.scheduleTooltipHide(60);
      return;
    }
    if (this.tooltipPinned && this.tooltipTokenId === token.id) {
      this.positionTooltip();
      return;
    }
    const isNew = this.tooltipTokenId !== token.id;
    if (isNew) {
      this.tooltipPinned = false;
      this.tooltipTokenId = token.id;
      this.tooltipEl.innerHTML = this.tooltipMarkup(token);
      this.tooltipEl.hidden = false;
    }
    this.positionTooltip();
    this.tooltipEl.hidden = false;
    clearTimeout(this.tooltipHideTimer);
  }

  tooltipMarkup(token) {
    const isMonster = token.type === "monster";
    const hp = token.maxHp && token.maxHp > 0
      ? `<span class="badge ${token.defeated ? "badge-blood" : "badge-jade"}">${token.defeated ? "Defeated" : `${token.hp ?? 0}/${token.maxHp} HP`}</span>`
      : "";
    const hiddenFlag = token.hidden ? '<span class="tt-hidden-flag">Hidden</span>' : "";
    const description = token.description
      ? `<div class="tt-desc">${escapeHtml(token.description)}</div>`
      : '<div class="tt-desc" style="color:#6c7484;font-style:italic">No description recorded.</div>';
    const image = token.image
      ? `<div class="tt-image-wrap"><img src="${escapeHtml(token.image)}" alt="${escapeHtml(token.name)} portrait" /></div>`
      : `<div class="tt-image-wrap"><div class="tt-no-image"><span aria-hidden="true">▧</span> No portrait image</div></div>`;

    return `
      <div class="tt-head">
        <span class="tt-type ${isMonster ? "monster" : "player"}">${isMonster ? "Monster" : "Player"}</span>
        ${hp}
        ${hiddenFlag}
        <div class="tt-head-actions">
          <button type="button" class="icon-btn ${this.tooltipPinned ? "is-pinned" : ""}" data-tt-action="pin" title="${this.tooltipPinned ? "Unpin card" : "Keep card open"}" aria-label="Pin token card" aria-pressed="${this.tooltipPinned}">⌖</button>
          <button type="button" class="icon-btn" data-tt-action="close" title="Close" aria-label="Close token card">×</button>
        </div>
      </div>
      <div class="tt-body">
        <div class="tt-name">${escapeHtml(token.name)}</div>
        ${description}
      </div>
      ${image}
      <div class="tt-foot">
        <button type="button" class="btn btn-small" data-tt-action="copy-text" ${token.description ? "" : "disabled"}>Copy text</button>
        <button type="button" class="btn btn-small" data-tt-action="copy-image" ${token.image ? "" : "disabled"}>Copy image</button>
      </div>
      <div class="tt-hint">Hover the card to keep it open · ⌖ pins it</div>
    `;
  }

  positionTooltip() {
    if (!this.tooltipEl || this.tooltipEl.hidden) return;
    const token = this.state.tokens.find((t) => t.id === this.tooltipTokenId);
    if (!token) {
      this.closeTooltip();
      return;
    }
    const p = this.imageToScreen(token.x, token.y);
    const radius = Math.max(token.r * this.scale, 5);
    const wrapRect = this.wrap.getBoundingClientRect();
    const cardRect = this.tooltipEl.getBoundingClientRect();
    const cardW = cardRect.width || 286;
    const cardH = cardRect.height || 200;
    let left = p.x + radius + 16;
    let top = p.y - cardH / 2;
    if (left + cardW > wrapRect.width - 10) left = p.x - radius - 16 - cardW;
    left = clamp(left, 10, Math.max(10, wrapRect.width - cardW - 10));
    top = clamp(top, 10, Math.max(10, wrapRect.height - cardH - 10));
    this.tooltipEl.style.left = `${Math.round(left)}px`;
    this.tooltipEl.style.top = `${Math.round(top)}px`;
  }

  scheduleTooltipHide(delay = 220) {
    if (this.tooltipPinned) return;
    clearTimeout(this.tooltipHideTimer);
    this.tooltipHideTimer = setTimeout(() => {
      if (!this.tooltipPinned) this.closeTooltip();
    }, delay);
  }

  closeTooltip() {
    clearTimeout(this.tooltipHideTimer);
    if (!this.tooltipEl) return;
    this.tooltipEl.hidden = true;
    this.tooltipEl.innerHTML = "";
    this.tooltipTokenId = null;
    this.tooltipPinned = false;
  }

  async handleTooltipAction(action) {
    const token = this.state.tokens.find((t) => t.id === this.tooltipTokenId);
    if (!token) return;
    if (action === "close") {
      this.closeTooltip();
      return;
    }
    if (action === "pin") {
      this.tooltipPinned = !this.tooltipPinned;
      this.tooltipEl.innerHTML = this.tooltipMarkup(token);
      this.positionTooltip();
      toast(this.tooltipPinned ? "Token card pinned open." : "Token card unpinned.", "info", 1800);
      return;
    }
    if (action === "copy-text") {
      const ok = await copyText(token.description);
      toast(ok ? "Token description copied." : "Could not copy the description.", ok ? "success" : "error", 2600);
      return;
    }
    if (action === "copy-image") {
      if (!token.image) {
        toast("This token has no portrait image.", "warning", 2400);
        return;
      }
      const result = await copyImage(token.image);
      if (result.ok) {
        toast("Portrait copied to the clipboard as PNG.", "success", 2600);
      } else if (result.copied === "url") {
        toast("Image clipboard is unavailable here — the image URL was copied instead.", "warning", 5000);
      } else {
        toast("Could not copy the portrait image.", "error", 3200);
      }
    }
  }
}
