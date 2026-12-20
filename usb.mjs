import { SongDevice, validateStatus } from "./device.mjs";

const noReply = "The mat did not answer over USB. Reconnect and check the device library before retrying.";

export class UsbMat extends SongDevice {
  static async connect(onDisconnect) {
    const port = await navigator.serial.requestPort({ filters: [
      { usbVendorId: 0x2e8a, usbProductId: 0xf00a },
      { usbVendorId: 0x2e8a, usbProductId: 0x000a },
    ] });
    await port.open({ baudRate: 115200 });
    try {
      await port.setSignals({ dataTerminalReady: true });
      return new UsbMat(port, onDisconnect);
    } catch (error) {
      await port.close();
      throw error;
    }
  }

  constructor(port, onDisconnect) {
    super();
    this.port = port;
    this.onDisconnect = onDisconnect;
    this.reader = port.readable.getReader();
    this.writer = port.writable.getWriter();
    this.closed = false;
    this.closing = null;
    this.pending = null;
    this.frame = null;
    this.sync = false;
    this.onUnplug = () => { void this.disconnect(false); };
    port.addEventListener("disconnect", this.onUnplug);
    this.readTask = this.readStream();
  }

  isOpen() { return !this.closed; }

  async readStream() {
    try {
      while (!this.closed) {
        const { value, done } = await this.reader.read();
        if (done) break;
        for (const byte of value) this.receive(byte);
      }
    } catch {
      // An unplug or driver error ends the session and rejects the current request.
    } finally {
      this.reader.releaseLock();
      if (!this.closed) void this.disconnect(false);
    }
  }

  receive(byte) {
    if (this.frame) {
      this.frame[this.used++] = byte;
      if (this.used !== this.frame.length) return;
      const response = this.frame;
      this.frame = null;
      if (response[0] === 0 && response[1] === 3) {
        this.failPending(new Error("The mat left its USB transfer screen."));
        void this.disconnect(false);
      } else if (this.pending && response[0] === this.pending.token) {
        const { resolve, reject, timer } = this.pending;
        this.pending = null;
        clearTimeout(timer);
        try { validateStatus(response[1]); resolve(response.slice(2)); }
        catch (error) { reject(error); }
      }
    } else if (this.sync && byte >= 2 && byte <= 20) {
      this.frame = new Uint8Array(byte);
      this.used = 0;
      this.sync = false;
    } else {
      this.sync = byte === 0x5a;
    }
  }

  request(operation, data = []) {
    if (this.closed || this.pending) return Promise.reject(new Error("The USB connection is unavailable or busy."));
    this.token = this.token % 255 + 1;
    const token = this.token;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.failPending(new Error(noReply)), 3500);
      this.pending = { token, timer, resolve, reject };
      this.writer.write(Uint8Array.from([0xa5, 2 + data.length, token, operation, ...data])).catch(error => {
        if (this.pending?.token === token) this.failPending(error);
      });
    });
  }

  failPending(error) {
    if (!this.pending) return;
    const { timer, reject } = this.pending;
    this.pending = null;
    clearTimeout(timer);
    reject(error);
  }

  disconnect(graceful = true) {
    this.closing ||= this.closePort(graceful);
    return this.closing;
  }

  async closePort(graceful) {
    if (graceful && !this.pending) {
      try { await this.request(7); } catch { /* Closing USB also cancels staging. */ }
    }
    this.closed = true;
    this.failPending(new Error("The mat disconnected from USB."));
    this.port.removeEventListener("disconnect", this.onUnplug);
    try { await this.reader.cancel(); } catch { /* Stream ended already. */ }
    await this.readTask;
    try { await this.writer.abort(); } catch { /* Stream ended already. */ }
    this.writer.releaseLock();
    try { await this.port.setSignals({ dataTerminalReady: false }); } catch { /* USB was unplugged. */ }
    try { await this.port.close(); } catch { /* USB was unplugged. */ }
    this.onDisconnect(this);
  }
}
