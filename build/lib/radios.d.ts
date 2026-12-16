import type { Advertisement } from './scanner';
/** Type of the `clientSubscribe` of a radio, and of the messages pushed to it. */
export declare const RADIO_MESSAGE_TYPE = "radio";
/** Advertisements of a radio (radio → gateway). */
export declare const RADIO_ADVERTISEMENTS = "radio:advertisements";
/** The name of the gateway's own controller in `BlePacket.radio`. */
export declare const LOCAL_RADIO = "local";
/** How often a radio renews its registration; three missed ones drop it. */
export declare const RADIO_HEARTBEAT_MS = 60000;
/** At most this many advertisements in one message. */
export declare const MAX_RADIO_ITEMS = 500;
/** What an app says about itself when it registers. */
export interface RadioHello {
    /** Stable id of the device, 1 to 64 letters, digits, "_" or "-" (not "local"). */
    id: string;
    /** Name to show, e.g. "Tablet Küche". */
    name?: string;
    /** Model, e.g. "samsung SM-X356B". */
    device?: string;
    /** App and version, e.g. "ioBroker.visu 3.2.0". */
    app?: string;
}
/** A registered radio. */
export interface RemoteRadio {
    id: string;
    name: string;
    device: string;
    app: string;
    /** The web adapter instance its socket belongs to, e.g. "web.0". */
    via: string;
    /** The socket id at that instance. */
    sid: string;
    token: string;
    since: number;
    /** Last registration or message. */
    lastSeen: number;
    /** Advertisements received since the registration. */
    advertisements: number;
}
/** A radio as `getStatus` lists it - without its token. */
export interface RadioInfo {
    id: string;
    name: string;
    device: string;
    app: string;
    via: string;
    since: number;
    lastSeen: number;
    advertisements: number;
}
export interface RadioRegistration {
    radio: RemoteRadio;
    /** First registration of this radio (not a renewal from the same socket). */
    isNew: boolean;
    /** The registration of the same radio from another socket that this one replaced. */
    replaced?: RemoteRadio;
}
export interface ParsedRadioAdvertisements {
    token: string;
    advertisements: Advertisement[];
    /** Items skipped because they were invalid. */
    rejected: number;
}
export interface RadioError {
    error: string;
    code: 'INVALID_PAYLOAD' | 'UNREGISTERED';
}
/** The web adapter instance of a message `from`, e.g. "system.adapter.web.0" → "web.0". */
export declare function instanceOf(from: string | undefined): string;
export declare class RadioRegistry {
    private readonly radios;
    get size(): number;
    /**
     * Registers a radio, or renews its registration.
     *
     * @param via the web adapter instance, e.g. "web.0"
     * @param sid the socket id at that instance
     * @param hello what the app sent with `clientSubscribe`
     * @param now the current time
     */
    register(via: string, sid: string, hello: unknown, now?: number): RadioRegistration | RadioError;
    /** The radio a token was handed to. */
    byToken(token: unknown): RemoteRadio | undefined;
    /**
     * Removes the radios of a socket that went away.
     *
     * @param via the web adapter instance
     * @param sid the socket id
     */
    removeSocket(via: string, sid: string): RemoteRadio[];
    /**
     * Removes the radios that were silent for `timeoutMs`.
     *
     * @param now the current time
     * @param timeoutMs how long a radio may be silent
     */
    sweep(now?: number, timeoutMs?: number): RemoteRadio[];
    /** Removes all radios (the gateway stops). */
    clear(): RemoteRadio[];
    list(): RemoteRadio[];
    info(): RadioInfo[];
}
/**
 * A MAC address in lower case with colons; "-" and no separators are accepted as well.
 *
 * @param address the address as sent
 */
export declare function normalizeAddress(address: unknown): string | undefined;
/**
 * Decodes base64 strictly: Buffer.from() alone turns invalid input into a wrong value without complaint.
 *
 * @param value the encoded value
 */
export declare function decodeBase64(value: unknown): Buffer | undefined;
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
export declare function parseRadioAdvertisements(payload: unknown): ParsedRadioAdvertisements | RadioError;
