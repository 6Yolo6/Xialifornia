// XLPK 数据包加载：fetch + IndexedDB 离线缓存。主线程与 Worker 共用。
export type TA = Int16Array | Uint8Array | Uint16Array | Uint32Array | Float32Array;
export interface Pack { header: any; s: Record<string, any> }

const TYPES: Record<string, any> = { int16: Int16Array, uint8: Uint8Array, uint16: Uint16Array, uint32: Uint32Array, float32: Float32Array };

export function parsePack(buf: ArrayBuffer): Pack {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x4b504c58) throw new Error("不是 XLPK 数据包");
  const hl = dv.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl)));
  const base = 8 + hl;
  const s: Record<string, TA> = {};
  for (const k in header.sections) {
    const d = header.sections[k];
    s[k] = new TYPES[d.dtype](buf, base + d.offset, d.length);
  }
  return { header, s };
}

const dbPool = new Map<string, Promise<IDBDatabase>>();
function openDb(name: string): Promise<IDBDatabase> {
  let p = dbPool.get(name);
  if (p) return p;
  p = new Promise((res, rej) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains("kv")) r.result.createObjectStore("kv"); };
    r.onsuccess = () => {
      const db = r.result;
      db.onclose = () => dbPool.delete(name);
      res(db);
    };
    r.onerror = () => { dbPool.delete(name); rej(r.error); };
  });
  dbPool.set(name, p);
  return p;
}
export async function idbGet<T>(db: string, key: string): Promise<T | undefined> {
  try {
    const d = await openDb(db);
    return await new Promise((res) => {
      const q = d.transaction("kv").objectStore("kv").get(key);
      q.onsuccess = () => res(q.result as T);
      q.onerror = () => res(undefined);
    });
  } catch { return undefined; }
}
export async function idbSet(db: string, key: string, val: unknown): Promise<void> {
  try {
    const d = await openDb(db);
    await new Promise<void>((res) => {
      const tx = d.transaction("kv", "readwrite");
      tx.objectStore("kv").put(val, key);
      tx.oncomplete = () => res();
      tx.onerror = () => res();
    });
  } catch { /* 缓存失败不影响运行 */ }
}

// 以 city.json 的 generatedAt 作为缓存版本；数据重建后自动失效。
export async function fetchBuffer(base: string, file: string, version: string, cacheDb: string): Promise<ArrayBuffer> {
  const key = `${file}@${version}`;
  const hit = await idbGet<ArrayBuffer>(cacheDb, key);
  if (hit && hit.byteLength > 16) return hit;
  const r = await fetch(base + file);
  if (!r.ok) throw new Error(`加载 ${file} 失败（HTTP ${r.status}）。请先运行 tools/gis 数据管线。`);
  const buf = await r.arrayBuffer();
  idbSet(cacheDb, key, buf);
  return buf;
}
