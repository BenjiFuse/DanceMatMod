# DanceMatMod

[Open DanceMat Studio](https://benjifuse.github.io/DanceMatMod/) · [Quick-start guide (PDF)](docs/DanceMat-Quick-Start.pdf)

DanceMatMod replaces the original dance mat controller with a Raspberry Pi Pico W. It keeps the nine pressure pads, four control buttons, nine indicator LEDs, mode and score displays, and speaker. The target is a standalone mat that can play custom songs and timed routines, with a browser page for Bluetooth diagnostics and, later, content management.

Start with the [Pico W pinout and bench notes](hardware.md). The pad and button inputs, LEDs, and display passed the prototype bench checks. The first integration milestone is to show all 13 inputs live in the browser over Bluetooth Low Energy (BLE) while the mat continues to run its own hardware.

## Production firmware plan

| Milestone | Work | Done when |
| --- | --- | --- |
| 1. Hardware drivers | Use the original RP2040 Pico W with the Arduino-Pico board package used for the diagnostics. Keep the GPIO, polarity, and LED direction tables in one board definition. Reproduce the USB serial button, LED, and display checks. | All 13 inputs, all nine LEDs, and both display fields can be exercised independently. |
| 2. BLE and browser diagnostics | Enable Bluetooth in the Arduino-Pico build. Advertise the input service below, then build the static companion page against the same packet format. | Two pads can stay held together, and the page recovers the correct state after a disconnect. |
| 3. Audio and local routines | Bring up the MAX98357A with a low-volume I²S tone. Prototype MIDI synthesis from onboard LittleFS and one matching timed routine. Retain the physical volume controls and use the audio playback position to schedule cues. | A song plays with repeatable cue timing and no audio underruns or input regressions under BLE load. |
| 4. Custom content and release | Add browser tooling to import a MIDI file and create or load its routine. Define a separate versioned BLE transfer service before enabling upload. Pin the board package and toolchain, document flash and BOOTSEL recovery, and test the release build on the mat. | A validated song and routine survive a restart and play without the browser. An interrupted or invalid upload leaves the previous playable library intact. |

[Arduino-Pico BLE library and build settings](https://arduino-pico.readthedocs.io/en/latest/ble.html)

### Timing and state

- Scan the 13 active-high inputs independently on a nominal 1 ms cadence. Start with the 20 ms stable-state debounce used in the bench sketch and tune it against recorded bounce and fast steps. Time-stamp raw and accepted changes in the diagnostic build.
- Pass each debounced transition and full held-input mask to the local game. The game, LED refresh, display transmission, audio buffering, BLE, and logs must leave the scan cadence intact. Keep the Charlieplex outputs high impedance between drive pairs, and move the U2 pulse train out of the scan loop using a timed peripheral such as PIO.
- Keep the latest snapshot available for GATT reads. Queue changed snapshots in order for subscribed clients so a short tap can send both edges. On overflow, count the loss, discard pending history, and send the latest state. Drop old notification work on disconnect. Keep scanning when the browser is offline.
- Use MIDI and onboard LittleFS as the starting point for custom songs. The original Pico W has 2 MB of onboard flash shared with firmware. Size the filesystem after measuring the BLE and audio build, the asset library, and the space required to stage a replacement. Start with 24 kHz mono as a bench target and choose the synthesizer and polyphony after measuring load.
- Start with a versioned routine file paired to each MIDI file. Express cues as audio-relative times and logical pad IDs B1–B9, with grouped cues for simultaneous steps. Define gameplay rules and scoring when the game design is ready. Validate content size and format before activation and check that transfers leave input scanning and audio responsive. [Raspberry Pi Pico W specifications](https://www.raspberrypi.com/documentation/microcontrollers/pico-series.html)

## Proposed Bluetooth interface

The Pico W acts as a BLE peripheral and the browser acts as the central. The first service exposes read-only live input state. Configuration, content transfer, and any OS gamepad support each need their own interface decisions.

| GATT object | UUID | Behavior |
| --- | --- | --- |
| Mat service | `e2aa0b06-024e-4958-a337-ed4fe7dbfe63` | Include the UUID in the advertisement for device filtering |
| Input state | `ad55f6d9-97ba-4f23-9f9b-8a15061c1f1f` | Read the current snapshot and notify on debounced changes |

Each value is four bytes. The [input map](hardware.md#input-map) defines the bits for this mat.

| Byte offset | Field | Meaning |
| --- | --- | --- |
| 0 | Version | `0x01` |
| 1 | Sequence | Starts at zero on boot, advances once per changed snapshot, and wraps after 255 |
| 2–3 | Pressed mask | Unsigned 16-bit little-endian. Set bits are held inputs. Bits 13–15 are reserved and zero. |

`01 29 01 00` means B1 is held. `01 2A 05 00` adds B3. `01 2B 04 00` releases B1, and `01 2C 00 00` releases B3. `01 2D 00 10` means Power is held.

## Companion page

Plan a single static `web/index.html` with a player-facing 3 × 3 input grid and separate Start, VOL−, VOL+, and Power indicators. Serve it over HTTPS or use localhost during development. Use desktop Chrome with a BLE adapter as the initial test target and show an unavailable state when Web Bluetooth is missing. [Chrome Web Bluetooth guide](https://developer.chrome.com/docs/capabilities/bluetooth) · [MDN browser compatibility](https://developer.mozilla.org/en-US/docs/Web/API/Web_Bluetooth_API#browser_compatibility)

1. **Connect.** From a user click, open the device chooser filtered by the mat service UUID. Connect to GATT and discover the state characteristic. Report cancellation, blocked access, and connection failures.
2. **Synchronize.** Register the state listener, enable notifications, and read the initial snapshot so already-held inputs appear. Use one decoder for reads and notifications. De-duplicate identical snapshots because some reads also fire a value-change event. During synchronization, use the sequence to avoid replacing newer state with an older packet.
3. **Show live inputs.** Reject incorrect lengths, unsupported versions, and nonzero reserved bits. Update all indicators from the full mask. Show the last packet and flag sequence gaps, treating 255 → 0 as consecutive. An 8-bit counter can detect typical drops but cannot measure loss across a full wrap. Re-read the current mask if ordering becomes ambiguous.
4. **Disconnect or reconnect.** Clear held indicators and show the offline state. Remove old event handlers, ignore results from the old connection, and repeat discovery and synchronization on reconnect. [Web Bluetooth characteristic events](https://bluetooth.spec.whatwg.org/#event-types)

## Acceptance checks

| Exercise | Expected result |
| --- | --- |
| Tap each of the 13 inputs, then hold and release it | One press and one release per input, with its correct label and bit |
| Hold two or more pads and release them separately | Each held input remains set until its own release |
| Connect with a pad held, then disconnect while held and release offline | Initial state shows the held pad. Reconnect shows the current state and attaches one listener. |
| Exercise each LED and send display frame `0x0102` | Each LED matches its physical position. The display shows mode 1 and score 2. |
| Feed short packets, an unknown version, duplicate snapshots, a gap, and sequence rollover | The page rejects invalid packets, ignores duplicates, flags the gap, and accepts normal rollover. |
| Run fast steps with the display, BLE, and audio active | Record scan timing, dropped transitions, queue overruns, notification latency, and audio underruns before choosing release limits. |
| Restart during a staged upload after content transfer is implemented | The previous song and routine still load. Successful uploads play after reboot with the browser disconnected. |
