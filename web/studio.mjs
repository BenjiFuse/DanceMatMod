import { cropSongForMat, deviceSize, LIMIT, readMidi, validateSong, writeMidi } from "./song.mjs";
import { Sequencer, trackDuration } from "./sequencer.mjs";
import { Preview } from "./preview.mjs";
import { Mat, PreviewMat } from "./device.mjs";
import { UsbMat } from "./usb.mjs";

const $ = id => document.getElementById(id);
const key = "dancemat-library-v1";
function decodeLibrary(data) {
  if (!data || data.version !== 1 || !Array.isArray(data.songs) || data.songs.length > 99) {
    throw new Error("Choose a DanceMat library JSON file, version 1, with up to 99 songs.");
  }
  data.songs.forEach(validateSong);
  return data.songs;
}
async function restore() {
  try {
    const cached = localStorage.getItem(key);
    if (cached !== null) return decodeLibrary(JSON.parse(cached));
  } catch {
    // An unavailable or invalid saved library can still use the starter songs.
  }
  const response = await fetch(new URL("./starter-library.json", import.meta.url));
  if (!response.ok) throw new Error("The starter library could not load.");
  return decodeLibrary(await response.json());
}
const restored = await restore().catch(() => null);
let songs = restored ?? [], selected = songs.length ? 0 : -1;
let mat = null, deviceSongs = [], deviceSlot = 0, busy = false;
let playing = null, previewFrame = null;
const sequencer = new Sequencer({ changed: edit, error: message => status(message, true) });

function status(message, error = false) {
  $("status").textContent = message;
  $("status").classList.toggle("error", error);
}

function saveBrowserSongs(library) {
  library.forEach(validateSong);
  localStorage.setItem(key, JSON.stringify({ version: 1, songs: library }));
}

function cacheEdits() {
  try {
    saveBrowserSongs(songs);
    status("Changes saved in this browser.");
  } catch (error) {
    status(error.message, true);
  }
}

function buttons() {
  const song = songs[selected];
  const playable = Boolean(song?.notes.length);
  const bluetoothSupported = !!navigator.bluetooth && window.isSecureContext;
  const usbSupported = !!navigator.serial && window.isSecureContext;
  $("connect").disabled = busy || !bluetoothSupported;
  $("connect-usb").disabled = busy || !usbSupported;
  $("connect").hidden = Boolean(mat);
  $("connect-usb").hidden = Boolean(mat);
  $("disconnect").hidden = !mat;
  $("disconnect").disabled = busy;
  $("preview-device").disabled = busy || Boolean(mat);
  $("refresh").disabled = busy || !mat;
  $("browser-up").disabled = busy || selected <= 0;
  $("browser-down").disabled = busy || selected < 0 || selected >= songs.length - 1;
  $("browser-remove").disabled = busy || !song;
  const deviceIndex = deviceSongs.findIndex(entry => entry.slot === deviceSlot);
  const deviceEditable = !busy && mat?.editable && deviceIndex >= 0;
  $("device-up").disabled = !deviceEditable || deviceIndex === 0;
  $("device-down").disabled = !deviceEditable || deviceIndex === deviceSongs.length - 1;
  $("device-remove").disabled = !deviceEditable;
  $("upload").disabled = busy || !mat || !mat.writable || !playable;
  $("download").disabled = busy || !mat || !deviceSlot || songs.length >= 99;
  $("save-library").disabled = busy || !songs.length;
  $("new-track").disabled = busy || songs.length >= 99;
  $("import-midi").disabled = busy || songs.length >= 99;
  $("load-library").disabled = busy;
  $("export-midi").disabled = !song;
  $("play").disabled = !playable;
  $("connection-light").classList.toggle("online", Boolean(mat));
  $("connection").textContent = mat instanceof PreviewMat ? "Demo mat connected" :
    mat instanceof UsbMat ? "Mat connected over USB" : mat ? "Mat connected over Bluetooth" : "Mat disconnected";
  $("connection-help").textContent = mat instanceof PreviewMat ? "Demo transfers stay in this tab." :
    mat instanceof UsbMat ? "Keep the mat idle while transferring songs." :
      mat ? "Keep the mat in mode 4 during transfers." :
        usbSupported ? (bluetoothSupported ? "Plug in USB, or select mode 4 for Bluetooth." : "Plug in the mat with a USB data cable.") :
          bluetoothSupported ? "Select mode 4 on your mat to connect." : "Use Chrome or Edge over HTTPS or localhost to connect.";
  $("device-detail").textContent = mat && mat.protocolVersion === 1
    ? "Update the mat firmware to upload from this sequencer. Existing songs can be downloaded."
    : mat && !mat.editable && mat.writable ? "Update the mat firmware to move or remove device songs."
    : mat && !mat.writable ? "Device storage is unavailable or full. Downloads are available."
    : song && deviceSize(song) > LIMIT ? "Over the 8 KiB limit. Upload to preview a cropped copy." : "Select a device song to download it.";
}

function row(title, subtitle, active, choose) {
  const button = document.createElement("button");
  button.className = "song";
  button.setAttribute("aria-pressed", String(active));
  const icon = document.createElement("span");
  icon.className = "song-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = "♪";
  const copy = document.createElement("span");
  copy.className = "song-copy";
  const primary = document.createElement("strong");
  primary.textContent = title;
  const secondary = document.createElement("small");
  secondary.textContent = subtitle;
  copy.append(primary, secondary);
  button.append(icon, copy);
  button.addEventListener("click", choose);
  return button;
}

function empty(text, subtext) {
  const area = document.createElement("div");
  area.className = "empty";
  const symbol = document.createElement("span");
  symbol.textContent = "⌁";
  symbol.setAttribute("aria-hidden", "true");
  const title = document.createElement("strong");
  title.textContent = text;
  const detail = document.createElement("p");
  detail.textContent = subtext;
  area.append(symbol, title, detail);
  return area;
}

function renderLibraries() {
  $("browser-count").textContent = songs.length + (songs.length === 1 ? " song" : " songs");
  $("device-count").textContent = mat ? deviceSongs.length + (deviceSongs.length === 1 ? " song" : " songs") : "Offline";
  $("browser-list").replaceChildren(...songs.map((song, index) => row(song.title || "Untitled song",
    song.notes.length + " notes · " + song.cues.length + " cues", selected === index, () => {
      stopAudio();
      selected = index;
      renderLibraries();
      $("browser-list").children[index].focus();
      renderEditor();
    })));
  if (!songs.length) $("browser-list").append(empty("Your library is empty", "Start a blank track, import MIDI, or load a saved library."));
  $("device-list").replaceChildren(...deviceSongs.map(song => row(song.title,
    "Track " + String(song.slot).padStart(2, "0") + " · " + song.cueCount + " cues", song.slot === deviceSlot, () => {
      deviceSlot = song.slot;
      renderLibraries();
      $("device-list").children[deviceSongs.findIndex(entry => entry.slot === song.slot)].focus();
    })));
  if (!deviceSongs.length) {
    $("device-list").append(mat ? empty("No songs loaded", "Refresh to read the device library.") :
      empty("Your mat is offline", "Connect to view the songs stored on your device."));
  }
  buttons();
}

function editorCaption() {
  const song = songs[selected];
  if (!song) return "Select a browser song to edit its tracks.";
  if (!song.notes.length) return "Add a MIDI note to make this track playable.";
  const programs = new Set(song.notes.map(note => note.channel === 9 ? "drums" : note.program)).size;
  const size = deviceSize(song);
  const device = size > LIMIT ? "Over the 8 KiB mat limit" : Math.ceil(size / 1024 * 10) / 10 + " of 8 KiB on mat";
  return programs + (programs === 1 ? " instrument" : " instruments") + " · " + song.notes.length +
    " notes · " + song.cues.length + " dance steps · " + device;
}

function edit() {
  stopAudio();
  $("editor-caption").textContent = editorCaption();
  renderLibraries();
  cacheEdits();
}

function renderEditor() {
  const song = songs[selected];
  $("editor-body").hidden = !song;
  $("editor-caption").textContent = editorCaption();
  if (song) $("title").value = song.title;
  sequencer.show(song);
}
function filename(title) { return title.trim().replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "") || "song"; }
function saveFile(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function appendSong(song) {
  if (songs.length >= 99) throw new Error("The browser library already holds 99 songs.");
  validateSong(song);
  stopAudio();
  selected = songs.push(song) - 1;
  renderLibraries();
  renderEditor();
  cacheEdits();
}

function formatTime(ms) {
  const minutes = Math.floor(ms / 60000);
  const seconds = String(Math.floor(ms / 1000) % 60).padStart(2, "0");
  return minutes + ":" + seconds + "." + String(ms % 1000).padStart(3, "0");
}

function confirmCrop(plan) {
  const lost = 100 * (plan.originalEnd - plan.croppedEnd) / plan.originalEnd;
  const percent = lost < 0.01 ? "Less than 0.01%" :
    lost > 99.99 ? "More than 99.99%" : new Intl.NumberFormat(undefined, {
      style: "percent", maximumFractionDigits: 2,
    }).format(lost / 100);
  $("crop-description").textContent = "Upload a cropped copy of “" + plan.song.title + "” that fits the mat’s 8 KiB limit.";
  $("crop-summary").textContent = percent + " of the original duration will be lost.";
  $("crop-duration").textContent = formatTime(plan.originalEnd) + " → " + formatTime(plan.croppedEnd);
  $("crop-notes").textContent = plan.notesRemoved + " removed · " + plan.notesShortened + " shortened";
  $("crop-cues").textContent = plan.cuesRemoved + " removed";
  const dialog = $("crop-dialog");
  dialog.returnValue = "";
  dialog.showModal();
  return new Promise(resolve => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "crop"), { once: true });
  });
}

function disconnect(client) {
  if (client !== mat) return;
  mat = null;
  deviceSongs = [];
  deviceSlot = 0;
  renderLibraries();
  status("Mat disconnected.");
}
async function refresh(client) {
  const list = await client.list();
  if (client !== mat) return;
  deviceSongs = list;
  if (!list.some(song => song.slot === deviceSlot)) deviceSlot = 0;
  renderLibraries();
}
async function run(action) {
  if (busy) return;
  busy = true;
  buttons();
  try {
    await action();
  } catch (error) {
    status(error.name === "NotFoundError" ? "No device was selected." : error.message, true);
  } finally {
    busy = false;
    buttons();
  }
}

function updateBrowserOrder(offset) {
  const song = songs[selected];
  if (!song || (!offset && !confirm(`Remove “${song.title}” from this browser library?`))) return;
  const next = songs.slice();
  next.splice(selected, 1);
  if (offset) next.splice(selected + offset, 0, song);
  saveBrowserSongs(next);
  songs = next;
  if (!offset) stopAudio();
  selected = offset ? selected + offset : Math.min(selected, songs.length - 1);
  renderLibraries();
  if (!offset) renderEditor();
  status(offset ? `Moved “${song.title}”.` : `Removed “${song.title}” from the browser library.`);
}

async function updateDeviceOrder(offset) {
  const client = mat;
  const index = deviceSongs.findIndex(song => song.slot === deviceSlot);
  const song = deviceSongs[index];
  if (!client?.editable || !song || (!offset && !confirm(`Remove “${song.title}” from the mat?`))) return;
  const destination = deviceSongs[index + offset]?.slot;
  try {
    if (offset) await client.move(song.slot, destination);
    else await client.remove(song.slot);
    if (client !== mat) return;
    deviceSlot = offset ? destination : Math.min(song.slot, deviceSongs.length - 1);
    await refresh(client);
  } catch (error) {
    if (client === mat) {
      deviceSlot = 0;
      try { await refresh(client); }
      catch {
        if (client === mat) {
          deviceSongs = [];
          renderLibraries();
        }
      }
    }
    throw error;
  }
  if (client === mat) {
    status(offset ? `Moved “${song.title}” to track ${destination}.` : `Removed “${song.title}” from the mat.`);
  }
}

for (const [action, offset] of [["up", -1], ["down", 1], ["remove", 0]]) {
  $(`browser-${action}`).addEventListener("click", () => run(() => updateBrowserOrder(offset)));
  $(`device-${action}`).addEventListener("click", () => run(() => updateDeviceOrder(offset)));
}

async function connectMat(Device, message) {
  status(message);
  const client = await Device.connect(disconnect);
  mat = client;
  try { await refresh(client); }
  catch (error) {
    await client.disconnect();
    disconnect(client);
    throw error;
  }
  if (mat === client) status("Device library loaded.");
}
$("connect").addEventListener("click", () => run(() => connectMat(Mat, "Looking for a mat in mode 4…")));
$("connect-usb").addEventListener("click", () => run(() => connectMat(UsbMat, "Choose the Pico’s USB serial port…")));
$("disconnect").addEventListener("click", () => run(async () => {
  const target = mat;
  await target.disconnect();
  disconnect(target);
}));
$("preview-device").addEventListener("click", () => run(async () => {
  mat = new PreviewMat();
  await refresh(mat);
  status("Demo mat connected. Try uploading or downloading a song.");
}));
$("refresh").addEventListener("click", () => run(async () => {
  await refresh(mat);
  if (mat) status("Device library refreshed.");
}));
$("upload").addEventListener("click", () => run(async () => {
  const client = mat;
  const original = songs[selected];
  let song = original;
  if (deviceSize(original) > LIMIT) {
    const plan = cropSongForMat(original);
    if (!await confirmCrop(plan)) {
      status("Upload canceled.");
      return;
    }
    if (client !== mat) throw new Error("Reconnect the mat to upload the cropped copy.");
    song = plan.song;
  }
  const description = song === original ? song.title : "a cropped copy of " + song.title;
  status("Uploading " + description + "…");
  const slot = await client.upload(song, percent => status("Uploading " + description + " · " + percent + "%"));
  if (client !== mat) return;
  deviceSlot = slot;
  await refresh(client);
  if (client === mat) status("Uploaded " + description + " to track " + slot + ".");
}));
$("download").addEventListener("click", () => run(async () => {
  const client = mat;
  const song = await client.download(deviceSlot);
  if (client !== mat) return;
  appendSong(song);
  status("Downloaded " + song.title + " to the browser library.");
}));

$("new-track").addEventListener("click", () => run(() => {
  const titles = new Set(songs.map(song => song.title));
  let title = "Untitled track";
  for (let index = 2; titles.has(title); index++) title = "Untitled track " + index;
  appendSong({ title, notes: [], cues: [] });
  $("title").focus();
  $("title").select();
}));
$("import-midi").addEventListener("click", () => $("midi-file").click());
$("load-library").addEventListener("click", () => $("library-file").click());
$("midi-file").addEventListener("change", event => run(async () => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  if (file.size > 512 * 1024) throw new Error("Choose a MIDI source file up to 512 KiB.");
  let title = file.name.replace(/\.[^.]+$/, "").trim() || "New song";
  const textEncoder = new TextEncoder();
  while (textEncoder.encode(title).length > 19) title = Array.from(title).slice(0, -1).join("");
  appendSong({ title, notes: readMidi(new Uint8Array(await file.arrayBuffer())), cues: [] });
  status("Imported " + title + ". Add dance cues in the track editor.");
}));
$("library-file").addEventListener("change", event => run(async () => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  if (file.size > 12 * 1024 * 1024) throw new Error("The library file exceeds 12 MiB.");
  const incoming = decodeLibrary(JSON.parse(await file.text()));
  const signature = song => JSON.stringify([
    song.title,
    song.notes.map(n => [n.at, n.length, n.pitch, n.program, n.velocity ?? 85, n.channel ?? -1]).sort(),
    song.cues.map(c => [c.at, c.mask]).sort(),
  ]);
  const existing = new Set(songs.map(signature));
  const unique = [];
  for (const song of incoming) {
    const hash = signature(song);
    if (!existing.has(hash)) {
      existing.add(hash);
      unique.push(song);
    }
  }
  if (songs.length + unique.length > 99) throw new Error("The merged library would hold more than 99 songs.");
  const first = songs.length;
  songs.push(...unique);
  if (unique.length) {
    stopAudio();
    selected = first;
  }
  renderLibraries();
  renderEditor();
  cacheEdits();
  status("Loaded " + unique.length + " new songs.");
}));
$("save-library").addEventListener("click", () => run(() => {
  songs.forEach(validateSong);
  saveFile("dancemat-library.json", JSON.stringify({ version: 1, songs }, null, 2), "application/json");
  status("Library saved to a JSON file.");
}));
$("export-midi").addEventListener("click", () => run(() => {
  const song = songs[selected];
  saveFile(filename(song.title) + ".mid", writeMidi(song), "audio/midi");
  status("MIDI exported. Save the library to keep its dance cues.");
}));

$("title").addEventListener("change", event => {
  const song = songs[selected];
  song.title = event.target.value.trim();
  edit();
});

function stopAudio() {
  if (!playing) return;
  cancelAnimationFrame(previewFrame);
  playing.stop();
  playing = null;
  sequencer.setPreviewTime(null);
  $("play").textContent = "▶ Preview audio";
}
$("play").addEventListener("click", () => run(async () => {
  if (playing) { stopAudio(); return; }
  const song = validateSong(songs[selected]);
  const end = trackDuration(song);
  const offset = sequencer.cursor < end ? sequencer.cursor : 0;
  const preview = await Preview.start(song, offset);
  if (songs[selected] !== song) { preview.stop(); return; }
  playing = preview;
  function movePlayhead() {
    if (!playing) return;
    if (playing.time >= end) { stopAudio(); return; }
    sequencer.setPreviewTime(Math.max(offset, playing.time));
    previewFrame = requestAnimationFrame(movePlayhead);
  }
  movePlayhead();
  $("play").textContent = "■ Stop preview";
}));
renderLibraries();
renderEditor();
if (restored === null) status("The starter library could not load. You can still import songs or start a blank track.", true);
