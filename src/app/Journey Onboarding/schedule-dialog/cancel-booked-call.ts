import { Firestore, arrayUnion, doc, getDoc, updateDoc } from '@angular/fire/firestore';
import { AuthguardService } from '../../authguard.service';

/* Clicking an already booked journey coaching / onboarding call (Journey Coach dashboard, Onboarding Pipeline, Delivery
   dashboard) opens the same who-cancelled dialog the Specialist Appointment Studio uses, and nothing before it. It
   replaces schedule-dialog's red "Do you want to cancel Booked Slot?" step (operator, 2026-12-16).
   Writes: guard.cancelAppointment (appointment, freed time, journey product, journey coach date), then the typed note
   on the participant's general notes, as the old "Reason for Cancel" was. Returns true when the call was cancelled. */
export async function cancelBookedCall(guard: AuthguardService, firestore: Firestore, row: any): Promise<boolean> {
  const id: string | null = row?.['appointmentid'] || null;
  const snap = id ? await getDoc(doc(firestore, 'appointments', id)).catch(e => { console.error('cancelBookedCall: read failed', e); return null; }) : null;
  if (!snap?.exists()) {
    guard.openSnackBar('The booked appointment could not be found, so nothing was cancelled.', 'OK', 5000);
    return false;
  }
  // A row can still show "booked" after its call was completed (seen on starlabs-test): that call is not cancelled.
  if (snap.data()['attended'] === true && snap.data()['cancelled'] !== true) {
    guard.openSnackBar('This call is already marked completed, so it cannot be cancelled.', 'OK', 5000);
    return false;
  }
  const done = await guard.cancelAppointment({ ...snap.data(), bookingid: snap.id }, { mode: 'cancel' });
  if (!done) return false;
  const me = await guard.getRoles().catch(() => null);
  const note = { note: done.note, updatedby: me?.profile_ref?.id ?? null, updated: new Date() };
  try {
    // arrayUnion: adds to the notes already there, whatever this screen had loaded.
    await updateDoc(doc(firestore, 'participant metadata', row['profileid']), { generalnotes: arrayUnion(note) });
    if (Array.isArray(row['generalnotes'])) row['generalnotes'].push(note);
    guard.openSnackBar('Appointment cancelled', 'OK', 2000);
  } catch (e) {
    console.error('cancelBookedCall: general note failed', e);
    guard.openSnackBar('Appointment cancelled, but the note was not added to the general notes.', 'OK', 5000);
  }
  return true;
}
