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
  deleteAppointment,
} = require('../lib/appointments/appointmentDelete.js');

const {
  serializeSessionPackageMovement,
} = require('../lib/sessionPackages/sessionPackageSerializer.js');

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

const APPOINTMENT_PATH =
  `${CENTER_PATH}/appointments/${APPOINTMENT_ID}`;

const LOCK_PATH =
  `${CENTER_PATH}/scheduleLocks/availability`;

const DATE_1 = Timestamp.fromDate(
  new Date('2026-09-01T10:00:00Z')
);

const DATE_2 = Timestamp.fromDate(
  new Date('2026-10-01T10:00:00Z')
);

const NOW = new Date('2026-12-08T10:00:00Z');

// ==================================================
// HELPERS
// ==================================================

function freezeClock(t, now = NOW) {

  t.mock.timers.enable({
    apis: ['Date'],
    now,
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

    purchasedAt: DATE_1,
    createdAt: DATE_1,
    createdBy: OWNER_UID,

    updatedAt: DATE_1,
    updatedBy: OWNER_UID,

    ...overrides,
  };
}

function createMock(options = {}) {

  const {
    packages = {
      'package-001': createPackage(),
    },

    appointment = {},
    appointments = {},
    ...rest

  } = options;

  return createFirestoreMock({
    ...rest,

    collections: {

      appointments: {
        [APPOINTMENT_ID]:
          createFullAppointment(appointment),

        ...appointments,
      },

      sessionPackages: packages,
    },
  });
}

function getAppointmentVersion(
  mock,
  appointmentId = APPOINTMENT_ID
) {

  const appointment = mock.get(
    `${CENTER_PATH}/appointments/${appointmentId}`
  );

  const timestamp = appointment.updatedAt;

  return (
    String(timestamp.seconds) +
    ':' +
    String(timestamp.nanoseconds).padStart(9, '0')
  );
}

function changeStatus(
  mock,
  status = 'completed',
  consume = true,
  appointmentId = APPOINTMENT_ID,
  expectedVersion = getAppointmentVersion(
    mock,
    appointmentId
  )
) {

  return mock.runOperation(
    setAppointmentStatus,

    validateAppointmentStatusInput({
      appointmentId,
      status,
      consumeSessionPackage: consume,
      expectedVersion,
    })
  );
}

function getPackage(mock, id = 'package-001') {

  return mock.get(
    `${CENTER_PATH}/sessionPackages/${id}`
  );
}

function getAppointment(mock) {
  return mock.get(APPOINTMENT_PATH);
}

function getMovements(mock) {
  return mock.list('sessionPackageMovements');
}

function assertNoWrites(mock) {

  assert.equal(
    mock.transactions.at(-1).writes.length,
    0
  );
}

// ==================================================
// VALIDACIÓN DE PETICIONES
// ==================================================

for (const status of [
  'pending',
  'confirmed',
  'in_progress',
]) {

  test(`No permite consumir en estado ${status}`, () => {

    assert.throws(
      () => validateAppointmentStatusInput({
        appointmentId: APPOINTMENT_ID,
        status,
        consumeSessionPackage: true,
        expectedVersion: '1795600800:000000000',
      }),
      INVALID
    );
  });
}

for (const value of [
  null,
  1,
  0,
  'true',
  'false',
  {},
  [],
  undefined,
]) {

  test(`Rechaza consumo inválido: ${String(value)}`, () => {

    assert.throws(
      () => validateAppointmentStatusInput({
        appointmentId: APPOINTMENT_ID,
        status: 'completed',
        consumeSessionPackage: value,
      }),
      INVALID
    );
  });
}

// ==================================================
// CONSUMO SEGÚN ESTADO
// ==================================================

for (const status of [
  'completed',
  'cancelled',
  'no_show',
]) {

  test(`Permite consumir una sesión en ${status}`, async (t) => {

    freezeClock(t);

    const mock = createMock();

    await changeStatus(mock, status);

    const item = getPackage(mock);
    const appointment = getAppointment(mock);
    const movements = getMovements(mock);

    assert.equal(item.usedSessions, 1);
    assert.equal(item.remainingSessions, 9);
    assert.equal(item.status, 'active');

    assert.equal(appointment.status, status);
    assert.equal(movements.length, 1);

    assert.equal(
      appointment.sessionPackageUsage.packageId,
      'package-001'
    );

    assert.equal(
      appointment.sessionPackageUsage.movementId,
      movements[0].id
    );

    assert.ok(
      appointment.sessionPackageUsage.consumedAt
        instanceof Timestamp
    );

    assert.equal(
      appointment.sessionPackageUsage.consumedBy,
      OWNER_UID
    );

    const movement = serializeSessionPackageMovement({
      id: movements[0].id,
      exists: true,
      data: () => movements[0].data,
    });

    assert.equal(movement.type, 'consume');
    assert.equal(movement.sessions, 1);
    assert.equal(movement.previousBalance, 10);
    assert.equal(movement.newBalance, 9);
    assert.equal(movement.clientId, CLIENT_ID);
    assert.equal(movement.appointmentId, APPOINTMENT_ID);

    assert.equal(
      mock.get(LOCK_PATH).revision,
      1
    );
  });

  test(`Permite ${status} sin consumir`, async (t) => {

    freezeClock(t);

    const mock = createMock();

    await changeStatus(mock, status, false);

    assert.equal(
      getAppointment(mock).status,
      status
    );

    assert.equal(
      getPackage(mock).remainingSessions,
      10
    );

    assert.equal(getMovements(mock).length, 0);

    assert.equal(
      getAppointment(mock).sessionPackageUsage,
      undefined
    );
  });
}

// ==================================================
// FIFO
// ==================================================

test('Consume primero el bono más antiguo', async (t) => {

  freezeClock(t);

  const mock = createMock({
    packages: {

      'package-new': createPackage({
        purchasedAt: DATE_2,
        createdAt: DATE_2,
        updatedAt: DATE_2,
      }),

      'package-old': createPackage(),
    },
  });

  await changeStatus(mock);

  assert.equal(
    getPackage(mock, 'package-old').remainingSessions,
    9
  );

  assert.equal(
    getPackage(mock, 'package-new').remainingSessions,
    10
  );
});

test('Agota el primer bono y continúa con el siguiente', async (t) => {

  freezeClock(t);

  const mock = createMock({

    packages: {

      'package-old': createPackage({
        usedSessions: 9,
        remainingSessions: 1,
      }),

      'package-new': createPackage({
        purchasedAt: DATE_2,
        createdAt: DATE_2,
        updatedAt: DATE_2,
      }),
    },

    appointments: {

      'appointment-second': createFullAppointment({
        startTime: '11:00',
        endTime: '12:00',
      }),
    },
  });

  await changeStatus(mock);

  assert.equal(
    getPackage(mock, 'package-old').status,
    'exhausted'
  );

  assert.equal(
    getPackage(mock, 'package-old').remainingSessions,
    0
  );

  await changeStatus(
    mock,
    'completed',
    true,
    'appointment-second'
  );

  assert.equal(
    getPackage(mock, 'package-new').remainingSessions,
    9
  );

  assert.equal(getMovements(mock).length, 2);
});

test('Ignora bonos agotados y cancelados', async (t) => {

  freezeClock(t);

  const mock = createMock({
    packages: {

      'package-exhausted': createPackage({
        status: 'exhausted',
        usedSessions: 10,
        remainingSessions: 0,
      }),

      'package-cancelled': createPackage({
        status: 'cancelled',
      }),

      'package-active': createPackage({
        purchasedAt: DATE_2,
        createdAt: DATE_2,
        updatedAt: DATE_2,
      }),
    },
  });

  await changeStatus(mock);

  assert.equal(
    getPackage(mock, 'package-active').remainingSessions,
    9
  );

  assert.equal(
    getPackage(mock, 'package-cancelled').remainingSessions,
    10
  );

  assert.equal(
    getPackage(mock, 'package-exhausted').remainingSessions,
    0
  );
});

// ==================================================
// AUSENCIA DE SALDO Y ATOMICIDAD
// ==================================================

test('Sin bonos no modifica la cita', async (t) => {

  freezeClock(t);

  const mock = createMock({
    packages: {},
  });

  await assert.rejects(
    changeStatus(mock),
    PRECONDITION
  );

  assert.equal(
    getAppointment(mock).status,
    'confirmed'
  );

  assert.equal(getMovements(mock).length, 0);

  assertNoWrites(mock);
});

test('Sin bonos permite finalizar sin consumo', async (t) => {

  freezeClock(t);

  const mock = createMock({
    packages: {},
  });

  await changeStatus(mock, 'completed', false);

  assert.equal(
    getAppointment(mock).status,
    'completed'
  );

  assert.equal(getMovements(mock).length, 0);
});

test('No consume bonos de otros pacientes', async (t) => {

  freezeClock(t);

  const mock = createMock({
    packages: {

      'package-other': createPackage({
        clientId: 'other-patient',
      }),
    },
  });

  await assert.rejects(
    changeStatus(mock),
    PRECONDITION
  );

  assert.equal(
    getPackage(mock, 'package-other').remainingSessions,
    10
  );

  assertNoWrites(mock);
});

test('Rechaza saldos almacenados inconsistentes', async (t) => {

  freezeClock(t);

  const mock = createMock({
    packages: {

      'package-001': createPackage({
        remainingSessions: 99,
      }),
    },
  });

  await assert.rejects(
    changeStatus(mock),
    PRECONDITION
  );

  assert.equal(
    getAppointment(mock).status,
    'confirmed'
  );

  assertNoWrites(mock);
});

// ==================================================
// IDEMPOTENCIA
// ==================================================

test('Repetir consumo no descuenta otra sesión', async (t) => {

  freezeClock(t);

  const mock = createMock();

  const first = await changeStatus(mock);
  const second = await changeStatus(mock);

  assert.deepEqual(first, second);

  assert.equal(
    getPackage(mock).remainingSessions,
    9
  );

  assert.equal(getMovements(mock).length, 1);

  assertNoWrites(mock);
});

test('No permite añadir consumo repitiendo estado final', async (t) => {

  freezeClock(t);

  const mock = createMock();

  await changeStatus(mock, 'completed', false);

  await assert.rejects(
    changeStatus(mock, 'completed', true),
    PRECONDITION
  );

  assert.equal(
    getPackage(mock).remainingSessions,
    10
  );

  assertNoWrites(mock);
});

test('No permite cambiar decisión de consumo mediante reintento', async (t) => {

  freezeClock(t);

  const mock = createMock();

  await changeStatus(mock);

  await assert.rejects(
    changeStatus(mock, 'completed', false),
    PRECONDITION
  );

  assert.equal(
    getPackage(mock).remainingSessions,
    9
  );

  assert.equal(getMovements(mock).length, 1);

  assertNoWrites(mock);
});

// ==================================================
// PERMISOS
// ==================================================

test('Developer puede consumir para paciente de prueba', async (t) => {

  freezeClock(t);

  const mock = createMock({
    uid: DEVELOPER_UID,
  });

  await changeStatus(mock);

  assert.equal(
    getPackage(mock).remainingSessions,
    9
  );

  assert.equal(
    getAppointment(mock).sessionPackageUsage.consumedBy,
    DEVELOPER_UID
  );
});

test('Developer no puede consumir para paciente real', async (t) => {

  freezeClock(t);

  const mock = createMock({
    uid: DEVELOPER_UID,

    client: {
      isTest: false,
    },

    packages: {

      'package-001': createPackage({
        isTest: false,
      }),
    },
  });

  await assert.rejects(
    changeStatus(mock),
    DENIED
  );

  assert.equal(
    getPackage(mock).remainingSessions,
    10
  );

  assertNoWrites(mock);
});

test('Permite consumir con venta de bonos desactivada', async (t) => {

  freezeClock(t);

  const mock = createMock({
    center: {

      sessionPackageSettings: {
        enabled: false,
        sessionsPerPackage: 10,
        priceCents: 35000,
        currency: 'EUR',
      },
    },
  });

  await changeStatus(mock);

  assert.equal(
    getPackage(mock).remainingSessions,
    9
  );
});

// ==================================================
// CONTROL TEMPORAL
// ==================================================

test('No permite consumir finalizando una cita futura', async (t) => {

  freezeClock(
    t,
    new Date('2026-12-01T07:00:00Z')
  );

  const mock = createMock();

  await assert.rejects(
    changeStatus(mock),
    PRECONDITION
  );

  assert.equal(
    getPackage(mock).remainingSessions,
    10
  );

  assertNoWrites(mock);
});

// ==================================================
// PROTEGER ELIMINACIÓN
// ==================================================

test('No permite eliminar una cita cancelada con consumo', async (t) => {

  freezeClock(t);

  const mock = createMock();

  await changeStatus(mock, 'cancelled', true);

  await assert.rejects(
    mock.runOperation(
      deleteAppointment,
      {
        appointmentId: APPOINTMENT_ID,
      }
    ),
    PRECONDITION
  );

  assert.equal(
    getAppointment(mock).deleted,
    false
  );

  assert.equal(
    getPackage(mock).remainingSessions,
    9
  );

  assert.equal(getMovements(mock).length, 1);

  assertNoWrites(mock);
});

test('Permite eliminar cita cancelada sin consumo', async (t) => {

  freezeClock(t);

  const mock = createMock();

  await changeStatus(mock, 'cancelled', false);

  await mock.runOperation(
    deleteAppointment,
    {
      appointmentId: APPOINTMENT_ID,
    }
  );

  assert.equal(
    getAppointment(mock).deleted,
    true
  );

  assert.equal(
    getPackage(mock).remainingSessions,
    10
  );
});

// ==================================================
// CONSERVAR DATOS ECONÓMICOS
// ==================================================

test('Consumir conserva precio y condiciones originales', async (t) => {

  freezeClock(t);

  const mock = createMock();

  const before = {
    ...getPackage(mock),
  };

  const appointmentBefore = {
    ...getAppointment(mock),
  };

  await changeStatus(mock);

  const after = getPackage(mock);

  for (const field of [
    'priceCents',
    'currency',
    'totalSessions',
    'purchasedAt',
    'createdAt',
    'createdBy',
    'clientId',
    'isTest',
  ]) {

    assert.deepEqual(
      after[field],
      before[field]
    );
  }

  assert.equal(
    getAppointment(mock).priceCents,
    appointmentBefore.priceCents
  );

  assert.equal(
    getMovements(mock).length,
    1
  );

  assert.equal(
    mock.list('sessionPackages').length,
    1
  );

  assert.equal(
    mock.list('sessionPackageOperations').length,
    0
  );
});


// ==================================================
// CONCURRENCIA DEL CONSUMO DE BONOS
// ==================================================

test('Rechaza consumo sin versión de cita', () => {

  assert.throws(
    () => validateAppointmentStatusInput({
      appointmentId: APPOINTMENT_ID,
      status: 'completed',
      consumeSessionPackage: true,
    }),
    INVALID
  );
});

for (const version of [
  null,
  undefined,
  123,
  '',
  'version-invalida',
  '1795600800',
  '1795600800:123',
  '1795600800:1234567890',
]) {

  test(`Rechaza versión inválida: ${String(version)}`, () => {

    assert.throws(
      () => validateAppointmentStatusInput({
        appointmentId: APPOINTMENT_ID,
        status: 'completed',
        consumeSessionPackage: true,
        expectedVersion: version,
      }),
      INVALID
    );
  });
}

test('Acepta consumo con versión válida', () => {

  const input = {
    appointmentId: APPOINTMENT_ID,
    status: 'completed',
    consumeSessionPackage: true,
    expectedVersion: '1795600800:000000000',
  };

  assert.deepEqual(
    validateAppointmentStatusInput(input),
    input
  );
});

test('Permite llamadas antiguas sin versión ni consumo', () => {

  const input = {
    appointmentId: APPOINTMENT_ID,
    status: 'completed',
  };

  assert.deepEqual(
    validateAppointmentStatusInput(input),
    input
  );
});

test('Permite no consumir sin enviar versión', () => {

  const input = {
    appointmentId: APPOINTMENT_ID,
    status: 'completed',
    consumeSessionPackage: false,
  };

  assert.deepEqual(
    validateAppointmentStatusInput(input),
    input
  );
});

test('Consume con la versión actual de la cita', async (t) => {

  freezeClock(t);

  const mock = createMock();

  await changeStatus(mock);

  assert.equal(
    getPackage(mock).remainingSessions,
    9
  );

  assert.equal(
    getAppointment(mock).status,
    'completed'
  );

  assert.equal(
    getMovements(mock).length,
    1
  );
});

for (const consume of [true, false]) {

  test(
    `Rechaza versión antigua con consumo=${consume}`,
    async (t) => {

      freezeClock(t);

      const mock = createMock();

      const originalAppointment =
        getAppointment(mock);

      const originalPackage =
        getPackage(mock);

      await assert.rejects(
        () => changeStatus(
          mock,
          'completed',
          consume,
          APPOINTMENT_ID,
          '1:000000000'
        ),
        { code: 'aborted' }
      );

      assertNoWrites(mock);

      assert.deepEqual(
        getAppointment(mock),
        originalAppointment
      );

      assert.deepEqual(
        getPackage(mock),
        originalPackage
      );

      assert.equal(
        getMovements(mock).length,
        0
      );
    }
  );
}

test('Detecta cambios de versión con precisión de nanosegundos', async (t) => {

  freezeClock(t);

  const mock = createMock();

  const timestamp =
    getAppointment(mock).updatedAt;

  const differentNanoseconds =
    (timestamp.nanoseconds + 1) % 1000000000;

  const staleVersion =
    String(timestamp.seconds) +
    ':' +
    String(differentNanoseconds).padStart(9, '0');

  await assert.rejects(
    () => changeStatus(
      mock,
      'completed',
      true,
      APPOINTMENT_ID,
      staleVersion
    ),
    { code: 'aborted' }
  );

  assertNoWrites(mock);

  assert.equal(
    getPackage(mock).remainingSessions,
    10
  );

  assert.equal(
    getMovements(mock).length,
    0
  );
});

test('Reintento con versión original no duplica consumo', async (t) => {

  freezeClock(t);

  const mock = createMock();

  const originalVersion =
    getAppointmentVersion(mock);

  await changeStatus(
    mock,
    'completed',
    true,
    APPOINTMENT_ID,
    originalVersion
  );

  await changeStatus(
    mock,
    'completed',
    true,
    APPOINTMENT_ID,
    originalVersion
  );

  assertNoWrites(mock);

  assert.equal(
    getPackage(mock).remainingSessions,
    9
  );

  assert.equal(
    getMovements(mock).length,
    1
  );
});

test('Reintento con decisión diferente no modifica el bono', async (t) => {

  freezeClock(t);

  const mock = createMock();

  const originalVersion =
    getAppointmentVersion(mock);

  await changeStatus(
    mock,
    'completed',
    true,
    APPOINTMENT_ID,
    originalVersion
  );

  await assert.rejects(
    () => changeStatus(
      mock,
      'completed',
      false,
      APPOINTMENT_ID,
      originalVersion
    ),
    PRECONDITION
  );

  assertNoWrites(mock);

  assert.equal(
    getPackage(mock).remainingSessions,
    9
  );

  assert.equal(
    getMovements(mock).length,
    1
  );
});


// ==================================================
// CAMBIO CONCURRENTE DE PACIENTE
// ==================================================

test('Cambiar el paciente impide consumir desde una cita antigua', async (t) => {

  freezeClock(t);

  const mock = createMock();

  const originalVersion =
    getAppointmentVersion(mock);

  const originalAppointment =
    getAppointment(mock);

  const newClientId = 'patient-other';

  const originalClient = mock.get(
    `${CENTER_PATH}/clients/${CLIENT_ID}`
  );

  mock.put(
    `${CENTER_PATH}/clients/${newClientId}`,
    {
      ...originalClient,
    }
  );

  mock.put(
    `${CENTER_PATH}/sessionPackages/package-other`,
    createPackage({
      clientId: newClientId,
    })
  );

  mock.put(
    APPOINTMENT_PATH,
    {
      ...originalAppointment,
      clientId: newClientId,
      updatedAt: Timestamp.fromDate(NOW),
    }
  );

  await assert.rejects(
    () => changeStatus(
      mock,
      'completed',
      true,
      APPOINTMENT_ID,
      originalVersion
    ),
    { code: 'aborted' }
  );

  assertNoWrites(mock);

  assert.equal(
    getPackage(mock).remainingSessions,
    10
  );

  assert.equal(
    getPackage(mock, 'package-other').remainingSessions,
    10
  );

  assert.equal(
    getMovements(mock).length,
    0
  );

  assert.equal(
    getAppointment(mock).status,
    originalAppointment.status
  );

  assert.equal(
    getAppointment(mock).clientId,
    newClientId
  );
});
