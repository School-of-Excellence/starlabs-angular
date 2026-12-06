// Call recording layout (plan 2026-12-06-recording-names, operator 2026-12-06: "just mention name in tiles").
//
// LiveKit egress opens this page with ?url=<server>&token=<hidden recorder token>&layout=… and records it.
// It joins as the hidden recorder, draws one tile per person with their name (from the call token's `name`),
// plays everyone's audio, and tells the recorder when to start and stop via the console strings it waits for:
// START_RECORDING / END_RECORDING. Hidden: the recorder itself, other recorders (EG_…) and "… - Ghost" entries.
// Camera off → a name card. Screen share → the screen large, people in a column beside it.
// ?demo=N (no url/token) draws N fake tiles with no server, only to check the look.
(function () {
  'use strict';
  var LK = window.LivekitClient;
  var params = new URLSearchParams(location.search);
  var stage = document.getElementById('stage');
  var audioBox = document.getElementById('audio');
  var GHOST = ' - Ghost';

  /** Element cache so a re-render never re-attaches a playing video (no flicker in the recording). */
  var tiles = new Map();   // key -> { el, video, trackSid, nameEl, cardEl }

  function initials(name) {
    var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    return ((parts[0] || '?')[0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  }

  function tile(key) {
    var t = tiles.get(key);
    if (t) return t;
    var el = document.createElement('div');
    el.className = 'rec-tile';
    var card = document.createElement('div');
    card.className = 'rec-card';
    var ini = document.createElement('div');
    ini.className = 'rec-initials';
    card.appendChild(ini);
    var name = document.createElement('div');
    name.className = 'rec-name';
    el.appendChild(card);
    el.appendChild(name);
    t = { el: el, video: null, trackSid: null, nameEl: name, cardEl: card, iniEl: ini };
    tiles.set(key, t);
    return t;
  }

  /** Fill a tile: name label always; the video when there is a live track, else the name card. */
  function paint(t, name, track) {
    if (t.nameEl.textContent !== name) t.nameEl.textContent = name;
    var ini = initials(name);
    if (t.iniEl.textContent !== ini) t.iniEl.textContent = ini;
    var sid = track ? track.sid : null;
    if (sid !== t.trackSid) {
      if (t.video) { try { t.video.srcObject = null; } catch (_) {} t.video.remove(); t.video = null; }
      if (track) {
        t.video = track.attach();
        t.video.muted = true;          // audio plays from the hidden audio elements
        t.video.playsInline = true;
        t.el.insertBefore(t.video, t.nameEl);
      }
      t.trackSid = sid;
    }
    t.cardEl.style.display = track ? 'none' : 'flex';
  }

  function gridShape(n) {
    var cols = Math.max(1, Math.ceil(Math.sqrt(n)));
    if (n === 2) cols = 2;             // two people side by side
    return { cols: cols, rows: Math.max(1, Math.ceil(n / cols)) };
  }

  /** Draw the stage from a list of people { key, name, camera } and an optional share { key, name, track }. */
  function layout(people, share) {
    var used = new Set();
    stage.textContent = '';
    if (!people.length && !share) {
      var empty = document.createElement('div');
      empty.className = 'rec-empty';
      empty.textContent = 'Waiting for people to join';
      stage.appendChild(empty);
    }
    var holder;
    if (share) {
      var st = tile('share:' + share.key);
      st.el.classList.add('rec-share');
      paint(st, share.name + ' — screen', share.track);
      used.add('share:' + share.key);
      stage.appendChild(st.el);
      holder = document.createElement('div');
      holder.className = 'rec-side';
    } else {
      holder = document.createElement('div');
      holder.className = 'rec-grid';
      var g = gridShape(people.length);
      holder.style.gridTemplateColumns = 'repeat(' + g.cols + ', 1fr)';
      holder.style.gridTemplateRows = 'repeat(' + g.rows + ', 1fr)';
    }
    people.forEach(function (p) {
      var t = tile('cam:' + p.key);
      paint(t, p.name, p.camera);
      used.add('cam:' + p.key);
      holder.appendChild(t.el);
    });
    if (people.length) stage.appendChild(holder);
    tiles.forEach(function (t, key) {        // forget people who left
      if (!used.has(key)) { if (t.video) t.video.srcObject = null; tiles.delete(key); }
    });
  }

  // ── Demo mode: fake tiles, no server ────────────────────────────────────────────────────────────
  if (!params.get('url') || !params.get('token')) {
    var n = Math.max(0, Math.min(9, Number(params.get('demo') || 2)));
    var names = ['Specialist Name', 'Participant Name', 'Third Person', 'Fourth Person', 'Fifth Person', 'Sixth Person', 'Seventh Person', 'Eighth Person', 'Ninth Person'];
    var demo = [];
    for (var i = 0; i < n; i++) demo.push({ key: 'demo' + i, name: names[i], camera: null });
    layout(demo, params.get('share') ? { key: 'demo0', name: names[0], track: null } : null);
    return;
  }

  // ── Recording mode ──────────────────────────────────────────────────────────────────────────────
  var room = new LK.Room({ adaptiveStream: false, dynacast: false });
  var started = false;
  var queued = false;

  function visible(p) {
    var id = p.identity || '';
    return id.indexOf('EG_') !== 0 && id.slice(-GHOST.length) !== GHOST;
  }

  function liveTrack(p, source) {
    var pub = p.getTrackPublication(source);
    return pub && pub.isSubscribed && !pub.isMuted && pub.track ? pub.track : null;
  }

  function render() {
    queued = false;
    var people = [];
    var share = null;
    room.remoteParticipants.forEach(function (p) {
      if (!visible(p)) return;
      var name = p.name || p.identity;
      people.push({ key: p.identity, name: name, camera: liveTrack(p, LK.Track.Source.Camera) });
      var screen = liveTrack(p, LK.Track.Source.ScreenShare);
      if (screen && !share) share = { key: p.identity, name: name, track: screen };
    });
    people.sort(function (a, b) { return a.key < b.key ? -1 : a.key > b.key ? 1 : 0; });   // stable order
    layout(people, share);
  }

  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(render);
  }

  room
    .on(LK.RoomEvent.TrackSubscribed, function (track) {
      if (track.kind === 'audio') audioBox.appendChild(track.attach());
      schedule();
    })
    .on(LK.RoomEvent.TrackUnsubscribed, function (track) {
      if (track.kind === 'audio') track.detach().forEach(function (el) { el.remove(); });
      schedule();
    })
    .on(LK.RoomEvent.TrackMuted, schedule)
    .on(LK.RoomEvent.TrackUnmuted, schedule)
    .on(LK.RoomEvent.ParticipantConnected, schedule)
    .on(LK.RoomEvent.ParticipantDisconnected, schedule)
    .on(LK.RoomEvent.ParticipantNameChanged, schedule)
    .on(LK.RoomEvent.Disconnected, function () {
      // Only a real end of an started recording (a failed join attempt also fires Disconnected).
      if (started) console.log('END_RECORDING');
    });

  // Join, with a few retries. If it never works, start and end at once so the recorder finishes
  // instead of waiting forever (the switch in openViduStartRecording is the way back to the default layout).
  var ATTEMPTS = 3;
  function join(attempt) {
    room.connect(params.get('url'), params.get('token'), { autoSubscribe: true })
      .then(function () {
        room.startAudio().catch(function () {});
        render();
        // Let the first frame draw, then tell the recorder to start.
        requestAnimationFrame(function () {
          if (!started) { started = true; console.log('START_RECORDING'); }
        });
      })
      .catch(function (e) {
        console.error('recording page could not join the room (attempt ' + attempt + ' of ' + ATTEMPTS + ')', e);
        if (attempt < ATTEMPTS) { setTimeout(function () { join(attempt + 1); }, 2000 * attempt); return; }
        if (!started) { started = true; console.log('START_RECORDING'); console.log('END_RECORDING'); }
      });
  }
  join(1);
})();
