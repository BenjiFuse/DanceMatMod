#pragma once

#include <stdint.h>
#include "SoundBank.h"

namespace sound {

constexpr int VoiceCount = 12;
constexpr uint32_t Held = UINT32_MAX;
constexpr int SamplesPerMs = soundbank::SampleRate / 1000;

constexpr uint16_t read16(const uint8_t* p) {
    return uint16_t(p[0]) | (uint16_t(p[1]) << 8);
}
constexpr uint32_t read32(const uint8_t* p) {
    return uint32_t(read16(p)) | (uint32_t(read16(p + 2)) << 16);
}

class Synth {
public:
    constexpr void note(uint8_t pitch, uint8_t program, uint16_t duration, uint8_t velocity, uint8_t channel) {
        auto* chosen = &voices[0];
        for (auto& voice : voices) {
            if (voice.remaining < chosen->remaining) chosen = &voice;
        }
        *chosen = start(pitch, program, uint32_t(duration) * SamplesPerMs, velocity, channel);
    }

    void pad(uint8_t index, uint8_t pitch, uint8_t program, bool down) {
        auto& voice = voices[index];
        if (down) voice = start(pitch, program, Held, 85, 255);
        else if (voice.remaining == Held) voice.remaining = 360;
    }

    void mute() {
        for (auto& voice : voices) voice.remaining = 0;
    }

    constexpr int16_t sample(int amplitude) {
        int sum = 0, count = 0;
        for (auto& voice : voices) {
            if (!voice.remaining) continue;
            int raw = 0, envelope = 255;
            if (voice.drum) {
                raw = soundbank::Data[voice.drum + voice.age / 3] - 128;
            } else {
                const uint32_t ms = voice.age / SamplesPerMs;
                const uint32_t frame = ms < soundbank::EnvelopeMs ? ms : soundbank::EnvelopeMs - 1;
                raw = soundbank::Data[voice.wave + (voice.phase >> 25)] - 128;
                envelope = soundbank::Data[voice.envelope + frame];
                voice.phase += voice.step;
            }
            if (voice.remaining < 360) {
                const int release = (int(voice.remaining) * 255) / 360;
                if (release < envelope) envelope = release;
            }
            sum += (raw * voice.velocity * envelope) >> 15;
            ++count;
            ++voice.age;
            if (voice.remaining != Held) --voice.remaining;
        }
        return count ? (sum * amplitude) / (128 * count) : 0;
    }

private:
    struct Voice {
        uint32_t phase = 0, step = 0, remaining = 0, age = 0;
        uint32_t wave = 0, envelope = 0, drum = 0;
        uint8_t velocity = 0;
    };

    static constexpr Voice start(uint8_t pitch, uint8_t program, uint32_t duration, uint8_t velocity, uint8_t channel) {
        Voice voice{};
        voice.remaining = duration;
        voice.velocity = velocity;
        if (channel == 9) {
            const uint8_t key = pitch >= 35 && pitch <= 81 ? pitch : 37;
            const auto* entry = soundbank::Data + soundbank::DrumIndexOffset + (key - 35) * 4;
            voice.drum = soundbank::DrumDataOffset + read16(entry);
            const uint32_t drumFrames = uint32_t(read16(entry + 2)) * 3;
            if (voice.remaining > drumFrames) voice.remaining = drumFrames;
        } else {
            voice.wave = program * soundbank::WaveSize;
            voice.envelope = soundbank::EnvelopeOffset + (program >> 3) * soundbank::EnvelopeMs;
            voice.step = read32(soundbank::Data + soundbank::PitchOffset + pitch * 4);
        }
        return voice;
    }

    Voice voices[VoiceCount] = {};
};

}
