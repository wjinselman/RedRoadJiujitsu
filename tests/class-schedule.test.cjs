const { test } = require('node:test');
const assert = require('node:assert/strict');
const { currentClass, checkInNotice } = require('../class-schedule.js');

const kids = { plan: 'Kids' };
const family = { plan: 'Family', selectedProgram: 'kids' };
const adult = { plan: 'Adult' };
const judo = { plan: 'Judo' };

for (const [month, offset] of [['07', '-05:00'], ['12', '-06:00']]) {
  // July 6 and December 7, 2026 are Mondays in Oklahoma.
  const at = (day, time) => new Date('2026-' + month + '-' +
    String((month === '07' ? 6 : 7) + day).padStart(2, '0') + 'T' + time + offset);
  test('Weekly attendance windows in Oklahoma, month ' + month, () => {
    for (let day = 0; day < 7; day++) {
      const noGi = day === 1 || day === 4;
      const programs = [
        [kids, day === 2 || day === 4, noGi ? 'Kids No-Gi' : 'Kids Jiu Jitsu'],
        [family, day === 2 || day === 4, noGi ? 'Kids No-Gi' : 'Kids Jiu Jitsu'],
        [adult, day < 5, noGi ? 'Adult No-Gi' : 'Adult Jiu Jitsu'],
        [judo, day === 0 || day === 3, 'Judo']
      ];
      for (const [record, scheduled, name] of programs) {
        const times = record === adult ? ['18:44','18:45','19:59','20:00'] : ['17:44','17:45','18:59','19:00'];
        for (const [index, time] of times.entries()) {
          const open = scheduled && (index === 1 || index === 2);
          const slot = currentClass(record, at(day, time));
          const label = [day, name, time].join(' ');
          if (!open) assert.equal(slot, null, label);
          else {
            assert.equal(slot?.className, name, label);
            assert.equal(slot.classDate, at(day, '12:00').toISOString().slice(0,10));
          }
        }
      }
    }
  });
}
test('Closed Kids notices agree with the posted days', () => {
  for (const record of [kids, family, null]) {
    assert.match(checkInNotice(record, new Date('2026-12-21T18:00:00-06:00')), /Wednesday and Friday/);
  }
});
