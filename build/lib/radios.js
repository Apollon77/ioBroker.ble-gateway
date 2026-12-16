"use strict";
// Remote radios: apps that scan for BLE advertisements themselves and hand them
// to the gateway - ioBroker.visu on an Android tablet, for instance - through
// the socket of the web adapter they are logged in to. No port of its own, no
// login of its own: the web adapter has already checked the user.
//
//   register        app → socket `clientSubscribe('ble-gateway.0', 'radio', hello)`
//                   → message `clientSubscribe { type: 'radio', sid, data: hello }` from web.N
//                   ← { accepted: true, heartbeat, token, radioId }
//   advertisements  app → sendTo('ble-gateway.0', 'radio:advertisements', { token, items })
//                   ← { ok: true, accepted, rejected } or { error, code }
//   gateway → app   sendTo('web.N', 'im', { m: 'radio', s: sid, d: { op, … } })
//                   which the web adapter hands only to a socket that subscribed to exactly
//                   this instance and type
//   end             'clientUnsubscribe' { type, sid, reason } from web.N when the socket
//                   closes, 'clientSubscribeError' when a push found nobody subscribed, or
//                   three heartbeats without a message
//
// Every app arrives as `web.N`, so the token handed out with the registration
// says which radio a message is from. A registration renewed from the same
// socket keeps its token; the same radio id from another socket replaces the
// old registration (the app reconnected) and gets a new one.
Object.defineProperty(exports, "__esModule", { value: true });
exports.RadioRegistry = exports.MAX_RADIO_ITEMS = exports.RADIO_HEARTBEAT_MS = exports.LOCAL_RADIO = exports.RADIO_ADVERTISEMENTS = exports.RADIO_MESSAGE_TYPE = void 0;
exports.instanceOf = instanceOf;
exports.normalizeAddress = normalizeAddress;
exports.decodeBase64 = decodeBase64;
exports.parseRadioAdvertisements = parseRadioAdvertisements;
const node_crypto_1 = require("node:crypto");
const ad_parser_1 = require("./ad-parser");
/** Type of the `clientSubscribe` of a radio, and of the messages pushed to it. */
exports.RADIO_MESSAGE_TYPE = 'radio';
/** Advertisements of a radio (radio → gateway). */
exports.RADIO_ADVERTISEMENTS = 'radio:advertisements';
/** The name of the gateway's own controller in `BlePacket.radio`. */
exports.LOCAL_RADIO = 'local';
/** How often a radio renews its registration; three missed ones drop it. */
exports.RADIO_HEARTBEAT_MS = 60000;
/** At most this many advertisements in one message. */
exports.MAX_RADIO_ITEMS = 500;
/** Extended advertisements can be up to 1650 bytes long. */
const MAX_DATA_LENGTH = 1650;
const RADIO_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const MAC_RE = /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/;
/** Canonical base64: groups of four characters, padded. */
const BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
function text(value, max) {
    return typeof value === 'string' ? value.trim().slice(0, max) : '';
}
/** The web adapter instance of a message `from`, e.g. "system.adapter.web.0" → "web.0". */
function instanceOf(from) {
    const s = String(from || '');
    return s.startsWith('system.adapter.') ? s.slice('system.adapter.'.length) : s;
}
class RadioRegistry {
    radios = new Map();
    get size() {
        return this.radios.size;
    }
    /**
     * Registers a radio, or renews its registration.
     *
     * @param via the web adapter instance, e.g. "web.0"
     * @param sid the socket id at that instance
     * @param hello what the app sent with `clientSubscribe`
     * @param now the current time
     */
    register(via, sid, hello, now = Date.now()) {
        const h = (hello && typeof hello === 'object' ? hello : {});
        const id = typeof h.id === 'string' ? h.id.trim() : '';
        if (!RADIO_ID_RE.test(id) || id === exports.LOCAL_RADIO) {
            return {
                error: '"id" must consist of 1 to 64 letters, digits, "_" or "-" and must not be "local"',
                code: 'INVALID_PAYLOAD',
            };
        }
        if (!via || !sid) {
            return { error: 'Registration without socket', code: 'INVALID_PAYLOAD' };
        }
        const name = text(h.name, 64) || id;
        const device = text(h.device, 128);
        const app = text(h.app, 64);
        const existing = this.radios.get(id);
        if (existing && existing.via === via && existing.sid === sid) {
            existing.lastSeen = now;
            existing.name = name;
            existing.device = device;
            existing.app = app;
            return { radio: existing, isNew: false };
        }
        const radio = {
            id,
            name,
            device,
            app,
            via,
            sid,
            token: (0, node_crypto_1.randomBytes)(16).toString('hex'),
            since: now,
            lastSeen: now,
            advertisements: 0,
        };
        this.radios.set(id, radio);
        return existing ? { radio, isNew: false, replaced: existing } : { radio, isNew: true };
    }
    /** The radio a token was handed to. */
    byToken(token) {
        if (typeof token !== 'string' || !token) {
            return undefined;
        }
        for (const radio of this.radios.values()) {
            if (radio.token === token) {
                return radio;
            }
        }
        return undefined;
    }
    /**
     * Removes the radios of a socket that went away.
     *
     * @param via the web adapter instance
     * @param sid the socket id
     */
    removeSocket(via, sid) {
        const removed = [];
        for (const [id, radio] of this.radios) {
            if (radio.via === via && radio.sid === sid) {
                this.radios.delete(id);
                removed.push(radio);
            }
        }
        return removed;
    }
    /**
     * Removes the radios that were silent for `timeoutMs`.
     *
     * @param now the current time
     * @param timeoutMs how long a radio may be silent
     */
    sweep(now = Date.now(), timeoutMs = 3 * exports.RADIO_HEARTBEAT_MS) {
        const removed = [];
        for (const [id, radio] of this.radios) {
            if (now - radio.lastSeen >= timeoutMs) {
                this.radios.delete(id);
                removed.push(radio);
            }
        }
        return removed;
    }
    /** Removes all radios (the gateway stops). */
    clear() {
        const all = [...this.radios.values()];
        this.radios.clear();
        return all;
    }
    list() {
        return [...this.radios.values()];
    }
    info() {
        return this.list().map(r => ({
            id: r.id,
            name: r.name,
            device: r.device,
            app: r.app,
            via: r.via,
            since: r.since,
            lastSeen: r.lastSeen,
            advertisements: r.advertisements,
        }));
    }
}
exports.RadioRegistry = RadioRegistry;
/**
 * A MAC address in lower case with colons; "-" and no separators are accepted as well.
 *
 * @param address the address as sent
 */
function normalizeAddress(address) {
    if (typeof address !== 'string') {
        return undefined;
    }
    let ret = address.trim().toLowerCase().replace(/-/g, ':');
    if (/^[0-9a-f]{12}$/.test(ret)) {
        ret = ret.match(/.{2}/g).join(':');
    }
    return MAC_RE.test(ret) ? ret : undefined;
}
/**
 * Decodes base64 strictly: Buffer.from() alone turns invalid input into a wrong value without complaint.
 *
 * @param value the encoded value
 */
function decodeBase64(value) {
    if (typeof value !== 'string' || value.length > Math.ceil(MAX_DATA_LENGTH / 3) * 4 || !BASE64_RE.test(value)) {
        return undefined;
    }
    return Buffer.from(value, 'base64');
}
/**
 * Validates a `radio:advertisements` message and converts its items into the
 * advertisements the scanner delivers. Invalid items are counted and skipped;
 * an invalid message as a whole is an error.
 *
 * An item: `{ address, rssi, addressType?, connectable?, data }`, `data` the raw
 * AD structures in base64 (advertisement and scan response concatenated) - the
 * item of ioBroker.ble's `gateway:advertisements`, so one sender serves both.
 *
 * @param payload the message as received
 */
function parseRadioAdvertisements(payload) {
    if (payload == null || typeof payload !== 'object') {
        return { error: 'The message must be an object', code: 'INVALID_PAYLOAD' };
    }
    const { token, items } = payload;
    if (typeof token !== 'string' || !token) {
        return { error: '"token" is missing - register first', code: 'UNREGISTERED' };
    }
    if (!Array.isArray(items)) {
        return { error: '"items" must be an array', code: 'INVALID_PAYLOAD' };
    }
    if (items.length > exports.MAX_RADIO_ITEMS) {
        return {
            error: `"items" must not contain more than ${exports.MAX_RADIO_ITEMS} advertisements`,
            code: 'INVALID_PAYLOAD',
        };
    }
    const advertisements = [];
    let rejected = 0;
    for (const item of items) {
        const adv = parseItem(item);
        if (adv) {
            advertisements.push(adv);
        }
        else {
            rejected++;
        }
    }
    return { token, advertisements, rejected };
}
function parseItem(item) {
    if (item == null || typeof item !== 'object') {
        return undefined;
    }
    const { address, addressType, rssi, data, connectable } = item;
    const normalized = normalizeAddress(address);
    if (!normalized || typeof rssi !== 'number' || !Number.isFinite(rssi)) {
        return undefined;
    }
    const raw = decodeBase64(data);
    if (!raw) {
        return undefined;
    }
    const adv = {
        address: normalized,
        addressType: addressType === 'public' || addressType === 'random' ? addressType : 'unknown',
        rssi: Math.round(rssi),
        ...(0, ad_parser_1.parseAdvertisementData)(raw),
    };
    if (typeof connectable === 'boolean') {
        adv.connectable = connectable;
    }
    return adv;
}
//# sourceMappingURL=radios.js.map