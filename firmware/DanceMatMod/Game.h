#pragma once

#include "Song.h"

namespace dance {
constexpr uint16_t Left = 1u << 3;
constexpr uint16_t Right = 1u << 5;
constexpr uint16_t Start = 1u << 9;
constexpr uint16_t VolumeDown = 1u << 10;
constexpr uint16_t VolumeUp = 1u << 11;
constexpr uint16_t Power = 1u << 12;
constexpr uint8_t Pitch[] = {71, 72, 74, 65, 67, 69, 60, 62, 64};
constexpr uint8_t Programs[] = {0, 10, 19, 81};

enum class Prompt : uint8_t {
    SongChallenges, SimonSays, Freeplay, SongTransfer,
    Easy, Medium, Hard, Piano, MusicBox, Organ, SawLead, Track, NoSongs,
    Zero, One, Two, Three, Four, Five, Six, Seven, Eight, Nine, Count
};

struct Output {
    uint8_t mode = 1;
    int16_t digits = 0;
    uint16_t leds = 0;
    bool dark = true;
};

struct Hardware {
    virtual void note(uint8_t pitch, uint8_t program, uint16_t duration,
        uint8_t velocity = song::DefaultVelocity, uint8_t channel = song::AutoChannel) = 0;
    virtual void pad(uint8_t index, uint8_t program, bool down) = 0;
    virtual void announce(Prompt prompt, uint8_t track = 0) = 0;
    virtual void mute() = 0;
    virtual uint8_t songs() const = 0;
    virtual bool load(uint8_t slot, song::View& view) = 0;
    virtual void bluetooth(bool enabled) = 0;
};

class Game {
public:
    explicit Game(Hardware& hardware) : io(hardware) {}

    void update(uint32_t now, uint16_t held, bool connected, uint8_t progress, bool radioFailed) {
        const uint16_t down = held & ~lastHeld;
        const uint16_t up = lastHeld & ~held;
        lastHeld = held;
        if (down & Power) {
            const bool turningOn = state == State::Off || state == State::Shutdown;
            leave();
            state = turningOn ? State::Boot : State::Shutdown;
            started = now;
            nextNote = 0;
            if (turningOn) mode = 1;
            return;
        }
        if (state != State::Off) {
            if ((down & VolumeDown) && volume > VolumeStep) volume -= VolumeStep;
            if ((down & VolumeUp) && volume < MaxVolume) volume += VolumeStep;
        }
        if (down & Start) {
            startAt = now;
            startPending = state != State::Off && state != State::Boot && state != State::Shutdown;
            startConfirmsSelection = state == State::Menu || state == State::Select;
        }
        if (startPending && ((held | up) & Start) && now - startAt >= StartHoldMs) {
            goMenu(now);
            return;
        }
        const bool confirm = (up & Start) && startPending && startConfirmsSelection;
        if (up & Start) startPending = false;
        const int step = bool(down & Right) - bool(down & Left);

        switch (state) {
        case State::Off:
            break;
        case State::Boot:
        case State::Shutdown:
            powerAnimation(now);
            break;
        case State::Menu: {
            const auto next = cycle(mode, step, 4);
            if (mode != next) {
                mode = next;
                announceMode();
            }
            if (confirm) enter(now);
            break;
        }
        case State::Select: {
            const int choices = mode == 1 ? io.songs() : mode == 2 ? 3 : 4;
            const uint8_t next = !choices ? 0 : !selection ? 1 : cycle(selection, step, choices);
            if (selection != next) {
                selection = next;
                announceSelection();
            }
            if (confirm && selection) launch(now);
            break;
        }
        case State::Song:
            playSong(now, down & song::Pads);
            break;
        case State::Result:
            if (now - started >= (mode == 1 ? 3000u : 1000u)) {
                state = State::Select;
                announceSelection();
            }
            break;
        case State::Simon:
            playSimon(now, down & song::Pads);
            break;
        case State::Free:
            for (uint8_t i = 0; i < 9; ++i) {
                if ((down | up) & (1u << i)) io.pad(i, Programs[selection - 1], held & (1u << i));
            }
            break;
        case State::Bluetooth:
            linked = connected;
            percent = progress;
            bluetoothFailed = radioFailed;
            break;
        }
    }

    Output frame(uint32_t now) const {
        const uint32_t elapsed = now - started;
        switch (state) {
        case State::Off: return {mode, 0, 0, true};
        case State::Boot:
        case State::Shutdown: return {mode, int16_t(((elapsed / 125) % 10) * 11), 0, false};
        case State::Menu: {
            const bool hasFirstChoice = mode < 4 && (mode != 1 || io.songs());
            const bool showPreview = hasFirstChoice && elapsed % MenuCycleMs < MenuLitMs;
            return {mode, int16_t(showPreview ? 1 : -1), 0, false};
        }
        case State::Select: return {mode, int16_t(selection ? selection : -1), 0, false};
        case State::Free: return {mode, selection, uint16_t(lastHeld & song::Pads), false};
        case State::Song: return {mode, score, target, false};
        case State::Result:
            return {mode, int16_t(mode == 1 && (elapsed / 500) % 2 ? -1 : score), 0, false};
        case State::Simon:
            return {mode, score, uint16_t(simonPhase == SimonPhase::Show ? 1u << sequence[simonIndex] : 0), false};
        case State::Bluetooth:
            return {mode, int16_t(linked ? percent : bluetoothFailed ? 98 : ((elapsed / 125) % 10) * 11), 0, false};
        }
        return {};
    }

    bool usbIdle() const {
        return state == State::Off || state == State::Menu || state == State::Bluetooth;
    }

    static constexpr int VolumeStep = 1500;
    static constexpr int MaxVolume = VolumeStep * 8;
    int volume = VolumeStep * 2;

private:
    static constexpr uint32_t StartHoldMs = 1000;
    static constexpr uint32_t MenuCycleMs = 2000;
    static constexpr uint32_t MenuLitMs = 1600;
    enum class State { Off, Boot, Shutdown, Menu, Select, Song, Result, Simon, Free, Bluetooth };
    enum class SimonPhase { Show, Gap, Input, Next };
    Hardware& io;
    State state = State::Off;
    SimonPhase simonPhase = SimonPhase::Gap;
    uint16_t lastHeld = 0;
    uint32_t started = 0;
    uint32_t startAt = 0;
    bool startPending = false;
    bool startConfirmsSelection = false;
    bool linked = false;
    bool bluetoothFailed = false;
    uint8_t percent = 0;
    uint8_t mode = 1;
    uint8_t selection = 1;
    uint8_t score = 0;
    uint16_t target = 0;
    song::View track;
    uint16_t nextNote = 0;
    uint16_t firstCue = 0;
    uint16_t hits[(song::Limit - song::Header) / song::CueSize] = {};
    uint32_t songEnd = 0;
    uint8_t sequence[99] = {};
    uint8_t simonLength = 0;
    uint8_t simonIndex = 0;
    uint32_t randomState = 0x6c137fe1;

    static uint8_t cycle(int current, int step, int count) {
        return count ? uint8_t((current - 1 + step + count) % count + 1) : 1;
    }

    void leave() {
        if (state == State::Bluetooth) io.bluetooth(false);
        io.mute();
        startPending = false;
    }

    void goMenu(uint32_t now) {
        leave();
        started = now;
        state = State::Menu;
        announceMode();
    }

    void announceMode() {
        constexpr Prompt prompts[] = {Prompt::SongChallenges, Prompt::SimonSays,
                                      Prompt::Freeplay, Prompt::SongTransfer};
        io.announce(prompts[mode - 1]);
    }

    void announceSelection() {
        constexpr Prompt levels[] = {Prompt::Easy, Prompt::Medium, Prompt::Hard};
        constexpr Prompt instruments[] = {Prompt::Piano, Prompt::MusicBox, Prompt::Organ, Prompt::SawLead};
        if (mode == 1) io.announce(selection ? Prompt::Track : Prompt::NoSongs, selection);
        else if (mode == 2) io.announce(levels[selection - 1]);
        else io.announce(instruments[selection - 1]);
    }

    void enter(uint32_t now) {
        started = now;
        selection = mode == 1 && !io.songs() ? 0 : 1;
        if (mode == 4) {
            state = State::Bluetooth;
            linked = false;
            bluetoothFailed = false;
            percent = 0;
            io.bluetooth(true);
        } else {
            state = State::Select;
            announceSelection();
        }
    }

    void powerAnimation(uint32_t now) {
        constexpr uint8_t notes[] = {60, 64, 67, 72};
        const uint32_t elapsed = now - started;
        if (nextNote < 4 && elapsed >= uint32_t(nextNote) * 220) {
            io.note(notes[state == State::Boot ? nextNote : 3 - nextNote], 10, 195);
            ++nextNote;
        }
        if (elapsed < 1500) return;
        if (state == State::Boot) goMenu(now);
        else {
            io.mute();
            state = State::Off;
        }
    }

    void launch(uint32_t now) {
        score = 0;
        target = 0;
        started = now;
        if (mode == 1) {
            if (!io.load(selection, track)) return;
            io.mute();
            nextNote = 0;
            firstCue = 0;
            memset(hits, 0, sizeof hits);
            songEnd = 0;
            for (size_t i = 0; i < track.noteCount(); ++i) {
                const auto* note = track.note(i);
                const uint32_t end = song::u32(note) + song::u16(note + 4);
                if (end > songEnd) songEnd = end;
            }
            if (track.cueCount()) {
                const uint32_t end = song::u32(track.cue(track.cueCount() - 1)) + 1000;
                if (end > songEnd) songEnd = end;
            }
            state = State::Song;
        } else if (mode == 2) {
            io.mute();
            randomState ^= now;
            simonLength = 0;
            appendSimon(now);
            state = State::Simon;
        } else {
            io.mute();
            state = State::Free;
            for (uint8_t i = 0; i < 9; ++i) {
                io.pad(i, Programs[selection - 1], lastHeld & (1u << i));
            }
        }
    }

    void playSong(uint32_t now, uint16_t pressed) {
        const uint32_t elapsed = now - started;
        while (nextNote < track.noteCount()) {
            const auto* note = track.note(nextNote);
            const uint32_t at = song::u32(note);
            if (at > elapsed) break;
            const uint32_t end = at + song::u16(note + 4);
            if (end > elapsed) io.note(note[6], note[7], end - elapsed, track.velocity(note), track.channel(note));
            ++nextNote;
        }
        target = 0;
        while (firstCue < track.cueCount()) {
            const auto* cue = track.cue(firstCue);
            if (elapsed <= song::u32(cue) + 1000 && hits[firstCue] != song::u16(cue + 4)) break;
            ++firstCue;
        }
        for (size_t i = firstCue; i < track.cueCount(); ++i) {
            const auto* cue = track.cue(i);
            const uint32_t at = song::u32(cue);
            if (at > elapsed) break;
            const uint16_t needed = song::u16(cue + 4);
            if (elapsed - at > 1000 || hits[i] == needed) continue;
            const uint16_t matched = pressed & needed & ~hits[i];
            pressed &= ~matched;
            hits[i] |= matched;
            if (hits[i] == needed) {
                if (score < 99) ++score;
            } else if (!target) {
                target = needed & ~hits[i];
            }
        }
        if (elapsed >= songEnd) {
            io.mute();
            state = State::Result;
            started = now;
        }
    }

    void appendSimon(uint32_t now) {
        randomState = randomState * 1664525u + 1013904223u;
        sequence[simonLength++] = (randomState >> 16) % 9;
        simonIndex = 0;
        showSimon(now);
    }

    void showSimon(uint32_t now) {
        simonPhase = SimonPhase::Show;
        started = now;
        io.note(Pitch[sequence[simonIndex]], 0, showTime());
    }

    uint16_t showTime() const {
        constexpr uint16_t timing[] = {650, 450, 280};
        return timing[selection - 1];
    }

    void playSimon(uint32_t now, uint16_t pressed) {
        constexpr uint16_t limits[] = {2500, 1700, 1000};
        const uint32_t elapsed = now - started;
        switch (simonPhase) {
        case SimonPhase::Show:
            if (elapsed >= showTime()) {
                simonPhase = SimonPhase::Gap;
                started = now;
            }
            break;
        case SimonPhase::Gap:
            if (elapsed >= 250) {
                if (++simonIndex == simonLength) {
                    simonIndex = 0;
                    simonPhase = SimonPhase::Input;
                    started = now;
                } else {
                    showSimon(now);
                }
            }
            break;
        case SimonPhase::Input:
            if (elapsed > limits[selection - 1] || (pressed && pressed != (1u << sequence[simonIndex]))) {
                state = State::Result;
                started = now;
            } else if (pressed) {
                io.note(Pitch[sequence[simonIndex]], 0, 120);
                started = now;
                if (++simonIndex == simonLength) {
                    score = simonLength;
                    if (simonLength == sizeof sequence) {
                        state = State::Result;
                    } else {
                        simonPhase = SimonPhase::Next;
                    }
                }
            }
            break;
        case SimonPhase::Next:
            if (elapsed >= 650) appendSimon(now);
            break;
        }
    }
};
}
