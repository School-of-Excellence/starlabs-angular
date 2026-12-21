/**
 * Scope Enhancement recordings waiting for a Live Event — pure logic (no Angular, no Firestore).
 *
 * The Zoom→Dropbox server marks every Scope Enhancement-stage backup in `zoom recordings backup`
 * with `liveEventMapped: false`, and flips it to true once it has created the participant video —
 * which it does only after the upload FULLY completed and only when the queue has a Live Event
 * ("Map Live Event to Queue" on the queue creation screen). This screen lists what is still false,
 * per queue, and its "Update unmapped videos" button creates the videos for queues that now have
 * a Live Event — in exactly the server's shape (zoom-dropbox-migration src/services/seVideoService.js).
 *
 * Plan: specs/plans/2026-12-09-se-recording-to-participant-videos.md
 */

export const BACKUP_COLLECTION = 'zoom recordings backup';
export const PARTICIPANT_VIDEOS = 'participant videos';

/** Same id the server uses, so a video is never created twice. */
export function seVideoDocId(backupDocId: string): string {
  return `se_${backupDocId}`;
}

export interface SeBackup {
  id: string;
  status: string;
  queueId: string | null;
  participantId: string | null;
  participantName: string;
  seVideoUrl: string | null;
  seVideoMissing: string | null;
  startTime: any;           // Firestore Timestamp (recording start)
  meetingTopic: string;
}

export interface SeQueueInfo {
  name: string;
  liveEventId: string | null;
  liveEventName: string | null;
}

export interface SeQueueRow {
  queueId: string;
  queueName: string;
  liveEventId: string | null;
  liveEventName: string | null;
  /** Upload complete + video link + queue has a Live Event → the button maps these. */
  ready: SeBackup[];
  /** Upload complete + video link, but the queue has no Live Event yet. */
  waitingLiveEvent: SeBackup[];
  /** Upload not fully complete (processing / partial / failed) — never mapped. */
  notComplete: SeBackup[];
  /** Upload complete but no gallery-view link (no gallery view, or the link step failed). */
  noLink: SeBackup[];
}

export function toSeBackup(id: string, d: any): SeBackup {
  return {
    id,
    status: String(d?.status ?? ''),
    queueId: typeof d?.queueId === 'string' && d.queueId ? d.queueId : null,
    participantId: typeof d?.participantId === 'string' && d.participantId ? d.participantId : null,
    participantName: String(d?.participantName ?? ''),
    seVideoUrl: typeof d?.seVideoUrl === 'string' && d.seVideoUrl ? d.seVideoUrl : null,
    seVideoMissing: typeof d?.seVideoMissing === 'string' ? d.seVideoMissing : null,
    startTime: d?.startTime ?? null,
    meetingTopic: String(d?.meetingTopic ?? ''),
  };
}

/** Group the unmapped backups per queue. Queues with something ready come first, then by name. */
export function groupByQueue(backups: SeBackup[], queues: Record<string, SeQueueInfo>): SeQueueRow[] {
  const rows = new Map<string, SeQueueRow>();
  for (const b of backups) {
    const qid = b.queueId ?? '';
    const q = queues[qid];
    if (!rows.has(qid)) {
      rows.set(qid, {
        queueId: qid,
        queueName: q?.name || (qid ? qid : '(no queue)'),
        liveEventId: q?.liveEventId ?? null,
        liveEventName: q?.liveEventName ?? null,
        ready: [], waitingLiveEvent: [], notComplete: [], noLink: [],
      });
    }
    const row = rows.get(qid)!;
    if (b.status !== 'completed') row.notComplete.push(b);
    else if (!b.seVideoUrl || !b.participantId) row.noLink.push(b);
    else if (row.liveEventId && row.liveEventName) row.ready.push(b);
    else row.waitingLiveEvent.push(b);
  }
  return [...rows.values()].sort((a, b) =>
    (b.ready.length > 0 ? 1 : 0) - (a.ready.length > 0 ? 1 : 0) || a.queueName.localeCompare(b.queueName));
}

export interface SeTotals { ready: number; waitingLiveEvent: number; notComplete: number; noLink: number; all: number; }

export function totals(rows: SeQueueRow[]): SeTotals {
  const t: SeTotals = { ready: 0, waitingLiveEvent: 0, notComplete: 0, noLink: 0, all: 0 };
  for (const r of rows) {
    t.ready += r.ready.length;
    t.waitingLiveEvent += r.waitingLiveEvent.length;
    t.notComplete += r.notComplete.length;
    t.noLink += r.noLink.length;
  }
  t.all = t.ready + t.waitingLiveEvent + t.notComplete + t.noLink;
  return t;
}

/**
 * The participant video, field for field as the server writes it (and as the team enters
 * them by hand): title = Live Event name (trimmed), type 'Event', uploadedby = a PROFILE id.
 * `eventRef` and `uploadedOn` are passed in so this stays free of Firestore imports.
 */
export function buildParticipantVideo(b: SeBackup, eventRef: any, liveEventName: string, uploadedBy: string, uploadedOn: any) {
  return {
    profileid: b.participantId,
    title: String(liveEventName).trim(),
    type: 'Event',
    eventref: eventRef,
    videourl: b.seVideoUrl,
    recordeddate: b.startTime ?? null,
    uploadedon: uploadedOn,
    uploadedby: uploadedBy,
    delete: false,
    remarks: [],
    backupDocId: b.id,
  };
}
