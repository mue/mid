<h1 align="center">Mue Identifier</h1>

<p align="center">Short unique IDs: up to 64 bits, written in lowercase Crockford Base32.</p>

<p align="center">
  <a href="https://muetab.com">Website</a> ·
  <a href="https://discord.gg/zv8C9F8">Discord</a>
</p>

## Using it

```ts
import { MID } from '@mue/mid';

const mid = new MID();
const id = mid.generate();
```

An ID holds the time in seconds, some randomness and a counter. `mid.decode(id)` gives them back.

One generator makes up to 32 IDs a second. After that `generate()` blocks until the next second, and `generateAsync()` waits without blocking.

## Development

```bash
bun install
bun test
bun run build
```

## Contributing

Read the [contributing guidelines](https://github.com/mue/.github/blob/main/CONTRIBUTING.md) and [Code of Conduct](https://github.com/mue/.github/blob/main/CODE_OF_CONDUCT.md). For help, join us on [Discord](https://discord.gg/zv8C9F8).

## License

[MIT](LICENSE)
