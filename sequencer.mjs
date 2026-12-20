import { MAX_TIME, MAX_NOTES, MAX_CUES, DEFAULT_VELOCITY, PADS, songEnd } from "./song.mjs";
import { FAMILIES, PROGRAMS, programName } from "./programs.mjs";

const ROW = 18, PITCHES = 16;
const NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const isBlack = pitch => [1, 3, 6, 8, 10].includes(pitch % 12);
const pitchName = pitch => NAMES[pitch % 12] + (Math.floor(pitch / 12) - 1);
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const sec = ms => (ms / 1000).toFixed(ms % 100 ? 2 : 1);
const color = note => (note.channel === 9 ? 273 : [194, 165, 42, 319, 242, 93, 290, 17][(note.program >> 3) % 8]);

export function trackDuration(song) {
  return Math.max(1000, songEnd(song));
}

function element(tag, css, text) {
  const result = document.createElement(tag);
  if (css) result.className = css;
  if (text) result.textContent = text;
  return result;
}
function rulerStep(span, width) {
  const desired = span / Math.max(2, width / 78);
  const power = 10 ** Math.floor(Math.log10(desired));
  return ([1, 2, 5, 10].find(step => step * power >= desired)) * power;
}
function cueLabel(item) {
  return PADS.filter((_, bit) => item.mask & (1 << bit)).join(" and ");
}
function optionList(items, value, name) {
  const select = document.createElement("select");
  select.setAttribute("aria-label", name);
  for (const [id, text] of items) select.add(new Option(text, id));
  select.value = value;
  return select;
}

export class Sequencer {
  constructor({ changed, error }) {
    const byId = id => document.getElementById(id);
    this.root = byId("sequencer");
    this.ruler = byId("seq-ruler");
    this.keys = byId("seq-keys");
    this.roll = byId("seq-roll");
    this.dance = byId("seq-dance");
    this.inspector = byId("seq-inspector");
    this.pan = byId("seq-pan");
    this.snap = byId("seq-snap");
    this.zoom = byId("seq-zoom");
    this.range = byId("seq-range");
    this.changed = changed;
    this.error = error;
    this.view = { start: 0, span: 4000, highest: 74 };
    this.patch = { program: 0, channel: -1, velocity: DEFAULT_VELOCITY };
    this.cursor = 0;
    this.previewTime = null;
    this.noteButton = byId("add-note");
    this.cueButton = byId("add-cue");
    this.noteButton.addEventListener("click", () => this.add("note", this.selected?.item.at ?? this.cursor));
    this.cueButton.addEventListener("click", () => this.add("cue", this.selected?.item.at ?? this.cursor));
    byId("seq-fit").addEventListener("click", () => this.fit());
    byId("seq-zoom-in").addEventListener("click", () => this.changeZoom(1 / 1.55));
    byId("seq-zoom-out").addEventListener("click", () => this.changeZoom(1.55));
    byId("seq-pitch-up").addEventListener("click", () => this.panPitch(6));
    byId("seq-pitch-down").addEventListener("click", () => this.panPitch(-6));
    this.pan.addEventListener("input", () => this.panTo(Number(this.pan.value)));
    this.root.addEventListener("pointerdown", event => this.startDrag(event));
    this.root.addEventListener("pointermove", event => this.moveDrag(event));
    this.root.addEventListener("pointerup", event => this.endDrag(event));
    this.root.addEventListener("pointercancel", event => this.endDrag(event, true));
    this.root.addEventListener("lostpointercapture", event => this.endDrag(event, true));
    this.root.addEventListener("dblclick", event => {
      const area = event.target.closest("[data-seq-area]");
      if (!area || event.target.closest(".seq-event") || area === this.ruler) return;
      const rect = area.getBoundingClientRect();
      const pitch = this.view.highest - Math.floor((event.clientY - rect.top) / ROW);
      this.add(area.dataset.seqArea, this.timeAt(event.clientX, rect), pitch);
    });
    this.root.addEventListener("wheel", event => this.wheel(event), { passive: false });
    this.root.addEventListener("keydown", event => this.key(event));
    new ResizeObserver(() => this.render()).observe(this.roll);
  }

  show(song) {
    if (this.song !== song) {
      this.song = song;
      this.selected = null;
      this.cursor = 0;
      this.previewTime = null;
      if (song) {
        const pitches = song.notes.map(n => n.pitch).sort((a, b) => a - b);
        if (pitches.length) {
          this.view.highest = clamp(Math.min(pitches.at(-1) + 2, pitches[Math.floor(pitches.length / 2)] + 10), PITCHES - 1, 127);
        } else {
          this.view.highest = 74;
          this.patch = { program: 0, channel: -1, velocity: DEFAULT_VELOCITY };
        }
        this.fit();
      }
    }
    this.render();
    this.properties();
  }

  get extent() {
    return Math.ceil(Math.max(2000, trackDuration(this.song) + 200) / 500) * 500;
  }

  fit() {
    if (!this.song) return;
    this.view.start = 0;
    this.view.span = this.extent;
    this.render();
  }

  panTo(start) {
    this.view.start = clamp(start, 0, Math.max(0, this.extent - this.view.span));
    this.render();
  }

  panPitch(delta) {
    this.view.highest = clamp(this.view.highest + delta, PITCHES - 1, 127);
    this.render();
  }

  changeZoom(factor, anchor = .5) {
    if (!this.song) return;
    const focus = this.view.start + this.view.span * anchor;
    this.view.span = clamp(this.view.span * factor, 220, this.extent);
    this.panTo(focus - this.view.span * anchor);
  }

  wheel(event) {
    const area = event.target.closest("[data-seq-area]");
    if (!area || !this.song) return;
    const rect = area.getBoundingClientRect();
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      this.changeZoom(Math.exp(clamp(event.deltaY, -180, 180) * .005), clamp((event.clientX - rect.left) / rect.width, 0, 1));
    } else if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
      event.preventDefault();
      this.panTo(this.view.start + (event.deltaX || event.deltaY) * this.view.span / rect.width);
    } else if (area === this.roll && event.deltaY) {
      event.preventDefault();
      this.panPitch(-Math.sign(event.deltaY) * (event.deltaMode ? 2 : Math.max(1, Math.min(6, Math.round(Math.abs(event.deltaY) / 35)))));
    }
  }

  timeAt(x, rect) {
    return this.view.start + (x - rect.left) * this.view.span / rect.width;
  }
  quantize(time, fine = false) {
    const grid = fine ? 1 : Number(this.snap.value) || 1;
    return Math.round(time / grid) * grid;
  }
  x(time) { return 100 * (time - this.view.start) / this.view.span; }

  setPreviewTime(time) {
    this.previewTime = time;
    this.playhead();
  }
  playhead() {
    const position = this.x(this.previewTime ?? this.cursor);
    this.root.style.setProperty("--playhead", position + "%");
    this.root.classList.toggle("playing", this.previewTime !== null);
    this.root.classList.toggle("cursor-visible", position >= 0 && position <= 100);
  }

  setNoteBox(node, note) {
    node.style.left = this.x(note.at) + "%";
    node.style.width = (note.length * 100 / this.view.span) + "%";
    node.style.top = ((this.view.highest - note.pitch) * ROW + Number(node.dataset.offset)) + "px";
  }

  eventButton(kind, index, item, name) {
    const button = element("button", "seq-event seq-" + kind);
    button.type = "button";
    button.dataset.kind = kind;
    button.dataset.index = index;
    button.title = name;
    button.setAttribute("aria-label", name);
    button.setAttribute("aria-pressed", String(this.selected?.item === item));
    button.addEventListener("click", event => {
      if (!event.detail) this.select(kind, item, true);
    });
    return button;
  }

  render() {
    if (!this.song || !this.roll.clientWidth) return;
    this.view.span = Math.min(this.view.span, this.extent);
    this.view.start = clamp(this.view.start, 0, Math.max(0, this.extent - this.view.span));
    const last = this.view.start + this.view.span;
    const oldFocus = document.activeElement?.closest(".seq-event");
    const focusKey = oldFocus && this.root.contains(oldFocus) ? [oldFocus.dataset.kind, oldFocus.dataset.index] : null;
    this.keys.replaceChildren(...Array.from({ length: PITCHES }, (_, index) => {
      const pitch = this.view.highest - index;
      return element("span", isBlack(pitch) ? "black-key" : "white-key", pitchName(pitch));
    }));
    const lines = [], ticks = [];
    const step = rulerStep(this.view.span, this.roll.clientWidth);
    const labelStart = Math.ceil(this.view.start / step) * step;
    for (let time = labelStart; time <= last; time += step) {
      const x = this.x(time) + "%";
      const line = element("span", "seq-gridline");
      line.style.left = x;
      lines.push(line);
      const tick = element("span", "seq-tick", sec(time) + "s");
      tick.style.left = x;
      if (time > last - step * .28) tick.classList.add("seq-tick-end");
      ticks.push(tick);
    }
    const rows = Array.from({ length: PITCHES }, (_, index) => {
      const row = element("span", isBlack(this.view.highest - index) ? "seq-note-row black-row" : "seq-note-row");
      row.style.top = index * ROW + "px";
      return row;
    });
    this.ruler.replaceChildren(...ticks);
    this.roll.replaceChildren(...rows, ...lines);
    this.dance.replaceChildren(...lines.map(line => line.cloneNode()));

    const byPitch = new Map();
    this.song.notes.forEach((note, index) => {
      if (note.pitch <= this.view.highest && note.pitch > this.view.highest - PITCHES &&
          note.at <= last && note.at + note.length >= this.view.start) {
        if (!byPitch.has(note.pitch)) byPitch.set(note.pitch, []);
        byPitch.get(note.pitch).push({ note, index });
      }
    });
    const noteFragment = document.createDocumentFragment();
    for (const entries of byPitch.values()) {
      entries.sort((a, b) => a.note.at - b.note.at);
      let end = -1, cluster = [];
      const addCluster = () => {
        const lanes = [-1, -1, -1];
        for (const { note, index } of cluster) {
          const button = this.eventButton("note", index, note,
            pitchName(note.pitch) + " · " + programName(note) + " · " + sec(note.at) + " s");
          const free = lanes.findIndex(time => time <= note.at);
          const lane = free < 0 ? lanes.indexOf(Math.min(...lanes)) : free;
          lanes[lane] = note.at + note.length;
          button.dataset.offset = cluster.length === 1 ? 2 : lane * 6 + 1;
          button.classList.toggle("split-note", cluster.length > 1);
          button.style.setProperty("--note-color", color(note));
          const label = element("span", "seq-note-name", pitchName(note.pitch));
          const trim = element("span", "seq-trim");
          trim.dataset.resize = "";
          trim.setAttribute("aria-hidden", "true");
          button.append(label, trim);
          this.setNoteBox(button, note);
          noteFragment.append(button);
        }
      };
      for (const entry of entries) {
        if (entry.note.at >= end && cluster.length) { addCluster(); cluster = []; }
        cluster.push(entry);
        end = Math.max(end, entry.note.at + entry.note.length);
      }
      addCluster();
    }
    this.roll.append(noteFragment);

    const width = this.roll.clientWidth, minGap = 34 * this.view.span / width;
    const freeAt = [-Infinity, -Infinity, -Infinity];
    const cues = this.song.cues.map((cue, index) => ({ cue, index })).sort((a, b) => a.cue.at - b.cue.at);
    const cueFragment = document.createDocumentFragment();
    for (const { cue, index } of cues) {
      if (cue.at < this.view.start - minGap || cue.at > last) continue;
      const button = this.eventButton("cue", index, cue, cueLabel(cue) + " · " + sec(cue.at) + " s");
      const free = freeAt.findIndex(until => until <= cue.at);
      const lane = free < 0 ? freeAt.indexOf(Math.min(...freeAt)) : free;
      freeAt[lane] = cue.at + minGap;
      button.style.left = this.x(cue.at) + "%";
      button.style.top = (lane * 30 + 4) + "px";
      button.append(...PADS.map((_, bit) => element("span", cue.mask & (1 << bit) ? "seq-pad lit" : "seq-pad")));
      cueFragment.append(button);
    }
    this.dance.append(cueFragment);
    const max = Math.max(0, Math.round(this.extent - this.view.span));
    this.pan.max = max;
    this.pan.value = Math.round(this.view.start);
    this.pan.disabled = !max;
    this.range.textContent = sec(this.view.start) + "–" + sec(last) + " s";
    this.zoom.textContent = Math.round(this.extent / this.view.span * 100) + "%";
    this.noteButton.disabled = this.song.notes.length >= MAX_NOTES;
    this.cueButton.disabled = this.song.cues.length >= MAX_CUES;
    this.playhead();
    if (focusKey) this.root.querySelector('[data-kind="' + focusKey[0] + '"][data-index="' + focusKey[1] + '"]')?.focus({ preventScroll: true });
  }

  lookup(button) {
    const kind = button.dataset.kind;
    return { kind, item: this.song[kind === "note" ? "notes" : "cues"][Number(button.dataset.index)] };
  }

  select(kind, item, focus = false) {
    this.selected = { kind, item };
    if (kind === "note") this.patch = { program: item.program, channel: item.channel ?? -1, velocity: item.velocity ?? 85 };
    this.render();
    this.properties();
    if (focus) this.focusEvent();
  }

  focusEvent() {
    if (!this.selected) return;
    const { kind, item } = this.selected;
    const index = this.song[kind === "note" ? "notes" : "cues"].indexOf(item);
    this.root.querySelector('[data-kind="' + kind + '"][data-index="' + index + '"]')?.focus({ preventScroll: true });
  }

  startDrag(event) {
    const area = event.target.closest("[data-seq-area]");
    if (!area || (event.button !== 0 && event.button !== 1) || !this.song) return;
    const button = event.button === 0 ? event.target.closest(".seq-event") : null;
    if (button) event.preventDefault();
    this.drag = {
      id: event.pointerId, area, button, x: event.clientX, y: event.clientY, moved: false,
      start: this.view.start, pitchTop: this.view.highest, width: area.clientWidth,
      resize: Boolean(event.target.closest("[data-resize]")), fine: event.altKey,
      ...(button ? this.lookup(button) : {}),
    };
    area.setPointerCapture(event.pointerId);
  }

  moveDrag(event) {
    const drag = this.drag;
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    const shift = dx * this.view.span / drag.width;
    if (!drag.button) {
      if (drag.area === this.roll) this.view.highest = clamp(drag.pitchTop + Math.round(dy / ROW), PITCHES - 1, 127);
      this.panTo(drag.start - shift);
      return;
    }
    const next = { ...drag.item };
    if (drag.resize) {
      next.length = clamp(this.quantize(next.at + next.length + shift, drag.fine) - next.at, 1, 65535);
    } else {
      if (dx) next.at = clamp(this.quantize(next.at + shift, drag.fine), 0, MAX_TIME);
      if (drag.kind === "note") next.pitch = clamp(next.pitch - Math.round(dy / ROW), 0, 127);
    }
    drag.preview = next;
    if (drag.kind === "note") this.setNoteBox(drag.button, next);
    else drag.button.style.left = this.x(next.at) + "%";
  }

  endDrag(event, canceled = false) {
    const drag = this.drag;
    if (!drag || drag.id !== event.pointerId) return;
    this.drag = null;
    if (drag.area.hasPointerCapture(event.pointerId)) drag.area.releasePointerCapture(event.pointerId);
    if (canceled) { this.render(); return; }
    if (drag.button) {
      if (drag.preview) this.change(drag.kind, drag.item, drag.preview);
      this.select(drag.kind, drag.item, true);
    } else if (!drag.moved && drag.area === this.ruler) {
      this.cursor = clamp(Math.round(this.timeAt(event.clientX, drag.area.getBoundingClientRect())), 0, MAX_TIME);
      this.playhead();
    }
  }

  key(event) {
    const button = event.target.closest(".seq-event");
    if (!button || !this.song) return;
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      const { kind, item } = this.lookup(button);
      this.remove(kind, item);
      return;
    }
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: 1, ArrowDown: -1 }[event.key];
    if (!delta) return;
    const { kind, item } = this.lookup(button);
    const horizontal = event.key === "ArrowLeft" || event.key === "ArrowRight";
    if (!horizontal && kind !== "note") return;
    event.preventDefault();
    const patch = horizontal ?
      { at: clamp(item.at + delta * (event.altKey ? 1 : Number(this.snap.value) || 1), 0, MAX_TIME) } :
      { pitch: clamp(item.pitch + delta, 0, 127) };
    this.change(kind, item, patch);
    this.select(kind, item, true);
  }

  change(kind, item, patch) {
    if (kind === "cue" && patch.at !== undefined && this.song.cues.some(c => c !== item && c.at === patch.at)) {
      this.error("A dance step already starts at that time. Edit its pad grid or move this step to a free time.");
      return false;
    }
    const previous = { ...item };
    Object.assign(item, patch);
    if (kind === "note" && patch.pitch !== undefined) {
      if (item.pitch > this.view.highest) this.view.highest = item.pitch;
      if (item.pitch <= this.view.highest - PITCHES) this.view.highest = item.pitch + PITCHES - 1;
    }
    if (kind === "note") this.patch = { program: item.program, channel: item.channel ?? -1, velocity: item.velocity ?? 85 };
    if (Object.keys(patch).some(key => previous[key] !== item[key])) this.changed();
    this.render();
    return true;
  }

  add(kind, time, pitch) {
    if (!this.song) return;
    const notes = kind === "note";
    const entries = notes ? this.song.notes : this.song.cues;
    if (entries.length >= (notes ? MAX_NOTES : MAX_CUES)) return;
    let at = clamp(this.quantize(time), 0, MAX_TIME);
    if (!notes) {
      const occupied = new Set(entries.map(cue => cue.at));
      const grid = Number(this.snap.value) || 1;
      while (occupied.has(at) && at + grid <= MAX_TIME) at += grid;
      while (occupied.has(at)) at--;
    }
    const defaultPitch = this.selected?.kind === "note" ? this.selected.item.pitch : clamp(60, this.view.highest - PITCHES + 1, this.view.highest);
    const item = notes ? { at, length: 300, pitch: clamp(pitch ?? defaultPitch, 0, 127), ...this.patch } : { at, mask: 16 };
    entries.push(item);
    if (this.x(at) < 0 || this.x(at) > 100) this.panTo(at - this.view.span * .25);
    this.changed();
    this.select(kind, item, true);
  }

  remove(kind, item) {
    const entries = this.song[kind === "note" ? "notes" : "cues"];
    entries.splice(entries.indexOf(item), 1);
    this.selected = null;
    this.changed();
    this.render();
    this.properties();
    (kind === "note" ? this.roll : this.dance).focus({ preventScroll: true });
  }

  field(label, control) {
    const wrapper = element("label", "seq-detail");
    wrapper.append(element("span", "", label), control);
    return wrapper;
  }

  numberField(kind, item, key, label, min, max) {
    const control = element("input");
    Object.assign(control, { type: "number", value: item[key] ?? 85, min, max, inputMode: "numeric" });
    control.addEventListener("change", () => {
      if (!control.value || !control.checkValidity() || !this.change(kind, item, { [key]: control.valueAsNumber })) {
        control.value = item[key] ?? 85;
      }
    });
    return this.field(label, control);
  }

  properties() {
    this.inspector.replaceChildren();
    if (!this.song) return;
    if (!this.selected) {
      this.inspector.append(element("p", "", "Select a note or dance step to edit its details."));
      return;
    }
    const { kind, item } = this.selected;
    const fields = element("div", "seq-fields");
    this.inspector.append(element("h3", "", kind === "note" ? "MIDI note" : "Dance step"), fields);
    fields.append(this.numberField(kind, item, "at", "Time (ms)", 0, MAX_TIME));
    if (kind === "note") {
      fields.append(this.numberField(kind, item, "length", "Length (ms)", 1, 65535),
        this.numberField(kind, item, "pitch", "Pitch", 0, 127),
        this.numberField(kind, item, "velocity", "Velocity", 1, 127));
      const programs = element("select");
      programs.setAttribute("aria-label", "Instrument");
      FAMILIES.forEach((name, family) => {
        const group = document.createElement("optgroup");
        group.label = name;
        PROGRAMS.slice(family * 8, family * 8 + 8).forEach((program, index) => {
          const id = family * 8 + index;
          group.append(new Option(program + " · " + String(id).padStart(3, "0"), id));
        });
        programs.append(group);
      });
      programs.value = item.program;
      programs.addEventListener("change", () => this.change(kind, item, { program: Number(programs.value) }));
      const options = [[-1, "Auto"], ...Array.from({ length: 16 }, (_, index) => [index, index === 9 ? "10 · Drums" : String(index + 1)])];
      const channel = optionList(options, item.channel ?? -1, "MIDI channel");
      channel.addEventListener("change", () => this.change(kind, item, { channel: Number(channel.value) }));
      fields.append(this.field("Instrument (program)", programs), this.field("Channel", channel));
    } else {
      const grid = element("div", "seq-pad-picker");
      grid.setAttribute("role", "group");
      grid.setAttribute("aria-label", "Choose one or two pads");
      for (let bit = 0; bit < 9; bit++) {
        const button = element("button", "seq-pad", String(bit + 1));
        button.type = "button";
        button.title = PADS[bit];
        button.setAttribute("aria-label", PADS[bit]);
        button.setAttribute("aria-pressed", String(Boolean(item.mask & (1 << bit))));
        button.addEventListener("click", () => {
          const mask = item.mask ^ (1 << bit), remaining = mask & (mask - 1);
          if (!mask || remaining & (remaining - 1)) {
            this.error("Choose one or two pads per step.");
            return;
          }
          this.change(kind, item, { mask });
          [...grid.children].forEach((cell, index) => cell.setAttribute("aria-pressed", String(Boolean(mask & (1 << index)))));
        });
        grid.append(button);
      }
      fields.append(grid);
    }
    const remove = element("button", "secondary seq-remove", "Delete");
    remove.type = "button";
    remove.addEventListener("click", () => this.remove(kind, item));
    fields.append(remove);
  }
}
