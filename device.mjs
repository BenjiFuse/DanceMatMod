import { demoSong, LIMIT, pack, readHeader, unpack } from "./song.mjs";

export const SERVICE = "e2aa0b06-024e-4958-a337-ed4fe7dbfe63";
const COMMAND = "c81ea49c-227d-460e-8cc9-2339431d8295";
const REPLY = "debf0f94-aa87-4134-be75-382391d32cd6";
const le = (value) => [value & 255, value >>> 8];

export function validateStatus(status) {
  if (status === 2) throw new Error("The mat has no available song storage.");
  if (status === 3) throw new Error("Return the mat to its main menu or mode 4, then connect by USB again.");
  if (status === 4) throw new Error("Disconnect the Bluetooth session before connecting by USB.");
  if (status) throw new Error("The mat rejected the song data or request.");
}

export class SongDevice {
  constructor() {
    this.token = 0;
    this.writable = false;
    this.editable = false;
    this.protocolVersion = 0;
  }

  async read(slot, headerOnly) {
    const first = await this.request(2, [slot, ...le(0)]);
    const length = first[0] | (first[1] << 8);
    if (length < 28 || length > LIMIT || first.length !== 18) throw new Error("Invalid song size from mat.");
    const bytes = new Uint8Array(headerOnly ? 28 : length);
    bytes.set(first.slice(2));
    for (let offset = 16; offset < bytes.length; offset += 16) {
      const block = await this.request(2, [slot, ...le(offset)]);
      if ((block[0] | (block[1] << 8)) !== length || block.length !== 2 + Math.min(16, length - offset)) {
        throw new Error("The device returned an incomplete song.");
      }
      bytes.set(block.slice(2, 2 + bytes.length - offset), offset);
    }
    return bytes;
  }

  async list() {
    const info = await this.request(1);
    if (info.length !== 3 || (info[0] !== 1 && info[0] !== 2) || info[1] > 99) throw new Error("Unsupported mat firmware.");
    this.protocolVersion = info[0];
    this.writable = this.protocolVersion === 2 && Boolean(info[2] & 1) && info[1] < 99;
    this.editable = this.protocolVersion === 2 && Boolean(info[2] & 2);
    const songs = [];
    for (let slot = 1; slot <= info[1]; slot++) {
      songs.push({ slot, ...readHeader(await this.read(slot, true)) });
    }
    return songs;
  }

  async download(slot) { return unpack(await this.read(slot, false)); }
  async move(from, to) { await this.request(8, [from, to]); }
  async remove(slot) { await this.request(9, [slot]); }

  async upload(song, onProgress) {
    if (this.protocolVersion !== 2) throw new Error("Flash the MIDI parity firmware to upload from this Studio.");
    const bytes = pack(song);
    await this.request(3, le(bytes.length));
    let commitStarted = false;
    try {
      for (let offset = 0; offset < bytes.length; offset += 16) {
        const chunk = bytes.slice(offset, offset + 16);
        await this.request(4, [...le(offset), ...chunk]);
        onProgress(Math.floor((offset + chunk.length) * 99 / bytes.length));
      }
      commitStarted = true;
      const result = await this.request(5);
      return result[0];
    } catch (error) {
      if (!commitStarted && this.isOpen()) {
        try { await this.request(6); } catch { /* Disconnect also discards staging. */ }
      }
      throw error;
    }
  }
}

export class Mat extends SongDevice {
  constructor(device, command, reply) {
    super();
    this.device = device;
    this.command = command;
    this.reply = reply;
  }

  static async connect(onDisconnect) {
    const device = await navigator.bluetooth.requestDevice({ filters: [{ services: [SERVICE] }] });
    try {
      const server = await device.gatt.connect();
      const service = await server.getPrimaryService(SERVICE);
      const command = await service.getCharacteristic(COMMAND);
      const reply = await service.getCharacteristic(REPLY);
      const client = new Mat(device, command, reply);
      device.addEventListener("gattserverdisconnected", () => onDisconnect(client), { once: true });
      return client;
    } catch (error) {
      if (device.gatt.connected) device.gatt.disconnect();
      throw error;
    }
  }

  disconnect() { this.device.gatt.disconnect(); }
  isOpen() { return this.device.gatt.connected; }

  async request(operation, data = []) {
    this.token = this.token % 255 + 1;
    const token = this.token;
    await this.command.writeValueWithResponse(Uint8Array.from([token, operation, ...data]));
    const expires = performance.now() + 5000;
    while (performance.now() < expires) {
      const view = await this.reply.readValue();
      if (view.byteLength >= 2 && view.getUint8(0) === token) {
        validateStatus(view.getUint8(1));
        return new Uint8Array(view.buffer, view.byteOffset + 2, view.byteLength - 2).slice();
      }
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    throw new Error("The mat did not acknowledge the request. Reconnect and check the device library before retrying.");
  }
}

export class PreviewMat {
  constructor() {
    this.library = [pack(demoSong)];
    this.writable = true;
    this.editable = true;
    this.protocolVersion = 2;
  }
  disconnect() {}
  async list() { return this.library.map((bytes, i) => ({ slot: i + 1, ...readHeader(bytes) })); }
  async download(slot) { return unpack(this.library[slot - 1]); }
  async move(from, to) {
    this.library.splice(to - 1, 0, this.library.splice(from - 1, 1)[0]);
  }
  async remove(slot) {
    this.library.splice(slot - 1, 1);
    this.writable = true;
  }
  async upload(song, onProgress) {
    const bytes = pack(song);
    onProgress(99);
    this.library.push(bytes);
    this.writable = this.library.length < 99;
    return this.library.length;
  }
}
