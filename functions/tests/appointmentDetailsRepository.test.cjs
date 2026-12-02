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

async function readAppointments(
  mock,
  role = "owner",
  query = QUERY
) {
  return readCenterAppointments(
    mock.transaction,
    mock.centerRef,
    role,
    query
  );
}

// ==================================================
// CONSTANTES Y CONSULTAS
// ==================================================

test("Límite máximo de 2000 citas", () => {
  assert.equal(
    MAX_APPOINTMENT_QUERY_DOCUMENTS,
    2000
  );
});

test("Tamaño máximo de lote de 100 pacientes", () => {
  assert.equal(
    APPOINTMENT_CLIENT_READ_BATCH_SIZE,
    100
  );
});

test("Consulta la colección y el intervalo correctos", async () => {
  const mock = createFirestoreMock();

  await readAppointments(mock);

  assert.equal(mock.queries.length, 1);

  const query = mock.queries[0];

  assert.equal(query.name, "appointments");

  assert.deepEqual(query.filters, [
    ["dateISO", ">=", QUERY.fromDateISO],
    ["dateISO", "<=", QUERY.toDateISO],
  ]);

  assert.deepEqual(query.orders, [
    ["dateISO", "asc"],
  ]);

  assert.equal(query.maxDocuments, 2001);
});

test("Agenda vacía no recupera pacientes", async () => {
  const mock = createFirestoreMock();

  assert.deepEqual(
    await readAppointments(mock),
    []
  );

  assert.equal(mock.clientBatches.length, 0);
  assert.equal(mock.reads.length, 1);
});

test("Incluye ambos extremos del intervalo", async () => {
  const mock = createFirestoreMock({
    appointments: [
      appointmentDocument("before", {
        dateISO: "2026-12-06",
      }),

      appointmentDocument("first", {
        dateISO: "2026-12-07",
      }),

      appointmentDocument("last", {
        dateISO: "2026-12-13",
      }),

      appointmentDocument("after", {
        dateISO: "2026-12-14",
      }),
    ],
  });

  const result = await readAppointments(mock);

  assert.deepEqual(
    result.map((item) => item.id),
    ["first", "last"]
  );
});

test("Permite consultar un único día", async () => {
  const mock = createFirestoreMock({
    appointments: [
      appointmentDocument("first"),
      appointmentDocument("second", {
        dateISO: "2026-12-08",
      }),
    ],
  });

  const result = await readAppointments(
    mock,
    "owner",
    {
      fromDateISO: "2026-12-07",
      toDateISO: "2026-12-07",
    }
  );

  assert.deepEqual(
    result.map((item) => item.id),
    ["first"]
  );
});

test("Permite intervalo máximo de 42 días", async () => {
  const mock = createFirestoreMock();

  assert.deepEqual(
    await readAppointments(
      mock,
      "owner",
      {
        fromDateISO: "2026-12-01",
        toDateISO: "2027-01-11",
      }
    ),
    []
  );
});

// ==================================================
// VALIDACIÓN PREVIA A LAS LECTURAS
// ==================================================

const invalidQueries = [
  null,
  undefined,
  {},
  [],
  {
    fromDateISO: "2026-12-13",
    toDateISO: "2026-12-07",
  },
  {
    fromDateISO: "2026-02-30",
    toDateISO: "2026-03-01",
  },
  {
    fromDateISO: "2026-12-01",
    toDateISO: "2027-01-12",
  },
  {
    ...QUERY,
    role: "owner",
  },
];

invalidQueries.forEach((query, index) => {
  test(`Consulta inválida ${index + 1} sin lecturas`, async () => {
    const mock = createFirestoreMock();

    await assert.rejects(
      readCenterAppointments(
        mock.transaction,
        mock.centerRef,
        "owner",
        query
      ),
      { code: "invalid-argument" }
    );

    assert.equal(mock.reads.length, 0);
    assert.equal(mock.collections.length, 0);
  });
});

const invalidRoles = [
  "patient",
  "client",
  "admin",
  "worker",
  "OWNER",
  "",
  null,
  undefined,
  {},
];

invalidRoles.forEach((role, index) => {
  test(`Rol inválido ${index + 1} sin lecturas`, async () => {
    const mock = createFirestoreMock();

    await assert.rejects(
      readCenterAppointments(
        mock.transaction,
        mock.centerRef,
        role,
        QUERY
      ),
      { code: "permission-denied" }
    );

    assert.equal(mock.reads.length, 0);
    assert.equal(mock.collections.length, 0);
  });
});

// ==================================================
// PERMISOS OWNER Y DEVELOPER
// ==================================================

for (const status of ["active", "inactive"]) {
  for (const isTest of [true, false]) {
    for (const role of ["owner", "developer"]) {
      test(
        `${role}: paciente ${status}, isTest=${isTest}`,
        async () => {
          const mock = createFirestoreMock({
            appointments: [
              appointmentDocument("appointment-001"),
            ],

            clients: {
              "patient-001": createClient({
                status,
                isTest,
              }),
            },
          });

          const result = await readAppointments(
            mock,
            role
          );

          assert.equal(result.length, 1);

          if (role === "owner" || isTest) {
            assert.equal(result[0].visibility, "full");
            assert.equal(result[0].id, "appointment-001");
            assert.equal(result[0].clientId, "patient-001");
            assert.equal(result[0].priceCents, 5000);
          } else {
            assert.deepEqual(
              result[0],
              restrictedAppointment()
            );
          }
        }
      );
    }
  }
}

test("Developer recibe citas completas y restringidas conjuntamente", async () => {
  const mock = createFirestoreMock({
    appointments: [
      appointmentDocument("real-appointment"),

      appointmentDocument("test-appointment", {
        clientId: "patient-test",
        startTime: "10:00",
        endTime: "11:00",
      }),
    ],

    clients: {
      "patient-001": createClient(),

      "patient-test": createClient({
        isTest: true,
      }),
    },
  });

  const result = await readAppointments(
    mock,
    "developer"
  );

  assert.equal(result.length, 2);

  assert.deepEqual(
    result[0],
    restrictedAppointment()
  );

  assert.equal(result[1].visibility, "full");
  assert.equal(result[1].id, "test-appointment");
});

// ==================================================
// PRIVACIDAD
// ==================================================

test("La cita restringida contiene exactamente cinco campos", async () => {
  const mock = createFirestoreMock({
    appointments: [
      appointmentDocument("private-appointment", {
        patientName: "PRIVATE_PATIENT",
        serviceName: "PRIVATE_SERVICE",
        notes: "PRIVATE_NOTES",
        recurrenceId: "private-series",
        clinicalEpisodeId: "private-episode",
        clinicalSessionId: "private-session",
      }),
    ],
  });

  const result = await readAppointments(
    mock,
    "developer"
  );

  assert.deepEqual(result, [
    restrictedAppointment(),
  ]);

  assert.equal(
    Object.keys(result[0]).length,
    5
  );

  assert.equal(
    JSON.stringify(result).includes("PRIVATE_"),
    false
  );
});

test("No confía en isTest almacenado en la cita", async () => {
  const mock = createFirestoreMock({
    appointments: [
      appointmentDocument("appointment-001", {
        isTest: true,
        patientIsTest: true,
      }),
    ],

    clients: {
      "patient-001": createClient({
        isTest: false,
      }),
    },
  });

  assert.deepEqual(
    await readAppointments(mock, "developer"),
    [restrictedAppointment()]
  );
});

test("Usa isTest actual aunque la cita indique lo contrario", async () => {
  const mock = createFirestoreMock({
    appointments: [
      appointmentDocument("appointment-001", {
        isTest: false,
      }),
    ],

    clients: {
      "patient-001": createClient({
        isTest: true,
      }),
    },
  });

  const result = await readAppointments(
    mock,
    "developer"
  );

  assert.equal(result[0].visibility, "full");
  assert.equal(Object.hasOwn(result[0], "isTest"), false);
});

test("Developer pierde acceso al convertir paciente en real", async () => {
  const mock = createFirestoreMock({
    appointments: [
      appointmentDocument("appointment-001"),
    ],

    clients: {
      "patient-001": createClient({
        isTest: true,
      }),
    },
  });

  const first = await readAppointments(
    mock,
    "developer"
  );

  assert.equal(first[0].visibility, "full");

  mock.clients.set(
    "patient-001",
    createClient({ isTest: false })
  );

  const second = await readAppointments(
    mock,
    "developer"
  );

  assert.deepEqual(second, [
    restrictedAppointment(),
  ]);

  assert.equal(mock.clientBatches.length, 2);
});

// ==================================================
// PACIENTES INEXISTENTES O ELIMINADOS
// ==================================================

for (const role of ["owner", "developer"]) {
  test(`${role}: paciente inexistente conserva ocupación`, async () => {
    const mock = createFirestoreMock({
      appointments: [
        appointmentDocument("appointment-001"),
      ],

      clients: {},
    });

    assert.deepEqual(
      await readAppointments(mock, role),
      [restrictedAppointment()]
    );
  });

  test(`${role}: paciente eliminado conserva ocupación`, async () => {
    const mock = createFirestoreMock({
      appointments: [
        appointmentDocument("appointment-001"),
      ],

      clients: {
        "patient-001": createClient({
          isTest: true,
          deleted: true,
        }),
      },
    });

    assert.deepEqual(
      await readAppointments(mock, role),
      [restrictedAppointment()]
    );
  });

  test(`${role}: deleted inconsistente restringe información`, async () => {
    const mock = createFirestoreMock({
      appointments: [
        appointmentDocument("appointment-001"),
      ],

      clients: {
        "patient-001": createClient({
          isTest: true,
          deleted: "false",
        }),
      },
    });

    assert.deepEqual(
      await readAppointments(mock, role),
      [restrictedAppointment()]
    );
  });
}

test("Developer pierde acceso al eliminar un paciente de prueba", async () => {
  const mock = createFirestoreMock({
    appointments: [
      appointmentDocument("appointment-001"),
    ],

    clients: {
      "patient-001": createClient({
        isTest: true,
      }),
    },
  });

  const first = await readAppointments(
    mock,
    "developer"
  );

  assert.equal(first[0].visibility, "full");

  mock.clients.set(
    "patient-001",
    createClient({
      isTest: true,
      deleted: true,
    })
  );

  assert.deepEqual(
    await readAppointments(mock, "developer"),
    [restrictedAppointment()]
  );
});

// ==================================================
// REFERENCIAS INVÁLIDAS
// ==================================================

const invalidClientIds = [
  undefined,
  null,
  "",
  " ",
  "patient/001",
  "../patient",
  "__reserved__",
  "a".repeat(129),
  123,
  {},
];

invalidClientIds.forEach((clientId, index) => {
  test(`Referencia inválida ${index + 1} conserva ocupación`, async () => {
    const mock = createFirestoreMock({
      appointments: [
        appointmentDocument("appointment-001", {
          clientId,
        }),
      ],
    });

    assert.deepEqual(
      await readAppointments(mock),
      [restrictedAppointment()]
    );

    assert.equal(mock.clientBatches.length, 0);
  });
});

// ==================================================
// CITAS CANCELADAS Y ELIMINADAS
// ==================================================

test("Owner puede consultar citas canceladas", async () => {
  const mock = createFirestoreMock({
    appointments: [
      cancelledAppointment("cancelled-001"),
    ],
  });

  const result = await readAppointments(mock);

  assert.equal(result.length, 1);
  assert.equal(result[0].visibility, "full");
  assert.equal(result[0].status, "cancelled");
});

test("Developer no recibe citas canceladas de pacientes reales", async () => {
  const mock = createFirestoreMock({
    appointments: [
      cancelledAppointment("cancelled-001"),
    ],
  });

  assert.deepEqual(
    await readAppointments(mock, "developer"),
    []
  );
});

test("Developer puede consultar citas canceladas de prueba", async () => {
  const mock = createFirestoreMock({
    appointments: [
      cancelledAppointment("cancelled-001"),
    ],

    clients: {
      "patient-001": createClient({
        isTest: true,
      }),
    },
  });

  const result = await readAppointments(
    mock,
    "developer"
  );

  assert.equal(result.length, 1);
  assert.equal(result[0].visibility, "full");
  assert.equal(result[0].status, "cancelled");
});

test("Cita cancelada sin paciente no aparece", async () => {
  const mock = createFirestoreMock({
    appointments: [
      cancelledAppointment("cancelled-001"),
    ],

    clients: {},
  });

  assert.deepEqual(
    await readAppointments(mock),
    []
  );
});

for (const role of ["owner", "developer"]) {
  test(`${role}: citas eliminadas excluidas`, async () => {
    const mock = createFirestoreMock({
      appointments: [
        deletedAppointment("deleted-001"),
      ],

      clients: {
        "patient-001": createClient({
          isTest: true,
        }),
      },
    });

    assert.deepEqual(
      await readAppointments(mock, role),
      []
    );

    assert.equal(mock.clientBatches.length, 0);
  });
}

test("Cita cancelada y eliminada queda excluida", async () => {
  const mock = createFirestoreMock({
    appointments: [
      deletedAppointment("deleted-001", {
        status: "cancelled",
        cancelledAt: UPDATED_AT,
        cancelledBy: "owner-001",
      }),
    ],
  });

  assert.deepEqual(
    await readAppointments(mock),
    []
  );

  assert.equal(mock.clientBatches.length, 0);
});

// ==================================================
// OPTIMIZACIÓN DE LECTURAS
// ==================================================

test("Recupera una sola vez cada paciente", async () => {
  const mock = createFirestoreMock({
    appointments: [
      appointmentDocument("appointment-001"),

      appointmentDocument("appointment-002", {
        startTime: "10:00",
        endTime: "11:00",
      }),

      appointmentDocument("appointment-003", {
        dateISO: "2026-12-08",
      }),
    ],
  });

  const result = await readAppointments(mock);

  assert.equal(result.length, 3);
  assert.equal(mock.clientBatches.length, 1);

  assert.deepEqual(
    mock.clientBatches[0].ids,
    ["patient-001"]
  );
});

test("No recupera pacientes de citas eliminadas", async () => {
  const mock = createFirestoreMock({
    appointments: [
      appointmentDocument("active-001"),

      deletedAppointment("deleted-001", {
        clientId: "deleted-patient",
      }),
    ],
  });

  await readAppointments(mock);

  assert.deepEqual(
    mock.clientBatches[0].ids,
    ["patient-001"]
  );
});

test("Recupera únicamente isTest y deleted", async () => {
  const mock = createFirestoreMock({
    appointments: [
      appointmentDocument("appointment-001"),
    ],
  });

  await readAppointments(mock);

  assert.deepEqual(
    mock.clientBatches[0].fieldMask,
    ["isTest", "deleted"]
  );
});

test("Consulta pacientes dentro del mismo centro", async () => {
  const mock = createFirestoreMock({
    appointments: [
      appointmentDocument("appointment-001"),
    ],
  });

  await readAppointments(mock);

  assert.deepEqual(
    mock.clientBatches[0].paths,
    [`${CENTER_PATH}/clients/patient-001`]
  );
});

for (const count of [1, 99, 100, 101, 200, 201]) {
  test(`Recuperación por lotes de ${count} pacientes`, async () => {
    const appointments = [];
    const clients = {};

    for (let index = 0; index < count; index++) {
      const clientId = `patient-${index}`;

      appointments.push(
        appointmentDocument(`appointment-${index}`, {
          clientId,
        })
      );

      clients[clientId] = createClient({
        isTest: true,
      });
    }

    const mock = createFirestoreMock({
      appointments,
      clients,
    });

    const result = await readAppointments(
      mock,
      "developer"
    );

    assert.equal(result.length, count);

    assert.equal(
      mock.clientBatches.length,
      Math.ceil(count / 100)
    );

    for (const batch of mock.clientBatches) {
      assert.ok(batch.ids.length <= 100);
    }

    const allIds = mock.clientBatches.flatMap(
      (batch) => batch.ids
    );

    assert.equal(allIds.length, count);
    assert.equal(new Set(allIds).size, count);
  });
}

// ==================================================
// LÍMITE DE DOCUMENTOS
// ==================================================

test("Permite exactamente 2000 documentos", async () => {
  const appointments = Array.from(
    { length: 2000 },
    (_, index) =>
      appointmentDocument(`appointment-${index}`)
  );

  const mock = createFirestoreMock({
    appointments,
  });

  const result = await readAppointments(mock);

  assert.equal(result.length, 2000);

  assert.equal(mock.clientBatches.length, 1);
  assert.equal(mock.clientBatches[0].ids.length, 1);
});

test("Rechaza 2001 documentos sin recuperar pacientes", async () => {
  const appointments = Array.from(
    { length: 2001 },
    (_, index) =>
      appointmentDocument(`appointment-${index}`)
  );

  const mock = createFirestoreMock({
    appointments,
  });

  await assert.rejects(
    readAppointments(mock),
    { code: "resource-exhausted" }
  );

  assert.equal(mock.clientBatches.length, 0);
});

test("No devuelve una agenda truncada", async () => {
  const appointments = Array.from(
    { length: 2100 },
    (_, index) =>
      appointmentDocument(`appointment-${index}`)
  );

  const mock = createFirestoreMock({
    appointments,
  });

  await assert.rejects(
    readAppointments(mock),
    { code: "resource-exhausted" }
  );
});

test("El límite incluye citas eliminadas", async () => {
  const appointments = Array.from(
    { length: 2001 },
    (_, index) =>
      deletedAppointment(`appointment-${index}`)
  );

  const mock = createFirestoreMock({
    appointments,
  });

  await assert.rejects(
    readAppointments(mock),
    { code: "resource-exhausted" }
  );

  assert.equal(mock.clientBatches.length, 0);
});

// ==================================================
// ORDENACIÓN CRONOLÓGICA
// ==================================================

test("Ordena por fecha y hora de inicio", async () => {
  const mock = createFirestoreMock({
    appointments: [
      appointmentDocument("fourth", {
        dateISO: "2026-12-09",
      }),

      appointmentDocument("second", {
        startTime: "12:00",
        endTime: "13:00",
      }),

      appointmentDocument("third", {
        dateISO: "2026-12-08",
      }),

      appointmentDocument("first", {
        startTime: "08:00",
        endTime: "09:00",
      }),
    ],
  });

  const result = await readAppointments(mock);

  assert.deepEqual(
    result.map((item) => item.id),
    ["first", "second", "third", "fourth"]
  );
});

test("Ordena conjuntamente citas completas y restringidas", async () => {
  const mock = createFirestoreMock({
    appointments: [
      appointmentDocument("test-appointment", {
        clientId: "patient-test",
        startTime: "12:00",
        endTime: "13:00",
      }),

      appointmentDocument("real-appointment", {
        startTime: "08:00",
        endTime: "09:00",
      }),
    ],

    clients: {
      "patient-001": createClient(),

      "patient-test": createClient({
        isTest: true,
      }),
    },
  });

  const result = await readAppointments(
    mock,
    "developer"
  );

  assert.deepEqual(
    result.map((item) => item.startTime),
    ["08:00", "12:00"]
  );

  assert.deepEqual(
    result.map((item) => item.visibility),
    ["restricted", "full"]
  );
});

test("Conserva citas con idéntico horario sin descartarlas", async () => {
  const mock = createFirestoreMock({
    appointments: [
      appointmentDocument("appointment-001"),
      cancelledAppointment("appointment-002"),
    ],
  });

  const result = await readAppointments(mock);

  assert.equal(result.length, 2);

  assert.deepEqual(
    result.map((item) => item.id),
    ["appointment-001", "appointment-002"]
  );
});

// ==================================================
// INTEGRIDAD DE REFERENCIAS
// ==================================================

test("Rechaza una respuesta incompleta de getAll", async () => {
  const mock = createFirestoreMock({
    appointments: [
      appointmentDocument("appointment-001"),
    ],

    transformClientSnapshots() {
      return [];
    },
  });

  await assert.rejects(
    readAppointments(mock),
    { code: "failed-precondition" }
  );
});

test("Rechaza una respuesta con pacientes adicionales", async () => {
  const mock = createFirestoreMock({
    appointments: [
      appointmentDocument("appointment-001"),
    ],

    transformClientSnapshots(snapshots) {
      return [
        ...snapshots,
        snapshots[0],
      ];
    },
  });

  await assert.rejects(
    readAppointments(mock),
    { code: "failed-precondition" }
  );
});

test("Rechaza referencia de paciente de otro centro", async () => {
  const mock = createFirestoreMock({
    appointments: [
      appointmentDocument("appointment-001"),
    ],

    transformClientSnapshots(snapshots) {
      return snapshots.map((snapshot) => ({
        ...snapshot,

        ref: {
          ...snapshot.ref,
          path: "centers/other-center/clients/patient-001",
        },
      }));
    },
  });

  await assert.rejects(
    readAppointments(mock),
    { code: "failed-precondition" }
  );
});

test("Rechaza referencias de pacientes intercambiadas", async () => {
  const mock = createFirestoreMock({
    appointments: [
      appointmentDocument("appointment-001"),

      appointmentDocument("appointment-002", {
        clientId: "patient-002",
      }),
    ],

    clients: {
      "patient-001": createClient(),

      "patient-002": createClient({
        isTest: true,
      }),
    },

    transformClientSnapshots(snapshots) {
      return [...snapshots].reverse();
    },
  });

  await assert.rejects(
    readAppointments(mock, "developer"),
    { code: "failed-precondition" }
  );
});

// ==================================================
// DATOS CORRUPTOS
// ==================================================

test("Rechaza una cita con ocupación inválida", async () => {
  const mock = createFirestoreMock({
    appointments: [
      appointmentDocument("appointment-001", {
        endTime: "09:30",
      }),
    ],
  });

  await assert.rejects(
    readAppointments(mock),
    { code: "failed-precondition" }
  );

  assert.equal(mock.clientBatches.length, 0);
});

test("Valida la ocupación antes de excluir una cita eliminada", async () => {
  const mock = createFirestoreMock({
    appointments: [
      deletedAppointment("appointment-001", {
        endTime: "09:30",
      }),
    ],
  });

  await assert.rejects(
    readAppointments(mock),
    { code: "failed-precondition" }
  );
});

test("Rechaza datos privados inválidos en cita completa", async () => {
  const mock = createFirestoreMock({
    appointments: [
      appointmentDocument("appointment-001", {
        patientName: null,
      }),
    ],
  });

  await assert.rejects(
    readAppointments(mock),
    { code: "failed-precondition" }
  );
});

test("Conserva ocupación si los datos privados restringidos son inválidos", async () => {
  const mock = createFirestoreMock({
    appointments: [
      appointmentDocument("appointment-001", {
        patientName: null,
        serviceName: null,
        priceCents: -1,
        notes: null,
        createdAt: null,
      }),
    ],
  });

  assert.deepEqual(
    await readAppointments(mock, "developer"),
    [restrictedAppointment()]
  );
});

test("No devuelve resultados parciales ante una cita completa corrupta", async () => {
  const mock = createFirestoreMock({
    appointments: [
      appointmentDocument("valid-001"),

      appointmentDocument("invalid-001", {
        priceCents: -1,
      }),
    ],
  });

  await assert.rejects(
    readAppointments(mock),
    { code: "failed-precondition" }
  );
});

// ==================================================
// TRANSACCIONES Y ERRORES
// ==================================================

test("Realiza primero la consulta y después recupera pacientes", async () => {
  const mock = createFirestoreMock({
    appointments: [
      appointmentDocument("appointment-001"),
    ],
  });

  await readAppointments(mock);

  assert.deepEqual(
    mock.reads.map((read) => read.type),
    ["query", "clients"]
  );
});

test("El repositorio no realiza escrituras", async () => {
  const mock = createFirestoreMock({
    appointments: [
      appointmentDocument("appointment-001"),
    ],
  });

  await readAppointments(mock);

  assert.deepEqual(mock.writes, []);
});

test("Propaga errores de consulta Firestore", async () => {
  const error = new Error(
    "Firestore no disponible"
  );

  const mock = createFirestoreMock({
    queryError: error,
  });

  await assert.rejects(
    readAppointments(mock),
    (received) => received === error
  );

  assert.equal(mock.clientBatches.length, 0);
  assert.deepEqual(mock.writes, []);
});

test("Propaga errores al recuperar pacientes", async () => {
  const error = new Error(
    "Error recuperando pacientes"
  );

  const mock = createFirestoreMock({
    appointments: [
      appointmentDocument("appointment-001"),
    ],

    clientReadError: error,
  });

  await assert.rejects(
    readAppointments(mock),
    (received) => received === error
  );

  assert.deepEqual(mock.writes, []);
});

test("No devuelve resultados parciales si falla un segundo lote", async () => {
  const appointments = [];
  const clients = {};

  for (let index = 0; index < 101; index++) {
    const clientId = `patient-${index}`;

    appointments.push(
      appointmentDocument(`appointment-${index}`, {
        clientId,
      })
    );

    clients[clientId] = createClient({
      isTest: true,
    });
  }

  let batches = 0;

  const error = new Error(
    "Error en segundo lote"
  );

  const mock = createFirestoreMock({
    appointments,
    clients,

    transformClientSnapshots(snapshots) {
      batches++;

      if (batches === 2) {
        throw error;
      }

      return snapshots;
    },
  });

  await assert.rejects(
    readAppointments(mock, "developer"),
    (received) => received === error
  );

  assert.equal(batches, 2);
  assert.deepEqual(mock.writes, []);
});
