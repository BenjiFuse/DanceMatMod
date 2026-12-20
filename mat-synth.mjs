import { bankLayout as bank } from "./soundbank.mjs";

export const VOICES = 12;
export const RATE = bank.SampleRate;
const samplesPerMs = RATE / 1000;

// Mirrors the small integer mixer in firmware/DanceMatMod/Synth.h.
export class MatSynth {
  constructor(bytes) {
    if (bytes.byteLength !== bank.Size) throw new Error("The DanceMat sound bank is incomplete.");
    this.data = new Uint8Array(bytes);
    this.view = new DataView(bytes);
    this.voices = Array.from({ length: VOICES }, () => ({ remaining: 0 }));
  }

  note(pitch, program, duration, velocity, channel) {
    let voice = this.voices[0];
    for (const next of this.voices) {
      if (next.remaining < voice.remaining) voice = next;
    }
    voice.remaining = duration;
    voice.velocity = velocity;
    voice.age = 0;
    voice.phase = 0;
    voice.drum = 0;
    if (channel === 9) {
      const key = pitch >= 35 && pitch <= 81 ? pitch : 37;
      const entry = bank.DrumIndexOffset + (key - 35) * 4;
      voice.drum = bank.DrumDataOffset + this.view.getUint16(entry, true);
      voice.remaining = Math.min(duration, this.view.getUint16(entry + 2, true) * 3);
    } else {
      voice.wave = program * bank.WaveSize;
      voice.envelope = bank.EnvelopeOffset + (program >> 3) * bank.EnvelopeMs;
      voice.step = this.view.getUint32(bank.PitchOffset + pitch * 4, true);
    }
  }

  sample(amplitude) {
    let sum = 0, count = 0;
    for (const voice of this.voices) {
      if (!voice.remaining) continue;
      let raw, envelope = 255;
      if (voice.drum) {
        raw = this.data[voice.drum + Math.floor(voice.age / 3)] - 128;
      } else {
        const frame = Math.min(bank.EnvelopeMs - 1, Math.floor(voice.age / samplesPerMs));
        raw = this.data[voice.wave + (voice.phase >>> 25)] - 128;
        envelope = this.data[voice.envelope + frame];
        voice.phase = (voice.phase + voice.step) >>> 0;
      }
      if (voice.remaining < 360) envelope = Math.min(envelope, Math.floor(voice.remaining * 255 / 360));
      sum += (raw * voice.velocity * envelope) >> 15;
      ++count;
      ++voice.age;
      --voice.remaining;
    }
    return count ? Math.trunc(sum * amplitude / (128 * count)) : 0;
  }
}
