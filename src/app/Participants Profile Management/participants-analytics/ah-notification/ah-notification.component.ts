import { Component } from '@angular/core';
import { DocumentReference, Firestore, doc, docData, query, where, getDocs, collectionData, serverTimestamp, arrayUnion, setDoc, collection, addDoc, orderBy, updateDoc, deleteDoc } from '@angular/fire/firestore';
import { Storage, ref, uploadBytes, getDownloadURL } from '@angular/fire/storage';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { AuthguardService } from '../../../authguard.service';
import { Observable, Subject, takeUntil } from 'rxjs';
import { LoadingProgressComponent } from '../../../loading-progress/loading-progress.component';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { RECEIVING_APPS, receivingAppsFrom, receivingAppText } from './receiving-apps';
import { missedDueAt as missedDueAtOf, savedStatus, SavedKind, SavedStatus } from './schedule-status';
import { MAT_DIALOG_DATA } from '@angular/material/dialog';
import { Inject } from '@angular/core';

/** One app's card in the phone preview. */
interface PreviewApp { value: string; name: string; label: string; letter: string; logoClass: string; first: boolean; }
/** One row of the Saved list. */
interface SavedItem { row: any; status: SavedStatus; appLabels: string[]; people: number; }

const APP_LOOKS: Record<string, { letter: string; logoClass: string }> = {
  breakthroughsapp: { letter: 'B', logoClass: 'ahn-logo-bt' },
  eiflixapp: { letter: 'E', logoClass: 'ahn-logo-ef' },
  solarvoiceapp: { letter: 'S', logoClass: 'ahn-logo-sv' },
};

function previewAppsFor(apps: string[]): PreviewApp[] {
  const list = RECEIVING_APPS.filter(a => apps.includes(a.value)).map((a, i) => ({
    value: a.value, name: a.label.toUpperCase(), label: a.label, ...APP_LOOKS[a.value], first: i === 0,
  }));
  return list.length ? list
    : [{ value: 'none', name: 'NO APP CHOSEN', label: '', letter: '?', logoClass: 'ahn-logo-none', first: true }];
}

/** Said when a chosen image does not upload: nothing is saved or scheduled without it. */
const IMAGE_UPLOAD_FAILED = "The image didn't upload, so nothing was saved. Try again, or remove the image.";
/** Said when a saved notification's image cannot be fetched for "Send now": nothing is sent without it. */
const SAVED_IMAGE_FAILED = "Couldn't get this notification's image, so nothing was sent. Try again, or remove the image.";

function labelOf(app: string): string {
  return RECEIVING_APPS.find(a => a.value === app)?.label || app;
}

/** "A", "A and B", "A, B and C". */
function joinWords(words: string[]): string {
  return words.length < 2 ? (words[0] || '') : words.slice(0, -1).join(', ') + ' and ' + words[words.length - 1];
}

function dateInputText(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function timeInputText(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

@Component({
  selector: 'app-ah-notification',
  imports: [
    ReactiveFormsModule,
    CommonModule,
    FormsModule,
    MatDialogModule,
  ],

  templateUrl: './ah-notification.component.html',
  styleUrl: './ah-notification.component.css'
})
export class AhNotificationComponent {

  allusers: boolean = false
  appUserList = []
  profileList = []
  selectedProfiles = []
  mapProfiles = {}
  eventLists = [{
    eventpath: "",
    eventname: "",
    checked: false,
  }]
  eventParticipants = [{
    eventpath: "",
    profilepath: ""
  }]
  title = "";
  subtitle = "";
  message = "";
  landingPage = null
  sticky: boolean = false;
  logged:boolean = true;
  notificationimage = null;
  // The apps the notification goes to (checkboxes). Breakthroughs alone by default, as before.
  readonly receivingAppChoices = RECEIVING_APPS;
  private _receivingApps: string[] = ['breakthroughsapp'];
  get receivingApps(): string[] { return this._receivingApps; }
  set receivingApps(apps: string[]) { this._receivingApps = apps; this.previewApps = previewAppsFor(apps); }
  /** The phone preview's cards: one per ticked app (kept as a field so the preview is not rebuilt every check). */
  previewApps: PreviewApp[] = previewAppsFor(['breakthroughsapp']);
  /** The ticked apps as stored in `receivingapp`: one app, 'all', or two joined by a comma (see receiving-apps.ts). */
  get receivingApp(): string { return receivingAppText(this.receivingApps); }

  // Array declarations
  templateArray = [];
  templateCategories = [];
  templateSubCategories = [];

  // Object declarations
  selectedTemplate: any = null;

  // String declarations
  searchCategory: string = "";
  searchSubCategory: string = "";
  broadcastname = "";
  view: string = "create";
  templateType: string = "Standard";
  searchFilter: string = "";

  // Edit mode
  isEditMode: boolean = false;
  editingDocId: string | null = null;

  templateForm: FormGroup
  categoryCollectionRef: DocumentReference
  private destroy$ = new Subject<void>()
  scheduled: boolean = false;
  scheduleDate: Date | null = null;
  scheduleTime: string = '';
  scheduleDateTime: Date | null = null;
  scheduletime: any = null;
  minDate: Date = new Date();
  profiles: string[] = [];
  heldProfileIds = new Set<string>();
  sendableRecipients: any[] = [];
  heldRecipients: any[] = [];
  showRecipients = false;

  // ── Redesign 2026-12-18 (mockup specs/journals/2026-12-18-notification-dialog-redesign/) ──
  tab: 'compose' | 'saved' = 'compose';
  /** Send now, or schedule from the form (new: schedule no longer needs save + clock icon first). */
  when: 'now' | 'later' = 'now';
  laterDate = '';   // yyyy-mm-dd (native date input)
  laterTime = '';   // HH:mm (native time input)
  readonly todayText = dateInputText(new Date());
  /** Soft advice only: the counters turn amber past these, nothing is blocked. */
  readonly titleAdvice = 65;
  readonly messageAdvice = 240;
  imagePreviewUrl: string | null = null;
  existingImageUrl: string | null = null;   // the saved notification's image while editing it
  imageRemoved = false;                     // editing: "Remove" pressed on its image
  imageError: string | null = null;
  editingTitle = '';
  /** Editing a notification that is still scheduled: "Send now" also turns its schedule off (no second send). */
  editingWasScheduled = false;

  savedRows: any[] = [];
  savedSearch = '';
  savedFilter: 'all' | SavedKind = 'all';
  savedPage = 0;
  readonly savedPageSize = 10;
  savedCounts = { all: 0, scheduled: 0, missed: 0, sent: 0, saved: 0 };
  savedFiltered: SavedItem[] = [];
  savedShown: SavedItem[] = [];
  notifications$!: Observable<any[]>;

  loadNotifications(): void {
    const ref = collection(this.firestore, 'savednotifications');
    const q = query(ref, orderBy('created', 'desc'));

    this.notifications$ = collectionData(q, { idField: 'id' });

    this.notifications$
      .pipe(takeUntil(this.destroy$))
      .subscribe(data => {
        this.savedRows = data;
        this.refreshSaved();
      });
  }

  /** Loads a saved notification into Compose to change, send or schedule it. */
  editNotification(row: any): void {
    this.resetNotificationForm();
    this.isEditMode = true;
    this.editingDocId = row.id;
    this.editingTitle = row.title || '';
    this.broadcastname = row.broadcastname || '';
    this.title = row.title || '';
    this.subtitle = row.subtitle || '';
    this.message = row.message || '';
    this.landingPage = row.landingpage || '';
    this.sticky = row.sticky || false;
    this.logged = row.logged !== false;   // was `row.logged || true`, which turned an unticked "log" back on
    this.receivingApps = receivingAppsFrom(row.receivingapp);
    this.notificationimage = null;
    this.existingImageUrl = row.notificationimage || null;
    const status = savedStatus(row);
    this.editingWasScheduled = status.kind === 'scheduled' || status.kind === 'missed';
    if (status.kind === 'scheduled' && status.at && status.at > new Date()) {
      // Still waiting: keep it scheduled at its time unless the admin changes it.
      this.when = 'later';
      this.laterDate = dateInputText(status.at);
      this.laterTime = timeInputText(status.at);
    }
    this.tab = 'compose';
  }

  /** "Schedule" / "Change time" / "Schedule again" on a saved row: Compose with "Later" chosen. */
  scheduleSaved(row: any): void {
    this.editNotification(row);
    this.chooseLater();
  }

  async deleteTable(row: any) {
    if (!row?.id) {
      console.error('Document ID missing');
      return;
    }

    const confirmed = confirm('Are you sure you want to delete this notification?');

    if (!confirmed) return;

    try {
      console.log('Deleting row:', row);

      const docRef = doc(this.firestore, 'savednotifications', row.id);
      await deleteDoc(docRef);
      if (this.editingDocId === row.id) this.cancelEdit();

      console.log('Document deleted successfully');

    } catch (error) {
      console.error('Error deleting document:', error);
    }
  }

  async sendFromTable(row: any): Promise<void> {
    if(confirm("are you sure want to send")){
    let notificationimage: File | null = null;
    if (row.notificationimage) {
      try {
        notificationimage = await this.withProgress("Getting the image", () => this.savedImageFile(row.notificationimage));
      } catch (error) {
        console.error('Saved image download failed:', error);
        this.openSnackBar(SAVED_IMAGE_FAILED, "OK");
        return;
      }
    }
    const data = {
      broadcastname: row.broadcastname || '',
      title: row.title || '',
      subtitle: row.subtitle || '',
      message: row.message || '',
      landingpage: row.landingpage || '',
      sticky: row.sticky || false,
      logged: row.logged !== false,
      receivingapp: receivingAppText(receivingAppsFrom(row.receivingapp)),
      notificationimage,
      scheduled: false,
      scheduletime: null
    };
      this.dialogRef.close(data);
    }
    // this.openSnackBar("Sending Notification...", "OK");
  }
  async updateNotification(): Promise<void> {
    if (!this.editingDocId) return;

    const dialogref = this.dialog.open(LoadingProgressComponent, {
      data: { msg: "Updating Notification" },
      disableClose: true
    });

    try {
      const docRef = doc(this.firestore, 'savednotifications', this.editingDocId);
      let notificationimage = undefined;
      if (this.notificationimage != null) {
        try {
          notificationimage = await this.uploadChosenImage(this.notificationimage);
        } catch {
          this.openSnackBar(IMAGE_UPLOAD_FAILED, "OK");
          return;
        }
      }

      let data: any = {
        broadcastname: this.broadcastname,
        title: [null, undefined, ""].includes(this.title) ? "" : this.title,
        subtitle: [null, undefined, ""].includes(this.subtitle) ? "" : this.subtitle,
        message: [null, undefined, ""].includes(this.message) ? "" : this.message,
        landingpage: [null, undefined, ""].includes(this.landingPage) ? "" : this.landingPage,
        sticky: this.sticky,
        logged: this.logged,
        receivingapp: this.receivingApp,
        updated: serverTimestamp()
      };

      if (notificationimage !== undefined) {
        data.notificationimage = notificationimage;
      } else if (this.imageRemoved) {
        data.notificationimage = null;
      }

      await updateDoc(docRef, data);
      this.openSnackBar("Notification Updated Successfully", "OK");
      this.cancelEdit();
    } catch (error) {
      console.error('Error updating notification:', error);
      this.openSnackBar("Error Updating Notification", "OK");
    } finally {
      dialogref.close();
    }
  }
  // async updateNotification(): Promise<void> {
  //   if (!this.editingDocId) return;

  //   const dialogref = this.dialog.open(LoadingProgressComponent, {
  //     data: {
  //       msg: "Updating Notification"
  //     },
  //     disableClose: true
  //   });

  //   try {
  //     const docRef = doc(this.firestore, 'savednotifications', this.editingDocId);

  //     let data: any = {
  //       broadcastname: this.broadcastname,
  //       title: [null, undefined, ""].includes(this.title) ? "" : this.title,
  //       subtitle: [null, undefined, ""].includes(this.subtitle) ? "" : this.subtitle,
  //       message: [null, undefined, ""].includes(this.message) ? "" : this.message,
  //       landingpage: [null, undefined, ""].includes(this.landingPage) ? "" : this.landingPage,
  //       sticky: this.sticky,
  //       updated: serverTimestamp()
  //     };

  //     await updateDoc(docRef, data);

  //     this.openSnackBar("Notification Updated Successfully", "OK");
  //     this.cancelEdit();
  //   } catch (error) {
  //     console.error('Error updating notification:', error);
  //     this.openSnackBar("Error Updating Notification", "OK");
  //   } finally {
  //     dialogref.close();
  //   }
  // }


  constructor(
    public guard: AuthguardService,
    public firestore: Firestore,
    public router: Router,
    public dialogRef: MatDialogRef<any>,
    @Inject(MAT_DIALOG_DATA) public data: any,
    private formbuilder: FormBuilder,
    public storage: Storage,
    private dialog: MatDialog,
    private snackBar: MatSnackBar) {

    this.templateForm = this.formbuilder.group({
      templateName: ['', { validators: [Validators.required] }],
      templateAlias: ['', { validators: [Validators.required], updateOn: "change" }],
      templateCategory: ['', { validators: [Validators.required], updateOn: "change" }],
      templateSubCategory: ['', { validators: [Validators.required], updateOn: "change" }],
    });

    // this.categoryCollectionRef = doc(this.firestore,"email validators","templateCategories")
    // docData(this.categoryCollectionRef).pipe(takeUntil(this.destroy$)).subscribe((data)=>{
    //   this.templateCategories = data['categories'] ?? []
    //   this.templateSubCategories = data['subcategories'] ?? []
    // });
  }

  ngOnInit(): void {
    if (this.data && Array.isArray(this.data)) {
      this.profiles = this.data
        .filter(selected => selected["profileid"] != null)
        .map(selected => selected["profileid"]);
      console.log("coneossProfilesconsoleeeee....:", this.profiles);
    } else {
      console.log('elsesss',this.data);
    }
    this.loadDeliveryHolds();
    this.loadNotifications();
  }

  ngOnDestroy() {
    this.destroy$.next()
    this.destroy$.complete()
    this.setPreview(null);
  }
  onDateTimeChange(): void {
    if (this.scheduleDate && this.scheduleTime) {
      const mergedDateTime = new Date(this.scheduleDate);
      const [hours, minutes] = this.scheduleTime.split(':').map(Number);
      mergedDateTime.setHours(hours);
      mergedDateTime.setMinutes(minutes);
      mergedDateTime.setSeconds(0);
      mergedDateTime.setMilliseconds(0);
      if (mergedDateTime > new Date()) {
        this.scheduleDateTime = mergedDateTime;
        this.scheduletime = mergedDateTime;
      } else {
        this.scheduleDateTime = null;
        this.scheduletime = null;
        this.openSnackBar("Please select a future date and time", "OK");
      }
    } else {
      this.scheduleDateTime = null;
      this.scheduletime = null;
    }
  }
  async fetchTemplates() {
    const collRef = collection(this.firestore, "notification templates")
    const q = query(collRef, where("templatevalidated", "==", true), where("type", "==", "notification"))
    collectionData(q).pipe(takeUntil(this.destroy$)).subscribe((templates) => {
      if (templates.length != 0) {
        this.templateArray = [];
        for (let i = 0; i < templates.length; i++) {
          const templatedata = templates[i];
          this.templateArray.push(templatedata);
        }
      } else {
        console.log("Templates Not Found");
      }
    })
  }

  sendValidation() {
    let check = false;
    let formValue = this.templateForm.value;
    if (this.view == 'select') {
      check = [null, undefined, ''].includes(this.broadcastname) || [null, undefined].includes(this.selectedTemplate) ? true : false;
    } else {
      check = [null, undefined, ''].includes(formValue['templateAlias'])
        || [null, undefined, ''].includes(formValue['templateName'])
        || [null, undefined, ''].includes(formValue['templateCategory'])
        || [null, undefined, ''].includes(formValue['templateSubCategory'])
        || [null, undefined, ''].includes(this.title)
        || [null, undefined, ''].includes(this.subtitle) ? true : false;
    }
    return check
  }


  onTemplateChange(event: any): void {
    this.selectedTemplate = event.value;
  }

  isTemplatePresent(): boolean {
    return Object.keys(this.selectedTemplate).length != 0;
  }

  importImages(value: FileList | null): void {
    const file = value && value.length ? value[0] : null;
    if (!file) return;
    if (file.size > 1024 * 1024) {
      this.imageError = `This image is ${this.fileSize(file.size)}. Choose one under 1 MB.`;
      return;
    }
    this.imageError = null;
    this.notificationimage = file;
    this.setPreview(URL.createObjectURL(file));
  }

  removeImage(): void {
    if (this.existingImageUrl) this.imageRemoved = true;
    this.existingImageUrl = null;
    this.notificationimage = null;
    this.imageError = null;
    this.setPreview(null);
  }

  /** The image shown in the form and preview: a newly chosen file, else the saved one. */
  get imageShown(): string | null {
    return this.imagePreviewUrl || this.existingImageUrl;
  }

  private setPreview(url: string | null): void {
    if (this.imagePreviewUrl) URL.revokeObjectURL(this.imagePreviewUrl);
    this.imagePreviewUrl = url;
  }

  fileSize(bytes: number): string {
    return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  openSnackBar(message: string, action: string) {
    this.snackBar.open(message, action);
  }

  /** When a scheduled row was due, if the 5-minute job left it unsent (see schedule-status.ts); else null. */
  missedDueAt(row: any): Date | null {
    return missedDueAtOf(row);
  }

  isAppTicked(app: string): boolean {
    return this.receivingApps.includes(app);
  }

  toggleApp(app: string, checked: boolean): void {
    const others = this.receivingApps.filter(a => a !== app);
    this.receivingApps = checked ? [...others, app] : others;
  }

  /** False (with a message) when no app is ticked: there is nowhere to send to. */
  private appsChosen(): boolean {
    if (this.receivingApps.length) return true;
    this.openSnackBar("Choose at least one app to send the notification to", "OK");
    return false;
  }

  async sendNotification(formValue, image: File | null = this.notificationimage) {
    if (!this.appsChosen()) return;
    const dialogref = this.dialog.open(LoadingProgressComponent, {
      data: {
        msg: "Sending Notification"
      },
      disableClose: true
    });

    // try {
    if (this.view == 'select') {
      // if(this.selectedTemplate['message'].trim().length != 0){
      //   let data = {
      //     broadcastname: this.broadcastname,
      //     title: this.selectedTemplate['title'],
      //     subtitle: [null, undefined, ""].includes(this.selectedTemplate['subtitle']) ? "" : this.selectedTemplate['subtitle'],
      //     message: this.selectedTemplate['message'],
      //     landingpage: [null, undefined, ""].includes(this.selectedTemplate['landingpage']) ? "" : this.selectedTemplate['landingpage'],
      //     sticky: this.sticky,
      //     notificationimage: [null, undefined, ""].includes(this.selectedTemplate['notificationimage']) ? null : this.selectedTemplate['notificationimage']
      //   }
      //   dialogref.close();
      //   this.openSnackBar("Notification Sent Successfully", "OK");
      //   console.log(data)
      //   this.dialogRef.close(data);
      // }
    } else if (this.view == 'create') {
      if (this.message.trim().length != 0) {
        // let data = {
        //   broadcastname: this.broadcastname,
        //   title: [null, undefined, ""].includes(this.title) ? "" : this.title,
        //   subtitle: [null, undefined, ""].includes(this.subtitle) ? "" : this.subtitle,
        //   message: [null, undefined, ""].includes(this.message) ? "" : this.message,
        //   landingpage: [null, undefined, ""].includes(this.landingPage) ? "" : this.landingPage,
        //   sticky: this.sticky,
        //   notificationimage: [null, undefined, ""].includes(this.notificationimage) ? null : this.notificationimage
        // }
        let data = {
          broadcastname: this.broadcastname,
          title: [null, undefined, ""].includes(this.title) ? "" : this.title,
          subtitle: [null, undefined, ""].includes(this.subtitle) ? "" : this.subtitle,
          message: [null, undefined, ""].includes(this.message) ? "" : this.message,
          landingpage: [null, undefined, ""].includes(this.landingPage) ? "" : this.landingPage,
          sticky: this.sticky,
          logged: this.logged,
          receivingapp: this.receivingApp,
          notificationimage: image ?? null,
          scheduled: false,  // Add this
          scheduletime: null  // Add this
        }
        console.log(data)
        dialogref.close();

        // If in edit mode, update instead of closing dialog
        // if (this.isEditMode) {
        //   await this.updateNotification();
        //   return;
        // }

        this.dialogRef.close(data);
        /*
        var notificationImage = null
        if(this.notificationimage != null){
          const filepath = "Notification Images/" + new Date().toISOString() + this.notificationimage.name;
          // await this.storage.upload(filepath, this.notificationimage).then(async completed => {
          //   await completed.ref.getDownloadURL().then(url => {
          //     notificationImage = url
          //   }).catch(err => {console.log(err);})
          // }).catch(err => {console.log(err);})
          try {
            const storageRef = ref(this.storage, filepath);
            const uploadResult = await uploadBytes(storageRef, this.notificationimage);
            const notificationImage = await getDownloadURL(uploadResult.ref);
            console.log('Upload completed:', notificationImage);
          } catch (error) {
            console.error('Upload failed:', error);
          }
        }
        
        let docID = doc(this.firestore,"inapp templates").id;
        let templatedata = {
          active: false,
          docid : docID,
          date : serverTimestamp(),
          createdby : this.guard.uid,
          templatealias : formValue['templateAlias'],
          templatelayout : "",
          templatename : formValue['templateName'],
          templatetype : this.templateType,
          category : formValue['templateCategory'],
          subcategory : formValue['templateSubCategory'],
          templatevalidated : false,
          templatestatus : "created" , 
          type : "notification",
          title: this.title.trim().length != 0 ? this.title.trim() : null,
          subtitle: this.subtitle.trim().length != 0 ? this.subtitle.trim() : null,
          message: this.message.trim(),
          landingpage: (this.landingPage ?? "").trim().length != 0 ? this.landingPage.trim() : null,
          sticky: this.sticky,
          notificationimage: notificationImage
        }
        */
        // if(this.sticky) {
        //   await this.firestore.collection("inapp templates").doc(docID).set(templatedata, {merge: true}).then(()=>{
        //     console.log("Template added Successfully");
        //     this.openSnackBar("Notification Sent Successfully", "OK");
        //     this.dialogRef.close(data);
        //     dialogref.close();
        //   }).catch((error)=>{
        //     console.log("Oops Error while creating Template",error);
        //   });
        // } else {
        //   await this.firestore.collection("notification templates").doc(docID).set(templatedata, {merge: true}).then(()=>{
        //     console.log("Template added Successfully");
        //     this.openSnackBar("Notification Sent Successfully", "OK");
        //     this.dialogRef.close(data);
        //     dialogref.close();
        //   }).catch((error)=>{
        //     console.log("Oops Error while creating Template",error);
        //   });
        // }
      }
    }
    // } catch {
    //   dialogref.close();
    //   this.openSnackBar("Error Sending Notification", "OK");
    // }
  }
  resetNotificationForm(): void {
    this.broadcastname = '';
    this.title = '';
    this.subtitle = '';
    this.message = '';
    this.landingPage = '';
    this.sticky = false;
    this.logged = true;
    this.receivingApps = ['breakthroughsapp'];
    this.notificationimage = null;
    this.isEditMode = false;
    this.editingDocId = null;
    this.existingImageUrl = null;
    this.imageRemoved = false;
    this.imageError = null;
    this.setPreview(null);
    this.editingTitle = '';
    this.editingWasScheduled = false;
    this.when = 'now';
    this.laterDate = '';
    this.laterTime = '';
  }
  async saveNotification(formValue) {
    if (!this.appsChosen()) return;
    if (this.isEditMode) {
      await this.updateNotification();
      return;
    }

    const dialogref = this.dialog.open(LoadingProgressComponent, {
      data: { msg: "Saving Notification" },
      disableClose: true
    });

    try {
      if (this.view == 'create') {
        if (this.message.trim().length != 0) {
          let notificationimage = null;
          if (this.notificationimage != null) {
            try {
              notificationimage = await this.uploadChosenImage(this.notificationimage);
            } catch {
              this.openSnackBar(IMAGE_UPLOAD_FAILED, "OK");
              return;
            }
          }

          let data = {
            broadcastname: this.broadcastname,
            title: [null, undefined, ""].includes(this.title) ? "" : this.title,
            subtitle: [null, undefined, ""].includes(this.subtitle) ? "" : this.subtitle,
            message: [null, undefined, ""].includes(this.message) ? "" : this.message,
            landingpage: [null, undefined, ""].includes(this.landingPage) ? "" : this.landingPage,
            sticky: this.sticky,
            logged: this.logged,
            receivingapp: this.receivingApp,
            notificationimage: notificationimage,
            created: serverTimestamp()
          };

          await addDoc(collection(this.firestore, 'savednotifications'), data);
          console.log(data);
          this.resetNotificationForm();
          this.openSnackBar("Saved — find it in the Saved tab", "OK");
        }
      }
    } catch (error) {
      console.error('Error saving notification:', error);
    } finally {
      dialogref.close();
    }
  }
  // async saveNotification(formValue) {
  //   // If in edit mode, update instead of creating new
  //   if (this.isEditMode) {
  //     await this.updateNotification();
  //     return;
  //   }

  //   const dialogref = this.dialog.open(LoadingProgressComponent, {
  //     data: {
  //       msg: "Saving Notification"
  //     },
  //     disableClose: true
  //   });
  //   try {
  //     if (this.view == 'select') {
  //     } else if (this.view == 'create') {
  //       if (this.message.trim().length != 0) {
  //         let data = {
  //           broadcastname: this.broadcastname,
  //           title: [null, undefined, ""].includes(this.title) ? "" : this.title,
  //           subtitle: [null, undefined, ""].includes(this.subtitle) ? "" : this.subtitle,
  //           message: [null, undefined, ""].includes(this.message) ? "" : this.message,
  //           landingpage: [null, undefined, ""].includes(this.landingPage) ? "" : this.landingPage,
  //           sticky: this.sticky,
  //           // notificationimage: [null, undefined, ""].includes(this.notificationimage) ? null : this.notificationimage,
  //           created: serverTimestamp()
  //         }
  //         const ref = await addDoc(
  //           collection(this.firestore, 'savednotifications'),
  //           data
  //         );
  //         console.log(data)
  //         this.resetNotificationForm();
  //         // dialogref.close();
  //       }
  //     }
  //   } catch (error) {
  //     console.error('Error saving notification:', error);
  //   } finally {
  //     dialogref.close();
  //   }
  // }
  async scheduleNotification(formValue) {
    if (!this.appsChosen()) return;
    const dialogref = this.dialog.open(LoadingProgressComponent, {
      data: {
        msg: "Scheduling Notification"
      },
      disableClose: true
    });

    try {
      if (this.message.trim().length != 0 && this.scheduleDateTime) {
        // Validate that the scheduled time is in the future
        if (this.scheduleDateTime <= new Date()) {
          dialogref.close();
          this.openSnackBar("Please select a future date and time", "OK");
          return;
        }

        // Validate that both date and time are selected
        if (!this.scheduleDate || !this.scheduleTime) {
          dialogref.close();
          this.openSnackBar("Please select both date and time", "OK");
          return;
        }

        let notificationimage = null;
        if (this.notificationimage != null) {
          const filepath = "Notification Images/" + new Date().toISOString() + this.notificationimage.name;
          try {
            const storageRef = ref(this.storage, filepath);
            const uploadResult = await uploadBytes(storageRef, this.notificationimage);
            notificationimage = await getDownloadURL(uploadResult.ref);
            console.log('Upload completed:', notificationimage);
          } catch (error) {
            console.error('Upload failed:', error);
          }
        }

        let data = {
          broadcastname: this.broadcastname,
          title: [null, undefined, ""].includes(this.title) ? "" : this.title,
          subtitle: [null, undefined, ""].includes(this.subtitle) ? "" : this.subtitle,
          message: [null, undefined, ""].includes(this.message) ? "" : this.message,
          landingpage: [null, undefined, ""].includes(this.landingPage) ? "" : this.landingPage,
          sticky: this.sticky,
          logged: this.logged,
          receivingapp: this.receivingApp,
          notificationimage: notificationimage,
          scheduled: this.scheduled,
          scheduletime: this.scheduletime
        };

        console.log(data);
        dialogref.close();
        this.openSnackBar("Notification Scheduled Successfully for " + this.scheduleDateTime.toLocaleString(), "OK");
        this.dialogRef.close(data);
      } else {
        dialogref.close();
        this.openSnackBar("Please fill all required fields", "OK");
      }
    } catch (error) {
      console.error('Error scheduling notification:', error);
      dialogref.close();
      this.openSnackBar("Error Scheduling Notification", "OK");
    }
  }
  // getData(){
  //   this.firestore.collection("profile_data", ref => ref.orderBy("name")).snapshotChanges().subscribe(profile=>{
  //     var localProfile = []
  //     var localUser = []
  //     profile.forEach(doc=>{
  //       if(doc.payload.doc.data()["user_ref"] != null){
  //         localUser.push({
  //           profilepath: doc.payload.doc.ref.path,
  //           userpath: doc.payload.doc.data()["user_ref"]["path"]
  //         })
  //       }
  //       this.mapProfiles[doc.payload.doc.ref.path] = doc.payload.doc.data()["name"]
  //       localProfile.push(doc.payload.doc.ref.path)
  //     })
  //     this.profileList = localProfile
  //     this.appUserList = localUser
  //   })
  //   this.firestore.collection("event collection").get().toPromise().then(eventData=>{
  //     var localEvent = []
  //     eventData.forEach(event=>{
  //       localEvent.push({
  //         eventpath: event.ref.path,
  //         eventname: event.data()["name"],
  //         checked: false,
  //       })
  //     })
  //     this.eventLists = localEvent
  //   })
  //   this.firestore.collection("events_profiles").snapshotChanges().subscribe(eventParticipants=>{
  //     var localParticipants = []
  //     eventParticipants.forEach(participants=>{
  //       localParticipants.push({
  //         eventpath: participants.payload.doc.data()["event_ref"]["path"],
  //         profilepath: participants.payload.doc.data()["profile_ref"]["path"],
  //       })
  //     })
  //     this.eventParticipants = localParticipants
  //   })
  // }

  selectAll(value) {
    if (value) {
      this.selectedProfiles = this.profileList
      this.eventLists.forEach(event => event.checked = false)
    }
    else {
      this.selectedProfiles = []
    }
  }

  onEventSelect(index, value) {
    var eventpath = this.eventLists[index].eventpath
    if (value) {
      this.eventParticipants.filter(e => e.eventpath == eventpath).forEach(profile => {
        if (!this.selectedProfiles.includes(profile.profilepath)) this.selectedProfiles.push(profile.profilepath)
      })
    }
    else {
      this.eventParticipants.filter(e => e.eventpath == eventpath).forEach(profile => {
        if (this.selectedProfiles.includes(profile.profilepath)) {
          var valueIndex = this.selectedProfiles.findIndex(e => e == profile.profilepath)
          this.selectedProfiles.splice(valueIndex, 1)
        }
      })
    }
    this.selectedProfiles = this.selectedProfiles.concat([])
  }

  returnNameList(): string {
    var name = []
    this.selectedProfiles.forEach(path => name.push(this.mapProfiles[path]))
    return name.join(', ')
  }

  addCategory() {
    setDoc(this.categoryCollectionRef, {
      categories: arrayUnion(this.searchCategory)
    }, { merge: true }).then(() => {
      console.log("Category Added Successfully");
      this.templateForm.controls['templateCategory'].setValue(this.searchCategory);
      this.searchCategory = "";
    }).catch((error) => {
      console.log("Oops Error While Adding Category", error);
    });
  }


  addSubCategory() {
    setDoc(this.categoryCollectionRef, {
      subcategories: arrayUnion(this.searchSubCategory)
    }, { merge: true }).then(() => {
      console.log("Category Added Successfully");
      this.templateForm.controls['templateSubCategory'].setValue(this.searchSubCategory);
      this.searchSubCategory = "";
    }).catch((error) => {
      console.log("Oops Error While Adding Category", error);
    });
  }

  onSearchCategory() {
    let returnData = this.templateCategories;
    if (![null, undefined, ""].includes(this.searchCategory)) {
      return returnData.filter((e) => e.includes(this.searchCategory));
    } else {
      return this.templateCategories;
    }
  }

  onSearchSubCategory() {
    let returnData = this.templateSubCategories;
    if (![null, undefined, ""].includes(this.searchSubCategory)) {
      return returnData.filter((e) => e.includes(this.searchSubCategory));
    } else {
      return this.templateSubCategories;
    }
  }
  cancelEdit(): void {
    this.isEditMode = false;
    this.editingDocId = null;
    this.resetNotificationForm();
  }

  chooseLater(): void {
    this.when = 'later';
    if (!this.laterDate) this.laterDate = this.todayText;
  }

  /** The picked date + time (local), or null until both are set. */
  get laterAt(): Date | null {
    if (!this.laterDate || !this.laterTime) return null;
    const [y, m, d] = this.laterDate.split('-').map(Number);
    const [hh, mm] = this.laterTime.split(':').map(Number);
    if ([y, m, d, hh, mm].some(n => isNaN(n))) return null;
    return new Date(y, m - 1, d, hh, mm, 0, 0);
  }

  get laterError(): string | null {
    const at = this.laterAt;
    return at && at <= new Date() ? 'Pick a time in the future.' : null;
  }

  /** Title, message and at least one app: what every action needs. */
  get contentReady(): boolean {
    return !!(this.title || '').trim() && !!(this.message || '').trim() && this.receivingApps.length > 0;
  }

  /** The screen passed a list of people (most screens do); otherwise the screen decides who gets it. */
  get hasRecipientList(): boolean {
    return Array.isArray(this.data);
  }

  peopleText(n: number): string {
    return n === 1 ? '1 person' : `${n} people`;
  }

  get sendRowLabel(): string {
    return this.hasRecipientList ? `Send now to ${this.peopleText(this.sendableRecipients.length)}` : 'Send now';
  }

  get footNote(): string {
    if (!this.receivingApps.length) return 'Choose an app to continue.';
    if (!(this.title || '').trim() || !(this.message || '').trim()) return 'Add a title and a message to continue.';
    if (this.when === 'later' && !this.laterAt) return 'Pick a date and a time.';
    const apps = joinWords(this.receivingApps.map(labelOf));
    if (!this.hasRecipientList) return `Goes out in ${apps}.`;
    if (!this.sendableRecipients.length) return 'No one to send to — everyone selected is on hold.';
    return `Goes to ${this.peopleText(this.sendableRecipients.length)} in ${apps}.`;
  }

  recipientName(r: any): string {
    return r?.['name'] || r?.['metadata']?.['name'] || 'Unknown';
  }

  recipientEmail(r: any): string {
    return r?.['email'] || r?.['metadata']?.['email'] || '';
  }

  /** Main button, "Now": sends what is on screen. Editing a scheduled one also turns its schedule off. */
  async sendNow(): Promise<void> {
    if (!this.appsChosen()) return;
    let image: File | null = this.notificationimage;
    if (!image && this.existingImageUrl) {
      // Editing a saved one with its image kept: the screens upload a file, never a link (see savedImageFile).
      try {
        image = await this.withProgress("Getting the image", () => this.savedImageFile(this.existingImageUrl!));
      } catch (error) {
        console.error('Saved image download failed:', error);
        this.imageError = "Couldn't get the saved image. Try again, or remove it.";
        this.openSnackBar(SAVED_IMAGE_FAILED, "OK");
        return;
      }
    }
    if (this.isEditMode && this.editingDocId && this.editingWasScheduled) {
      try {
        await updateDoc(doc(this.firestore, 'savednotifications', this.editingDocId), { schedule: false });
      } catch (error) {
        console.error('Could not turn off the schedule before sending:', error);
      }
    }
    await this.sendNotification(this.templateForm.value, image);
  }

  /**
   * Uploads the chosen image and returns its link. A failed upload shows a message under the image and throws, so
   * the caller stops: nothing is saved or scheduled without the image the admin chose.
   */
  private async uploadChosenImage(file: File): Promise<string> {
    const filepath = "Notification Images/" + new Date().toISOString() + file.name;
    this.imageError = null;
    try {
      const uploadResult = await uploadBytes(ref(this.storage, filepath), file);
      return await getDownloadURL(uploadResult.ref);
    } catch (error) {
      console.error('Image upload failed:', error);
      this.imageError = "The image didn't upload. Try again, or remove it.";
      throw error;
    }
  }

  /**
   * A saved notification's image, downloaded as a file. The ~24 screens that open this dialog send by uploading
   * `notificationimage` as a newly chosen file — a link fails their upload and the image was dropped — so "Send now"
   * on a saved one hands them its image this way and no screen changes. (Storage serves these links cross-origin.)
   */
  private async savedImageFile(url: string): Promise<File> {
    const response = await fetch(url);
    if (!response.ok) throw new Error('Image download failed: ' + response.status);
    const blob = await response.blob();
    let name = 'image';
    try {
      const last = decodeURIComponent(new URL(url).pathname).split('/').pop() || '';
      name = last.replace(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z/, '') || name;   // drop the upload time the path starts with
    } catch { /* keep 'image' */ }
    return new File([blob], name, { type: blob.type || 'image/png' });
  }

  /** Runs a short task behind the "working" overlay, so nothing can be pressed twice meanwhile. */
  private async withProgress<T>(msg: string, task: () => Promise<T>): Promise<T> {
    const progress = this.dialog.open(LoadingProgressComponent, { data: { msg }, disableClose: true });
    try {
      return await task();
    } finally {
      progress.close();
    }
  }

  /**
   * Main button, "Later": saves it scheduled (the cloud function's 5-minute job sends it). Editing a saved one updates
   * that one; otherwise a new saved notification is added, scheduled — the same document the clock icon used to make.
   */
  async scheduleFromCompose(): Promise<void> {
    if (!this.appsChosen()) return;
    const at = this.laterAt;
    if (!at || at <= new Date()) {
      this.openSnackBar("Pick a date and time in the future", "OK");
      return;
    }
    if (!this.profiles.length) {
      this.openSnackBar("There is no one to send this to — everyone selected is on hold or no one was selected", "OK");
      return;
    }
    const progress = this.dialog.open(LoadingProgressComponent, {
      data: { msg: "Scheduling Notification" },
      disableClose: true
    });
    try {
      let notificationimage: string | null | undefined = undefined;
      if (this.notificationimage != null) {
        try {
          notificationimage = await this.uploadChosenImage(this.notificationimage);
        } catch {
          this.openSnackBar(IMAGE_UPLOAD_FAILED, "OK");
          return;
        }
      } else if (this.imageRemoved) {
        notificationimage = null;
      }
      const data: any = {
        broadcastname: this.broadcastname,
        title: [null, undefined, ""].includes(this.title) ? "" : this.title,
        subtitle: [null, undefined, ""].includes(this.subtitle) ? "" : this.subtitle,
        message: [null, undefined, ""].includes(this.message) ? "" : this.message,
        landingpage: [null, undefined, ""].includes(this.landingPage) ? "" : this.landingPage,
        sticky: this.sticky,
        logged: this.logged,
        receivingapp: this.receivingApp,
        scheduledat: at,
        schedule: true,
        sent: false,
        profiles: this.profiles,
      };
      if (notificationimage !== undefined) data.notificationimage = notificationimage;
      if (this.isEditMode && this.editingDocId) {
        await updateDoc(doc(this.firestore, 'savednotifications', this.editingDocId), { ...data, updated: serverTimestamp() });
      } else {
        await addDoc(collection(this.firestore, 'savednotifications'), { notificationimage: null, ...data, created: serverTimestamp() });
      }
      this.openSnackBar("Notification scheduled for " + at.toLocaleString(), "OK");
      this.resetNotificationForm();
      this.openSavedTab();
    } catch (error) {
      console.error('Error scheduling:', error);
      this.openSnackBar("Error scheduling notification", "OK");
    } finally {
      progress.close();
    }
  }

  openSavedTab(): void {
    this.tab = 'saved';
    this.refreshSaved();
  }

  setSavedFilter(filter: 'all' | SavedKind): void {
    this.savedFilter = filter;
    this.savedPage = 0;
    this.refreshSaved();
  }

  get savedPageEnd(): number {
    return Math.min((this.savedPage + 1) * this.savedPageSize, this.savedFiltered.length);
  }

  /** Statuses, counts, search, filter and page of the Saved list (statuses use the time now: missed ones appear). */
  refreshSaved(): void {
    const now = new Date();
    const items: SavedItem[] = this.savedRows.map(row => ({
      row,
      status: savedStatus(row, now),
      appLabels: receivingAppsFrom(row.receivingapp).map(labelOf),
      people: Array.isArray(row.profiles) ? row.profiles.length : 0,
    }));
    const counts = { all: items.length, scheduled: 0, missed: 0, sent: 0, saved: 0 };
    for (const i of items) counts[i.status.kind]++;
    this.savedCounts = counts;
    const q = (this.savedSearch || '').trim().toLowerCase();
    this.savedFiltered = items.filter(i =>
      (this.savedFilter === 'all' || i.status.kind === this.savedFilter) &&
      (!q || [i.row.title, i.row.subtitle, i.row.message, i.row.broadcastname].some(t => String(t || '').toLowerCase().includes(q))));
    const lastPage = Math.max(0, Math.ceil(this.savedFiltered.length / this.savedPageSize) - 1);
    if (this.savedPage > lastPage) this.savedPage = lastPage;
    const from = this.savedPage * this.savedPageSize;
    this.savedShown = this.savedFiltered.slice(from, from + this.savedPageSize);
  }

  trackSaved(_: number, item: SavedItem) { return item.row?.id ?? _; }

async toggleScheduleStatus(row: any): Promise<void> {
  try {
    const docRef = doc(this.firestore, 'savednotifications', row.id);
    await updateDoc(docRef, { schedule: false });
    this.openSnackBar("Schedule cancelled", "OK");
  } catch (error) {
    console.error('Error toggling schedule:', error);
  }
}
  /*
  sendUpdates(){
    if(this.selectedProfiles.length != 0 && this.message.trim().length != 0){
      var userRef = []
      this.selectedProfiles.forEach(path =>{
        this.appUserList.filter(e => e.profilepath == path).forEach(user =>{
          userRef.push(this.firestore.doc(user.userpath).ref)
        })
      })
      this.firestore.collection("A&H updates").add({
        date: firebase.default.firestore.FieldValue.serverTimestamp(),
        message: this.message,
        users: userRef,
        sticky: this.sticky
      }).then(()=>{
        alert("A&H Update sent")
      })
      this.selectedProfiles = []
      this.eventLists.forEach(data =>{
        data.checked = false
      })
      this.eventLists = this.eventLists.concat([])
      this.message = ""
    }
    else{
      alert("Select At least one profile and Send updates")
    }
  }
  */

  // ─── Delivery hold (profile_data.deliveryonhold === true) ───────────────────
  /** Read fresh rather than from the cached profile map: a hold set minutes ago must apply now. */
  async loadDeliveryHolds() {
    try {
      const snap = await getDocs(query(collection(this.firestore, 'profile_data'), where('deliveryonhold', '==', true)));
      this.heldProfileIds = new Set<string>(snap.docs.map(d => d.id));
    } catch (err) {
      console.error('deliveryonhold check failed', err);
      this.heldProfileIds = new Set<string>();
    }
    this.refreshRecipientBuckets();
  }

  isDeliveryOnHold(profileid: string): boolean {
    return !!profileid && this.heldProfileIds.has(profileid);
  }

  refreshRecipientBuckets() {
    const all: any[] = Array.isArray(this.data) ? this.data : [];
    this.sendableRecipients = all.filter(r => !this.isDeliveryOnHold(r?.['profileid']));
    this.heldRecipients = all.filter(r => this.isDeliveryOnHold(r?.['profileid']));
    // `profiles` feeds the scheduled-notification doc — keep held profiles out of it.
    this.profiles = this.sendableRecipients
      .map(r => r?.['profileid'])
      .filter((id: any) => id != null);
  }

  trackRecipient(_: number, r: any) { return r?.['profileid'] ?? _; }

  onShowRecipients() { this.showRecipients = !this.showRecipients; }

}