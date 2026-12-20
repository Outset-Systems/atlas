
import { decodeTable } from './admin-model.js';

const URL_ADMIN = new URL('../geo/world-admin.json', import.meta.url).href;
let table = null;
let pending = null;

export function adminTable() {
  if (!pending) {
    pending = (async () => {
      const res = await fetch(URL_ADMIN);
      if (!res.ok) return null;
      table = decodeTable(await res.json());
      return table;
    })().catch(() => null);
  }
  return pending;
}

export const adminNow = () => table;
