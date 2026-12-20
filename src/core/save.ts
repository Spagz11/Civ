/**
 * Saving and loading a running game.
 *
 * The simulation is a graph of objects: typed arrays, plain objects, arrays, maps, sets and a
 * few classes. A snapshot walks it from named roots (the colony, the people, the clock...) and
 * turns it into something the browser's structured clone can store in IndexedDB as is: class
 * instances become tagged plain objects, functions (event hooks) are left out, and references to
 * other roots become links. Shared objects stay shared and cycles survive, because structured
 * clone keeps object identity.
 *
 * Loading builds a fresh game from the same settings, then pours the snapshot back into its
 * live objects: each root keeps its event hooks, and everything else is replaced.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Cls = abstract new (...args: any[]) => object;

interface ClassTag {
  $c: number;
  f: Record<string, unknown>;
}
interface RootTag {
  $root: string;
}

const isTyped = (v: unknown): boolean => ArrayBuffer.isView(v) || v instanceof ArrayBuffer;

function isPlain(v: object): boolean {
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
}

/** Thrown when the snapshot meets an object it does not know how to save. */
export class SaveError extends Error {}

export class SaveCodec {
  constructor(
    /** Classes that may appear inside the state, in a fixed order (the index is saved). */
    private readonly classes: readonly Cls[],
  ) {}

  /** A structured-clone-safe copy of the roots' state. Typed arrays are shared, not copied. */
  snapshot(roots: Record<string, object>, only: readonly string[] = Object.keys(roots), skip: Set<object> = new Set()): Record<string, Record<string, unknown>> {
    const rootName = new Map<object, string>();
    for (const [k, v] of Object.entries(roots)) rootName.set(v, k);
    const memo = new Map<object, unknown>();
    const SKIP = Symbol('skip');

    const enc = (v: unknown, path: string): unknown => {
      if (v === null || typeof v !== 'object') {
        if (typeof v === 'function' || typeof v === 'symbol') return SKIP;
        return v;
      }
      if (isTyped(v)) return v;
      const root = rootName.get(v);
      if (root !== undefined) return { $root: root } satisfies RootTag;
      if (skip.has(v)) return SKIP;
      if (memo.has(v)) return memo.get(v);
      if (Array.isArray(v)) {
        const out: unknown[] = [];
        memo.set(v, out);
        for (let k = 0; k < v.length; k++) {
          const e = enc(v[k], path);
          out.push(e === SKIP ? null : e);
        }
        return out;
      }
      if (v instanceof Map) {
        const out = new Map();
        memo.set(v, out);
        for (const [k, x] of v) {
          const e = enc(x, path);
          if (e !== SKIP) out.set(enc(k, path), e);
        }
        return out;
      }
      if (v instanceof Set) {
        const out = new Set();
        memo.set(v, out);
        for (const x of v) {
          const e = enc(x, path);
          if (e !== SKIP) out.add(e);
        }
        return out;
      }
      const fields: Record<string, unknown> = {};
      let out: unknown = fields;
      if (!isPlain(v)) {
        const c = this.classes.findIndex((k) => v.constructor === k);
        if (c < 0) throw new SaveError(`Cannot save a ${v.constructor?.name ?? 'thing'} at ${path}`);
        out = { $c: c, f: fields } satisfies ClassTag;
      }
      memo.set(v, out);
      for (const [k, x] of Object.entries(v)) {
        const e = enc(x, `${path}.${k}`);
        if (e !== SKIP) fields[k] = e;
      }
      return out;
    };

    const out: Record<string, Record<string, unknown>> = {};
    for (const name of only) {
      const obj = roots[name];
      const fields: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(obj)) {
        const e = enc(x, `${name}.${k}`);
        if (e !== SKIP) fields[k] = e;
      }
      out[name] = fields;
    }
    return out;
  }

  /** Pours a snapshot back into live roots. Roots missing from the snapshot are left alone. */
  restore(saved: Record<string, Record<string, unknown>>, roots: Record<string, object>): void {
    const memo = new Map<unknown, unknown>();
    const isTag = (e: object, key: string): boolean => Object.prototype.hasOwnProperty.call(e, key);

    /** Decodes e, reusing the live value in its place when it is the same kind of thing. */
    const dec = (e: unknown, live: unknown): unknown => {
      if (e === null || typeof e !== 'object') return e;
      if (isTyped(e)) {
        // Copy into the live array when it fits, so anyone holding it sees the change.
        if (ArrayBuffer.isView(live) && ArrayBuffer.isView(e) && live.constructor === e.constructor && (live as Uint8Array).length === (e as Uint8Array).length) {
          (live as Uint8Array).set(e as Uint8Array);
          return live;
        }
        return e;
      }
      if (memo.has(e)) return memo.get(e);
      if (!Array.isArray(e) && !(e instanceof Map) && !(e instanceof Set) && isTag(e, '$root')) {
        const r = roots[(e as RootTag).$root];
        if (!r) throw new SaveError(`Unknown root ${(e as RootTag).$root}`);
        return r;
      }
      if (Array.isArray(e)) {
        const out: unknown[] = [];
        memo.set(e, out);
        for (const x of e) out.push(dec(x, undefined));
        return out;
      }
      if (e instanceof Map) {
        const out = new Map();
        memo.set(e, out);
        for (const [k, x] of e) out.set(dec(k, undefined), dec(x, undefined));
        return out;
      }
      if (e instanceof Set) {
        const out = new Set();
        memo.set(e, out);
        for (const x of e) out.add(dec(x, undefined));
        return out;
      }
      if (isTag(e, '$c')) {
        const tag = e as ClassTag;
        const cls = this.classes[tag.$c];
        if (!cls) throw new SaveError(`Unknown class ${tag.$c}`);
        const target = live instanceof cls && live.constructor === cls ? (live as Record<string, unknown>) : (Object.create(cls.prototype) as Record<string, unknown>);
        memo.set(e, target);
        fill(target, tag.f);
        return target;
      }
      const target = live && typeof live === 'object' && !Array.isArray(live) && !isTyped(live) && isPlain(live) ? (live as Record<string, unknown>) : {};
      memo.set(e, target);
      fill(target, e as Record<string, unknown>);
      return target;
    };

    /** Sets every saved field; drops live data fields the save does not have, but keeps hooks. */
    const fill = (target: Record<string, unknown>, fields: Record<string, unknown>): void => {
      for (const k of Object.keys(target)) {
        if (!(k in fields) && typeof target[k] !== 'function') delete target[k];
      }
      for (const [k, x] of Object.entries(fields)) target[k] = dec(x, target[k]);
    };

    for (const [name, fields] of Object.entries(saved)) {
      const live = roots[name] as Record<string, unknown> | undefined;
      if (!live) continue;
      for (const [k, x] of Object.entries(fields)) live[k] = dec(x, live[k]);
    }
  }
}

// ---------- storage ----------

const DB = 'sandboxciv';
const STORE = 'saves';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** What the start menu shows about a saved game. */
export interface SaveMeta {
  name: string;
  date: string;
  people: number;
  savedAt: number;
}

export interface SaveFile {
  version: number;
  meta: SaveMeta;
  settings: unknown;
  state: unknown;
}

export const SAVE_VERSION = 1;

let askedPersist = false;

export async function writeSave(slot: string, file: SaveFile): Promise<void> {
  // Ask the browser to keep our storage, so iOS does not clear the save after a quiet week.
  if (!askedPersist) {
    askedPersist = true;
    void navigator.storage?.persist?.().catch(() => false);
  }
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      // The put clones everything now, so the game can carry on changing it.
      tx.objectStore(STORE).put(file, slot);
      tx.objectStore(STORE).put(file.meta, `${slot}:meta`);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

async function get<T>(key: string): Promise<T | undefined> {
  const db = await openDb();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export async function readSave(slot: string): Promise<SaveFile | undefined> {
  const f = await get<SaveFile>(slot);
  return f && f.version === SAVE_VERSION ? f : undefined;
}

export async function readSaveMeta(slot: string): Promise<SaveMeta | undefined> {
  try {
    return await get<SaveMeta>(`${slot}:meta`);
  } catch {
    return undefined;
  }
}

export async function deleteSave(slot: string): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(slot);
      tx.objectStore(STORE).delete(`${slot}:meta`);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } finally {
    db.close();
  }
}
