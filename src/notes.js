/* GM notes panel: list, visibility, edit, centre, delete. */

import { confirmDialog, escapeHtml, toast } from "./ui.js";

export class NotesUI {
  constructor(store, mapView) {
    this.store = store;
    this.mapView = mapView;
    this.root = document.getElementById("notes-panel");
    this.store.on("notes", () => this.render());
    this.store.on("map", () => this.render());
    this.store.on("replaced", () => this.render());
    this.bindEvents();
    this.render();
  }

  get notes() { return this.store.state.map.notes.items; }

  bindEvents() {
    this.root.addEventListener("click", (event) => {
      const actionEl = event.target.closest("[data-note-action]");
      if (actionEl) {
        event.stopPropagation();
        const action = actionEl.dataset.noteAction;
        const id = actionEl.dataset.noteId;
        if (action === "add") this.addNote();
        else if (action === "edit") this.mapView.editNote(id);
        else if (action === "delete") this.deleteNote(id);
        else if (action === "toggle-visible") this.toggleVisible(id);
        else if (action === "center") this.mapView.centerOnNote(id);
        return;
      }
      const card = event.target.closest("[data-note-id]");
      if (card) this.mapView.centerOnNote(card.dataset.noteId);
    });
  }

  addNote() {
    if (!this.mapView.img) {
      toast("Load a base map before pinning notes.", "warning", 2400);
      return;
    }
    this.mapView.addNoteAtCenter();
  }

  toggleVisible(id) {
    const note = this.notes.find((n) => n.id === id);
    if (!note) return;
    note.showToPlayers = !note.showToPlayers;
    this.store.commit(["map", "notes"]);
    toast(note.showToPlayers ? "Pin shown in player view." : "Pin hidden from player view.", "info", 2200);
  }

  async deleteNote(id) {
    const note = this.notes.find((n) => n.id === id);
    if (!note) return;
    const ok = await confirmDialog({
      title: "Delete map note?",
      message: `"${note.text.slice(0, 80)}${note.text.length > 80 ? "…" : ""}" will be removed from the map.`,
      confirmLabel: "Delete note",
      danger: true,
    });
    if (!ok) return;
    this.store.state.map.notes.items = this.notes.filter((n) => n.id !== id);
    this.store.commit(["map", "notes"]);
    toast("Note deleted.", "info", 2000);
  }

  render() {
    const notes = this.notes;
    this.root.innerHTML = `
      <div class="panel-section">
        <div class="panel-section-head">
          <span class="panel-section-title">Pinned notes</span>
          <span class="badge">${notes.length}</span>
        </div>
        <div class="panel-section-body">
          <button type="button" class="btn btn-small btn-block gm-only" data-note-action="add">+ Pin note at map centre</button>
          <p class="note-hint" style="margin-top:7px">Pin notes from the map toolbar; they stay attached to the map coordinates in the session file.</p>
        </div>
      </div>
      ${notes.length ? `<div class="note-list">${notes.map((note, index) => this.noteCard(note, index)).join("")}</div>` : `
        <div class="sidebar-empty">
          <span class="big" aria-hidden="true">✦</span>
          No pinned notes. Choose <strong>Pin note</strong> in the map toolbar, then click the map.
        </div>
      `}
    `;
  }

  noteCard(note, index) {
    const snippet = note.text.length > 240 ? `${note.text.slice(0, 239)}…` : note.text;
    const visibility = note.showToPlayers
      ? '<span class="badge badge-jade">Players see pin</span>'
      : '<span class="badge">GM only</span>';
    return `
      <div class="note-card ${note.showToPlayers ? "is-visible-to-players" : ""}" data-note-id="${note.id}" role="button" tabindex="0" title="Centre map on this note">
        <div class="note-text">${escapeHtml(snippet)}</div>
        <div class="note-meta">
          <span class="badge badge-gold">${index + 1}</span>
          ${visibility}
          <div class="note-actions">
            <button type="button" class="icon-btn gm-only" data-note-action="toggle-visible" data-note-id="${note.id}" title="${note.showToPlayers ? "Hide pin from players" : "Show pin to players"}">${note.showToPlayers ? "⊘" : "◉"}</button>
            <button type="button" class="icon-btn gm-only" data-note-action="edit" data-note-id="${note.id}" title="Edit note">✎</button>
            <button type="button" class="icon-btn gm-only" data-note-action="delete" data-note-id="${note.id}" title="Delete note" style="color:#a56b64">×</button>
          </div>
        </div>
      </div>
    `;
  }
}
