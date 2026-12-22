import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DatePipe, Location } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Firestore } from '@angular/fire/firestore';
import { deleteApp, FirebaseApp, initializeApp } from 'firebase/app';
import { doc, getFirestore, WriteBatch } from 'firebase/firestore';
import { AuthguardService } from '../../authguard.service';
import { ParticipantDeliverySequenceComponent } from './participant-delivery-sequence.component';

describe('ParticipantDeliverySequenceComponent', () => {
  let component: ParticipantDeliverySequenceComponent;
  let fixture: ComponentFixture<ParticipantDeliverySequenceComponent>;
  let app: FirebaseApp;
  let db: any;
  let back: jasmine.Spy;

  beforeEach(async () => {
    app = initializeApp({ projectId: 'demo-pds' }, 'pds-spec');   // never connects: commit is stubbed
    db = getFirestore(app);
    const guard = {
      getRoles: () => new Promise(() => {}),        // no participant loaded in these tests
      getAppointmentMap: () => Promise.resolve({}),
    };
    await TestBed.configureTestingModule({
      imports: [ParticipantDeliverySequenceComponent, NoopAnimationsModule],
      providers: [DatePipe, provideHttpClient(), provideRouter([]),
        { provide: Firestore, useValue: db }, { provide: AuthguardService, useValue: guard }],
    })
    .compileComponents();

    fixture = TestBed.createComponent(ParticipantDeliverySequenceComponent);
    component = fixture.componentInstance;
    back = spyOn(TestBed.inject(Location), 'back');
    spyOn(component, 'scrollUp');
    fixture.detectChanges();
  });

  afterEach(() => deleteApp(app));

  const entry = (id: string, status: string | null = null) =>
    ({ sequenceref: doc(db, 'deliverables', id), status, type: 'appointment' });
  const product = (id: string, status: string, delivery: any[]) =>
    ({ docid: id, status, productref: doc(db, 'products', 'P'), statusdate: {}, subscriptionstart: null, subscriptionend: null, delivery });

  /* Production crash, 2026-12-16: "Cannot set properties of undefined (setting 'status')". A cancelled
     product named deleted records, so no product of that participant could be saved. */
  function load() {
    component.selectedProfileid = 'p1';
    component.participantProducts = [
      product('active', 'ongoing', [entry('done', 'completed'), entry('review')]),
      product('old', 'cancelled', [entry('gone1', 'ready'), entry('kept'), entry('gone2')]),
    ];
    component.mapDeliveryDoc = { 'deliverables/done': {}, 'deliverables/review': {}, 'deliverables/kept': {} };
    component.loading = false;
  }
  const ids = (i: number) => component.participantProducts[i].delivery.map((e: any) => e.sequenceref.id);

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('leaves out entries whose record is missing, and saves the rest with the list', async () => {
    const set = spyOn(WriteBatch.prototype, 'set').and.callThrough();
    const commit = spyOn(WriteBatch.prototype, 'commit').and.resolveTo();
    load();
    (component as any).dropMissingDeliverables();
    expect(ids(0)).toEqual(['done', 'review']);
    expect(ids(1)).toEqual(['kept']);

    await component.submitJourney();
    const written = set.calls.allArgs().map((a: any) => a[0].path);
    expect(written).toEqual(['deliverables/done', 'deliverables/review', 'deliverables/kept', 'participantdeliverysequence/p1']);
    const saved: any = set.calls.mostRecent().args[1];
    expect(saved.products.map((p: any) => p.delivery.length)).toEqual([2, 1]);
    expect(saved.products[0].delivery[1].status).toBe('ready');   // next after a completed one
    expect(commit).toHaveBeenCalledTimes(1);
    expect(back).toHaveBeenCalledTimes(1);
    expect(component.loading).toBeFalse();
  });

  it('deletes a removed delivery in the same batch as the list', async () => {
    const remove = spyOn(WriteBatch.prototype, 'delete').and.callThrough();
    const commit = spyOn(WriteBatch.prototype, 'commit').and.resolveTo();
    spyOn(window, 'confirm').and.returnValue(true);
    load();
    (component as any).dropMissingDeliverables();
    component.selectedProductIndex = 0;
    component.deleteDeliverable(1, 'CTD Review', 'deliverables/review');
    expect(remove).not.toHaveBeenCalled();
    await component.submitJourney();
    expect(remove.calls.allArgs().map((a: any) => a[0].path)).toEqual(['deliverables/review']);
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('says so and stops loading when the save fails, and ignores a second click while saving', async () => {
    const alert = spyOn(window, 'alert');
    spyOn(console, 'error');
    let fail: (e: Error) => void = () => {};
    const commit = spyOn(WriteBatch.prototype, 'commit').and.returnValue(new Promise<void>((_, no) => fail = no));
    load();
    (component as any).dropMissingDeliverables();
    const save = component.submitJourney();
    await component.submitJourney();
    expect(commit).toHaveBeenCalledTimes(1);
    fail(new Error('offline'));
    await save;
    expect(alert).toHaveBeenCalledTimes(1);
    expect(component.loading).toBeFalse();
    expect(back).not.toHaveBeenCalled();
  });
});
