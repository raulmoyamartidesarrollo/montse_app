const test = require('node:test');
const assert = require('node:assert/strict');

const {
  validateAppointmentBookingPreviewInput,
} = require('../lib/appointments/appointmentPatientSelection.js');

const {
  previewAppointmentBooking,
} = require('../lib/appointments/appointmentBookingPreview.js');

const {
  CENTER_PATH,
  DEVELOPER_UID,
  NOW,
  BASE_INPUT,
  SERIES_INPUT,
  SERIES_DATES,
  INVALID,
  PRECONDITION,
  DENIED,
  createExistingAppointment,
  createFirestoreMock,
} = require('./helpers/appointmentFirestoreMock.cjs');

// ==================================================
// UTILIDADES
// ==================================================

const BASE_PREVIEW = {
  serviceId: BASE_INPUT.serviceId,
  dateISO: BASE_INPUT.dateISO,
  startTime: BASE_INPUT.startTime,
};

function rawInput(overrides = {}) {

  return {
    ...BASE_PREVIEW,

    newClient: {
      name: 'María',
    },

    ...overrides,
  };
}

function input(overrides = {}) {

  return validateAppointmentBookingPreviewInput(
    rawInput(overrides)
  );
}

function createMock(options = {}) {

  return createFirestoreMock({
    clientMissing: true,
    ...options,
  });
}

async function preview(mock, payload = input()) {

  return mock.runOperation(
    (
      transaction,
      centerRef,
      userRef,
      uid,
      centerId,
      validatedInput
    ) => previewAppointmentBooking(
      transaction,
      centerRef,
      userRef,
      uid,
      centerId,
      validatedInput,
      NOW
    ),

    payload
  );
}

function assertReadOnly(mock) {

  const transaction =
    mock.transactions.at(-1);

  assert.equal(
    transaction.writes.length,
    0
  );

  assert.equal(
    mock.list('patientLinkCodes').length,
    0
  );

  assert.equal(
    mock.list('appointmentRequests').length,
    0
  );

  assert.equal(
    mock.list('appointmentSeries').length,
    0
  );
}

function assertNoPatientReads(mock) {

  const reads =
    mock.transactions.at(-1).reads;

  assert.equal(
    reads.some((path) =>
      path.startsWith(`${CENTER_PATH}/clients/`)
    ),
    false
  );

  assert.equal(
    reads.some((path) =>
      path.startsWith(`${CENTER_PATH}/patientLinkCodes/`)
    ),
    false
  );
}

// ==================================================
// VALIDACIÓN DEL CONTRATO
// ==================================================

test('Acepta previsualización con paciente nuevo', () => {

  const result = input();

  assert.deepEqual(result.newClient, {
    name: 'María',
    surname: '',
    phone: '',
    email: '',
  });

  assert.equal(
    Object.hasOwn(result, 'clientId'),
    false
  );
});

test('Conserva el contrato de paciente existente', () => {

  const result =
    validateAppointmentBookingPreviewInput({
      ...BASE_PREVIEW,
      clientId: BASE_INPUT.clientId,
    });

  assert.deepEqual(result, {
    clientId: BASE_INPUT.clientId,
    ...BASE_PREVIEW,
  });
});

test('Rechaza ambas modalidades simultáneamente', () => {

  assert.throws(
    () => input({
      clientId: BASE_INPUT.clientId,
    }),
    INVALID
  );
});

test('Rechaza una petición sin modalidad de paciente', () => {

  assert.throws(
    () => validateAppointmentBookingPreviewInput(
      BASE_PREVIEW
    ),
    INVALID
  );
});

for (const value of [
  null,
  undefined,
  [],
  '',
  123,
]) {

  test(`Rechaza petición inválida: ${String(value)}`, () => {

    assert.throws(
      () => validateAppointmentBookingPreviewInput(value),
      INVALID
    );
  });
}

for (const newClient of [
  null,
  {},
  [],
  { name: '' },
  { name: '   ' },
  { name: 123 },
  { name: 'a'.repeat(101) },
  { name: 'María', phone: 'incorrecto' },
  { name: 'María', email: 'incorrecto' },
  { name: 'María', isTest: false },
  { name: 'María', userId: 'other-user' },
  { name: 'María', roles: ['owner'] },
]) {

  test(`Rechaza paciente inválido: ${JSON.stringify(newClient)}`, () => {

    assert.throws(
      () => input({ newClient }),
      INVALID
    );
  });
}

for (const overrides of [
  { serviceId: '' },
  { serviceId: 'invalid/id' },
  { startTime: '9:00' },
  { startTime: '24:00' },
  { priceCents: 100 },
  { status: 'confirmed' },
  { linkingCode: 'ABC1234' },
  { isTest: false },
]) {

  test(`Rechaza campos inválidos: ${JSON.stringify(overrides)}`, () => {

    assert.throws(
      () => input(overrides),
      INVALID
    );
  });
}

// ==================================================
// PREVISUALIZACIÓN INDIVIDUAL
// ==================================================

test('Previsualiza una cita sin crear el paciente', async () => {

  const mock = createMock();

  const result = await preview(mock);

  assert.equal(result.success, true);
  assert.equal(result.clientId, null);

  assert.equal(result.serviceId, BASE_INPUT.serviceId);
  assert.equal(result.serviceName, 'Fisioterapia');
  assert.equal(result.priceCents, 5000);
  assert.equal(result.currency, 'EUR');
  assert.equal(result.durationMinutes, 60);
  assert.equal(result.timezone, 'Europe/Madrid');
  assert.equal(result.calculatedAt, NOW.toISOString());

  assert.deepEqual(result.summary, {
    total: 1,
    available: 1,
    conflicts: 0,
    allAvailable: true,
  });

  assert.deepEqual(result.occurrences, [{
    dateISO: BASE_INPUT.dateISO,
    startTime: '09:00',
    endTime: '10:00',
    status: 'available',
    available: true,
  }]);

  assert.equal(mock.list('clients').length, 0);
  assert.equal(mock.list('appointments').length, 0);

  assertReadOnly(mock);
  assertNoPatientReads(mock);
});

test('No devuelve los datos personales del nuevo paciente', async () => {

  const mock = createMock();

  const result = await preview(mock, input({
    newClient: {
      name: 'María',
      surname: 'García',
      phone: '600123456',
      email: 'maria@example.com',
    },
  }));

  const serialized = JSON.stringify(result);

  for (const privateValue of [
    'María',
    'García',
    '600123456',
    'maria@example.com',
  ]) {

    assert.equal(
      serialized.includes(privateValue),
      false
    );
  }

  assertReadOnly(mock);
});

test('Utiliza el precio almacenado en el servicio', async () => {

  const mock = createMock({
    service: {
      priceCents: 6500,
    },
  });

  const result = await preview(mock);

  assert.equal(result.priceCents, 6500);

  assertReadOnly(mock);
});

test('Repetir la previsualización no genera documentos', async () => {

  const mock = createMock();

  const first = await preview(mock);
  const second = await preview(mock);

  assert.deepEqual(first, second);

  assert.equal(mock.list('clients').length, 0);
  assert.equal(mock.list('appointments').length, 0);

  for (const transaction of mock.transactions) {
    assert.equal(transaction.writes.length, 0);
  }

  assertReadOnly(mock);
});

// ==================================================
// DISPONIBILIDAD
// ==================================================

test('Detecta una cita ocupada sin crear paciente', async () => {

  const mock = createMock({
    collections: {
      appointments: {
        existing: createExistingAppointment(),
      },
    },
  });

  const result = await preview(mock);

  assert.equal(result.occurrences[0].status, 'occupied');
  assert.equal(result.summary.available, 0);
  assert.equal(result.summary.conflicts, 1);

  assert.equal(mock.list('clients').length, 0);
  assert.equal(mock.list('appointments').length, 1);

  assertReadOnly(mock);
});

test('Detecta solapamiento parcial', async () => {

  const mock = createMock({
    collections: {
      appointments: {
        existing: createExistingAppointment({
          startTime: '09:30',
          endTime: '10:30',
        }),
      },
    },
  });

  const result = await preview(mock);

  assert.equal(result.occurrences[0].status, 'occupied');

  assertReadOnly(mock);
});

for (const appointment of [
  { status: 'cancelled' },
  { deleted: true },
]) {

  test(`Libera horario: ${JSON.stringify(appointment)}`, async () => {

    const mock = createMock({
      collections: {
        appointments: {
          existing: createExistingAppointment(
            appointment
          ),
        },
      },
    });

    const result = await preview(mock);

    assert.equal(result.summary.available, 1);

    assertReadOnly(mock);
  });
}

test('Detecta cierre semanal', async () => {

  const mock = createMock();

  const result = await preview(mock, input({
    dateISO: '2026-12-06',
  }));

  assert.equal(result.occurrences[0].status, 'closed');
  assert.equal(result.summary.available, 0);

  assertReadOnly(mock);
});

for (const startTime of [
  '08:00',
  '14:00',
  '15:00',
  '20:00',
]) {

  test(`Detecta horario no reservable: ${startTime}`, async () => {

    const mock = createMock();

    const result = await preview(mock, input({
      startTime,
    }));

    assert.equal(result.summary.available, 0);

    assertReadOnly(mock);
  });
}

test('Rechaza una fecha anterior al día actual', async () => {

  const mock = createMock();

  await assert.rejects(
    () => preview(mock, input({
      dateISO: '2026-11-30',
    })),
    PRECONDITION
  );

  assertReadOnly(mock);
  assertNoPatientReads(mock);
});

// ==================================================
// SERVICIOS
// ==================================================

test('Rechaza servicio inexistente', async () => {

  const mock = createMock({
    serviceMissing: true,
  });

  await assert.rejects(
    () => preview(mock),
    PRECONDITION
  );

  assertReadOnly(mock);
});

for (const service of [
  { active: false },
  { deleted: true },
  { durationMinutes: 30 },
  { priceCents: -1 },
  { name: '' },
]) {

  test(`Rechaza servicio inválido: ${JSON.stringify(service)}`, async () => {

    const mock = createMock({
      service,
    });

    await assert.rejects(
      () => preview(mock),
      PRECONDITION
    );

    assertReadOnly(mock);
  });
}

// ==================================================
// RECURRENCIA
// ==================================================

test('Previsualiza tres citas sin crear paciente ni serie', async () => {

  const mock = createMock();

  const result = await preview(mock, input({
    recurrence: SERIES_INPUT.recurrence,
  }));

  assert.equal(result.clientId, null);

  assert.deepEqual(
    result.occurrences.map((item) => item.dateISO),
    SERIES_DATES
  );

  assert.equal(result.summary.total, 3);
  assert.equal(result.summary.available, 3);

  assert.equal(mock.list('clients').length, 0);
  assert.equal(mock.list('appointments').length, 0);

  assertReadOnly(mock);
});

test('Detecta conflictos parciales de una serie', async () => {

  const mock = createMock({
    collections: {
      appointments: {
        existing: createExistingAppointment({
          dateISO: '2026-12-14',
        }),
      },
    },
  });

  const result = await preview(mock, input({
    recurrence: SERIES_INPUT.recurrence,
  }));

  assert.deepEqual(result.summary, {
    total: 3,
    available: 2,
    conflicts: 1,
    allAvailable: false,
  });

  assert.deepEqual(
    result.occurrences.map((item) => item.status),
    ['available', 'occupied', 'available']
  );

  assertReadOnly(mock);
});

// ==================================================
// PERMISOS
// ==================================================

test('Permite previsualización al desarrollador', async () => {

  const mock = createMock({
    uid: DEVELOPER_UID,
  });

  const result = await preview(mock);

  assert.equal(result.success, true);
  assert.equal(result.clientId, null);

  assertReadOnly(mock);
});

for (const options of [
  { user: { roles: ['patient'] } },
  { user: { centerId: 'other-center' } },
  { center: { ownerActivated: false } },
  { center: { ownerUid: 'other-owner' } },
]) {

  test(`Rechaza permisos inválidos: ${JSON.stringify(options)}`, async () => {

    const mock = createMock(options);

    await assert.rejects(
      () => preview(mock),
      DENIED
    );

    assertReadOnly(mock);
  });
}

// ==================================================
// COMPATIBILIDAD CON PACIENTES EXISTENTES
// ==================================================

function existingPatientInput() {

  return validateAppointmentBookingPreviewInput({
    ...BASE_PREVIEW,
    clientId: BASE_INPUT.clientId,
  });
}

test('Mantiene clientId en reservas de pacientes existentes', async () => {

  const mock = createFirestoreMock();

  const result = await preview(
    mock,
    existingPatientInput()
  );

  assert.equal(result.clientId, BASE_INPUT.clientId);
  assert.equal(result.summary.available, 1);

  assert.equal(mock.list('clients').length, 1);

  assertReadOnly(mock);
});

test('Rechaza un paciente existente inactivo', async () => {

  const mock = createFirestoreMock({
    client: {
      status: 'inactive',
    },
  });

  await assert.rejects(
    () => preview(mock, existingPatientInput()),
    PRECONDITION
  );

  assertReadOnly(mock);
});

test('Impide al desarrollador acceder a pacientes reales', async () => {

  const mock = createFirestoreMock({
    uid: DEVELOPER_UID,
    client: {
      isTest: false,
    },
  });

  await assert.rejects(
    () => preview(mock, existingPatientInput()),
    DENIED
  );

  assertReadOnly(mock);
});

test('Permite al desarrollador acceder a pacientes de prueba', async () => {

  const mock = createFirestoreMock({
    uid: DEVELOPER_UID,
    client: {
      isTest: true,
    },
  });

  const result = await preview(
    mock,
    existingPatientInput()
  );

  assert.equal(result.clientId, BASE_INPUT.clientId);

  assertReadOnly(mock);
});
