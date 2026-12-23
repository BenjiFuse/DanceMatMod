#include <Arduino.h>
#include <I2S.h>
#include <hardware/clocks.h>
#include <hardware/gpio.h>
#include <hardware/pio.h>
#include <hardware/timer.h>
#include "Game.h"
#include "Library.h"
#include "Speech.h"
#include "Synth.h"

namespace {
constexpr uint8_t DisplayPin = 17, BclkPin = 18, DataPin = 20;
constexpr uint8_t ButtonCount = 13;
constexpr uint8_t LedPins[] = {13, 14, 15, 16};
constexpr uint8_t Anode[] = {0, 0, 0, 1, 1, 1, 2, 2, 2};
constexpr uint8_t Cathode[] = {3, 2, 1, 3, 2, 0, 3, 1, 0};

class Display {
public:
    void begin() {
        // One OUT per 10 µs. Autopull leaves the line high between frames.
        const uint16_t instruction = pio_encode_out(pio_pins, 1);
        const pio_program program{&instruction, 1, -1};
        for (PIO candidate : {pio0, pio1}) {
            if (!pio_can_add_program(candidate, &program)) continue;
            sm = pio_claim_unused_sm(candidate, false);
            if (sm < 0) continue;
            pio = candidate;
            const uint offset = pio_add_program(pio, &program);
            pio_gpio_init(pio, DisplayPin);
            auto config = pio_get_default_sm_config();
            sm_config_set_wrap(&config, offset, offset);
            sm_config_set_out_pins(&config, DisplayPin, 1);
            sm_config_set_out_shift(&config, true, true, 32);
            sm_config_set_fifo_join(&config, PIO_FIFO_JOIN_TX);
            sm_config_set_clkdiv(&config, float(clock_get_hz(clk_sys)) / 100000);
            pio_sm_init(pio, sm, offset, &config);
            pio_sm_set_pins_with_mask(pio, sm, 1u << DisplayPin, 1u << DisplayPin);
            pio_sm_set_consecutive_pindirs(pio, sm, DisplayPin, 1, true);
            pio_sm_set_enabled(pio, sm, true);
            break;
        }
    }

    void update(const dance::Output& output, uint32_t now) {
        if (!pio) return;
        // FF for right-field blank and F000 for standby are pending U2 bench checks.
        const uint8_t digits = output.digits < 0 ? 0xff : output.digits;
        const uint16_t value = output.dark ? 0xf000 : uint16_t(output.mode << 8) | digits;
        if (word == count && (value != last || !hasFrame) && int32_t(now - due) >= 0) {
            memset(words, 0, sizeof words);
            count = 0;
            word = 0;
            samples = 0;
            span(false, 201);
            for (int bit = 15; bit >= 0; --bit) {
                span(true, 31);
                span(false, value & (1u << bit) ? 94 : 31);
            }
            span(true, 32 - samples % 32);
            count = samples / 32;
            last = value;
            hasFrame = true;
            due = now + 25;
        }
        while (word < count && !pio_sm_is_tx_fifo_full(pio, sm)) pio_sm_put(pio, sm, words[word++]);
    }

private:
    void span(bool high, size_t length) {
        for (size_t i = 0; i < length; ++i, ++samples) {
            if (high) words[samples / 32] |= 1u << (samples % 32);
        }
    }

    PIO pio = nullptr;
    int sm = -1;
    uint32_t words[72] = {};
    size_t samples = 0, word = 0, count = 0;
    uint32_t due = 0;
    uint16_t last = 0;
    bool hasFrame = false;
};

class Audio {
public:
    void begin() {
        bus.setBCLK(BclkPin);
        bus.setDATA(DataPin);
        bus.setBitsPerSample(16);
        bus.setBuffers(4, 48);
        bus.begin(soundbank::SampleRate);
    }

    void note(uint8_t pitch, uint8_t program, uint16_t duration, uint8_t velocity, uint8_t channel) {
        synth.note(pitch, program, duration, velocity, channel);
    }

    void pad(uint8_t index, uint8_t program, bool pressed) {
        synth.pad(index, dance::Pitch[index], program, pressed);
    }

    void announce(dance::Prompt prompt, uint8_t track) { speech.play(prompt, track); }

    void mute() {
        synth.mute();
        speech.stop();
    }

    void tick(int amplitude) {
        const int samples = min(32, bus.availableForWrite() / 4);
        for (int i = 0; i < samples; ++i) {
            const int16_t sample = speech.active() ? speech.sample(amplitude) : synth.sample(amplitude);
            bus.write16(sample, sample);
        }
    }

private:
    I2S bus{OUTPUT};
    sound::Synth synth;
    sound::Speech speech;
};

class Board : public dance::Hardware {
public:
    Board() : link(library) {}
    void note(uint8_t pitch, uint8_t program, uint16_t duration, uint8_t velocity, uint8_t channel) override {
        audio.note(pitch, program, duration, velocity, channel);
    }
    void pad(uint8_t index, uint8_t program, bool down) override { audio.pad(index, program, down); }
    void announce(dance::Prompt prompt, uint8_t track) override { audio.announce(prompt, track); }
    void mute() override { audio.mute(); }
    uint8_t songs() const override { return library.count; }
    bool load(uint8_t slot, song::View& view) override {
        return view.open(track, library.read(slot, 0, track, sizeof track));
    }
    void bluetooth(bool enabled) override { link.setActive(enabled); }

    void beginButtons() {
        for (uint8_t pin = 0; pin < ButtonCount; ++pin) pinMode(pin, INPUT_PULLDOWN);
#if PICO_RP2350
        if (gateButtonInputs) setButtonInputsEnabled(false);
#endif
    }

    uint16_t scan(uint32_t now) {
#if PICO_RP2350
        if (gateButtonInputs) {
            setButtonInputsEnabled(true);
            busy_wait_us_32(1); // Let the input synchronizers see the enabled pads.
        }
#endif
        const uint32_t sampled = gpio_get_all();
#if PICO_RP2350
        if (gateButtonInputs) setButtonInputsEnabled(false);
#endif
        for (uint8_t i = 0; i < ButtonCount; ++i) {
            const uint16_t bit = 1u << i;
            const bool value = sampled & bit;
            if (value != bool(raw & bit)) {
                raw ^= bit;
                changed[i] = now;
            }
            if (value != bool(stable & bit) && now - changed[i] >= 20) stable ^= bit;
        }
        return stable;
    }

    void leds(uint16_t mask, uint32_t now) {
        if (!mask && !priorLeds) return;
        if (mask && now - lastLed < 1000) return;
        lastLed = now;
        priorLeds = mask;
        for (uint8_t pin : LedPins) pinMode(pin, INPUT);
        for (uint8_t i = 0; i < 9 && mask; ++i) {
            led = (led + 1) % 9;
            if (!(mask & (1u << led))) continue;
            pinMode(LedPins[Cathode[led]], OUTPUT);
            digitalWrite(LedPins[Cathode[led]], LOW);
            pinMode(LedPins[Anode[led]], OUTPUT);
            digitalWrite(LedPins[Anode[led]], HIGH);
            break;
        }
    }

    Library library;
    Link link;
    Audio audio;
    Display display;

private:
#if PICO_RP2350
    // RP2350-E9: A2 pads can read high after release if their input buffers stay enabled.
    const bool gateButtonInputs = rp2350_chip_version() == 2;

    static void setButtonInputsEnabled(bool enabled) {
        for (uint8_t pin = 0; pin < ButtonCount; ++pin) gpio_set_input_enabled(pin, enabled);
    }
#endif
    uint8_t track[song::Limit] = {};
    uint32_t changed[ButtonCount] = {}, lastLed = 0;
    uint16_t stable = 0, raw = 0, priorLeds = 0;
    uint8_t led = 0;
};

Board board;
dance::Game game{board};
uint32_t lastScan = 0;
}

void setup() {
    Serial.begin(115200);
    board.link.begin();
    board.beginButtons();
    for (uint8_t pin : LedPins) pinMode(pin, INPUT);
    board.display.begin();
    board.library.begin();
    board.audio.begin();
}

void loop() {
    const uint32_t now = millis();
    if (now != lastScan) {
        lastScan = now;
        const uint16_t buttons = board.scan(now);
        game.update(now, buttons, board.link.isConnected(), board.link.progress(), board.link.startupFailed(now));
        board.link.tick(buttons);
        board.link.tickUsb(now, game.usbIdle());
    }
    const auto output = game.frame(now);
    board.leds(output.leds, micros());
    board.display.update(output, now);
    board.audio.tick(game.volume);
}
