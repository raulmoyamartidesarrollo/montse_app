const assert = require('node:assert/strict');

const {
  FieldPath,
  FieldValue,
  Timestamp,
} = require('firebase-admin/firestore');

const {
  createAppointments,
} = require('../../lib/appointments/appointmentCreation.js');

const {
  createEmptyWeeklySchedule,
} = require('../../lib/schedules/weeklySchedule.js');

const {
  previewAppointmentSeries,
} = require('../../lib/appointments/appointmentSeries.js');

const {
  resolveAppointmentManagementRole,
} = require('../../lib/appointments/appointmentAccess.js');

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

  function createDocumentReference(path) {

    return {
      kind: 'document',
      id: path.split('/').pop(),
      path,

      collection(name) {
        return createQuery(
          name,
          `${path}/${name}`
        );
      },

      async get() {
        return createSnapshot(
          path,
          documents.get(path)
        );
      },
    };
  }

  function createQuery(
    name,
    collectionPath = `${CENTER_PATH}/${name}`
  ) {

    return {

      kind: 'query',
      name,
      collectionPath,
      filters: [],
      orders: [],
      projection: null,
      limitCount: null,
      startAfterValues: null,
      startAfterDocument: null,

      async get() {
        return applyQuery(this);
      },

      doc(id) {

        const documentId =
          id ?? `generated-${++nextId}`;

        return createDocumentReference(
          `${collectionPath}/${documentId}`
        );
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

      limit(count) {

        assert.ok(
          Number.isSafeInteger(count) &&
          count > 0,
          'Límite de consulta no válido'
        );

        this.limitCount = count;

        return this;
      },

      startAfter(...values) {

        assert.ok(
          this.orders.length > 0,
          'El cursor requiere una ordenación'
        );

        if (
          values.length === 1 &&
          values[0] !== null &&
          typeof values[0] === 'object' &&
          typeof values[0].data === 'function' &&
          typeof values[0].id === 'string'
        ) {

          const snapshot = values[0];

          assert.equal(snapshot.exists, true);

          assert.equal(
            snapshot.ref.path,
            `${this.collectionPath}/${snapshot.id}`,
            'El cursor pertenece a otra coleccion'
          );

          this.startAfterDocument = {
            id: snapshot.id,
            data: snapshot.data(),
          };

          this.startAfterValues = null;

          return this;
        }

        assert.equal(
          values.length,
          this.orders.length,
          'El cursor debe coincidir con los campos de ordenación'
        );

        this.startAfterDocument = null;
        this.startAfterValues = values;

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

  function compareQueryValues(first, second) {

    if (
      first instanceof Timestamp &&
      second instanceof Timestamp
    ) {

      if (first.seconds !== second.seconds) {
        return first.seconds < second.seconds
          ? -1
          : 1;
      }

      if (first.nanoseconds !== second.nanoseconds) {
        return first.nanoseconds < second.nanoseconds
          ? -1
          : 1;
      }

      return 0;
    }

    return first < second
      ? -1
      : first > second
        ? 1
        : 0;
  }

  function applyQuery(query) {

    const prefix = `${query.collectionPath}/`;

    let entries = [...documents.entries()]
      .filter(([path]) =>
        path.startsWith(prefix) &&
        !path.slice(prefix.length).includes('/')
      )
      .map(([path, data]) => ({
        path,
        id: path.slice(prefix.length),
        data,
      }));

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

    const effectiveOrders = [...query.orders];

    if (
      effectiveOrders.length > 0 &&
      !effectiveOrders.some(
        ([field]) => field === '__name__'
      )
    ) {
      effectiveOrders.push([
        '__name__',
        effectiveOrders.at(-1)[1] ?? 'asc',
      ]);
    }

    entries.sort((first, second) => {

      for (const [field, direction] of effectiveOrders) {

        const a = getField(first, field);
        const b = getField(second, field);

        const comparison =
          compareQueryValues(a, b);

        if (comparison !== 0) {

          return direction === 'desc'
            ? -comparison
            : comparison;
        }
      }

      return 0;
    });

    if (query.startAfterDocument !== null) {

      entries = entries.filter((document) => {

        for (const [field, direction] of effectiveOrders) {

          const actual = getField(document, field);

          const expected = getField(
            query.startAfterDocument,
            field
          );

          const comparison = compareQueryValues(
            actual,
            expected
          );

          const orderedComparison =
            direction === 'desc'
              ? -comparison
              : comparison;

          if (orderedComparison !== 0) {
            return orderedComparison > 0;
          }
        }

        return false;
      });
    }

    if (query.startAfterValues !== null) {

      entries = entries.filter((document) => {

        for (
          let index = 0;
          index < query.orders.length;
          index += 1
        ) {

          const [field, direction] =
            query.orders[index];

          const actual =
            getField(document, field);

          const expected =
            query.startAfterValues[index];

          const comparison =
            compareQueryValues(actual, expected);

          const orderedComparison =
            direction === 'desc'
              ? -comparison
              : comparison;

          if (orderedComparison !== 0) {
            return orderedComparison > 0;
          }
        }

        // Excluir el propio documento del cursor.
        return false;
      });
    }

    if (query.limitCount !== null) {

      entries = entries.slice(
        0,
        query.limitCount
      );
    }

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

  // ------------------------------------------------
  // ACTUALIZACIONES CON NOTACION DE PUNTOS
  // ------------------------------------------------

  function applyDocumentUpdate(document, updates) {

    const result = { ...document };

    for (const [field, value] of Object.entries(updates)) {

      const segments = field.split('.');

      assert.ok(
        segments.every((segment) => segment.length > 0),
        `Ruta de campo no válida: ${field}`
      );

      let target = result;

      for (const segment of segments.slice(0, -1)) {

        const current = target[segment];

        assert.ok(
          current === undefined ||
          (
            current !== null &&
            typeof current === 'object' &&
            !Array.isArray(current) &&
            (
              Object.getPrototypeOf(current) === Object.prototype ||
              Object.getPrototypeOf(current) === null
            )
          ),
          `Campo anidado no válido: ${field}`
        );

        target[segment] = {
          ...(current ?? {}),
        };

        target = target[segment];
      }

      target[segments.at(-1)] = value;
    }

    return result;
  }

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

      update(ref, data) {

        writes.push({
          type: 'update',
          ref,
          data,
        });

        return this;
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

          } else if (write.type === 'update') {

            assert.ok(
              pending.has(path),
              `Documento inexistente: ${path}`
            );

            pending.set(
              path,
              applyDocumentUpdate(
                pending.get(path),
                write.data
              )
            );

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

        const commitTimestamp = Timestamp.now();

        function resolveServerTimestamps(data) {

          if (
            data instanceof FieldValue &&
            data.isEqual(FieldValue.serverTimestamp())
          ) {
            return commitTimestamp;
          }

          if (Array.isArray(data)) {
            return data.map(resolveServerTimestamps);
          }

          if (
            data !== null &&
            typeof data === 'object' &&
            (
              Object.getPrototypeOf(data) === Object.prototype ||
              Object.getPrototypeOf(data) === null
            )
          ) {
            return Object.fromEntries(
              Object.entries(data).map(([key, value]) => [
                key,
                resolveServerTimestamps(value),
              ])
            );
          }

          return data;
        }

        documents.clear();

        for (const [path, data] of pending) {
          documents.set(
            path,
            resolveServerTimestamps(data)
          );
        }
      },
    };

    transactions.push(transaction);

    return transaction;
  }

  async function runOperation(operation, input) {

    const transaction =
      createTransaction();

    const result = await operation(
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

  async function previewSeries(input, now = new Date()) {

    const transaction =
      createTransaction();

    const [
      userSnapshot,
      centerSnapshot,
    ] = await Promise.all([
      transaction.get(userRef),
      transaction.get(centerRef),
    ]);

    const role =
      resolveAppointmentManagementRole(
        uid,
        CENTER_ID,
        userSnapshot.data(),
        centerSnapshot.data()
      );

    const result =
      await previewAppointmentSeries(
        transaction,
        centerRef,
        centerSnapshot,
        role,
        input,
        now
      );

    assert.equal(
      transaction.writes.length,
      0,
      'La previsualización no debe realizar escrituras'
    );

    return result;
  }

  async function run(input) {

    return runOperation(
      createAppointments,
      input
    );
  }

  const firestore = {

    collection(name) {
      return createQuery(name, name);
    },

    async runTransaction(operation) {

      const transaction = createTransaction();

      const result = await operation(transaction);

      transaction.commit();

      return result;
    },
  };

  return {
    uid,
    put,
    get,
    remove,
    list,
    firestore,
    run,
    runOperation,
    previewSeries,
    transactions,
  };
}



// ==================================================
// CITA COMPLETA PARA PRUEBAS DE EDICIÓN
// ==================================================

function createFullAppointment(overrides = {}) {

  const timestamp = Timestamp.fromDate(
    new Date('2026-11-25T10:00:00Z')
  );

  const appointment = {

    ...createExistingAppointment(),

    clientId: BASE_INPUT.clientId,
    patientName: 'Paciente Prueba',

    serviceId: BASE_INPUT.serviceId,
    serviceName: 'Fisioterapia',

    priceCents: 5000,
    currency: 'EUR',

    durationMinutes: 60,
    timezone: 'Europe/Madrid',

    source: 'admin',
    notes: BASE_INPUT.notes,

    recurrenceId: null,

    clinicalEpisodeId: null,
    clinicalSessionId: null,

    deletedAt: null,
    deletedBy: null,

    cancelledAt: null,
    cancelledBy: null,

    createdAt: timestamp,
    createdBy: OWNER_UID,

    updatedAt: timestamp,
    updatedBy: OWNER_UID,

    ...overrides,
  };

  if (appointment.deleted === true) {

    appointment.deletedAt =
      appointment.deletedAt ?? timestamp;

    appointment.deletedBy =
      appointment.deletedBy ?? OWNER_UID;
  }

  if (appointment.status === 'cancelled') {

    appointment.cancelledAt =
      appointment.cancelledAt ?? timestamp;

    appointment.cancelledBy =
      appointment.cancelledBy ?? OWNER_UID;
  }

  return appointment;
}

module.exports = {
  CENTER_ID,
  CENTER_PATH,
  OWNER_UID,
  DEVELOPER_UID,
  NOW,
  BASE_INPUT,
  SERIES_INPUT,
  SERIES_DATES,
  INVALID,
  PRECONDITION,
  DENIED,
  createWeeklySchedule,
  createClient,
  createService,
  createExistingAppointment,
  createFullAppointment,
  createFirestoreMock,
};
