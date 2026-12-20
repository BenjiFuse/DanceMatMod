# DanceMatMod hardware and pinout

**Pinout status — unverified.** No schematic, harness measurements or board revision are on file yet. Use this record to trace the mat with power disconnected. Leave unknown wires disconnected until their function and voltage are established.

## Identify the hardware

| Item | Record before wiring |
| --- | --- |
| Mat | Manufacturer, model, revision and a photo with the player facing forward |
| Controller | Exact development board or PCB revision, MCU marking, logic voltage and board pin diagram |
| Mat connector | Connector type, contact count, key or latch position and a photo marking contact 1 |
| Original electronics | Which boards remain attached and whether any signal is actively driven |
| Power | Source, polarity, measured voltage, regulator and current budget including accessories |

Number contacts looking into the **mating face of the mat-side connector**. Mark the key and pin 1 on the photo. The wire-entry view is mirrored. Use contact numbers as the primary reference since wire colors can repeat.

## Trace the mat

1. Disconnect USB, batteries and any other power. Isolate the mat harness from the original controller before using a meter in resistance or continuity mode.
2. Record the resistance of each candidate pair at rest, then press one panel at a time. Record the pair and pressed resistance. Check both polarities if readings differ. Repeat for every panel and auxiliary button.
3. Compare the pairs with the patterns below. Check two panels together and, for a suspected matrix, three corners of a rectangle. Record ambiguous combinations before assigning pins.
4. Verify the board's pin diagram, input limits and reset behavior. Exclude pins reserved for boot, flash, programming or other fitted peripherals. Match physical header labels to MCU GPIO numbers.
5. With the harness still disconnected, verify the board supply and idle pin voltages. Power down before fitting the harness. Test one known input first, then the rest.

| Measurement | Candidate circuit | Connection plan after confirmation |
| --- | --- | --- |
| Every switch closes to one shared conductor | Passive common-return switches | For isolated dry contacts, connect the shared return to controller ground and each sense line to a pulled-up input. Closed reads low. |
| Each switch has its own isolated pair | Independent dry contacts | For each confirmed pair, use one grounded return and one pulled-up input. |
| Several conductors recur in different pairs, with no single common | Row and column matrix | Map every row and column. For an active-low scan, pull columns up, drive one row low at a time and leave inactive rows high impedance. Check diode direction and ghosting. |
| Resistance varies with pressure, or a board drives the lines | Sensor or active interface | Identify the part and signal range before choosing an ADC, level shifter or protocol. Keep GPIOs disconnected during identification. |

## Connection record

Replace the category rows with one row per physical conductor, including returns and unused contacts. Record both ends of every wire. Mark an absent feature as absent and a confirmed unused contact as NC.

| Function | Source or connector contact | Destination / board label | MCU GPIO | Electrical details to verify |
| --- | --- | --- | --- | --- |
| Power input | Supply terminal | Board supply input | — | Polarity, voltage range and regulator path |
| Power return | Supply return | Board GND | — | Ground continuity |
| Mat common, if present | Mat contact | Pending | — | Verify isolated shared return before grounding |
| Mat signals | Mat contacts | Pending | Pending | One input per switch or one line per row and column |
| Auxiliary controls, if fitted | Button contacts | Pending | Pending | Trace Start, Select and any other controls individually |
| Indicators or other peripherals, if fitted | Peripheral pins | Pending | Pending | Supply, return, signal direction and driver requirements |
| Programming and debug | Board USB or debug header, if present | Host or programmer | Board-specific | Reserve required pins and check for power backfeed |
| Unused contacts | Remaining contacts | Open | — | Confirm and label individually |

Bluetooth uses the controller radio if integrated. If a separate radio module is fitted, add its supply, return, data and control lines to the table. Keep the antenna area clear according to the module datasheet.

## Input map

These four directions are a proposed starting layout for the [BLE state packet](README.md#proposed-bluetooth-interface). Confirm the actual panel labels from the player's perspective. Add every remaining panel and button before freezing the bit assignments. A bit identifies a logical input and never specifies a wire or GPIO.

| Panel | Proposed bit | Mask | Mat contact pair | Board input or row / column | Rest / pressed reading |
| --- | ---: | --- | --- | --- | --- |
| Up | 0 | `0x0001` | Pending | Pending | Pending |
| Right | 1 | `0x0002` | Pending | Pending | Pending |
| Down | 2 | `0x0004` | Pending | Pending | Pending |
| Left | 3 | `0x0008` | Pending | Pending | Pending |

For this layout, holding Up and Down should produce `0x0005`. Releasing Up should leave `0x0004`. Use that sequence to check the wiring, firmware and page together. If two directions are swapped, check the connector view and the board map before changing the protocol.

## Final pinout checklist

- [ ] Identify the mat and board revisions and attach a numbered connector photo or drawing.
- [ ] Account for every contact, power rail, return and fitted accessory. Check supply polarity and GPIO voltage limits.
- [ ] Record each input's measured response and verify the firmware reports the matching bit.
- [ ] Test startup with buttons held, simultaneous steps and release order using the [acceptance checks](README.md#acceptance-checks).
- [ ] Record the tested firmware revision, hardware revision and test date, then mark this pinout verified for that combination.
