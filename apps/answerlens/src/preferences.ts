type LocalReadingDefaults = Record<string,string>;

function localDefaults():LocalReadingDefaults|undefined {
  return (globalThis as typeof globalThis & {__answerlensLocalDefaults?:LocalReadingDefaults}).__answerlensLocalDefaults;
}

export function localReadingDefault(key:string) {
  return localDefaults()?.[key] ?? null;
}

export function readingPreference(key:string) {
  return localStorage.getItem(key) ?? localReadingDefault(key);
}
