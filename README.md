# DanceMatMod

[Open DanceMat Studio](https://benjifuse.github.io/DanceMatMod/) · [Quick-start guide (PDF)](docs/DanceMat-Quick-Start.pdf)

DanceMatMod is a standalone dance game for a Raspberry Pi Pico retrofit. The original nine pressure pads, four control buttons, indicator LEDs, mode and score displays, and speaker stay in use. DanceMat Studio builds and transfers song challenges over USB on the original Pico. The Pico W also supports Bluetooth.

[Hardware pinout and bench notes](hardware.md)

## Controls

- **Power** starts or shuts down the game. Both transitions play a short, original MIDI-note jingle and cycle the display for 1.5 seconds. A full start always opens the main menu at mode 1. The Pico uses software standby so the existing button can wake it while power is available.
- **Middle-left and middle-right** cycle choices and wrap at either end. The left digit shows the selected mode. The main menu blinks `01` when a mode has a numbered first choice. In a mode, the right digits show the current track, difficulty, instrument, score, or Bluetooth status.
- **Tap Start** to enter a mode or confirm a submenu choice. **Hold Start for one second** to return to the main menu from a submenu, game, or song transfer.
- **VOL− and VOL+** adjust the PCM amplitude in steps of 1,500 from 1,500 through 12,000 while the game is on. The mat starts at 3,000. Confirm the speaker limit before exercising the maximum repeatedly.
- The mat speaks the mode name, track number, difficulty, or instrument as you browse. A new selection interrupts the previous announcement.

## Game modes

| Left digit | Mode | Submenu and play |
| --- | --- | --- |
| 1 | Song Challenges | Select a numbered song in the right digits. Tap Start to play its MIDI-derived audio and run its dance track. The right digits show the score. After the end, the score flashes three times, with 0.5 s on and 0.5 s off, then the track submenu returns. |
| 2 | Simon Says | Choose difficulty 01, 02, or 03. Watch the sequence of lit pads and tones, then repeat it. A correct round adds one pad. A wrong pad or missed deadline ends the round. The right digits count completed rounds. |
| 3 | Freeplay | Choose one of four instrument presets, then tap Start. Each pad plays its own note and lights its indicator while held. Pitches rise left to right and bottom to top. |
| 4 | Song transfer | A Pico W advertises for Bluetooth in this mode, and either board can connect by USB. Once connected, the right digits show 00 at idle and upload progress from 00 to 99. |

### Song challenge scoring

Each dance cue specifies a time in milliseconds from song start and one or two pads. A fresh press at or after the cue time and within 1,000 ms counts toward that cue. For a two-pad cue, both pads must be pressed in the same window in either order. A completed cue earns one point. When windows overlap, a pad press goes to the earliest eligible cue that still needs that pad. Already-held pads require a fresh press. The LEDs show the outstanding pads for the earliest eligible cue. The display tops out at 99.

### Simon timings

| Difficulty | Pad lit per demonstration | Time to reproduce each pad |
| --- | ---: | ---: |
| 01 Easy | 650 ms | 2,500 ms |
| 02 Medium | 450 ms | 1,700 ms |
| 03 Hard | 280 ms | 1,000 ms |

### Freeplay notes and instruments

| Player view | Left | Center | Right |
| --- | --- | --- | --- |
| Top | Ti (B4) | Do (C5) | Re (D5) |
| Middle | Fa (F4) | Sol (G4) | La (A4) |
| Bottom | Do (C4) | Re (D4) | Mi (E4) |

The instrument submenu shows 01 Piano (MIDI program 0), 02 Music Box (10), 03 Organ (19), and 04 Saw Lead (81). The Pico produces four lightweight synthesized voices for these groups. Instrument names describe MIDI program selections. The build uses waveform synthesis through the MAX98357A.

## DanceMat Studio

The page has a browser library on the left, a device library on the right, and a full-width sequencer beneath them. Choose **New blank track** to start a song with an empty piano roll and dance lane. Blank tracks can be saved in the browser library. Add at least one note before uploading to the mat.

The browser starts with short arrangements of *Let It Go*, *Do You Want to Build a Snowman?*, and *Show Yourself* when you have no saved library. Each has a one-pad dance chart that steps out from the center and back. The Snowman arrangement appears as *Build a Snowman* to fit the mat’s title limit. To add the arrangements to a saved library, open the [starter library JSON](web/starter-library.json) with **Load library**.

The piano roll supports chords and overlapping parts. Move a note in time and pitch by dragging it, or drag its right edge to resize it. The dance lane shows the active pads of each step as a 3 × 3 grid. Drag a grid to move the whole step, then use the selected step’s pad buttons to change its one or two active pads. Double-click empty space to add an event and use the Snap control to align edits.

Use the zoom buttons or Ctrl+wheel to zoom in time. Pan with the range slider, by dragging empty space, or with Shift+wheel. Scroll over the piano roll or use the pitch arrows to reach higher or lower notes. Click the time ruler to set the preview start. Selected events can also be edited through their property fields or moved with the arrow keys.

A **program** is a General MIDI instrument preset. Select a note and change its **Instrument (program)**, MIDI channel, or velocity. Programs are stored as numbers 0–127. For example, 0 is Acoustic Grand Piano and 40 is Violin. Auto assigns available channels for MIDI export. Channel 10 selects percussion in Studio, on the mat, and in MIDI export. [MIDI Association General MIDI reference](https://midi.org/general-midi-level-1)

Export the notes as a MIDI file, or save the browser library as JSON to preserve both tracks and their edits. Loading a JSON library merges its songs and skips exact copies.

Select a song and use **Move up**, **Move down**, or **Remove** in its library. Browser changes are saved locally. Device changes require updated firmware and apply to the Pico’s Mode 1 track numbers. Removing a song affects only the library you selected. An empty device library leaves the track field blank in Mode 1.

Serve [the web folder](web) from the repo root. Open [the local studio](http://localhost:8000/) in desktop Chrome or Edge.

```powershell
python -m http.server 8000 --bind localhost --directory web
```

- **USB.** Use a data cable and close Arduino Serial Monitor or any other application holding the Pico’s COM port. Leave the mat in standby, at the main menu, or in mode **4**. Click **Connect USB** and choose the Pico’s serial port. Entering a game ends the USB session and cancels any uncommitted upload. [Chrome Web Serial guide](https://developer.chrome.com/docs/capabilities/serial)
- **Bluetooth.** On a Pico W, select mode **4**, tap Start, click **Connect Bluetooth**, and choose **Mat**. [Chrome Web Bluetooth guide](https://developer.chrome.com/docs/capabilities/bluetooth)

Select a song and use **Upload** or **Download**. Upload appends a new numbered slot on the device. Download copies a song and its dance cues to the browser library. **Try demo mat** exercises the workflow within the browser tab.

The editor imports Standard MIDI Files of format 0 or 1 with tick-based timing. It converts tempo-aware note timings to milliseconds and retains pitch, duration, velocity, channel, and the program active at each note-on. Export writes a normalized type-0 file and allocates separate channels when overlapping programs or repeated pitches need independent voices. MIDI controllers, pitch bend, and system messages are outside the editable note model.

Studio and the mat use the same 24 kHz synthesized patches for all 128 programs, a shared percussion bank, and the same 12-voice limit. Velocity controls each note's level. If more than 12 notes overlap, the new note replaces the voice with the least time left. The patches approximate General MIDI instrument families. The MIDI exporter can send the same arrangement to a General MIDI synthesizer.

USB and Bluetooth transfers carry note timing, duration, pitch, program, velocity, channel, and dance cues. Studio can download songs from earlier firmware and prompts for the MIDI parity firmware before uploading. Updated firmware plays existing `DM01` songs with velocity 85 and automatic channel selection. Upload accepts up to 8 KiB per compiled song, 19 UTF-8 bytes for the title, and 99 tracks. The device starts with *Glacier Steps*, which you can move or remove like other tracks.

For songs over 8 KiB, **Upload** opens a confirmation showing the percentage of original duration lost, the shortened duration, and the number of affected notes and dance steps. **Crop and upload** sends a copy of the longest playable beginning that fits. Notes starting together stay together, sustained notes crossing the cut are shortened, and retained dance steps keep their full one-second response window.

## Build the firmware

The sketch lives at [firmware/DanceMatMod/DanceMatMod.ino](firmware/DanceMatMod/DanceMatMod.ino). Build for the original RP2040-based **Raspberry Pi Pico W** target with Arduino-Pico **6.5.0**. This UF2 also runs on the original Pico with USB song transfer. Set **IP/BT Stack** to **IPv4 + Bluetooth** and **Flash Size** to **2MB (Sketch: 1MB, FS: 1MB)**. Keep that flash split for subsequent builds to preserve the song area. First boot initializes LittleFS on an erased partition. If existing storage fails to mount, the mat keeps the built-in song available and disables uploads. Use USB BOOTSEL to install the compiled UF2 when there is no Arduino upload port.

```powershell
arduino-cli compile --fqbn 'rp2040:rp2040:rpipicow:ipbtstack=ipv4btcble,flash=2097152_1048576' firmware/DanceMatMod
```

The sketch scans inputs with 20 ms debounce, refreshes the Charlieplexed LEDs, and clocks U2 frames with PIO. I²S drives the MAX98357A at 24 kHz. The song scheduler starts audio notes and dance cues against the same elapsed clock. Verify audio and cue latency on the mat before release. [Arduino-Pico BLE](https://arduino-pico.readthedocs.io/en/latest/ble.html) · [Arduino-Pico I²S](https://arduino-pico.readthedocs.io/en/latest/i2s.html)

The shared sound bank is generated with `python tools/generate-soundbank.py`. Commit the generated firmware header and browser assets together when changing the patches.

## Bluetooth interface

The Pico advertises the mat service in mode 4. DanceMat Studio connects as a GATT central with a device chooser. Leaving mode 4 stops advertising, closes the link, and clears any unfinished upload. Song writes have no pairing requirement in this prototype. Enter mode 4 when you want to make the library available to nearby clients.

The radio starts in the background while the mat boots. If the radio is absent or fails to start, mode 4 shows a steady `98` in the right digits until a USB connection is made. For bench diagnostics, disconnect Studio and send `?` over Pico USB serial at 115200 baud to read the controller, advertising, and connection states.

| GATT object | UUID | Behavior |
| --- | --- | --- |
| Mat service | `e2aa0b06-024e-4958-a337-ed4fe7dbfe63` | Advertised in mode 4 |
| Input state | `ad55f6d9-97ba-4f23-9f9b-8a15061c1f1f` | Read and notify |
| Transfer command | `c81ea49c-227d-460e-8cc9-2339431d8295` | Write with response |
| Transfer reply | `debf0f94-aa87-4134-be75-382391d32cd6` | Read |

The input characteristic remains a four-byte snapshot: version `01`, an 8-bit sequence number, and a little-endian 16-bit pressed mask. The [input map](hardware.md#input-map) assigns bits 0–12. The sequence increments on each debounced change and wraps after 255. A read returns the current mask. `01 2A 05 00` represents B1 and B3 held together.

Transfer commands are at most 20 bytes, starting with an 8-bit request token and an opcode. Replies echo the token and return a status of 0 for success, 1 for an invalid request or invalid song, or 2 for unavailable storage. The browser sends one command at a time and waits for the matching reply. Integers wider than a byte are little-endian.

| Op | Command payload | Reply payload on success |
| ---: | --- | --- |
| 1 | None | Protocol version, slot count, capability flags. Bit 0 is writable storage, bit 1 is move/remove support. |
| 2 | Slot, 16-bit offset | 16-bit file length and up to 16 bytes |
| 3 | 16-bit upload length | None. Starts staging. |
| 4 | 16-bit offset, up to 16 data bytes | None. Chunks must arrive in order. |
| 5 | None | Newly assigned slot after validation and publication |
| 6 | None | None. Clears staging. |
| 8 | Source slot, destination slot | None. Intervening songs shift to fill the new order. |
| 9 | Slot | None. Subsequent songs move up one slot. |

A compiled song starts with `DM02`, a zero-padded 20-byte title field, and 16-bit note and cue counts. Each note contains a 32-bit start time in milliseconds, a 16-bit duration in milliseconds, a MIDI pitch byte, a program byte, a velocity byte (1–127), and a channel byte (0–15 or 255 for Auto). Each cue contains a 32-bit start time and a 16-bit pad mask using B1–B9 bits. Records are sorted by time and cue times are unique. Transfer protocol 2 identifies compatible firmware. The older `DM01` notes end at the program byte. Uploads stage in RAM. The mat writes each validated upload to LittleFS before publishing an updated song order by renaming the catalog. The catalog first adopts existing numbered files in their current order. Removal updates the catalog before reclaiming the song file.

## USB serial interface

Studio uses the Pico’s USB serial port at 115200 baud, 8 data bits, no parity, and one stop bit. Requests start with `A5` and replies start with `5A`. The next byte is the payload length (2–20), followed by the same token, opcode or status, and data used for Bluetooth. Command 1 opens the USB transfer session and command 7 closes it. Status 3 means the mat is busy playing, and status 4 means a Bluetooth session already owns the library. When the mat leaves an idle screen, it ends the USB session and sends an unsolicited status 3 with token 0. Closing the USB port or unplugging it clears any uncommitted upload.

## Bench verification before release

- Check power-on and shutdown animations and both jingles. Confirm U2 binary versus BCD for scores above 9 and that score byte `0xFF` blanks only the right field. The current implementation uses binary values and the prototype `0xF000` standby frame.
- Confirm all nine pad/LED pairs and MIDI notes. Run Song Challenges through one-pad, two-pad and overlapping cues, then exercise Simon at each difficulty.
- Confirm the volume ceiling and speaker rating. Exercise Bluetooth advertising, reconnect, upload, and download with the physical mat. Disconnect during an upload and check that the prior library survives, then verify playback after a power cycle.
- On the original Pico, exercise USB library discovery, download, upload, and reconnect. Close the port during an upload and check that the incomplete song is absent.
- Measure pad, LED, display, and audio timing on the assembled mat. Qualify the battery supply and standby current.
