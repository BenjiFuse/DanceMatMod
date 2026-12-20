# DanceMatMod hardware and pinout

The retrofit uses the original Raspberry Pi Pico W (RP2040), the original mat PCB with U1 removed, and the retained U2 display controller. The builder reported that the U2 display worked after moving its data jumper to **U2 pin 6** and that all buttons and LEDs passed the retest. The MAX98357A wiring below is the USB audio bring-up configuration. The speaker limits and battery power path still need release verification.

Pico pin numbers are **physical header positions**, viewed from above with the Pico USB connector at the top. `GPn` denotes the firmware GPIO number. U1 numbers refer to the footprint on the original PCB. [Raspberry Pi Pico W datasheet and header drawing](https://pip-assets.raspberrypi.com/categories/686-raspberry-pi-pico-w/documents/RP-008312-DS-3-pico-w-datasheet.pdf#page=8)

## Input map

The bench sketch uses independent active-high inputs with internal pull-downs. An open contact reads low, and a press connects the input to the board's 3.3 V switch rail. The [BLE state mask](README.md#proposed-bluetooth-interface) uses the bits below. The physical grid labels are the working row-major map from the player's view. Verify each pad-to-indicator pairing before freezing the layout.

| Mat PCB signal | Player position or function | Former U1 pin | Pico GPIO | Pico pin | BLE bit |
| --- | --- | ---: | --- | ---: | ---: |
| B1 | Top left | 11 | GP0 | 1 | 0 |
| B2 | Top center | 7 | GP1 | 2 | 1 |
| B3 | Top right | 19 | GP2 | 4 | 2 |
| B4 | Middle left | 4 | GP3 | 5 | 3 |
| B5 | Middle center | 6 | GP4 | 6 | 4 |
| B6 | Middle right | 17 | GP5 | 7 | 5 |
| B7 | Bottom left | 3 | GP6 | 9 | 6 |
| B8 | Bottom center | 5 | GP7 | 10 | 7 |
| B9 | Bottom right | 16 | GP8 | 11 | 8 |
| Start | Start | 12 | GP9 | 12 | 9 |
| VOL− | Volume down | 14 | GP10 | 14 | 10 |
| VOL+ | Volume up | 24 | GP11 | 15 | 11 |
| PowerButton | Power button input | 18 | GP12 | 16 | 12 |

Leave the membrane on the original PCB for the retrofit. For repairs, the teardown photo was read from left to right in the component-side view with the membrane contacts along the bottom. The recorded order was `VOL+ · B3 · B6 · B9 · B2 · B5 · B8 · B7 · B4 · B1 · START · VOL− · VCC`. Treat this as a photo reference and check continuity to the labeled U1 footprint connections before using it. PowerButton is a separate PCB signal.

## Charlieplexed LEDs

| Mat PCB signal | Former U1 pin | Pico GPIO | Pico pin |
| --- | ---: | --- | ---: |
| LED1 | 1 | GP13 | 17 |
| LED2 | 2 | GP14 | 19 |
| LED3 | 10 | GP15 | 20 |
| LED4 | 15 | GP16 | 21 |

Drive the selected anode high and cathode low, with both other lines high impedance and pulls off. Put all four lines in high impedance before switching pairs. Confirm existing current limiting and installed resistor values. The bench plan called for 220 Ω in series with each LED line where current limiting was absent.

| Indicator position | Anode / high | Cathode / low |
| --- | --- | --- |
| Top left | LED1 / GP13 | LED4 / GP16 |
| Top center | LED1 / GP13 | LED3 / GP15 |
| Top right | LED1 / GP13 | LED2 / GP14 |
| Middle left | LED2 / GP14 | LED4 / GP16 |
| Middle center | LED2 / GP14 | LED3 / GP15 |
| Middle right | LED2 / GP14 | LED1 / GP13 |
| Bottom left | LED3 / GP15 | LED4 / GP16 |
| Bottom center | LED3 / GP15 | LED2 / GP14 |
| Bottom right | LED3 / GP15 | LED1 / GP13 |

## U2 mode and score display

| U2 point | Original PCB net | Pico connection |
| --- | --- | --- |
| Pin 6 | Display data, traced to former U1 pin 13 | GP17, physical pin 22 |
| Pin 4 | PCB BAT+, powered at 3.3 V in the retrofit | 3V3(OUT), pin 36, through the PCB rail |
| Pin 11 | PCB BAT− | GND, pin 38, through the PCB return |
| Pin 7 | Function unverified | Leave the Pico jumper off this pin |

U2 uses a one-wire, idle-high signal. Send a roughly 2,010 µs low sync pulse, followed by 16 bits MSB first. Each bit begins with about 314 µs high. The following low period is about 314 µs for 0 or 942 µs for 1. Return the line high after the frame. The high byte is the mode and the low byte is the score. The observed frame `0x0102` gave mode 1 and score 2. Check `0x0A` and `0x10` in the score byte to resolve binary versus packed BCD before supporting higher scores.

## USB bench power

| Source or net | Pico connection | Other endpoint |
| --- | --- | --- |
| USB data and 5 V | Pico micro-USB connector | Host USB for power, serial diagnostics, and BOOTSEL |
| Regulated PCB supply | 3V3(OUT), pin 36 | PCB-side BAT+ and former U1 pin 22 |
| PCB return | GND, pin 38 | PCB BAT− and former U1 pin 20 |
| Amplifier supply | VBUS, pin 40 | MAX98357A VIN during USB-powered testing |
| Amplifier return | GND, pin 23 | MAX98357A GND |

Remove the AA cells for the USB bench setup. The PCB BAT+ pad carries the Pico's regulated 3.3 V in this setup. Keep the raw battery positive separate from this pad and the Pico 3V3 output. Disconnect power before changing jumpers. Physical pins 18 and 23 are ground. [Pico W power supply guidance](https://pip-assets.raspberrypi.com/categories/686-raspberry-pi-pico-w/documents/RP-008312-DS-3-pico-w-datasheet.pdf#page=15)

## MAX98357A and speaker

| Breakout connection | Destination | Pico pin |
| --- | --- | ---: |
| BCLK | GP18 | 24 |
| LRC / LRCLK | GP19 | 25 |
| DIN | GP20, I²S data out | 26 |
| VIN | VBUS for USB bench power | 40 |
| GND | Common ground | 23 |
| GAIN | Breakout's default gain configuration | — |
| SD / EN | Breakout's default enable configuration. Verify that this module enables with the pin open. | — |
| SPK+ | One lead of the removed or electrically isolated original speaker | — |
| SPK− | Other lead of that speaker | — |

Disconnect both speaker leads from the original PCB before moving them to the amplifier. Both amplifier outputs are driven. Keep both speaker terminals isolated from ground and the original speaker pads. Check the speaker rating and set a verified volume cap before prolonged playback. The Arduino-Pico I²S driver puts LRCLK on GP19 when BCLK is GP18 in its default clock order. [MAX98357A datasheet](https://www.analog.com/media/en/technical-documentation/data-sheets/max98357a-max98357b.pdf) · [Arduino-Pico I²S documentation](https://arduino-pico.readthedocs.io/en/latest/i2s.html)

## Unused connections

| Connection | Physical reference | Disposition |
| --- | --- | --- |
| PCB Pad 1 and Pad 2 | Former U1 pins 9 and 8, respectively | No Pico jumper |
| Original SPK top and bottom | Former U1 pins 21 and 23, respectively | No Pico jumper. The speaker connects only to the amplifier. |
| Spare Pico GPIO | GP21 / pin 27, GP22 / pin 29, GP26 / pin 31, GP27 / pin 32, GP28 / pin 34 | Unassigned. Song storage uses onboard flash. |
| Debug and control | Separate SWCLK, GND, SWDIO pads. RUN pin 30 and 3V3_EN pin 37. | No retrofit jumpers |
| Analog reference and return | ADC_VREF pin 35 and AGND pin 33 | No retrofit jumpers |
| Additional ground pins | 3, 8, 13, 18, 28 | No dedicated jumper in this wiring |
| Bluetooth | Pico W onboard radio | No external wiring |

## Battery operation and release checks

The stock mat uses three AA cells. The candidate battery input is Pico `VSYS` (pin 39) through an isolated supply path, with battery negative on common ground. Keep the PCB on regulated 3.3 V. USB VBUS powers the amplifier only during the USB test. The battery-mode amplifier supply, current budget, and USB coexistence still need to be designed and tested together. Use the Pico W datasheet's dual-source circuit as the reference for preventing backfeed. [Pico W dual-source power circuit](https://pip-assets.raspberrypi.com/categories/686-raspberry-pi-pico-w/documents/RP-008312-DS-3-pico-w-datasheet.pdf#page=16)

- [x] U2 display test passed after correcting the data jumper to pin 6.
- [x] LEDs and buttons passed the reported Pico retest.
- [ ] Record the Pico and mat PCB revisions and add a labeled as-built photo. Verify each B1–B9 position against its LED and BLE bit.
- [ ] Confirm LED current limits, the score format, amplifier enable and gain, and the speaker's allowable output.
- [ ] Qualify the battery and amplifier supply under peak load with LEDs, audio, and BLE active. Check startup, shutdown behavior, and USB coexistence.
