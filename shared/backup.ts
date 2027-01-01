/** What the browser keeps for you, as one file. The phone access key is deliberately not included. */
const KEYS = /^(journal|watch|drawings|alerts|risk|theme|text|colours|toggles|marks|clock|style|symbol|source|tf|view|rule|exit|capital:(IN|US|GL)|cost:(IN|US|GL))$/;
const LISTS = new Set(['journal', 'alerts', 'toggles', 'drawn']);

export function makeBackup(entries: [string, string][]): string {
  return JSON.stringify({ app: 'sangam', version: 1, data: Object.fromEntries(entries.filter(([k]) => KEYS.test(k))) }, null, 2);
}

/** The entries to write back, or an error. A damaged file must not half-overwrite a good journal. */
export function readBackup(text: string): [string, string][] {
  const bad = () => new Error('That is not a Sangam backup file.');
  let file: any;
  try { file = JSON.parse(text); } catch { throw bad(); }
  if (file?.app !== 'sangam' || typeof file.data !== 'object' || !file.data) throw bad();
  return Object.entries(file.data as Record<string, unknown>).filter(([k]) => KEYS.test(k)).map(([k, v]) => {
    if (typeof v !== 'string') throw bad();
    if (LISTS.has(k)) {
      let list: unknown;
      try { list = JSON.parse(v); } catch { throw bad(); }
      if (!Array.isArray(list)) throw bad();
    }
    return [k, v];
  });
}
