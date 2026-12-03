const test = require('node:test');
const assert = require('node:assert/strict');

const {
  Timestamp,
} = require('firebase-admin/firestore');

const {
  getPatientSessionPackageMovements,
} = require('../lib/sessionPackages/sessionPackageMovementQuery.js');

const {
  validateGetSessionPackageMovementsInput,
} = require('../lib/sessionPackages/sessionPackageValidation.js');

const {
  CENTER_PATH,
  OWNER_UID,
  DEVELOPER_UID,
  BASE_INPUT,
  INVALID,
  DENIED,
  PRECONDITION,
  createFirestoreMock,
} = require('./helpers/appointmentFirestoreMock.cjs');

// ==================================================
// CONSTANTES
// ==================================================

const CLIENT_ID = BASE_INPUT.clientId;

const OTHER_CLIENT_ID = 'patient-other';

const DATE_1 = Timestamp.fromDate(
  new Date('2026-09-01T10:00:00Z')
);

const DATE_2 = Timestamp.fromDate(
  new Date('2026-10-01T10:00:00Z')
);

const DATE_3 = Timestamp.fromDate(
  new Date('2026-11-01T10:00:00Z')
);

// ==================================================
// HELPERS
// ==================================================

function createMovement(overrides = {}) {

  return {
    packageId: 'package-001',
    clientId: CLIENT_ID,
    appointmentId: 'appointment-001',

    type: 'consume',
    sessions: 1,

    previousBalance: 10,
    newBalance: 9,

    reason: 'Sesión realizada',

    reversedMovementId: null,

    createdAt: DATE_1,
    createdBy: OWNER_UID,

    ...overrides,
  };
}

function createMock(movements = {}, options = {}) {

  return createFirestoreMock({
    ...options,

    collections: {
      ...options.collections,

      sessionPackageMovements: movements,
    },
  });
}

function query(mock, overrides = {}) {

  return mock.runOperation(
    getPatientSessionPackageMovements,
    {
      clientId: CLIENT_ID,
      ...overrides,
    }
  );
}

function movementIds(result) {

  return result.movements.map(
    (movement) => movement.id
  );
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

test('Utiliza 20 movimientos por defecto', () => {

  const result =
    validateGetSessionPackageMovementsInput({
      clientId: CLIENT_ID,
    });

  assert.equal(result.pageSize, 20);
  assert.equal(result.cursor, undefined);
});

test('Acepta los límites válidos de paginación', () => {

  for (const pageSize of [1, 20, 50]) {

    const result =
      validateGetSessionPackageMovementsInput({
        clientId: CLIENT_ID,
        pageSize,
      });

    assert.equal(result.pageSize, pageSize);
  }
});

for (const pageSize of [
  0,
  -1,
  51,
  1.5,
  '20',
  null,
  true,
  NaN,
  Infinity,
]) {

  test(`Rechaza tamaño de página: ${String(pageSize)}`, () => {

    assert.throws(
      () => validateGetSessionPackageMovementsInput({
        clientId: CLIENT_ID,
        pageSize,
      }),
      INVALID
    );
  });
}

test('Rechaza peticiones sin paciente', () => {

  assert.throws(
    () => validateGetSessionPackageMovementsInput({
      pageSize: 20,
    }),
    INVALID
  );
});

test('Rechaza campos adicionales', () => {

  assert.throws(
    () => validateGetSessionPackageMovementsInput({
      clientId: CLIENT_ID,
      pageSize: 20,
      centerId: 'other-center',
    }),
    INVALID
  );
});

const VALID_CURSOR = {
  movementId: 'movement-001',
  seconds: DATE_1.seconds,
  nanoseconds: DATE_1.nanoseconds,
};

test('Acepta un cursor válido', () => {

  const result =
    validateGetSessionPackageMovementsInput({
      clientId: CLIENT_ID,
      cursor: VALID_CURSOR,
    });

  assert.deepEqual(
    result.cursor,
    VALID_CURSOR
  );
});

for (const [description, cursor] of [

  ['cursor nulo', null],

  ['cursor vacío', {}],

  ['identificador incorrecto', {
    ...VALID_CURSOR,
    movementId: '../movement',
  }],

  ['segundos no enteros', {
    ...VALID_CURSOR,
    seconds: 1.5,
  }],

  ['segundos fuera de rango', {
    ...VALID_CURSOR,
    seconds: 253402300800,
  }],

  ['nanosegundos negativos', {
    ...VALID_CURSOR,
    nanoseconds: -1,
  }],

  ['nanosegundos fuera de rango', {
    ...VALID_CURSOR,
    nanoseconds: 1000000000,
  }],

  ['nanosegundos decimales', {
    ...VALID_CURSOR,
    nanoseconds: 1.5,
  }],

  ['campos adicionales', {
    ...VALID_CURSOR,
    clientId: CLIENT_ID,
  }],

]) {

  test(`Rechaza ${description}`, () => {

    assert.throws(
      () => validateGetSessionPackageMovementsInput({
        clientId: CLIENT_ID,
        cursor,
      }),
      INVALID
    );
  });
}

// ==================================================
// CONSULTAS
// ==================================================

test('Devuelve historial vacío si no existen movimientos', async () => {

  const mock = createMock();

  const result = await query(mock);

  assert.deepEqual(result, {
    success: true,
    clientId: CLIENT_ID,
    movements: [],
    hasMore: false,
    nextCursor: null,
  });

  assertNoWrites(mock);
});

test('Ordena los movimientos del más reciente al más antiguo', async () => {

  const mock = createMock({
    'movement-001': createMovement({
      createdAt: DATE_1,
    }),

    'movement-003': createMovement({
      createdAt: DATE_3,
    }),

    'movement-002': createMovement({
      createdAt: DATE_2,
    }),
  });

  const result = await query(mock);

  assert.deepEqual(
    movementIds(result),
    [
      'movement-003',
      'movement-002',
      'movement-001',
    ]
  );

  assert.equal(result.hasMore, false);
  assert.equal(result.nextCursor, null);

  assertNoWrites(mock);
});

test('Ordena por identificador cuando coinciden las fechas', async () => {

  const mock = createMock({
    'movement-c': createMovement(),
    'movement-a': createMovement(),
    'movement-b': createMovement(),
  });

  const result = await query(mock);

  assert.deepEqual(
    movementIds(result),
    [
      'movement-a',
      'movement-b',
      'movement-c',
    ]
  );
});

test('No devuelve movimientos de otros pacientes', async () => {

  const mock = createMock({
    'movement-own': createMovement(),

    'movement-other': createMovement({
      clientId: OTHER_CLIENT_ID,
      createdAt: DATE_3,
    }),
  });

  const result = await query(mock);

  assert.deepEqual(
    movementIds(result),
    ['movement-own']
  );

  assertNoWrites(mock);
});

// ==================================================
// PAGINACIÓN
// ==================================================

test('Pagina sin duplicados ni movimientos omitidos', async () => {

  const mock = createMock({
    'movement-001': createMovement({
      createdAt: DATE_1,
    }),

    'movement-002': createMovement({
      createdAt: DATE_2,
    }),

    'movement-003': createMovement({
      createdAt: DATE_3,
    }),

    'movement-004': createMovement({
      createdAt: DATE_3,
    }),

    'movement-005': createMovement({
      createdAt: DATE_3,
    }),
  });

  const first = await query(mock, {
    pageSize: 2,
  });

  assert.deepEqual(
    movementIds(first),
    ['movement-003', 'movement-004']
  );

  assert.equal(first.hasMore, true);

  assert.deepEqual(first.nextCursor, {
    movementId: 'movement-004',
    seconds: DATE_3.seconds,
    nanoseconds: DATE_3.nanoseconds,
  });

  const second = await query(mock, {
    pageSize: 2,
    cursor: first.nextCursor,
  });

  assert.deepEqual(
    movementIds(second),
    ['movement-005', 'movement-002']
  );

  assert.equal(second.hasMore, true);

  const third = await query(mock, {
    pageSize: 2,
    cursor: second.nextCursor,
  });

  assert.deepEqual(
    movementIds(third),
    ['movement-001']
  );

  assert.equal(third.hasMore, false);
  assert.equal(third.nextCursor, null);

  const allIds = [
    ...movementIds(first),
    ...movementIds(second),
    ...movementIds(third),
  ];

  assert.equal(allIds.length, 5);
  assert.equal(new Set(allIds).size, 5);

  assertNoWrites(mock);
});

test('No anuncia más páginas cuando el límite es exacto', async () => {

  const mock = createMock({
    'movement-001': createMovement(),
    'movement-002': createMovement(),
  });

  const result = await query(mock, {
    pageSize: 2,
  });

  assert.equal(result.movements.length, 2);
  assert.equal(result.hasMore, false);
  assert.equal(result.nextCursor, null);
});

test('Conserva la precisión de nanosegundos al paginar', async () => {

  const firstTimestamp = new Timestamp(
    DATE_1.seconds,
    100
  );

  const secondTimestamp = new Timestamp(
    DATE_1.seconds,
    101
  );

  const thirdTimestamp = new Timestamp(
    DATE_1.seconds,
    102
  );

  const mock = createMock({
    'movement-a': createMovement({
      createdAt: firstTimestamp,
    }),

    'movement-b': createMovement({
      createdAt: secondTimestamp,
    }),

    'movement-c': createMovement({
      createdAt: thirdTimestamp,
    }),
  });

  const first = await query(mock, {
    pageSize: 1,
  });

  assert.deepEqual(
    movementIds(first),
    ['movement-c']
  );

  assert.equal(
    first.nextCursor.nanoseconds,
    102
  );

  const second = await query(mock, {
    pageSize: 1,
    cursor: first.nextCursor,
  });

  assert.deepEqual(
    movementIds(second),
    ['movement-b']
  );

  assert.equal(
    second.nextCursor.nanoseconds,
    101
  );

  const third = await query(mock, {
    pageSize: 1,
    cursor: second.nextCursor,
  });

  assert.deepEqual(
    movementIds(third),
    ['movement-a']
  );

  assert.equal(third.hasMore, false);
});

test('Devuelve una página vacía después del último movimiento', async () => {

  const mock = createMock({
    'movement-001': createMovement(),
  });

  const result = await query(mock, {
    cursor: VALID_CURSOR,
  });

  assert.deepEqual(result.movements, []);
  assert.equal(result.hasMore, false);
  assert.equal(result.nextCursor, null);
});

// ==================================================
// SEGURIDAD DEL CURSOR
// ==================================================

test('Rechaza un cursor inexistente', async () => {

  const mock = createMock();

  await assert.rejects(
    () => query(mock, {
      cursor: VALID_CURSOR,
    }),
    INVALID
  );

  assertNoWrites(mock);
});

test('Rechaza un cursor perteneciente a otro paciente', async () => {

  const mock = createMock({
    'movement-001': createMovement({
      clientId: OTHER_CLIENT_ID,
    }),
  });

  await assert.rejects(
    () => query(mock, {
      cursor: VALID_CURSOR,
    }),
    INVALID
  );

  assertNoWrites(mock);
});

test('Rechaza un cursor con timestamp manipulado', async () => {

  const mock = createMock({
    'movement-001': createMovement(),
  });

  await assert.rejects(
    () => query(mock, {
      cursor: {
        ...VALID_CURSOR,
        nanoseconds: 1,
      },
    }),
    INVALID
  );

  assertNoWrites(mock);
});

// ==================================================
// PERMISOS
// ==================================================

test('El propietario puede consultar el historial', async () => {

  const mock = createMock({
    'movement-001': createMovement(),
  });

  const result = await query(mock);

  assert.equal(result.movements.length, 1);
  assertNoWrites(mock);
});

test('El desarrollador puede consultar pacientes de prueba', async () => {

  const mock = createMock(
    {
      'movement-001': createMovement(),
    },
    {
      uid: DEVELOPER_UID,
      client: {
        isTest: true,
      },
    }
  );

  const result = await query(mock);

  assert.equal(result.movements.length, 1);
  assertNoWrites(mock);
});

test('El desarrollador no puede consultar pacientes reales', async () => {

  const mock = createMock(
    {
      'movement-001': createMovement(),
    },
    {
      uid: DEVELOPER_UID,
      client: {
        isTest: false,
      },
    }
  );

  await assert.rejects(
    () => query(mock),
    DENIED
  );

  assertNoWrites(mock);
});

test('El historial sigue disponible con la venta de bonos desactivada', async () => {

  const mock = createMock(
    {
      'movement-001': createMovement(),
    },
    {
      center: {
        sessionPackageSettings: {
          enabled: false,
        },
      },
    }
  );

  const result = await query(mock);

  assert.equal(result.movements.length, 1);
  assertNoWrites(mock);
});

// ==================================================
// INTEGRIDAD DE MOVIMIENTOS
// ==================================================

test('Devuelve consumos y devoluciones con su auditoría', async () => {

  const mock = createMock({
    'movement-001': createMovement(),

    'movement-002': createMovement({
      type: 'refund',
      previousBalance: 9,
      newBalance: 10,
      reason: 'Descuento realizado por error',
      reversedMovementId: 'movement-001',
      createdAt: DATE_2,
    }),
  });

  const result = await query(mock);

  const [refund, consume] = result.movements;

  assert.equal(refund.type, 'refund');
  assert.equal(refund.sessions, 1);
  assert.equal(refund.previousBalance, 9);
  assert.equal(refund.newBalance, 10);

  assert.equal(
    refund.reversedMovementId,
    consume.id
  );

  assert.equal(
    refund.reason,
    'Descuento realizado por error'
  );

  assert.equal(refund.createdBy, OWNER_UID);

  assert.equal(consume.type, 'consume');
  assert.equal(consume.previousBalance, 10);
  assert.equal(consume.newBalance, 9);

  assertNoWrites(mock);
});

test('Rechaza movimientos con balances inconsistentes', async () => {

  const mock = createMock({
    'movement-001': createMovement({
      previousBalance: 10,
      newBalance: 7,
    }),
  });

  await assert.rejects(
    () => query(mock),
    PRECONDITION
  );

  assertNoWrites(mock);
});

test('La consulta no modifica el saldo de los bonos', async () => {

  const mock = createMock({
    'movement-001': createMovement(),
  });

  const packagePath =
    `${CENTER_PATH}/sessionPackages/package-001`;

  const packageData = {
    totalSessions: 10,
    usedSessions: 1,
    remainingSessions: 9,
  };

  mock.put(packagePath, packageData);

  await query(mock);

  assert.deepEqual(
    mock.get(packagePath),
    packageData
  );

  assertNoWrites(mock);
});
