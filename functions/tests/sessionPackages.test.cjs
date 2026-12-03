const test = require('node:test');
const assert = require('node:assert/strict');

const {
  Timestamp,
} = require('firebase-admin/firestore');

const {
  createSessionPackage,
} = require('../lib/sessionPackages/sessionPackageCreation.js');

const {
  getPatientSessionPackages,
} = require('../lib/sessionPackages/sessionPackageQuery.js');

const {
  validatePackageSessions,
  validatePackagePrice,
  validateEnabledPackageSettings,
  validateCreateSessionPackageInput,
  validateGetSessionPackagesInput,
} = require('../lib/sessionPackages/sessionPackageValidation.js');

const {
  serializeSessionPackage,
  serializeSessionPackageMovement,
} = require('../lib/sessionPackages/sessionPackageSerializer.js');

const {
  sortSessionPackagesFIFO,
  selectNextSessionPackage,
  requireAvailableSessionPackage,
  calculateSessionPackageSummary,
} = require('../lib/sessionPackages/sessionPackageRepository.js');

const {
  CENTER_PATH,
  OWNER_UID,
  DEVELOPER_UID,
  BASE_INPUT,
  INVALID,
  PRECONDITION,
  DENIED,
  createFirestoreMock,
} = require('./helpers/appointmentFirestoreMock.cjs');

// ==================================================
// CONSTANTES
// ==================================================

const CLIENT_ID = BASE_INPUT.clientId;

const SETTINGS = {
  enabled: true,
  sessionsPerPackage: 10,
  priceCents: 35000,
  currency: 'EUR',
};

const PURCHASE_INPUT = {
  clientId: CLIENT_ID,
  requestId: 'purchase-test-001',
  expectedSessions: 10,
  expectedPriceCents: 35000,
};

const QUERY_INPUT = {
  clientId: CLIENT_ID,
};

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

function createMock(options = {}) {

  return createFirestoreMock({
    ...options,

    center: {
      sessionPackageSettings: {
        ...SETTINGS,
      },

      ...options.center,
    },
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

function createDocument(id, data) {

  return {
    id,
    exists: true,
    data: () => data,
  };
}

function createRecord(id, overrides = {}) {

  const document = createPackage(overrides);

  return {
    ref: {
      path:
        `${CENTER_PATH}/sessionPackages/${id}`,
    },

    data: serializeSessionPackage(
      createDocument(id, document)
    ),

    purchasedAt: document.purchasedAt,
  };
}

function purchase(mock, overrides = {}) {

  return mock.runOperation(
    createSessionPackage,
    {
      ...PURCHASE_INPUT,
      ...overrides,
    }
  );
}

function query(mock, overrides = {}) {

  return mock.runOperation(
    getPatientSessionPackages,
    {
      ...QUERY_INPUT,
      ...overrides,
    }
  );
}

function assertNoPurchases(mock) {

  assert.equal(
    mock.list('sessionPackages').length,
    0
  );

  assert.equal(
    mock.list('sessionPackageOperations').length,
    0
  );
}

// ==================================================
// VALIDACIONES
// ==================================================

test('Acepta entre 1 y 100 sesiones', () => {

  for (const value of [1, 10, 50, 100]) {

    assert.equal(
      validatePackageSessions(value),
      value
    );
  }
});

for (const value of [
  undefined,
  null,
  true,
  '10',
  0,
  -1,
  1.5,
  101,
  NaN,
  Infinity,
]) {

  test(`Rechaza sesiones inválidas: ${String(value)}`, () => {

    assert.throws(
      () => validatePackageSessions(value),
      INVALID
    );
  });
}

test('Acepta precios positivos en céntimos', () => {

  for (const value of [
    1,
    35000,
    10000000,
  ]) {

    assert.equal(
      validatePackagePrice(value),
      value
    );
  }
});

for (const value of [
  undefined,
  null,
  true,
  '35000',
  0,
  -1,
  1.5,
  10000001,
  NaN,
  Infinity,
]) {

  test(`Rechaza precio inválido: ${String(value)}`, () => {

    assert.throws(
      () => validatePackagePrice(value),
      INVALID
    );
  });
}

test('Acepta configuración válida de bonos', () => {

  assert.deepEqual(
    validateEnabledPackageSettings(SETTINGS),
    SETTINGS
  );
});

for (const settings of [
  undefined,
  null,
  [],
  {},
  { ...SETTINGS, enabled: false },
  { ...SETTINGS, enabled: 'true' },
  { ...SETTINGS, currency: 'USD' },
  { ...SETTINGS, priceCents: 0 },
  { ...SETTINGS, sessionsPerPackage: 0 },
]) {

  test(
    `Rechaza configuración inválida: ${JSON.stringify(settings)}`,
    () => {

      assert.throws(
        () => validateEnabledPackageSettings(settings),
        PRECONDITION
      );
    }
  );
}

test('Acepta petición válida de compra', () => {

  assert.deepEqual(
    validateCreateSessionPackageInput(PURCHASE_INPUT),
    PURCHASE_INPUT
  );
});

for (const key of Object.keys(PURCHASE_INPUT)) {

  test(`Rechaza compra sin ${key}`, () => {

    const input = {
      ...PURCHASE_INPUT,
    };

    delete input[key];

    assert.throws(
      () => validateCreateSessionPackageInput(input),
      INVALID
    );
  });
}

test('Rechaza campos adicionales en compra', () => {

  assert.throws(
    () => validateCreateSessionPackageInput({
      ...PURCHASE_INPUT,
      priceCents: 1,
    }),
    INVALID
  );
});

for (const value of [
  '',
  '../patient',
  'patient/test',
  '__reserved__',
  'a'.repeat(129),
  null,
]) {

  test(`Rechaza identificador: ${String(value)}`, () => {

    assert.throws(
      () => validateCreateSessionPackageInput({
        ...PURCHASE_INPUT,
        clientId: value,
      }),
      INVALID
    );

    assert.throws(
      () => validateCreateSessionPackageInput({
        ...PURCHASE_INPUT,
        requestId: value,
      }),
      INVALID
    );
  });
}

test('Acepta consulta válida', () => {

  assert.deepEqual(
    validateGetSessionPackagesInput(QUERY_INPUT),
    QUERY_INPUT
  );
});

test('Rechaza campos adicionales en consulta', () => {

  assert.throws(
    () => validateGetSessionPackagesInput({
      ...QUERY_INPUT,
      centerId: 'another-center',
    }),
    INVALID
  );
});

// ==================================================
// COMPRAS
// ==================================================

test('Owner puede asignar bono a paciente real', async () => {

  const mock = createMock({
    client: {
      isTest: false,
    },
  });

  const result = await purchase(mock);

  assert.equal(result.success, true);
  assert.equal(result.clientId, CLIENT_ID);
  assert.equal(result.totalSessions, 10);
  assert.equal(result.remainingSessions, 10);
  assert.equal(result.priceCents, 35000);
  assert.equal(result.currency, 'EUR');

  const packages = mock.list('sessionPackages');

  assert.equal(packages.length, 1);

  const stored = packages[0].data;

  assert.equal(stored.isTest, false);
  assert.equal(stored.usedSessions, 0);
  assert.equal(stored.remainingSessions, 10);
  assert.equal(stored.status, 'active');
  assert.equal(stored.createdBy, OWNER_UID);
  assert.equal(stored.updatedBy, OWNER_UID);

  assert.ok(stored.purchasedAt instanceof Timestamp);
  assert.ok(stored.createdAt instanceof Timestamp);
  assert.ok(stored.updatedAt instanceof Timestamp);

  assert.equal(
    mock.list('sessionPackageOperations').length,
    1
  );

  assert.equal(
    mock.list('sessionPackageMovements').length,
    0
  );
});

test('Developer puede asignar bono de prueba', async () => {

  const mock = createMock({
    uid: DEVELOPER_UID,
  });

  await purchase(mock);

  const stored =
    mock.list('sessionPackages')[0].data;

  assert.equal(stored.isTest, true);
  assert.equal(stored.createdBy, DEVELOPER_UID);
});

test('Permite comprar varios bonos simultáneamente', async () => {

  const mock = createMock();

  const first = await purchase(mock);

  const second = await purchase(mock, {
    requestId: 'purchase-test-002',
  });

  assert.notEqual(
    first.packageId,
    second.packageId
  );

  const result = await query(mock);

  assert.equal(result.summary.totalPackages, 2);
  assert.equal(result.summary.activePackages, 2);
  assert.equal(result.summary.totalSessions, 20);
  assert.equal(result.summary.remainingSessions, 20);
});

// ==================================================
// IDEMPOTENCIA
// ==================================================

test('Reintentar compra no duplica el bono', async () => {

  const mock = createMock();

  const first = await purchase(mock);
  const second = await purchase(mock);

  assert.deepEqual(first, second);

  assert.equal(
    mock.list('sessionPackages').length,
    1
  );

  assert.equal(
    mock.list('sessionPackageOperations').length,
    1
  );
});

test('Reintentar compra devuelve saldo actual', async () => {

  const mock = createMock();

  const first = await purchase(mock);

  const path =
    `${CENTER_PATH}/sessionPackages/${first.packageId}`;

  mock.put(path, {
    ...mock.get(path),
    usedSessions: 1,
    remainingSessions: 9,
  });

  const second = await purchase(mock);

  assert.equal(
    first.packageId,
    second.packageId
  );

  assert.equal(second.remainingSessions, 9);

  assert.equal(
    mock.list('sessionPackages').length,
    1
  );
});

test('Reutilizar requestId con otras condiciones falla', async () => {

  const mock = createMock();

  await purchase(mock);

  await assert.rejects(
    () => purchase(mock, {
      expectedPriceCents: 40000,
    }),
    {
      code: 'already-exists',
    }
  );

  assert.equal(
    mock.list('sessionPackages').length,
    1
  );
});

test('Reintentar compra realizada con ventas desactivadas', async () => {

  const mock = createMock();

  const first = await purchase(mock);

  mock.put(CENTER_PATH, {
    ...mock.get(CENTER_PATH),

    sessionPackageSettings: {
      ...SETTINGS,
      enabled: false,
    },
  });

  const second = await purchase(mock);

  assert.equal(
    first.packageId,
    second.packageId
  );

  assert.equal(
    mock.list('sessionPackages').length,
    1
  );
});

// ==================================================
// SEGURIDAD
// ==================================================

for (const [description, options, error] of [

  [
    'Developer no puede comprar para paciente real',
    {
      uid: DEVELOPER_UID,
      client: { isTest: false },
    },
    DENIED,
  ],

  [
    'Usuario de otro centro no puede comprar',
    {
      user: { centerId: 'another-center' },
    },
    DENIED,
  ],

  [
    'Usuario sin rol administrativo no puede comprar',
    {
      user: { roles: ['client'] },
    },
    DENIED,
  ],

  [
    'Owner no activado no puede comprar',
    {
      center: { ownerActivated: false },
    },
    DENIED,
  ],

  [
    'Paciente inexistente no puede recibir bonos',
    {
      clientMissing: true,
    },
    DENIED,
  ],

  [
    'Paciente eliminado no puede recibir bonos',
    {
      client: { deleted: true },
    },
    DENIED,
  ],

  [
    'Paciente inactivo no puede recibir bonos',
    {
      client: { status: 'inactive' },
    },
    PRECONDITION,
  ],

  [
    'Ventas desactivadas impiden nuevas compras',
    {
      center: {
        sessionPackageSettings: {
          ...SETTINGS,
          enabled: false,
        },
      },
    },
    PRECONDITION,
  ],

]) {

  test(description, async () => {

    const mock = createMock(options);

    await assert.rejects(
      () => purchase(mock),
      error
    );

    assertNoPurchases(mock);
  });
}

// ==================================================
// CAMBIOS DE CONFIGURACIÓN
// ==================================================

test('Rechaza compra con precio desactualizado', async () => {

  const mock = createMock();

  await assert.rejects(
    () => purchase(mock, {
      expectedPriceCents: 30000,
    }),
    {
      code: 'aborted',
    }
  );

  assertNoPurchases(mock);
});

test('Rechaza compra con sesiones desactualizadas', async () => {

  const mock = createMock();

  await assert.rejects(
    () => purchase(mock, {
      expectedSessions: 5,
    }),
    {
      code: 'aborted',
    }
  );

  assertNoPurchases(mock);
});

test('Cambiar configuración no modifica bonos comprados', async () => {

  const mock = createMock();

  await purchase(mock);

  mock.put(CENTER_PATH, {
    ...mock.get(CENTER_PATH),

    sessionPackageSettings: {
      ...SETTINGS,
      sessionsPerPackage: 5,
      priceCents: 20000,
    },
  });

  await purchase(mock, {
    requestId: 'purchase-test-002',
    expectedSessions: 5,
    expectedPriceCents: 20000,
  });

  const result = await query(mock);

  assert.equal(result.summary.totalSessions, 15);
  assert.equal(result.summary.remainingSessions, 15);

  const packages =
    mock.list('sessionPackages');

  assert.deepEqual(
    packages.map((item) => item.data.priceCents),
    [35000, 20000]
  );
});

// ==================================================
// CONSULTAS
// ==================================================

test('Paciente sin bonos devuelve saldo cero', async () => {

  const mock = createMock();

  const result = await query(mock);

  assert.deepEqual(result.summary, {
    totalPackages: 0,
    activePackages: 0,
    exhaustedPackages: 0,
    cancelledPackages: 0,
    totalSessions: 0,
    usedSessions: 0,
    remainingSessions: 0,
  });

  assert.equal(result.nextPackageId, null);
  assert.deepEqual(result.packages, []);

  assert.equal(
    mock.transactions.at(-1).writes.length,
    0
  );
});

test('Consulta excluye bonos de otros pacientes', async () => {

  const mock = createMock({
    collections: {
      sessionPackages: {

        'package-own': createPackage(),

        'package-other': createPackage({
          clientId: 'another-patient',
        }),
      },
    },
  });

  const result = await query(mock);

  assert.equal(result.packages.length, 1);
  assert.equal(result.packages[0].id, 'package-own');
  assert.equal(result.summary.remainingSessions, 10);
});

test('Owner puede consultar paciente inactivo', async () => {

  const mock = createMock({
    client: {
      status: 'inactive',
    },

    collections: {
      sessionPackages: {
        'package-001': createPackage(),
      },
    },
  });

  const result = await query(mock);

  assert.equal(result.summary.remainingSessions, 10);
});

test('Developer no puede consultar paciente real', async () => {

  const mock = createMock({
    uid: DEVELOPER_UID,

    client: {
      isTest: false,
    },
  });

  await assert.rejects(
    () => query(mock),
    DENIED
  );
});

test('Paciente eliminado no permite consultar bonos', async () => {

  const mock = createMock({
    client: {
      deleted: true,
    },
  });

  await assert.rejects(
    () => query(mock),
    DENIED
  );
});

test('Ventas desactivadas no impiden consultar bonos', async () => {

  const mock = createMock({
    center: {
      sessionPackageSettings: {
        ...SETTINGS,
        enabled: false,
      },
    },

    collections: {
      sessionPackages: {
        'package-001': createPackage(),
      },
    },
  });

  const result = await query(mock);

  assert.equal(result.summary.remainingSessions, 10);
  assert.equal(result.nextPackageId, 'package-001');
});

// ==================================================
// FIFO
// ==================================================

test('FIFO selecciona el bono activo más antiguo', () => {

  const first = createRecord('package-001');

  const second = createRecord('package-002', {
    purchasedAt: DATE_2,
    createdAt: DATE_2,
    updatedAt: DATE_2,
  });

  const third = createRecord('package-003', {
    purchasedAt: DATE_3,
    createdAt: DATE_3,
    updatedAt: DATE_3,
  });

  const selected = selectNextSessionPackage([
    third,
    second,
    first,
  ]);

  assert.equal(selected.data.id, 'package-001');
});

test('FIFO excluye bonos agotados y cancelados', () => {

  const exhausted = createRecord('package-001', {
    status: 'exhausted',
    usedSessions: 10,
    remainingSessions: 0,
  });

  const cancelled = createRecord('package-002', {
    status: 'cancelled',
  });

  const active = createRecord('package-003', {
    purchasedAt: DATE_3,
    createdAt: DATE_3,
    updatedAt: DATE_3,
  });

  const selected = selectNextSessionPackage([
    exhausted,
    cancelled,
    active,
  ]);

  assert.equal(selected.data.id, 'package-003');
});

test('FIFO devuelve null sin bonos disponibles', () => {

  assert.equal(
    selectNextSessionPackage([]),
    null
  );

  assert.throws(
    () => requireAvailableSessionPackage([]),
    PRECONDITION
  );
});

test('FIFO utiliza ID como desempate', () => {

  const records = [
    createRecord('package-z'),
    createRecord('package-a'),
    createRecord('package-m'),
  ];

  assert.deepEqual(
    sortSessionPackagesFIFO(records)
      .map((item) => item.data.id),

    [
      'package-a',
      'package-m',
      'package-z',
    ]
  );
});

test('FIFO conserva precisión de nanosegundos', () => {

  const earlier = new Timestamp(
    DATE_1.seconds,
    100
  );

  const later = new Timestamp(
    DATE_1.seconds,
    200
  );

  const records = [

    createRecord('package-a', {
      purchasedAt: later,
      createdAt: later,
      updatedAt: later,
    }),

    createRecord('package-z', {
      purchasedAt: earlier,
      createdAt: earlier,
      updatedAt: earlier,
    }),
  ];

  assert.equal(
    selectNextSessionPackage(records).data.id,
    'package-z'
  );
});

test('Resumen excluye sesiones de bonos cancelados', () => {

  const records = [

    createRecord('package-001', {
      status: 'exhausted',
      usedSessions: 10,
      remainingSessions: 0,
    }),

    createRecord('package-002', {
      usedSessions: 4,
      remainingSessions: 6,
    }),

    createRecord('package-003', {
      status: 'cancelled',
    }),
  ];

  assert.deepEqual(
    calculateSessionPackageSummary(records),
    {
      totalPackages: 3,
      activePackages: 1,
      exhaustedPackages: 1,
      cancelledPackages: 1,
      totalSessions: 20,
      usedSessions: 14,
      remainingSessions: 6,
    }
  );
});

// ==================================================
// SERIALIZACIÓN E INTEGRIDAD
// ==================================================

test('Serializador devuelve únicamente campos autorizados', () => {

  const result = serializeSessionPackage(
    createDocument(
      'package-001',
      createPackage({
        privateField: 'No devolver',
      })
    )
  );

  assert.equal(result.id, 'package-001');
  assert.equal(result.isTest, true);

  assert.equal(
    Object.hasOwn(result, 'privateField'),
    false
  );
});

for (const [description, overrides] of [

  ['Saldo negativo', {
    remainingSessions: -1,
  }],

  ['Sesiones consumidas negativas', {
    usedSessions: -1,
  }],

  ['Saldo inconsistente', {
    remainingSessions: 9,
  }],

  ['Bono activo sin saldo', {
    usedSessions: 10,
    remainingSessions: 0,
  }],

  ['Bono agotado con saldo', {
    status: 'exhausted',
  }],

  ['Estado desconocido', {
    status: 'unknown',
  }],

  ['Precio inválido', {
    priceCents: 0,
  }],

  ['Moneda inválida', {
    currency: 'USD',
  }],

  ['Indicador de prueba inválido', {
    isTest: 'true',
  }],

  ['Indicador de prueba ausente', {
    isTest: undefined,
  }],

  ['Fecha inválida', {
    purchasedAt: '2026-09-01',
  }],

  ['Compra posterior a creación', {
    purchasedAt: DATE_2,
  }],

  ['Actualización anterior a creación', {
    createdAt: DATE_2,
    updatedAt: DATE_1,
  }],

  ['Auditoría inválida', {
    createdBy: '',
  }],

]) {

  test(`Serializador rechaza: ${description}`, () => {

    assert.throws(
      () => serializeSessionPackage(
        createDocument(
          'package-001',
          createPackage(overrides)
        )
      ),
      PRECONDITION
    );
  });
}

test('Consulta rechaza bonos almacenados inconsistentes', async () => {

  const mock = createMock({
    collections: {
      sessionPackages: {

        'package-001': createPackage({
          remainingSessions: -1,
        }),
      },
    },
  });

  await assert.rejects(
    () => query(mock),
    PRECONDITION
  );
});

// ==================================================
// MOVIMIENTOS
// ==================================================

test('Serializa movimiento válido de consumo', () => {

  const result = serializeSessionPackageMovement(
    createDocument(
      'movement-001',
      createMovement()
    )
  );

  assert.equal(result.type, 'consume');
  assert.equal(result.sessions, 1);
  assert.equal(result.previousBalance, 10);
  assert.equal(result.newBalance, 9);
  assert.equal(result.reversedMovementId, null);
});

test('Serializa movimiento válido de devolución', () => {

  const result = serializeSessionPackageMovement(
    createDocument(
      'movement-002',

      createMovement({
        type: 'refund',
        previousBalance: 9,
        newBalance: 10,
        reversedMovementId: 'movement-001',
      })
    )
  );

  assert.equal(result.type, 'refund');
  assert.equal(result.newBalance, 10);

  assert.equal(
    result.reversedMovementId,
    'movement-001'
  );
});

for (const [description, overrides] of [

  ['Consumo de varias sesiones', {
    sessions: 2,
  }],

  ['Consumo sin descuento', {
    newBalance: 10,
  }],

  ['Consumo con saldo negativo', {
    previousBalance: 0,
    newBalance: -1,
  }],

  ['Consumo con movimiento revertido', {
    reversedMovementId: 'movement-002',
  }],

  ['Devolución sin movimiento original', {
    type: 'refund',
    previousBalance: 9,
    newBalance: 10,
  }],

  ['Devolución sobre sí misma', {
    type: 'refund',
    previousBalance: 9,
    newBalance: 10,
    reversedMovementId: 'movement-001',
  }],

  ['Devolución sin incrementar saldo', {
    type: 'refund',
    previousBalance: 9,
    newBalance: 9,
    reversedMovementId: 'movement-002',
  }],

  ['Motivo vacío', {
    reason: '',
  }],

  ['Tipo desconocido', {
    type: 'unknown',
  }],

]) {

  test(`Rechaza movimiento: ${description}`, () => {

    assert.throws(
      () => serializeSessionPackageMovement(
        createDocument(
          'movement-001',
          createMovement(overrides)
        )
      ),
      PRECONDITION
    );
  });
}
