import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { collection, doc, getFirestore, setDoc } from '@angular/fire/firestore';
// Same environment file the workshop dashboard has always used for these send paths (kept as-is on purpose:
// moving the code must not change where it sends).
import { environment } from '../../../../environments/environment.development';
import { SnackbarService } from '../../../shared/snackbar.service';
import { AuthguardService } from '../../../authguard.service';
import { EmailInputComponent } from '../../../Participants Profile Management/participants-analytics/email-input/email-input.component';

/**
 * The side panel's three send paths — Email, WhatsApp, in-app Notification — shared by the workshop
 * dashboard (its side panel and Communication dialog) and the Engagement dashboard v2 (operator 2026-11-03).
 * Moved here unchanged from WorkshopDashboardComponent so every screen opens the same composers and sends
 * the same way. Recipients are `{ profileid, name, metadata }` entries; metadata carries email, name,
 * phonenumber and countryCode / countrycode. Access checks stay with the caller.
 */
@Injectable({ providedIn: 'root' })
export class CommunicationSendersService {
  private dialog = inject(MatDialog);
  private http = inject(HttpClient);
  private snackbarService = inject(SnackbarService);
  private guard = inject(AuthguardService);
  private firestoreDefault = getFirestore();


  // ============ Email composer (same flow as participants-analytics) ============
  /** Flattens { profileid, name, metadata } entries into what EmailInputComponent reads. */
  toEmailRecipients(list: any[]): any[] {
    return (list || [])
      .filter(p => p?.['metadata']?.['email'])
      .map(p => ({
        ...p['metadata'],
        profileid: p['profileid'],
        name: p['name'] || p['metadata']?.['name'],
        email: p['metadata']?.['email'],
      }));
  }

  /** Email — opens the email composer for everyone in `list` who has an address. */
  email(list: any[]) {
    return this.sendEmailTo(this.toEmailRecipients(list));
  }

  private sendEmailTo(recipients: any[]) {
    if (recipients.length === 0) {
      this.snackbarService.show('No valid recipients found');
      return;
    }

    const dialogRef = this.dialog.open(EmailInputComponent, {
      data: recipients,
      minWidth: '600px',
      disableClose: true
    });

    dialogRef.afterClosed().subscribe(async result => {
      if (result != null && result != undefined) {
        const docRef = doc(collection(this.firestoreDefault, 'email archive'), result['docid']);
        if (result['status'] == 'queued' || result['status'] == 'send') {
          await setDoc(docRef, result, { merge: true }).then(() => {
            this.snackbarService.show(result['status'] == 'queued' ? 'Successfully Added to Queue' : 'Email Sent Successfully');
          }).catch(err => {
            console.log(err);
            this.snackbarService.show('Error Sending Email');
          });
        } else if (result['status'] == 'validated') {
          let url: string;
          if (environment.firebase.projectId == 'starlabs-test') {
            url = 'https://us-central1-starlabs-test.cloudfunctions.net/sendBatchEmail';
          } else if (environment.firebase.projectId == 'fir-sample-aae4a') {
            url = 'https://us-central1-fir-sample-aae4a.cloudfunctions.net/sendBatchEmail';
          }
          const data = result;
          data['archiveid'] = result['docid'];
          this.http.post(url!, JSON.stringify(data), {
            responseType: 'text',
            headers: new HttpHeaders().set('Content-Type', 'application/json'),
          }).subscribe({
            next: (response) => {
              console.log('response', response);
            },
            error: (err) => {
              console.log('Error: ' + err);
            }
          });
        }
      }
    });
  }

  /** WhatsApp — the Send WhatsApp dialog, which also sends and shows how it goes. */
  async whatsapp(list: any[]) {
    const { SendmessagesComponent } = await import('../sendmessages/sendmessages.component');
    SendmessagesComponent.open(this.dialog, list);
  }

  /** In-app notification — the A&H Update composer, then one notification record for everyone in `list`. */
  async notification(list: any[]) {
    const { AhNotificationComponent } = await import(
      '../../../Participants Profile Management/participants-analytics/ah-notification/ah-notification.component'
    );
    let dialogRef = this.dialog.open(AhNotificationComponent, {
      width: "60vw",
      maxHeight: "90vh",
      disableClose: true,
      autoFocus: false,
      data: list
    });
    dialogRef.afterClosed().subscribe(async result => {
      if (result != null && result != undefined) {
        var profileID = list.map(p => p.profileid);
        var notificationimage = null;
        if (result["notificationimage"] != null) {
          const { getDownloadURL, ref, uploadBytes } = await import('@angular/fire/storage');
          const { getStorage } = await import('firebase/storage');
          const { getApp } = await import('firebase/app');
          const storage = getStorage(getApp());
          const filepath = "Notification Images/" + new Date().toISOString() + result["notificationimage"].name;
          try {
            const storageRef = ref(storage, filepath);
            const uploadResult = await uploadBytes(storageRef, result['notificationimage']);
            notificationimage = await getDownloadURL(uploadResult.ref);
          } catch (error) {
            console.log('file upload error', error);
          }
        }
        this.guard.saveNotificationRecord({
          title: result["title"],
          message: result["message"],
          subtitle: result["subtitle"] ?? null,
          notificationtype: "ahupdate",
          notificationimage: notificationimage,
          sticky: result["sticky"],
          logged: true,
          landingpage: result["landingpage"],
          profileid: profileID,
          receivingapp: result["receivingapp"] ?? "breakthroughsapp",
        }).then(() => {
          alert("A&H Update sent to App user " + profileID.length.toString());
        });
      }
    });
  }
}
