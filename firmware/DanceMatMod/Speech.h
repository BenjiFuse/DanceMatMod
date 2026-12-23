#pragma once

#include "Game.h"
#include "VoiceBank.h"

namespace sound {

class Speech {
public:
    void play(dance::Prompt prompt, uint8_t track) {
        phrases[0] = prompt;
        length = 1;
        if (prompt == dance::Prompt::Track && track) {
            phrases[1] = digit(track / 10);
            phrases[2] = digit(track % 10);
            length = 3;
        }
        phrase = 0;
        frame = 0;
    }

    void stop() { phrase = length; }
    bool active() const { return phrase < length; }

    int16_t sample(int volume) {
        const auto& clip = voicebank::Clips[uint8_t(phrases[phrase])];
        const int pcm = voicebank::Data[clip.offset + frame / 2];
        if (++frame == clip.length * 2) {
            frame = 0;
            ++phrase;
        }
        return int16_t(pcm * volume / 128);
    }

private:
    static_assert(sizeof voicebank::Clips / sizeof voicebank::Clips[0] == uint8_t(dance::Prompt::Count));

    static dance::Prompt digit(uint8_t value) {
        return static_cast<dance::Prompt>(uint8_t(dance::Prompt::Zero) + value);
    }

    dance::Prompt phrases[3] = {};
    uint32_t frame = 0;
    uint8_t phrase = 0, length = 0;
};

}
