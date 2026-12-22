import { Firestore, collection, doc, getDoc, getDocs, updateDoc } from '@angular/fire/firestore';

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
