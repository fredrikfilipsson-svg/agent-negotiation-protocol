// The lock's memory: one file that only grows. A line is on the disk before its message leaves the computer.
import { closeSync, existsSync, fsyncSync, ftruncateSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { sha } from "./wire.js";

const syncFolder = (path) => {
  if (process.platform === "win32") return; // Windows has no such call and does not need it
  const fd = openSync(path, "r");
  try { fsyncSync(fd); } finally { closeSync(fd); }
};

/** Whole file or nothing, readable by the owner alone. */
export function writePrivate(path, text) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const draft = `${path}.${process.pid}.draft`;
  const fd = openSync(draft, "w", 0o600);
  try { writeFileSync(fd, text); fsyncSync(fd); } finally { closeSync(fd); }
  renameSync(draft, path);
  syncFolder(dirname(path));
}

/** Reads the log and opens it for more. Only a torn last line, which never led to a message, is dropped. */
export function openLog(path) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const bytes = existsSync(path) ? readFileSync(path) : Buffer.alloc(0);
  const entries = [];
  let chain = "", good = 0;
  while (good < bytes.length) {
    const end = bytes.indexOf(10, good);
    const line = end < 0 ? null : bytes.subarray(good, end).toString("utf8");
    const mark = line?.slice(0, 43), text = line?.slice(44);
    if (line === null || mark !== sha(chain + "\n" + text)) {
      if (end < 0 || end === bytes.length - 1) break;
      throw new Error(`${path} is damaged at entry ${entries.length + 1}. Bring back a copy, then run: negotiation-lock restored`);
    }
    entries.push(JSON.parse(text));
    chain = mark;
    good = end + 1;
  }
  if (bytes.length > good) { // through a door of its own: Windows does not shorten a file that is open for adding
    const cut = openSync(path, "r+");
    try { ftruncateSync(cut, good); fsyncSync(cut); } finally { closeSync(cut); }
  }
  const fd = openSync(path, "a", 0o600);
  syncFolder(dirname(path));
  let broken = false;
  return {
    entries,
    append(entry) {
      if (broken) throw new Error("The disk refused an entry earlier. Start the lock again.");
      const text = JSON.stringify(entry), mark = sha(chain + "\n" + text), line = Buffer.from(`${mark} ${text}\n`);
      broken = true; // until the line is safely down
      let done = 0;
      while (done < line.length) done += writeSync(fd, line, done);
      fsyncSync(fd);
      broken = false;
      chain = mark;
    },
    close: () => closeSync(fd),
  };
}

// In a container a new process often gets the number of the one that died, so our own number in the file means nothing.
const claimed = new Set();

/** One lock at a time for one folder. */
export function claimFolder(folder) {
  if (claimed.has(folder)) throw new Error(`Another lock already uses ${folder}.`);
  const path = join(folder, "running");
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      writeFileSync(path, String(process.pid), { flag: "wx", mode: 0o600 });
      claimed.add(folder);
      return () => { claimed.delete(folder); try { if (readFileSync(path, "utf8") === String(process.pid)) unlinkSync(path); } catch { /* already gone */ } };
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      const pid = Number(readFileSync(path, "utf8"));
      if (pid && pid !== process.pid && isAlive(pid)) throw new Error(`Another lock (process ${pid}) already uses ${folder}.`);
      unlinkSync(path);
    }
  }
  throw new Error(`Another lock is starting in ${folder}.`);
}
const isAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
