import { Component, EventEmitter, HostListener, Input, OnInit, Output, ElementRef, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Firestore, Timestamp, collection, doc, getDoc, getDocs, query, setDoc, where } from '@angular/fire/firestore';
import { AuthguardService } from '../../../authguard.service';
import { toParticipant } from '../../../Participants Profile Management/segment-board/segment-board.facts';
import { EvPrepVariation, pipelineOfUps, upAttended } from '../evprep-board.config';

interface Person {
  profileid: string;
  name: string;
  email: string;
  journey: string;
  pipeline: 1 | 2;
  running: boolean;
}

interface TimelineItem {
  at: Date;
  text: string;
  note?: string;
}

@Component({
  selector: 'app-evprep-initiate',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './evprep-initiate.component.html',
  styleUrls: ['./evprep-initiate.component.css'],
})
export class EvprepInitiateComponent implements OnInit {
  @Input() variations: EvPrepVariation[] = [];
  @Input() journeyNames: Record<string, string> = {};
  @Output() closed = new EventEmitter<void>();

  people: Person[] = [];
  shown: Person[] = [];
  total = 0;
  search = '';
  loading = true;
  loadError = '';

  selected: Person | null = null;
  variationId = '';
  note = '';
  touched = false;
  saving = false;
  saveError = '';
  timeline: TimelineItem[] = [];
  @ViewChild('tl') tl?: ElementRef<HTMLElement>;
  link = '';
  copied = false;

  constructor(private firestore: Firestore, private guard: AuthguardService) {}

  async ngOnInit() {
    try {
      const [peopleSnap, runningSnap] = await Promise.all([
        getDocs(collection(this.firestore, 'participant metadata')),
        getDocs(query(collection(this.firestore, 'evolution prep'), where('status', 'in', ['initiated', 'ongoing']))),
      ]);
      const running = new Set(runningSnap.docs.map(d => d.data()['profileid']));
      const journeys = new Map(Object.entries(this.journeyNames));
      this.people = peopleSnap.docs
        .filter(d => d.data()['testuser'] !== true)
        .map(d => {
          const data = d.data();
          const person = toParticipant(d.id, data, journeys);
          const profileid = data['profileid'] || d.id;
          return {
            profileid,
            name: person.name,
            email: person.email || '',
            journey: person.journey === '—' ? '' : person.journey,
            pipeline: pipelineOfUps(upAttended(data['consumedproducts'])),
            running: running.has(profileid),
          } as Person;
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      this.onSearch();
    } catch (e: any) {
      this.loadError = e?.code === 'permission-denied'
        ? 'You do not have access to the participant list.'
        : 'Could not load the participants. Try again.';
    }
    this.loading = false;
  }

  onSearch() {
    const text = this.search.trim().toLowerCase();
    const found = this.people.filter(p => !text || p.name.toLowerCase().includes(text) || p.email.toLowerCase().includes(text));
    this.total = found.length;
    this.shown = found.slice(0, 100);
  }

    get options() {
      return this.variations.filter(v => v.stages.length > 0 && (!this.selected || v.pipeline === this.selected.pipeline));
    }

  async pick(person: Person) {
    this.selected = person;
    this.variationId = '';
    this.timeline = [];
    const items = await this.loadTimeline(person.profileid).catch(() => []);
    if (this.selected !== person) return;
    this.timeline = items;
    setTimeout(() => this.tl?.nativeElement.scrollTo({ left: 99999 }));
  }

  private async loadTimeline(profileid: string): Promise<TimelineItem[]> {
    const [pjpSnap, prepSnap] = await Promise.all([
      getDocs(query(collection(this.firestore, 'participantjourneyproduct'), where('profileid', '==', profileid))),
      getDocs(query(collection(this.firestore, 'evolution prep'), where('profileid', '==', profileid))),
    ]);

    const items: TimelineItem[] = [];

    for (const d of pjpSnap.docs) {
      const pjp = d.data();
      const journey = this.journeyNames[pjp['journeyref']?.id];

      if (pjp['salesleadsref']) {
        const sale = await getDoc(pjp['salesleadsref']).catch(() => null);
        const soldOn = (sale?.data() as any)?.['purchasedate'];
        if (soldOn?.toDate) {
          items.push({ at: soldOn.toDate(), text: journey ? 'Sale · ' + journey : 'Sale' });
        }
      }

      if (pjp['onboarded'] === true && pjp['onboardedtime']) {
        items.push({ at: pjp['onboardedtime'].toDate(), text: journey ? 'Onboarded · ' + journey : 'Onboarded' });
      }
    }

    for (const d of prepSnap.docs) {
      const prep = d.data();
      const name = this.variations.find(v => v.variationid === prep['variationid'])?.variationname ?? 'Evolution prep';
      const notes = (prep['notes'] ?? []).filter((n: any) => n.at?.toDate);

      if (notes.length > 0) {
        for (const n of notes) {
          items.push({ at: n.at.toDate(), text: name + ': ' + n.fromStage + ' → ' + n.toStage, note: n.note });
        }
        continue;
      }

      if (prep['createdon']?.toDate) {
        items.push({ at: prep['createdon'].toDate(), text: name + ' started' });
      }

      const last = prep['stagesince'] ?? prep['updatedon'];
      const done = (prep['completedstages'] ?? []).length;
      if (last?.toDate && prep['currentstage'] && (done > 0 || prep['status'] === 'completed')) {
        const text = prep['status'] === 'completed'
          ? name + ': completed ' + prep['currentstage']
          : name + ': at ' + prep['currentstage'] + ' (' + done + ' done)';
        items.push({ at: last.toDate(), text });
      }
    }

    return items.sort((a, b) => a.at.getTime() - b.at.getTime());
  }

  async initiate() {
    this.touched = true;
    const note = this.note.trim();
    const variation = this.variations.find(v => v.variationid === this.variationId);
    if (!this.selected || !variation || !note || this.saving) return;

    const profile: any = this.guard.loggedinProfile;
    const by = profile?.['profileid'];
    if (!by) {
      this.saveError = 'Your profile could not be found. Sign in again and retry.';
      return;
    }

    this.saving = true;
    this.saveError = '';
    try {
      const mine = await getDocs(query(collection(this.firestore, 'evolution prep'), where('profileid', '==', this.selected.profileid)));
      const alreadyRunning = mine.docs.some(d => d.data()['variationid'] === variation.variationid && ['initiated', 'ongoing'].includes(d.data()['status']));
      if (alreadyRunning) {
        this.saveError = 'A preparation with this variation is already running for this participant.';
        return;
      }

      const pjpSnap = await getDocs(query(collection(this.firestore, 'participantjourneyproduct'), where('profileid', '==', this.selected.profileid)));
      const pjp = pjpSnap.docs.filter(d => d.data()['onboarded'] === true)
        .sort((a, b) => (b.data()['onboardedtime']?.toMillis() ?? 0) - (a.data()['onboardedtime']?.toMillis() ?? 0))[0];

      const ref = doc(collection(this.firestore, 'evolution prep'));
      const now = Timestamp.now();
      await setDoc(ref, {
        docid: ref.id,
        profileid: this.selected.profileid,
        variationid: variation.variationid,
        participantjourneyproductref: pjp?.ref ?? null,
        journeyref: pjp?.data()['journeyref'] ?? null,
        currentstage: variation.stages[0],
        completedstages: [],
        status: 'initiated',
        createdon: now,
        createdby: by,
        stagesince: now,
        updatedby: by,
        updatedon: now,
        notes: [{ by, at: now, note, fromStage: 'Not started', toStage: variation.stages[0] }],
      });
      this.link = window.location.origin + '/evolution-prep-pipeline?epid=' + ref.id;
    } catch (e: any) {
      this.saveError = e?.code === 'permission-denied'
        ? 'You do not have permission to start a preparation.'
        : 'The preparation could not be started. Try again.';
    } finally {
      this.saving = false;
    }
  }

  async copy(input: HTMLInputElement) {
    try {
      await navigator.clipboard.writeText(this.link);
    } catch {
      input.select();
      document.execCommand('copy');
    }
    this.copied = true;
    setTimeout(() => (this.copied = false), 2000);
  }

  @HostListener('document:keydown.escape')
  close() {
    if (!this.saving) this.closed.emit();
  }
}
