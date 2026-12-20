export const LIMIT = 8192;
export const MAX_TIME = 1800000;
export const MAX_NOTES = 12000;
export const MAX_CUES = 2048;
export const PADS = ["Top left", "Top center", "Top right", "Middle left", "Center", "Middle right", "Bottom left", "Bottom center", "Bottom right"];
const HEADER_SIZE = 28;
const MIDI_NOTE_SIZE = 10;
const LEGACY_NOTE_SIZE = 8;
const CUE_SIZE = 6;
const CUE_WINDOW_MS = 1000;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export const demoSong = {
  title: "Glacier Steps",
  notes: [60, 62, 64, 67, 69, 67, 64, 62, 60, 64, 67, 72].map((pitch, i) =>
    ({ at: 500 + i * 500, length: i === 11 ? 500 : 345, pitch, program: 0 })),
  cues: [64, 128, 256, 32, 48, 8, 4, 2, 5, 16, 32, 128].map((mask, i) =>
    ({ at: 500 + i * 500, mask })),
};

const integer = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

export function validateSong(song) {
  const { title, notes, cues } = song;
  const name = encoder.encode(title);
  if (typeof title !== "string" || !title.trim() || title.includes("\0") || name.length > 19) {
    throw new Error("Use a song title between 1 and 19 UTF-8 bytes.");
  }
  if (!Array.isArray(notes) || !Array.isArray(cues)) {
    throw new Error("A song needs a MIDI track and a dance track.");
  }
  if (notes.length > MAX_NOTES || cues.length > MAX_CUES) {
    throw new Error("The editor supports up to 12,000 notes and 2,048 dance cues per song.");
  }
  for (const note of notes) {
    if (!note || !integer(note.at, 0, MAX_TIME) || !integer(note.length, 1, 65535) ||
        !integer(note.pitch, 0, 127) || !integer(note.program, 0, 127) ||
        !integer(note.velocity ?? 85, 1, 127) || !integer(note.channel ?? -1, -1, 15)) {
      throw new Error("A note has an invalid time, length, pitch, program, channel, or velocity.");
    }
  }
  const times = new Set();
  for (const cue of cues) {
    if (!cue || !integer(cue.at, 0, MAX_TIME) || !integer(cue.mask, 1, 511)) {
      throw new Error("A dance cue needs a time and one or two pads.");
    }
    const remaining = cue.mask & (cue.mask - 1);
    if ((remaining & (remaining - 1)) || times.has(cue.at)) {
      throw new Error("Use one cue of one or two pads per timestamp.");
    }
    times.add(cue.at);
  }
  return song;
}

export const DEFAULT_VELOCITY = 85;

export function deviceSize(song, format = 2) {
  return HEADER_SIZE + song.notes.length * (format === 2 ? MIDI_NOTE_SIZE : LEGACY_NOTE_SIZE) + song.cues.length * CUE_SIZE;
}

export function songEnd(song) {
  return Math.max(0, ...song.notes.map(note => note.at + note.length), ...song.cues.map(cue => cue.at + CUE_WINDOW_MS));
}

export function cropSongForMat(song) {
  validateSong(song);
  const originalEnd = songEnd(song);
  // Crossing one of these times adds a whole note record or a complete dance window.
  const boundaries = [
    ...song.notes.map(note => ({ time: note.at + 1, size: MIDI_NOTE_SIZE })),
    ...song.cues.map(cue => ({ time: cue.at + CUE_WINDOW_MS, size: CUE_SIZE })),
  ].sort((a, b) => a.time - b.time);
  let used = HEADER_SIZE;
  let cutoff = originalEnd;
  for (const { time, size } of boundaries) {
    used += size;
    if (used > LIMIT) {
      cutoff = time - 1;
      break;
    }
  }

  const notes = song.notes.filter(note => note.at < cutoff)
    .map(note => ({ ...note, length: Math.min(note.length, cutoff - note.at) }));
  const cues = song.cues.filter(cue => cue.at + CUE_WINDOW_MS <= cutoff).map(cue => ({ ...cue }));
  if (!notes.length) {
    throw new Error("Cropping the end would leave no playable notes. Remove some early events in the editor and try again.");
  }
  const cropped = { ...song, notes, cues };
  const croppedEnd = songEnd(cropped);
  return {
    song: cropped,
    originalEnd,
    croppedEnd,
    notesRemoved: song.notes.length - notes.length,
    notesShortened: song.notes.filter(note => note.at < cutoff && note.at + note.length > cutoff).length,
    cuesRemoved: song.cues.length - cues.length,
  };
}

export function pack(song, format = 2) {
  if (format !== 1 && format !== 2) throw new Error("Unsupported mat song format.");
  const { title, notes, cues } = validateSong(song);
  if (!notes.length) throw new Error("Add at least one MIDI note before uploading to the mat.");
  const length = deviceSize(song, format);
  if (length > LIMIT) throw new Error("This song exceeds the 8 KiB device limit. It can still be saved or exported on your computer.");
  const name = encoder.encode(title);
  const bytes = new Uint8Array(length);
  const view = new DataView(bytes.buffer);
  bytes.set(encoder.encode(format === 2 ? "DM02" : "DM01"));
  bytes.set(name, 4);
  view.setUint16(24, notes.length, true);
  view.setUint16(26, cues.length, true);
  let offset = HEADER_SIZE;
  for (const note of [...notes].sort((a, b) => a.at - b.at)) {
    view.setUint32(offset, note.at, true);
    view.setUint16(offset + 4, note.length, true);
    bytes[offset + 6] = note.pitch;
    bytes[offset + 7] = note.program;
    if (format === 2) {
      bytes[offset + 8] = note.velocity ?? DEFAULT_VELOCITY;
      bytes[offset + 9] = (note.channel ?? -1) < 0 ? 255 : note.channel;
    } else if ((note.velocity ?? DEFAULT_VELOCITY) !== DEFAULT_VELOCITY || (note.channel ?? -1) >= 0) {
      throw new Error("This song needs the MIDI parity firmware to transfer its velocity or channel data.");
    }
    offset += format === 2 ? MIDI_NOTE_SIZE : LEGACY_NOTE_SIZE;
  }
  for (const cue of [...cues].sort((a, b) => a.at - b.at)) {
    view.setUint32(offset, cue.at, true);
    view.setUint16(offset + 4, cue.mask, true);
    offset += CUE_SIZE;
  }
  return bytes;
}

export function readHeader(bytes) {
  const magic = decoder.decode(bytes.slice(0, 4));
  if (bytes.length < HEADER_SIZE || (magic !== "DM01" && magic !== "DM02") || bytes[23] !== 0) {
    throw new Error("Unrecognized mat song format.");
  }
  const title = decoder.decode(bytes.slice(4, 24)).split("\0")[0];
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  return { title, noteCount: view.getUint16(24, true), cueCount: view.getUint16(26, true), format: magic === "DM02" ? 2 : 1 };
}

export function unpack(bytes) {
  const { title, noteCount, cueCount, format } = readHeader(bytes);
  const stride = format === 2 ? MIDI_NOTE_SIZE : LEGACY_NOTE_SIZE;
  if (bytes.length !== HEADER_SIZE + noteCount * stride + cueCount * CUE_SIZE) throw new Error("Incomplete mat song.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  let offset = HEADER_SIZE;
  const notes = [], cues = [];
  for (let i = 0; i < noteCount; i++, offset += stride) {
    const note = { at: view.getUint32(offset, true), length: view.getUint16(offset + 4, true),
      pitch: bytes[offset + 6], program: bytes[offset + 7] };
    if (format === 2) {
      note.velocity = bytes[offset + 8];
      note.channel = bytes[offset + 9] === 255 ? -1 : bytes[offset + 9];
    }
    notes.push(note);
  }
  for (let i = 0; i < cueCount; i++, offset += CUE_SIZE) {
    cues.push({ at: view.getUint32(offset, true), mask: view.getUint16(offset + 4, true) });
  }
  const song = { title, notes, cues };
  pack(song, format);
  return song;
}

export function readMidi(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const tag = (p) => String.fromCharCode(...bytes.subarray(p, p + 4));
  if (bytes.length < 14 || tag(0) !== "MThd") throw new Error("Choose a Standard MIDI file.");
  const headerSize = view.getUint32(4), format = view.getUint16(8);
  const tracks = view.getUint16(10), ppq = view.getUint16(12);
  if (headerSize < 6 || format > 1 || !tracks || !ppq || ppq >= 32768) {
    throw new Error("Only MIDI format 0 or 1 with tick-based timing is supported.");
  }
  let offset = 8 + headerSize;
  const timeline = [];
  for (let k = 0; k < tracks; k++) {
    if (offset + 8 > bytes.length || tag(offset) !== "MTrk") throw new Error("Missing MIDI track.");
    const end = offset + 8 + view.getUint32(offset + 4);
    if (end > bytes.length) throw new Error("Incomplete MIDI track.");
    offset += 8;
    let tick = 0, status = 0;
    const next = () => {
      if (offset >= end) throw new Error("Incomplete MIDI event.");
      return bytes[offset++];
    };
    const variable = () => {
      let value = 0;
      for (let i = 0; i < 4; i++) {
        const byte = next();
        value = (value << 7) | (byte & 127);
        if (!(byte & 128)) return value;
      }
      throw new Error("Invalid MIDI delta or length.");
    };
    while (offset < end) {
      tick += variable();
      let key = next();
      if (key === 0xff || key === 0xf0 || key === 0xf7) {
        const type = key === 0xff ? next() : 0;
        const length = variable();
        if (offset + length > end) throw new Error("Incomplete MIDI metadata.");
        if (type === 0x51 && length === 3) {
          const tempo = bytes[offset] * 65536 + bytes[offset + 1] * 256 + bytes[offset + 2];
          if (tempo) timeline.push({ tick, tempo });
        }
        offset += length;
        status = 0;
        if (type === 0x2f) break;
        continue;
      }
      if (key >= 0x80) {
        if (key >= 0xf0) throw new Error("Unsupported MIDI system message.");
        status = key;
        key = next();
      } else if (!status) {
        throw new Error("Missing MIDI event status.");
      }
      const type = status >> 4, channel = status & 15;
      const value = (type === 12 || type === 13) ? 0 : next();
      if (key > 127 || value > 127) throw new Error("Invalid MIDI event data.");
      if (type === 8 || type === 9 || type === 12) timeline.push({ tick, type, channel, key, value });
    }
    offset = end;
  }
  timeline.sort((a, b) => a.tick - b.tick);
  const held = new Map();
  const programs = new Uint8Array(16);
  let time = 0, last = 0, microseconds = 500000;
  const notes = [];
  for (const event of timeline) {
    const { tick, tempo, type, channel, key, value } = event;
    time += (tick - last) * microseconds / (ppq * 1000);
    last = tick;
    if (tempo) { microseconds = tempo; continue; }
    if (type === 12) { programs[channel] = key; continue; }
    const pair = channel * 128 + key;
    const queue = held.get(pair) || [];
    if (type === 9 && value) {
      queue.push({ at: Math.round(time), pitch: key, program: programs[channel], velocity: value, channel });
      held.set(pair, queue);
    } else if (queue.length) {
      const note = queue.shift();
      notes.push({ ...note, length: Math.max(1, Math.round(time) - note.at) });
      if (!queue.length) held.delete(pair);
    }
  }
  if (held.size) throw new Error("The MIDI file needs complete note-on and note-off pairs.");
  return notes.sort((a, b) => a.at - b.at);
}

export function writeMidi(song) {
  validateSong(song);
  const channels = Array.from({ length: 16 }, () => ({ program: -1, notes: [] }));
  const melodic = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15];
  const events = [];
  for (const note of [...song.notes].sort((a, b) => a.at - b.at)) {
    const end = note.at + note.length;
    const preferred = note.channel ?? -1;
    const available = new Map();
    for (const channel of preferred === 9 ? [9] : melodic) {
      const part = channels[channel];
      while (part.notes.length && part.notes[0].end <= note.at) part.notes.shift();
      if (part.notes.some(active => active.pitch === note.pitch)) continue;
      if (part.notes.length && part.program !== note.program) continue;
      available.set(channel, part.program === note.program);
    }
    const channel = available.has(preferred) ? preferred :
      ([...available].find(([, matching]) => matching)?.[0] ?? available.keys().next().value);
    if (channel === undefined) {
      throw new Error(preferred === 9 ? "Shorten overlapping hits of the same drum before exporting." :
        "This passage needs more than 15 simultaneous melodic MIDI channels. Move or shorten an overlapping note before exporting.");
    }
    const part = channels[channel];
    if (part.program !== note.program) {
      events.push({ at: note.at, order: 1, data: [0xc0 | channel, note.program] });
      part.program = note.program;
    }
    const start = part.notes.findIndex(active => active.end > end);
    part.notes.splice(start < 0 ? part.notes.length : start, 0, { end, pitch: note.pitch });
    events.push({ at: note.at, order: 2, data: [0x90 | channel, note.pitch, note.velocity ?? 85] });
    events.push({ at: end, order: 0, data: [0x80 | channel, note.pitch, 0] });
  }
  events.sort((a, b) => a.at - b.at || a.order - b.order);
  const track = [];
  let last = 0;
  for (const event of events) {
    let delta = event.at - last;
    last = event.at;
    const encoded = [delta & 127];
    while ((delta >>= 7)) encoded.unshift((delta & 127) | 128);
    track.push(...encoded, ...event.data);
  }
  track.push(0, 0xff, 0x2f, 0);
  const size = track.length;
  // Default tempo is 500,000 µs per quarter. At 500 ticks per quarter a tick is 1 ms.
  return Uint8Array.from([77, 84, 104, 100, 0, 0, 0, 6, 0, 0, 0, 1, 1, 244,
    77, 84, 114, 107, size >>> 24, size >>> 16, size >>> 8, size & 255, ...track]);
}
