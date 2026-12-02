/**
 * Runs the exact same VFS + stats pipeline the website uses, but in Node.
 * Handy for testing against a real database:
 *   node scripts/wrapped-cli.ts ~/.t3/userdata/statev2.sqlite [year]
 */
import { openSync, readSync, fstatSync, existsSync } from "node:fs";
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { installReadonlyVfs, cachedSource, withWal, VFS_NAME } from "../src/data/vfs.ts";
import { computeWrapped, type Db } from "../src/data/stats.ts";

const path = process.argv[2];
if (!path) {
  console.error("usage: node scripts/wrapped-cli.ts <statev2.sqlite> [year|all]");
  process.exit(1);
}
const yearArg = process.argv[3];
let bytesRead = 0;
function fileSource(file: string) {
  const fd = openSync(file, "r");
  const size = fstatSync(fd).size;
  return cachedSource(size, (offset, length) => {
    const buf = new Uint8Array(length);
    const n = readSync(fd, buf, 0, length, offset);
    bytesRead += n;
    return buf.subarray(0, n);
  });
}
const main = fileSource(path);
const walPath = `${path}-wal`;
const source = withWal(main, existsSync(walPath) ? fileSource(walPath) : null);
console.error(`WAL commits applied: ${source.walFrames}`);
const size = source.size;

const sqlite3 = await (sqlite3InitModule as (opts?: object) => ReturnType<typeof sqlite3InitModule>)({ print: () => {}, printErr: console.error });
const vfs = installReadonlyVfs(sqlite3);
vfs.register("state.sqlite", source);
const t0 = performance.now();
const oo = new sqlite3.oo1.DB({ filename: "file:state.sqlite?immutable=1", flags: "r", vfs: VFS_NAME });
const db: Db = {
  all: (sql, bind) => oo.exec({ sql, bind: bind as never, rowMode: "object", returnValue: "resultRows" }) as Record<string, unknown>[],
};
const year = yearArg === "all" ? null : yearArg ? Number(yearArg) : "latest";
const w = computeWrapped(db, year, (label, f) => process.stderr.write(`  ${(f * 100).toFixed(0).padStart(3)}% ${label}\n`));
console.log(JSON.stringify(w, null, 2));
console.error(`done in ${((performance.now() - t0) / 1000).toFixed(1)}s, read ${(bytesRead / 1048576).toFixed(0)} MB of ${(size / 1048576).toFixed(0)} MB`);
oo.close();
