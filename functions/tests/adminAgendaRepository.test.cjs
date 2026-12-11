const test = require("node:test");
const assert = require("node:assert/strict");

const {
  Timestamp,
} = require("firebase-admin/firestore");

const {
  readCenterAppointments,
  MAX_APPOINTMENT_QUERY_DOCUMENTS,
  APPOINTMENT_CLIENT_READ_BATCH_SIZE,
} = require("../lib/appointments/appointmentDetailsRepository.js");

// ==================================================
// CONSTANTES
// ==================================================

const CENTER_PATH = "centers/montse-main";

const QUERY = {
  fromDateISO: "2026-12-07",
  toDateISO: "2026-12-13",
};

const CREATED_AT = Timestamp.fromDate(
  new Date("2026-12-01T09:00:00.000Z")
);

const UPDATED_AT = Timestamp.fromDate(
  new Date("2026-12-01T10:00:00.000Z")
);

// ==================================================
// DATOS DE PRUEBA
// ==================================================

function createAppointment(overrides = {}) {
  return {
    clientId: "patient-001",
    patientName: "Paciente privado",

    serviceId: "service-001",
    serviceName: "Fisioterapia",

    priceCents: 5000,
    currency: "EUR",

    dateISO: "2026-12-07",
    startTime: "09:00",
    endTime: "10:00",

    durationMinutes: 60,
    timezone: "Europe/Madrid",

    status: "confirmed",
    source: "admin",

    notes: "Observaciones privadas",

    recurrenceId: null,
    clinicalEpisodeId: null,
    clinicalSessionId: null,

    deleted: false,
    deletedAt: null,
    deletedBy: null,

    cancelledAt: null,
    cancelledBy: null,

    createdAt: CREATED_AT,
    createdBy: "owner-001",

    updatedAt: UPDATED_AT,
    updatedBy: "owner-001",

    ...overrides,
  };
}

function createClient(overrides = {}) {
  return {
    isTest: false,
    deleted: false,
    status: "active",

    name: "Paciente privado",
    phone: "600000000",
    email: "patient@example.com",

    ...overrides,
  };
}

function createSnapshot(id, data, path, exists = true) {
  return {
    id,
    exists,

    ref: {
      id,
      path,
    },

    data() {
      return exists ? data : undefined;
    },
  };
}

function appointmentDocument(id, overrides = {}) {
  return createSnapshot(
    id,
    createAppointment(overrides),
    `${CENTER_PATH}/appointments/${id}`
  );
}

function cancelledAppointment(id, overrides = {}) {
  return appointmentDocument(id, {
    status: "cancelled",
    cancelledAt: UPDATED_AT,
    cancelledBy: "owner-001",
    ...overrides,
  });
}

function deletedAppointment(id, overrides = {}) {
  return appointmentDocument(id, {
    deleted: true,
    deletedAt: UPDATED_AT,
    deletedBy: "owner-001",
    ...overrides,
  });
}

function restrictedAppointment(overrides = {}) {
  return {
    visibility: "restricted",
    dateISO: "2026-12-07",
    startTime: "09:00",
    endTime: "10:00",
    durationMinutes: 60,
    ...overrides,
  };
}

// ==================================================
// MOCK DE FIRESTORE
// ==================================================

function createFirestoreMock(options = {}) {
  const appointments = options.appointments ?? [];

  const clients = new Map(
    Object.entries(
      options.clients ?? {
        "patient-001": createClient(),
      }
    )
  );

  const reads = [];
  const queries = [];
  const clientBatches = [];
  const collections = [];
  const writes = [];

  function createQuery(name) {
    const query = {
      name,
      filters: [],
      orders: [],
      maxDocuments: null,

      where(field, operator, value) {
        this.filters.push([
          field,
          operator,
          value,
        ]);

        return this;
      },

      orderBy(field, direction) {
        this.orders.push([
          field,
          direction,
        ]);

        return this;
      },

      limit(value) {
        this.maxDocuments = value;
        return this;
      },
    };

    queries.push(query);

    return query;
  }

  function applyQuery(query) {
    assert.equal(query.name, "appointments");

    let documents = appointments.filter(
      (document) => {
        const data = document.data();

        return query.filters.every(
          ([field, operator, value]) => {
            const actual = data?.[field];

            if (actual === undefined) {
              return false;
            }

            if (operator === ">=") {
              return actual >= value;
            }

            if (operator === "<=") {
              return actual <= value;
            }

            throw new Error(
              `Operador no simulado: ${operator}`
            );
          }
        );
      }
    );

    documents.sort((first, second) => {
      for (const [field, direction] of query.orders) {
        const a = first.data()?.[field];
        const b = second.data()?.[field];

        const comparison =
          a < b ? -1 : a > b ? 1 : 0;

        if (comparison !== 0) {
          return direction === "desc"
            ? -comparison
            : comparison;
        }
      }

      return 0;
    });

    if (query.maxDocuments !== null) {
      documents = documents.slice(
        0,
        query.maxDocuments
      );
    }

    return documents;
  }

  const centerRef = {
    path: CENTER_PATH,

    collection(name) {
      collections.push(name);

      if (name === "appointments") {
        return createQuery(name);
      }

      if (name === "clients") {
        return {
          doc(id) {
            assert.equal(typeof id, "string");
            assert.match(id, /^[a-zA-Z0-9_-]+$/);

            return {
              id,
              path: `${CENTER_PATH}/clients/${id}`,
            };
          },
        };
      }

      throw new Error(
        `Colección no simulada: ${name}`
      );
    },
  };

  function rejectWrite(operation) {
    writes.push(operation);

    throw new Error(
      `Escritura inesperada: ${operation}`
    );
  }

  const transaction = {
    async get(query) {
      reads.push({
        type: "query",
        query,
      });

      if (options.queryError) {
        throw options.queryError;
      }

      return {
        docs: applyQuery(query),
      };
    },

    async getAll(...args) {
      const readOptions = args.pop();
      const references = args;

      assert.ok(references.length > 0);

      assert.deepEqual(readOptions, {
        fieldMask: [
          "isTest",
          "deleted",
        ],
      });

      const batch = {
        ids: references.map((ref) => ref.id),
        paths: references.map((ref) => ref.path),
        fieldMask: [...readOptions.fieldMask],
      };

      clientBatches.push(batch);

      reads.push({
        type: "clients",
        batch,
      });

      if (options.clientReadError) {
        throw options.clientReadError;
      }

      const snapshots = references.map((ref) => {
        const exists = clients.has(ref.id);

        const original = clients.get(ref.id);

        let projected = original;

        if (
          exists &&
          original !== null &&
          typeof original === "object" &&
          !Array.isArray(original)
        ) {
          projected = {};

          for (const field of readOptions.fieldMask) {
            if (Object.hasOwn(original, field)) {
              projected[field] = original[field];
            }
          }
        }

        return createSnapshot(
          ref.id,
          projected,
          ref.path,
          exists
        );
      });

      if (options.transformClientSnapshots) {
        return options.transformClientSnapshots(
          snapshots,
          references
        );
      }

      return snapshots;
    },

    set() {
      rejectWrite("set");
    },

    update() {
      rejectWrite("update");
    },

    delete() {
      rejectWrite("delete");
    },

    create() {
      rejectWrite("create");
    },
  };

  return {
    transaction,
    centerRef,
    clients,
    reads,
    queries,
    clientBatches,
    collections,
    writes,
  };
}


// ==================================================
// IMPORTACIONES DE AGENDA UNIFICADA
// ==================================================

const {
  readAdminAgendaData,
} = require("../lib/appointments/adminAgendaRepository.js");

const {
  readCenterAvailabilityData,
  calculateCenterAvailabilityRange,
} = require("../lib/appointments/appointmentRepository.js");

const {
  createEmptyWeeklySchedule,
} = require("../lib/schedules/weeklySchedule.js");

const NOW = new Date(
  "2026-12-06T08:00:00.000Z"
);

function createCenterSnapshot() {

  const weekly = createEmptyWeeklySchedule();

  for (const day of Object.keys(weekly)) {

    weekly[day] = {
      closed: false,
      periods: [
        {
          start: "09:00",
          end: "17:00",
        },
      ],
    };
  }

  return createSnapshot(
    "montse-main",
    {
      name: "MA Fisioterapia",
      schedule: {
        weeklyConfigured: true,
        weekly,
      },
    },
    CENTER_PATH
  );
}

// ==================================================
// AMPLIAR SIMULADOR EXISTENTE
// ==================================================

function createAgendaMock(options = {}) {

  const mock = createFirestoreMock(options);

  const originalCollection =
    mock.centerRef.collection.bind(mock.centerRef);

  const originalGet =
    mock.transaction.get.bind(mock.transaction);

  const queryReads = [];

  mock.centerRef.collection = function(name) {

    if (
      name === "specialSchedules" ||
      name === "vacations"
    ) {

      return {
        name,

        where() {
          return this;
        },

        orderBy() {
          return this;
        },
      };
    }

    const result = originalCollection(name);

    if (name === "appointments") {

      result.select = function(...fields) {
        this.projection = fields;
        return this;
      };
    }

    return result;
  };

  mock.transaction.get = async function(query) {

    queryReads.push(query.name);

    if (query.name === "specialSchedules") {

      return {
        docs: options.specialSchedules ?? [],
      };
    }

    if (query.name === "vacations") {

      return {
        docs: options.vacations ?? [],
      };
    }

    return originalGet(query);
  };

  return {
    ...mock,
    queryReads,
    centerSnapshot: createCenterSnapshot(),
  };
}

async function readAgenda(
  mock,
  role = "owner",
  query = QUERY
) {

  return readAdminAgendaData(
    mock.transaction,
    mock.centerRef,
    mock.centerSnapshot,
    role,
    query
  );
}

function countQueries(mock, name) {

  return mock.queryReads.filter(
    (item) => item === name
  ).length;
}

// ==================================================
// CONSULTAS Y RENDIMIENTO
// ==================================================

test("Agenda consulta las citas exactamente una vez", async () => {

  const mock = createAgendaMock({
    appointments: [
      appointmentDocument("appointment-001"),
    ],
  });

  const result = await readAgenda(mock);

  assert.equal(result.appointments.length, 1);

  assert.equal(
    result.availabilityData.appointments.length,
    1
  );

  assert.equal(countQueries(mock, "appointments"), 1);
  assert.equal(countQueries(mock, "specialSchedules"), 1);
  assert.equal(countQueries(mock, "vacations"), 1);

  assert.equal(mock.queryReads.length, 3);
  assert.equal(mock.writes.length, 0);
});

test("Agenda vacia no consulta pacientes", async () => {

  const mock = createAgendaMock();

  const result = await readAgenda(mock);

  assert.deepEqual(result.appointments, []);

  assert.deepEqual(
    result.availabilityData.appointments,
    []
  );

  assert.equal(mock.clientBatches.length, 0);
  assert.equal(countQueries(mock, "appointments"), 1);
});

test("Agenda reutiliza la lectura de pacientes repetidos", async () => {

  const mock = createAgendaMock({
    appointments: [
      appointmentDocument("appointment-001"),
      appointmentDocument("appointment-002", {
        startTime: "10:00",
        endTime: "11:00",
      }),
    ],
  });

  const result = await readAgenda(mock);

  assert.equal(result.appointments.length, 2);
  assert.equal(mock.clientBatches.length, 1);

  assert.deepEqual(
    mock.clientBatches[0].ids,
    ["patient-001"]
  );

  assert.deepEqual(
    mock.clientBatches[0].fieldMask,
    ["isTest", "deleted"]
  );
});

// ==================================================
// PERMISOS
// ==================================================

test("Owner recibe citas completas", async () => {

  const mock = createAgendaMock({
    appointments: [
      appointmentDocument("appointment-001"),
    ],
  });

  const result = await readAgenda(mock, "owner");

  assert.equal(
    result.appointments[0].visibility,
    "full"
  );
});

test("Developer recibe ocupacion restringida de pacientes reales", async () => {

  const mock = createAgendaMock({
    appointments: [
      appointmentDocument("appointment-001"),
    ],
  });

  const result = await readAgenda(mock, "developer");

  assert.deepEqual(
    result.appointments,
    [restrictedAppointment()]
  );

  assert.equal(
    result.availabilityData.appointments.length,
    1
  );
});

test("Developer recibe citas completas de pacientes de prueba", async () => {

  const mock = createAgendaMock({
    appointments: [
      appointmentDocument("appointment-001"),
    ],

    clients: {
      "patient-001": createClient({
        isTest: true,
      }),
    },
  });

  const result = await readAgenda(mock, "developer");

  assert.equal(
    result.appointments[0].visibility,
    "full"
  );
});

test("Developer no obtiene acceso mediante isTest de la cita", async () => {

  const mock = createAgendaMock({
    appointments: [
      appointmentDocument("appointment-001", {
        isTest: true,
      }),
    ],
  });

  const result = await readAgenda(mock, "developer");

  assert.deepEqual(
    result.appointments,
    [restrictedAppointment()]
  );
});

test("Agenda rechaza roles no autorizados antes de consultar", async () => {

  const mock = createAgendaMock();

  await assert.rejects(
    () => readAgenda(mock, "patient"),
    {
      code: "permission-denied",
    }
  );

  assert.equal(mock.queryReads.length, 0);
  assert.equal(mock.clientBatches.length, 0);
});

// ==================================================
// DISPONIBILIDAD
// ==================================================

test("Una cita confirmada ocupa su horario", async () => {

  const mock = createAgendaMock({
    appointments: [
      appointmentDocument("appointment-001"),
    ],
  });

  const result = await readAgenda(mock);

  const days = calculateCenterAvailabilityRange(
    result.availabilityData,
    QUERY,
    NOW
  );

  const slot = days[0].slots.find(
    (item) => item.startTime === "09:00"
  );

  assert.equal(slot.status, "occupied");
});

test("Una cita cancelada aparece pero no ocupa horario", async () => {

  const mock = createAgendaMock({
    appointments: [
      cancelledAppointment("appointment-001"),
    ],
  });

  const result = await readAgenda(mock);

  assert.equal(result.appointments.length, 1);

  assert.equal(
    result.appointments[0].status,
    "cancelled"
  );

  const days = calculateCenterAvailabilityRange(
    result.availabilityData,
    QUERY,
    NOW
  );

  const slot = days[0].slots.find(
    (item) => item.startTime === "09:00"
  );

  assert.equal(slot.status, "available");
});

test("Una cita eliminada no aparece ni ocupa horario", async () => {

  const mock = createAgendaMock({
    appointments: [
      deletedAppointment("appointment-001"),
    ],
  });

  const result = await readAgenda(mock);

  assert.deepEqual(result.appointments, []);

  const days = calculateCenterAvailabilityRange(
    result.availabilityData,
    QUERY,
    NOW
  );

  const slot = days[0].slots.find(
    (item) => item.startTime === "09:00"
  );

  assert.equal(slot.status, "available");
});

// ==================================================
// LIMITES
// ==================================================

test("Agenda rechaza intervalos superiores a 42 dias", async () => {

  const mock = createAgendaMock();

  await assert.rejects(
    () => readAgenda(mock, "owner", {
      fromDateISO: "2026-12-01",
      toDateISO: "2027-02-01",
    }),
    {
      code: "invalid-argument",
    }
  );

  assert.equal(mock.queryReads.length, 0);
});

test("Agenda rechaza mas de 2000 documentos", async () => {

  const mock = createAgendaMock({
    appointments: Array.from(
      {
        length: MAX_APPOINTMENT_QUERY_DOCUMENTS + 1,
      },
      (_, index) =>
        appointmentDocument(`appointment-${index}`)
    ),
  });

  await assert.rejects(
    () => readAgenda(mock),
    {
      code: "resource-exhausted",
    }
  );

  assert.equal(countQueries(mock, "appointments"), 1);
  assert.equal(mock.clientBatches.length, 0);
});

// ==================================================
// EQUIVALENCIA CON CONSULTAS ANTERIORES
// ==================================================

for (const role of ["owner", "developer"]) {

  test(`Agenda unificada equivalente a consultas anteriores: ${role}`, async () => {

    const options = {

      appointments: [
        appointmentDocument("appointment-001"),

        appointmentDocument("appointment-002", {
          clientId: "patient-002",
          startTime: "10:00",
          endTime: "11:00",
        }),

        cancelledAppointment("appointment-003", {
          startTime: "11:00",
          endTime: "12:00",
        }),

        deletedAppointment("appointment-004", {
          startTime: "12:00",
          endTime: "13:00",
        }),
      ],

      clients: {
        "patient-001": createClient(),

        "patient-002": createClient({
          isTest: true,
        }),
      },
    };

    const unifiedMock = createAgendaMock(options);
    const legacyMock = createAgendaMock(options);

    const unified = await readAgenda(
      unifiedMock,
      role
    );

    const legacyAppointments =
      await readCenterAppointments(
        legacyMock.transaction,
        legacyMock.centerRef,
        role,
        QUERY
      );

    const legacyAvailability =
      await readCenterAvailabilityData(
        legacyMock.transaction,
        legacyMock.centerRef,
        legacyMock.centerSnapshot,
        QUERY
      );

    assert.deepEqual(
      unified.appointments,
      legacyAppointments
    );

    assert.deepEqual(
      unified.availabilityData,
      legacyAvailability
    );

    assert.deepEqual(
      calculateCenterAvailabilityRange(
        unified.availabilityData,
        QUERY,
        NOW
      ),

      calculateCenterAvailabilityRange(
        legacyAvailability,
        QUERY,
        NOW
      )
    );

    assert.equal(
      countQueries(unifiedMock, "appointments"),
      1
    );

    assert.equal(
      countQueries(legacyMock, "appointments"),
      2
    );

    assert.equal(unifiedMock.writes.length, 0);
  });
}


// ==================================================
// VALIDACION FINAL DE HORARIOS Y VACACIONES
// ==================================================

function createAgendaSpecialSchedule(
  dateISO = "2026-12-08",
  overrides = {}
) {

  return createSnapshot(
    dateISO,
    {
      dateISO,
      closed: true,
      periods: [],
      reason: "Motivo especial privado",
      ...overrides,
    },
    `${CENTER_PATH}/specialSchedules/${dateISO}`
  );
}

function createAgendaVacation(overrides = {}) {

  return createSnapshot(
    "ABCDEFGHIJKLMNOPQRST",
    {
      startDateISO: "2026-12-10",
      endDateISO: "2026-12-11",
      reason: "Motivo vacaciones privado",
      ...overrides,
    },
    `${CENTER_PATH}/vacations/ABCDEFGHIJKLMNOPQRST`
  );
}

test("Agenda aplica un horario especial de cierre", async () => {

  const mock = createAgendaMock({
    specialSchedules: [
      createAgendaSpecialSchedule(),
    ],
  });

  const result = await readAgenda(mock);

  const days = calculateCenterAvailabilityRange(
    result.availabilityData,
    QUERY,
    NOW
  );

  const day = days.find(
    (item) => item.dateISO === "2026-12-08"
  );

  assert.equal(day.source, "special");
  assert.equal(day.closed, true);
  assert.deepEqual(day.slots, []);
});

test("Agenda aplica las vacaciones a todo su intervalo", async () => {

  const mock = createAgendaMock({
    vacations: [
      createAgendaVacation(),
    ],
  });

  const result = await readAgenda(mock);

  const days = calculateCenterAvailabilityRange(
    result.availabilityData,
    QUERY,
    NOW
  );

  for (const dateISO of [
    "2026-12-10",
    "2026-12-11",
  ]) {

    const day = days.find(
      (item) => item.dateISO === dateISO
    );

    assert.equal(day.source, "vacation");
    assert.equal(day.closed, true);
    assert.deepEqual(day.slots, []);
  }
});

test("Agenda prioriza vacaciones sobre horarios especiales", async () => {

  const mock = createAgendaMock({

    specialSchedules: [
      createAgendaSpecialSchedule(
        "2026-12-10",
        {
          closed: false,
          periods: [
            {
              start: "09:00",
              end: "14:00",
            },
          ],
        }
      ),
    ],

    vacations: [
      createAgendaVacation(),
    ],
  });

  const result = await readAgenda(mock);

  const days = calculateCenterAvailabilityRange(
    result.availabilityData,
    QUERY,
    NOW
  );

  const day = days.find(
    (item) => item.dateISO === "2026-12-10"
  );

  assert.equal(day.source, "vacation");
  assert.equal(day.closed, true);
  assert.deepEqual(day.slots, []);
});

for (const role of ["owner", "developer"]) {

  test(`Agenda conserva disponibilidad con horarios especiales y vacaciones: ${role}`, async () => {

    const options = {

      appointments: [
        appointmentDocument("appointment-001"),
      ],

      specialSchedules: [
        createAgendaSpecialSchedule(),
      ],

      vacations: [
        createAgendaVacation(),
      ],
    };

    const unifiedMock = createAgendaMock(options);
    const legacyMock = createAgendaMock(options);

    const unified = await readAgenda(
      unifiedMock,
      role
    );

    const legacyAppointments =
      await readCenterAppointments(
        legacyMock.transaction,
        legacyMock.centerRef,
        role,
        QUERY
      );

    const legacyAvailability =
      await readCenterAvailabilityData(
        legacyMock.transaction,
        legacyMock.centerRef,
        legacyMock.centerSnapshot,
        QUERY
      );

    assert.deepEqual(
      unified.appointments,
      legacyAppointments
    );

    assert.deepEqual(
      unified.availabilityData,
      legacyAvailability
    );

    assert.deepEqual(
      calculateCenterAvailabilityRange(
        unified.availabilityData,
        QUERY,
        NOW
      ),

      calculateCenterAvailabilityRange(
        legacyAvailability,
        QUERY,
        NOW
      )
    );

    assert.equal(
      countQueries(unifiedMock, "appointments"),
      1
    );

    assert.equal(
      countQueries(legacyMock, "appointments"),
      2
    );
  });
}
