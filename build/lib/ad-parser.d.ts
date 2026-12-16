/** The parts of an advertisement that come from its payload. */
export interface ParsedAdvertisementData {
    localName?: string;
    txPowerLevel?: number;
    serviceUuids?: string[];
    manufacturerData?: Buffer;
    serviceData?: {
        uuid: string;
        data: Buffer;
    }[];
}
/**
 * Parses the AD structures of an advertisement.
 *
 * @param raw the AD structures as received
 */
export declare function parseAdvertisementData(raw: Buffer): ParsedAdvertisementData;
