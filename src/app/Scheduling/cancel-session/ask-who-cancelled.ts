import { doc, Firestore, getDoc } from '@angular/fire/firestore';
import { SpecialistAppointmentService } from '../specialist-appointment-studio/specialist-appointment.service';
import { CancelMode, CancelWhoData } from './cancel-who.component';

/* What the who-cancelled question needs to know about one appointment (operator, 2026-12-11). Update Status uses it
   for the inline question (mode 'status'); it writes the answer itself (svc.cancelFields). */
export async function whoDataFor(firestore: Firestore, svc: SpecialistAppointmentService, apptId: string,
                                 mode: CancelMode, hint?: string): Promise<CancelWhoData | null> {
  const snap = await getDoc(doc(firestore, 'appointments/' + apptId));
  if (!snap.exists()) return null;
  await svc.init();
  const a = svc.parseAppt(apptId, snap.data());
  return { mode, typeName: svc.mapAppointment[a.typeId ?? ''] ?? 'Session', participantId: a.participantId,
           hostIds: a.hostIds, start: a.start, end: a.end, hint };
}
