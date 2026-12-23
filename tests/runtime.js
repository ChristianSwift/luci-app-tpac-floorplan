// The UI runs in a browser. Older CI distributions only expose these Web APIs via Node modules.
import { webcrypto } from 'node:crypto';
import { Duplex } from 'node:stream';
import { createInflateRaw } from 'node:zlib';

globalThis.crypto ??= webcrypto;
try {
  new DecompressionStream('deflate-raw');
} catch {
  const Native = globalThis.DecompressionStream;
  globalThis.DecompressionStream = class {
    constructor(format) {
      return format === 'deflate-raw' ? Duplex.toWeb(createInflateRaw()) : new Native(format);
    }
  };
}
