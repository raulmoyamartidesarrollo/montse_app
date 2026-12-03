const test = require('node:test');
const assert = require('node:assert/strict');

const { createHash } = require('node:crypto');

const {
  Timestamp,
} = require('firebase-admin/firestore');

const {
  validateAppointmentCreationInput,
} = require('../lib/appointments/appointmentCreation.js');

const {
  CENTER_PATH,
  OWNER_UID,
  DEVELOPER_UID,
  NOW,
  BASE_INPUT,
  SERIES_INPUT,
  INVALID,
  PRECONDITION,
  DENIED,
  createExistingAppointment,
  createFirestoreMock,
} = require('./helpers/appointmentFirestoreMock.cjs');

// ==================================================
// UTILIDADES
// ==================================================

function rawInput(overrides = {}) {

  const { clientId, ...base } = BASE_INPUT;

  return {
    ...base,

    newClient: {
      name: 'María',
    },

    ...overrides,
  };
}

function input(overrides = {}) {

  return validateAppointmentCreationInput(
    rawInput(overrides)
  );
}

function freezeClock(t) {

  t.mock.timers.enable({
    apis: ['Date'],
    now: NOW,
  });
}

function createMock(options = {}) {

  return createFirestoreMock({
    clientMissing: true,
    ...options,
  });
}

function assertNoCreation(mock) {

  assert.equal(mock.list('clients').length, 0);
  assert.equal(mock.list('patientLinkCodes').length, 0);
  assert.equal(mock.list('appointmentRequests').length, 0);
  assert.equal(mock.list('appointmentSeries').length, 0);

  assert.equal(
    mock.transactions.at(-1).writes.length,
    0
  );
}

// ==================================================
// VALIDACIÓN
// ==================================================

test('Acepta alta rápida únicamente con nombre', () => {

  const result = input();

  assert.deepEqual(result.newClient, {
    name: 'María',
    surname: '',
    phone: '',
    email: '',
  });
});

test('Normaliza los datos del nuevo paciente', () => {

  const result = input({
    newClient: {
      name: '  María  ',
      surname: '  García  ',
      phone: ' 600123456 ',
      email: ' MARIA@EXAMPLE.COM ',
    },
  });

  assert.deepEqual(result.newClient, {
    name: 'María',
    surname: 'García',
    phone: '600123456',
    email: 'maria@example.com',
  });
});

test('Rechaza paciente existente y nuevo simultáneamente', () => {

  assert.throws(
    () => input({
      clientId: 'patient-test',
    }),
    INVALID
  );
});

test('Rechaza una reserva sin paciente', () => {

  const value = rawInput();

  delete value.newClient;

  assert.throws(
    () => validateAppointmentCreationInput(value),
    INVALID
  );
});

for (const newClient of [
  null,
  [],
  {},
  { name: '' },
  { name: '   ' },
  { name: 123 },
  { name: 'a'.repeat(101) },
  { name: 'María', phone: 'abc' },
  { name: 'María', email: 'incorrecto' },
  { name: 'María', isTest: false },
  { name: 'María', userId: 'another-user' },
  { name: 'María', roles: ['owner'] },
  { name: 'María', status: 'active' },
]) {

  test(`Rechaza nuevo paciente inválido: ${JSON.stringify(newClient)}`, () => {

    assert.throws(
      () => input({ newClient }),
      INVALID
    );
  });
}

// ==================================================
// CREACIÓN INDIVIDUAL
// ==================================================

test('Crea un paciente y una cita en la misma operación', async (t) => {

  freezeClock(t);

  const mock = createMock();

  const result = await mock.run(input());

  assert.equal(result.success, true);
  assert.equal(result.totalCreated, 1);

  assert.equal(mock.list('clients').length, 1);
  assert.equal(mock.list('appointments').length, 1);
  assert.equal(mock.list('patientLinkCodes').length, 1);
  assert.equal(mock.list('appointmentRequests').length, 1);

  const patient = mock.list('clients')[0];
  const appointment = mock.list('appointments')[0];

  assert.equal(result.createdPatient.clientId, patient.id);
  assert.equal(appointment.data.clientId, patient.id);
  assert.equal(appointment.data.patientName, 'María');

  assert.equal(patient.data.name, 'María');
  assert.equal(patient.data.surname, '');
  assert.equal(patient.data.phone, '');
  assert.equal(patient.data.email, '');

  assert.equal(patient.data.status, 'active');
  assert.equal(patient.data.source, 'manual');
  assert.equal(patient.data.userId, null);
  assert.equal(patient.data.isTest, false);
  assert.equal(patient.data.createdBy, OWNER_UID);

  assert.equal(appointment.data.status, 'confirmed');
  assert.equal(appointment.data.priceCents, 5000);

  assert.equal(
    mock.transactions[0].writes.length,
    5
  );
});

// ==================================================
// CÓDIGO DE VINCULACIÓN
// ==================================================

test('Entrega el código original y almacena únicamente su hash', async (t) => {

  freezeClock(t);

  const mock = createMock();

  const result = await mock.run(input());

  const code = result.createdPatient.linkingCode;

  assert.match(
    code,
    /^[ABCDEFGHJKLMNPQRSTUVWXYZ]{3}[0-9]{4}$/
  );

  const hash = createHash('sha256')
    .update(code)
    .digest('hex');

  const patient = mock.list('clients')[0];
  const linking = mock.list('patientLinkCodes')[0];
  const operation = mock.list('appointmentRequests')[0];

  assert.equal(patient.data.linking.codeHash, hash);
  assert.equal(patient.data.linking.status, 'pending');

  assert.equal(linking.id, hash);
  assert.equal(linking.data.clientId, patient.id);
  assert.equal(linking.data.status, 'pending');

  assert.ok(
    linking.data.expiresAt instanceof Timestamp
  );

  assert.equal(
    linking.data.expiresAt.toMillis(),
    NOW.getTime() + 7 * 24 * 60 * 60 * 1000
  );

  assert.equal(
    operation.data.result.createdPatient.linkingCode,
    null
  );

  assert.equal(
    JSON.stringify(patient.data).includes(code),
    false
  );

  assert.equal(
    JSON.stringify(linking.data).includes(code),
    false
  );

  assert.equal(
    JSON.stringify(operation.data).includes(code),
    false
  );
});

// ==================================================
// CITAS RECURRENTES
// ==================================================

test('Crea un único paciente para tres citas recurrentes', async (t) => {

  freezeClock(t);

  const mock = createMock();

  const result = await mock.run(
    input(SERIES_INPUT)
  );

  assert.equal(result.totalCreated, 3);

  assert.equal(mock.list('clients').length, 1);
  assert.equal(mock.list('patientLinkCodes').length, 1);
  assert.equal(mock.list('appointments').length, 3);
  assert.equal(mock.list('appointmentSeries').length, 1);

  const patient = mock.list('clients')[0];

  for (const appointment of mock.list('appointments')) {

    assert.equal(
      appointment.data.clientId,
      patient.id
    );

    assert.equal(
      appointment.data.recurrenceId,
      result.recurrenceId
    );
  }

  assert.equal(
    mock.list('appointmentSeries')[0].data.clientId,
    patient.id
  );
});

test('Permite creación parcial de una serie sin duplicar paciente', async (t) => {

  freezeClock(t);

  const mock = createMock({
    collections: {
      appointments: {
        existing: createExistingAppointment({
          dateISO: '2026-12-14',
        }),
      },
    },
  });

  const result = await mock.run(input({
    ...SERIES_INPUT,

    allowPartial: true,

    acceptedDates: [
      '2026-12-07',
      '2026-12-21',
    ],
  }));

  assert.equal(result.totalCreated, 2);
  assert.equal(result.totalSkipped, 1);

  assert.equal(mock.list('clients').length, 1);
  assert.equal(mock.list('patientLinkCodes').length, 1);
  assert.equal(mock.list('appointments').length, 3);
});

// ==================================================
// EVITAR PACIENTES HUÉRFANOS
// ==================================================

test('No crea paciente si el horario está ocupado', async (t) => {

  freezeClock(t);

  const mock = createMock({
    collections: {
      appointments: {
        existing: createExistingAppointment(),
      },
    },
  });

  await assert.rejects(
    () => mock.run(input()),
    PRECONDITION
  );

  assertNoCreation(mock);

  assert.equal(mock.list('appointments').length, 1);
});

test('No crea paciente si el servicio no existe', async (t) => {

  freezeClock(t);

  const mock = createMock({
    serviceMissing: true,
  });

  await assert.rejects(
    () => mock.run(input()),
    PRECONDITION
  );

  assertNoCreation(mock);
  assert.equal(mock.list('appointments').length, 0);
});

test('No crea paciente si cambia la disponibilidad confirmada', async (t) => {

  freezeClock(t);

  const mock = createMock();

  await assert.rejects(
    () => mock.run(input({
      acceptedDates: ['2026-12-08'],
    })),
    { code: 'aborted' }
  );

  assertNoCreation(mock);
});

test('No crea paciente en un horario fuera de jornada', async (t) => {

  freezeClock(t);

  const mock = createMock();

  await assert.rejects(
    () => mock.run(input({
      startTime: '15:00',
    })),
    PRECONDITION
  );

  assertNoCreation(mock);
});

test('No crea paciente si existen conflictos en una serie no parcial', async (t) => {

  freezeClock(t);

  const mock = createMock({
    collections: {
      appointments: {
        existing: createExistingAppointment({
          dateISO: '2026-12-14',
        }),
      },
    },
  });

  await assert.rejects(
    () => mock.run(input(SERIES_INPUT)),
    PRECONDITION
  );

  assertNoCreation(mock);
});

// ==================================================
// IDEMPOTENCIA
// ==================================================

test('Repetir una reserva no duplica paciente, cita ni código', async (t) => {

  freezeClock(t);

  const mock = createMock();

  const payload = input();

  const first = await mock.run(payload);
  const second = await mock.run(payload);

  assert.equal(
    second.createdPatient.clientId,
    first.createdPatient.clientId
  );

  assert.equal(second.createdPatient.linkingCode, null);

  assert.deepEqual(
    second.appointmentIds,
    first.appointmentIds
  );

  assert.equal(mock.list('clients').length, 1);
  assert.equal(mock.list('appointments').length, 1);
  assert.equal(mock.list('patientLinkCodes').length, 1);
  assert.equal(mock.list('appointmentRequests').length, 1);

  assert.equal(mock.transactions[1].writes.length, 0);

  assert.equal(
    mock.get(`${CENTER_PATH}/scheduleLocks/availability`).revision,
    1
  );
});

test('Repetir una serie no duplica pacientes ni citas', async (t) => {

  freezeClock(t);

  const mock = createMock();

  const payload = input(SERIES_INPUT);

  const first = await mock.run(payload);
  const second = await mock.run(payload);

  assert.deepEqual(
    first.appointmentIds,
    second.appointmentIds
  );

  assert.equal(
    first.recurrenceId,
    second.recurrenceId
  );

  assert.equal(mock.list('clients').length, 1);
  assert.equal(mock.list('appointments').length, 3);
  assert.equal(mock.list('appointmentSeries').length, 1);
  assert.equal(mock.list('patientLinkCodes').length, 1);

  assert.equal(mock.transactions[1].writes.length, 0);
});

test('Rechaza reutilizar requestId con otro paciente', async (t) => {

  freezeClock(t);

  const mock = createMock();

  await mock.run(input());

  await assert.rejects(
    () => mock.run(input({
      newClient: {
        name: 'Pedro',
      },
    })),
    { code: 'already-exists' }
  );

  assert.equal(mock.list('clients').length, 1);
  assert.equal(mock.list('appointments').length, 1);
  assert.equal(mock.transactions[1].writes.length, 0);
});

test('Otro requestId no permite crear paciente en horario ocupado', async (t) => {

  freezeClock(t);

  const mock = createMock();

  await mock.run(input());

  await assert.rejects(
    () => mock.run(input({
      requestId: 'request-test-002',
    })),
    PRECONDITION
  );

  assert.equal(mock.list('clients').length, 1);
  assert.equal(mock.list('patientLinkCodes').length, 1);
  assert.equal(mock.list('appointments').length, 1);
  assert.equal(mock.transactions[1].writes.length, 0);
});

test('Permite dos pacientes distintos con el mismo nombre', async (t) => {

  freezeClock(t);

  const mock = createMock();

  const first = await mock.run(input());

  const second = await mock.run(input({
    requestId: 'request-test-002',
    startTime: '10:00',
  }));

  assert.notEqual(
    first.createdPatient.clientId,
    second.createdPatient.clientId
  );

  assert.equal(mock.list('clients').length, 2);
  assert.equal(mock.list('appointments').length, 2);
});

// ==================================================
// PERMISOS
// ==================================================

test('El desarrollador crea únicamente pacientes de prueba', async (t) => {

  freezeClock(t);

  const mock = createMock({
    uid: DEVELOPER_UID,
  });

  await mock.run(input());

  const patient = mock.list('clients')[0].data;

  assert.equal(patient.isTest, true);
  assert.equal(patient.createdBy, DEVELOPER_UID);
});

for (const options of [
  { user: { roles: ['patient'] } },
  { user: { centerId: 'other-center' } },
  { center: { ownerActivated: false } },
  { center: { ownerUid: 'other-owner' } },
]) {

  test(`Impide alta rápida sin permisos: ${JSON.stringify(options)}`, async (t) => {

    freezeClock(t);

    const mock = createMock(options);

    await assert.rejects(
      () => mock.run(input()),
      DENIED
    );

    assertNoCreation(mock);
  });
}

test('Impide recuperar una operación si se pierde acceso al paciente', async (t) => {

  freezeClock(t);

  const mock = createMock();

  const payload = input();

  const first = await mock.run(payload);

  const path =
    `${CENTER_PATH}/clients/${first.createdPatient.clientId}`;

  mock.put(path, {
    ...mock.get(path),
    deleted: true,
  });

  await assert.rejects(
    () => mock.run(payload),
    DENIED
  );

  assert.equal(mock.transactions[1].writes.length, 0);
});

test('Impide recuperar una operación si se pierden permisos administrativos', async (t) => {

  freezeClock(t);

  const mock = createMock();

  const payload = input();

  await mock.run(payload);

  mock.put(`users/${OWNER_UID}`, {
    centerId: 'montse-main',
    roles: ['patient'],
  });

  await assert.rejects(
    () => mock.run(payload),
    DENIED
  );

  assert.equal(mock.transactions[1].writes.length, 0);
});
