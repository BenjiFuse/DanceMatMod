# DanceMatMod

The first milestone is to step on a panel and see the correct input light up in a browser over Bluetooth Low Energy (BLE). Two panels held together should stay lit until each one is released.

**Status** — Design in progress. This repository contains the production firmware plan and the companion HTML page specification. Start with the [hardware and wiring record](hardware.md) before connecting a controller. The physical pinout still needs verification.

## First working build

1. **Identify the wiring.** Record the controller revision, connector orientation, supply voltage and contact pairs for each input in [hardware.md](hardware.md). Test combinations to find shared lines or ambiguous readings.
2. **Bring up the scanner.** Keep the board pin map in one place. Use the measured wiring to choose direct inputs, matrix scanning or a sensor interface. During bench testing, log raw samples and debounced changes with timestamps.
3. **Publish state over BLE.** Advertise the service below. Keep scanning when no browser is connected. The browser can read all held inputs at once, including a panel held before connection.
4. **Build the test page.** Implement the same packet decoder against recorded examples first. Then compare the live display with the scanner log and the physical mat.

## Production firmware

- **Sampling.** Start with a 1 ms scan period and 5 ms of stable input per transition for mechanical switches. Measure contact bounce and adjust both values on the mat. Track each panel independently so a bouncing contact cannot delay a second press.
- **State.** Assign each input a stable bit in the [input map](hardware.md#input-map). Normalize polarity in the hardware driver. Collect simultaneous changes from one scan into a single snapshot.
- **Transport.** Keep Bluetooth and logging off the scan path. Queue changed snapshots in order so a short tap can deliver both edges. Count queue overruns and send the current state after an overrun. A lost intermediate press cannot be recovered from a later snapshot.
- **Release build.** Pin the board support package and toolchain versions, record the target board revision, and document build, flash and recovery commands once the controller is identified. Disable verbose logging by default.

## Proposed Bluetooth interface

The HTML page acts as a BLE central. The controller advertises a custom GATT service as a peripheral. This service exposes live input state to the page. OS-level gamepad support would require a separate decision about HID.

| GATT object | UUID | Behavior |
| --- | --- | --- |
| Mat service | `e2aa0b06-024e-4958-a337-ed4fe7dbfe63` | Include in advertising data for device filtering |
| Input state | `ad55f6d9-97ba-4f23-9f9b-8a15061c1f1f` | Read and notify on change |

Each read or notification returns one four-byte snapshot. Version 1 supports up to 16 digital inputs.

| Byte offset | Field | Meaning |
| --- | --- | --- |
| 0 | Version | `01` for this layout |
| 1 | Sequence | Starts at zero on boot, increments once per changed snapshot and wraps from 255 to 0 |
| 2–3 | Pressed mask | Unsigned 16-bit little-endian value. Set bits mean pressed. Unused bits stay zero. |

For example, `01 29 01 00` means bit 0 is held. The next packet `01 2A 05 00` adds bit 2 while bit 0 stays held. Then `01 2B 00 00` releases both. Bit numbers are independent of GPIO numbers.

## Companion page

Plan for a single static `web/index.html` served over HTTPS or localhost in a [Web Bluetooth compatible browser](https://developer.mozilla.org/en-US/docs/Web/API/Web_Bluetooth_API#browser_compatibility).

- **Connect** opens the device chooser from a user click. Filter by the service UUID, connect to GATT and find the input characteristic. Explain missing browser support, blocked permissions and cancelled selection separately.
- **Live view** shows a player-facing mat with text labels and a pressed indicator for each input. Attach the event listener, enable notifications and read the initial state. If a notification arrives during that read, keep the newer live state.
- **Diagnostics** show the last raw packet and sequence gaps. Reject unexpected lengths and versions. After a gap, display the latest valid mask and flag the missed update.
- **Disconnect** removes listeners and clears highlights. Mark the mat offline, offer reconnect and repeat discovery and initial synchronization on every connection.

## Acceptance checks

| Exercise | Expected result |
| --- | --- |
| Boot with a panel held, then connect | The first valid snapshot shows that panel |
| Tap each panel, hold it and release | Exactly one press and one release per tap or hold |
| Hold two panels and release one at a time | Each highlight follows its own panel |
| Exercise three corners of a matrix rectangle, if applicable | Record any phantom fourth input and resolve or document the limitation |
| Feed the decoder a short packet, a wrong version and a 255 → 0 transition | Invalid packets are rejected and rollover produces no gap warning |
| Disconnect while held, release offline and reconnect | No stale highlights or duplicate listeners |
| Run repeated fast steps with BLE active | Compare raw edges, debounced changes and received packets. Record missed steps, queue overruns and latency before choosing release thresholds |
