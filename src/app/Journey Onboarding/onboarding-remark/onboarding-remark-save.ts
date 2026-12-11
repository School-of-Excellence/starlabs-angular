import { Firestore, collection, doc, getDoc, getDocs, updateDoc } from '@angular/fire/firestore';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { OnboardingRemarkComponent } from './onboarding-remark.component';

/*
  Shared by every screen that marks a journey onboarding done with the onboarding report
  (OnboardingRemarkComponent, "markonboard" mode) — operator, 2026-12-10:
  - Journey Coach dashboard → To Be Onboarded → Mark Onboard
  - Mark Appointment Status (Specialist Appointment Studio and the other appointment screens) → Attended
  Marking the APPOINTMENT attended stays with each caller.
*/

/* The writes after the report is submitted: the journey product, and the sale's referral flag.
   `value` is what OnboardingRemarkComponent closes with. */
export async function saveOnboardingRemark(firestore: Firestore, pjpId: string, value: any): Promise<void> {
  const { salesleadsData, ...pjpUpdate } = value;
  await updateDoc(doc(firestore, 'participantjourneyproduct', pjpId), pjpUpdate);
  if (salesleadsData?.['docid']) {
    await updateDoc(doc(firestore, 'salesleads', salesleadsData['docid']), { referral: pjpUpdate['referral'] });
  }
}

/* Dialog data for OnboardingRemarkComponent built from just the journey product id, for screens that
   don't hold the dashboard's profile / journey maps. Reads the one journey product, the journey names,
   and only the profiles the dialog shows (participant + onboarded-by). Null when the product is missing. */
export async function buildOnboardingRemarkData(firestore: Firestore, pjpId: string): Promise<any | null> {
  const snap = await getDoc(doc(firestore, 'participantjourneyproduct', pjpId));
  if (!snap.exists()) return null;
  const pjp: any = { ...snap.data(), docid: snap.id };

  const mapJourney: Record<string, string> = {};
  (await getDocs(collection(firestore, 'journey'))).forEach(j => mapJourney[j.id] = j.data()['journey']);

  const ids = new Set<string>([pjp['profileid'], ...(pjp['onboardedby'] ?? []).map((r: any) => r?.id)].filter(Boolean));
  const mapProfile: Record<string, string> = {};
  await Promise.all([...ids].map(async id => {
    const p = await getDoc(doc(firestore, 'profile_data', id));
    mapProfile[id] = p.data()?.['name'] ?? '';
  }));

  pjp['markonboard'] = true;
  pjp['mapProfile'] = mapProfile;
  pjp['mapJourney'] = mapJourney;
  if (pjp['journeyref']) pjp['journeyname'] = mapJourney[pjp['journeyref'].id] || '';
  return pjp;
}

/* Journey onboarding marked Attended on an appointment screen: open the onboarding report the Journey Coach
   dashboard's Mark Onboard opens and save it. 'saved' → go on and mark the appointment; 'skipped' → the report was
   closed without submitting, save nothing; 'missing' → no journey product linked (mark it from the dashboard).
   Used by Mark Appointment Status and the end-of-call Update Status (operator, 2026-12-11). */
export async function askOnboardingReport(dialog: MatDialog, firestore: Firestore, appt: any): Promise<'saved' | 'skipped' | 'missing'> {
  const pjp = appt?.['participantjourneyproductid'] ?? appt?.['participantjourneyproduct'];
  const pjpId: string | undefined = typeof pjp === 'string' ? pjp : pjp?.id;
  const data = pjpId ? await buildOnboardingRemarkData(firestore, pjpId) : null;
  if (!pjpId || !data) return 'missing';
  const value = await firstValueFrom(dialog.open(OnboardingRemarkComponent, {
    data, disableClose: false, panelClass: 'custom-dialog-container',
  }).afterClosed());
  if ([null, undefined, ''].includes(value)) return 'skipped';
  await saveOnboardingRemark(firestore, pjpId, value);
  return 'saved';
}
