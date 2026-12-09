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
// - Answers are only COUNTED (aggregate, always on the server), never read.
import {
  Firestore, collection, deleteDoc, deleteField, doc, getCountFromServer, getDocFromServer, getDocsFromServer, query,
  serverTimestamp, setDoc, updateDoc, where,
} from '@angular/fire/firestore';
import {
  AnswerCount, DailyQuestion, QUESTIONS_COLLECTION, RESPONSES_COLLECTION, SETTINGS_COLLECTION, SETTINGS_DOC,
  SettingsWrite, answerCountFrom, assertWritableId, parseQuestions, settingsWriteData,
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
  const col = collection(fs, QUESTIONS_COLLECTION);
  return toQuestions(await getDocsFromServer(query(col, where('date', '>=', from), where('date', '<=', to))));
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
