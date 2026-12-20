#pragma once

#include <stddef.h>
#include <stdint.h>
#include <string.h>

namespace song {
constexpr size_t Header = 28;
constexpr size_t LegacyNoteSize = 8;
constexpr size_t MidiNoteSize = 10;
constexpr uint8_t DefaultVelocity = 85;
constexpr uint8_t AutoChannel = 0xff;
constexpr size_t CueSize = 6;
constexpr size_t Limit = 8192;
constexpr uint32_t MaxTime = 1800000;
constexpr uint16_t Pads = 0x1ff;

inline uint16_t u16(const uint8_t* p) {
    return uint16_t(p[0]) | (uint16_t(p[1]) << 8);
}
inline uint32_t u32(const uint8_t* p) {
    return uint32_t(u16(p)) | (uint32_t(u16(p + 2)) << 16);
}

class View {
public:
    bool open(const uint8_t* bytes, size_t length) {
        data = nullptr;
        if (length < Header || length > Limit || memcmp(bytes, "DM0", 3) ||
            (bytes[3] != '1' && bytes[3] != '2') ||
            bytes[4] == 0 || bytes[23] != 0) {
            return false;
        }
        const size_t notes = u16(bytes + 24);
        const size_t cues = u16(bytes + 26);
        const size_t stride = bytes[3] == '2' ? MidiNoteSize : LegacyNoteSize;
        if (!notes || Header + notes * stride + cues * CueSize != length) {
            return false;
        }
        uint32_t previous = 0;
        for (size_t i = 0; i < notes; ++i) {
            const auto* p = bytes + Header + i * stride;
            const uint32_t at = u32(p);
            const uint16_t lengthMs = u16(p + 4);
            if (at < previous || at > MaxTime || !lengthMs || p[6] > 127 || p[7] > 127) {
                return false;
            }
            if (stride == MidiNoteSize && (!p[8] || p[8] > 127 || (p[9] > 15 && p[9] != AutoChannel))) {
                return false;
            }
            previous = at;
        }
        previous = 0;
        for (size_t i = 0; i < cues; ++i) {
            const auto* p = bytes + Header + notes * stride + i * CueSize;
            const uint32_t at = u32(p);
            const uint16_t mask = u16(p + 4);
            const uint16_t remaining = mask & (mask - 1);
            if ((i && at <= previous) || at > MaxTime || !mask || (mask & ~Pads) ||
                (remaining & (remaining - 1))) {
                return false;
            }
            previous = at;
        }
        noteSize = stride;
        data = bytes;
        return true;
    }

    uint16_t noteCount() const { return data ? u16(data + 24) : 0; }
    uint16_t cueCount() const { return data ? u16(data + 26) : 0; }
    const uint8_t* note(size_t index) const { return data + Header + index * noteSize; }
    uint8_t velocity(const uint8_t* entry) const { return noteSize == MidiNoteSize ? entry[8] : DefaultVelocity; }
    uint8_t channel(const uint8_t* entry) const { return noteSize == MidiNoteSize ? entry[9] : AutoChannel; }
    const uint8_t* cue(size_t index) const {
        return data + Header + noteCount() * noteSize + index * CueSize;
    }

private:
    const uint8_t* data = nullptr;
    size_t noteSize = LegacyNoteSize;
};
}
