// Communication Calendar — the Firestore reads and writes (2026-12-21). The rules are in communication-calendar.model.ts.
//
// - Reads come FROM THE SERVER: offline they fail (the screen says so) instead of showing an empty month. Only the app bar's
//   widget listens (watchDay): it can stay open for hours.
// - Both saves are transactions: they look at what is stored now, so another admin's work is never overwritten.
// - The categories doc is written by the first save (a day or the list), never by just opening the screen.
import {
  Firestore, collection, doc, getDocFromServer, getDocsFromServer, limit, onSnapshot, query, runTransaction, serverTimestamp, where,
} from '@angular/fire/firestore';
import {
  CALENDAR_COLLECTION, CATEGORIES_COLLECTION, CATEGORIES_DOC, Category, DayEntry, DayPlan, STARTER_CATEGORIES, contentOf,
  mergeCategories, parseCategories, parseEntry, sameContent,
} from './communication-calendar.model';

const categoriesRef = (fs: Firestore) => doc(fs, CATEGORIES_COLLECTION, CATEGORIES_DOC);

export const newCategoryId = (fs: Firestore): string => doc(collection(fs, CATEGORIES_COLLECTION)).id;
export const newEntryId = (fs: Firestore): string => doc(collection(fs, CALENDAR_COLLECTION)).id;

export async function readCategories(fs: Firestore): Promise<Category[]> {
  const snap = await getDocFromServer(categoriesRef(fs));
  return parseCategories(snap.exists() ? snap.data() : null);
}

/** Everything with from ≤ date ≤ to. */
export async function readEntries(fs: Firestore, from: string, to: string): Promise<DayEntry[]> {
  const snap = await getDocsFromServer(query(collection(fs, CALENDAR_COLLECTION), where('date', '>=', from), where('date', '<=', to)));
  return snap.docs.map(d => parseEntry(d.id, d.data())).filter((e): e is DayEntry => !!e);
}

/**
 * One day, live, with the categories: `next` runs again whenever anyone changes either. `fail`: not readable, or offline (the
 * listeners stay on and `next` runs when the connection is back). Returns what stops it.
 */
export function watchDay(fs: Firestore, date: string, next: (entries: DayEntry[], categories: Category[]) => void, fail: () => void): () => void {
  let entries: DayEntry[] | null = null;
  let categories: Category[] | null = null;
  const show = () => { if (entries && categories) next(entries, categories); };
  // "nothing there" that comes from the cache only means we are offline
  const live = { includeMetadataChanges: true };
  const stopDay = onSnapshot(query(collection(fs, CALENDAR_COLLECTION), where('date', '==', date)), live, snap => {
    if (snap.metadata.fromCache && snap.empty) return fail();
    entries = snap.docs.map(d => parseEntry(d.id, d.data())).filter((e): e is DayEntry => !!e);
    show();
  }, fail);
  const stopCategories = onSnapshot(categoriesRef(fs), live, snap => {
    if (snap.metadata.fromCache && !snap.exists()) return fail();
    categories = parseCategories(snap.exists() ? snap.data() : null);
    show();
  }, fail);
  return () => { stopDay(); stopCategories(); };
}

/** `changed`: someone else changed one of these since the dialog read it; nothing is written then. */
export async function saveDay(fs: Firestore, loaded: readonly DayEntry[], plan: DayPlan): Promise<'saved' | 'changed'> {
  const ids = [...plan.set.map(e => e.id), ...plan.remove];
  return runTransaction(fs, async tx => {
    const cats = await tx.get(categoriesRef(fs));
    const snaps = await Promise.all(ids.map(id => tx.get(doc(fs, CALENDAR_COLLECTION, id))));
    const moved = snaps.some((s, i) =>
      !sameContent(contentOf(s.exists() ? s.data() : null), loaded.find(e => e.id === ids[i]) ?? contentOf(null)));
    const known = new Set(parseCategories(cats.exists() ? cats.data() : null).map(c => c.id));
    const orphan = plan.set.some(e => !known.has(e.category) && !loaded.some(l => l.id === e.id));   // removed meanwhile
    if (moved || orphan) return 'changed' as const;

    if (!cats.exists()) {
      tx.set(categoriesRef(fs), { categories: STARTER_CATEGORIES.map(c => ({ ...c })), createdat: serverTimestamp(), updatedat: serverTimestamp() });
    }
    plan.set.forEach((e, i) => {
      const ref = doc(fs, CALENDAR_COLLECTION, e.id);
      const { date, category, order, messages, notes, time, workshopid } = e;
      if (snaps[i].exists()) tx.update(ref, { messages, notes, time, workshopid, updatedat: serverTimestamp() });
      else tx.set(ref, { date, category, order, messages, notes, time, workshopid, createdat: serverTimestamp(), updatedat: serverTimestamp() });
    });
    plan.remove.forEach(id => tx.delete(doc(fs, CALENDAR_COLLECTION, id)));
    return 'saved' as const;
  });
}

/** The first removed category that is still used on some day: it can't be removed. null = none. */
export async function usedCategory(fs: Firestore, loaded: readonly Category[], draft: readonly Category[]): Promise<Category | null> {
  const removed = loaded.filter(c => !draft.some(d => d.id === c.id));
  const used = await Promise.all(removed.map(async c =>
    !(await getDocsFromServer(query(collection(fs, CALENDAR_COLLECTION), where('category', '==', c.id), limit(1)))).empty));
  return removed.find((_, i) => used[i]) ?? null;
}

/** Writes this admin's changes onto the stored list and returns the list as saved. */
export async function saveCategories(fs: Firestore, loaded: readonly Category[], draft: readonly Category[]): Promise<Category[]> {
  return runTransaction(fs, async tx => {
    const snap = await tx.get(categoriesRef(fs));
    const raw = snap.exists() ? snap.data()['categories'] : STARTER_CATEGORIES;
    const categories = mergeCategories(Array.isArray(raw) ? raw : [], loaded, draft);
    if (snap.exists()) tx.update(categoriesRef(fs), { categories, updatedat: serverTimestamp() });
    else tx.set(categoriesRef(fs), { categories, createdat: serverTimestamp(), updatedat: serverTimestamp() });
    return parseCategories({ categories });
  });
}
