const test = require('node:test');
const assert = require('node:assert/strict');

const {
  Timestamp,
} = require('firebase-admin/firestore');

const {
  setAppointmentStatus,
  validateAppointmentStatusInput,
} = require('../lib/appointments/appointmentStatus.js');

const {
  refundAppointmentSessionPackage,
} = require('../lib/appointments/appointmentSessionPackageRefund.js');

const {
  validateRefundAppointmentSessionPackageInput,
} = require('../lib/sessionPackages/sessionPackageValidation.js');

const {
  serializeFullCenterAppointment,
} = require('../lib/appointments/appointmentDetailsSerializer.js');

const {
  CENTER_PATH,
  OWNER_UID,
  DEVELOPER_UID,
  BASE_INPUT,
  INVALID,
  PRECONDITION,
  DENIED,
  createFullAppointment,
  createFirestoreMock,
} = require('./helpers/appointmentFirestoreMock.cjs');

// ==================================================
// CONSTANTES
// ==================================================

const CLIENT_ID = BASE_INPUT.clientId;
const APPOINTMENT_ID = 'appointment-test';
const PACKAGE_ID = 'package-001';

const APPOINTMENT_PATH =
  `${CENTER_PATH}/appointments/${APPOINTMENT_ID}`;

const PACKAGE_PATH =
  `${CENTER_PATH}/sessionPackages/${PACKAGE_ID}`;

const LOCK_PATH =
  `${CENTER_PATH}/scheduleLocks/availability`;

const PURCHASE_DATE = Timestamp.fromDate(
  new Date('2026-09-01T10:00:00Z')
);

const NOW = new Date('2026-12-08T10:00:00Z');

const REASON = 'Descuento realizado por error';

// ==================================================
// HELPERS
// ==================================================

function freezeClock(t) {

  t.mock.timers.enable({
    apis: ['Date'],
    now: NOW,
  });
}

function createPackage(overrides = {}) {

  return {
    clientId: CLIENT_ID,
    isTest: true,

    totalSessions: 10,
    usedSessions: 0,
    remainingSessions: 10,

    priceCents: 35000,
    currency: 'EUR',

    status: 'active',

    purchasedAt: PURCHASE_DATE,
    createdAt: PURCHASE_DATE,
    createdBy: OWNER_UID,

    updatedAt: PURCHASE_DATE,
    updatedBy: OWNER_UID,

    ...overrides,
  };
}

function createMock(options = {}) {

  const {
    packages = {
      [PACKAGE_ID]: createPackage(),
    },

    appointment = {},
    ...rest

  } = options;

  return createFirestoreMock({
    ...rest,

    collections: {

      appointments: {
        [APPOINTMENT_ID]:
          createFullAppointment(appointment),
      },

      sessionPackages: packages,
    },
  });
}

function getAppointment(mock) {
  return mock.get(APPOINTMENT_PATH);
}

function getPackage(mock) {
  return mock.get(PACKAGE_PATH);
}

function getMovements(mock) {
  return mock.list('sessionPackageMovements');
}

function getVersion(mock) {

  const timestamp =
    getAppointment(mock).updatedAt;

  return (
    String(timestamp.seconds) +
    ':' +
    String(timestamp.nanoseconds).padStart(9, '0')
  );
}

function consume(mock, status = 'completed') {

  return mock.runOperation(
    setAppointmentStatus,

    validateAppointmentStatusInput({
      appointmentId: APPOINTMENT_ID,
      status,
      consumeSessionPackage: true,
      expectedVersion: getVersion(mock),
    })
  );
}

function createRefundInput(mock, overrides = {}) {

  return {
    appointmentId: APPOINTMENT_ID,

    expectedVersion: getVersion(mock),

    expectedMovementId:
      getAppointment(mock)
        .sessionPackageUsage?.movementId ??
      'missing-movement',

    reason: REASON,

    ...overrides,
  };
}

function refund(mock, input = createRefundInput(mock)) {

  return mock.runOperation(
    refundAppointmentSessionPackage,

    validateRefundAppointmentSessionPackageInput(
      input
    )
  );
}

function assertNoWrites(mock) {

  assert.equal(
    mock.transactions.at(-1).writes.length,
    0
  );
}

function serializeAppointment(mock) {

  return serializeFullCenterAppointment({
    id: APPOINTMENT_ID,
    exists: true,
    data: () => getAppointment(mock),
  });
}

// ==================================================
// VALIDACION DE PETICIONES
// ==================================================

const validInput = {
  appointmentId: APPOINTMENT_ID,
  expectedVersion: '1760000000:000000000',
  expectedMovementId: 'movement-001',
  reason: REASON,
};

test('Acepta una petición válida de devolución', () => {

  assert.deepEqual(
    validateRefundAppointmentSessionPackageInput(
      validInput
    ),
    validInput
  );
});

test('Normaliza espacios del motivo', () => {

  const result =
    validateRefundAppointmentSessionPackageInput({
      ...validInput,
      reason: `  ${REASON}  `,
    });

  assert.equal(result.reason, REASON);
});

for (const field of Object.keys(validInput)) {

  test(`Rechaza devolución sin ${field}`, () => {

    const input = { ...validInput };

    delete input[field];

    assert.throws(
      () =>
        validateRefundAppointmentSessionPackageInput(
          input
        ),
      INVALID
    );
  });
}

for (const reason of [
  '',
  '   ',
  null,
  123,
  'a'.repeat(301),
]) {

  test(`Rechaza motivo inválido: ${String(reason).slice(0, 20)}`, () => {

    assert.throws(
      () =>
        validateRefundAppointmentSessionPackageInput({
          ...validInput,
          reason,
        }),
      INVALID
    );
  });
}

for (const field of [
  'clientId',
  'packageId',
  'refundedBy',
  'remainingSessions',
]) {

  test(`Rechaza campo adicional ${field}`, () => {

    assert.throws(
      () =>
        validateRefundAppointmentSessionPackageInput({
          ...validInput,
          [field]: 'manipulado',
        }),
      INVALID
    );
  });
}

// ==================================================
// CICLO COMPLETO DE CONSUMO Y DEVOLUCION
// ==================================================

for (const status of [
  'completed',
  'cancelled',
  'no_show',
]) {

  test(`Devuelve una sesión consumida en ${status}`, async (t) => {

    freezeClock(t);

    const mock = createMock();

    await consume(mock, status);

    const originalUsage = {
      ...getAppointment(mock).sessionPackageUsage,
    };

    const originalMovement =
      getMovements(mock)[0];

    const originalPrice =
      getAppointment(mock).priceCents;

    const originalLock =
      mock.get(LOCK_PATH).revision;

    assert.equal(
      getPackage(mock).remainingSessions,
      9
    );

    const result = await refund(mock);

    assert.equal(result.success, true);
    assert.equal(result.alreadyRefunded, false);

    assert.equal(
      result.originalMovementId,
      originalUsage.movementId
    );

    const item = getPackage(mock);
    const appointment = getAppointment(mock);

    assert.equal(item.usedSessions, 0);
    assert.equal(item.remainingSessions, 10);
    assert.equal(item.status, 'active');
    assert.equal(item.priceCents, 35000);

    assert.equal(appointment.status, status);
    assert.equal(appointment.priceCents, originalPrice);

    const usage = appointment.sessionPackageUsage;

    assert.equal(
      usage.movementId,
      originalUsage.movementId
    );

    assert.equal(
      usage.packageId,
      originalUsage.packageId
    );

    assert.deepEqual(
      usage.consumedAt,
      originalUsage.consumedAt
    );

    assert.equal(
      usage.consumedBy,
      originalUsage.consumedBy
    );

    assert.equal(
      usage.refund.movementId,
      result.refundMovementId
    );

    assert.equal(
      usage.refund.refundedBy,
      OWNER_UID
    );

    assert.equal(
      usage.refund.reason,
      REASON
    );

    assert.ok(
      usage.refund.refundedAt instanceof Timestamp
    );

    const movements = getMovements(mock);

    assert.equal(movements.length, 2);

    const storedOriginal = movements.find(
      (movement) =>
        movement.id === originalMovement.id
    );

    assert.deepEqual(
      storedOriginal.data,
      originalMovement.data
    );

    const refundMovement = movements.find(
      (movement) =>
        movement.id === result.refundMovementId
    );

    assert.equal(
      refundMovement.data.type,
      'refund'
    );

    assert.equal(
      refundMovement.data.reversedMovementId,
      originalUsage.movementId
    );

    assert.equal(refundMovement.data.sessions, 1);
    assert.equal(refundMovement.data.previousBalance, 9);
    assert.equal(refundMovement.data.newBalance, 10);

    assert.equal(
      refundMovement.data.packageId,
      PACKAGE_ID
    );

    assert.equal(
      refundMovement.data.clientId,
      CLIENT_ID
    );

    assert.equal(
      refundMovement.data.appointmentId,
      APPOINTMENT_ID
    );

    assert.equal(
      refundMovement.data.reason,
      REASON
    );

    assert.equal(
      mock.get(LOCK_PATH).revision,
      originalLock + 1
    );

    const synchronization = mock.get(
      `${CENTER_PATH}/synchronization/availability`
    );

    assert.ok(synchronization);

    assert.equal(
      synchronization.revision,
      originalLock + 1
    );

    assert.deepEqual(
      Object.keys(synchronization).sort(),
      ['revision', 'updatedAt']
    );

    const serialized = serializeAppointment(mock);

    assert.equal(
      serialized.sessionPackageUsage.refund.movementId,
      result.refundMovementId
    );

    assert.equal(
      serialized.sessionPackageUsage.refund.reason,
      REASON
    );
  });
}

// ==================================================
// BONOS AGOTADOS
// ==================================================

test('Reactiva un bono agotado al devolver una sesión', async (t) => {

  freezeClock(t);

  const mock = createMock({

    packages: {
      [PACKAGE_ID]: createPackage({
        totalSessions: 1,
        usedSessions: 0,
        remainingSessions: 1,
      }),
    },
  });

  await consume(mock);

  assert.equal(getPackage(mock).status, 'exhausted');
  assert.equal(getPackage(mock).remainingSessions, 0);

  await refund(mock);

  assert.equal(getPackage(mock).status, 'active');
  assert.equal(getPackage(mock).remainingSessions, 1);
  assert.equal(getPackage(mock).usedSessions, 0);
});

// ==================================================
// IDEMPOTENCIA
// ==================================================

test('Reintentar una devolución no devuelve otra sesión', async (t) => {

  freezeClock(t);

  const mock = createMock();

  await consume(mock);

  const input = createRefundInput(mock);

  const first = await refund(mock, input);

  const revisionAfterRefund =
    mock.get(LOCK_PATH).revision;

  const synchronizationAfterRefund = mock.get(
    `${CENTER_PATH}/synchronization/availability`
  );

  const second = await refund(mock, input);

  assert.equal(
    mock.get(LOCK_PATH).revision,
    revisionAfterRefund
  );

  assert.deepEqual(
    mock.get(
      `${CENTER_PATH}/synchronization/availability`
    ),
    synchronizationAfterRefund
  );

  assert.equal(first.alreadyRefunded, false);
  assert.equal(second.alreadyRefunded, true);

  assert.equal(
    second.refundMovementId,
    first.refundMovementId
  );

  assert.equal(getPackage(mock).remainingSessions, 10);
  assert.equal(getMovements(mock).length, 2);

  assertNoWrites(mock);
});

test('Rechaza repetir devolución con otro motivo', async (t) => {

  freezeClock(t);

  const mock = createMock();

  await consume(mock);

  const input = createRefundInput(mock);

  await refund(mock, input);

  await assert.rejects(
    () => refund(mock, {
      ...input,
      reason: 'Otro motivo',
    }),
    PRECONDITION
  );

  assert.equal(getPackage(mock).remainingSessions, 10);
  assert.equal(getMovements(mock).length, 2);

  assertNoWrites(mock);
});

// ==================================================
// CONTROL DE VERSION
// ==================================================

test('Rechaza una versión desactualizada de la cita', async (t) => {

  freezeClock(t);

  const mock = createMock();

  await consume(mock);

  await assert.rejects(
    () => refund(mock, createRefundInput(mock, {
      expectedVersion: '1000:000000000',
    })),
    { code: 'aborted' }
  );

  assert.equal(getPackage(mock).remainingSessions, 9);
  assert.equal(getMovements(mock).length, 1);

  assertNoWrites(mock);
});

test('Rechaza un movimiento original incorrecto', async (t) => {

  freezeClock(t);

  const mock = createMock();

  await consume(mock);

  await assert.rejects(
    () => refund(mock, createRefundInput(mock, {
      expectedMovementId: 'incorrect-movement',
    })),
    { code: 'aborted' }
  );

  assert.equal(getPackage(mock).remainingSessions, 9);
  assert.equal(getMovements(mock).length, 1);

  assertNoWrites(mock);
});

// ==================================================
// SEGURIDAD E INTEGRIDAD
// ==================================================

test('Rechaza devolución de una cita sin consumo', async (t) => {

  freezeClock(t);

  const mock = createMock({
    appointment: {
      status: 'completed',
    },
  });

  await assert.rejects(
    () => refund(mock),
    PRECONDITION
  );

  assert.equal(getPackage(mock).remainingSessions, 10);
  assert.equal(getMovements(mock).length, 0);

  assertNoWrites(mock);
});

test('Rechaza devolución de una cita eliminada', async (t) => {

  freezeClock(t);

  const mock = createMock();

  await consume(mock, 'cancelled');

  mock.put(APPOINTMENT_PATH, {
    ...getAppointment(mock),

    deleted: true,
    deletedAt: Timestamp.now(),
    deletedBy: OWNER_UID,
  });

  await assert.rejects(
    () => refund(mock),
    PRECONDITION
  );

  assert.equal(getPackage(mock).remainingSessions, 9);

  assertNoWrites(mock);
});

test('Rechaza devolución de un bono cancelado', async (t) => {

  freezeClock(t);

  const mock = createMock();

  await consume(mock);

  mock.put(PACKAGE_PATH, {
    ...getPackage(mock),
    status: 'cancelled',
  });

  await assert.rejects(
    () => refund(mock),
    PRECONDITION
  );

  assert.equal(getPackage(mock).remainingSessions, 9);

  assertNoWrites(mock);
});

test('Developer puede devolver sesiones de pacientes de prueba', async (t) => {

  freezeClock(t);

  const mock = createMock({
    uid: DEVELOPER_UID,
  });

  await consume(mock);

  await refund(mock);

  assert.equal(getPackage(mock).remainingSessions, 10);

  assert.equal(
    getAppointment(mock)
      .sessionPackageUsage.refund.refundedBy,
    DEVELOPER_UID
  );
});

test('Developer no puede devolver sesiones de pacientes reales', async (t) => {

  freezeClock(t);

  const mock = createMock({
    uid: DEVELOPER_UID,
  });

  await consume(mock);

  const clientPath =
    `${CENTER_PATH}/clients/${CLIENT_ID}`;

  mock.put(clientPath, {
    ...mock.get(clientPath),
    isTest: false,
  });

  await assert.rejects(
    () => refund(mock),
    DENIED
  );

  assert.equal(getPackage(mock).remainingSessions, 9);
  assert.equal(getMovements(mock).length, 1);

  assertNoWrites(mock);
});

test('Conserva las vinculaciones clínicas de la cita', async (t) => {

  freezeClock(t);

  const mock = createMock();

  await consume(mock);

  mock.put(APPOINTMENT_PATH, {
    ...getAppointment(mock),

    clinicalEpisodeId: 'episode-001',
    clinicalSessionId: 'session-001',
  });

  await refund(mock);

  assert.equal(
    getAppointment(mock).clinicalEpisodeId,
    'episode-001'
  );

  assert.equal(
    getAppointment(mock).clinicalSessionId,
    'session-001'
  );
});
