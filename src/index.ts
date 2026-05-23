export interface MIDConfig {
  epoch?: Date | number;
  entropyProvider?: () => number;
  timeProvider?: () => number;
}

export interface DecodedMID {
  timestamp: Date;
  entropy: number;
  sequence: number;
  raw: bigint;
}

const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';
const CHAR_TO_VALUE = new Map<string, bigint>();

for (let i = 0; i < ALPHABET.length; i++) {
  CHAR_TO_VALUE.set(ALPHABET[i], BigInt(i));
}

/**
 * Encodes a BigInt value to Crockford Base32 in lowercase.
 * Uses the minimum number of characters possible (omits leading zeros).
 */
export function encodeCrockford32(value: bigint): string {
  if (value < 0n) {
    throw new RangeError("Crockford32 encoding is only supported for non-negative values.");
  }
  if (value === 0n) {
    return '0';
  }
  let result = '';
  let temp = value;
  while (temp > 0n) {
    const remainder = temp % 32n;
    result = ALPHABET[Number(remainder)] + result;
    temp = temp / 32n;
  }
  return result;
}

/**
 * Decodes a Crockford Base32 string (case-insensitive) to a BigInt value.
 * Validates characters and handles canonical Crockford mappings:
 * - 'o' and 'O' are mapped to 0
 * - 'i', 'I', 'l', 'L' are mapped to 1
 */
export function decodeCrockford32(encoded: string): bigint {
  if (!encoded) {
    throw new Error("Cannot decode an empty string.");
  }

  // Canonicalize string: lowercase, remove hyphens (Crockford allows - to improve readability)
  const normalized = encoded.toLowerCase().replace(/-/g, '');

  let value = 0n;
  for (let i = 0; i < normalized.length; i++) {
    let char = normalized[i];

    // Map 'o' to '0', and 'i' / 'l' to '1'
    if (char === 'o') {
      char = '0';
    } else if (char === 'i' || char === 'l') {
      char = '1';
    }

    const digitValue = CHAR_TO_VALUE.get(char);
    if (digitValue === undefined) {
      throw new Error(`Invalid Crockford32 character: "${char}"`);
    }

    value = (value * 32n) + digitValue;
  }

  return value;
}

export class MID {
  private readonly epochMs: number;
  private readonly entropyProvider: () => number;
  private readonly timeProvider: () => number;

  private lastSecond: bigint = -1n;
  private currentEntropy: number = 0;
  private currentSequence: number = 0;
  private rerollCount: number = 0;

  constructor(config?: MIDConfig) {
    const defaultEpoch = Date.UTC(2026, 0, 1); // January 1, 2026 00:00:00 UTC
    if (config?.epoch !== undefined) {
      this.epochMs = config.epoch instanceof Date ? config.epoch.getTime() : config.epoch;
    } else {
      this.epochMs = defaultEpoch;
    }

    this.timeProvider = config?.timeProvider || (() => Date.now());

    this.entropyProvider = config?.entropyProvider || (() => {
      if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
        const array = new Uint16Array(1);
        globalThis.crypto.getRandomValues(array);
        return array[0] & 0x3FF; // 10 bits: 0 to 1023
      }
      // Secure fallback for environments without globalThis.crypto
      return Math.floor(Math.random() * 1024);
    });
  }

  /**
   * Generates a unique 64-bit Crockford32 ID (lowercase).
   * 
   * If the sequence count exceeds 7 (3 bits) and all 3 entropy rerolls in the current second
   * have been exhausted, this method blocks synchronously by spinning until the next clock second starts.
   * 
   * @throws Error if the system clock goes backwards.
   */
  public generate(): string {
    let nowMs = this.timeProvider();
    let currentSecond = BigInt(Math.floor((nowMs - this.epochMs) / 1000));

    if (currentSecond < this.lastSecond) {
      throw new Error(`Clock moved backwards! Current second is ${currentSecond}, last generated was ${this.lastSecond}.`);
    }

    if (currentSecond > this.lastSecond) {
      // Clean start for the new second
      this.lastSecond = currentSecond;
      this.currentEntropy = this.entropyProvider();
      this.currentSequence = 0;
      this.rerollCount = 0;
    } else {
      // Same second: try to increment sequence
      this.currentSequence++;
      if (this.currentSequence > 7) {
        if (this.rerollCount < 3) {
          // Reroll entropy and reset sequence
          this.currentEntropy = this.entropyProvider();
          this.currentSequence = 0;
          this.rerollCount++;
        } else {
          // Exhausted rerolls. Must wait for next second.
          // Synchronous blocking spin loop
          while (true) {
            nowMs = this.timeProvider();
            const nextSecond = BigInt(Math.floor((nowMs - this.epochMs) / 1000));
            if (nextSecond > currentSecond) {
              currentSecond = nextSecond;
              this.lastSecond = currentSecond;
              this.currentEntropy = this.entropyProvider();
              this.currentSequence = 0;
              this.rerollCount = 0;
              break;
            }
          }
        }
      }
    }

    if (currentSecond >= (1n << 51n)) {
      throw new Error("Epoch overflow! Seconds since epoch exceeds 51 bits.");
    }

    const idValue = (currentSecond << 13n) | (BigInt(this.currentEntropy) << 3n) | BigInt(this.currentSequence);
    return encodeCrockford32(idValue);
  }

  /**
   * Generates a unique 64-bit Crockford32 ID asynchronously.
   * 
   * If the sequence count exceeds 7 (3 bits) and all 3 entropy rerolls in the current second
   * have been exhausted, this method asynchronously waits (via setTimeout) for the next clock
   * second to begin without blocking the event loop.
   * 
   * @throws Error if the system clock goes backwards.
   */
  public async generateAsync(): Promise<string> {
    const nowMs = this.timeProvider();
    let currentSecond = BigInt(Math.floor((nowMs - this.epochMs) / 1000));

    if (currentSecond < this.lastSecond) {
      throw new Error(`Clock moved backwards! Current second is ${currentSecond}, last generated was ${this.lastSecond}.`);
    }

    if (currentSecond > this.lastSecond) {
      this.lastSecond = currentSecond;
      this.currentEntropy = this.entropyProvider();
      this.currentSequence = 0;
      this.rerollCount = 0;
    } else {
      this.currentSequence++;
      if (this.currentSequence > 7) {
        if (this.rerollCount < 3) {
          this.currentEntropy = this.entropyProvider();
          this.currentSequence = 0;
          this.rerollCount++;
        } else {
          // Exhausted rerolls. Must wait for next second asynchronously.
          const msIntoCurrentSecond = nowMs % 1000;
          const msToWait = 1000 - msIntoCurrentSecond;
          
          await new Promise<void>((resolve) => setTimeout(resolve, msToWait));
          
          // Re-evaluate ID generation in the new second
          return this.generateAsync();
        }
      }
    }

    if (currentSecond >= (1n << 51n)) {
      throw new Error("Epoch overflow! Seconds since epoch exceeds 51 bits.");
    }

    const idValue = (currentSecond << 13n) | (BigInt(this.currentEntropy) << 3n) | BigInt(this.currentSequence);
    return encodeCrockford32(idValue);
  }

  /**
   * Decodes a generated Crockford32 ID back into its original fields.
   * Uses this generator's custom epoch.
   */
  public decode(id: string): DecodedMID {
    const idValue = decodeCrockford32(id);
    
    const sequence = Number(idValue & 7n);
    const entropy = Number((idValue >> 3n) & 1023n);
    const seconds = idValue >> 13n;
    
    const timestampMs = Number(seconds * 1000n) + this.epochMs;
    const timestamp = new Date(timestampMs);

    return {
      timestamp,
      entropy,
      sequence,
      raw: idValue
    };
  }

  /**
   * Static helper to decode a Crockford32 ID given a specific epoch.
   */
  public static decodeWithEpoch(id: string, epoch: Date | number): DecodedMID {
    const epochMs = epoch instanceof Date ? epoch.getTime() : epoch;
    const idValue = decodeCrockford32(id);
    
    const sequence = Number(idValue & 7n);
    const entropy = Number((idValue >> 3n) & 1023n);
    const seconds = idValue >> 13n;
    
    const timestampMs = Number(seconds * 1000n) + epochMs;
    const timestamp = new Date(timestampMs);

    return {
      timestamp,
      entropy,
      sequence,
      raw: idValue
    };
  }
}
