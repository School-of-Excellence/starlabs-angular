/**
 * Who a WhatsApp send reaches (2026-12-22). Every screen that sends builds its people here, so the number the Send
 * WhatsApp dialog shows is exactly who is sent.
 */
export interface WhatsappPerson {
  profileid: string;
  name: string;
  /** Dial code and number, as WATI takes it. */
  phonenumber: string;
}

export interface WhatsappSkipped {
  profileid: string;
  name: string;
  reason: string;
}

export interface WhatsappPeople {
  ready: WhatsappPerson[];
  /** Left out: no phone number, or no name to greet them with. */
  skipped: WhatsappSkipped[];
}

const text = (value: any) => String(value ?? '').trim();

/** `list`: the dashboards' entries (`{ profileid, metadata }`) or the metadata itself (participants analytics, participant intelligence). */
export function whatsappPeople(list: any[] | null | undefined): WhatsappPeople {
  const people: WhatsappPeople = { ready: [], skipped: [] };
  for (const entry of list ?? []) {
    const metadata = entry?.metadata ?? entry ?? {};
    const profileid = entry?.profileid ?? metadata.profileid;
    const name = text(metadata.name);
    const phone = text(metadata.phonenumber).replace(/^\+/, '');
    if (!phone || !name) {
      people.skipped.push({ profileid, name: name || text(entry?.name) || 'Unknown', reason: phone ? 'No name' : 'No phone number' });
      continue;
    }
    let code = text(metadata.countryCode || metadata.countrycode);
    if (code && !code.startsWith('+')) code = '+' + code;
    people.ready.push({ profileid, name, phonenumber: `${code}${phone}` });
  }
  return people;
}

/** The people as the send function takes them, each with their own name in the variables. */
export function whatsappParticipants(people: WhatsappPerson[], customParams: { name: string; value: string }[] | null | undefined) {
  return people.map(({ profileid, phonenumber, name }) => ({
    profileid, phonenumber, name,
    // a function, not the name itself: "$&" in a name would be read as a pattern
    customParams: (customParams ?? []).map(p => ({ name: p.name, value: String(p.value ?? '').replace(/\{\{name\}\}/g, () => name) })),
  }));
}
