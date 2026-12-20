#pragma once

#include <Arduino.h>
#include <BluetoothLock.h>
#include <LittleFS.h>
#include <atomic>
#include <btstack.h>
#include <pico/cyw43_arch.h>

#include "Song.h"
#include "FactorySong.h"

extern "C" {
extern uint8_t _FS_start;
extern uint8_t _FS_end;
}

class Library {
public:
    void begin() {
        LittleFS.setConfig(LittleFSConfig(false));
        ready = LittleFS.begin();
        if (!ready && erasedPartition() && LittleFS.format()) ready = LittleFS.begin();
        if (!ready) return;
        LittleFS.remove("/pending.dmt");
        LittleFS.remove("/order.tmp");
        if (LittleFS.exists(OrderPath)) {
            if (loadOrder()) return;
            ready = false;
        }
        // Import the original numbered files in their existing order.
        while (count < MaxSlots && LittleFS.exists(path(count + 1))) {
            order[count] = count + 1;
            ++count;
        }
        if (ready) ready = saveOrder(order, count);
    }

    uint8_t count = 1;
    bool ready = false;

    size_t size(uint8_t slot) const {
        if (!slot || slot > count) return 0;
        const uint8_t id = order[slot - 1];
        if (id == 1) return sizeof FactorySong;
        File file = LittleFS.open(path(id), "r");
        return file ? file.size() : 0;
    }

    size_t read(uint8_t slot, size_t offset, uint8_t* dest, size_t limit) const {
        const size_t length = size(slot);
        if (offset >= length) return 0;
        const size_t amount = min(limit, length - offset);
        const uint8_t id = order[slot - 1];
        if (id == 1) {
            memcpy(dest, FactorySong + offset, amount);
            return amount;
        }
        File file = LittleFS.open(path(id), "r");
        return file && file.seek(offset) ? file.read(dest, amount) : 0;
    }

    bool append(const uint8_t* data, size_t length) {
        if (!ready || count == MaxSlots) return false;
        bool used[MaxSlots + 2] = {};
        for (uint8_t i = 0; i < count; ++i) used[order[i]] = true;
        // ID 1 is reserved for the built-in song, even if it was removed.
        uint8_t id = 2;
        while (used[id]) ++id;
        const String target = path(id);
        if (LittleFS.exists(target) && !LittleFS.remove(target)) return false;
        auto file = LittleFS.open("/pending.dmt", "w");
        if (!file) return false;
        bool complete = file.write(data, length) == length;
        file.close();
        if (complete) {
            file = LittleFS.open("/pending.dmt", "r");
            complete = file && file.size() == length;
            file.close();
        }
        if (!complete || !LittleFS.rename("/pending.dmt", target)) {
            LittleFS.remove("/pending.dmt");
            return false;
        }
        uint8_t next[MaxSlots];
        memcpy(next, order, count);
        next[count] = id;
        if (publish(next, count + 1)) return true;
        LittleFS.remove(target);
        return false;
    }

    bool move(uint8_t from, uint8_t to) {
        if (from == to) return true;
        uint8_t next[MaxSlots];
        memcpy(next, order, count);
        const uint8_t id = next[from - 1];
        if (from < to) memmove(next + from - 1, next + from, to - from);
        else memmove(next + to, next + to - 1, from - to);
        next[to - 1] = id;
        return publish(next, count);
    }

    bool remove(uint8_t slot) {
        uint8_t next[MaxSlots];
        const uint8_t id = order[slot - 1];
        memcpy(next, order, slot - 1);
        memcpy(next + slot - 1, order + slot, count - slot);
        if (!publish(next, count - 1)) return false;
        // A power loss before cleanup leaves an unreferenced file for append to reclaim.
        if (id != 1) LittleFS.remove(path(id));
        return true;
    }

private:
    static constexpr uint8_t MaxSlots = 99;
    static constexpr uint8_t OrderVersion = 1;
    static constexpr const char* OrderPath = "/order.dml";
    uint8_t order[MaxSlots] = {1};

    static String path(uint8_t id) { return "/song" + String(id) + ".dmt"; }

    bool loadOrder() {
        File file = LittleFS.open(OrderPath, "r");
        if (!file) return false;
        if (file.read() != OrderVersion) return false;
        const int entries = file.read();
        if (entries < 0 || entries > MaxSlots || file.size() != size_t(entries + 2)) return false;
        uint8_t next[MaxSlots];
        if (entries && file.read(next, entries) != size_t(entries)) return false;
        file.close();
        bool seen[MaxSlots + 2] = {};
        for (int i = 0; i < entries; ++i) {
            const uint8_t id = next[i];
            if (!id || id > MaxSlots + 1 || seen[id] || (id != 1 && !LittleFS.exists(path(id)))) return false;
            seen[id] = true;
        }
        memcpy(order, next, entries);
        count = entries;
        return true;
    }

    static bool saveOrder(const uint8_t* next, uint8_t entries) {
        File file = LittleFS.open("/order.tmp", "w");
        if (!file) return false;
        uint8_t record[MaxSlots + 2] = {OrderVersion, entries};
        memcpy(record + 2, next, entries);
        const size_t length = entries + 2;
        bool complete = file.write(record, length) == length;
        file.close();
        if (complete) {
            file = LittleFS.open("/order.tmp", "r");
            uint8_t stored[MaxSlots + 2];
            complete = file && file.read(stored, length) == length && !memcmp(record, stored, length);
            file.close();
        }
        if (complete && LittleFS.rename("/order.tmp", OrderPath)) return true;
        LittleFS.remove("/order.tmp");
        return false;
    }

    bool publish(const uint8_t* next, uint8_t entries) {
        if (!ready || !saveOrder(next, entries)) return false;
        memcpy(order, next, entries);
        count = entries;
        return true;
    }

    static bool erasedPartition() {
        const auto start = reinterpret_cast<uintptr_t>(&_FS_start);
        const auto end = reinterpret_cast<uintptr_t>(&_FS_end);
        if (start >= end) return false;
        for (auto address = start; address < end; ++address) {
            if (*reinterpret_cast<const uint8_t*>(address) != 0xff) return false;
        }
        return true;
    }
};

class Link {
public:
    explicit Link(Library& library) : library(library) {}

    void begin() {
        startedAt = millis();
        // The Arduino-Pico variant owns the CYW43 async context.
        if (!cyw43_arch_async_context()) {
            radio = Radio::Failed;
            return;
        }
        BluetoothLock lock;
        instance = this;
        l2cap_init();
        sm_init();
        att_db_util_init();
        att_db_util_add_service_uuid16(GAP_SERVICE_UUID);
        uint8_t name[] = {'M', 'a', 't'};
        att_db_util_add_characteristic_uuid16(GAP_DEVICE_NAME_UUID,
            ATT_PROPERTY_READ, ATT_SECURITY_NONE, ATT_SECURITY_NONE, name, sizeof name);
        att_db_util_add_service_uuid128(ServiceUuid);
        inputHandle = addCharacteristic(InputUuid, ATT_PROPERTY_READ | ATT_PROPERTY_NOTIFY);
        configHandle = inputHandle + 1; // BTstack puts the generated CCC immediately after the value.
        commandHandle = addCharacteristic(CommandUuid, ATT_PROPERTY_WRITE);
        replyHandle = addCharacteristic(ReplyUuid, ATT_PROPERTY_READ);
        att_server_init(att_db_util_get_address(), readAttribute, writeAttribute);
        att_server_register_packet_handler(attEvent);
        hciEvents.callback = hciEvent;
        hci_add_event_handler(&hciEvents);
        // Controller startup completes in an HCI event. Never wait for it in the game loop.
        if (hci_power_control(HCI_POWER_ON) != 0) radio = Radio::Failed;
    }

    void setActive(bool enable) {
        if (!usbConnected) clearUpload();
        if (!instance) return;
        BluetoothLock lock;
        active = enable;
        pending = 0;
        reply[0] = reply[1] = 0;
        replySize = 2;
        if (!active && connection != HCI_CON_HANDLE_INVALID) gap_disconnect(connection);
        updateAdvertising();
    }

    bool isConnected() const { return usbConnected || connection.load() != HCI_CON_HANDLE_INVALID; }
    bool startupFailed(uint32_t now) const {
        const auto state = radio.load();
        return state == Radio::Failed || (state == Radio::Starting && now - startedAt >= 5000);
    }
    uint8_t progress() const { return percent; }

    void printStatus() {
        const auto state = radio.load();
        Serial.printf("DanceMat BLE HCI=%s\n",
            state == Radio::Ready ? "ready" : startupFailed(millis()) ? "failed" : "starting");
        if (instance) {
            bool enabled, visible, connected;
            {
                BluetoothLock lock;
                enabled = active;
                visible = advertising;
                connected = connection.load() != HCI_CON_HANDLE_INVALID;
            }
            Serial.printf("Mode 4=%d advertising=%d connected=%d\n", enabled, visible, connected);
        }
    }

    void tick(uint16_t held) {
        if (percent == 99 && !expected && int32_t(millis() - showUntil) >= 0) percent = 0;
        if (!instance) return;
        uint8_t local[20];
        uint8_t len = 0;
        uint32_t session = 0;
        {
            BluetoothLock lock;
            if (held != last) {
                last = held;
                ++input[1];
                input[2] = held;
                input[3] = held >> 8;
                inputChanged = true;
            }
            if (!active) return;
            if (dropped && !usbConnected) {
                clearUpload();
                dropped = false;
            }
            updateAdvertising();
            const auto handle = connection.load();
            if (handle != HCI_CON_HANDLE_INVALID) {
                if (inputChanged && notifications && att_server_can_send_packet_now(handle)) {
                    inputChanged = att_server_notify(handle, inputHandle, input, sizeof input) != ERROR_CODE_SUCCESS;
                }
                len = pending;
                if (len) {
                    memcpy(local, mailbox, len);
                    session = generation;
                    pending = 0;
                }
            }
        }
        // The Bluetooth callback hands off the request. Keep flash I/O outside the radio lock.
        if (len) {
            uint8_t response[20];
            const size_t responseSize = process(local, len, response);
            BluetoothLock lock;
            if (active && generation == session) {
                memcpy(reply, response, responseSize);
                replySize = responseSize;
            }
        }
    }

    void tickUsb(uint32_t now, bool idle) {
        if (!Serial) {
            finishUsb();
            usbRxState = UsbRxState::Magic;
            usbTxSize = usbTxSent = 0;
            return;
        }
        if (!idle && usbConnected) {
            finishUsb();
            const uint8_t notice[] = {0, 3};
            queueUsb(notice, sizeof notice);
        }
        if (usbTxSent < usbTxSize) {
            const int available = Serial.availableForWrite();
            if (available > 0) {
                const size_t remaining = usbTxSize - usbTxSent;
                usbTxSent += Serial.write(usbTx + usbTxSent, min(remaining, size_t(available)));
            }
            return;
        }
        if (now - lastUsbByte >= 250) usbRxState = UsbRxState::Magic;
        for (int i = 0; i < 32 && Serial.available() && usbTxSent == usbTxSize; ++i) {
            const uint8_t byte = Serial.read();
            lastUsbByte = now;
            switch (usbRxState) {
            case UsbRxState::Magic:
                if (byte == 0xa5) usbRxState = UsbRxState::Length;
                else if (byte == '?' && !usbConnected) printStatus();
                break;
            case UsbRxState::Length:
                if (byte >= 2 && byte <= sizeof usbRx) {
                    usbRxSize = byte;
                    usbRxUsed = 0;
                    usbRxState = UsbRxState::Payload;
                } else if (byte != 0xa5) {
                    usbRxState = UsbRxState::Magic;
                }
                break;
            case UsbRxState::Payload:
                usbRx[usbRxUsed++] = byte;
                if (usbRxUsed == usbRxSize) {
                    usbRxState = UsbRxState::Magic;
                    usbRequest(idle);
                }
                break;
            }
        }
    }

private:
    enum class Radio : uint8_t { Starting, Ready, Failed };
    enum class UsbRxState : uint8_t { Magic, Length, Payload };

    bool claimUsb() {
        if (usbConnected) return true;
        if (instance) {
            BluetoothLock lock;
            if (isConnected()) return false;
            usbConnected = true;
            dropped = false;
            updateAdvertising();
        } else {
            usbConnected = true;
        }
        clearUpload();
        return true;
    }

    void finishUsb() {
        if (usbConnected.exchange(false)) clearUpload();
    }

    void queueUsb(const uint8_t* bytes, size_t length) {
        usbTx[0] = 0x5a;
        usbTx[1] = length;
        memcpy(usbTx + 2, bytes, length);
        usbTxSize = length + 2;
        usbTxSent = 0;
    }

    void usbRequest(bool idle) {
        uint8_t response[20] = {usbRx[0], 1};
        size_t size = 2;
        if (!idle) response[1] = 3;
        else if (usbRx[1] == 7 && usbRxSize == 2) {
            finishUsb();
            response[1] = 0;
        } else if (usbConnected || (usbRx[1] == 1 && usbRxSize == 2)) {
            if (claimUsb()) size = process(usbRx, usbRxSize, response);
            else response[1] = 4;
        }
        queueUsb(response, size);
    }

    static uint16_t addCharacteristic(const uint8_t* uuid, uint16_t properties) {
        return att_db_util_add_characteristic_uuid128(uuid, properties | ATT_PROPERTY_DYNAMIC,
            ATT_SECURITY_NONE, ATT_SECURITY_NONE, nullptr, 0);
    }

    void updateAdvertising() {
        if (radio != Radio::Ready) return;
        const bool enable = active && !isConnected();
        if (enable == advertising) return;
        advertising = enable;
        if (enable) {
            // Legacy advertising carries both the device name and complete service UUID.
            bd_addr_t unused = {};
            gap_advertisements_set_params(0x30, 0x60, 0, 0, unused, 0x07, 0);
            gap_advertisements_set_data(sizeof Advertisement, Advertisement);
        }
        gap_advertisements_enable(enable);
    }

    static void hciEvent(uint8_t type, uint16_t, uint8_t* packet, uint16_t) {
        if (type != HCI_EVENT_PACKET) return;
        const auto event = hci_event_packet_get_type(packet);
        if (event == BTSTACK_EVENT_STATE && btstack_event_state_get_state(packet) == HCI_STATE_WORKING) {
            instance->radio = Radio::Ready;
        } else if (event == BTSTACK_EVENT_POWERON_FAILED) {
            instance->radio = Radio::Failed;
        }
    }

    static void attEvent(uint8_t type, uint16_t, uint8_t* packet, uint16_t) {
        if (type != HCI_EVENT_PACKET) return;
        auto& link = *instance;
        switch (hci_event_packet_get_type(packet)) {
        case ATT_EVENT_CONNECTED: {
            const auto handle = att_event_connected_get_handle(packet);
            if (!link.active || link.isConnected()) {
                gap_disconnect(handle);
                return;
            }
            link.connection = handle;
            ++link.generation;
            link.notifications = 0;
            link.inputChanged = true;
            link.reply[0] = link.reply[1] = 0;
            link.replySize = 2;
            // Disable automatic re-advertising until this central disconnects.
            link.updateAdvertising();
            break;
        }
        case ATT_EVENT_DISCONNECTED:
            if (att_event_disconnected_get_handle(packet) != link.connection) return;
            link.connection = HCI_CON_HANDLE_INVALID;
            ++link.generation;
            link.pending = 0;
            link.dropped = true;
            break;
        }
    }

    static uint16_t readAttribute(hci_con_handle_t connection, uint16_t handle, uint16_t offset,
        uint8_t* buffer, uint16_t size) {
        auto& link = *instance;
        if (!link.active || connection != link.connection) return 0;
        if (handle == link.inputHandle) {
            return att_read_callback_handle_blob(link.input, sizeof link.input, offset, buffer, size);
        }
        if (handle == link.replyHandle) {
            return att_read_callback_handle_blob(link.reply, link.replySize, offset, buffer, size);
        }
        if (handle == link.configHandle) {
            return att_read_callback_handle_little_endian_16(link.notifications, offset, buffer, size);
        }
        return 0;
    }

    static int writeAttribute(hci_con_handle_t connection, uint16_t handle, uint16_t transaction,
        uint16_t offset, uint8_t* buffer, uint16_t size) {
        auto& link = *instance;
        if (!link.active || connection != link.connection) return ATT_ERROR_WRITE_NOT_PERMITTED;
        if (transaction != ATT_TRANSACTION_MODE_NONE) return ATT_ERROR_REQUEST_NOT_SUPPORTED;
        if (offset) return ATT_ERROR_INVALID_OFFSET;
        if (handle == link.configHandle && size == 2) {
            link.notifications = little_endian_read_16(buffer, 0) & 1;
            link.inputChanged = true;
            return 0;
        }
        if (handle != link.commandHandle && handle != link.configHandle) return ATT_ERROR_WRITE_NOT_PERMITTED;
        if (size < 2 || size > sizeof link.mailbox || handle == link.configHandle) {
            return ATT_ERROR_INVALID_ATTRIBUTE_VALUE_LENGTH;
        }
        if (link.pending) return ATT_ERROR_INSUFFICIENT_RESOURCES;
        memcpy(link.mailbox, buffer, size);
        link.pending = size;
        return 0;
    }

    void clearUpload() {
        expected = 0;
        received = 0;
        percent = 0;
    }

    size_t process(const uint8_t* data, uint8_t len, uint8_t* output) {
        output[0] = data[0];
        output[1] = 1;
        size_t size = 2;
        uint16_t position;
        switch (data[1]) {
        case 1: // Library info
            if (len == 2) {
                output[1] = 0;
                output[2] = 2;
                output[3] = library.count;
                output[4] = library.ready ? 3 : 0; // Storage and persistent library editing.
                size = 5;
            }
            break;
        case 2: // Slot and byte offset
            if (len == 5) {
                const size_t length = library.size(data[2]);
                position = song::u16(data + 3);
                if (length > song::Limit || position >= length) break;
                const size_t copied = library.read(data[2], position, output + 4, 16);
                if (!copied) break;
                output[1] = 0;
                output[2] = length;
                output[3] = length >> 8;
                size += 2 + copied;
            }
            break;
        case 3: // Begin append
            if (len == 4) {
                clearUpload();
                position = song::u16(data + 2);
                if (!library.ready || library.count == 99) output[1] = 2;
                else if (position >= song::Header && position <= song::Limit) {
                    expected = position;
                    output[1] = 0;
                }
            }
            break;
        case 4: // Sequential upload chunk
            if (len > 4 && expected && song::u16(data + 2) == received && received + len - 4 <= expected) {
                memcpy(staging + received, data + 4, len - 4);
                received += len - 4;
                percent = (uint32_t(received) * 99) / expected;
                output[1] = 0;
            }
            break;
        case 5: // Validate and publish atomically
            if (len == 2 && expected && received == expected) {
                song::View validated;
                if (validated.open(staging, expected)) {
                    if (library.append(staging, expected)) {
                        output[1] = 0;
                        output[2] = library.count;
                        ++size;
                    } else {
                        output[1] = 2;
                    }
                }
                clearUpload();
                if (output[1] == 0) {
                    percent = 99;
                    showUntil = millis() + 1200;
                }
            }
            break;
        case 6: // Cancel uncommitted upload
            if (len == 2) {
                clearUpload();
                output[1] = 0;
            }
            break;
        case 8: // Move a song to a new position
            if (len == 4 && !expected && data[2] && data[2] <= library.count &&
                data[3] && data[3] <= library.count) {
                output[1] = library.move(data[2], data[3]) ? 0 : 2;
            }
            break;
        case 9: // Remove a song
            if (len == 3 && !expected && data[2] && data[2] <= library.count) {
                output[1] = library.remove(data[2]) ? 0 : 2;
            }
            break;
        }
        return size;
    }

    Library& library;
    inline static Link* instance = nullptr;
    inline static constexpr uint8_t ServiceUuid[] = {0xe2, 0xaa, 0x0b, 0x06, 0x02, 0x4e, 0x49, 0x58, 0xa3, 0x37, 0xed, 0x4f, 0xe7, 0xdb, 0xfe, 0x63};
    inline static constexpr uint8_t InputUuid[] = {0xad, 0x55, 0xf6, 0xd9, 0x97, 0xba, 0x4f, 0x23, 0x9f, 0x9b, 0x8a, 0x15, 0x06, 0x1c, 0x1f, 0x1f};
    inline static constexpr uint8_t CommandUuid[] = {0xc8, 0x1e, 0xa4, 0x9c, 0x22, 0x7d, 0x46, 0x0e, 0x8c, 0xc9, 0x23, 0x39, 0x43, 0x1d, 0x82, 0x95};
    inline static constexpr uint8_t ReplyUuid[] = {0xde, 0xbf, 0x0f, 0x94, 0xaa, 0x87, 0x41, 0x34, 0xbe, 0x75, 0x38, 0x23, 0x91, 0xd3, 0x2c, 0xd6};
    inline static uint8_t Advertisement[] = {
        2, BLUETOOTH_DATA_TYPE_FLAGS, 0x06,
        17, BLUETOOTH_DATA_TYPE_COMPLETE_LIST_OF_128_BIT_SERVICE_CLASS_UUIDS,
        ServiceUuid[15], ServiceUuid[14], ServiceUuid[13], ServiceUuid[12],
        ServiceUuid[11], ServiceUuid[10], ServiceUuid[9], ServiceUuid[8],
        ServiceUuid[7], ServiceUuid[6], ServiceUuid[5], ServiceUuid[4],
        ServiceUuid[3], ServiceUuid[2], ServiceUuid[1], ServiceUuid[0],
        4, BLUETOOTH_DATA_TYPE_COMPLETE_LOCAL_NAME, 'M', 'a', 't'
    };

    btstack_packet_callback_registration_t hciEvents = {};
    std::atomic<Radio> radio{Radio::Starting};
    std::atomic<hci_con_handle_t> connection{HCI_CON_HANDLE_INVALID};
    std::atomic<bool> usbConnected{false};
    uint32_t startedAt = 0, generation = 0;
    uint16_t inputHandle = 0, configHandle = 0, commandHandle = 0, replyHandle = 0, notifications = 0;
    uint8_t input[4] = {1}, reply[20] = {}, mailbox[20] = {};
    uint8_t pending = 0, replySize = 2;
    uint8_t staging[song::Limit] = {};
    uint16_t expected = 0, received = 0, last = 0;
    uint8_t percent = 0;
    uint32_t showUntil = 0;
    UsbRxState usbRxState = UsbRxState::Magic;
    uint8_t usbRx[20] = {}, usbTx[22] = {};
    uint8_t usbRxSize = 0, usbRxUsed = 0, usbTxSize = 0, usbTxSent = 0;
    uint32_t lastUsbByte = 0;
    bool active = false, advertising = false, dropped = false, inputChanged = true;
};
