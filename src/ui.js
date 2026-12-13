/* Shared browser UI helpers: toasts, dialogs, clipboard, files, images. */

import {
  PORTRAIT_MAX_EDGE,
  chooseImageFormat,
  encodingIsWorthKeeping,
  hasTransparentPixels,
  planImage,
  typeHasAlphaChannel,
} from "./image-optimizer.js";

const TOAST_ICONS = {
  info: "◆",
  success: "✓",
  error: "!",
  warning: "⚠",
};

let toastCounter = 0;

export function toast(message, type = "info", timeout = 3800) {
  const stack = document.getElementById("toast-stack");
  if (!stack) return;
  const el = document.createElement("div");
  el.className = `toast is-${type}`;
  el.dataset.toastId = String(++toastCounter);

  const icon = document.createElement("span");
  icon.className = "toast-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = TOAST_ICONS[type] || TOAST_ICONS.info;

  const content = document.createElement("div");
  content.className = "toast-content";
  content.textContent = message;

  const close = document.createElement("button");
  close.className = "toast-close";
  close.type = "button";
  close.setAttribute("aria-label", "Dismiss notification");
  close.textContent = "×";
  close.addEventListener("click", () => removeToast(el));

  el.append(icon, content, close);
  stack.appendChild(el);

  while (stack.children.length > 4) {
    stack.firstElementChild?.remove();
  }
  if (timeout > 0) {
    el._timer = setTimeout(() => removeToast(el), timeout);
  }
  return el;
}

function removeToast(el) {
  if (!el || !el.isConnected) return;
  clearTimeout(el._timer);
  el.classList.add("is-leaving");
  setTimeout(() => el.remove(), 220);
}

export function debounce(fn, delay = 200) {
  let timer = null;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
  wrapped.cancel = () => clearTimeout(timer);
  wrapped.flush = (...args) => {
    clearTimeout(timer);
    fn(...args);
  };
  return wrapped;
}

export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/* --------------------------------------------------------------------------
   Dialogs
   -------------------------------------------------------------------------- */

function autofocusField(form) {
  const preferred = form.querySelector("[data-autofocus]");
  if (preferred) {
    preferred.focus();
    if (preferred.select && preferred.type !== "range" && preferred.type !== "checkbox") {
      try { preferred.select(); } catch { /* ignore */ }
    }
    return;
  }
  const first = form.querySelector("input:not([type=hidden]):not([type=checkbox]), select, textarea");
  first?.focus();
}

function closeDialog(dialog, resolve, value) {
  if (!dialog.isConnected) return;
  try { dialog.close(); } catch { /* ignore */ }
  dialog.remove();
  resolve(value);
}

/**
 * Open a small form dialog. Resolves to an object of values, or null on cancel.
 * fields: {name,label,type,value,required,placeholder,options,help,min,max,step,rows,half,autofocus}
 */
export function openFormDialog({
  title,
  subtitle = "",
  fields = [],
  submitLabel = "Save",
  cancelLabel = "Cancel",
  danger = false,
  validate = null,
  onFieldChange = null,
}) {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "modal form-modal";

    const form = document.createElement("form");
    form.noValidate = true;

    const head = document.createElement("div");
    head.className = "modal-head";
    head.innerHTML = `
      <div class="modal-head-text">
        <h2 class="modal-title"></h2>
        ${subtitle ? '<p class="modal-sub"></p>' : ""}
      </div>
      <button type="button" class="icon-btn modal-close" aria-label="Close">×</button>
    `;
    head.querySelector(".modal-title").textContent = title;
    if (subtitle) head.querySelector(".modal-sub").textContent = subtitle;

    const body = document.createElement("div");
    body.className = "modal-body";

    const formStack = document.createElement("div");
    formStack.className = "form-stack";

    let currentRow = null;
    const inputMap = new Map();

    for (const field of fields) {
      const wrap = document.createElement("div");
      wrap.className = "form-field";

      if (field.type === "checkbox") {
        const label = document.createElement("label");
        label.className = "check-field";
        const input = document.createElement("input");
        input.type = "checkbox";
        input.name = field.name;
        input.checked = Boolean(field.value);
        const span = document.createElement("span");
        span.textContent = field.label;
        if (field.help) {
          const small = document.createElement("small");
          small.textContent = field.help;
          span.appendChild(small);
        }
        label.append(input, span);
        wrap.appendChild(label);
        inputMap.set(field.name, input);
      } else {
        if (field.label) {
          const label = document.createElement("label");
          label.htmlFor = `field-${field.name}`;
          label.textContent = field.label;
          wrap.appendChild(label);
        }

        const input = document.createElement(
          field.type === "textarea" ? "textarea" : field.type === "select" ? "select" : "input"
        );
        input.id = `field-${field.name}`;
        input.name = field.name;
        input.className = field.type === "textarea" ? "textarea" : field.type === "select" ? "select" : "input";

        if (field.type === "select") {
          for (const opt of field.options || []) {
            const o = document.createElement("option");
            o.value = String(opt.value);
            o.textContent = opt.label;
            if (String(opt.value) === String(field.value)) o.selected = true;
            input.appendChild(o);
          }
        } else if (field.type === "textarea") {
          input.rows = field.rows || 4;
          input.value = field.value ?? "";
        } else {
          input.type = field.type || "text";
          if (field.value !== undefined && field.value !== null) input.value = String(field.value);
          if (field.placeholder) input.placeholder = field.placeholder;
          if (field.min !== undefined) input.min = String(field.min);
          if (field.max !== undefined) input.max = String(field.max);
          if (field.step !== undefined) input.step = String(field.step);
          if (field.type === "number" && field.value !== undefined) input.value = String(field.value);
        }
        if (field.required) input.required = true;
        if (field.help && field.type !== "checkbox") {
          const help = document.createElement("span");
          help.className = "help";
          help.textContent = field.help;
          wrap.appendChild(input);
          wrap.appendChild(help);
        } else {
          wrap.appendChild(input);
        }
        inputMap.set(field.name, input);
        if (typeof onFieldChange === "function") {
          input.addEventListener("change", () => {
            const value = input.type === "checkbox"
              ? input.checked
              : input.type === "number"
                ? (input.value.trim() === "" ? null : Number(input.value))
                : input.value;
            onFieldChange(field.name, value, inputMap);
          });
        }
        if (field.autofocus) input.dataset.autofocus = "1";
      }

      if (field.half) {
        if (!currentRow) {
          currentRow = document.createElement("div");
          currentRow.className = "form-row";
          formStack.appendChild(currentRow);
        }
        currentRow.appendChild(wrap);
        if (currentRow.children.length >= 2) currentRow = null;
      } else {
        currentRow = null;
        formStack.appendChild(wrap);
      }
    }

    const errorEl = document.createElement("p");
    errorEl.className = "form-error";
    errorEl.hidden = true;
    formStack.appendChild(errorEl);

    body.appendChild(formStack);

    const foot = document.createElement("div");
    foot.className = "modal-foot";
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-quiet";
    cancelBtn.textContent = cancelLabel;
    const submitBtn = document.createElement("button");
    submitBtn.type = "submit";
    submitBtn.className = danger ? "btn btn-danger" : "btn btn-primary";
    submitBtn.textContent = submitLabel;
    foot.append(cancelBtn, submitBtn);

    form.append(head, body, foot);
    dialog.appendChild(form);
    document.body.appendChild(dialog);

    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      closeDialog(dialog, resolve, value);
    };

    head.querySelector(".modal-close").addEventListener("click", () => finish(null));
    cancelBtn.addEventListener("click", () => finish(null));
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      finish(null);
    });
    dialog.addEventListener("click", (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside = event.clientX >= rect.left && event.clientX <= rect.right &&
        event.clientY >= rect.top && event.clientY <= rect.bottom;
      if (!inside) finish(null);
    });

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const values = {};
      for (const [name, input] of inputMap) {
        if (input.type === "checkbox") values[name] = input.checked;
        else if (input.type === "number") {
          const n = input.value.trim() === "" ? null : Number(input.value);
          values[name] = n === null || Number.isNaN(n) ? null : n;
        } else values[name] = input.value.trim();
      }

      for (const field of fields) {
        const val = values[field.name];
        if (field.required && (val === null || val === "" || val === undefined)) {
          errorEl.textContent = `${field.label || field.name} is required.`;
          errorEl.hidden = false;
          inputMap.get(field.name)?.focus();
          return;
        }
        if (typeof val === "number") {
          if (field.min !== undefined && val < field.min) {
            errorEl.textContent = `${field.label || field.name} must be at least ${field.min}.`;
            errorEl.hidden = false;
            inputMap.get(field.name)?.focus();
            return;
          }
          if (field.max !== undefined && val > field.max) {
            errorEl.textContent = `${field.label || field.name} must be at most ${field.max}.`;
            errorEl.hidden = false;
            inputMap.get(field.name)?.focus();
            return;
          }
        }
      }

      if (typeof validate === "function") {
        const error = validate(values);
        if (error) {
          errorEl.textContent = error;
          errorEl.hidden = false;
          return;
        }
      }

      finish(values);
    });

    dialog.showModal();
    requestAnimationFrame(() => autofocusField(form));
  });
}

export function confirmDialog({
  title = "Are you sure?",
  message = "",
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  danger = false,
} = {}) {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "modal confirm-modal";
    dialog.innerHTML = `
      <div class="modal-head">
        <div class="modal-head-text">
          <h2 class="modal-title"></h2>
          <p class="modal-sub"></p>
        </div>
      </div>
      <div class="modal-body"><p class="help-text confirm-message"></p></div>
      <div class="modal-foot">
        <button type="button" class="btn btn-quiet confirm-cancel"></button>
        <button type="button" class="btn ${danger ? "btn-danger" : "btn-primary"} confirm-ok"></button>
      </div>
    `;
    dialog.querySelector(".modal-title").textContent = title;
    dialog.querySelector(".modal-sub").textContent = danger ? "This cannot be undone." : "";
    dialog.querySelector(".modal-sub").hidden = !danger;
    dialog.querySelector(".confirm-message").textContent = message;
    dialog.querySelector(".confirm-cancel").textContent = cancelLabel;
    dialog.querySelector(".confirm-ok").textContent = confirmLabel;
    document.body.appendChild(dialog);

    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      closeDialog(dialog, resolve, value);
    };
    dialog.querySelector(".confirm-cancel").addEventListener("click", () => finish(false));
    dialog.querySelector(".confirm-ok").addEventListener("click", () => finish(true));
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      finish(false);
    });
    dialog.addEventListener("click", (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside = event.clientX >= rect.left && event.clientX <= rect.right &&
        event.clientY >= rect.top && event.clientY <= rect.bottom;
      if (!inside) finish(false);
    });
    dialog.showModal();
    requestAnimationFrame(() => dialog.querySelector(".confirm-cancel").focus());
  });
}

export function openHelpDialog() {
  const dialog = document.createElement("dialog");
  dialog.className = "modal help-modal";
  dialog.innerHTML = `
    <div class="modal-head">
      <div class="modal-head-text">
        <h2 class="modal-title">Running the table</h2>
        <p class="modal-sub">Everything lives in your browser. Save the session file to keep it.</p>
      </div>
      <button type="button" class="icon-btn modal-close" aria-label="Close">×</button>
    </div>
    <div class="modal-body">
      <div class="help-section-title">The map</div>
      <p class="help-text"><strong>Drag empty space</strong> to pan, <strong>scroll</strong> to zoom. Drag tokens to move them; select one to resize it or edit its portrait and description.</p>
      <p class="help-text">Fog starts fully closed for players. In GM view choose <strong>Fog</strong>, pick brush, rectangle, or polygon, then paint <strong>Reveal</strong> over explored ground. Use <strong>Hide</strong> to close it again. Every fog edit is undoable with ↶ and stored as map coordinates in the session file.</p>
      <p class="help-text">Hover a token to open its card: the description and portrait can be copied with one click, and the pin keeps the card open while you type in another window.</p>
      <div class="help-section-title">Timers</div>
      <p class="help-text">Torches, lanterns, spells, and custom countdowns all tick in real time. <strong>Pause all</strong> stops the clock for the table; the bulk buttons shift every timer by minutes at once. A timer that reaches zero chimes (once audio is unlocked) and stays marked expired until restarted.</p>
      <div class="help-section-title">Combat</div>
      <p class="help-text">Choose side initiative (one roll per side, OSR style) or individual initiative. Track HP with the quick damage/heal buttons. Toggle <strong>Sync status to map tokens</strong> and defeated monsters get a skull and HP ring on the map.</p>
      <div class="help-section-title">Saving</div>
      <p class="help-text">Work is autosaved to this browser. <strong>Save</strong> downloads a single JSON snapshot with timers, map, fog, notes, tokens, combat, and audio settings. <strong>Load</strong> validates the schema version before hydrating anything, so a damaged file will not break the table.</p>
      <div class="help-section-title">Keyboard</div>
      <ul class="help-list">
        <li><span class="kbd-group"><kbd>V</kbd><kbd>P</kbd><kbd>F</kbd><kbd>N</kbd><kbd>R</kbd></span><span>Select, pan, fog, pin-note, and ruler tools</span></li>
        <li><span class="kbd-group"><kbd>G</kbd></span><span>Toggle the grid overlay</span></li>
        <li><span class="kbd-group"><kbd>Esc</kbd></span><span>Clear a measurement, cancel a polygon, close the token card, or deselect</span></li>
        <li><span class="kbd-group"><kbd>Enter</kbd></span><span>Finish the current fog polygon</span></li>
        <li><span class="kbd-group"><kbd>Del</kbd></span><span>Delete the selected token (GM view)</span></li>
        <li><span class="kbd-group"><kbd>?</kbd></span><span>Open this help</span></li>
      </ul>
      <div class="help-section-title">Good to know</div>
      <p class="help-note">Player view hides GM notes, hidden monsters, and editing tools, and shows the map with opaque fog. It is meant for a shared screen or projector; switch back to GM to edit. Token portraits and uploaded maps are embedded inside the saved JSON.</p>
    </div>
    <div class="modal-foot">
      <button type="button" class="btn btn-primary help-close">Got it</button>
    </div>
  `;
  document.body.appendChild(dialog);
  const close = () => {
    try { dialog.close(); } catch { /* ignore */ }
    dialog.remove();
  };
  dialog.querySelector(".modal-close").addEventListener("click", close);
  dialog.querySelector(".help-close").addEventListener("click", close);
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    close();
  });
  dialog.showModal();
}

/* --------------------------------------------------------------------------
   Clipboard
   -------------------------------------------------------------------------- */

export async function copyText(text) {
  const value = String(text ?? "");
  if (!value) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch { /* fall through */ }

  try {
    const ta = document.createElement("textarea");
    ta.value = value;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    ta.style.top = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

async function imageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Image could not be loaded"));
    img.src = src;
  });
}

export async function copyImage(src) {
  if (!src) return { ok: false, reason: "no-image" };
  try {
    const img = await imageElement(src);
    const max = 1400;
    const ratio = Math.min(1, max / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round((img.naturalWidth || img.width) * ratio));
    canvas.height = Math.max(1, Math.round((img.naturalHeight || img.height) * ratio));
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("Could not encode image");
    if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
      throw new Error("Image clipboard unsupported");
    }
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    return { ok: true, copied: "image" };
  } catch (error) {
    const urlCopied = await copyText(src);
    return { ok: false, copied: urlCopied ? "url" : null, reason: "image-failed", error };
  }
}

/* --------------------------------------------------------------------------
   Files
   -------------------------------------------------------------------------- */

export function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("Could not read file"));
    reader.readAsText(file);
  });
}

export function isBitmapImageFile(file) {
  return Boolean(file) && ["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"].includes(file.type);
}

export function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("Could not read file"));
    reader.readAsDataURL(file);
  });
}

export function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function downloadJson(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  downloadBlob(filename, blob);
}

let webpSupport = null;

/** Probe once: does this canvas encode WebP, or silently fall back to PNG? */
function canvasSupportsWebp() {
  if (webpSupport !== null) return webpSupport;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const url = canvas.toDataURL("image/webp");
    webpSupport = typeof url === "string" && url.startsWith("data:image/webp");
  } catch {
    webpSupport = false;
  }
  return webpSupport;
}

/** Scan the rendered pixels in bands so a 4096px image does not spike memory. */
function canvasHasAlpha(ctx, width, height) {
  const band = 256;
  for (let y = 0; y < height; y += band) {
    const rows = Math.min(band, height - y);
    if (hasTransparentPixels(ctx.getImageData(0, y, width, rows).data)) return true;
  }
  return false;
}

function unchangedImage(dataUrl, width, height, type) {
  return {
    dataUrl,
    changed: false,
    resized: false,
    message: "",
    original: { width, height, bytes: dataUrl.length, type },
    optimized: { width, height, bytes: dataUrl.length, mime: type },
  };
}

function describeOptimization(result, label) {
  const { original, optimized } = result;
  const dimensions = result.resized
    ? `${original.width}×${original.height} → ${optimized.width}×${optimized.height}`
    : `${optimized.width}×${optimized.height} kept`;
  return `${label} optimized: ${dimensions} · ${formatBytes(original.bytes)} → ${formatBytes(optimized.bytes)}`;
}

/**
 * Decode an uploaded bitmap, downscale it when it exceeds the limit, and
 * re-encode it (WebP, with a JPEG or PNG fallback that respects transparency).
 * Returns the data URL plus before/after details so callers can notify the GM.
 */
export async function optimizeImageFile(file, { maxEdge = PORTRAIT_MAX_EDGE, label = "Image" } = {}) {
  const dataUrl = await readFileAsDataURL(file);
  const image = await imageElement(dataUrl);
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;

  const plan = planImage({ width, height, bytes: dataUrl.length, maxEdge });
  if (!plan.optimize) return unchangedImage(dataUrl, width, height, file.type);

  const canvas = document.createElement("canvas");
  canvas.width = plan.width;
  canvas.height = plan.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D is not available in this browser");
  ctx.drawImage(image, 0, 0, plan.width, plan.height);

  const hasAlpha = typeHasAlphaChannel(file.type) && canvasHasAlpha(ctx, plan.width, plan.height);
  const format = chooseImageFormat({ hasAlpha, webpSupported: canvasSupportsWebp() });

  let encoded = canvas.toDataURL(format.mime, format.quality);
  let mime = format.mime;
  if (format.mime === "image/webp" && !encoded.startsWith("data:image/webp")) {
    const fallback = format.preservesAlpha
      ? { mime: "image/png", quality: undefined }
      : { mime: "image/jpeg", quality: format.quality };
    encoded = canvas.toDataURL(fallback.mime, fallback.quality);
    mime = fallback.mime;
  }

  if (!encodingIsWorthKeeping({
    originalChars: dataUrl.length,
    encodedChars: encoded.length,
    resized: plan.resized,
  })) {
    return unchangedImage(dataUrl, width, height, file.type);
  }

  const result = {
    dataUrl: encoded,
    changed: true,
    resized: plan.resized,
    original: { width, height, bytes: dataUrl.length, type: file.type },
    optimized: { width: plan.width, height: plan.height, bytes: encoded.length, mime },
    message: "",
  };
  result.message = describeOptimization(result, label);
  return result;
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const n = bytes / 1024 ** i;
  return `${n >= 10 || i === 0 ? Math.round(n) : n.toFixed(1)} ${units[i]}`;
}
