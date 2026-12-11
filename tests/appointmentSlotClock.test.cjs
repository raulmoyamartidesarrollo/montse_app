const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const {
  isAppointmentSlotExpired,
  filterCurrentAppointmentSlots,
} = require(path.join(
  process.env.APPOINTMENT_CALENDAR_TEST_BUILD_DIR,
  'utils/appointmentSlotClock.js'
));

const winter = new Date(
  '2026-12-11T10:00:00Z'
);

const summer = new Date(
  '2026-07-11T09:00:00Z'
);

test('Horario anterior del mismo dia', () => {
  assert.equal(
    isAppointmentSlotExpired(
      '2026-12-11', '10:00', winter
    ),
    true
  );
});

test('Horario exactamente a la hora actual', () => {
  assert.equal(
    isAppointmentSlotExpired(
      '2026-12-11', '11:00', winter
    ),
    true
  );
});

test('Horario posterior del mismo dia', () => {
  assert.equal(
    isAppointmentSlotExpired(
      '2026-12-11', '12:00', winter
    ),
    false
  );
});

test('Fecha anterior', () => {
  assert.equal(
    isAppointmentSlotExpired(
      '2026-12-10', '23:00', winter
    ),
    true
  );
});

test('Fecha posterior', () => {
  assert.equal(
    isAppointmentSlotExpired(
      '2026-12-12', '08:00', winter
    ),
    false
  );
});

test('Horario de verano Europe/Madrid', () => {
  assert.equal(
    isAppointmentSlotExpired(
      '2026-07-11', '11:00', summer
    ),
    true
  );
});

test('Horario futuro en verano', () => {
  assert.equal(
    isAppointmentSlotExpired(
      '2026-07-11', '11:01', summer
    ),
    false
  );
});

test('Cambio de dia en Madrid', () => {
  assert.equal(
    isAppointmentSlotExpired(
      '2026-12-11',
      '23:59',
      new Date('2026-12-11T23:00:00Z')
    ),
    true
  );
});

const slots = [
  { startTime: '10:00', endTime: '11:00' },
  { startTime: '11:00', endTime: '12:00' },
  { startTime: '12:00', endTime: '13:00' },
];

test('Filtra horarios vencidos', () => {
  assert.deepEqual(
    filterCurrentAppointmentSlots(
      slots, '2026-12-11', winter
    ),
    [slots[2]]
  );
});

test('Conserva el horario original al editar', () => {
  assert.deepEqual(
    filterCurrentAppointmentSlots(
      slots, '2026-12-11', winter, '10:00'
    ),
    [slots[0], slots[2]]
  );
});

test('No modifica los horarios originales', () => {
  const before = JSON.stringify(slots);

  filterCurrentAppointmentSlots(
    slots, '2026-12-11', winter
  );

  assert.equal(JSON.stringify(slots), before);
});

test('Conserva horarios de dias futuros', () => {
  assert.deepEqual(
    filterCurrentAppointmentSlots(
      slots, '2026-12-12', winter
    ),
    slots
  );
});

test('Elimina horarios de dias anteriores', () => {
  assert.deepEqual(
    filterCurrentAppointmentSlots(
      slots, '2026-12-10', winter
    ),
    []
  );
});

test('Lista vacia', () => {
  assert.deepEqual(
    filterCurrentAppointmentSlots(
      [], '2026-12-11', winter
    ),
    []
  );
});
