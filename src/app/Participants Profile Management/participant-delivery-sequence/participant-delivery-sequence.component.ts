import { DragDropModule, moveItemInArray } from '@angular/cdk/drag-drop';
import { CommonModule, DatePipe, Location } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { collection, doc, Firestore, getDoc, getDocs, orderBy, query, updateDoc, where, writeBatch } from '@angular/fire/firestore';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthguardService } from '../../authguard.service';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { NgxMatSelectSearchModule } from 'ngx-mat-select-search';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { MatRadioModule } from '@angular/material/radio';
import { MatIconModule } from '@angular/material/icon';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatInputModule } from '@angular/material/input';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatButtonModule } from '@angular/material/button';
import { ProfilePictureComponent } from '../../ProfilePicture/profile-picture/profile-picture.component';

@Component({
  selector: 'app-participant-delivery-sequence',
  imports: [
    MatFormFieldModule,
    MatProgressBarModule,
    MatSelectModule,
    NgxMatSelectSearchModule,
    CommonModule,
    FormsModule,
    MatRadioModule,
    DragDropModule,
    MatIconModule,
    MatDatepickerModule,
    MatExpansionModule,
    ReactiveFormsModule,
    MatInputModule,
    MatCheckboxModule,
    MatButtonModule,
    ProfilePictureComponent
  ],
  templateUrl: './participant-delivery-sequence.component.html',
  styleUrl: './participant-delivery-sequence.component.css'
})
export class ParticipantDeliverySequenceComponent {
  loading: boolean = true
  developer: boolean
  mapJourney = {}
  mapProduct = {}
  mapdeliveries = {}
  mapDeliveryDoc = {}
  mapAppointment = {}
  clientAppointment = []
  statusList = ["Initiated", "Ongoing", "Completed", "Cancelled", "Shifted", "Upgraded"]
  extinctStatus = ["shifted", "upgraded", "completed", "downgraded", "closed lost"]
  deliveryStatus = ["Ready", "Completed"]
  // Profile Box
  profileList = [{
    name: "",
    id: "",
    status: "",
    sequencechanged: false,
    migrationrequired: false
  }]
  routerProfileid = ""
  profileFilterCtrl = ""
  selectedProfileid: string
  profileDataStatus: string
  sequencechanged: boolean
  migrationrequired: boolean
  dataWorkStatus = ["Not entered", "Work in process", "Up to date"]
  // Product Box
  participantProducts = []
  selectedProductIndex: number
  newDelivery: Map<any, any>
  deliveryList = []
  // Delivery Box
  selectDeliveryIndex: number
  selectedAppointments = []

  constructor(public guard: AuthguardService, public route: ActivatedRoute, public router: Router, public firestore: Firestore, public pipe: DatePipe, public location: Location) {
    this.profileList = []
    guard.getAppointmentMap().then(data => this.mapAppointment = data)
    guard.getRoles().then(async roles => {
      this.developer = roles["developer"] ?? false
      // Do NOT load the full profile roster on this screen. The participant is
      // fixed by the :pid route param and the "Select Profile" switcher is
      // disabled, so there is nothing to switch to. Reading all ~3,300
      // profile_data docs used to saturate the Firestore channel and block the
      // main thread, starving this participant's own tiny reads for ~70s
      // (measured: 72s -> ~3s once the roster read was removed).
      // if (roles["admin"] || roles["ah"] || roles["integrator"] || roles["scheduler"] || this.developer) {
      await this.mapData().then(() => {
        route.params.subscribe(data => {
          this.routerProfileid = data['pid']
          this.selectedProfileid = data['pid']
          this.onProfileSelect()
        })
      })
      // }
      // else {
      //   this.router.navigateByUrl("/")
      // }
    })
  }

  ngOnInit(): void {
  }

  getParticipantAppointment() {
    getDocs(query(collection(this.firestore, "appointments"), where("bookedby", "==", doc(this.firestore, "profile_data", this.selectedProfileid)), orderBy("starttime"))).then(appt => { // this
      for (let i = 0; i < appt.docs.length; i++) {
        const doc = appt.docs[i];
        this.clientAppointment.push(doc);
      }
    })
    console.log("client appointment", this.clientAppointment);
  }

  scrollUp() {
    window.scrollTo({
      top: 20,
      behavior: "smooth"
    })
  }

  clearProductData() {
    this.selectedProductIndex = null
    this.newDelivery = null
    this.clearDeliveryData()
  }

  clearDeliveryData() {
    this.selectDeliveryIndex = null
    this.selectedAppointments = []
  }

  // NOTE: the full profile roster is intentionally NOT loaded on this screen.
  // The participant is already identified by the :pid route param, and the
  // "Select Profile" switcher is disabled — so there is nothing to switch to and
  // no reason to read ~3,300 profile_data docs. Only the current profile is
  // fetched (single getDoc in patchProfileStatus) to show its name/status.

  async mapData() {
    // Journey
    getDocs(collection(this.firestore, "journey")).then(journey => {
      for (let i = 0; i < journey.docs.length; i++) {
        const journeyDoc = journey.docs[i];
        this.mapJourney[journeyDoc.ref.path] = journeyDoc.data()["journey"]
      }
    })
    // Product
    getDocs(collection(this.firestore, "products")).then(product => {
      for (let i = 0; i < product.docs.length; i++) {
        const productDoc = product.docs[i];
        this.mapProduct[productDoc.ref.path] = productDoc.data()["product"]
      }
    })
    // Appointment
    getDocs(collection(this.firestore, "appointmenttype")).then(appt => {
      for (let i = 0; i < appt.docs.length; i++) {
        const apptDoc = appt.docs[i];
        this.mapdeliveries[apptDoc.ref.path] = apptDoc.data()["appointmenttype"]
        this.deliveryList.push({
          path: apptDoc.ref.path,
          type: "appointment"
        })
      }
      this.sortDelivery()
    })
    // Form
    getDocs(query(collection(this.firestore, "delivery forms"), orderBy("formname"))).then(form => {
      for (let i = 0; i < form.docs.length; i++) {
        const formDoc = form.docs[i];
        this.mapdeliveries[formDoc.ref.path] = formDoc.data()["formname"]
        this.deliveryList.push({
          path: formDoc.ref.path,
          type: "form"
        })
      }
      this.sortDelivery()
    })
    // Report
    getDocs(query(collection(this.firestore, "delivery report"), orderBy("reportname"))).then(report => {
      for (let i = 0; i < report.docs.length; i++) {
        const reportDoc = report.docs[i];
        this.mapdeliveries[reportDoc.ref.path] = reportDoc.data()["reportname"]
        this.deliveryList.push({
          path: reportDoc.ref.path,
          type: "report"
        })
      }
      this.sortDelivery()
    })
    // Event
    getDocs(query(collection(this.firestore, "delivery events"), orderBy("eventname"))).then(event => {
      for (let i = 0; i < event.docs.length; i++) {
        const eventDoc = event.docs[i];
        this.mapdeliveries[eventDoc.ref.path] = eventDoc.data()["eventname"]
        this.deliveryList.push({
          path: eventDoc.ref.path,
          type: "event"
        })
      }
      this.sortDelivery()
    })
    // Queue
    getDocs(query(collection(this.firestore, "delivery queue"), orderBy("queuename"))).then(queue => {
      for (let i = 0; i < queue.docs.length; i++) {
        const queueDoc = queue.docs[i];
        this.mapdeliveries[queueDoc.ref.path] = queueDoc.data()["queuename"]
        this.deliveryList.push({
          path: queueDoc.ref.path,
          type: "queue"
        })
      }
      this.sortDelivery()
    })

    // videoask
    getDocs(query(collection(this.firestore, "arenavideoask"),orderBy("title"))).then(videoask => {
      for (let i = 0; i < videoask.docs.length; i++){
        const videoaskDoc = videoask.docs[i];
        this.mapdeliveries[videoaskDoc.ref.path] = videoaskDoc.data()["title"]
        this.deliveryList.push({
          path: videoaskDoc.ref.path,
          type: "videoask"
        })
      }
      this.sortDelivery()
    })
    // Fieldwork
    getDocs(query(collection(this.firestore, "delivery fieldwork"), orderBy("fieldworkname"))).then(fieldwork => {
      for (let i = 0; i < fieldwork.docs.length; i++) {
        const fieldworkDoc = fieldwork.docs[i];
        this.mapdeliveries[fieldworkDoc.ref.path] = fieldworkDoc.data()["fieldworkname"]
        this.deliveryList.push({
          path: fieldworkDoc.ref.path,
          type: "fieldwork"
        })
      }
      this.sortDelivery()
    })
  }

  sortDelivery() {
    this.deliveryList = this.deliveryList.sort((a, b) => this.mapdeliveries[a.path].localeCompare(this.mapdeliveries[b.path]))
  }

  returnProfile(): Array<any> {
    return this.profileList.filter(e => e.name.toLocaleLowerCase().includes(this.profileFilterCtrl.toLocaleLowerCase()))
  }

  changeProfile() {
    this.router.navigateByUrl(this.router.url.replace(this.routerProfileid, this.selectedProfileid));
  }

  onProfileSelect() {
    console.log("Pro-", this.selectedProfileid)
    this.getParticipantAppointment()
    this.clearProductData()
    // Load the participant's delivery data immediately — this is the main content.
    this.getParticipantDeliverySequence()
    // Fetch only THIS profile's status/flags (single doc read) instead of
    // scanning the whole profile list. Runs in parallel, doesn't block render.
    this.patchProfileStatus()
  }

  patchProfileStatus() {
    // Prefer the already-loaded list (developers) to avoid a redundant read.
    var cached = this.profileList.find(e => e.id == this.selectedProfileid)
    if (cached != null) {
      this.profileDataStatus = cached.status
      this.sequencechanged = cached.sequencechanged
      this.migrationrequired = cached.migrationrequired
      return
    }
    getDoc(doc(this.firestore, "profile_data", this.selectedProfileid)).then(snap => {
      var profiledata = snap.data() ?? {}
      this.profileDataStatus = profiledata["datastatus"] ?? "Not entered"
      this.sequencechanged = profiledata["sequencechanged"] ?? false
      this.migrationrequired = profiledata["migrationrequired"] ?? false
      // Seed the (disabled) switcher with just this one profile so its label
      // shows the participant's name, without loading the whole roster.
      if (!this.profileList.some(e => e.id == this.selectedProfileid)) {
        this.profileList = [{
          name: profiledata["name"] ?? "",
          id: this.selectedProfileid,
          status: this.profileDataStatus,
          sequencechanged: this.sequencechanged,
          migrationrequired: this.migrationrequired
        }]
      }
    })
  }

  async getParticipantDeliverySequence() {
    this.loading = true
    var mapProductDelivery = {}
    await getDoc(doc(this.firestore, "participantdeliverysequence", this.selectedProfileid)).then(deliverySequence => {
      if (deliverySequence.exists()) {
        var sequenceproducts = deliverySequence.data()["products"] ?? []
        for (let i = 0; i < sequenceproducts.length; i++) {
          const sequence = sequenceproducts[i];
          mapProductDelivery[sequence["participantproductid"]] = sequence["delivery"] ?? []
        }
      }
    })
    await getDocs(query(collection(this.firestore, "participantsproduct"), where("profileid", "==", this.selectedProfileid))).then(participantProduct => {
      var productdatalist = []
      for (let i = 0; i < participantProduct.docs.length; i++) {
        const productDoc = participantProduct.docs[i];
        var productdata = productDoc.data()
        productdata["delivery"] = mapProductDelivery[productDoc.id] ?? []
        productdata["tentativestart"] = productdata["tentativestart"]?.toDate() ?? null
        productdata["subscriptionstart"] = productdata["subscriptionstart"]?.toDate() ?? null
        productdata["subscriptionend"] = productdata["subscriptionend"]?.toDate() ?? null
        productdata["statusdate"] = productdata["statusdate"] ?? {}
        for (const key in productdata["statusdate"]) {
          productdata["statusdate"][key] = productdata["statusdate"][key]?.toDate();
        }
        productdatalist.push(productdata)
      }
      productdatalist.sort((a, b) => a["sequenceorder"] - b["sequenceorder"])
      this.participantProducts = productdatalist
    })
    /*
    await this.firestore.collection("participantdeliverysequence").doc(this.selectedProfileid).get().toPromise().then(deliverySequence=>{
      if(deliverySequence.exists()){
        this.participantProducts = deliverySequence.data()["products"] ?? []
        for (let i = 0; i < this.participantProducts.length; i++) {
          const product = this.participantProducts[i];
          if(product["tentativestart"] != null && product["tentativestart"] != undefined){
            product["tentativestart"] = this.pipe.transform(product["tentativestart"].toDate(), "yyyy-MM-dd")
          }
          product["subscriptionstart"] = this.pipe.transform(product["subscriptionstart"].toDate(), "yyyy-MM-dd")
          product["subscriptionend"] = this.pipe.transform(product["subscriptionend"].toDate(), "yyyy-MM-dd")
          var datestring = {}
          var keys = Object.keys(product["statusdate"] ?? {})
          for (let i = 0; i < keys.length; i++) {
            const datekey = keys[i];
            if(product["statusdate"][datekey] != null && product["statusdate"][datekey] != undefined){
              var statusdate:Date = new Date(product["statusdate"][datekey].toDate())
              datestring[datekey] = this.pipe.transform(statusdate, "yyyy-MM-dd")
            }
          }
          product["statusdate"] = datestring
        }
      }
    })
    */
    // Deliverable
    await getDocs(query(collection(this.firestore, "deliverables"), where("profileid", "==", this.selectedProfileid))).then(delivery => {
      for (let i = 0; i < delivery.docs.length; i++) {
        const deliverable = delivery.docs[i];
        this.mapDeliveryDoc[deliverable.ref.path] = deliverable.data()
      }
    })
    this.dropMissingDeliverables()
    this.loading = false
  }

  /** The list can name a deliverable that was deleted. Such an entry can't be shown or saved, so it is
      left out here and the next save removes it from the stored list. */
  private dropMissingDeliverables() {
    for (const product of this.participantProducts) {
      product["delivery"] = product["delivery"].filter(e => {
        const found = this.mapDeliveryDoc[e["sequenceref"]?.path] != null
        if (!found) console.warn("Delivery left out, its record is missing:", e["sequenceref"]?.path, "product", product["docid"])
        return found
      })
    }
  }

  productSequenceDrop(event) {
    moveItemInArray(this.participantProducts, event.previousIndex, event.currentIndex);
    this.clearProductData()
  }

  removeProduct(index) {
    if (confirm("Are you sure want to remove product from this journey? Data will be lost.")) {
      this.participantProducts.splice(index, 1)
    }
  }

  onProductSelect(index) {
    if (this.selectedProductIndex != index) {
      this.selectedProductIndex = index
      this.newDelivery = null
      var selectedProduct = this.participantProducts[this.selectedProductIndex]
      this.clearDeliveryData()
    }
  }

  DeliverySequenceDrop(event) {
    moveItemInArray(this.participantProducts[this.selectedProductIndex].delivery, event.previousIndex, event.currentIndex);
    this.clearDeliveryData()
  }

  deleteDeliverable(index, activityname, sequenceRef) {
    if (this.selectedAppointments.length === 0) {
      if (confirm("Sure, Do you want to remove '" + activityname + "' from this delivery List")) {
        this.participantProducts[this.selectedProductIndex].delivery.splice(index, 1)
        this.mapDeliveryDoc[sequenceRef]["delete"] = true
        this.clearDeliveryData()
      }
    } else {
      alert("You cannot remove this delivery because appointments are booked for it. If you want to remove it, please cancel those appointments first.");
    }
  }

  newDeliverable() {
    var activityname = this.mapdeliveries[this.newDelivery["path"]]
    var activity = this.newDelivery
    if (confirm("Sure, Do you want to add '" + activityname + "' to the delivery List")) {
      var newSequenceID = doc(collection(this.firestore, 'deliverables')).id
      var newSequenceRef = doc(this.firestore, "deliverables", newSequenceID)
      this.participantProducts[this.selectedProductIndex].delivery.push({
        sequenceref: newSequenceRef,
        status: null,
        type: activity["type"],
        // action: "add"
      })
      this.mapDeliveryDoc[newSequenceRef.path] = {
        deliveryref: doc(this.firestore, activity["path"]),
        fileref: [],
        participantproductid: this.participantProducts[this.selectedProductIndex]["docid"],
        profileid: this.selectedProfileid,
        status: null,
        type: activity["type"]
      }
    }
    this.newDelivery = null
  }

  onDeliverySelect(index) {
    if (this.selectDeliveryIndex != index) {
      this.selectDeliveryIndex = index
      var fileref = this.mapDeliveryDoc[this.participantProducts[this.selectedProductIndex].delivery[this.selectDeliveryIndex].sequenceref.path]["fileref"] ?? [] // this
      console.log(fileref)
      var appts = []
      for (let i = 0; i < fileref.length; i++) {
        const file = fileref[i];
        appts.push(file.id)
      }
      this.selectedAppointments = appts
      console.log("selected appointments", this.selectedAppointments);
      // this.scrollUp()
    }
  }

  resetJourney() {
    if (confirm("Sure do you want to reset every changes?")) {
      this.onProfileSelect()
    }
  }

  returnExistingAppt(appt) { // this
    this.clientAppointment.filter(e => console.log(e.data()));
    const filtered = this.clientAppointment.filter(
      e => e.data()["appointment"]["path"] == appt
    );

    console.log("filtered appointments", filtered);
    return filtered;
  }

  onAppointmentSelection() {
    console.log("selected appointments", this.selectedAppointments)
    var ref = []
    for (let i = 0; i < this.selectedAppointments.length; i++) {
      const element = this.selectedAppointments[i];
      ref.push(doc(this.firestore, "appointments", element))
    }
    console.log("ref", ref);
    this.mapDeliveryDoc[this.participantProducts[this.selectedProductIndex].delivery[this.selectDeliveryIndex].sequenceref.path]["fileref"] = ref
    console.log("map delivery doc", this.mapDeliveryDoc);
    // this.mapDeliveryDoc[this.participantProducts[this.selectedProductIndex].delivery[this.selectDeliveryIndex].sequenceref.path]["type"] = "appointment"
  }

  /** Everything is saved in one batch: the deletes used to go out first, so a save that failed later left
      the stored list naming deleted records, and every save after that crashed on them (2026-12-16). */
  async submitJourney() {
    if (this.loading) return
    this.loading = true
    this.scrollUp()
    try {
      await this.saveJourney()
    } catch (error) {
      console.error("Delivery plan not saved", error)
      this.loading = false
      alert("The delivery plan was not saved. Nothing was changed. Please try again.")
      return
    }
    this.loading = false
    this.location.back()
  }

  private async saveJourney() {
    const batch = writeBatch(this.firestore)
    var deleteDeliverable = Object.keys(this.mapDeliveryDoc).filter(e => this.mapDeliveryDoc[e]["delete"] == true)
    var products = this.participantProducts
    for (const key of deleteDeliverable) batch.delete(doc(this.firestore, key))

    for (let i = 0; i < products.length; i++) {
      const productitem = products[i];
      productitem["statusdate"] = productitem["statusdate"] ?? {}
      var dateStamp = {}
      var keys = Object.keys(productitem.statusdate)
      for (let i = 0; i < keys.length; i++) {
        const element = keys[i];
        if (productitem.statusdate[element] != null && productitem.statusdate[element] != undefined) {
          var newstatusdate: any = new Date(productitem.statusdate[element])
          dateStamp[element] = newstatusdate == "Invalid Date" ? new Date(productitem.statusdate[element].toDate()) : new Date(productitem.statusdate[element])
        }
      }
      productitem.statusdate = dateStamp
      productitem.subscriptionstart = new Date(productitem.subscriptionstart)
      productitem.subscriptionend = new Date(productitem.subscriptionend)
      productitem.tentativestart = productitem.tentativestart != null ? new Date(productitem.tentativestart) : null
      productitem.sequenceorder = i
      // Update Participant Products
      if (productitem["docid"] != null && productitem["docid"] != undefined) {
        batch.update(doc(this.firestore, 'participantsproduct', productitem["docid"]), {
          status: productitem.status,
          statusdate: dateStamp,
          subscriptionstart: productitem.subscriptionstart,
          subscriptionend: productitem.subscriptionend,
          tentativestart: productitem.tentativestart,
          sequenceorder: productitem.sequenceorder
        })
      }
      var delivery = productitem.delivery
      for (let j = 0; j < delivery.length; j++) {
        const deliveryitem = delivery[j];
        if (j == 0) {
          if (deliveryitem.status == null) {
            if (productitem.status == "initiated" || productitem.status == "ongoing") {
              deliveryitem.status = "ready"
            }
          }
        }
        else {
          if (deliveryitem.status == null) {
            if (delivery[j - 1].status == "completed") {
              deliveryitem.status = "ready"
              j = delivery.length + 1
            }
            else if (delivery[j - 1].status == "ready") {
              j = delivery.length + 1
            }
          }
        }
      }
    }

    for (let i = 0; i < products.length; i++) {
      const deliveryList = products[i]["delivery"];
      for (let j = 0; j < deliveryList.length; j++) {
        const delivery = deliveryList[j];
        var deliverable = this.mapDeliveryDoc[delivery["sequenceref"].path];
        deliverable["status"] = delivery["status"];
        deliverable["type"] = delivery["type"];
        batch.set(doc(this.firestore, delivery["sequenceref"].path), deliverable, { merge: true })
      }
    }

    var deliverySequence = []
    for (let i = 0; i < this.participantProducts.length; i++) {
      const product = this.participantProducts[i];
      deliverySequence.push({
        participantproductid: product["docid"],
        productref: product["productref"],
        delivery: product["delivery"]
      })
    }
    batch.set(doc(this.firestore, "participantdeliverysequence", this.selectedProfileid), {
      products: deliverySequence,
      profileid: this.selectedProfileid,
    }, { merge: true })
    await batch.commit()
  }

  onDataStatusChange() {
    updateDoc(doc(this.firestore, "profile_data", this.selectedProfileid), {
      datastatus: this.profileDataStatus,
      sequencechanged: this.sequencechanged,
      migrationrequired: this.migrationrequired
    })
  }
}
