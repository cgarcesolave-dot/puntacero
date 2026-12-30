import { zipSync, strToU8 } from 'fflate';

/** Foto cuya lectura corrigió el usuario, para entrenar un modelo más adelante. */
export interface Sample { jpeg: ArrayBuffer; meta: Record<string, unknown> }

function open(): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open('puntacero', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('samples', { autoIncrement: true });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((ok, no) => {
      const tx = db.transaction('samples', mode);
      const r = fn(tx.objectStore('samples'));
      tx.oncomplete = () => ok(r.result);
      tx.onabort = tx.onerror = () => no(tx.error);
    });
  } finally {
    db.close();
  }
}

export const samples = {
  add: (s: Sample) => run('readwrite', (o) => o.add(s)),
  count: () => run('readonly', (o) => o.count()),
  clear: () => run('readwrite', (o) => o.clear()),
  async zip(): Promise<File> {
    const all = await run<Sample[]>('readonly', (o) => o.getAll());
    const files: Record<string, Uint8Array> = {};
    const meta = all.map((s, i) => {
      const file = `${String(i + 1).padStart(4, '0')}.jpg`;
      files[file] = new Uint8Array(s.jpeg);
      return { file, ...s.meta };
    });
    files['etiquetas.json'] = strToU8(JSON.stringify(meta, null, 1));
    return new File([zipSync(files, { level: 0 }) as Uint8Array<ArrayBuffer>], 'puntacero-fotos.zip', { type: 'application/zip' });
  },
};
