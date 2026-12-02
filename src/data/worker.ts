/// <reference lib="webworker" />
/**
 * Runs SQLite (WebAssembly) off the main thread. Files are read with
 * FileReaderSync straight from the user's disk; nothing is ever sent over the
 * network.
 */
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { cachedSource, installReadonlyVfs, withWal, VFS_NAME } from "./vfs";
import { computeWrapped, NotT3CodeError, type Db, type Wrapped } from "./stats";

export type WorkerRequest = { type: "compute"; db: File; wal: File | null; year: number | null | "latest" };
export type WorkerResponse =
  | { type: "progress"; label: string; fraction: number }
  | { type: "done"; wrapped: Wrapped }
  | { type: "error"; code: "not-t3" | "changed" | "corrupt" | "unknown"; message: string };

declare const self: DedicatedWorkerGlobalScope;

const post = (msg: WorkerResponse) => self.postMessage(msg);

let sqlitePromise: ReturnType<typeof sqlite3InitModule> | null = null;
const loadSqlite = () => (sqlitePromise ??= (sqlite3InitModule as (opts?: object) => ReturnType<typeof sqlite3InitModule>)({ print: () => {}, printErr: () => {} }));

function fileSource(file: File) {
  const reader = new FileReaderSync();
  return cachedSource(file.size, (offset, length) => new Uint8Array(reader.readAsArrayBuffer(file.slice(offset, offset + length))));
}

let counter = 0;

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  if (req?.type !== "compute") return;
  const name = `db-${++counter}.sqlite`;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let oo: any = null;
  let vfs: ReturnType<typeof installReadonlyVfs> | null = null;
  try {
    post({ type: "progress", label: "Warming up SQLite", fraction: 0.01 });
    const sqlite3 = await loadSqlite();
    vfs = installReadonlyVfs(sqlite3);
    const source = withWal(fileSource(req.db), req.wal ? fileSource(req.wal) : null);
    vfs.register(name, source);
    oo = new sqlite3.oo1.DB({ filename: `file:${name}?immutable=1`, flags: "r", vfs: VFS_NAME });
    const db: Db = {
      all: (sql, bind) => oo.exec({ sql, bind, rowMode: "object", returnValue: "resultRows" }),
    };
    const wrapped = computeWrapped(db, req.year, (label, fraction) => post({ type: "progress", label, fraction }));
    post({ type: "done", wrapped });
  } catch (e) {
    const ioErr = vfs?.lastError() as { name?: string } | null;
    const msg = e instanceof Error ? e.message : String(e);
    if (e instanceof NotT3CodeError) post({ type: "error", code: "not-t3", message: msg });
    else if (ioErr && (ioErr.name === "NotReadableError" || ioErr.name === "NotFoundError"))
      post({ type: "error", code: "changed", message: "The file changed while it was being read." });
    else if (/CORRUPT|malformed|NOTADB|not a database/i.test(msg)) post({ type: "error", code: "corrupt", message: msg });
    else post({ type: "error", code: "unknown", message: msg });
  } finally {
    try {
      oo?.close();
    } catch {
      /* ignore */
    }
    vfs?.unregister(name);
  }
};
