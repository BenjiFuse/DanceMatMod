import { MatSynth, RATE } from "./mat-synth.mjs";

class DanceMatPreview extends AudioWorkletProcessor {
  constructor({ processorOptions: { bank, notes, offset, startFrame } }) {
    super();
    this.synth = new MatSynth(bank);
    this.notes = notes;
    this.offset = offset;
    this.startFrame = startFrame;
    this.index = 0;
  }

  process(_inputs, outputs) {
    const output = outputs[0][0];
    if (!output) return true;
    for (let i = 0; i < output.length; ++i) {
      const elapsed = currentFrame + i - this.startFrame;
      if (elapsed < 0) continue;
      while (this.index < this.notes.length) {
        const note = this.notes[this.index];
        const start = Math.round((note.at - this.offset) * RATE / 1000);
        if (start > elapsed) break;
        const end = Math.round((note.at + note.length - this.offset) * RATE / 1000);
        if (end > elapsed) this.synth.note(note.pitch, note.program, end - elapsed, note.velocity, note.channel);
        this.index++;
      }
      output[i] = this.synth.sample(2000) / 32768;
    }
    return true;
  }
}

registerProcessor("dancemat-preview", DanceMatPreview);
