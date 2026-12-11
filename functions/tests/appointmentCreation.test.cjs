const test = require('node:test');
const assert = require('node:assert/strict');

const {
  FieldPath,
  FieldValue,
} = require('firebase-admin/firestore');

const {
  validateAppointmentCreationInput,
  createAppointments,
} = require('../lib/appointments/appointmentCreation.js');

const {
  createEmptyWeeklySchedule,
} = require('../lib/schedules/weeklySchedule.js');

// ==================================================
// CONSTANTES
// ==================================================

const CENTER_ID = 'montse-main';
const CENTER_PATH = `centers/${CENTER_ID}`;

const OWNER_UID = 'owner-test';
const DEVELOPER_UID = 'developer-test';

const NOW = new Date('2026-12-01T07:00:00Z');

const BASE_INPUT = {
  clientId: 'patient-test',
  serviceId: 'service-test',
  dateISO: '2026-12-07',
  startTime: '09:00',
  notes: 'Sesión de fisioterapia',
  requestId: 'request-test-001',
  allowPartial: false,
  acceptedDates: ['2026-12-07'],
};

const INVALID = {
  code: 'invalid-argument',
};

const PRECONDITION = {
  code: 'failed-precondition',
};

const DENIED = {
  code: 'permission-denied',
};

const SERIES_DATES = [
  '2026-12-07',
  '2026-12-14',
  '2026-12-21',
];

const SERIES_INPUT = {
  recurrence: {
    intervalWeeks: 1,
    end: {
      type: 'count',
      count: 3,
    },
  },
  acceptedDates: SERIES_DATES,
};

// ==================================================
// DATOS DE PRUEBA
// ==================================================

function createWeeklySchedule() {

  const weekly = createEmptyWeeklySchedule();

  for (const day of [
    'monday',
    'tuesday',
    'wednesday',
    'thursday',
    'friday',
  ]) {

    weekly[day] = {
      closed: false,
      periods: [
        { start: '09:00', end: '14:00' },
        { start: '16:00', end: '20:00' },
      ],
    };
  }

  return weekly;
}

function createClient(overrides = {}) {
  return {
    name: 'Paciente',
    surname: 'Prueba',
    status: 'active',
    isTest: true,
    deleted: false,
    ...overrides,
  };
}

function createService(overrides = {}) {
  return {
    name: 'Fisioterapia',
    active: true,
    deleted: false,
    priceCents: 5000,
    durationMinutes: 60,
    ...overrides,
  };
}

function createExistingAppointment(overrides = {}) {
  return {
    dateISO: BASE_INPUT.dateISO,
    startTime: '09:00',
    endTime: '10:00',
    status: 'confirmed',
    deleted: false,
    ...overrides,
  };
}

// ==================================================
// FIRESTORE SIMULADO
// ==================================================

function createFirestoreMock(options = {}) {

  const documents = new Map();

  let nextId = 0;

  const uid = options.uid ?? OWNER_UID;

  function put(path, data) {
    documents.set(path, data);
  }

  function get(path) {
    return documents.get(path);
  }

  function remove(path) {
    documents.delete(path);
  }

  function list(collectionName) {

    const prefix =
      `${CENTER_PATH}/${collectionName}/`;

    return [...documents.entries()]
      .filter(([path]) => {

        if (!path.startsWith(prefix)) {
          return false;
        }

        return !path
          .slice(prefix.length)
          .includes('/');
      })
      .map(([path, data]) => ({
        path,
        id: path.slice(prefix.length),
        data,
      }));
  }

  put(CENTER_PATH, {
    ownerActivated: true,
    ownerUid: OWNER_UID,

    schedule: {
      weeklyConfigured: true,
      weekly: createWeeklySchedule(),
    },

    ...options.center,
  });

  put(`users/${uid}`, {
    centerId: CENTER_ID,

    roles: uid === DEVELOPER_UID
      ? ['developer']
      : ['owner'],

    ...options.user,
  });

  if (!options.clientMissing) {

    put(
      `${CENTER_PATH}/clients/${BASE_INPUT.clientId}`,
      createClient(options.client)
    );
  }

  if (!options.serviceMissing) {

    put(
      `${CENTER_PATH}/services/${BASE_INPUT.serviceId}`,
      createService(options.service)
    );
  }

  if (options.lockRevision !== undefined) {

    put(
      `${CENTER_PATH}/scheduleLocks/availability`,
      {
        revision: options.lockRevision,
      }
    );
  }

  for (const [collectionName, entries] of
    Object.entries(options.collections ?? {})
  ) {

    for (const [id, data] of Object.entries(entries)) {

      put(
        `${CENTER_PATH}/${collectionName}/${id}`,
        data
      );
    }
  }

  function normalizeField(field) {

    if (
      field instanceof FieldPath &&
      field.isEqual(FieldPath.documentId())
    ) {
      return '__name__';
    }

    return field;
  }

  function createSnapshot(path, data) {

    return {
      id: path.split('/').pop(),
      exists: data !== undefined,
      ref: { path },
      data: () => data,
    };
  }

  function createQuery(name) {

    return {

      kind: 'query',
      name,
      filters: [],
      orders: [],
      projection: null,

      doc(id) {

        const documentId =
          id ?? `generated-${++nextId}`;

        return {
          kind: 'document',
          id: documentId,
          path:
            `${CENTER_PATH}/${name}/${documentId}`,
        };
      },

      where(field, operator, value) {

        this.filters.push([
          normalizeField(field),
          operator,
          value,
        ]);

        return this;
      },

      orderBy(field, direction) {

        this.orders.push([
          normalizeField(field),
          direction,
        ]);

        return this;
      },

      select(...fields) {

        this.projection = fields;

        return this;
      },
    };
  }

  function getField(document, field) {

    return field === '__name__'
      ? document.id
      : document.data?.[field];
  }

  function applyQuery(query) {

    let entries = list(query.name);

    entries = entries.filter((document) =>
      query.filters.every(
        ([field, operator, expected]) => {

          const actual =
            getField(document, field);

          if (actual === undefined) {
            return false;
          }

          if (operator === 'in') {
            assert.ok(Array.isArray(expected));
            assert.ok(expected.length >= 1);
            assert.ok(expected.length <= 30);

            return expected.includes(actual);
          }

          if (operator === '>=') {
            return actual >= expected;
          }

          if (operator === '<=') {
            return actual <= expected;
          }

          if (operator === '==') {
            return actual === expected;
          }

          throw new Error(
            `Operador no simulado: ${operator}`
          );
        }
      )
    );

    entries = entries.filter((document) =>
      query.orders.every(([field]) =>
        getField(document, field) !== undefined
      )
    );

    entries.sort((first, second) => {

      for (const [field, direction] of query.orders) {

        const a = getField(first, field);
        const b = getField(second, field);

        const comparison =
          a < b ? -1 : a > b ? 1 : 0;

        if (comparison !== 0) {

          return direction === 'desc'
            ? -comparison
            : comparison;
        }
      }

      return 0;
    });

    const docs = entries.map((entry) => {

      let data = entry.data;

      if (query.projection !== null) {

        data = Object.fromEntries(
          query.projection
            .filter((field) =>
              Object.prototype.hasOwnProperty.call(
                entry.data,
                field
              )
            )
            .map((field) => [
              field,
              entry.data[field],
            ])
        );
      }

      return createSnapshot(
        entry.path,
        data
      );
    });

    return {
      docs,
      size: docs.length,
      empty: docs.length === 0,
    };
  }

  const centerRef = {

    kind: 'document',
    id: CENTER_ID,
    path: CENTER_PATH,

    collection(name) {
      return createQuery(name);
    },
  };

  const userRef = {
    kind: 'document',
    id: uid,
    path: `users/${uid}`,
  };

  const transactions = [];

  // ------------------------------------------------
  // TRANSACCIÓN SIMULADA
  // ------------------------------------------------

  function createTransaction() {

    const reads = [];
    const writes = [];

    const transaction = {

      reads,
      writes,

      async get(reference) {

        assert.equal(
          writes.length,
          0,
          'No se permiten lecturas después de escrituras'
        );

        reads.push(
          reference.path ?? reference.name
        );

        if (reference.kind === 'query') {
          return applyQuery(reference);
        }

        return createSnapshot(
          reference.path,
          documents.get(reference.path)
        );
      },

      create(ref, data) {

        writes.push({
          type: 'create',
          ref,
          data,
        });

        return this;
      },

      set(ref, data, options) {

        writes.push({
          type: 'set',
          ref,
          data,
          options,
        });

        return this;
      },

      update() {
        assert.fail('Actualización inesperada');
      },

      delete() {
        assert.fail('Eliminación inesperada');
      },

      commit() {

        const pending = new Map(documents);

        for (const write of writes) {

          const path = write.ref.path;

          if (write.type === 'create') {

            assert.equal(
              pending.has(path),
              false,
              `Documento duplicado: ${path}`
            );

            pending.set(path, write.data);

          } else if (write.type === 'set') {

            pending.set(
              path,

              write.options?.merge
                ? {
                    ...pending.get(path),
                    ...write.data,
                  }
                : write.data
            );
          }
        }

        documents.clear();

        for (const [path, data] of pending) {
          documents.set(path, data);
        }
      },
    };

    transactions.push(transaction);

    return transaction;
  }

  async function run(input) {

    const transaction =
      createTransaction();

    const result = await createAppointments(
      transaction,
      centerRef,
      userRef,
      uid,
      CENTER_ID,
      input
    );

    transaction.commit();

    return result;
  }

  return {
    uid,
    put,
    get,
    remove,
    list,
    run,
    transactions,
  };
}

// ==================================================
// UTILIDADES
// ==================================================

function input(overrides = {}) {

  return validateAppointmentCreationInput({
    ...BASE_INPUT,
    ...overrides,
  });
}

function freezeClock(t) {

  t.mock.timers.enable({
    apis: ['Date'],
    now: NOW,
  });
}

async function create(t, mock, overrides = {}) {

  freezeClock(t);

  return mock.run(input(overrides));
}

function assertNoWrites(mock) {

  assert.equal(
    mock.transactions.at(-1).writes.length,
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

// ==================================================
// VALIDACIÓN DE PETICIONES
// ==================================================

test('Acepta una petición de creación válida', () => {

  assert.deepEqual(
    input(),
    BASE_INPUT
  );
});

test('Normaliza las observaciones', () => {

  const result = input({
    notes: '  Sesión de prueba  ',
  });

  assert.equal(
    result.notes,
    'Sesión de prueba'
  );
});

test('Permite observaciones vacías', () => {

  assert.equal(
    input({ notes: '' }).notes,
    ''
  );
});

for (const notes of [
  null,
  123,
  [],
  {},
  'a'.repeat(1001),
]) {

  test(`Rechaza observaciones inválidas: ${String(notes).slice(0, 30)}`, () => {

    assert.throws(
      () => input({ notes }),
      INVALID
    );
  });
}

for (const requestId of [
  '',
  ' ',
  'invalid/id',
  '__reserved__',
  'a'.repeat(129),
  null,
  123,
]) {

  test(`Rechaza requestId inválido: ${String(requestId)}`, () => {

    assert.throws(
      () => input({ requestId }),
      INVALID
    );
  });
}

for (const allowPartial of [
  null,
  undefined,
  'true',
  1,
  0,
]) {

  test(`Rechaza allowPartial inválido: ${String(allowPartial)}`, () => {

    assert.throws(
      () => input({ allowPartial }),
      INVALID
    );
  });
}

for (const acceptedDates of [
  null,
  undefined,
  [],
  '2026-12-07',
  ['2026-02-30'],
  ['invalid-date'],
  ['2026-12-07', '2026-12-07'],
  [123],
  Array(53).fill('2026-12-07'),
]) {

  test(`Rechaza fechas confirmadas inválidas: ${JSON.stringify(acceptedDates)?.slice(0, 80)}`, () => {

    assert.throws(
      () => input({ acceptedDates }),
      INVALID
    );
  });
}

test('Rechaza guardado parcial en cita individual', () => {

  assert.throws(
    () => input({
      allowPartial: true,
    }),
    INVALID
  );
});

test('Ordena las fechas confirmadas', () => {

  const result = input({
    ...SERIES_INPUT,

    acceptedDates: [
      '2026-12-21',
      '2026-12-07',
      '2026-12-14',
    ],
  });

  assert.deepEqual(
    result.acceptedDates,
    SERIES_DATES
  );
});

test('Rechaza un precio enviado por el cliente', () => {

  assert.throws(
    () => input({
      priceCents: 1,
    }),
    INVALID
  );
});

test('Rechaza un estado enviado por el cliente', () => {

  assert.throws(
    () => input({
      status: 'completed',
    }),
    INVALID
  );
});

test('Rechaza campos obligatorios ausentes', () => {

  for (const field of Object.keys(BASE_INPUT)) {

    const value = { ...BASE_INPUT };

    delete value[field];

    assert.throws(
      () => validateAppointmentCreationInput(value),
      INVALID,
      `Campo obligatorio: ${field}`
    );
  }
});

// ==================================================
// CREACIÓN INDIVIDUAL
// ==================================================

test('Crea una cita individual correctamente', async (t) => {

  const mock = createFirestoreMock();

  const result = await create(t, mock);

  assert.equal(result.success, true);
  assert.equal(result.totalRequested, 1);
  assert.equal(result.totalCreated, 1);
  assert.equal(result.totalSkipped, 0);
  assert.equal(result.recurrenceId, null);

  assert.equal(result.appointmentIds.length, 1);

  assert.deepEqual(
    result.createdDates,
    ['2026-12-07']
  );

  assert.deepEqual(
    result.skippedDates,
    []
  );

  assert.equal(
    mock.list('appointments').length,
    1
  );

  assert.equal(
    mock.list('appointmentSeries').length,
    0
  );
});

test('Guarda todos los datos de la cita', async (t) => {

  const mock = createFirestoreMock();

  await create(t, mock);

  const appointment =
    mock.list('appointments')[0].data;

  assert.equal(
    appointment.clientId,
    BASE_INPUT.clientId
  );

  assert.equal(
    appointment.patientName,
    'Paciente Prueba'
  );

  assert.equal(
    appointment.serviceId,
    BASE_INPUT.serviceId
  );

  assert.equal(
    appointment.serviceName,
    'Fisioterapia'
  );

  assert.equal(appointment.priceCents, 5000);
  assert.equal(appointment.currency, 'EUR');
  assert.equal(appointment.durationMinutes, 60);
  assert.equal(appointment.timezone, 'Europe/Madrid');

  assert.equal(appointment.dateISO, '2026-12-07');
  assert.equal(appointment.startTime, '09:00');
  assert.equal(appointment.endTime, '10:00');

  assert.equal(appointment.status, 'confirmed');
  assert.equal(appointment.source, 'admin');

  assert.equal(
    appointment.notes,
    BASE_INPUT.notes
  );

  assert.equal(appointment.deleted, false);
  assert.equal(appointment.deletedAt, null);
  assert.equal(appointment.deletedBy, null);

  assert.equal(appointment.cancelledAt, null);
  assert.equal(appointment.cancelledBy, null);

  assert.equal(appointment.recurrenceId, null);
  assert.equal(appointment.clinicalEpisodeId, null);
  assert.equal(appointment.clinicalSessionId, null);
});

test('Obtiene el precio desde Firestore', async (t) => {

  const mock = createFirestoreMock({
    service: {
      priceCents: 6500,
    },
  });

  await create(t, mock);

  assert.equal(
    mock.list('appointments')[0].data.priceCents,
    6500
  );
});

test('Normaliza el nombre del paciente', async (t) => {

  const mock = createFirestoreMock({
    client: {
      name: '  Paciente  ',
      surname: '  Prueba  ',
    },
  });

  await create(t, mock);

  assert.equal(
    mock.list('appointments')[0].data.patientName,
    'Paciente Prueba'
  );
});

test('Registra los datos de auditoría', async (t) => {

  const mock = createFirestoreMock();

  await create(t, mock);

  const appointment =
    mock.list('appointments')[0].data;

  assert.equal(appointment.createdBy, OWNER_UID);
  assert.equal(appointment.updatedBy, OWNER_UID);

  assert.ok(
    appointment.createdAt.isEqual(
      FieldValue.serverTimestamp()
    )
  );

  assert.ok(
    appointment.updatedAt.isEqual(
      FieldValue.serverTimestamp()
    )
  );
});

// ==================================================
// DISPONIBILIDAD
// ==================================================

test('Rechaza una cita ocupada sin escrituras', async (t) => {

  const mock = createFirestoreMock({
    collections: {
      appointments: {
        existing: createExistingAppointment(),
      },
    },
  });

  await assert.rejects(
    () => create(t, mock),
    PRECONDITION
  );

  assertNoWrites(mock);

  assert.equal(
    mock.list('appointments').length,
    1
  );
});

for (const overrides of [
  { status: 'cancelled' },
  { deleted: true },
]) {

  test(`Permite reutilizar horario liberado: ${JSON.stringify(overrides)}`, async (t) => {

    const mock = createFirestoreMock({
      collections: {
        appointments: {
          existing:
            createExistingAppointment(overrides),
        },
      },
    });

    const result = await create(t, mock);

    assert.equal(result.totalCreated, 1);

    assert.equal(
      mock.list('appointments').length,
      2
    );
  });
}

test('Rechaza reservas durante el descanso', async (t) => {

  const mock = createFirestoreMock();

  await assert.rejects(
    () => create(t, mock, {
      startTime: '15:00',
    }),
    PRECONDITION
  );

  assertNoWrites(mock);
});

test('Rechaza reservas durante festivos', async (t) => {

  const mock = createFirestoreMock({
    collections: {
      specialSchedules: {
        '2026-12-07': {
          dateISO: '2026-12-07',
          closed: true,
          periods: [],
          reason: 'Festivo',
        },
      },
    },
  });

  await assert.rejects(
    () => create(t, mock),
    PRECONDITION
  );

  assertNoWrites(mock);
});

test('Rechaza reservas durante vacaciones', async (t) => {

  const mock = createFirestoreMock({
    collections: {
      vacations: {
        ABCDEFGHIJKLMNOPQRST: {
          startDateISO: '2026-12-07',
          endDateISO: '2026-12-11',
          reason: 'Vacaciones',
        },
      },
    },
  });

  await assert.rejects(
    () => create(t, mock),
    PRECONDITION
  );

  assertNoWrites(mock);
});

test('Rechaza reservas en fechas pasadas', async (t) => {

  const mock = createFirestoreMock();

  await assert.rejects(
    () => create(t, mock, {
      dateISO: '2026-11-30',
      acceptedDates: ['2026-11-30'],
    })
  );

  assertNoWrites(mock);
});

test('Rechaza fechas confirmadas diferentes a la propuesta', async (t) => {

  const mock = createFirestoreMock();

  await assert.rejects(
    () => create(t, mock, {
      acceptedDates: ['2026-12-08'],
    }),
    {
      code: 'aborted',
    }
  );

  assertNoWrites(mock);
});

// ==================================================
// CREACIÓN RECURRENTE
// ==================================================

test('Crea una serie de tres citas', async (t) => {

  const mock = createFirestoreMock();

  const result = await create(
    t,
    mock,
    SERIES_INPUT
  );

  assert.equal(result.totalRequested, 3);
  assert.equal(result.totalCreated, 3);
  assert.equal(result.totalSkipped, 0);

  assert.ok(result.recurrenceId);

  assert.equal(
    new Set(result.appointmentIds).size,
    3
  );

  assert.deepEqual(
    result.createdDates,
    SERIES_DATES
  );

  assert.equal(
    mock.list('appointmentSeries').length,
    1
  );

  assert.equal(
    mock.list('appointments').length,
    3
  );

  for (const appointment of
    mock.list('appointments')
  ) {

    assert.equal(
      appointment.data.recurrenceId,
      result.recurrenceId
    );
  }
});

test('Guarda la configuración original de la serie', async (t) => {

  const mock = createFirestoreMock();

  await create(t, mock, SERIES_INPUT);

  const series =
    mock.list('appointmentSeries')[0].data;

  assert.equal(series.clientId, BASE_INPUT.clientId);
  assert.equal(series.serviceId, BASE_INPUT.serviceId);
  assert.equal(series.intervalWeeks, 1);
  assert.equal(series.startDateISO, '2026-12-07');
  assert.equal(series.startTime, '09:00');

  assert.deepEqual(series.end, {
    type: 'count',
    count: 3,
  });

  assert.deepEqual(
    series.requestedDates,
    SERIES_DATES
  );

  assert.deepEqual(
    series.createdDates,
    SERIES_DATES
  );

  assert.deepEqual(
    series.skippedDates,
    []
  );

  assert.equal(series.createdBy, OWNER_UID);
  assert.equal(series.updatedBy, OWNER_UID);
});

test('Crea únicamente las citas disponibles de una serie', async (t) => {

  const mock = createFirestoreMock({
    collections: {
      appointments: {
        existing: createExistingAppointment({
          dateISO: '2026-12-14',
        }),
      },
    },
  });

  const result = await create(t, mock, {
    ...SERIES_INPUT,
    allowPartial: true,

    acceptedDates: [
      '2026-12-07',
      '2026-12-21',
    ],
  });

  assert.equal(result.totalRequested, 3);
  assert.equal(result.totalCreated, 2);
  assert.equal(result.totalSkipped, 1);

  assert.deepEqual(
    result.createdDates,
    ['2026-12-07', '2026-12-21']
  );

  assert.deepEqual(
    result.skippedDates,
    ['2026-12-14']
  );

  const series =
    mock.list('appointmentSeries')[0].data;

  assert.deepEqual(
    series.skippedDates,
    ['2026-12-14']
  );

  assert.equal(
    mock.list('appointments').length,
    3
  );
});

test('Rechaza conflictos sin autorización de guardado parcial', async (t) => {

  const mock = createFirestoreMock({
    collections: {
      appointments: {
        existing: createExistingAppointment({
          dateISO: '2026-12-14',
        }),
      },
    },
  });

  await assert.rejects(
    () => create(t, mock, SERIES_INPUT),
    PRECONDITION
  );

  assertNoWrites(mock);
});

test('Rechaza una serie si todas las fechas están ocupadas', async (t) => {

  const appointments = Object.fromEntries(
    SERIES_DATES.map((dateISO, index) => [
      `existing-${index}`,
      createExistingAppointment({ dateISO }),
    ])
  );

  const mock = createFirestoreMock({
    collections: {
      appointments,
    },
  });

  await assert.rejects(
    () => create(t, mock, {
      ...SERIES_INPUT,
      allowPartial: true,
    }),
    PRECONDITION
  );

  assertNoWrites(mock);
});

test('Detecta una nueva ocupación después de previsualizar', async (t) => {

  const mock = createFirestoreMock({
    collections: {
      appointments: {
        existing: createExistingAppointment({
          dateISO: '2026-12-14',
        }),
      },
    },
  });

  await assert.rejects(
    () => create(t, mock, {
      ...SERIES_INPUT,
      allowPartial: true,
    }),
    {
      code: 'aborted',
    }
  );

  assertNoWrites(mock);
});

test('Detecta una fecha liberada después de previsualizar', async (t) => {

  const mock = createFirestoreMock();

  await assert.rejects(
    () => create(t, mock, {
      ...SERIES_INPUT,
      allowPartial: true,

      acceptedDates: [
        '2026-12-07',
        '2026-12-21',
      ],
    }),
    {
      code: 'aborted',
    }
  );

  assertNoWrites(mock);
});

// ==================================================
// IDEMPOTENCIA
// ==================================================

test('Repetir requestId devuelve la misma cita', async (t) => {

  freezeClock(t);

  const mock = createFirestoreMock();

  const payload = input();

  const first = await mock.run(payload);
  const second = await mock.run(payload);

  assert.deepEqual(second, first);

  assert.equal(
    mock.list('appointments').length,
    1
  );

  assert.equal(
    mock.list('appointmentRequests').length,
    1
  );

  assert.equal(
    mock.transactions[1].writes.length,
    0
  );

  assert.equal(
    mock.get(
      `${CENTER_PATH}/scheduleLocks/availability`
    ).revision,
    1
  );
});

test('Repetir requestId no duplica una serie', async (t) => {

  freezeClock(t);

  const mock = createFirestoreMock();

  const payload = input(SERIES_INPUT);

  const first = await mock.run(payload);
  const second = await mock.run(payload);

  assert.deepEqual(second, first);

  assert.equal(
    mock.list('appointments').length,
    3
  );

  assert.equal(
    mock.list('appointmentSeries').length,
    1
  );

  assert.equal(
    mock.transactions[1].writes.length,
    0
  );
});

test('Rechaza reutilizar requestId con datos diferentes', async (t) => {

  freezeClock(t);

  const mock = createFirestoreMock();

  await mock.run(input());

  await assert.rejects(
    () => mock.run(input({
      notes: 'Observaciones diferentes',
    })),
    {
      code: 'already-exists',
    }
  );

  assert.equal(
    mock.list('appointments').length,
    1
  );

  assert.equal(
    mock.transactions[1].writes.length,
    0
  );
});

test('Un requestId diferente no permite duplicar un horario', async (t) => {

  freezeClock(t);

  const mock = createFirestoreMock();

  await mock.run(input());

  await assert.rejects(
    () => mock.run(input({
      requestId: 'request-test-002',
    })),
    PRECONDITION
  );

  assert.equal(
    mock.list('appointments').length,
    1
  );

  assert.equal(
    mock.transactions[1].writes.length,
    0
  );
});

test('Permite una nueva cita en otro horario', async (t) => {

  freezeClock(t);

  const mock = createFirestoreMock();

  await mock.run(input());

  await mock.run(input({
    requestId: 'request-test-002',
    startTime: '10:00',
  }));

  assert.equal(
    mock.list('appointments').length,
    2
  );

  assert.equal(
    mock.get(
      `${CENTER_PATH}/scheduleLocks/availability`
    ).revision,
    2
  );
});

// ==================================================
// PACIENTES Y SERVICIOS
// ==================================================

test('Rechaza un paciente inexistente', async (t) => {

  const mock = createFirestoreMock({
    clientMissing: true,
  });

  await assert.rejects(
    () => create(t, mock),
    DENIED
  );

  assertNoWrites(mock);
});

test('Rechaza un paciente eliminado', async (t) => {

  const mock = createFirestoreMock({
    client: {
      deleted: true,
    },
  });

  await assert.rejects(
    () => create(t, mock),
    DENIED
  );

  assertNoWrites(mock);
});

test('Rechaza un paciente inactivo', async (t) => {

  const mock = createFirestoreMock({
    client: {
      status: 'inactive',
    },
  });

  await assert.rejects(
    () => create(t, mock),
    PRECONDITION
  );

  assertNoWrites(mock);
});

test('Rechaza un paciente sin nombre', async (t) => {

  const mock = createFirestoreMock({
    client: {
      name: '',
      surname: '',
    },
  });

  await assert.rejects(
    () => create(t, mock),
    PRECONDITION
  );

  assertNoWrites(mock);
});

test('Rechaza un servicio inexistente', async (t) => {

  const mock = createFirestoreMock({
    serviceMissing: true,
  });

  await assert.rejects(
    () => create(t, mock),
    PRECONDITION
  );

  assertNoWrites(mock);
});

for (const service of [
  { active: false },
  { deleted: true },
  { durationMinutes: 30 },
  { priceCents: -1 },
]) {

  test(`Rechaza servicio inválido: ${JSON.stringify(service)}`, async (t) => {

    const mock = createFirestoreMock({
      service,
    });

    await assert.rejects(
      () => create(t, mock),
      PRECONDITION
    );

    assertNoWrites(mock);
  });
}

// ==================================================
// PERMISOS
// ==================================================

test('Permite al propietario reservar para pacientes reales', async (t) => {

  const mock = createFirestoreMock({
    client: {
      isTest: false,
    },
  });

  const result = await create(t, mock);

  assert.equal(result.totalCreated, 1);
});

test('Permite al desarrollador reservar para pacientes de prueba', async (t) => {

  const mock = createFirestoreMock({
    uid: DEVELOPER_UID,
  });

  const result = await create(t, mock);

  assert.equal(result.totalCreated, 1);

  assert.equal(
    mock.list('appointments')[0].data.createdBy,
    DEVELOPER_UID
  );
});

test('Impide al desarrollador reservar para pacientes reales', async (t) => {

  const mock = createFirestoreMock({
    uid: DEVELOPER_UID,

    client: {
      isTest: false,
    },
  });

  await assert.rejects(
    () => create(t, mock),
    DENIED
  );

  assertNoWrites(mock);
});

test('Rechaza un propietario no activado', async (t) => {

  const mock = createFirestoreMock({
    center: {
      ownerActivated: false,
    },
  });

  await assert.rejects(
    () => create(t, mock),
    DENIED
  );

  assertNoWrites(mock);
});

test('Rechaza un propietario con UID diferente', async (t) => {

  const mock = createFirestoreMock({
    center: {
      ownerUid: 'other-owner',
    },
  });

  await assert.rejects(
    () => create(t, mock),
    DENIED
  );

  assertNoWrites(mock);
});

test('Rechaza un usuario de otro centro', async (t) => {

  const mock = createFirestoreMock({
    user: {
      centerId: 'other-center',
    },
  });

  await assert.rejects(
    () => create(t, mock),
    DENIED
  );

  assertNoWrites(mock);
});

test('Rechaza un usuario sin permisos de agenda', async (t) => {

  const mock = createFirestoreMock({
    user: {
      roles: ['patient'],
    },
  });

  await assert.rejects(
    () => create(t, mock),
    DENIED
  );

  assertNoWrites(mock);
});

// ==================================================
// BLOQUEO Y TRANSACCIONES
// ==================================================

test('Lee el bloqueo antes de cualquier otro documento', async (t) => {

  const mock = createFirestoreMock();

  await create(t, mock);

  assert.equal(
    mock.transactions[0].reads[0],
    `${CENTER_PATH}/scheduleLocks/availability`
  );
});

test('Crea la primera revisión de disponibilidad', async (t) => {

  const mock = createFirestoreMock();

  await create(t, mock);

  const lock = mock.get(
    `${CENTER_PATH}/scheduleLocks/availability`
  );

  assert.equal(lock.revision, 1);
  assert.equal(lock.updatedBy, OWNER_UID);
  assert.ok(lock.updatedAt);
});

test('Incrementa una revisión existente', async (t) => {

  const mock = createFirestoreMock({
    lockRevision: 25,
  });

  await create(t, mock);

  assert.equal(
    mock.get(
      `${CENTER_PATH}/scheduleLocks/availability`
    ).revision,
    26
  );
});

test('Una serie incrementa una sola vez el bloqueo', async (t) => {

  const mock = createFirestoreMock({
    lockRevision: 25,
  });

  await create(t, mock, SERIES_INPUT);

  assert.equal(
    mock.get(
      `${CENTER_PATH}/scheduleLocks/availability`
    ).revision,
    26
  );
});

test('Rechaza un bloqueo corrupto sin escrituras', async (t) => {

  const mock = createFirestoreMock({
    lockRevision: -1,
  });

  await assert.rejects(
    () => create(t, mock),
    PRECONDITION
  );

  assertNoWrites(mock);
});

test('Una operación rechazada conserva la revisión', async (t) => {

  const mock = createFirestoreMock({
    lockRevision: 25,

    collections: {
      appointments: {
        existing: createExistingAppointment(),
      },
    },
  });

  await assert.rejects(
    () => create(t, mock),
    PRECONDITION
  );

  assert.equal(
    mock.get(
      `${CENTER_PATH}/scheduleLocks/availability`
    ).revision,
    25
  );

  assertNoWrites(mock);
});

test('Registra el resultado de la operación', async (t) => {

  const mock = createFirestoreMock();

  const result = await create(t, mock);

  const operation =
    mock.list('appointmentRequests')[0].data;

  assert.equal(operation.uid, OWNER_UID);

  assert.match(
    operation.fingerprint,
    /^[a-f0-9]{64}$/
  );

  assert.deepEqual(
    operation.result,
    result
  );

  assert.ok(operation.createdAt);
});

test('La cita, operación y bloqueo se escriben en la misma transacción', async (t) => {

  const mock = createFirestoreMock();

  await create(t, mock);

  const writes =
    mock.transactions[0].writes;

  assert.equal(writes.length, 4);

  assert.match(
    writes[0].ref.path,
    /\/appointments\//
  );

  assert.match(
    writes[1].ref.path,
    /\/appointmentRequests\//
  );

  assert.equal(
    writes[2].ref.path,
    `${CENTER_PATH}/scheduleLocks/availability`
  );

  assert.deepEqual(
    writes[2].options,
    { merge: true }
  );
});


// ==================================================
// TESTS DE OPTIMIZACION DE LECTURAS
// ==================================================

test('Rendimiento: consulta el paciente una sola vez', async (t) => {

  const mock = createFirestoreMock();

  const result = await create(t, mock);

  assert.equal(result.success, true);

  const patientReads =
    mock.transactions.at(-1).reads.filter(
      path => path.startsWith(
        `${CENTER_PATH}/clients/`
      )
    );

  assert.equal(patientReads.length, 1);
});

test('Rendimiento: consulta el paciente inactivo una sola vez', async (t) => {

  const mock = createFirestoreMock({
    client: {
      status: 'inactive',
    },
  });

  await assert.rejects(
    () => create(t, mock),
    PRECONDITION
  );

  const patientReads =
    mock.transactions.at(-1).reads.filter(
      path => path.startsWith(
        `${CENTER_PATH}/clients/`
      )
    );

  assert.equal(patientReads.length, 1);

  assertNoWrites(mock);
});

test('Rendimiento: consulta el servicio una sola vez', async (t) => {

  const mock = createFirestoreMock();

  const result = await create(t, mock);

  assert.equal(result.success, true);

  const serviceReads =
    mock.transactions.at(-1).reads.filter(
      path => path.startsWith(
        `${CENTER_PATH}/services/`
      )
    );

  assert.equal(serviceReads.length, 1);
});
