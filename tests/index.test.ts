import { describe, expect, test, mock } from 'bun:test';
import {
  MID,
  encodeCrockford32,
  decodeCrockford32
} from '../src/index.ts';

describe('Crockford32 Encoding & Decoding', () => {
  test('should encode and decode 0n', () => {
    expect(encodeCrockford32(0n)).toBe('0');
    expect(decodeCrockford32('0')).toBe(0n);
  });

  test('should encode and decode values within 64-bit range', () => {
    const value = 123456789012345n;
    const encoded = encodeCrockford32(value);
    expect(encoded).toBe('3g9230vqvs'); // Correct lowercase Crockford32 value
    expect(decodeCrockford32(encoded)).toBe(value);
  });

  test('should omit leading zeros / use minimal characters possible', () => {
    expect(encodeCrockford32(5n)).toBe('5');
    expect(encodeCrockford32(31n)).toBe('z');
    expect(encodeCrockford32(32n)).toBe('10');
  });

  test('should be case-insensitive on decoding', () => {
    const mixedCase = '3g9230VqVs';
    expect(decodeCrockford32(mixedCase)).toBe(123456789012345n);
  });

  test('should map canonical Crockford characters', () => {
    // 'o' and 'O' map to 0
    expect(decodeCrockford32('o')).toBe(0n);
    expect(decodeCrockford32('O')).toBe(0n);

    // 'i', 'I', 'l', 'L' map to 1
    expect(decodeCrockford32('i')).toBe(1n);
    expect(decodeCrockford32('I')).toBe(1n);
    expect(decodeCrockford32('l')).toBe(1n);
    expect(decodeCrockford32('L')).toBe(1n);
  });

  test('should ignore hyphens during decoding', () => {
    expect(decodeCrockford32('3g9-230-vqv-s')).toBe(123456789012345n);
  });

  test('should reject invalid characters', () => {
    expect(() => decodeCrockford32('u')).toThrow();
    expect(() => decodeCrockford32('U')).toThrow();
    expect(() => decodeCrockford32('invalid!')).toThrow();
  });
});

describe('MID Bit Packing & Basics', () => {
  test('should pack fields into 64-bit ID correctly', () => {
    // Custom epoch: 2026-01-01T00:00:00Z (1767225600000 ms)
    // Custom time: 2026-01-01T00:00:05Z (1767225605000 ms) -> 5 seconds elapsed
    // Entropy: 42
    // Sequence: 3
    const epoch = 1767225600000;
    const timeProvider = () => 1767225605000;
    const entropyProvider = () => 42;

    const generator = new MID({
      epoch,
      entropyProvider,
      timeProvider
    });

    const id = generator.generate();
    const decoded = generator.decode(id);

    expect(decoded.entropy).toBe(42);
    expect(decoded.sequence).toBe(0); // Sequence starts at 0 for first ID
    expect(decoded.timestamp.getTime()).toBe(1767225605000);
  });

  test('should use default epoch of 2026-01-01T00:00:00Z', () => {
    // Default epoch is Jan 1, 2026 UTC = 1767225600000
    const timeProvider = () => 1767225600000 + 10000; // 10 seconds past 2026
    const generator = new MID({ timeProvider });
    const id = generator.generate();
    const decoded = generator.decode(id);

    expect(decoded.timestamp.getTime()).toBe(1767225610000);
  });

  test('should reuse entropy and increment sequence within the same second', () => {
    let entropyCalls = 0;
    const entropyProvider = () => {
      entropyCalls++;
      return 100;
    };
    const timeProvider = () => 1767225605000;

    const generator = new MID({
      entropyProvider,
      timeProvider
    });

    const id1 = generator.generate();
    const id2 = generator.generate();
    const id3 = generator.generate();

    const dec1 = generator.decode(id1);
    const dec2 = generator.decode(id2);
    const dec3 = generator.decode(id3);

    // Same entropy reused
    expect(dec1.entropy).toBe(100);
    expect(dec2.entropy).toBe(100);
    expect(dec3.entropy).toBe(100);

    // Sequence incremented
    expect(dec1.sequence).toBe(0);
    expect(dec2.sequence).toBe(1);
    expect(dec3.sequence).toBe(2);

    expect(entropyCalls).toBe(1);
  });

  test('should reset sequence and generate new entropy in a new second', () => {
    let mockTime = 1767225605000;
    let entropyVal = 100;
    const entropyProvider = () => entropyVal++;
    const timeProvider = () => mockTime;

    const generator = new MID({
      entropyProvider,
      timeProvider
    });

    const dec1 = generator.decode(generator.generate());
    expect(dec1.entropy).toBe(100);
    expect(dec1.sequence).toBe(0);

    // Advance clock to next second
    mockTime += 1000;

    const dec2 = generator.decode(generator.generate());
    expect(dec2.entropy).toBe(101); // new entropy
    expect(dec2.sequence).toBe(0); // sequence reset to 0
  });

  test('should throw error if system clock goes backwards', () => {
    let mockTime = 1767225605000;
    const generator = new MID({
      timeProvider: () => mockTime
    });

    generator.generate();

    // Clock drifts back
    mockTime -= 1000;
    expect(() => generator.generate()).toThrow(/Clock moved backwards/);
  });
});

describe('Entropy Rerolling and Limit Wait Mechanics', () => {
  test('should allow up to 3 rerolls (total 4 entropy values) per second before waiting', () => {
    let mockTime = 1767225605000;
    let entropyVal = 100;
    const entropyProvider = () => entropyVal++;
    const timeProvider = () => mockTime;

    const generator = new MID({
      entropyProvider,
      timeProvider
    });

    // 1st entropy roll (Val: 100) -> Sequence 0 to 7 (8 IDs)
    for (let i = 0; i < 8; i++) {
      const dec = generator.decode(generator.generate());
      expect(dec.entropy).toBe(100);
      expect(dec.sequence).toBe(i);
    }

    // 2nd entropy roll (Val: 101, Reroll 1) -> Sequence 0 to 7 (8 IDs)
    for (let i = 0; i < 8; i++) {
      const dec = generator.decode(generator.generate());
      expect(dec.entropy).toBe(101);
      expect(dec.sequence).toBe(i);
    }

    // 3rd entropy roll (Val: 102, Reroll 2) -> Sequence 0 to 7 (8 IDs)
    for (let i = 0; i < 8; i++) {
      const dec = generator.decode(generator.generate());
      expect(dec.entropy).toBe(102);
      expect(dec.sequence).toBe(i);
    }

    // 4th entropy roll (Val: 103, Reroll 3) -> Sequence 0 to 7 (8 IDs)
    for (let i = 0; i < 8; i++) {
      const dec = generator.decode(generator.generate());
      expect(dec.entropy).toBe(103);
      expect(dec.sequence).toBe(i);
    }

    let timeCallsInThisGenerate = 0;
    let generateCount = 0;

    const dynamicTimeProvider = () => {
      timeCallsInThisGenerate++;
      // Only advance clock in the spin loop of the 33rd generate call (0-indexed 32)
      if (generateCount === 32 && timeCallsInThisGenerate > 1) {
        mockTime = 1767225606000;
      }
      return mockTime;
    };

    const dynamicGenerator = new MID({
      entropyProvider,
      timeProvider: dynamicTimeProvider
    });

    const callGenerate = () => {
      timeCallsInThisGenerate = 0;
      const res = dynamicGenerator.generate();
      generateCount++;
      return res;
    };

    // Generate 32 IDs in the current second (1767225605000)
    for (let i = 0; i < 32; i++) {
      callGenerate();
    }

    // This 33rd generation will exceed rerolls, enter the spin loop,
    // trigger dynamicTimeProvider to advance the clock to 1767225606000,
    // and successfully return an ID in the next second.
    const lastId = callGenerate();
    const decLast = dynamicGenerator.decode(lastId);

    expect(decLast.timestamp.getTime()).toBe(1767225606000);
    expect(decLast.sequence).toBe(0);
    expect(decLast.entropy).toBe(108); // new second, new entropy
  });

  test('should handle asynchronous non-blocking waiting in generateAsync()', async () => {
    let mockTime = 1767225605500; // Middle of the second
    let entropyVal = 500;
    const entropyProvider = () => entropyVal++;
    const timeProvider = () => mockTime;

    const generator = new MID({
      entropyProvider,
      timeProvider
    });

    // Generate 32 IDs (4 entropy groups of 8)
    for (let i = 0; i < 32; i++) {
      await generator.generateAsync();
    }

    // Now, the 33rd ID will trigger an asynchronous wait because we are in the same second and out of rerolls.
    // The wait time is calculated as 1000 - (mockTime % 1000) = 500ms.
    // Let's verify that generateAsync() waits.
    // Since generator.generateAsync() will await a setTimeout, we can advance mockTime before the timeout finishes
    // or let it execute. Let's make sure it resolves properly.
    // We can simulate advancing the clock using a setTimeout in the test so that when the generator's setTimeout fires, the time has advanced.
    setTimeout(() => {
      mockTime = 1767225606000;
    }, 100);

    const startTime = Date.now();
    const id = await generator.generateAsync();
    const duration = Date.now() - startTime;

    const decoded = generator.decode(id);
    expect(decoded.timestamp.getTime()).toBe(1767225606000);
    expect(decoded.sequence).toBe(0);
    expect(decoded.entropy).toBe(504);
  });
});
