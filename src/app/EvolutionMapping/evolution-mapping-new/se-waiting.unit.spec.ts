import { buildParticipantVideo, groupByQueue, seVideoDocId, toSeBackup, totals } from './se-waiting';

describe('se-waiting (Scope Enhancement videos waiting for a Live Event)', () => {
  const ts = { seconds: 1, nanoseconds: 0 };
  const b = (id: string, over: any = {}) => toSeBackup(id, {
    status: 'completed', queueId: 'qDec', participantId: 'pUsha', participantName: 'Usha Das',
    seVideoUrl: 'https://www.dropbox.com/scl/fi/x/a_gallery_view.MP4?rlkey=k&dl=0', startTime: ts, meetingTopic: 't', ...over,
  });
  const queues = {
    qDec: { name: 'A&H Evolution Preparation Event - December 2026', liveEventId: 'evApr27', liveEventName: 'uP! Live Event April 2027' },
    qMar: { name: 'A&H Evolution Preparation Event - March 2027', liveEventId: null, liveEventName: null },
  };

  it('uses the same participant-video id as the server', () => {
    expect(seVideoDocId('abc')).toBe('se_abc');
  });

  it('sorts each backup into exactly one bucket', () => {
    const rows = groupByQueue([
      b('ready'),
      b('waiting', { queueId: 'qMar' }),
      b('partial', { status: 'partial_success' }),
      b('processing', { status: 'processing' }),
      b('nolink', { seVideoUrl: null, seVideoMissing: 'no gallery view' }),
      b('noparticipant', { participantId: null }),
    ], queues);
    const dec = rows.find((r) => r.queueId === 'qDec')!;
    const mar = rows.find((r) => r.queueId === 'qMar')!;
    expect(dec.ready.map((x) => x.id)).toEqual(['ready']);
    expect(dec.notComplete.map((x) => x.id)).toEqual(['partial', 'processing']);
    expect(dec.noLink.map((x) => x.id)).toEqual(['nolink', 'noparticipant']);
    expect(mar.waitingLiveEvent.map((x) => x.id)).toEqual(['waiting']);
    expect(mar.ready).toEqual([]);
    expect(totals(rows)).toEqual({ ready: 1, waitingLiveEvent: 1, notComplete: 2, noLink: 2, all: 6 });
  });

  it('never marks an incomplete upload ready, even when the queue has a Live Event', () => {
    const rows = groupByQueue([b('x', { status: 'failed' })], queues);
    expect(rows[0].ready).toEqual([]);
    expect(rows[0].notComplete.length).toBe(1);
  });

  it('lists queues with something ready first', () => {
    const rows = groupByQueue([b('w', { queueId: 'qMar' }), b('r')], queues);
    expect(rows.map((r) => r.queueId)).toEqual(['qDec', 'qMar']);
  });

  it('builds the participant video like the team does (title = Live Event name, trimmed; profile id uploader)', () => {
    const ev = { path: 'event collection/evApr27' };
    const v = buildParticipantVideo(b('r'), ev, '  uP! Live Event April 2027 ', 'pOps', 'SERVER_TS');
    expect(v).toEqual({
      profileid: 'pUsha', title: 'uP! Live Event April 2027', type: 'Event', eventref: ev,
      videourl: 'https://www.dropbox.com/scl/fi/x/a_gallery_view.MP4?rlkey=k&dl=0', recordeddate: ts,
      uploadedon: 'SERVER_TS', uploadedby: 'pOps', delete: false, remarks: [], backupDocId: 'r',
    });
  });

  it('tolerates missing fields from Firestore', () => {
    const x = toSeBackup('z', {});
    expect(x.queueId).toBeNull();
    expect(x.seVideoUrl).toBeNull();
    expect(groupByQueue([x], queues)[0].queueName).toBe('(no queue)');
  });
});
