import { Component, inject, Input, OnInit, OnDestroy, Output, EventEmitter, ViewChildren, QueryList, ElementRef, signal } from '@angular/core';
import { ConnectivityGuardService, ConnectivityState } from '../../../shared/connectivity-guard.service';
import { LocalDraftService } from '../../../shared/local-draft.service';
import { Subscription } from 'rxjs';
import { doc, Firestore , getDoc,collection , query, where, getDocs,setDoc,deleteDoc,updateDoc,arrayUnion, serverTimestamp, QueryDocumentSnapshot, waitForPendingWrites, getFirestore, runTransaction, FieldPath, DocumentReference, DocumentSnapshot} from '@angular/fire/firestore';
import { ActivatedRoute, Router} from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { FormGroup,FormBuilder, Validators, FormControl, FormArray, ReactiveFormsModule}from'@angular/forms';
import { DomSanitizer} from '@angular/platform-browser';
import { AbstractControl, ValidatorFn } from '@angular/forms';
import { MatSelectionListChange } from '@angular/material/list';
import { FormTemplatePreviewComponent } from '../form-template-preview/form-template-preview.component';
import { LoadingProgressComponent } from '../../../loading-progress/loading-progress.component';
import { AuthguardService } from '../../../authguard.service';
// import { FormOptionComponent } from '../form-option/form-option.component'; // draft dialog disabled
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatSelectModule } from '@angular/material/select';
import { MatSliderModule } from '@angular/material/slider';
import { MatListModule } from '@angular/material/list';
import { MatRadioModule } from '@angular/material/radio';
import { MatButtonModule } from '@angular/material/button';
import { MatInputModule } from '@angular/material/input';
import { provideNativeDateAdapter } from '@angular/material/core';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatTimepickerModule } from '@angular/material/timepicker';
import { timeToDate, timeToString } from '../../../shared/time-value';
import { sliderLabel as labelOf, sliderPosition } from '../../../shared/slider-value';

function minArrayLength(min: number): ValidatorFn {
  return (control: AbstractControl): { [key: string]: any } | null => {
    if (control.value && control.value.length < min) {
      return { 'minArrayLength': { valid: false, actualLength: control.value.length, minCount: min } };
    }
    return null;
  };
}

function maxArrayLength(max: number): ValidatorFn {
  return (control: AbstractControl): { [key: string]: any } | null => {
    if (control.value && control.value.length > max) {
      return { 'maxArrayLength': { valid: false, actualLength: control.value.length, maxCount: max } };
    }
    return null;
  };
}

export interface FlippingQuestionValue {
  [key: string]: string;
}

@Component({
  selector: 'app-formtemplate',
  imports: [
    CommonModule,
    ReactiveFormsModule,
    MatIconModule,
    MatFormFieldModule,
    MatDatepickerModule,
    MatSelectModule,
    MatSliderModule,
    MatListModule,
    MatRadioModule,
    MatButtonModule,
    MatInputModule,
    MatCheckboxModule,
    MatTimepickerModule,
    MatTooltipModule
  ],
  providers: [
    provideNativeDateAdapter()
  ],
  templateUrl: './formtemplate.component.html',
  styleUrl: './formtemplate.component.css'
})
export class FormtemplateComponent {
  @Input() participantformtemplateid:any
  @Input() inlineFormId: string = null;
  @Input() inlineQueueId: string = null;
  @Input() inlineEpId: string = null;
  // clientform:any
  submittedClientForm
  showcontent : boolean = false
  deliveryForm:FormGroup
  formpatch:any
  queueId:any
  patchformid : any

  profileid: any;
  draftDocid:string
  // video field index → the URL the player uses (+ ngsw-bypass). Kept OUT of submittedClientForm, which is saved to
  // Firestore (draft + submit): the saved form keeps the plain URL from `delivery forms`. A plain string, like the
  // audio field: <source [src]> doesn't unwrap a SafeResourceUrl (it rendered "SafeValue must use [property]=binding")
  // and Firestore rejects the object ("Unsupported field value").
  videoUrl: { [index: number]: string } = {}
  firestoreDefault = getFirestore()
  private firestoreForms = getFirestore('firestore-forms')
  private firestoreATC = getFirestore('firestore-atc')
  private auth = inject(AuthguardService)
  // ATC specialist form (opened from View ATC with ?atcid=): atcid = the ATC version it was opened from,
  // atcTargetId = the current version the answer is recorded on (resolved at submit)
  atcid: string | null = null
  private atcTargetId: string | null = null
  // ATC participant / sponsor form (?request=): the atc_form_requests doc that authorises this fill, and the
  // only thing that distinguishes this flow from the specialist's (atcid alone). null for every other flow.
  atcRequestId: string | null = null
  atcFormRequest: any = null
  // THE ANSWER, not a flag derived from it. `async ngOnInit` returns to Angular at its first `await`, so the
  // lifecycle moves on and ngAfterViewInit used to read `atcRequestInvalid` while the check was still in
  // flight — it was false, the form rendered, and the refusal arrived after. Both hooks now await this one
  // promise, so there is nothing to read early. Resolved true when there is no ?request to check.
  private atcRequestCheck: Promise<boolean> = Promise.resolve(true)
  currentUserId:string
  userProfile:any
  queueData:any
  participantQueueToken:any
  // form submit
  submissionComplete: boolean = false;
  submittedFormName: string = '';
  //draft selection dialog
  allDrafts: any[] = [];
  showDraftDialog: boolean = false;
  showAllDrafts: boolean = false;

  @Input() isInline: boolean = false;
  @Output() formSubmitted = new EventEmitter<void>();
  @Output() backClicked = new EventEmitter<void>();

  // --- Draft save status (shown in form header) ---
  draftSaveStatus: 'idle' | 'saving' | 'saved' | 'failed' = 'idle';
  draftSavedAt: Date | null = null;
  draftSaveError: string | null = null;
  private draftSaveEpoch = 0;
  private autoSaveDebounceTimer: any = null;
  private readonly AUTOSAVE_DEBOUNCE_MS = 600;

  // --- Connectivity monitoring (handled by ConnectivityGuardService) ---
  private connectivity = inject(ConnectivityGuardService);
  private unregisterConnectivity: (() => void) | null = null;

  reviewLastForm: boolean;
  viewFilledForm: boolean;
  viewCompleted: boolean;
  reviewNotes: [];
  reviewAccess: boolean = false;
  submissionAccess: boolean = false;
  currentstatus: any;
  loggedInProfileId: any = null;
  notesForm: FormGroup;
  cohortsref: any;
  marathonref: any;
  participantAssignmentId: any;
  epId: string = null;
  connectivityState: ConnectivityState = 'online';
  private connectivitySub: Subscription | null = null;
  private localDraft = inject(LocalDraftService);

  constructor(
    private route : ActivatedRoute,
    private dialog : MatDialog,
    private fb : FormBuilder,
    private router : Router,
    public sanitizer: DomSanitizer
  ) {

    console.log('QueryParams', this.route.snapshot.queryParams);
    this.profileid = this.route.snapshot.queryParams['profileid'] || null;
    this.atcid = this.route.snapshot.queryParams['atcid'] || null;
    this.atcRequestId = this.route.snapshot.queryParams['request'] || null;
    // this.queueId = this.inlineQueueId ?? this.route.snapshot.queryParams['queueid'] ?? null;
    this.participantAssignmentId = this.route.snapshot.queryParams['participantAssignmentId'] ?? null;

    if (this.route.snapshot.queryParams['participantAssignmentId']) {
      this.auth.getRoles().then(async roles => {
        this.loggedInProfileId = roles['profile_ref'].id;
        const isParticipantBoard = this.route.snapshot.queryParams['source'] == 'participant';
        const isReworkMode = !this.route.snapshot.queryParams['viewFilledForm'] && !this.route.snapshot.queryParams['viewCompleted'];
        if ((roles["ah"] || roles["admin"] || roles["developer"]) && roles['profile_ref'].id !== this.profileid && !isParticipantBoard && !isReworkMode) {
          this.reviewAccess = true;
        } else {
          this.reviewAccess = false;
        }
        if (roles['profile_ref'].id === this.profileid) {
          this.submissionAccess = true;
        }
        this.loggedInProfileId = roles['profile_ref'].id;
      });
    } else {
      console.log('Not a B!G Activity');
    }

    this.deliveryForm = this.fb.group({})
    this.draftDocid = doc(collection(this.firestoreForms,"temporary_forms")).id;
  }

  closeTab(): void {
    window.close();
  }

  ngOnDestroy() {
     this.connectivitySub?.unsubscribe();
    this.unregisterConnectivity?.();
  }

  async ngOnInit() {
    this.queueId = this.inlineQueueId ?? this.route.snapshot.queryParams['queueid'] ?? null;
    this.epId = this.inlineEpId ?? this.route.snapshot.queryParams['epid'] ?? null;
    if(this.participantAssignmentId){
      getDoc(doc(this.firestoreDefault, 'big participants assignments', this.participantAssignmentId)).then(res => {
        this.currentstatus = res.data()['status'];
        this.cohortsref = res.data()['cohortsref'];
        this.marathonref = res.data()['marathonref'];
      });
    }

    // Register with the shared connectivity guard. The service will open a
    // blocking dialog on bad connection and call this save callback first.
    this.unregisterConnectivity = this.connectivity.register(async () => {
      if (this.formpatch || !this.showcontent || !this.deliveryForm) return;
      if (this.autoSaveDebounceTimer) {
        clearTimeout(this.autoSaveDebounceTimer);
        this.autoSaveDebounceTimer = null;
      }
      await this._performAutoSave(this.deliveryForm.getRawValue());
    });

    this.connectivitySub = this.connectivity.connectivity$.subscribe(state => {
      this.connectivityState = state;
      if (state === 'reconnecting') {
        this.syncLocalDraftToFirestore();
      }
    });
     // Get queue ID from route params
    this.formpatch = (![null,undefined].includes(this.route.snapshot.queryParams['patchdata']) ||this.route.snapshot.queryParams['viewFilledForm'] === 'true' ||this.route.snapshot.queryParams['viewCompleted'] === 'true' ||![null,undefined].includes(this.participantformtemplateid));

    // ATC participant / sponsor: the request doc decides who may fill this, whether it may still be
    // filled, and whether it is a new answer or an edit. Nothing here is taken from the URL.
    this.atcRequestCheck = this.atcRequestId ? this.loadAtcFormRequest() : Promise.resolve(true);
    if (!(await this.atcRequestCheck)) return;

    // Get user ID and roles in constructor
    await this.initializeUserData();

    // If queue ID exists, fetch queue data
    if (this.queueId) {
      await this.initializeQueueData();
    }
    await this.getFormsOption();
  }

  async ngAfterViewInit(){
    if (!(await this.atcRequestCheck)) return;
    // console.log(" ngAfterViewInit participantformtemplateid",this.participantformtemplateid);

    // console.log(this.formpatch);
    // this.queueId = this.route.snapshot.queryParams['queueid'] ?? null
    this.patchformid = this.inlineFormId ?? this.route.snapshot.queryParams['id']
    this.getFormsOption();
    // this.profileid = this.route.snapshot.queryParams['profileid'] ?? null;
    console.log('ProfileID: ',this.profileid);
    console.log(this.route.snapshot.queryParams['patchdata']);
    console.log(this.route.snapshot.queryParams['id'], "---", this.participantformtemplateid?.formid)

    const deliveryFormsId = this.inlineFormId ?? this.route.snapshot.queryParams['id'] ?? this.participantformtemplateid?.formid
    const deliveryFormCollectionDoc = doc(collection(this.firestoreDefault,'delivery forms'),deliveryFormsId)
    getDoc(deliveryFormCollectionDoc).then(async snap => {
      this.submittedClientForm = snap.data()
      console.log('from : ',this.submittedClientForm.formarray)
      this.dialog.closeAll()
      if([null,undefined].includes(this.route.snapshot.queryParams['patchdata']) && [null,undefined].includes(this.participantformtemplateid)){
        console.log("new");
        // this.clientform = snap.data()
        console.log(snap.data());
        let n = 0
        for (let i = 0; i < this.submittedClientForm.formarray.length; i++){
          const item = this.submittedClientForm.formarray[i];
          // console.log(i);
          // console.log(item.type);
          if(!['label','video','audio'].includes(item.type)){
            this.submittedClientForm.formarray[i]['formcontrol'] = `control${n}`
            // console.log(item.formcontrol);
            n++
            if(!['array'].includes(item.type)){
              const validators = this.buildValidators(item);
              let  initialValue = this.buildInitialValue(item)
              this.deliveryForm.addControl(item.formcontrol,new FormControl(initialValue,validators))
            }else{
              this.deliveryForm.addControl(item.formcontrol,new FormArray([
                this.createFormArray(item.formcontrol,item.array)
              ]))
            }
          }
        }
        console.log(this.deliveryForm)
        this.showcontent = true
      }else if(![null,undefined].includes(this.route.snapshot.queryParams['patchdata']) || ![null,undefined].includes(this.participantformtemplateid)){
        // console.log("view");
        let formsByClientPath = ![null,undefined].includes(this.participantformtemplateid) ? doc(this.firestoreForms,"formsByClient",this.participantformtemplateid.docid).path  : null
        getDoc(doc(this.firestoreForms,this.route.snapshot.queryParams['patchdata'] ?? formsByClientPath)).then(async formsByClientSnap => {
          //form setup start
          this.submittedClientForm = formsByClientSnap.data()
           console.log('from : ',this.submittedClientForm.formarray)
          let n = 0
          for (let i = 0; i < this.submittedClientForm['formarray'].length; i++){
            const item = this.submittedClientForm['formarray'][i];
            console.log(item);
            if(!['label','video','audio'].includes(item.type)){
              this.submittedClientForm.formarray[i]['formcontrol'] = `control${n}`
              console.log(item.formcontrol);
              n++
              if(!['array'].includes(item.type)){
                const validators = this.buildValidators(item);
                let  initialValue = this.buildInitialValue(item)
                this.deliveryForm.addControl(item.formcontrol,new FormControl(initialValue,validators))
              }else{
                this.deliveryForm.addControl(item.formcontrol,new FormArray([
                  this.createFormArray(item.formcontrol,item.array)
                ]))
              }
            }
          }
          //form setup ended and form patch started
          n = 0
          for (let i = 0; i < this.submittedClientForm['formarray'].length; i++) {
            const element = this.submittedClientForm['formarray'][i];
            if(!['label','video','audio'].includes(element['type'])){
              element['formcontrol']=`control${n}`
              n++
              if(!['array','date','time','slider'].includes(element['type'])){
                this.deliveryForm.get(element['formcontrol']).patchValue(element['value'] ?? null)
              }else if(element['type'] == 'slider'){
                // outside the list (an older 1-based or 1-10 answer) → the nearest option
                this.deliveryForm.get(element['formcontrol']).patchValue(sliderPosition(element['options'], element['value']))
              }else if(element['type'] == 'time'){
                // stored as "HH:mm"; matTimepicker needs a Date
                this.deliveryForm.get(element['formcontrol']).patchValue(timeToDate(element['value']))
              }else if(element['type'] == 'date'){
                this.deliveryForm.get(element['formcontrol']).patchValue(element['value'] != undefined && element['value'] != null ? element['value']?.toDate() : null)
              }else if(element['type'] == 'array'){
                for (let j = 0; j < element['value'].length; j++) {
                  if(j != 0 ){
                    this.onAdd(element['formcontrol'],element['array'])
                  }
                  for (let k = 0; k < element['array'].length; k++) {
                    const arrayelement = element['array'][k];
                    arrayelement['formarraycontrol'] = `arraycontrol${k}`
                    let x = this.deliveryForm.get(element['formcontrol']) as FormArray
                    if(!['date','label','array'].includes(arrayelement['type'])){
                      x.at(j)?.get(arrayelement['formarraycontrol']).patchValue(element['value'][j][arrayelement['fieldname']] ?? element['value'][j][arrayelement['formarraycontrol']] ?? null)
                    }else if(arrayelement['type'] == 'date'){
                      x.at(j)?.get(arrayelement['formarraycontrol']).patchValue(element['value'][j][arrayelement['fieldname']] != undefined ? element['value'][j][arrayelement['fieldname']]?.toDate(): element['value'][j][arrayelement['formarraycontrol']]?.toDate() ?? null)
                    }
                  }
                }
              }
            }
          }
          //formpatch ended
          const isRework = this.route.snapshot.queryParams['viewFilledForm'] !== 'true' && this.route.snapshot.queryParams['viewCompleted'] !== 'true';
          if (this.formpatch && !isRework) {
            this.deliveryForm.disable({ emitEvent: false });
          }
          this.showcontent = true
        })
      }//patch value if condition
      this.videoUrl = {}
      const fields = this.submittedClientForm['formarray'] || []
      for (let index = 0; index < fields.length; index++) {
        const form = fields[index]
        if(['video'].includes(form.type)){
          const url = form.options[0];
          this.videoUrl[index] = url + (url.includes('?')?'&':'?') + 'ngsw-bypass';
        }
      }
      // console.log('modified : ',this.submittedClientForm)

    })
  }
  // url + (url.includes('?')?'&':'?') + 'ngsw-bypass';
  private async initializeUserData() {
    try {
      this.currentUserId = await this.auth.getuid();
      const roles = await this.auth.getRoles();
      this.userProfile = roles;
      this.profileid = this.profileid ?? roles.profile_ref.id;
    } catch (error) {
      console.error('Error initializing user data:', error);
    }
  }

  private async initializeQueueData() {
    try {
      const queueDocRef = doc(this.firestoreDefault, 'queue generation', this.queueId);
      const queueDoc = await getDoc(doc(this.firestoreDefault, 'queue generation', this.queueId));

      if (queueDoc.exists()) {
        this.queueData = queueDoc.data();
      }

      const tokenCollectionRef = collection(this.firestoreDefault, 'queue_token');
      const tokenQuery = query(
        tokenCollectionRef,
        where('queueref', '==', queueDocRef),
        where('stagestatus', '==', 'Approved'),
        where('tokenstatus', '==', 'Active'),
        where('profile_id', '==', this.profileid)
      );

      const tokenSnapshot = await getDocs(tokenQuery);
      this.participantQueueToken = tokenSnapshot.docs.length > 0 ? {
        ...tokenSnapshot.docs[0].data(),
        ref: tokenSnapshot.docs[0].ref,
        docid: tokenSnapshot.docs[0].id
      } : null;

    } catch (error) {
      console.error('Error initializing queue data:', error);
    }
  }

  buildValidators(item:any):ValidatorFn[]{
    const validators: ValidatorFn[] = [];
    if (item?.required) {
      if (['Checkbox'].includes(item?.type || '')) {
        validators.push(Validators.requiredTrue);
      } else {
        validators.push(Validators.required);
      }
    }

    if (['email'].includes(item?.type || '')) {
      validators.push(Validators.email);
    }

    if (![null, undefined, '', 0, false].includes(item?.mincount)) {
      validators.push(minArrayLength(item.mincount!));
    }

    if (![null, undefined, '', 0, false].includes(item?.maxcount)) {
      validators.push(maxArrayLength(item.maxcount!));
    }
    return validators;
  }


  // The drag bubble and the summary line show the OPTION, not the index. labelFor is memoised because
  // mat-slider's displayWith is an @Input: handing it a new closure on every change-detection pass would
  // re-set the input each cycle.
  private sliderFormatters = new Map<any, (v: number) => string>();
  labelFor(options: any): (v: number) => string {
    if (!this.sliderFormatters.has(options)) {
      this.sliderFormatters.set(options, (v: number) => labelOf(options, v));
    }
    return this.sliderFormatters.get(options);
  }
  sliderLabel(options: any, value: any): string {
    return labelOf(options, value);
  }

  buildInitialValue(item:any){
    let  initialValue = null
    if(['Checkbox'].includes(item.type)){
      initialValue = false
    }else if(['multicheckbox','MultiSelect'].includes(item.type)){
      initialValue = []
    }
    return initialValue
  }

  createFormArray(fieldcontrol,array){
    fieldcontrol = this.fb.group({})
    for (let i = 0; i < array.length; i++) {
      const option = array[i];
      option['formarraycontrol'] = `arraycontrol${i}`
      const validators = this.buildValidators(option)
      const initialValue = this.buildInitialValue(option)
      fieldcontrol.addControl(option.formarraycontrol,new FormControl(initialValue,validators))
    }
    return fieldcontrol
  }

  onMultiSelectionChange(event:MatSelectionListChange,formcontrol:string,formobj:any,index:number){
    if(this.submittedClientForm.formarray[index]['flipping'] === true){
      this.submittedClientForm.formarray[index]['flippingquestion']['value'] = this.submittedClientForm.formarray[index]['flippingquestion']['value'] || {}
      let obj = {}
      for (let i = 0; i < event.source._value.length; i++) {
        const element = event.source._value[i];
        obj[element] = this.submittedClientForm.formarray[index]['flippingquestion']['value'][element] || null
      }
      this.submittedClientForm.formarray[index]['flippingquestion']['value'] = Object.assign({},obj)
    }
  }

  onSliderFlippingValueChange(event,flippingvalue:string,formobj:any,index:number){
    console.log(event.target.value,flippingvalue,formobj)
    this.submittedClientForm.formarray[index]['flippingquestion']['value'][flippingvalue] = event.target.value
  }

  onAdd(fieldname,array){
    let y =  this.deliveryForm.get(fieldname) as FormArray
    y.push(this.createFormArray(fieldname,array))
  }

  onRemove(fieldname,index){
    let y =  this.deliveryForm.get(fieldname) as FormArray
    y.removeAt(index)
  }

  getFormArrayControl(fieldname:string){
    return (this.deliveryForm.get(fieldname) as FormArray).controls
  }

  getFormArray(fieldname:string){
    return (this.deliveryForm.get(fieldname) as FormArray)
  }

  async onSubmit(value: any) {

    if (this.deliveryForm.invalid) {
      this.deliveryForm.markAllAsTouched();
      // ng-reflect-* attrs are stripped in prod, and .ng-invalid is also on the <form>/group
      // containers, so find the innermost invalid element (the actual field).
      setTimeout(() => {
        const invalids = Array.from(
          document.querySelectorAll<HTMLElement>('.ng-invalid')
        );
        const el = invalids.find(
          e => e.tagName !== 'FORM' && !e.querySelector('.ng-invalid')
        );
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          const focusable =
            el.matches('input, textarea, select')
              ? el
              : el.querySelector<HTMLElement>('input, textarea, select, [tabindex]');
          focusable?.focus?.();
        }
      });
      return;
    }
    const previewRef = this.dialog.open(FormTemplatePreviewComponent, {
      width: '800px',
      maxWidth: '95vw',
      maxHeight: "90vh",
      data: {
        formData: this.submittedClientForm,
        formValues: value,
        reviewaccess: false,
        participantassignmentid:this.participantAssignmentId,
        validate: false,
        loginid: this.loggedInProfileId,
        profileid: this.profileid,
        viewOnly: this.route.snapshot.queryParams['viewFilledForm'] === 'true' || this.route.snapshot.queryParams['viewCompleted'] === 'true'
      },
      disableClose: true
    });

    previewRef.afterClosed().subscribe(async (data) => {
      if (data) {
        // ATC form: stop before anything is reset or saved when the ATC no longer exists
        if (this.atcid && !(await this.resolveAtcForSubmit())) return;
        await this.processFormSubmission(value,data);
      }
    });
  }

  // Follows upgradedto from the ATC the tab was opened for to its newest version (an edit may have upgraded it
  // since the tab opened). An upgraded version also carries isdelete:true, so "upgraded" is checked before "deleted".
  // No version cap (plan 2026-11-02): a version seen twice or an upgradedto that points nowhere is a corrupted chain.
  private async findCurrentAtc(read: (ref: DocumentReference) => Promise<DocumentSnapshot>): Promise<DocumentReference | 'deleted' | 'corrupted'> {
    let ref = doc(this.firestoreATC, 'atc_alpha', this.atcid);
    const seen = new Set<string>();
    while (true) {
      seen.add(ref.id);
      const snap = await read(ref);
      if (!snap.exists()) return seen.size == 1 ? 'deleted' : 'corrupted';
      const data = snap.data();
      if (data['upgradedto'] != null || data['status'] == 'upgraded') {
        const next = data['upgradedto']?.id;
        if (!next || seen.has(next)) return 'corrupted';
        ref = doc(this.firestoreATC, 'atc_alpha', next);
        continue;
      }
      return data['isdelete'] === true ? 'deleted' : ref;
    }
  }

  // Checks the ATC still exists before the answer is saved
  private async resolveAtcForSubmit(): Promise<boolean> {
    try {
      const atc = await this.findCurrentAtc(ref => getDoc(ref));
      if (typeof atc !== 'string') {
        this.atcTargetId = atc.id;
        return true;
      }
      alert(atc === 'deleted'
        ? "This ATC was removed, so the form wasn't saved."
        : "This ATC is corrupted — unable to find the stable version.");
    } catch (error) {
      console.error('Error resolving ATC:', error);
      alert("Couldn't check the ATC. Your answers are kept; try submitting again.");
    }
    return false;
  }

  // Records the answer on the ATC's newest version (formsubmitted.{formid} = answer id) in one transaction, so an edit
  // landing at the same moment makes Firestore retry on the new version. FieldPath keeps any form id a single map key.
  private async recordOnAtc(formid: string, answerId: string): Promise<boolean> {
    try {
      const request = this.atcFormRequest
        ? doc(this.firestoreATC, 'atc_form_requests', this.atcFormRequest['requestid']) : null;
      const recorded = await runTransaction(this.firestoreATC, async transaction => {
        // a request withdrawn while the form was open must not be recorded (same rule as the app)
        if (request && !(await transaction.get(request)).exists()) return 'revoked';
        const atc = await this.findCurrentAtc(ref => transaction.get(ref));
        if (typeof atc === 'string') return false;
        transaction.update(atc, new FieldPath('formsubmitted', formid), answerId);
        if (request) transaction.update(request, { formstatus: 'submitted' });
        return true;
      });
      if (recorded === 'revoked') {
        alert("Your specialist withdrew this form, so it wasn't recorded.");
        return false;
      }
      if (!recorded) throw new Error('ATC removed before the form was recorded');
      return true;
    } catch (error) {
      console.error('Error recording the form on the ATC:', error);
      alert("The form was saved but couldn't be linked to the ATC. Tell your admin the form id " + answerId + ".");
      return false;
    }
  }

  // The atc_form_requests doc is the permission slip for a participant / sponsor fill: its profileid must be
  // the logged-in profile, and only a 'sent' request may still be filled. `answerid` makes it an edit, which
  // rides the existing patchdata workflow (the copied link carries patchdata when the request has an answer).
  private async loadAtcFormRequest(): Promise<boolean> {
    try {
      const snap = await getDoc(doc(this.firestoreATC, 'atc_form_requests', this.atcRequestId));
      const myProfileId = (await this.auth.getRoles())?.['profile_ref']?.id ?? null;
      const refusal = !snap.exists() ? 'This form link is no longer valid.'
        : snap.data()['profileid'] != myProfileId ? 'This form was sent to someone else.'
        : snap.data()['formstatus'] != 'sent' ? 'This form has already been submitted.'
        : null;
      if (refusal) {
        alert(refusal);
        this.router.navigateByUrl("/");
        return false;
      }
      this.atcFormRequest = { requestid: snap.id, ...snap.data() };
      this.profileid = myProfileId;   // a request form is always filled by the logged-in person
      return true;
    } catch (error) {
      console.error('Error reading the ATC form request:', error);
      alert("Couldn't open this form. Try the link again.");
      this.router.navigateByUrl("/");
      return false;
    }
  }

  // Removes the draft once the answer is safely recorded. A request form calls this only after the ATC
  // transaction has committed, so a withdrawn request leaves the typed answers recoverable.
  private async disposeDraft() {
    const draftDocRef = doc(this.firestoreForms, 'temporary_forms', this.draftDocid);
    await deleteDoc(draftDocRef);
    this.localDraft.delete(this.draftDocid);
  }

  // The specialist's tab was opened by View ATC, so it can close itself. A participant / sponsor followed a
  // pasted link in their own tab, which window.close() cannot close, so they go home instead.
  private closeAtcFormTab() {
    if (this.atcFormRequest) {
      this.router.navigateByUrl("/");
      return;
    }
    window.close();
    setTimeout(() => this.router.navigateByUrl("/"), 300);
  }

   private async processFormSubmission(value: any, data: object) {
    this.deliveryForm.reset();

    const loadingRef = this.dialog.open(LoadingProgressComponent, {
      data: { msg: "Submitting Please Wait ..." },
      disableClose: true
    });

    try {
      // Process form array values
      this.processFormArrayValues(value);

      // Process array type controls
      this.processArrayTypeControls();

      // Set user and profile data (already available from constructor)
      this.submittedClientForm['loginid'] = this.currentUserId;
      this.submittedClientForm['profileid'] = this.profileid;

      // Handle queue-related data
      let nextstage = null;
      if (this.participantAssignmentId) {
        this.submittedClientForm['bigparticipantassignmentref'] = doc(this.firestoreForms, 'big participants assignments', this.participantAssignmentId);
      } else if (this.queueId) {
        if (this.participantQueueToken === undefined) await this.initializeQueueData();
        const queueDocRef = doc(this.firestoreForms, 'queue generation', this.queueId);
        this.submittedClientForm['queueref'] = queueDocRef;
        this.submittedClientForm['queuetokenref'] = this.participantQueueToken ? doc(this.firestoreForms, 'queue_token', this.participantQueueToken.docid) : null;
        this.submittedClientForm['stagename'] = this.participantQueueToken?.['currentstage'] ?? null;
        nextstage = await this.getNextStage();
      } else if (this.epId) {
        this.submittedClientForm['epid'] = this.epId;
      }

      // Set submission metadata
      this.submittedClientForm['date'] = new Date();
      this.submittedClientForm['docid'] = this.draftDocid;
      this.submittedClientForm["submittedin"] = "starlabs";
      this.submittedClientForm['formid'] = this.inlineFormId ?? this.patchformid ?? null;
      if (this.atcTargetId) {
        this.submittedClientForm['atcid'] = this.atcTargetId;
        // the request's own tag (participant / sponsor) when the form was opened from a copied link
        this.submittedClientForm['filledby'] = this.atcFormRequest?.['filledby'] ?? 'specialist';
      }

      console.log(this.submittedClientForm);

      // Submit the form
      await this.submitFormData(nextstage,data);

      // ATC form: record the answer on the ATC
      if (this.atcTargetId && !(await this.recordOnAtc(this.submittedClientForm['formid'], this.submittedClientForm['docid']))) {
        loadingRef.close();
        return;
      }

      // request form: the draft was held back until the ATC + request write committed
      if (this.atcFormRequest && this.draftDocid) await this.disposeDraft();

      loadingRef.close();
      if (this.atcTargetId) {
        this.closeAtcFormTab();
      } else if (this.queueId || this.epId) {
        this.submittedFormName = this.submittedClientForm['formname'];
        this.submissionComplete = true;
        if (this.isInline) {
          setTimeout(() => {
            this.formSubmitted.emit();
          }, 1500);
        }
      } else {
        this.router.navigateByUrl("/");
      }

    } catch (error) {
      console.error('Error during form submission:', error);
      loadingRef.close();
    }
  }

  private processFormArrayValues(value: any) {
    let n = 0;
    for (let i = 0; i < this.submittedClientForm.formarray.length; i++) {
      const element = this.submittedClientForm.formarray[i];
      if (!['label', 'video', 'audio'].includes(element['type'])) {
        // SUBMIT path. The draft path (_performAutoSave) converts a time the same way; this one is the
        // one that writes formsByClient, and it used to copy the matTimepicker's Date straight through —
        // so every submitted answer was a Timestamp while its draft was "HH:mm". Every reader normalises,
        // which is why nothing looked wrong on screen and only a raw document read caught it.
        element["value"] = element['type'] === 'time'
          ? timeToString(value[`control${n}`])
          : (value[`control${n}`] !== undefined && value[`control${n}`] !== null)
          ? value[`control${n}`] : null;
        n++;
      }
    }
  }

  private processArrayTypeControls() {
    for (let i = 0; i < this.submittedClientForm.formarray.length; i++) {
      const formelement = this.submittedClientForm.formarray[i];

      if (formelement['type'] === 'array' &&
          ![null, undefined].includes(this.submittedClientForm.formarray[i]['value'])) {

        // Map arraycontrol keys to field names
        for (let j = 0; j < this.submittedClientForm.formarray[i]['value'].length; j++) {
          const valueObj = this.submittedClientForm.formarray[i]['value'][j];

          for (const key in valueObj) {
            const index = Object.keys(valueObj).indexOf(key);
            const formcontrol = `arraycontrol${index}`;

            if (formelement['array'][index] && formelement['array'][index]['fieldname']) {
              valueObj[formelement['array'][index]['fieldname']] = valueObj[formcontrol];
            }
          }
        }

        // Remove arraycontrol keys
        for (let j = 0; j < this.submittedClientForm.formarray[i]['value'].length; j++) {
          const valueObj = this.submittedClientForm.formarray[i]['value'][j];

          for (const key in valueObj) {
            const index = Object.keys(valueObj).indexOf(key);
            const formcontrol = `arraycontrol${index}`;
            delete valueObj[formcontrol];
          }
        }
      }
    }
  }

  private async handleQueueSubmission() {
    if (this.queueId) {
      const queueDocRef = doc(this.firestoreForms, 'queue generation', this.queueId);
      this.submittedClientForm['queueref'] = queueDocRef;

      if (this.participantQueueToken) {
        this.submittedClientForm['queuetokenref'] = this.participantQueueToken.ref;
        this.submittedClientForm['stagename'] = this.participantQueueToken['currentstage'];
      }
    }
  }

  private async getNextStage(): Promise<string | null> {
    if (!this.participantQueueToken || !this.submittedClientForm['stagename']) {
      return null;
    }

    const currentStage = this.submittedClientForm['stagename'];
    const variationId = this.participantQueueToken['variationid'];

    if (variationId) {
      // Get next stage from variation
      const variationDocRef = doc(this.firestoreDefault, 'queue variation', variationId);
      const variationDoc = await getDoc(variationDocRef);

      if (variationDoc.exists()) {
        const stages = variationDoc.data()['stages'];
        const currentIndex = stages.indexOf(currentStage);
        return currentIndex !== -1 && currentIndex < stages.length - 1
          ? stages[currentIndex + 1] : null;
      }
    } else if (this.queueData) {
      // Get next stage from queue data
      const stages = this.queueData['stages'];
      const currentIndex = stages.indexOf(currentStage);
      return currentIndex !== -1 && currentIndex < stages.length - 1
        ? stages[currentIndex + 1] : null;
    }

    return null;
  }

  private async submitFormData(nextstage: string | null, dialogResponse) {
    // Submit form to formsByClient collection
    console.log("submitformdata", this.submittedClientForm['docid']);
    const formDocRef = doc(this.firestoreForms, 'formsByClient', this.submittedClientForm['docid']);
    await setDoc(formDocRef, this.submittedClientForm);
    if (this.epId && !this.queueId && !this.participantAssignmentId) {
      await this.moveEvolutionPrep(this.submittedClientForm['docid'], this.submittedClientForm['formid']);
    }

    // const activityref = doc(this.firestoreDefault, 'bigformassignment', this.submittedClientForm['docid']);
    const activityref = doc(this.firestoreDefault, 'formsByClient', this.submittedClientForm['docid']);
    const formTemplate = this.submittedClientForm['formid'];

    if(this.participantAssignmentId){
      await updateDoc(doc(this.firestoreDefault, "big participants assignments", this.participantAssignmentId), {
        status: dialogResponse.status,
        activityref: activityref,
        formtemplate: formTemplate
      }).then(() => {
        console.log("status updated in big participants assignments");
      }).catch(err => {
        console.log(err,"Error while updating in big participants assignments")
      });
    }

    // Delete draft — a request form keeps it until the ATC transaction has committed
    if (this.draftDocid && !this.atcFormRequest) {
      await this.disposeDraft();
    }


    // Handle post-submission updates
    if (!this.queueId && this.route.snapshot.queryParams['data']) {
      // Update delivery status for non-queue submissions
      const dataDocRef = doc(this.firestoreDefault, this.route.snapshot.queryParams['data']);
      await updateDoc(dataDocRef, {
        fileref: arrayUnion(formDocRef),
        status: "completed"
      });
      await this.auth.updateDeliveryStatus(formDocRef.path, "completed");

    } else if (this.participantQueueToken && nextstage) {
      // Update queue token for queue submissions
      await this.updateQueueToken(nextstage);
    }
  }

  private async moveEvolutionPrep(submissionId: string, formid: string) {
    const epRef = doc(this.firestoreDefault, 'evolution prep', this.epId);
    const ep = (await getDoc(epRef)).data();
    if (!ep) return;

    const variation = (await getDoc(doc(this.firestoreDefault, 'evolution prep variation', ep['variationid']))).data();
    const ids = variation?.['stageid'];
    const stageIds: string[] = Array.isArray(ids) ? ids : ids ? [ids] : [];
    let stages: any[] = variation?.['stages'] || [];
    if (stageIds.length) {
      const stageDocs = await Promise.all(stageIds.map(id => getDoc(doc(this.firestoreDefault, 'evolution prep stages', id))));
      stages = stageDocs.filter(d => d.exists()).map(d => d.data());
    }

    await runTransaction(this.firestoreDefault, async tx => {
      const current = (await tx.get(epRef)).data();
      const i = stages.findIndex(s => s.stagename === current['currentstage']);
      const stage = stages[i];
      const running = current['status'] === 'initiated' || current['status'] === 'ongoing';
      const isForm = stage?.stagetype === 'form' || stage?.stagetype === 'AEL';
      if (!running || !isForm || stage.reference?.id !== formid) return;

      const completedstages = (current['completedstages'] || []).map(c => typeof c === 'string' ? { stagename: c, stagetype: '' } : c).filter(c => c.stagename !== stage.stagename);
      completedstages.push({
        stagename: stage.stagename,
        stagetype: stage.stagetype,
        referenceid: submissionId,
        reference: doc(this.firestoreDefault, 'formsByClient', submissionId),
      });

      const next = stages[i + 1];
      const note = {
        by: current['profileid'],
        at: new Date(),
        note: 'Form submitted: ' + (this.submittedClientForm['formname'] || stage.stagename),
        fromStage: stage.stagename,
        toStage: next ? next.stagename : 'Ready for SE',
      };
      tx.update(epRef, {
        completedstages,
        currentstage: next ? next.stagename : stage.stagename,
        status: next ? 'ongoing' : 'completed',
        stagesince: serverTimestamp(),
        updatedby: current['profileid'],
        updatedon: new Date(),
        notes: [...(current['notes'] || []), note],
      });
    });
  }

  private async updateQueueToken(nextstage: string) {
    if (!this.participantQueueToken) return;

    const tokenUpdate = {
      previousstage: this.submittedClientForm['stagename'],
      currentstage: nextstage,
      logdate: serverTimestamp(),
      stagestatus: "Approved",
      quicknotes: null,
      cwmentoring: null,
      cwshadowing: null,
      cwperson: null,
      diagnosticmentoring: null,
      diagnosticshadowing: null,
      diagnosticperson: null,
      people_involved: [],
      arenaid: null,
      liveassignmentid: null,
    };

    const updatedData = { ...this.participantQueueToken, ...tokenUpdate };

    // Update queue token
    const tokenDocRef = doc(this.firestoreDefault, 'queue_token', this.participantQueueToken.docid);
    await updateDoc(tokenDocRef, updatedData);

    // Create stage log
    const logDocId = doc(collection(this.firestoreDefault, 'queue stage log')).id;
    const logDocRef = doc(this.firestoreDefault, 'queue stage log', logDocId);
    updatedData["logdocid"] = logDocId;
    updatedData["movedby"] = this.profileid
    updatedData["movedthrough"] = 'form'
    await setDoc(logDocRef, updatedData);
  }


  async onUpdate(value: any) {
    console.log(value);

    const previewRef = this.dialog.open(FormTemplatePreviewComponent, {
      width: '800px',
      maxWidth: '95vw',
      maxHeight: '90vh',
      data: {
        formData: this.submittedClientForm,
        formValues: value,
        reviewaccess: false,
        participantassignmentid:this.participantAssignmentId,
        validate: false,
        loginid: this.loggedInProfileId,
        profileid: this.profileid
      },
      disableClose: true
    });

    previewRef.afterClosed().subscribe(async (data) => {
      if (data.confirmed) {
        // ATC answer (Edit from View ATC): stop before anything is saved when the ATC no longer exists
        if (this.atcid && !(await this.resolveAtcForSubmit())) return;
        const loadingRef = this.dialog.open(LoadingProgressComponent, {
          data: { msg: "Submitting Please Wait ..." },
          disableClose: true
        });

        try {
          // Get existing form data and create log entry
          const patchDataPath = this.route.snapshot.queryParams['patchdata'];
          const originalDocId = patchDataPath.split('/').pop();
          const pathParts = patchDataPath.split('/');
          const existingFormDocRef = doc(this.firestoreForms, pathParts[0], pathParts[1]);
          const existingFormDoc = await getDoc(existingFormDocRef);

          if (existingFormDoc.exists()) {
            const logDocRef = doc(this.firestoreForms, 'formsByClient log', this.draftDocid);
            await setDoc(logDocRef, existingFormDoc.data());
          }
          this.processFormArrayValues(value);
          this.processArrayTypeControls();
          console.log('this submitedclientform : ',this.submittedClientForm);

          // Set form metadata
          // this.submittedClientForm['docid'] = this.draftDocid;

          // Get user roles for editedby field
          const roles = await this.auth.getRoles();


          this.submittedClientForm['date'] = new Date();
          this.submittedClientForm['formid'] = this.inlineFormId ?? this.patchformid ?? null;
          this.submittedClientForm["submittedin"] = "starlabs";
          if (this.atcTargetId) this.submittedClientForm['atcid'] = this.atcTargetId;

          console.log(this.submittedClientForm);

          // Update the document using merge option
          await setDoc(existingFormDocRef, this.submittedClientForm, { merge: true });

          // ATC answer: keep it recorded on the ATC's newest version, then close the tab View ATC opened
          if (this.atcTargetId) {
            const recorded = await this.recordOnAtc(this.submittedClientForm['formid'], originalDocId);
            loadingRef.close();
            if (recorded) this.closeAtcFormTab();
            return;
          }

          // Update big participants assignments status
          if (this.participantAssignmentId) {
            await updateDoc(doc(this.firestoreDefault, 'big participants assignments', this.participantAssignmentId), {
              status: 'review',
              activityref: doc(this.firestoreDefault, 'formsByClient', originalDocId),
              formtemplate: this.inlineFormId ?? this.patchformid ?? null
            });
          }
          loadingRef.close();

        } catch (error) {
          console.error('Error during form update:', error);
          loadingRef.close();
        }
      }
    });
  }

  autoSave(value: any) {
    // Debounce: reset the timer on every keystroke; only actually save once
    // the user pauses typing for AUTOSAVE_DEBOUNCE_MS.
    this.draftSaveStatus = 'saving';
    if (this.autoSaveDebounceTimer) clearTimeout(this.autoSaveDebounceTimer);
    this.autoSaveDebounceTimer = setTimeout(() => {
      this.autoSaveDebounceTimer = null;
      this._performAutoSave(value).catch(() => {});
    }, this.AUTOSAVE_DEBOUNCE_MS);
  }

  private async _performAutoSave(value: any) {
      if (this.formpatch) return;

      const myEpoch = ++this.draftSaveEpoch;
      this.draftSaveStatus = 'saving';
      this.draftSaveError = null;

      // Stamp current field values into the form model
      let fieldIndex = 0;
      for (const element of this.submittedClientForm.formarray) {
        if (['label', 'video', 'audio'].includes(element['type'])) continue;
        // a time control hands back a Date; "HH:mm" is what goes in the database
        element['value'] = element['type'] === 'time'
          ? timeToString(value[`control${fieldIndex}`])
          : value[`control${fieldIndex}`] ?? null;
        fieldIndex++;
      }

      this.submittedClientForm['profileid'] = this.profileid;
      this.submittedClientForm['queueid']   = this.queueId;
      this.submittedClientForm['date']      = new Date();
      this.submittedClientForm['docid']     = this.draftDocid;
      this.submittedClientForm['formid']    = this.inlineFormId ?? this.patchformid ?? null;

      // The draft doc also carries the ids that scope it (atcid beside the queueid above) and delete:false,
      // which is what the app's draft query filters on. Kept off submittedClientForm so the ANSWER document
      // never gains a `delete` field.
      const draftPayload = { ...this.submittedClientForm, atcid: this.atcid ?? null, delete: false };

      //  save locally first
      this.localDraft.save(this.draftDocid, draftPayload, {
        formId:    this.submittedClientForm['formid'],
        profileId: this.profileid,
      });
      if (myEpoch !== this.draftSaveEpoch) return;
      if (!this.connectivity.isOnline) {
        this.draftSaveStatus = 'saved';
        this.draftSavedAt    = new Date();
        return;
      }
      // Online — push to Firestore
      try {
        const tempFormDocRef = doc(this.firestoreForms, 'temporary_forms', this.draftDocid);
        await setDoc(tempFormDocRef, draftPayload, { merge: true });

        if (myEpoch !== this.draftSaveEpoch) return;

        this.localDraft.delete(this.draftDocid);
        this.draftSaveStatus = 'saved';
        this.draftSavedAt    = new Date();
      } catch (err: any) {
        console.error('Auto-save to Firestore failed:', err);
        if (myEpoch === this.draftSaveEpoch) {
          this.draftSaveStatus = 'failed';
          this.draftSaveError  = err?.message ?? 'Unknown error';
        }
      }
  }

  private async syncLocalDraftToFirestore() {
    if (!this.localDraft.hasDraft(this.draftDocid)) {
      this.connectivity.confirmSynced();
      return;
    }

    this.draftSaveStatus = 'saving';
    const draft = this.localDraft.get(this.draftDocid);

    try {
      const tempFormDocRef = doc(this.firestoreForms, 'temporary_forms', this.draftDocid);
      await setDoc(tempFormDocRef, draft, { merge: true });
      this.localDraft.delete(this.draftDocid);
      this.draftSaveStatus = 'saved';
      this.draftSavedAt    = new Date();
      this.connectivity.confirmSynced();
    } catch (err: any) {
      console.error('Sync to Firestore failed after reconnect:', err);
      this.draftSaveStatus = 'failed';
      this.draftSaveError  = err?.message ?? 'Unknown error';
    }
}
async getFormsOption() {
  if (this.formpatch) return;

  try {
    const drafts: any[] = [];
    //  Collect local draft if exists
    if (this.localDraft.hasDraft(this.draftDocid)) {
      const localData = this.localDraft.get(this.draftDocid);
      if (localData) {
        drafts.push({ ...localData, _source: 'local' });
      }
    }

    // Collect Firestore drafts
    const tempFormsRef = collection(this.firestoreForms, 'temporary_forms');
    // An ATC form's draft belongs to that ATC: the same form can be sent on two ATCs. The filter is added
    // only when there is an atcid, so drafts written before this field existed are still found.
    const draftFilters = [
      where('formid',    '==', this.patchformid),
      where('profileid', '==', this.profileid),
    ];
    if (this.atcid) draftFilters.push(where('atcid', '==', this.atcid));
    const draftSnapshot = await getDocs(query(tempFormsRef, ...draftFilters));

    if (!draftSnapshot.empty) {
      const firestoreDrafts = draftSnapshot.docs
        .map(d => ({ ...d.data(), _source: 'firestore' }))
        .sort((a, b) => {
          const tA = a['date']?.toDate?.()?.getTime() ?? 0;
          const tB = b['date']?.toDate?.()?.getTime() ?? 0;
          return tB - tA;
        });
      drafts.push(...firestoreDrafts);
    }

    // An ATC form's draft belongs to that ATC, so a session with no atcid must not be offered one. The where
    // query cannot express it (Firestore has no "field missing" filter, and `== null` skips every draft written
    // before the field existed), so the scoping is applied to the result. `!atcid` catches missing AND null.
    const scoped = this.atcid ? drafts : drafts.filter(d => !d['atcid']);

    if (scoped.length === 0) return;

    //  Deduplicate by docid
    const seen = new Set<string>();
    this.allDrafts = scoped.filter(d => {
      if (seen.has(d['docid'])) return false;
      seen.add(d['docid']);
      return true;
    });
    this.allDrafts.sort((a, b) => {
      const getTime = (d: any): number => {
        if (!d) return 0;
        if (d instanceof Date) return d.getTime();
        if (typeof d === 'string') return new Date(d).getTime();
        if (typeof d?.toDate === 'function') return d.toDate().getTime();
        return 0;
      };
      return getTime(b['date']) - getTime(a['date']);
    });

    // Show the draft selection dialog
    this.showDraftDialog = true;
    this.showAllDrafts = false;

  } catch (err) {
    console.error('Error loading drafts:', err);
  }
}

// A draft was written under a queue (or an ATC), and its ids are saved on the draft doc but were never read
// back — so the answer took the id of the draft while keeping the CURRENT session's context. Restoring them
// here puts the submission back on the queue / ATC the draft belongs to. initializeQueueData has to run again:
// the token and the stage list were resolved in ngOnInit for the session's queue, and queueref alone would
// leave the answer referencing one queue while its token and stage came from another.
async selectDraft(draft: any) {
  this.showDraftDialog = false;
  this.showAllDrafts = false;
  this.draftDocid = draft['docid'];
  this.atcid = draft['atcid'] ?? null;
  this.queueId = draft['queueid'] ?? null;
  if (this.queueId) await this.initializeQueueData();
  this.patchFromDraftData(draft);
}

dismissDraftDialog() {
  this.showDraftDialog = false;
  this.showAllDrafts = false;
}
openDraftsDialog() {
  if (this.allDrafts.length === 0) return;
  this.showDraftDialog = true;
  this.showAllDrafts = false;
}

//   async getFormsOption() { --automatic patch
//       if (this.formpatch) return;

//       try {
//         // Local draft takes priority — it may have been written while offline
//         if (this.localDraft.hasDraft(this.draftDocid)) {
//           const localData = this.localDraft.get(this.draftDocid);
//           if (localData) {
//             this.draftDocid = localData['docid'];
//             this.patchFromDraftData(localData);
//             return;
//           }
//         }

//         // Fall back to Firestore
//         const tempFormsRef  = collection(this.firestore, 'temporary_forms');
//         const draftQuery    = query(
//           tempFormsRef,
//           where('formid',    '==', this.patchformid),
//           where('profileid', '==', this.profileid)
//         );
//         const draftSnapshot = await getDocs(draftQuery);
//         if (draftSnapshot.empty) return;

//         const sorted = draftSnapshot.docs.sort((a, b) => {
//           const tA = a.data()['date']?.toDate?.()?.getTime() ?? 0;
//           const tB = b.data()['date']?.toDate?.()?.getTime() ?? 0;
//           return tB - tA;
//         });

//         const selectedDraft = sorted[0].data();
//         this.draftDocid = selectedDraft['docid'];
//         this.patchFromDraftData(selectedDraft);

//       } catch (err) {
//         console.error('Error loading draft:', err);
//       }
//   }
  private patchFromDraftData(data: any) {
    let index = 0;
    for (let i = 0; i < data['formarray'].length; i++) {
      const element = data['formarray'][i];
      if (['label', 'video', 'audio'].includes(element['type'])) continue;

      element['formcontrol'] = `control${index}`;
      index++;

      if (element['type'] === 'time') {
        // stored as "HH:mm"; matTimepicker needs a Date
        this.deliveryForm.get(element['formcontrol'])?.patchValue(timeToDate(element['value']));
      } else if (element['type'] === 'slider') {
        // outside the list (an older 1-based or 1-10 answer) → the nearest option
        this.deliveryForm.get(element['formcontrol'])?.patchValue(sliderPosition(element['options'], element['value']));
      } else if (!['array', 'date'].includes(element['type'])) {
        this.deliveryForm.get(element['formcontrol'])?.patchValue(element['value'] ?? null);
        if (element['flipping'] === true) {
          this.submittedClientForm.formarray[i]['flippingquestion']['value'] =
            element['flippingquestion']['value'] || {};
        }
      } else if (element['type'] === 'date') {
        const dateValue = element['value'] != null ? element['value']?.toDate?.() ?? null : null;
        this.deliveryForm.get(element['formcontrol'])?.patchValue(dateValue);
      } else if (element['type'] === 'array') {
        this.processArrayFormControl(element);
      }
    }
}
  private processArrayFormControl(element: any) {
    if (!element['value'] || !Array.isArray(element['value'])) return;

    for (let j = 0; j < element['value'].length; j++) {
      // Add new form array group if not the first item
      if (j !== 0) {
        this.onAdd(element['formcontrol'], element['array']);
      }

      // Process each array element
      for (let k = 0; k < element['array'].length; k++) {
        const arrayelement = element['array'][k];
        arrayelement['formarraycontrol'] = `arraycontrol${k}`;

        const formArrayControl = this.deliveryForm.get(element['formcontrol']) as FormArray;
        const arrayGroup = formArrayControl.at(j);

        if (!['date', 'label', 'array'].includes(arrayelement['type'])) {
          // Regular array form controls
          const value = element['value'][j][arrayelement['fieldname']]
            ?? element['value'][j][arrayelement['formarraycontrol']]
            ?? null;
          arrayGroup?.get(arrayelement['formarraycontrol'])?.patchValue(value);

        } else if (arrayelement['type'] === 'date') {
          // Date array form controls
          let dateValue = null;

          if (element['value'][j][arrayelement['fieldname']] !== undefined) {
            dateValue = element['value'][j][arrayelement['fieldname']]?.toDate();
          } else if (element['value'][j][arrayelement['formarraycontrol']]) {
            dateValue = element['value'][j][arrayelement['formarraycontrol']]?.toDate();
          }

          arrayGroup?.get(arrayelement['formarraycontrol'])?.patchValue(dateValue);
        }
      }
    }
  }

}
