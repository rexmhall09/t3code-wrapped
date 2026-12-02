/**
 * A tiny, strictly read-only SQLite VFS that pulls pages straight out of a
 * user-provided byte source (a File in the browser, a file descriptor in Node).
 *
 * Why: T3 Code's state database is routinely 1–2 GB. Loading it into memory
 * (sql.js / sqlite3_deserialize) would crash most tabs, and copying it into
 * OPFS would duplicate gigabytes on disk. Instead SQLite asks for exactly the
 * pages it needs and we serve them lazily through a small chunk cache.
 *
 * Nothing here can write: every mutating callback fails, the file is reported
 * as immutable, and WAL mode is patched out of the header so SQLite never
 * looks for (or tries to create) -wal / -shm side files.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface ByteSource {
  /** Total size in bytes. */
  readonly size: number;
  /** Synchronously read `length` bytes at `offset`. May return fewer at EOF. */
  read(offset: number, length: number): Uint8Array;
}

export const VFS_NAME = "t3wrapped-readonly";

interface OpenFile {
  source: ByteSource;
}

export interface ReadonlyVfs {
  register(path: string, source: ByteSource): void;
  unregister(path: string): void;
  /** Last I/O error thrown by a source, if any (useful for friendly messages). */
  lastError(): unknown;
}

let installed: ReadonlyVfs | null = null;

export function installReadonlyVfs(sqlite3: any): ReadonlyVfs {
  if (installed) return installed;
  const { capi, wasm } = sqlite3;
  const sources = new Map<string, ByteSource>();
  const openFiles = new Map<number, OpenFile>();
  let lastErr: unknown = null;

  const key = (p: unknown) => Number(p);

  const io = {
    xClose(pFile: number) {
      openFiles.delete(key(pFile));
      return 0;
    },
    xRead(pFile: number, pDest: number, n: number, offset64: bigint | number) {
      const f = openFiles.get(key(pFile));
      if (!f) return capi.SQLITE_IOERR;
      const offset = Number(offset64);
      const dest = Number(pDest);
      try {
        const bytes = f.source.read(offset, n);
        const heap: Uint8Array = wasm.heap8u();
        heap.set(bytes, dest);
        // Bytes 18/19 of the header are the read/write format versions.
        // 2 = WAL. Pretend it's a rollback-journal DB so SQLite reads the main
        // file directly and never touches -wal/-shm.
        if (offset < 20 && offset + bytes.length > 18) {
          for (const at of [18, 19]) {
            const rel = at - offset;
            if (rel >= 0 && rel < bytes.length && heap[dest + rel] === 2) heap[dest + rel] = 1;
          }
        }
        if (bytes.length < n) {
          heap.fill(0, dest + bytes.length, dest + n);
          return capi.SQLITE_IOERR_SHORT_READ;
        }
        return 0;
      } catch (e) {
        lastErr = e;
        return capi.SQLITE_IOERR_READ;
      }
    },
    xWrite() {
      return capi.SQLITE_READONLY;
    },
    xTruncate() {
      return capi.SQLITE_READONLY;
    },
    xSync() {
      return 0;
    },
    xFileSize(pFile: number, pSz64: number) {
      const f = openFiles.get(key(pFile));
      if (!f) return capi.SQLITE_IOERR;
      wasm.poke64(pSz64, BigInt(f.source.size));
      return 0;
    },
    xLock() {
      return 0;
    },
    xUnlock() {
      return 0;
    },
    xCheckReservedLock(_pFile: number, pOut: number) {
      wasm.poke32(pOut, 0);
      return 0;
    },
    xFileControl() {
      return capi.SQLITE_NOTFOUND;
    },
    xSectorSize() {
      return 4096;
    },
    xDeviceCharacteristics() {
      return capi.SQLITE_IOCAP_IMMUTABLE;
    },
  };

  const ioStruct = new capi.sqlite3_io_methods();
  ioStruct.$iVersion = 1;
  sqlite3.vfs.installVfs({ io: { struct: ioStruct, methods: io } });

  const vfsStruct = new capi.sqlite3_vfs();
  const pDefault = capi.sqlite3_vfs_find(null);
  const defaultVfs = pDefault ? new capi.sqlite3_vfs(pDefault) : null;
  vfsStruct.$iVersion = 2;
  vfsStruct.$szOsFile = capi.sqlite3_file.structInfo.sizeof;
  vfsStruct.$mxPathname = 1024;
  vfsStruct.addOnDispose((vfsStruct.$zName = wasm.allocCString(VFS_NAME)));
  if (defaultVfs) {
    vfsStruct.$xRandomness = defaultVfs.$xRandomness;
    vfsStruct.$xCurrentTime = defaultVfs.$xCurrentTime;
    vfsStruct.$xCurrentTimeInt64 = defaultVfs.$xCurrentTimeInt64;
    defaultVfs.dispose();
  }

  const vfsMethods: Record<string, (...args: any[]) => number> = {
    xOpen(_pVfs: number, zName: number, pFile: number, _flags: number, pOutFlags: number) {
      const name = zName ? wasm.cstrToJs(zName) : "";
      const source = sources.get(name);
      // Only registered main databases can be opened. Journals, WALs and temp
      // files are refused, which is exactly what we want for a read-only view.
      if (!source) return capi.SQLITE_CANTOPEN;
      openFiles.set(key(pFile), { source });
      const sq3File = new capi.sqlite3_file(pFile);
      sq3File.$pMethods = ioStruct.pointer;
      sq3File.dispose();
      if (pOutFlags) wasm.poke32(pOutFlags, capi.SQLITE_OPEN_READONLY);
      return 0;
    },
    xDelete() {
      return capi.SQLITE_READONLY;
    },
    xAccess(_pVfs: number, zName: number, _flags: number, pOut: number) {
      const name = wasm.cstrToJs(zName);
      wasm.poke32(pOut, sources.has(name) ? 1 : 0);
      return 0;
    },
    xFullPathname(_pVfs: number, zName: number, nOut: number, pOut: number) {
      return wasm.cstrncpy(pOut, zName, nOut) < nOut ? 0 : capi.SQLITE_CANTOPEN;
    },
    xSleep() {
      return 0;
    },
    xGetLastError() {
      return 0;
    },
  };
  if (!vfsStruct.$xRandomness) {
    vfsMethods.xRandomness = (_pVfs: number, nOut: number, pOut: number) => {
      const heap: Uint8Array = wasm.heap8u();
      const bytes = crypto.getRandomValues(new Uint8Array(nOut));
      heap.set(bytes, Number(pOut));
      return nOut;
    };
  }
  if (!vfsStruct.$xCurrentTime) {
    vfsMethods.xCurrentTime = (_pVfs: number, pOut: number) => {
      wasm.poke(pOut, 2440587.5 + Date.now() / 864e5, "double");
      return 0;
    };
  }
  sqlite3.vfs.installVfs({ vfs: { struct: vfsStruct, methods: vfsMethods } });

  installed = {
    register(path, source) {
      lastErr = null;
      sources.set(path, source);
    },
    unregister(path) {
      sources.delete(path);
    },
    lastError() {
      return lastErr;
    },
  };
  return installed;
}

/**
 * Wraps a synchronous random-access reader with an LRU chunk cache so that
 * SQLite's many small page reads turn into a few large sequential ones.
 */
export function cachedSource(
  size: number,
  readRaw: (offset: number, length: number) => Uint8Array,
  chunkSize = 1 << 16,
  maxChunks = 1536,
): ByteSource {
  const cache = new Map<number, Uint8Array>();
  const getChunk = (index: number): Uint8Array => {
    const hit = cache.get(index);
    if (hit) {
      cache.delete(index);
      cache.set(index, hit);
      return hit;
    }
    const start = index * chunkSize;
    const chunk = readRaw(start, Math.min(chunkSize, size - start));
    cache.set(index, chunk);
    if (cache.size > maxChunks) {
      const oldest = cache.keys().next().value as number;
      cache.delete(oldest);
    }
    return chunk;
  };
  return {
    size,
    read(offset, length) {
      const end = Math.min(offset + length, size);
      if (offset >= end) return new Uint8Array(0);
      const out = new Uint8Array(end - offset);
      let pos = offset;
      while (pos < end) {
        const index = Math.floor(pos / chunkSize);
        const chunk = getChunk(index);
        const within = pos - index * chunkSize;
        const take = Math.min(chunk.length - within, end - pos);
        if (take <= 0) break;
        out.set(chunk.subarray(within, within + take), pos - offset);
        pos += take;
      }
      return pos === end ? out : out.subarray(0, pos - offset);
    },
  };
}

/**
 * Overlays a SQLite write-ahead log on top of the main database file.
 *
 * While T3 Code is running, recent writes live in `statev2.sqlite-wal` and
 * the main file may even be mid-checkpoint, so reading it alone can look
 * corrupt. This implements the reader side of the WAL format
 * (https://www.sqlite.org/fileformat.html#the_write_ahead_log): frames are
 * accepted only while their salts match and the running checksum verifies,
 * and only up to the last commit frame.
 */
export function withWal(main: ByteSource, wal: ByteSource | null): ByteSource & { walFrames: number } {
  if (!wal || wal.size < 32) return Object.assign(main, { walFrames: 0 });
  const hdr = wal.read(0, 32);
  const view = new DataView(hdr.buffer, hdr.byteOffset, hdr.byteLength);
  const magic = view.getUint32(0);
  if (magic !== 0x377f0682 && magic !== 0x377f0683) return Object.assign(main, { walFrames: 0 });
  const littleEndianChecksums = magic === 0x377f0682;
  const pageSize = view.getUint32(8) === 1 ? 65536 : view.getUint32(8);
  const salt1 = view.getUint32(16);
  const salt2 = view.getUint32(20);
  if (pageSize < 512 || pageSize > 65536 || (pageSize & (pageSize - 1)) !== 0) return Object.assign(main, { walFrames: 0 });

  let s0 = 0;
  let s1 = 0;
  const checksum = (bytes: Uint8Array) => {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i < bytes.length; i += 8) {
      s0 = (s0 + dv.getUint32(i, littleEndianChecksums) + s1) >>> 0;
      s1 = (s1 + dv.getUint32(i + 4, littleEndianChecksums) + s0) >>> 0;
    }
  };
  checksum(hdr.subarray(0, 24));
  if (s0 !== view.getUint32(24) || s1 !== view.getUint32(28)) return Object.assign(main, { walFrames: 0 });

  const frameSize = 24 + pageSize;
  const committed = new Map<number, number>(); // page number -> frame data offset
  const pending = new Map<number, number>();
  let dbPages = 0;
  let frames = 0;
  for (let off = 32; off + frameSize <= wal.size; off += frameSize) {
    const frame = wal.read(off, frameSize);
    if (frame.length < frameSize) break;
    const fv = new DataView(frame.buffer, frame.byteOffset, 24);
    if (fv.getUint32(8) !== salt1 || fv.getUint32(12) !== salt2) break;
    checksum(frame.subarray(0, 8));
    checksum(frame.subarray(24));
    if (s0 !== fv.getUint32(16) || s1 !== fv.getUint32(20)) break;
    const pgno = fv.getUint32(0);
    pending.set(pgno, off + 24);
    const commitSize = fv.getUint32(4);
    if (commitSize > 0) {
      for (const [p, o] of pending) committed.set(p, o);
      pending.clear();
      dbPages = commitSize;
      frames++;
    }
  }
  if (committed.size === 0) return Object.assign(main, { walFrames: 0 });

  const size = dbPages * pageSize;
  return {
    size,
    walFrames: frames,
    read(offset, length) {
      const end = Math.min(offset + length, size);
      if (offset >= end) return new Uint8Array(0);
      const out = new Uint8Array(end - offset);
      let pos = offset;
      while (pos < end) {
        const pgno = Math.floor(pos / pageSize) + 1;
        const within = pos % pageSize;
        const take = Math.min(pageSize - within, end - pos);
        const walOff = committed.get(pgno);
        const bytes = walOff != null ? wal.read(walOff + within, take) : main.read(pos, take);
        out.set(bytes.subarray(0, take), pos - offset);
        pos += take;
      }
      return out;
    },
  };
}
