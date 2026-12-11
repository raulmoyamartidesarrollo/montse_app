const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const {
  getCenterClockSnapshot,
  getCenterClockChange,
  getNextCenterClockDelay,
  hasCenterSlotPassed,
} = require(
  path.join(
    process.env.VACATION_TEST_BUILD_DIR,
    'utils/centerClock.js'
  )
);

function clock(value) {
  return getCenterClockSnapshot(
    new Date(value)
  );
}

test('Reloj: horario de invierno', () => {
  const result = clock('2026-12-11T09:30:00Z');

  assert.equal(result.dateISO, '2026-12-11');
  assert.equal(result.time, '10:30');
  assert.equal(result.minutes, 630);
});

test('Reloj: horario de verano', () => {
  const result = clock('2026-07-11T09:30:00Z');

  assert.equal(result.time, '11:30');
});

test('Reloj: medianoche en invierno', () => {
  const result = clock('2026-12-11T23:00:00Z');

  assert.equal(result.dateISO, '2026-12-12');
  assert.equal(result.time, '00:00');
});

test('Reloj: medianoche en verano', () => {
  const result = clock('2026-07-11T22:00:00Z');

  assert.equal(result.dateISO, '2026-07-12');
  assert.equal(result.time, '00:00');
});

test('Reloj: cambio de año', () => {
  const result = clock('2026-12-31T23:00:00Z');

  assert.equal(result.dateISO, '2027-01-01');
});

test('Reloj: cambio de minuto', () => {
  const result = getCenterClockChange(
    clock('2026-12-11T09:30:00Z'),
    clock('2026-12-11T09:31:00Z')
  );

  assert.equal(result.minuteChanged, true);
  assert.equal(result.dayChanged, false);
});

test('Reloj: mismo minuto sin notificacion', () => {
  assert.equal(
    getCenterClockChange(
      clock('2026-12-11T09:30:01Z'),
      clock('2026-12-11T09:30:59Z')
    ),
    null
  );
});

test('Reloj: detectar cambio de dia', () => {
  const result = getCenterClockChange(
    clock('2026-12-11T22:59:00Z'),
    clock('2026-12-11T23:00:00Z')
  );

  assert.equal(result.dayChanged, true);
  assert.equal(result.minuteChanged, true);
});

test('Reloj: regreso tras varios dias', () => {
  const result = getCenterClockChange(
    clock('2026-12-11T09:00:00Z'),
    clock('2026-12-15T09:00:00Z')
  );

  assert.equal(result.dayChanged, true);
});

test('Reloj: cambio a horario de verano', () => {
  const before = clock('2026-03-29T00:59:00Z');
  const after = clock('2026-03-29T01:00:00Z');

  assert.equal(before.time, '01:59');
  assert.equal(after.time, '03:00');

  assert.equal(
    getCenterClockChange(before, after).dayChanged,
    false
  );
});

test('Reloj: cambio a horario de invierno', () => {
  const before = clock('2026-10-25T00:59:00Z');
  const after = clock('2026-10-25T01:00:00Z');

  assert.equal(before.time, '02:59');
  assert.equal(after.time, '02:00');

  assert.equal(
    getCenterClockChange(before, after).minuteChanged,
    true
  );
});

test('Reloj: hora repetida en cambio de invierno', () => {
  const before = clock('2026-10-25T00:30:00Z');
  const after = clock('2026-10-25T01:30:00Z');

  assert.equal(before.time, after.time);

  assert.equal(
    getCenterClockChange(before, after).minuteChanged,
    true
  );
});

test('Reloj: siguiente minuto exacto', () => {
  assert.equal(
    getNextCenterClockDelay(60_000),
    60_050
  );
});

test('Reloj: siguiente minuto parcial', () => {
  assert.equal(
    getNextCenterClockDelay(30_000),
    30_050
  );
});

test('Reloj: siguiente minuto inminente', () => {
  assert.equal(
    getNextCenterClockDelay(59_999),
    51
  );
});

test('Reloj: rechaza fecha invalida', () => {
  assert.throws(() =>
    getCenterClockSnapshot(new Date(NaN))
  );
});

test('Reloj: rechaza tiempo invalido', () => {
  assert.throws(() =>
    getNextCenterClockDelay(NaN)
  );
});

const reference =
  clock('2026-12-11T09:30:00Z');

test('Disponibilidad: dia anterior', () => {
  assert.equal(
    hasCenterSlotPassed(
      '2026-12-10', '23:00', reference
    ),
    true
  );
});

test('Disponibilidad: dia posterior', () => {
  assert.equal(
    hasCenterSlotPassed(
      '2026-12-12', '08:00', reference
    ),
    false
  );
});

test('Disponibilidad: hora anterior', () => {
  assert.equal(
    hasCenterSlotPassed(
      '2026-12-11', '10:00', reference
    ),
    true
  );
});

test('Disponibilidad: hora exacta', () => {
  assert.equal(
    hasCenterSlotPassed(
      '2026-12-11', '10:30', reference
    ),
    true
  );
});

test('Disponibilidad: hora futura', () => {
  assert.equal(
    hasCenterSlotPassed(
      '2026-12-11', '11:00', reference
    ),
    false
  );
});

test('Disponibilidad: hora invalida', () => {
  assert.equal(
    hasCenterSlotPassed(
      '2026-12-11', '25:00', reference
    ),
    true
  );
});
