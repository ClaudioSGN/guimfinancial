import { supabase } from "@/lib/supabaseClient";
import { parseStoredEntry, validEntry, type DollarEntry } from "./ledger";

const DB = "guimfinancial-dollars";
const STORE = "entries";
const MIGRATION_PREFIX = "guimfinancial:dollars-cloud-migrated:";
export const DOLLARS_CHANGED = "guimfinancial:dollars-changed";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("Browser storage is unavailable"));
      return;
    }
    const request = indexedDB.open(DB, 1);
    let blocked = false;
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(STORE, { keyPath: ["userId", "id"] });
      store.createIndex("userId", "userId");
    };
    request.onsuccess = () => {
      if (blocked) { request.result.close(); return; }
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error ?? new Error("Browser storage is unavailable"));
    request.onblocked = () => { blocked = true; reject(new Error("Storage is busy")); };
  });
}

function notifyDollarChange() {
  try {
    if (typeof window !== "undefined") window.dispatchEvent(new Event(DOLLARS_CHANGED));
  } catch { /* Notifications must not turn a committed save into an error. */ }
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const channel = new BroadcastChannel(DOLLARS_CHANGED);
      channel.postMessage("changed");
      channel.close();
    }
  } catch { /* A notification failure must not turn a committed save into an error. */ }
}

async function localTransaction<T>(userId: string, mode: IDBTransactionMode, work: (store: IDBObjectStore, done: (value: T) => void, fail: (error: unknown) => void) => void): Promise<T> {
  if (!userId) throw new Error("Sign in to access dollar entries");
  const db = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      let result: T;
      let failure: unknown;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure ?? tx.error ?? new Error("Storage operation cancelled"));
      const fail = (error: unknown) => {
        failure = error;
        try { tx.abort(); } catch { reject(error); }
      };
      try { work(tx.objectStore(STORE), (value) => { result = value; }, fail); }
      catch (error) { fail(error); }
    });
  } finally { db.close(); }
}

async function readLocalEntries(userId: string) {
  const rows = await localTransaction<unknown[]>(userId, "readonly", (store, done) => {
    const request = store.index("userId").getAll(IDBKeyRange.only(userId));
    request.onsuccess = () => done(request.result);
  });
  return rows.map(parseStoredEntry);
}

async function clearLocalEntries(userId: string) {
  await localTransaction<void>(userId, "readwrite", (store) => {
    const cursor = store.index("userId").openCursor(IDBKeyRange.only(userId));
    cursor.onsuccess = () => {
      if (cursor.result) {
        cursor.result.delete();
        cursor.result.continue();
      }
    };
  });
}

function parseRemoteEntry(row: unknown): DollarEntry {
  if (!row || typeof row !== "object") throw new Error("Invalid dollar entry");
  const value = row as { id?: unknown; entry_date?: unknown; usd_amount?: unknown };
  return parseStoredEntry({
    id: value.id,
    date: value.entry_date,
    usd: typeof value.usd_amount === "string" || typeof value.usd_amount === "number" ? String(value.usd_amount) : value.usd_amount,
  });
}

async function readRemoteEntries(userId: string) {
  const { data, error } = await supabase
    .from("dollar_entries")
    .select("id, entry_date, usd_amount")
    .eq("user_id", userId)
    .order("entry_date", { ascending: false })
    .order("id", { ascending: false });
  if (error) throw error;
  return (data ?? []).map(parseRemoteEntry);
}

async function migrateLocalEntries(userId: string, remote: DollarEntry[]) {
  if (typeof window === "undefined") return false;
  const marker = `${MIGRATION_PREFIX}${userId}`;
  if (window.localStorage.getItem(marker) === "true") return false;

  let local: DollarEntry[];
  try {
    local = await readLocalEntries(userId);
  } catch {
    // Cloud storage remains usable when IndexedDB is unavailable.
    return false;
  }

  const remoteIds = new Set(remote.map(entry => entry.id));
  const missing = local.filter(entry => !remoteIds.has(entry.id));
  if (missing.length) {
    const { error } = await supabase.from("dollar_entries").upsert(
      missing.map(entry => ({
        user_id: userId,
        id: entry.id,
        entry_date: entry.date,
        usd_amount: entry.usd,
        updated_at: new Date().toISOString(),
      })),
      { onConflict: "user_id,id", ignoreDuplicates: true },
    );
    if (error) throw error;
  }
  window.localStorage.setItem(marker, "true");
  return missing.length > 0;
}

export async function readEntries(userId: string) {
  if (!userId) throw new Error("Sign in to access dollar entries");
  const remote = await readRemoteEntries(userId);
  return await migrateLocalEntries(userId, remote) ? readRemoteEntries(userId) : remote;
}

export async function saveEntry(userId: string, entry: DollarEntry) {
  if (!userId) throw new Error("Sign in to access dollar entries");
  if (!validEntry(entry)) throw new Error("Invalid entry");
  const { error } = await supabase.from("dollar_entries").upsert({
    user_id: userId,
    id: entry.id,
    entry_date: entry.date,
    usd_amount: entry.usd,
    updated_at: new Date().toISOString(),
  }, { onConflict: "user_id,id" });
  if (error) throw error;
  notifyDollarChange();
}

export async function deleteEntry(userId: string, id: string) {
  if (!userId) throw new Error("Sign in to access dollar entries");
  const { error } = await supabase.from("dollar_entries").delete().eq("user_id", userId).eq("id", id);
  if (error) throw error;
  notifyDollarChange();
}

export async function clearEntries(userId: string) {
  if (!userId) throw new Error("Sign in to access dollar entries");
  const { error } = await supabase.from("dollar_entries").delete().eq("user_id", userId);
  if (error && !["42P01", "PGRST205"].includes(error.code ?? "")) throw error;
  try { await clearLocalEntries(userId); } catch { /* Local cleanup is best effort after the cloud delete. */ }
  if (typeof window !== "undefined") window.localStorage.removeItem(`${MIGRATION_PREFIX}${userId}`);
  notifyDollarChange();
}
