import { whatsappParticipants, whatsappPeople } from './whatsapp-people';

describe('whatsapp-people', () => {
  it('reads the dashboards\' entries and plain metadata alike', () => {
    const asha = { profileid: 'a', name: 'Asha', phonenumber: '+91900 ', countryCode: '91' };
    const want = [{ profileid: 'a', name: 'Asha', phonenumber: '+91' + '91900' }];
    expect(whatsappPeople([{ profileid: 'a', metadata: asha }]).ready).toEqual(want);
    expect(whatsappPeople([asha]).ready).toEqual(want);
    expect(whatsappPeople([{ profileid: 'b', metadata: { name: 'Bala', phonenumber: 9000000002, countrycode: '+91' } }]).ready[0].phonenumber).toBe('+919000000002');
    expect(whatsappPeople([{ profileid: 'c', name: 'Chitra', phonenumber: '9000000003' }]).ready[0].phonenumber).toBe('9000000003');
  });

  it('says who is left out, and why', () => {
    const { ready, skipped } = whatsappPeople([
      { profileid: 'a', metadata: { name: 'Asha', countrycode: '+91' } }, { profileid: 'b', metadata: { phonenumber: '900' } },
      { profileid: 'c', name: 'Chitra', metadata: null }, { profileid: 'd', metadata: { name: 'Dev', phonenumber: '  ' } }, null,
    ]);
    expect(ready).toEqual([]);
    expect(skipped.map(s => [s.name, s.reason])).toEqual([
      ['Asha', 'No phone number'], ['Unknown', 'No name'], ['Chitra', 'No phone number'], ['Dev', 'No phone number'], ['Unknown', 'No phone number'],
    ]);
    expect(whatsappPeople(undefined)).toEqual({ ready: [], skipped: [] });
  });

  it('puts each person\'s own name in, whatever it contains', () => {
    const people = [{ profileid: 'a', name: 'Asha', phonenumber: '1' }, { profileid: 'b', name: 'B$& Co', phonenumber: '2' }];
    const sent = whatsappParticipants(people, [{ name: 'name', value: '{{name}}' }, { name: 'note', value: 'Hi {{name}}, {{name}}!' }]);
    expect(sent[0]).toEqual({ profileid: 'a', phonenumber: '1', name: 'Asha', customParams: [{ name: 'name', value: 'Asha' }, { name: 'note', value: 'Hi Asha, Asha!' }] });
    expect(sent[1].customParams[1].value).toBe('Hi B$& Co, B$& Co!');
    expect(whatsappParticipants(people, undefined)[0].customParams).toEqual([]);
  });
});
