import { RATE } from "./mat-synth.mjs";
import { DEFAULT_VELOCITY } from "./song.mjs";

let bankPromise;
function loadBank() {
  bankPromise ??= fetch(new URL("./soundbank.bin", import.meta.url)).then(response => {
    if (!response.ok) throw new Error("Could not load the DanceMat sound bank.");
    return response.arrayBuffer();
  }).catch(error => {
    bankPromise = undefined;
    throw error;
  });
  return bankPromise;
}

export class Preview {
  static async start(song, offset) {
    const context = new AudioContext({ sampleRate: RATE });
    try {
      const [bank] = await Promise.all([
        loadBank(),
        context.resume(),
        context.audioWorklet.addModule(new URL("./preview-worklet.mjs", import.meta.url)),
      ]);
      const startFrame = Math.ceil(context.currentTime * RATE) + 1536;
      const notes = song.notes.filter(note => note.at + note.length > offset)
        .map(note => ({ ...note, velocity: note.velocity ?? DEFAULT_VELOCITY, channel: note.channel ?? -1 }))
        .sort((a, b) => a.at - b.at);
      const node = new AudioWorkletNode(context, "dancemat-preview", {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        processorOptions: { bank, notes, offset, startFrame },
      });
      const preview = new Preview(context, node, offset, startFrame);
      node.connect(context.destination);
      return preview;
    } catch (error) {
      await context.close();
      throw error;
    }
  }

  constructor(context, node, offset, startFrame) {
    this.context = context;
    this.node = node;
    this.offset = offset;
    this.start = startFrame / RATE;
  }

  get time() { return this.offset + (this.context.currentTime - this.start) * 1000; }

  stop() {
    this.node.disconnect();
    this.context.close().catch(() => {});
  }
}
