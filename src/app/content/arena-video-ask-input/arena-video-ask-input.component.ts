import { Component, TemplateRef, ViewChild } from '@angular/core';
import { MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatPaginator, MatPaginatorModule } from '@angular/material/paginator';
import { MatSort, MatSortModule } from '@angular/material/sort';
import { MatTableDataSource, MatTableModule } from '@angular/material/table';
import { DomSanitizer } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { LoadingProgressComponent } from '../../loading-progress/loading-progress.component';
import { collection, collectionSnapshots, doc, Firestore, getCountFromServer, getDocs, query, setDoc, updateDoc, where, writeBatch } from '@angular/fire/firestore';
import { ref, uploadBytes, getDownloadURL, Storage } from '@angular/fire/storage';
import { Subject, takeUntil } from 'rxjs';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { FormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { AuthguardService } from '../../authguard.service';

/** Step 4 tabs: Active / Inactive use the existing `active` switch; Archived is the new flag. */
export type TemplateTab = 'active' | 'inactive' | 'archived'

export function templateTab(row: any): TemplateTab {
  if (row?.archived === true) return 'archived'
  return row?.active === true ? 'active' : 'inactive'
}

@Component({
  selector: 'app-arena-video-ask-input',
  imports: [
    MatFormFieldModule,
    MatSelectModule,
    FormsModule,
    CommonModule,
    MatTableModule,
    MatSortModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
    MatPaginatorModule,
    MatSlideToggleModule,
    MatButtonToggleModule,
    MatDialogModule,
    RouterLink
  ],
  templateUrl: './arena-video-ask-input.component.html',
  styleUrl: './arena-video-ask-input.component.css'
})
export class ArenaVideoAskInputComponent {
  videoAskForm = {
    eventid: null,
    questiontype: null,
    questionurl: null,
    active: null,
    description: null,
    url: null,
    filename: null,
    uploadurl: null,
    title: null
  }
  eventlist = []
  // table
  displayedColumns: string[] = ['title', 'description', 'eventref', 'questiontype', 'questionurl', 'answers', 'active', 'edit', 'archive'];
  dataSource: MatTableDataSource<any> = new MatTableDataSource();
  /** Every template, all tabs; the table shows the current tab's slice. */
  allTemplates: any[] = []
  tab: TemplateTab = 'active'
  /** The New Video Ask form is open. */
  showCreate = false
  tabCounts = { active: 0, inactive: 0, archived: 0 }

  /** arenavideoask docid -> number of participantvideoask answers (counted on the server, one field). */
  answerCounts: { [docid: string]: number } = {}
  private countLoading = new Set<string>()

  editForm = {
    docid: null,
    title: null,
    description: null,
    eventid: null,
    questiontype: null,
    questionurl: null,
    wasActive: false,
    originalEventid: null,
    originalType: null,
    url: null,
    filename: null,
    uploadurl: null
  }
  editDialogRef: MatDialogRef<any>
  saving = false
  loggedInProfileid: string | null = null

  @ViewChild(MatPaginator) paginator: MatPaginator;
  @ViewChild(MatSort) sort: MatSort
  @ViewChild('editDialog') editDialog: TemplateRef<any>

  mapVideoaskByEvent = {}
  mapEvent = {}
  private subscription = new Subject<void>();

  constructor(
    private firestore: Firestore,
    private sanitizer: DomSanitizer,
    private storage: Storage,
    private dialog: MatDialog,
    private guard: AuthguardService
  ) {
    this.guard.getRoles().then(roles => this.loggedInProfileid = roles?.['profile_ref']?.id ?? null).catch(() => {})

    const eventcollectionRef = collection(this.firestore, 'event collection')
    getDocs(eventcollectionRef).then(snap => {
      this.eventlist = snap.docs.map(e => {
        let element = e.data()
        element['id'] = e.id
        this.mapEvent[e.id] = element
        return element
      })
    })
    const arenavideoaskRef = collection(this.firestore, 'arenavideoask')
    collectionSnapshots(arenavideoaskRef).pipe(takeUntil(this.subscription)).subscribe(snapdata => {
      let snap = snapdata.map(doc => ({ id: doc.id, ...doc.data(), docid: doc.data()['docid'] ?? doc.id }))
      this.allTemplates = snap
      this.applyTab()
      // One count query per template (~80 today), so sorting by Answers is right across pages.
      snap.forEach(t => this.ensureCount(t['docid']))
      this.mapVideoaskByEvent = {}
      for (let i = 0; i < snap.length; i++) {
        const element = snap[i];
        if (element['eventref'] != null) {
          this.mapVideoaskByEvent[element['eventref'].path] = this.mapVideoaskByEvent[element['eventref'].path] || []
          this.mapVideoaskByEvent[element['eventref'].path].push(element)
        }
      }
    })
  }

  ngOnDestroy(): void {
    this.subscription.next();
    this.subscription.complete();
  }

  ngAfterViewInit() {
    // Column headers sort for real now (MatSortModule was never imported, so they were inert).
    this.dataSource.sortingDataAccessor = (row: any, column: string) => {
      if (column === 'eventref') return this.eventName(row).toLowerCase()
      if (column === 'answers') return this.answerCounts[row['docid']] ?? -1
      if (column === 'createddate') return row['createddate']?.toMillis?.() ?? 0
      const value = row[column]
      return typeof value === 'string' ? value.toLowerCase() : (value ?? '')
    }
    this.dataSource.paginator = this.paginator;
    this.dataSource.sort = this.sort;
  }

  // ------------------------------------------------------------------ tabs

  setTab(tab: TemplateTab) {
    this.tab = tab
    this.applyTab()
    if (this.paginator) this.paginator.firstPage()
  }

  private applyTab() {
    this.tabCounts = { active: 0, inactive: 0, archived: 0 }
    this.allTemplates.forEach(t => this.tabCounts[templateTab(t)]++)
    this.dataSource.data = this.allTemplates.filter(t => templateTab(t) === this.tab)
  }

  applyFilter(event: Event) {
    const filterValue = (event.target as HTMLInputElement).value;
    this.dataSource.filter = filterValue.trim().toLowerCase();
    if (this.dataSource.paginator) {
      this.dataSource.paginator.firstPage();
    }
  }

  eventName(row: any): string {
    return row?.eventref ? (this.mapEvent[row.eventref.id]?.['name'] ?? row.eventref.id) : ''
  }

  // --------------------------------------------------------------- answer counts

  async ensureCount(docid: string) {
    if (!docid || this.answerCounts[docid] !== undefined || this.countLoading.has(docid)) return
    this.countLoading.add(docid)
    try {
      const snap = await getCountFromServer(query(collection(this.firestore, 'participantvideoask'), where('videoaskid', '==', docid)))
      this.answerCounts[docid] = snap.data().count
    } catch (error) {
      console.error('Video Ask answer count failed', error)
    }
    this.countLoading.delete(docid)
  }

  // ------------------------------------------------------------------ create

  async uploadThumbnail(event: any) {
    const file: File = event.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = (e: any) => {
        this.videoAskForm.url = e.target.result;
        this.videoAskForm.filename = file.name;
        this.videoAskForm.uploadurl = file;
      };
    }
  }

  async uploadVideo(event: any) {
    const file: File = event.target.files[0];
    if (file) {
      this.videoAskForm.url = URL.createObjectURL(file);
      this.videoAskForm.filename = file.name;
      this.videoAskForm.uploadurl = file;
    }
  }

  sanitize(url: string) {
    return this.sanitizer.bypassSecurityTrustResourceUrl(url);
  }

  async onSubmit() {
    if (this.videoAskForm.uploadurl != null) {
      let loading = this.dialog.open(LoadingProgressComponent, {
        data: {
          msg: "Please Wait Uploading ..........."
        },
        disableClose: true
      })
      this.videoAskForm.questionurl = await this.uploadFile(this.videoAskForm.filename, this.videoAskForm.uploadurl)
      const id = doc(collection(this.firestore, 'content_urls')).id
      let docData = {
        docid: id,
        createddate: new Date(),
        description: this.videoAskForm.description,
        active: this.videoAskForm.active,
        eventref: this.videoAskForm.eventid != null ? doc(this.firestore, 'event collection', this.videoAskForm.eventid) : null,
        questiontype: this.videoAskForm.questiontype,
        questionurl: this.videoAskForm.questionurl,
        title: this.videoAskForm.title
      }
      if (docData['active'] === true) {
        await this.updateVideoAskDocUnActive(docData)
      }
      const arenavideoaskRef = doc(this.firestore, 'arenavideoask', id);
      await setDoc(arenavideoaskRef, docData).then(() => {
        this.videoAskForm = {
          eventid: null,
          questiontype: null,
          questionurl: null,
          active: null,
          description: null,
          url: null,
          filename: null,
          uploadurl: null,
          title: null
        }
        loading.close()
      })
    } else {
      alert("please select image (or) video")
    }
  }

  /** Uploads a question image/video to Storage and returns its download URL (null on failure). */
  private async uploadFile(filename: string, file: File): Promise<string | null> {
    const filepath = "Arena VideoAsk/" + new Date().toISOString() + filename;
    const storageRef = ref(this.storage, filepath)
    try {
      const snapshot = await uploadBytes(storageRef, file)
      return await getDownloadURL(snapshot.ref)
    } catch (error) {
      console.error(error);
      return null
    }
  }

  // ------------------------------------------------------------------ edit

  onEdit(row: any) {
    this.editForm = {
      docid: row['docid'],
      title: row['title'] ?? null,
      description: row['description'] ?? null,
      eventid: row['eventref']?.id ?? null,
      questiontype: row['questiontype'] ?? null,
      questionurl: row['questionurl'] ?? null,
      wasActive: row['active'] === true,
      originalEventid: row['eventref']?.id ?? null,
      originalType: row['questiontype'] ?? null,
      url: null,
      filename: null,
      uploadurl: null
    }
    this.ensureCount(row['docid'])
    this.editDialogRef = this.dialog.open(this.editDialog, {
      width: '560px',
      maxWidth: '96vw',
      // the dialog renders outside :host, so it needs the page's colour variables (see CSS)
      panelClass: 'ava-edit-panel'
    })
  }

  onEditFile(event: any) {
    const file: File = event.target.files[0];
    if (!file) return
    this.editForm.filename = file.name
    this.editForm.uploadurl = file
    this.editForm.url = URL.createObjectURL(file)
  }

  /** Changing image <-> video needs a new file, or the template would point at the wrong kind. */
  editNeedsFile(): boolean {
    return this.editForm.questiontype !== this.editForm.originalType && !this.editForm.uploadurl
  }

  async onUpdate() {
    if (this.saving || this.editNeedsFile()) return
    this.saving = true
    const update: any = {
      title: this.editForm.title,
      description: this.editForm.description,
      eventref: this.editForm.eventid != null ? doc(this.firestore, 'event collection', this.editForm.eventid) : null,
      questiontype: this.editForm.questiontype
    }
    if (this.editForm.uploadurl) {
      const url = await this.uploadFile(this.editForm.filename, this.editForm.uploadurl)
      if (!url) {
        this.saving = false
        alert('The new question file did not upload. Nothing was changed.')
        return
      }
      update.questionurl = url
    }
    // An active template moved to another event stays the only active one there.
    if (this.editForm.wasActive && update.eventref && this.editForm.eventid !== this.editForm.originalEventid) {
      await this.updateVideoAskDocUnActive({ docid: this.editForm.docid, eventref: update.eventref })
    }
    await updateDoc(doc(this.firestore, 'arenavideoask', this.editForm.docid), update)
    this.saving = false
    this.editDialogRef.close()
  }

  // ------------------------------------------------------------------ active

  async docChange(event, row: any) {
    if (event.checked === true) {
      await this.updateVideoAskDocUnActive(row)
    }
    const arenavideoaskRef = doc(this.firestore, 'arenavideoask', row['docid']);
    updateDoc(arenavideoaskRef, {
      active: event.checked
    })
  }

  /** One active template per event: switches the event's other templates off. */
  async updateVideoAskDocUnActive(row: any) {
    const path = row?.['eventref']?.path
    if (!path || this.mapVideoaskByEvent[path] == undefined) return
    let batch = writeBatch(this.firestore)
    for (let i = 0; i < this.mapVideoaskByEvent[path].length; i++) {
      const element = this.mapVideoaskByEvent[path][i];
      if (element['docid'] != row['docid']) {
        const arenavideoaskRef = doc(this.firestore, 'arenavideoask', element['docid']);
        batch.update(arenavideoaskRef, { active: false })
        if (i != 0 && i % 450 === 0) {
          await batch.commit().then(() => {
            batch = writeBatch(this.firestore)
          })
        }
      }
    }
    await batch.commit()
  }

  // ------------------------------------------------------------------ archive

  /**
   * Archive replaces Delete (Step 4). The template and its question file are kept, so old answers
   * keep their question and any place that already assigns it keeps working; it is switched off,
   * so live events stop offering it. Restore puts it back under Inactive.
   */
  async archive(row: any) {
    const ok = confirm(`Archive "${row['title'] ?? 'this template'}"?\n\nIt is switched off, so live events stop offering it. Old answers keep their question. You can restore it from the Archived tab.`)
    if (!ok) return
    await updateDoc(doc(this.firestore, 'arenavideoask', row['docid']), {
      archived: true,
      archivedat: new Date(),
      archivedby: this.loggedInProfileid,
      active: false
    })
  }

  async restore(row: any) {
    await updateDoc(doc(this.firestore, 'arenavideoask', row['docid']), { archived: false })
  }
}
