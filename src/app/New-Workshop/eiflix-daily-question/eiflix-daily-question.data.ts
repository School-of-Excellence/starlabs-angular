// EiFlix Daily Question configuration — the Firestore reads and writes (2026-12-08; plan
// specs/plans/2026-12-08-eiflix-daily-question-config.md). Not a component (no hooks); the rules live in
// eiflix-daily-question.model.ts.
//
// - Every read is FROM THE SERVER (getDocFromServer / getDocsFromServer). getDocs resolves from the local cache when the
//   SDK thinks it is offline, and the memory cache is then empty: a "fresh" clash check would find nothing and a month
//   would look empty. A server read rejects offline instead, so the caller shows its error and nothing is written.
// - Settings: one doc, classify/eiflixstreak. The header Save writes ONLY the paths this admin changed (mergeFields;
//   see settingsWrite), so a stale tab never reverts someone else's change and every unknown field survives.
// - Questions: ciquestions/{autoId}. Every list is a range or equality query on `date`, so the reserved
//   ciquestions/_streaks doc (no date) is never even returned; parseQuestions drops it anyway, and every write, delete
//   and count goes through assertWritableId.
// - Answers are COUNTED (aggregate, always on the server) for the calendar, the Responses list and the date lock, and
//   READ only for the question picked in the Responses tab (2026-12-10, eiflix-daily-question.responses.ts). Nothing
//   here writes them.
// - Streaks (2026-12-10): ciquestions/_streaks/responses is READ whole for the Streaks tab (readStreaks), never written.
// - Names (answers and streaks): profile_data, then participant metadata, then new_user_data, read 30 ids per query
//   (readPeople); "New" comes from new_user_data alone (movedtoexist not true).
import {
  Firestore, collection, deleteDoc, deleteField, doc, documentId, getCountFromServer, getDocFromServer, getDocsFromServer,
  query, serverTimestamp, setDoc, updateDoc, where,
} from '@angular/fire/firestore';
import { PersonInfo, combinePerson } from './eiflix-daily-question.streaks';
import {
  AnswerCount, DailyQuestion, QUESTIONS_COLLECTION, RESERVED_QUESTION_ID, RESPONSES_COLLECTION, SETTINGS_COLLECTION,
  SETTINGS_DOC, SettingsWrite, answerCountFrom, assertWritableId, parseQuestions, settingsWriteData,
} from './eiflix-daily-question.model';

/** The upper end of every "from this day on" range: drops non-date strings that sort after digits ('TBD', 'draft'). */
const LAST_DAY = '9999-12-31';

/** The settings doc's data; null when it does not exist (the normal first run). Throws when the read fails. */
export async function readSettings(fs: Firestore): Promise<Record<string, unknown> | null> {
  const snap = await getDocFromServer(doc(fs, SETTINGS_COLLECTION, SETTINGS_DOC));
  return snap.exists() ? (snap.data() as Record<string, unknown>) : null;
}

/** Writes the changed settings paths only (w.fields), deletes the cleared wording keys, and sets updatedat. */
export async function writeSettings(fs: Firestore, w: SettingsWrite): Promise<void> {
  await setDoc(
    doc(fs, SETTINGS_COLLECTION, SETTINGS_DOC),
    settingsWriteData(w, deleteField(), serverTimestamp()),
    { mergeFields: [...w.fields] },
  );
}

const toQuestions = (snap: { docs: Array<{ id: string; data: () => unknown }> }): DailyQuestion[] =>
  parseQuestions(snap.docs.map(d => ({ id: d.id, data: d.data() })));

/** Questions with from ≤ date ≤ to. */
export async function readQuestionsBetween(fs: Firestore, from: string, to: string): Promise<DailyQuestion[]> {
  return parseQuestions(await readQuestionDocsBetween(fs, from, to));
}

/** The raw docs with from ≤ date ≤ to (the Streaks tab copies the apps' own missed-day read from them). */
export async function readQuestionDocsBetween(fs: Firestore, from: string, to: string): Promise<Array<{ id: string; data: unknown }>> {
  const col = collection(fs, QUESTIONS_COLLECTION);
  const snap = await getDocsFromServer(query(col, where('date', '>=', from), where('date', '<=', to)));
  return snap.docs.map(d => ({ id: d.id, data: d.data() }));
}

/** Questions dated from `from` on (today and the future: the schedule, for gaps and "Add question"). */
export async function readQuestionsFrom(fs: Firestore, from: string): Promise<DailyQuestion[]> {
  const col = collection(fs, QUESTIONS_COLLECTION);
  return toQuestions(await getDocsFromServer(query(col, where('date', '>=', from), where('date', '<=', LAST_DAY))));
}

/** Every question on one date (the one-enabled-per-date check; the save re-runs it right before writing). */
export async function readQuestionsOn(fs: Firestore, date: string): Promise<DailyQuestion[]> {
  return toQuestions(await getDocsFromServer(query(collection(fs, QUESTIONS_COLLECTION), where('date', '==', date))));
}

/** The number of answers; `{ ok: false }` when the count fails (the caller fails closed). */
export async function countAnswers(fs: Firestore, questionId: string): Promise<AnswerCount> {
  try {
    const id = assertWritableId(questionId);
    const snap = await getCountFromServer(collection(fs, QUESTIONS_COLLECTION, id, RESPONSES_COLLECTION));
    return answerCountFrom(snap.data().count);
  } catch (err) {
    console.error('Daily question: could not count the answers:', err);
    return { ok: false };
  }
}

/** Every answer to one question, from the server. Throws when the read fails (no staff read rule, offline). */
export async function readResponses(fs: Firestore, questionId: string): Promise<Array<{ id: string; data: unknown }>> {
  const id = assertWritableId(questionId);   // never ciquestions/_streaks/responses (the streaks)
  const snap = await getDocsFromServer(collection(fs, QUESTIONS_COLLECTION, id, RESPONSES_COLLECTION));
  return snap.docs.map(d => ({ id: d.id, data: d.data() }));
}

/** Every streak record (ciquestions/_streaks/responses), from the server. Throws when the read fails. Read only. */
export async function readStreaks(fs: Firestore): Promise<Array<{ id: string; data: unknown }>> {
  const snap = await getDocsFromServer(collection(fs, QUESTIONS_COLLECTION, RESERVED_QUESTION_ID, RESPONSES_COLLECTION));
  return snap.docs.map(d => ({ id: d.id, data: d.data() }));
}

/** Where a profile id's name and email are looked up, in this order; new_user_data also decides "New". */
export const PERSON_SOURCES = ['profile_data', 'participant metadata', 'new_user_data'] as const;
/** Firestore's limit for `in`. */
const IDS_PER_QUERY = 30;
/** Queries in flight at once. */
const QUERIES_AT_ONCE = 8;

/**
 * Name, email and New for each profile id. An id is missing from the result when one of its reads failed (the caller
 * does not keep it, so the next open tries again); an id found nowhere comes back with no name and no email.
 */
export async function readPeople(fs: Firestore, ids: string[]): Promise<Map<string, PersonInfo>> {
  const unique = [...new Set(ids.filter(id => !!id && !id.includes('/')))];
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += IDS_PER_QUERY) chunks.push(unique.slice(i, i + IDS_PER_QUERY));
  const docs = PERSON_SOURCES.map(() => new Map<string, unknown>());
  const failed = new Set<string>();
  const jobs = PERSON_SOURCES.flatMap((source, si) => chunks.map(chunk => async () => {
    try {
      const snap = await getDocsFromServer(query(collection(fs, source), where(documentId(), 'in', chunk)));
      for (const d of snap.docs) docs[si].set(d.id, d.data());
    } catch (err) {
      console.warn(`Daily question: could not read ${source}:`, err);
      for (const id of chunk) failed.add(id);
    }
  }));
  let next = 0;
  const worker = async (): Promise<void> => { while (next < jobs.length) await jobs[next++](); };
  await Promise.all(Array.from({ length: Math.min(QUERIES_AT_ONCE, jobs.length) }, worker));
  const out = new Map<string, PersonInfo>();
  for (const id of unique) {
    if (!failed.has(id)) out.set(id, combinePerson(docs[0].get(id), docs[1].get(id), docs[2].get(id)));
  }
  return out;
}

/** A new question; returns its id. */
export async function createQuestion(fs: Firestore, payload: Record<string, unknown>): Promise<string> {
  const ref = doc(collection(fs, QUESTIONS_COLLECTION));
  assertWritableId(ref.id);
  await setDoc(ref, { ...payload, createdat: serverTimestamp(), updatedat: serverTimestamp() });
  return ref.id;
}

/** Updates only the given fields (every other field on the doc stays). */
export async function updateQuestion(fs: Firestore, id: string, payload: Record<string, unknown>): Promise<void> {
  await updateDoc(doc(fs, QUESTIONS_COLLECTION, assertWritableId(id)), { ...payload, updatedat: serverTimestamp() });
}

export async function deleteQuestion(fs: Firestore, id: string): Promise<void> {
  await deleteDoc(doc(fs, QUESTIONS_COLLECTION, assertWritableId(id)));
}
