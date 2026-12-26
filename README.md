![IDs that are short and unique. The ID 7c82b3q8, split into its time, randomness and counter](.github/banner.webp)

<h1 align="center">Mue Identifier</h1>

<p align="center">Short unique IDs: up to 64 bits, written in lowercase Crockford Base32.</p>

<p align="center">
  <a href="https://muetab.com">Website</a> ·
  <a href="https://discord.gg/zv8C9F8">Discord</a>
</p>

UUIDs are long and hard to read or type. These are around eight characters, sort by the second they were made in, and leave out letters that look like numbers.

## Installing

`@mue/mid` is on GitHub Packages, where only the Mue team can install it for now. Anyone else can clone this repository and run `bun run build`.

## Usage

```ts
import { MID } from '@mue/mid';

const mid = new MID();
const id = mid.generate(); // 7c82b3q8

mid.decode(id); // { timestamp: 2026-12-25T09:41:00.000Z, entropy: 477, sequence: 0, raw }
```

An ID holds the time in seconds, some randomness and a counter, and `decode` gives them back.

One generator makes up to 32 IDs a second. After that `generate()` blocks until the next second, and `generateAsync()` waits without blocking.

## Development

You need [Bun](https://bun.sh).

```bash
bun install
bun test        # tests
bun run build   # compiles to dist/
```

## Help and contributing

Ask questions and share ideas on [Discord](https://discord.gg/zv8C9F8). Found a bug? [Open an issue](https://github.com/mue/mid/issues). For a security problem, follow our [security policy](https://github.com/mue/.github/blob/main/SECURITY.md) instead.

Pull requests are welcome. Read the [contributing guidelines](https://github.com/mue/.github/blob/main/CONTRIBUTING.md) and our [Code of Conduct](https://github.com/mue/.github/blob/main/CODE_OF_CONDUCT.md) first.

## License

[MIT](LICENSE) © The Mue Authors
