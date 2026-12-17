import { TestBed, ComponentFixture } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { FirebaseApp } from '@angular/fire/app';
import { Firestore } from '@angular/fire/firestore';
import { deleteApp, initializeApp, FirebaseApp as App } from 'firebase/app';
import { VIEWER_SLOW_MS, ViewAsDialogComponent } from './view-as-dialog.component';

const BRANCH = 'https://branch-viewer.test';
const LIVE = 'https://live-viewer.test';

describe('ViewAsDialogComponent: opening the viewer', () => {
  let app: App;
  let fixture: ComponentFixture<ViewAsDialogComponent>;
  let c: any;
  /** Sites with an app in them; the others fail the icon check like a 404 does. */
  let sites: string[];
  const RealImage = window.Image;

  const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); fixture.detectChanges(); };
  const $ = (id: string) => fixture.nativeElement.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

  beforeEach(async () => {
    jasmine.clock().install();
    jasmine.clock().mockDate(new Date());
    sites = [BRANCH, LIVE];
    (window as any).Image = class {
      onload?: () => void; onerror?: () => void;
      set src(url: string) {
        const ok = sites.some(s => url.startsWith(s));
        Promise.resolve().then(() => (ok ? this.onload : this.onerror)?.());
      }
    };
    app = initializeApp({ projectId: 'view-as-spec', apiKey: 'x', appId: 'x' }, 'view-as-spec');
    TestBed.configureTestingModule({
      imports: [ViewAsDialogComponent, NoopAnimationsModule],
      providers: [{ provide: FirebaseApp, useValue: app }, { provide: Firestore, useValue: {} }],
    });
    fixture = TestBed.createComponent(ViewAsDialogComponent);
    c = fixture.componentInstance;
    fixture.detectChanges();   // ngOnInit: the participant list fails to load (no Firestore here), which is fine
    await settle();
    c.loadError = '';
    c.branchBase = BRANCH;
    c.fallbackBase = LIVE;
    c.sanitizer = { bypassSecurityTrustResourceUrl: (u: string) => { c.opened = u; return null; } };  // no real frame
    c.picked = { profileid: 'p1', name: 'Test Person', email: 't@example.test', hasLogin: true };
  });

  afterEach(async () => {
    fixture.destroy();
    jasmine.clock().uninstall();
    window.Image = RealImage;
    await deleteApp(app);
  });

  it('a slow app stays on the branch: no "no app build" note, then "taking too long" with Try again', async () => {
    c.openViewer();
    await settle();
    jasmine.clock().tick(VIEWER_SLOW_MS - 1);
    fixture.detectChanges();
    expect($('vad-slow-retry')).toBeNull();
    expect(($('vad-reload') as HTMLButtonElement).disabled).toBeTrue();

    jasmine.clock().tick(1);
    fixture.detectChanges();
    expect(c.opened).toContain(BRANCH);
    expect($('vad-fallback-note')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('The app is taking too long to open');
    expect(($('vad-reload') as HTMLButtonElement).disabled).toBeFalse();

    $('vad-slow-retry')!.click();
    await settle();
    expect(c.opened).toContain(BRANCH);
    expect($('vad-slow-retry')).toBeNull();
    expect(c.viewerState).toBe('loading');
  });

  it('a branch with no app build goes to the live viewer at once, with the note', async () => {
    sites = [LIVE];
    c.openViewer();
    await settle();
    expect(c.opened).toContain(LIVE);
    expect(c.viewerOrigin).toBe(LIVE);
    expect($('vad-fallback-note')!.textContent).toContain('no app build of its own');
  });

  it('a network problem is not reported as a missing build', async () => {
    sites = [];
    c.openViewer();
    await settle();
    expect(c.opened).toContain(BRANCH);
    expect($('vad-fallback-note')).toBeNull();
  });

  it('a late answer is ignored once the app is live or the dialog moved on', async () => {
    sites = [LIVE];
    c.openViewer();
    c.closeViewer();
    await settle();
    expect(c.usingFallback).toBeFalse();
    expect(c.viewerState).toBe('off');
  });

  it('an app that opens after the slow message goes live; an old sign-in error does not touch a new try', async () => {
    let fail!: (e: Error) => void;
    c.getToken = () => new Promise((_, reject) => (fail = reject));
    c.openViewer();
    const first = c.sendToken({ postMessage: () => {} });
    jasmine.clock().tick(VIEWER_SLOW_MS);
    expect(c.viewerSlow).toBeTrue();
    c.openViewer();
    fail(new Error('old'));
    await first;
    expect(c.viewerState).toBe('loading');
    c.viewerState = 'live';
    jasmine.clock().tick(VIEWER_SLOW_MS);
    fixture.detectChanges();
    expect(c.viewerSlow).toBeFalse();
    expect($('vad-slow-retry')).toBeNull();
  });
});
