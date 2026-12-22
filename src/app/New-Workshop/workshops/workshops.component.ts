import { Component, NgZone, OnDestroy, OnInit, inject } from '@angular/core';
import { Observable, Subscription } from 'rxjs';
import { FormsModule } from '@angular/forms';
import {
  Firestore, collectionData, collection, doc, updateDoc,
  getDoc, addDoc, Timestamp, serverTimestamp, deleteField
} from '@angular/fire/firestore';
import { MatCardModule } from '@angular/material/card';
import { CommonModule } from '@angular/common';
import { MatTableModule } from '@angular/material/table';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { MatMenuModule } from '@angular/material/menu';
import { MatDividerModule } from '@angular/material/divider';
import { MatDialogModule } from '@angular/material/dialog';
import { MatDialog } from '@angular/material/dialog';
import { MatTooltipModule } from '@angular/material/tooltip';
import { EiflixBannerComponent } from '../eiflix-banner/eiflix-banner.component';
import { WorkshopDialogComponent } from '../workshop-dialog/workshop-dialog.component';
import { WorkshopAccessService } from '../workshop-access/workshop-access.service';
import {
  canEditWorkshops as canEditWorkshopsRule,
  canOpenNewUsers as canOpenNewUsersRule,
  canSeeScheduled as canSeeScheduledRule,
} from '../workshop-access/workshop-access.model';

// The pure rules live in workshops.rules.ts (redesign 2026-12-01); re-exported for existing imports.
export * from './workshops.rules';
import {
  FOCUS_LABEL, WorkshopFocus, WorkshopOverview, WorkshopStatusFilter, WorkshopTypeFilter, dateRangeLabel,
  filterWorkshops, isActiveWorkshop, isTestModeWorkshop, liveSpotlight, needsCloseout,
  workshopOverview, workshopProgress, workshopTypeLabel, WorkshopProgress,
} from './workshops.rules';

import { WhatsappScheduledComponent } from '../whatsapp-scheduled.component';

/** How many Live now cards show before "See all live". */
const SPOT_LIMIT = 6;

@Component({
  selector: 'app-workshops',
  imports: [
    MatCardModule,
    CommonModule,
    MatTableModule,
    MatIconModule,
    MatButtonModule,
    MatSlideToggleModule,
    MatSnackBarModule,
    MatMenuModule,
    MatDividerModule,
    MatTooltipModule,
    FormsModule,
    WhatsappScheduledComponent,
  ],
  templateUrl: './workshops.component.html',
  styleUrl: './workshops.component.css'
})
export class WorkshopsComponent implements OnInit, OnDestroy {
  // The Active column (Breakthroughs App / Web / EiFlix Mobile switches) is hidden for now (operator
  // 2026-10-15); its markup is commented out in the template. Put 'active' back first to restore it.
  displayedColumns: string[] = [/* 'active', */ 'title', 'type', 'created', 'startDate', 'endDate', 'status', 'edit'];
  workshops$: Observable<any[]>;

  // These start closed and open only if a list names this person: nothing here
  // is available to someone who was not picked.
  canEdit = false;
  canNewUsers = false;
  canScheduled = false;

  /** Active by default (operator 2026-12-01): the list opens on the live, not-completed workshops. */
  statusFilter: WorkshopStatusFilter = 'active';
  typeFilter: WorkshopTypeFilter = 'all';
  sortField: 'created' | 'startDate' | 'endDate' = 'created';
  sortDirection: 'asc' | 'desc' = 'desc';
  filteredWorkshops: any[] = [];

  // ───────── redesign (2026-12-01; specs/journals/2026-12-01-workshops-redesign/) ─────────
  private zone = inject(NgZone);
  private sub: Subscription | null = null;
  search = '';
  /** An at-a-glance card or a "Needs attention" pill picked a focus; it replaces the status filter until cleared. */
  focus: WorkshopFocus | null = null;
  readonly focusLabel = FOCUS_LABEL;
  /** Every workshop the stream delivered; null until the first delivery. */
  all: any[] | null = null;
  overview: WorkshopOverview = workshopOverview([], Date.now());
  spotlight: any[] = [];
  readonly spotLimit = SPOT_LIMIT;
  private now = Date.now();

  constructor(
    private firestore: Firestore,
    private router: Router,
    private snackBar: MatSnackBar,
    public dialog: MatDialog,
    private accessService: WorkshopAccessService,
  ) {
    const workshopRef = collection(this.firestore, 'workshopconfiguration');
    this.workshops$ = collectionData(workshopRef, { idField: 'id' });
  }

  async ngOnInit() {
    this.loadWorkshopAccess();
    this.sub = this.workshops$.subscribe(list => this.zone.run(() => {
      this.all = list || [];
      this.recompute();
    }));
  }

  /** Who may create, edit and switch workshops, and who may open the new users screen. */
  private async loadWorkshopAccess(): Promise<void> {
    try {
      const [profileId, lists] = await Promise.all([
        this.accessService.currentProfileId(),
        this.accessService.getAdminLists(),
      ]);
      this.canEdit = canEditWorkshopsRule(profileId, lists);
      this.canNewUsers = canOpenNewUsersRule(profileId, lists);
      this.canScheduled = canSeeScheduledRule(profileId, lists);
    } catch (error) {
      // Nothing is open by default, so a failed read leaves them closed.
      console.error('Error loading workshop access:', error);
      this.canEdit = false;
      this.canNewUsers = false;
      this.canScheduled = false;
    }
  }

  private denyEdit(): void {
    this.snackBar.open('You do not have access to change workshops.', 'Close', { duration: 3000 });
  }

  applyFilters(): void { this.recompute(); }

  /** Re-derive the overview, Live now and the list from the last delivery and the current filters. */
  recompute(): void {
    const all = this.all || [];
    this.now = Date.now();
    this.overview = workshopOverview(all, this.now);
    this.spotlight = liveSpotlight(all);
    this.applyAllFilters(all);
  }

  setStatus(status: WorkshopStatusFilter): void {
    this.statusFilter = status;
    this.focus = null;
    this.recompute();
  }

  setType(type: WorkshopTypeFilter): void {
    this.typeFilter = type;
    this.recompute();
  }

  /** At-a-glance cards: Live now / Test mode / Completed are statuses; Running / Starting soon are focuses. */
  pickGlance(what: 'live' | 'running' | 'soon' | 'testmode' | 'completed'): void {
    if (what === 'live') return this.setStatus('active');
    if (what === 'testmode') return this.setStatus('testmode');
    if (what === 'completed') return this.setStatus('completed');
    this.setFocus(what);
  }

  setFocus(focus: WorkshopFocus): void {
    this.focus = focus;
    this.recompute();
  }

  clearFocus(): void {
    this.focus = null;
    this.statusFilter = 'active';
    this.recompute();
  }

  isGlanceOn(what: 'live' | 'running' | 'soon' | 'testmode' | 'completed'): boolean {
    if (what === 'running' || what === 'soon') return this.focus === what;
    if (this.focus) return false;
    return (what === 'live' && this.statusFilter === 'active')
      || (what === 'testmode' && this.statusFilter === 'testmode')
      || (what === 'completed' && this.statusFilter === 'completed');
  }

  onSearch(value: string): void {
    this.search = value;
    this.recompute();
  }

  clearSearchAndShowAll(): void {
    this.search = '';
    this.setStatus('all');
  }

  /** "See all live": the list on Active, scrolled into view. */
  showAllLive(): void {
    this.setStatus('active');
    setTimeout(() => document.getElementById('wsx-all')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  progress(w: any): WorkshopProgress {
    return workshopProgress(w, this.now);
  }

  dateRange(w: any): string {
    return dateRangeLabel(w);
  }

  /** The "Ended … — not marked completed" note under a title: Needs attention's rule (test workshops left out). */
  isEnded(w: any): boolean {
    return needsCloseout(w, this.now);
  }

  /** Channel pills on a Live now card: the three live switches. */
  channels(w: any): { key: string; label: string; on: boolean }[] {
    return [
      { key: 'app', label: 'App', on: w?.active === true },
      { key: 'web', label: 'Web', on: w?.webactive === true },
      { key: 'eiflix', label: 'EiFlix', on: w?.eiflixmobileactive === true },
    ];
  }

  trackById = (_: number, w: any) => w?.id;

  setSortField(field: 'created' | 'startDate' | 'endDate'): void {
    if (this.sortField === field) {
      this.sortDirection = this.sortDirection === 'asc' ? 'desc' : 'asc';
    } else {
      this.sortField = field;
      this.sortDirection = 'desc';
    }
    this.recompute();
  }

  applyAllFilters(workshops: any[]): any[] {
    const result = filterWorkshops(workshops, this.statusFilter, this.typeFilter, { focus: this.focus, query: this.search, now: this.now });

    result.sort((a, b) => {
      let aVal = 0, bVal = 0;
      if (this.sortField === 'created') {
        aVal = a['created']?.toDate?.()?.getTime() ?? 0;
        bVal = b['created']?.toDate?.()?.getTime() ?? 0;
      } else if (this.sortField === 'startDate') {
        aVal = a['detailpage']?.workshopStartDate?.toDate?.()?.getTime() ?? 0;
        bVal = b['detailpage']?.workshopStartDate?.toDate?.()?.getTime() ?? 0;
      } else if (this.sortField === 'endDate') {
        aVal = a['detailpage']?.workshopEndDate?.toDate?.()?.getTime() ?? 0;
        bVal = b['detailpage']?.workshopEndDate?.toDate?.()?.getTime() ?? 0;
      }
      return this.sortDirection === 'asc' ? aVal - bVal : bVal - aVal;
    });

    this.filteredWorkshops = result;
    return result;
  }

  route(routeto: string, id?: any) {
    if (!this.canEdit) { this.denyEdit(); return; }
    if (routeto === 'create') {
      // v2: open the editor on a fresh Firestore id; the document is created on the first save.
      const newId = doc(collection(this.firestore, 'workshopconfiguration')).id;
      window.open(`/workshopconfig/${newId}`, '_blank');
    } else if (routeto === 'edit') {
      window.open(`/workshopconfig/${id.docid}`, '_blank');
    }
  }

  async dashboardNavigation(workshop: any): Promise<void> {
    try {
      window.open(`/workshop_dashboard/${workshop['id']}`, '_blank');
    } catch (error) {
      console.error('Error:', error);
    }
  }

  /** The Live feed of completed steps (shown on Active rows only), in a new tab like the Dashboard. */
  openLive(workshop: any): void {
    window.open('/workshoplive/' + workshop.id, '_blank');
  }

  private popupBannerOpening = false;
  /** EiFlix popup banner — edits the single `classify/eiflixpopupbanner` document. */
  async openPopupBannerDialog() {
    // The dynamic import leaves a window in which a second click would open a
    // second dialog; two editors on one document means the stale one can revert
    // the other's save.
    if (this.popupBannerOpening) return;
    this.popupBannerOpening = true;
    try {
      const { PopupBannerComponent } = await import('./popup-banner/popup-banner.component');
      const ref = this.dialog.open(PopupBannerComponent, {
        width: '980px', maxWidth: '96vw', maxHeight: '92vh',
        autoFocus: false, panelClass: 'popup-banner-dialog',
      });
      ref.afterClosed().subscribe(() => { this.popupBannerOpening = false; });
    } catch (e) {
      console.error('Could not open the popup banner editor:', e);
      this.popupBannerOpening = false;
    }
  }

  openEiflixBannerDialog() {
    this.dialog.open(EiflixBannerComponent, {
      width: '100vw',
      height: '100vh',
      maxWidth: '100vw',
      maxHeight: '100vh',
      autoFocus: false,
      panelClass: 'eiflix-banner-dialog'
    });
  }

  // Open the New Users profile page in a new browser tab.
  openNewUsersTab() {
    if (!this.canNewUsers) {
      this.snackBar.open('You do not have access to the new users screen.', 'Close', { duration: 3000 });
      return;
    }
    const url = this.router.serializeUrl(this.router.createUrlTree(['/newusersprofile']));
    window.open(url, '_blank');
  }

  ngOnDestroy() {
    this.sub?.unsubscribe();
    this.dialog.closeAll();
  }
  

  openRefferalcodeDialog() {
    const dialogRef = this.dialog.open(WorkshopDialogComponent, {
      width: '400px'
    });

    dialogRef.afterClosed().subscribe(async (value: string | undefined) => {
      if (!value) return;
      try {
        const ref = doc(this.firestore, 'static meta data', 'Subscriber Code');
        await updateDoc(ref, { referralcode: value });
        this.snackBar.open('Referral code updated successfully!', 'Close', { duration: 2000 });
      } catch (error) {
        console.error('Error updating referral code:', error);
        this.snackBar.open('Error updating referral code. Please try again.', 'Close', { duration: 3000 });
      }
    });
  }

  routeToProducts(): void {
    window.open('/productpageworkshop', '_blank');
  }

  async onWorkshopStatusChange(workshop: any, event: any): Promise<void> {
    const isActive = event.checked;
    if (!this.canEdit) { event.source.checked = !isActive; this.denyEdit(); return; }
    const title = workshop?.detailpage?.title || 'this workshop';
    const confirmed = window.confirm(
      `Are you sure you want to ${isActive ? 'activate' : 'deactivate'} "${title}"?`
    );
    if (!confirmed) {
      event.source.checked = !isActive;
      return;
    }
    try {
      const workshopRef = doc(this.firestore, `workshopconfiguration/${workshop.docid}`);
      await updateDoc(workshopRef, { active: isActive });
      this.snackBar.open(
        `Workshop ${isActive ? 'activated' : 'deactivated'} successfully!`,
        'Close', { duration: 2000 }
      );
      workshop.active = isActive;
    } catch (error) {
      console.error('Error updating workshop status:', error);
      event.source.checked = !isActive;
      this.snackBar.open('Error updating workshop status. Please try again.', 'Close', { duration: 3000 });
    }
  }

  async onWorkshopWebStatusChange(workshop: any, event: any): Promise<void> {
    const isActive = event.checked;
    if (!this.canEdit) { event.source.checked = !isActive; this.denyEdit(); return; }
    const title = workshop?.detailpage?.title || 'this workshop';
    const confirmed = window.confirm(
      `Are you sure you want to ${isActive ? 'activate' : 'deactivate'} "${title}" on the web?`
    );
    if (!confirmed) {
      event.source.checked = !isActive;
      return;
    }
    try {
      const workshopRef = doc(this.firestore, `workshopconfiguration/${workshop.docid}`);
      await updateDoc(workshopRef, { webactive: isActive });
      this.snackBar.open(
        `Workshop ${isActive ? 'activated' : 'deactivated'} on web successfully!`,
        'Close', { duration: 2000 }
      );
      workshop.webactive = isActive;
    } catch (error) {
      console.error('Error updating workshop web status:', error);
      event.source.checked = !isActive;
      this.snackBar.open('Error updating workshop web status. Please try again.', 'Close', { duration: 3000 });
    }
  }

  async onWorkshopMobileStatusChange(workshop: any, event: any): Promise<void> {
    const isActive = event.checked;
    if (!this.canEdit) { event.source.checked = !isActive; this.denyEdit(); return; }
    const title = workshop?.detailpage?.title || 'this workshop';
    const confirmed = window.confirm(
      `Are you sure you want to ${isActive ? 'activate' : 'deactivate'} "${title}" on EiFlix mobile?`
    );
    if (!confirmed) {
      event.source.checked = !isActive;
      return;
    }
    try {
      const workshopRef = doc(this.firestore, `workshopconfiguration/${workshop.docid}`);
      await updateDoc(workshopRef, { eiflixmobileactive: isActive });
      this.snackBar.open(
        `Workshop ${isActive ? 'activated' : 'deactivated'} on EiFlix mobile successfully!`,
        'Close', { duration: 2000 }
      );
      workshop.eiflixmobileactive = isActive;
    } catch (error) {
      console.error('Error updating workshop EiFlix mobile status:', error);
      event.source.checked = !isActive;
      this.snackBar.open('Error updating workshop EiFlix mobile status. Please try again.', 'Close', { duration: 3000 });
    }
  }

  async onWorkshopCompletedChange(workshop: any, event: any): Promise<void> {
    const isCompleted = event.checked;
    const ok = await this.markCompleted(workshop, isCompleted);
    if (!ok) event.source.checked = !isCompleted;
  }

  /**
   * Mark a workshop completed (or not) after the same confirm — the table's switch and the Live now cards' ⋯ menu
   * both land here. Resolves true when the write went through.
   */
  async markCompleted(workshop: any, isCompleted: boolean): Promise<boolean> {
    if (!this.canEdit) { this.denyEdit(); return false; }
    const title = workshop?.detailpage?.title || 'this workshop';
    const confirmed = window.confirm(
      `Are you sure you want to mark "${title}" as ${isCompleted ? 'completed' : 'pending'}?`
    );
    if (!confirmed) return false;
    try {
      const workshopRef = doc(this.firestore, `workshopconfiguration/${workshop.docid}`);
      // Completed ON stamps the completion time (server clock); OFF clears it.
      // The workshop dashboard's New Sign-ups window ends at this date when set,
      // otherwise at the planned workshop end date.
      await updateDoc(workshopRef, {
        workshopcompleted: isCompleted,
        workshopcompletedat: isCompleted ? serverTimestamp() : deleteField(),
      });
      this.snackBar.open(
        `Workshop marked as ${isCompleted ? 'completed' : 'pending'} successfully!`,
        'Close', { duration: 2000 }
      );
      workshop.workshopcompleted = isCompleted;
      // Mirror the write locally; the live collectionData stream replaces the
      // row with the server-resolved timestamp moments later.
      if (isCompleted) {
        workshop.workshopcompletedat = Timestamp.now();
      } else {
        delete workshop.workshopcompletedat;
      }
      this.recompute();
      return true;
    } catch (error) {
      console.error('Error updating completion status:', error);
      this.snackBar.open('Error updating completion status. Please try again.', 'Close', { duration: 3000 });
      return false;
    }
  }

  typeLabel(w: any): string {
    return workshopTypeLabel(w);
  }

  isTestMode(w: any): boolean {
    return isTestModeWorkshop(w);
  }

  isActive(w: any): boolean {
    return isActiveWorkshop(w);
  }

  async duplicateWorkshop(workshop: any): Promise<void> {
    if (!this.canEdit) { this.denyEdit(); return; }
    const title = workshop?.detailpage?.title || 'this workshop';
    const confirmed = window.confirm(`Are you sure you want to duplicate "${title}"?`);
    if (!confirmed) return;
    try {
      const workshopRef = doc(this.firestore, `workshopconfiguration/${workshop.docid}`);
      const workshopSnap = await getDoc(workshopRef);
      if (workshopSnap.exists()) {
        // A copy never carries the source's completion date (the moment the SOURCE was marked completed);
        // everything else is copied as before.
        const { workshopcompletedat: _sourceCompletedAt, ...workshopData } = workshopSnap.data();
        const newDocRef = await addDoc(collection(this.firestore, 'workshopconfiguration'), {
          ...workshopData,
          created: Timestamp.now(),
          active: false,
        });
        await updateDoc(newDocRef, { docid: newDocRef.id });
        this.snackBar.open('Workshop duplicated successfully!', 'Close', { duration: 2000 });
      }
    } catch (error) {
      console.error('Error duplicating workshop:', error);
      this.snackBar.open('Error duplicating workshop. Please try again.', 'Close', { duration: 3000 });
    }
  }
}