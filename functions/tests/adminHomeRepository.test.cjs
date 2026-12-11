const test = require("node:test");
const assert = require("node:assert/strict");

const {
  FieldPath,
} = require("firebase-admin/firestore");

const {
  readAdminHomeUpcomingAppointments,
  readAdminHomeDailyMetrics,
  readAdminHomeSummary,
  ADMIN_HOME_QUERY_BATCH_SIZE,
  ADMIN_HOME_MAX_SCANNED_DOCUMENTS,
} = require("../lib/adminHome/adminHomeRepository.js");

const {
  ADMIN_HOME_UPCOMING_LIMIT,
  ADMIN_HOME_UPCOMING_DAYS,
} = require("../lib/adminHome/adminHomeTypes.js");

const {
  createEmptyWeeklySchedule,
} = require("../lib/schedules/weeklySchedule.js");

// ==================================================
// CONFIGURACION
// ==================================================

const CENTER_PATH = "centers/montse-main";

const NOW = new Date("2026-12-07T11:00:00Z");

const PRECONDITION = {
  code: "failed-precondition",
};

const DENIED = {
  code: "permission-denied",
};

const EXHAUSTED = {
  code: "resource-exhausted",
};

// ==================================================
// DATOS DE PRUEBA
// ==================================================

function createAppointment(overrides = {}) {
  return {
    clientId: "patient-001",
    patientName: "Paciente de prueba",
    serviceName: "Fisioterapia",

    dateISO: "2026-12-08",
    startTime: "09:00",
    endTime: "10:00",

    durationMinutes: 60,
    timezone: "Europe/Madrid",

    status: "confirmed",
    deleted: false,

    priceCents: 5000,
    notes: "Informacion privada",
    clinicalEpisodeId: "episode-001",
    clinicalSessionId: "session-001",

    ...overrides,
  };
}

function createClient(overrides = {}) {
  return {
    isTest: true,
    deleted: false,
    name: "Paciente",
    phone: "600000000",
    email: "patient@example.com",
    ...overrides,
  };
}

function createCenter(overrides = {}) {
  const weekly = createEmptyWeeklySchedule();

  for (const day of [
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
  ]) {
    weekly[day] = {
      closed: false,
      periods: [
        { start: "09:00", end: "14:00" },
        { start: "16:00", end: "19:00" },
      ],
    };
  }

  return {
    name: "MA Fisioterapia",
    ownerActivated: true,
    ownerUid: "owner-001",

    schedule: {
      weeklyConfigured: true,
      weekly,
    },

    ...overrides,
  };
}

function createSnapshot(path, data) {
  const id = path.split("/").pop();

  return {
    id,
    exists: data !== undefined,

    ref: {
      id,
      path,
    },

    data() {
      return data;
    },

    get(field) {
      return data?.[field];
    },
  };
}

function appointmentSeries(count, factory) {
  return Object.fromEntries(
    Array.from(
      { length: count },
      (_, index) => [
        `appointment-${String(index).padStart(5, "0")}`,
        createAppointment(factory(index)),
      ]
    )
  );
}

// ==================================================
// SIMULADOR ESPECIFICO DE FIRESTORE
// ==================================================

function createFirestoreMock(options = {}) {
  const collections = {
    appointments: {},
    specialSchedules: {},
    vacations: {},

    clients: {
      "patient-001": createClient(),
    },

    ...options.collections,
  };

  const reads = [];
  const queries = [];
  const clientBatches = [];
  const appointmentBatches = [];
  const writes = [];

  function normalizeField(field) {
    if (
      field instanceof FieldPath &&
      field.isEqual(FieldPath.documentId())
    ) {
      return "__name__";
    }

    return field;
  }

  function getField(document, field) {
    return field === "__name__"
      ? document.id
      : document.data()?.[field];
  }

  function compare(a, b) {
    return a < b ? -1 : a > b ? 1 : 0;
  }

  function compareDocuments(first, second, orders) {
    for (const [field, direction] of orders) {
      const result = compare(
        getField(first, field),
        getField(second, field)
      );

      if (result !== 0) {
        return direction === "desc"
          ? -result
          : result;
      }
    }

    return 0;
  }

  function createQuery(name, config = {}) {
    const state = {
      name,
      filters: [],
      orders: [],
      projection: null,
      maxDocuments: null,
      cursor: null,
      ...config,
    };

    return {
      ...state,

      where(field, operator, value) {
        return createQuery(name, {
          ...state,
          filters: [
            ...state.filters,
            [normalizeField(field), operator, value],
          ],
        });
      },

      orderBy(field, direction = "asc") {
        return createQuery(name, {
          ...state,
          orders: [
            ...state.orders,
            [normalizeField(field), direction],
          ],
        });
      },

      select(...fields) {
        return createQuery(name, {
          ...state,
          projection: fields,
        });
      },

      limit(value) {
        return createQuery(name, {
          ...state,
          maxDocuments: value,
        });
      },

      startAfter(...values) {

        assert.ok(values.length > 0);

        const cursor =
          values.length === 1 &&
          typeof values[0] === "object"
            ? values[0]
            : values;

        return createQuery(name, {
          ...state,
          cursor,
        });
      },
    };
  }

  function applyQuery(query) {
    let docs = Object.entries(
      collections[query.name]
    ).map(([id, data]) =>
      createSnapshot(
        `${CENTER_PATH}/${query.name}/${id}`,
        data
      )
    );

    docs = docs.filter((document) =>
      query.filters.every(([field, operator, value]) => {
        const actual = getField(document, field);

        if (actual === undefined) {
          return false;
        }

        switch (operator) {
          case ">=":
            return actual >= value;

          case "<=":
            return actual <= value;

          case "==":
            return actual === value;

          default:
            throw new Error(
              `Operador no simulado: ${operator}`
            );
        }
      })
    );

    docs = docs.filter((document) =>
      query.orders.every(([field]) =>
        getField(document, field) !== undefined
      )
    );

    docs.sort((first, second) =>
      compareDocuments(first, second, query.orders)
    );

    if (query.cursor !== null) {

      if (Array.isArray(query.cursor)) {

        assert.ok(
          query.cursor.length <= query.orders.length
        );

        docs = docs.filter((document) => {

          for (
            let index = 0;
            index < query.cursor.length;
            index++
          ) {

            const [field, direction] =
              query.orders[index];

            const result = compare(
              getField(document, field),
              query.cursor[index]
            );

            if (result !== 0) {
              return direction === "desc"
                ? result < 0
                : result > 0;
            }
          }

          // startAfter es exclusivo, tambien cuando
          // el cursor contiene solo parte del orden.
          return false;
        });

      } else {

        docs = docs.filter((document) =>
          compareDocuments(
            document,
            query.cursor,
            query.orders
          ) > 0
        );
      }
    }

    if (query.maxDocuments !== null) {
      docs = docs.slice(0, query.maxDocuments);
    }

    if (query.projection !== null) {
      docs = docs.map((document) => {
        const original = document.data();

        const projected = {};

        for (const field of query.projection) {
          if (Object.hasOwn(original, field)) {
            projected[field] = original[field];
          }
        }

        return createSnapshot(
          document.ref.path,
          projected
        );
      });
    }

    return {
      docs,
      empty: docs.length === 0,
      size: docs.length,
    };
  }

  const centerRef = {
    path: CENTER_PATH,

    collection(name) {
      assert.ok(
        Object.hasOwn(collections, name),
        `Coleccion inesperada: ${name}`
      );

      if (name === "clients") {
        return {
          doc(id) {
            return {
              id,
              path: `${CENTER_PATH}/clients/${id}`,
            };
          },
        };
      }

      const query = createQuery(name);

      if (name === "appointments") {
        return {
          ...query,

          doc(id) {
            return {
              id,
              path: `${CENTER_PATH}/appointments/${id}`,
            };
          },
        };
      }

      return query;
    },
  };

  const centerSnapshot = createSnapshot(
    options.centerPath ?? CENTER_PATH,
    Object.hasOwn(options, "centerData")
      ? options.centerData
      : createCenter()
  );

  function rejectWrite(operation) {
    writes.push(operation);

    assert.fail(
      `Escritura inesperada: ${operation}`
    );
  }

  const transaction = {
    async get(query) {
      queries.push(query);

      reads.push({
        type: "query",
        collection: query.name,
      });

      if (options.queryError) {
        throw options.queryError;
      }

      return applyQuery(query);
    },

    async getAll(...args) {
      const readOptions = args.pop();
      const references = args;

      assert.ok(references.length > 0);

      const appointmentPrefix =
        `${CENTER_PATH}/appointments/`;

      if (
        references.every(
          (reference) =>
            reference.path.startsWith(appointmentPrefix)
        )
      ) {

        assert.deepEqual(readOptions, {
          fieldMask: [
            "patientName",
            "serviceName",
            "durationMinutes",
            "timezone",
          ],
        });

        assert.ok(references.length <= 5);

        appointmentBatches.push(
          references.map((reference) => reference.id)
        );

        reads.push({
          type: "appointmentDetails",
          count: references.length,
        });

        if (options.appointmentReadError) {
          throw options.appointmentReadError;
        }

        const snapshots = references.map((reference) => {

          const original =
            collections.appointments[reference.id];

          let projected;

          if (original !== undefined) {

            projected = {};

            for (const field of readOptions.fieldMask) {
              if (Object.hasOwn(original, field)) {
                projected[field] = original[field];
              }
            }
          }

          return createSnapshot(
            reference.path,
            projected
          );
        });

        return options.transformAppointmentSnapshots
          ? options.transformAppointmentSnapshots(snapshots)
          : snapshots;
      }

      assert.ok(
        references.every(
          (reference) =>
            reference.path.startsWith(
              `${CENTER_PATH}/clients/`
            )
        )
      );

      assert.deepEqual(readOptions, {
        fieldMask: ["isTest", "deleted"],
      });

      clientBatches.push(
        references.map((reference) => reference.id)
      );

      reads.push({
        type: "clients",
        count: references.length,
      });

      if (options.clientReadError) {
        throw options.clientReadError;
      }

      const snapshots = references.map((reference) => {
        const original =
          collections.clients[reference.id];

        let projected;

        if (original !== undefined) {
          projected = {};

          for (const field of readOptions.fieldMask) {
            if (Object.hasOwn(original, field)) {
              projected[field] = original[field];
            }
          }
        }

        return createSnapshot(
          reference.path,
          projected
        );
      });

      return options.transformClientSnapshots
        ? options.transformClientSnapshots(snapshots)
        : snapshots;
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
    centerRef,
    centerSnapshot,
    transaction,
    reads,
    queries,
    clientBatches,
    appointmentBatches,
    writes,
  };
}

// ==================================================
// UTILIDADES DE TEST
// ==================================================

function setup(appointments = {}, options = {}) {
  return createFirestoreMock({
    ...options,
    collections: {
      ...options.collections,
      appointments,
    },
  });
}

function upcoming(mock, role = "owner", now = NOW) {
  return readAdminHomeUpcomingAppointments(
    mock.transaction,
    mock.centerRef,
    role,
    now
  );
}

function metrics(mock, role = "owner", now = NOW) {
  return readAdminHomeDailyMetrics(
    mock.transaction,
    mock.centerRef,
    mock.centerSnapshot,
    role,
    now
  );
}

function summary(mock, role = "owner", now = NOW) {
  return readAdminHomeSummary(
    mock.transaction,
    mock.centerRef,
    mock.centerSnapshot,
    role,
    now
  );
}

function ids(result) {
  return result.appointments.map(
    (appointment) => appointment.appointmentId
  );
}

// ==================================================
// CONSTANTES
// ==================================================

test("Limite de cinco proximas citas", () => {
  assert.equal(ADMIN_HOME_UPCOMING_LIMIT, 5);
});

test("Intervalo de treinta dias", () => {
  assert.equal(ADMIN_HOME_UPCOMING_DAYS, 30);
});

test("Lotes de veinticinco documentos", () => {
  assert.equal(ADMIN_HOME_QUERY_BATCH_SIZE, 25);
});

test("Limite de dos mil documentos", () => {
  assert.equal(ADMIN_HOME_MAX_SCANNED_DOCUMENTS, 2000);
});

// ==================================================
// FECHAS
// ==================================================

test("Devuelve intervalo vacio correctamente", async () => {
  const result = await upcoming(setup());

  assert.deepEqual(result, {
    fromDateISO: "2026-12-08",
    toDateISO: "2027-01-06",
    appointments: [],
  });
});

test("Utiliza la fecha de Madrid y no UTC", async () => {
  const result = await upcoming(
    setup(),
    "owner",
    new Date("2026-12-31T23:30:00Z")
  );

  assert.equal(result.fromDateISO, "2027-01-02");
  assert.equal(result.toDateISO, "2027-01-31");
});

test("Respeta el horario de verano de Madrid", async () => {
  const result = await upcoming(
    setup(),
    "owner",
    new Date("2026-07-01T22:30:00Z")
  );

  assert.equal(result.fromDateISO, "2026-07-03");
  assert.equal(result.toDateISO, "2026-08-01");
});

test("Incluye el ultimo dia del intervalo", async () => {
  const mock = setup({
    last: createAppointment({
      dateISO: "2027-01-06",
    }),

    outside: createAppointment({
      dateISO: "2027-01-07",
    }),
  });

  assert.deepEqual(
    ids(await upcoming(mock)),
    ["last"]
  );
});

test("Excluye todas las citas anteriores y de hoy", async () => {
  const mock = setup({
    yesterday: createAppointment({
      dateISO: "2026-12-06",
    }),

    past: createAppointment({
      dateISO: "2026-12-07",
      startTime: "11:00",
      endTime: "12:00",
    }),

    current: createAppointment({
      dateISO: "2026-12-07",
      startTime: "12:00",
      endTime: "13:00",
    }),

    future: createAppointment({
      dateISO: "2026-12-07",
      startTime: "13:00",
      endTime: "14:00",
    }),
  });

  assert.deepEqual(
    ids(await upcoming(mock)),
    []
  );
});

// ==================================================
// ESTADOS
// ==================================================

for (const status of ["pending", "confirmed"]) {
  test(`Incluye citas ${status}`, async () => {
    const result = await upcoming(
      setup({
        appointment: createAppointment({ status }),
      })
    );

    assert.equal(result.appointments.length, 1);
    assert.equal(result.appointments[0].status, status);
  });
}

for (const status of [
  "cancelled",
  "completed",
  "in_progress",
  "no_show",
]) {
  test(`Excluye citas ${status}`, async () => {
    const result = await upcoming(
      setup({
        appointment: createAppointment({ status }),
      })
    );

    assert.equal(result.appointments.length, 0);
  });
}

test("Excluye citas eliminadas", async () => {
  const result = await upcoming(
    setup({
      appointment: createAppointment({
        deleted: true,
      }),
    })
  );

  assert.equal(result.appointments.length, 0);
});

// ==================================================
// ORDENACION Y LIMITE
// ==================================================

test("Ordena por fecha, hora e identificador", async () => {
  const mock = setup({
    z: createAppointment(),

    b: createAppointment(),

    a: createAppointment(),

    later: createAppointment({
      startTime: "10:00",
      endTime: "11:00",
    }),

    tomorrow: createAppointment({
      dateISO: "2026-12-09",
    }),
  });

  assert.deepEqual(
    ids(await upcoming(mock)),
    ["a", "b", "z", "later", "tomorrow"]
  );
});

test("Devuelve como maximo cinco citas", async () => {
  const mock = setup(
    appointmentSeries(40, () => ({}))
  );

  const result = await upcoming(mock);

  assert.equal(result.appointments.length, 5);
  assert.equal(mock.queries.length, 1);
  assert.equal(mock.queries[0].maxDocuments, 25);
});

// ==================================================
// PERMISOS
// ==================================================

test("Owner puede consultar pacientes reales y de prueba", async () => {
  const mock = setup({
    real: createAppointment({
      clientId: "real",
    }),

    test: createAppointment({
      clientId: "test",
    }),
  }, {
    collections: {
      clients: {
        real: createClient({ isTest: false }),
        test: createClient({ isTest: true }),
      },
    },
  });

  assert.deepEqual(
    ids(await upcoming(mock)),
    ["real", "test"]
  );
});

test("Developer solo recibe pacientes de prueba", async () => {
  const mock = setup({
    real: createAppointment({
      clientId: "real",
    }),

    test: createAppointment({
      clientId: "test",
    }),
  }, {
    collections: {
      clients: {
        real: createClient({ isTest: false }),
        test: createClient({ isTest: true }),
      },
    },
  });

  assert.deepEqual(
    ids(await upcoming(mock, "developer")),
    ["test"]
  );
});

test("Developer no confia en isTest de la cita", async () => {
  const mock = setup({
    appointment: createAppointment({
      isTest: true,
    }),
  }, {
    collections: {
      clients: {
        "patient-001": createClient({
          isTest: false,
        }),
      },
    },
  });

  assert.deepEqual(
    ids(await upcoming(mock, "developer")),
    []
  );
});

for (const role of ["owner", "developer"]) {
  test(`${role} no recibe pacientes inexistentes`, async () => {
    const mock = setup({
      appointment: createAppointment({
        clientId: "missing",
      }),
    });

    assert.deepEqual(
      ids(await upcoming(mock, role)),
      []
    );
  });

  test(`${role} no recibe pacientes eliminados`, async () => {
    const mock = setup({
      appointment: createAppointment(),
    }, {
      collections: {
        clients: {
          "patient-001": createClient({
            deleted: true,
          }),
        },
      },
    });

    assert.deepEqual(
      ids(await upcoming(mock, role)),
      []
    );
  });
}

for (const role of ["patient", "admin", null, undefined]) {
  test(`Rechaza rol ${String(role)}`, async () => {
    const mock = setup();

    await assert.rejects(
      readAdminHomeUpcomingAppointments(
        mock.transaction,
        mock.centerRef,
        role,
        NOW
      ),
      DENIED
    );

    assert.equal(mock.reads.length, 0);
  });
}

// ==================================================
// PRIVACIDAD
// ==================================================

test("Devuelve exclusivamente campos de Inicio", async () => {
  const result = await upcoming(
    setup({
      appointment: createAppointment(),
    })
  );

  assert.deepEqual(result.appointments[0], {
    appointmentId: "appointment",
    patientName: "Paciente de prueba",
    serviceName: "Fisioterapia",
    dateISO: "2026-12-08",
    startTime: "09:00",
    endTime: "10:00",
    durationMinutes: 60,
    status: "confirmed",
  });
});

test("Proyecta exclusivamente los campos necesarios", async () => {
  const mock = setup({
    appointment: createAppointment(),
  });

  await upcoming(mock);

  assert.deepEqual(mock.queries[0].projection, [
    "dateISO",
    "startTime",
    "endTime",
    "status",
    "deleted",
    "clientId",
  ]);

  assert.deepEqual(
    mock.appointmentBatches,
    [["appointment"]]
  );
});

test("No serializa nombres de pacientes no autorizados", async () => {
  const mock = setup({
    appointment: createAppointment({
      patientName: null,
      serviceName: null,
    }),
  }, {
    collections: {
      clients: {
        "patient-001": createClient({
          isTest: false,
        }),
      },
    },
  });

  assert.deepEqual(
    ids(await upcoming(mock, "developer")),
    []
  );
});

// ==================================================
// PAGINACION Y CACHE
// ==================================================

test("Continua hasta encontrar cinco citas autorizadas", async () => {
  const mock = setup(
    appointmentSeries(40, (index) => ({
      clientId: index < 30 ? "real" : "test",
    })),
    {
      collections: {
        clients: {
          real: createClient({ isTest: false }),
          test: createClient({ isTest: true }),
        },
      },
    }
  );

  const result = await upcoming(mock, "developer");

  assert.deepEqual(ids(result), [
    "appointment-00030",
    "appointment-00031",
    "appointment-00032",
    "appointment-00033",
    "appointment-00034",
  ]);

  assert.equal(mock.queries.length, 2);
  assert.ok(mock.queries[1].cursor);
});

test("Reutiliza permisos de pacientes entre lotes", async () => {
  const mock = setup(
    appointmentSeries(60, () => ({
      clientId: "real",
    })),
    {
      collections: {
        clients: {
          real: createClient({ isTest: false }),
        },
      },
    }
  );

  const result = await upcoming(mock, "developer");

  assert.equal(result.appointments.length, 0);
  assert.equal(mock.queries.length, 3);

  assert.deepEqual(
    mock.clientBatches,
    [["real"]]
  );
});

test("No consulta pacientes de citas canceladas", async () => {
  const mock = setup(
    appointmentSeries(30, () => ({
      status: "cancelled",
    }))
  );

  await upcoming(mock);

  assert.equal(mock.clientBatches.length, 0);
});

test("Finaliza correctamente con dos mil documentos", async () => {
  const mock = setup(
    appointmentSeries(2000, () => ({
      status: "cancelled",
    }))
  );

  const result = await upcoming(mock);

  assert.equal(result.appointments.length, 0);
  assert.equal(mock.queries.length, 81);
  assert.equal(mock.queries.at(-1).maxDocuments, 1);
});

test("Rechaza superar dos mil documentos escaneados", async () => {
  const mock = setup(
    appointmentSeries(2001, () => ({
      status: "cancelled",
    }))
  );

  await assert.rejects(
    upcoming(mock),
    EXHAUSTED
  );
});

// ==================================================
// INTEGRIDAD
// ==================================================

for (const overrides of [
  { patientName: "" },
  { serviceName: "" },
  { durationMinutes: 30 },
  { timezone: "UTC" },
  { deleted: "false" },
  { status: "unknown" },
  { endTime: "08:00" },
]) {
  test(
    `Rechaza cita inconsistente ${JSON.stringify(overrides)}`,
    async () => {
      const mock = setup({
        appointment: createAppointment(overrides),
      });

      await assert.rejects(
        upcoming(mock),
        PRECONDITION
      );
    }
  );
}

test("Rechaza respuestas incompletas de pacientes", async () => {
  const mock = setup({
    appointment: createAppointment(),
  }, {
    transformClientSnapshots: () => [],
  });

  await assert.rejects(
    upcoming(mock),
    PRECONDITION
  );
});

test("Rechaza referencias de pacientes inconsistentes", async () => {
  const mock = setup({
    appointment: createAppointment(),
  }, {
    transformClientSnapshots: () => [
      createSnapshot(
        `${CENTER_PATH}/clients/unexpected`,
        createClient()
      ),
    ],
  });

  await assert.rejects(
    upcoming(mock),
    PRECONDITION
  );
});

test("Propaga errores de lectura de citas", async () => {
  const error = new Error("Error simulado");

  await assert.rejects(
    upcoming(setup({}, { queryError: error })),
    (received) => received === error
  );
});

test("Propaga errores de lectura de pacientes", async () => {
  const error = new Error("Error simulado");

  const mock = setup({
    appointment: createAppointment(),
  }, {
    clientReadError: error,
  });

  await assert.rejects(
    upcoming(mock),
    (received) => received === error
  );
});

// ==================================================
// INDICADORES DIARIOS
// ==================================================

test("Developer sin citas recibe indicadores a cero", async () => {
  const mock = setup();

  const result = await metrics(mock, "developer");

  assert.equal(result.appointmentsToday, 0);
  assert.equal(result.pendingToday, 0);
  assert.equal(result.completedToday, 0);

  assert.equal(result.occupancy.status, "open");
  assert.equal(result.occupancy.bookableMinutes, 480);
  assert.equal(result.occupancy.occupiedMinutes, 0);
  assert.equal(result.occupancy.percentage, 0);

  assert.equal(mock.queries.length, 3);
  assert.deepEqual(mock.writes, []);
});

test("Owner consulta exclusivamente la jornada actual", async () => {
  const mock = setup({
    today: createAppointment({
      dateISO: "2026-12-07",
      status: "pending",
    }),

    tomorrow: createAppointment(),
  });

  const result = await metrics(mock);

  assert.equal(result.appointmentsToday, 1);
  assert.equal(result.pendingToday, 1);
  assert.equal(result.completedToday, 0);

  assert.equal(result.occupancy.bookableMinutes, 480);
  assert.equal(result.occupancy.occupiedMinutes, 60);
  assert.equal(result.occupancy.percentage, 13);

  assert.equal(mock.queries.length, 3);

  const appointmentQuery = mock.queries.find(
    (query) => query.name === "appointments"
  );

  assert.deepEqual(appointmentQuery.filters, [
    ["dateISO", ">=", "2026-12-07"],
    ["dateISO", "<=", "2026-12-07"],
  ]);
});

// ==================================================
// RESUMEN COMPLETO
// ==================================================

test("Construye resumen completo del owner", async () => {
  const mock = setup({
    today: createAppointment({
      dateISO: "2026-12-07",
      startTime: "13:00",
      endTime: "14:00",
    }),

    tomorrow: createAppointment(),
  });

  const result = await summary(mock);

  assert.equal(result.success, true);
  assert.equal(result.timezone, "Europe/Madrid");
  assert.equal(result.dateISO, "2026-12-07");
  assert.equal(result.calculatedAt, NOW.toISOString());

  assert.deepEqual(result.center, {
    name: "MA Fisioterapia",
  });

  assert.equal(
    result.permissions.canViewCenterMetrics,
    true
  );

  assert.equal(result.metrics.appointmentsToday, 1);

  assert.deepEqual(
    ids(result.upcoming),
    ["tomorrow"]
  );

  assert.equal(mock.writes.length, 0);
});

test("Construye resumen con indicadores de prueba del developer", async () => {
  const mock = setup({
    appointment: createAppointment(),
  });

  const result = await summary(mock, "developer");

  assert.equal(
    result.permissions.canViewCenterMetrics,
    false
  );

  assert.equal(result.metrics.appointmentsToday, 0);
  assert.equal(result.metrics.occupancy.status, "open");

  assert.equal(result.upcoming.appointments.length, 1);
  assert.equal(mock.queries.length, 4);
  assert.equal(mock.writes.length, 0);
});

test("Rechaza centro inexistente sin consultas adicionales", async () => {
  const mock = setup({}, {
    centerData: undefined,
  });

  await assert.rejects(
    summary(mock),
    PRECONDITION
  );

  assert.equal(mock.reads.length, 0);
});

test("Rechaza referencia de centro inconsistente", async () => {
  const mock = setup({}, {
    centerPath: "centers/other-center",
  });

  await assert.rejects(
    summary(mock),
    PRECONDITION
  );

  assert.equal(mock.reads.length, 0);
});

test("Rechaza nombre de centro vacio", async () => {
  const mock = setup({}, {
    centerData: createCenter({
      name: " ",
    }),
  });

  await assert.rejects(
    summary(mock),
    PRECONDITION
  );

  assert.equal(mock.reads.length, 0);
});

test("Rechaza fecha de resumen invalida", async () => {
  const mock = setup();

  await assert.rejects(
    summary(mock, "owner", new Date(NaN)),
    PRECONDITION
  );

  assert.equal(mock.reads.length, 0);
});

test("El resumen no realiza escrituras en Firestore", async () => {
  const mock = setup({
    appointment: createAppointment(),
  });

  await summary(mock, "owner");
  await summary(mock, "developer");

  assert.deepEqual(mock.writes, []);
});
// ==================================================
// LIMITES DE INDICADORES DIARIOS
// ==================================================

const {
  ADMIN_HOME_MAX_DAILY_APPOINTMENT_DOCUMENTS:
    DAILY_APPOINTMENT_LIMIT,
} = require(
  "../lib/adminHome/adminHomeRepository.js"
);

function createDailyLimitAppointments(
  count,
  overrides = {}
) {
  return Object.fromEntries(
    Array.from(
      { length: count },
      (_, index) => [
        `daily-limit-${index}`,
        createAppointment({
          dateISO: "2026-12-07",
          startTime: "09:00",
          endTime: "10:00",
          status: "confirmed",
          deleted: false,
          ...overrides,
        }),
      ]
    )
  );
}

test("Limite diario independiente de dos mil documentos", () => {
  assert.equal(DAILY_APPOINTMENT_LIMIT, 2000);
});

test("Indicadores diarios aplican limite de Firestore", async () => {
  const mock = setup();

  await metrics(mock, "owner");

  const query = mock.queries.find(
    (item) => item.name === "appointments"
  );

  assert.ok(query);

  assert.equal(
    query.maxDocuments,
    DAILY_APPOINTMENT_LIMIT + 1
  );
});

test("Indicadores permiten exactamente dos mil citas", async () => {
  const mock = setup(
    createDailyLimitAppointments(2000)
  );

  const result = await metrics(
    mock,
    "owner",
    new Date("2026-12-07T07:00:00Z")
  );

  assert.equal(result.appointmentsToday, 2000);
});

test("Indicadores rechazan superar dos mil citas", async () => {
  const mock = setup(
    createDailyLimitAppointments(2001)
  );

  await assert.rejects(
    () => metrics(
      mock,
      "owner",
      new Date("2026-12-07T07:00:00Z")
    ),
    { code: "resource-exhausted" }
  );
});

test("Indicadores limitan tambien documentos cancelados", async () => {
  const mock = setup(
    createDailyLimitAppointments(2001, {
      status: "cancelled",
    })
  );

  await assert.rejects(
    () => metrics(
      mock,
      "owner",
      new Date("2026-12-07T07:00:00Z")
    ),
    { code: "resource-exhausted" }
  );
});

test("Indicadores limitan tambien documentos eliminados", async () => {
  const mock = setup(
    createDailyLimitAppointments(2001, {
      deleted: true,
    })
  );

  await assert.rejects(
    () => metrics(
      mock,
      "owner",
      new Date("2026-12-07T07:00:00Z")
    ),
    { code: "resource-exhausted" }
  );
});

test("Developer conserva el limite de documentos diarios", async () => {
  const mock = setup(
    createDailyLimitAppointments(2001)
  );

  await assert.rejects(
    () => metrics(
      mock,
      "developer",
      new Date("2026-12-07T07:00:00Z")
    ),
    { code: "resource-exhausted" }
  );

  assert.deepEqual(mock.writes, []);
});
// ==================================================
// PRIVACIDAD DE RECUPERACION SELECTIVA
// ==================================================

test("Consulta inicial no recupera informacion personal", async () => {
  const mock = setup({
    appointment: createAppointment(),
  });

  await upcoming(mock);

  assert.deepEqual(mock.queries[0].projection, [
    "dateISO",
    "startTime",
    "endTime",
    "status",
    "deleted",
    "clientId",
  ]);
});

test("Developer no recupera detalles de pacientes reales", async () => {
  const mock = setup({
    realAppointment: createAppointment({
      clientId: "real",
      patientName: "Paciente privado",
    }),

    testAppointment: createAppointment({
      clientId: "test",
      patientName: "Paciente autorizado",
    }),
  }, {
    collections: {
      clients: {
        real: createClient({ isTest: false }),
        test: createClient({ isTest: true }),
      },
    },
  });

  const result = await upcoming(mock, "developer");

  assert.deepEqual(ids(result), [
    "testAppointment",
  ]);

  assert.deepEqual(mock.appointmentBatches, [
    ["testAppointment"],
  ]);

  assert.equal(
    result.appointments[0].patientName,
    "Paciente autorizado"
  );

  assert.equal(
    JSON.stringify(result).includes("Paciente privado"),
    false
  );
});

test("Owner recupera detalles de pacientes autorizados", async () => {
  const mock = setup({
    realAppointment: createAppointment({
      clientId: "real",
    }),

    testAppointment: createAppointment({
      clientId: "test",
    }),
  }, {
    collections: {
      clients: {
        real: createClient({ isTest: false }),
        test: createClient({ isTest: true }),
      },
    },
  });

  const result = await upcoming(mock, "owner");

  assert.deepEqual(ids(result), [
    "realAppointment",
    "testAppointment",
  ]);

  assert.deepEqual(mock.appointmentBatches, [
    ["realAppointment", "testAppointment"],
  ]);
});

test("Solo recupera detalles de las cinco citas seleccionadas", async () => {
  const mock = setup(
    appointmentSeries(30, () => ({}))
  );

  const result = await upcoming(mock);

  const expected = [
    "appointment-00000",
    "appointment-00001",
    "appointment-00002",
    "appointment-00003",
    "appointment-00004",
  ];

  assert.deepEqual(ids(result), expected);

  assert.deepEqual(
    mock.appointmentBatches,
    [expected]
  );
});

test("Sin citas no realiza lecturas de detalles", async () => {
  const mock = setup();

  const result = await upcoming(mock);

  assert.deepEqual(result.appointments, []);
  assert.deepEqual(mock.appointmentBatches, []);
  assert.deepEqual(mock.clientBatches, []);
});

test("Sin pacientes autorizados no recupera detalles", async () => {
  const mock = setup(
    appointmentSeries(60, () => ({
      clientId: "real",
    })),
    {
      collections: {
        clients: {
          real: createClient({ isTest: false }),
        },
      },
    }
  );

  const result = await upcoming(mock, "developer");

  assert.deepEqual(result.appointments, []);
  assert.deepEqual(mock.appointmentBatches, []);
  assert.deepEqual(mock.clientBatches, [["real"]]);
});

test("No recupera detalles de pacientes inexistentes", async () => {
  const mock = setup({
    appointment: createAppointment({
      clientId: "missing",
    }),
  });

  const result = await upcoming(mock);

  assert.deepEqual(result.appointments, []);
  assert.deepEqual(mock.appointmentBatches, []);
});

test("No recupera detalles de pacientes eliminados", async () => {
  const mock = setup({
    appointment: createAppointment(),
  }, {
    collections: {
      clients: {
        "patient-001": createClient({
          deleted: true,
        }),
      },
    },
  });

  const result = await upcoming(mock);

  assert.deepEqual(result.appointments, []);
  assert.deepEqual(mock.appointmentBatches, []);
});

test("No recupera detalles de citas canceladas", async () => {
  const mock = setup({
    appointment: createAppointment({
      status: "cancelled",
    }),
  });

  const result = await upcoming(mock);

  assert.deepEqual(result.appointments, []);
  assert.deepEqual(mock.appointmentBatches, []);
  assert.deepEqual(mock.clientBatches, []);
});

test("No recupera detalles de citas eliminadas", async () => {
  const mock = setup({
    appointment: createAppointment({
      deleted: true,
    }),
  });

  const result = await upcoming(mock);

  assert.deepEqual(result.appointments, []);
  assert.deepEqual(mock.appointmentBatches, []);
  assert.deepEqual(mock.clientBatches, []);
});

test("Comprueba permisos antes de recuperar detalles privados", async () => {
  const mock = setup({
    appointment: createAppointment(),
  });

  await upcoming(mock);

  assert.deepEqual(
    mock.reads.map((read) => read.type),
    [
      "query",
      "clients",
      "appointmentDetails",
    ]
  );
});

test("Recupera detalles en un unico lote tras paginar", async () => {
  const mock = setup(
    appointmentSeries(40, (index) => ({
      clientId: index < 30 ? "real" : "test",
    })),
    {
      collections: {
        clients: {
          real: createClient({ isTest: false }),
          test: createClient({ isTest: true }),
        },
      },
    }
  );

  const result = await upcoming(mock, "developer");

  assert.equal(mock.queries.length, 2);

  assert.deepEqual(mock.appointmentBatches, [
    [
      "appointment-00030",
      "appointment-00031",
      "appointment-00032",
      "appointment-00033",
      "appointment-00034",
    ],
  ]);

  assert.deepEqual(
    mock.appointmentBatches[0],
    ids(result)
  );

  assert.equal(
    mock.reads.at(-1).type,
    "appointmentDetails"
  );
});

test("Conserva orden aunque Firestore devuelva detalles desordenados", async () => {
  const mock = setup(
    appointmentSeries(5, (index) => ({
      patientName: `Paciente ${index}`,
    })),
    {
      transformAppointmentSnapshots: (snapshots) =>
        [...snapshots].reverse(),
    }
  );

  const result = await upcoming(mock);

  assert.deepEqual(ids(result), [
    "appointment-00000",
    "appointment-00001",
    "appointment-00002",
    "appointment-00003",
    "appointment-00004",
  ]);

  assert.deepEqual(
    result.appointments.map(
      (appointment) => appointment.patientName
    ),
    [
      "Paciente 0",
      "Paciente 1",
      "Paciente 2",
      "Paciente 3",
      "Paciente 4",
    ]
  );
});

test("Rechaza respuestas incompletas de detalles autorizados", async () => {
  const mock = setup(
    appointmentSeries(2, () => ({})),
    {
      transformAppointmentSnapshots: (snapshots) =>
        snapshots.slice(0, 1),
    }
  );

  await assert.rejects(
    upcoming(mock),
    PRECONDITION
  );
});

test("Rechaza documentos duplicados de detalles autorizados", async () => {
  const mock = setup(
    appointmentSeries(2, () => ({})),
    {
      transformAppointmentSnapshots: (snapshots) => [
        snapshots[0],
        snapshots[0],
      ],
    }
  );

  await assert.rejects(
    upcoming(mock),
    PRECONDITION
  );
});

test("Rechaza referencias incorrectas de citas autorizadas", async () => {
  const mock = setup({
    appointment: createAppointment(),
  }, {
    transformAppointmentSnapshots: (snapshots) => [
      createSnapshot(
        `${CENTER_PATH}/appointments/unexpected`,
        snapshots[0].data()
      ),
    ],
  });

  await assert.rejects(
    upcoming(mock),
    PRECONDITION
  );
});

test("Rechaza documento autorizado inexistente", async () => {
  const mock = setup({
    appointment: createAppointment(),
  }, {
    transformAppointmentSnapshots: (snapshots) => [
      createSnapshot(
        snapshots[0].ref.path,
        undefined
      ),
    ],
  });

  await assert.rejects(
    upcoming(mock),
    PRECONDITION
  );
});

test("Propaga errores de recuperacion de detalles privados", async () => {
  const error = new Error(
    "Error simulado de detalles"
  );

  const mock = setup({
    appointment: createAppointment(),
  }, {
    appointmentReadError: error,
  });

  await assert.rejects(
    upcoming(mock),
    (received) => received === error
  );

  assert.deepEqual(mock.writes, []);
});

test("La recuperacion selectiva no realiza escrituras", async () => {
  const mock = setup(
    appointmentSeries(5, () => ({}))
  );

  await upcoming(mock);

  assert.deepEqual(mock.writes, []);
  assert.equal(mock.appointmentBatches.length, 1);
});

test("El resumen developer no recupera detalles de pacientes reales", async () => {
  const mock = setup({
    realAppointment: createAppointment({
      clientId: "real",
      patientName: "Nombre privado",
    }),

    testAppointment: createAppointment({
      clientId: "test",
      patientName: "Nombre autorizado",
    }),
  }, {
    collections: {
      clients: {
        real: createClient({ isTest: false }),
        test: createClient({ isTest: true }),
      },
    },
  });

  const result = await summary(mock, "developer");

  assert.deepEqual(
    ids(result.upcoming),
    ["testAppointment"]
  );

  assert.deepEqual(
    mock.appointmentBatches,
    [["testAppointment"]]
  );

  assert.equal(
    result.metrics.appointmentsToday,
    0
  );

  assert.equal(
    result.metrics.occupancy.status,
    "open"
  );

  assert.equal(
    JSON.stringify(result).includes("Nombre privado"),
    false
  );

  assert.deepEqual(mock.writes, []);
});


// ==================================================
// OPTIMIZACION DEL CURSOR TEMPORAL
// ==================================================

test("No utiliza cursor temporal en el primer lote", async () => {
  const mock = setup();

  await upcoming(mock);

  assert.deepEqual(
    mock.queries[0].cursor,
    null
  );
});

test("Excluye todos los identificadores de citas de hoy", async () => {
  const mock = setup({
    aaa: createAppointment({
      dateISO: "2026-12-07",
      startTime: "12:00",
      endTime: "13:00",
    }),

    zzz: createAppointment({
      dateISO: "2026-12-07",
      startTime: "12:00",
      endTime: "13:00",
    }),

    future: createAppointment({
      dateISO: "2026-12-07",
      startTime: "13:00",
      endTime: "14:00",
    }),
  });

  assert.deepEqual(
    ids(await upcoming(mock)),
    []
  );

  assert.deepEqual(
    mock.appointmentBatches,
    []
  );
});

test("Excluye tambien las citas posteriores de hoy", async () => {
  const mock = setup({
    morning: createAppointment({
      dateISO: "2026-12-07",
      startTime: "09:00",
      endTime: "10:00",
    }),

    afternoon: createAppointment({
      dateISO: "2026-12-07",
      startTime: "16:00",
      endTime: "17:00",
    }),
  });

  assert.deepEqual(
    ids(await upcoming(mock)),
    []
  );
});

test("Incluye citas de manana independientemente de su hora", async () => {
  const mock = setup({
    tomorrow: createAppointment({
      dateISO: "2026-12-08",
      startTime: "09:00",
      endTime: "10:00",
    }),
  });

  assert.deepEqual(
    ids(await upcoming(mock)),
    ["tomorrow"]
  );
});

test("Citas de hoy no consumen limite de escaneo", async () => {
  const mock = setup({
    ...appointmentSeries(2100, () => ({
      dateISO: "2026-12-07",
      startTime: "09:00",
      endTime: "10:00",
    })),

    future: createAppointment(),
  });

  assert.deepEqual(
    ids(await upcoming(mock)),
    ["future"]
  );

  assert.equal(mock.queries.length, 1);
});

test("Conserva paginacion por documento desde el segundo lote", async () => {
  const mock = setup(
    appointmentSeries(40, (index) => ({
      clientId: index < 30 ? "real" : "test",
    })),
    {
      collections: {
        clients: {
          real: createClient({ isTest: false }),
          test: createClient({ isTest: true }),
        },
      },
    }
  );

  const result = await upcoming(mock, "developer");

  assert.deepEqual(
    mock.queries[0].cursor,
    null
  );

  assert.equal(mock.queries.length, 2);

  assert.equal(
    Array.isArray(mock.queries[1].cursor),
    false
  );

  assert.equal(
    mock.queries[1].cursor.id,
    "appointment-00024"
  );

  assert.deepEqual(ids(result), [
    "appointment-00030",
    "appointment-00031",
    "appointment-00032",
    "appointment-00033",
    "appointment-00034",
  ]);
});

test("No utiliza cursor temporal en horario de verano", async () => {
  const mock = setup();

  await upcoming(
    mock,
    "owner",
    new Date("2026-07-01T10:00:00.000Z")
  );

  assert.deepEqual(
    mock.queries[0].cursor,
    null
  );
});

test("No utiliza cursor temporal al cambiar de dia", async () => {
  const mock = setup();

  await upcoming(
    mock,
    "owner",
    new Date("2026-12-31T23:30:00.000Z")
  );

  assert.deepEqual(
    mock.queries[0].cursor,
    null
  );
});

test("Indicadores diarios conservan citas anteriores", async () => {
  const mock = setup({
    morning: createAppointment({
      dateISO: "2026-12-07",
      startTime: "09:00",
      endTime: "10:00",
      status: "completed",
    }),
  });

  const result = await metrics(mock);

  assert.equal(result.appointmentsToday, 1);
  assert.equal(result.completedToday, 1);
  assert.equal(result.occupancy.occupiedMinutes, 60);

  const query = mock.queries.find(
    (item) => item.name === "appointments"
  );

  assert.equal(query.cursor, null);
});

test("Consulta desde manana conserva limite de cinco detalles", async () => {
  const mock = setup({
    ...appointmentSeries(40, () => ({
      dateISO: "2026-12-07",
      startTime: "09:00",
      endTime: "10:00",
    })),

    ...Object.fromEntries(
      Array.from({ length: 10 }, (_, index) => [
        `future-${index}`,
        createAppointment(),
      ])
    ),
  });

  const result = await upcoming(mock);

  assert.equal(result.appointments.length, 5);
  assert.equal(mock.queries.length, 1);
  assert.equal(mock.appointmentBatches.length, 1);
  assert.equal(mock.appointmentBatches[0].length, 5);
});


// ==================================================
// INICIO: PROXIMAS CITAS DESDE MANANA
// ==================================================

test("Consulta exactamente treinta dias desde manana", async () => {
  const mock = setup();

  const result = await upcoming(mock);

  assert.equal(result.fromDateISO, "2026-12-08");
  assert.equal(result.toDateISO, "2027-01-06");
});

test("Incluye manana a primera hora", async () => {
  const mock = setup({
    early: createAppointment({
      dateISO: "2026-12-08",
      startTime: "00:00",
      endTime: "01:00",
    }),
  });

  assert.deepEqual(
    ids(await upcoming(mock)),
    ["early"]
  );
});

test("Excluye hoy incluso a ultima hora", async () => {
  const mock = setup({
    late: createAppointment({
      dateISO: "2026-12-07",
      startTime: "22:00",
      endTime: "23:00",
    }),
  });

  assert.deepEqual(ids(await upcoming(mock)), []);
});

test("Developer tampoco recibe citas de hoy en proximas", async () => {
  const mock = setup({
    today: createAppointment({
      dateISO: "2026-12-07",
      startTime: "20:00",
      endTime: "21:00",
    }),
  });

  assert.deepEqual(
    ids(await upcoming(mock, "developer")),
    []
  );
});


// ==================================================
// INDICADORES DE PRUEBA DEL DEVELOPER
// ==================================================

test("Developer contabiliza exclusivamente pacientes de prueba", async () => {

  const mock = setup({

    realAppointment: createAppointment({
      clientId: "real",
      dateISO: "2026-12-07",
      startTime: "10:00",
      endTime: "11:00",
      status: "pending",
    }),

    testAppointment: createAppointment({
      clientId: "test",
      dateISO: "2026-12-07",
      startTime: "11:00",
      endTime: "12:00",
      status: "pending",
    }),

  }, {
    collections: {
      clients: {
        real: createClient({ isTest: false }),
        test: createClient({ isTest: true }),
      },
    },
  });

  const result = await metrics(mock, "developer");

  assert.equal(result.appointmentsToday, 1);
  assert.equal(result.pendingToday, 1);
  assert.equal(result.completedToday, 0);
  assert.equal(result.occupancy.bookableMinutes, 480);
  assert.equal(result.occupancy.occupiedMinutes, 60);
  assert.equal(result.occupancy.percentage, 13);

  assert.deepEqual(mock.writes, []);
});

test("Developer ignora isTest almacenado en la cita", async () => {

  const mock = setup({

    realAppointment: createAppointment({
      clientId: "real",
      dateISO: "2026-12-07",
      isTest: true,
    }),

  }, {
    collections: {
      clients: {
        real: createClient({ isTest: false }),
      },
    },
  });

  const result = await metrics(mock, "developer");

  assert.equal(result.appointmentsToday, 0);
  assert.equal(result.pendingToday, 0);
  assert.equal(result.occupancy.occupiedMinutes, 0);
});

test("Developer excluye pacientes eliminados", async () => {

  const mock = setup({

    appointment: createAppointment({
      clientId: "deleted-test",
      dateISO: "2026-12-07",
    }),

  }, {
    collections: {
      clients: {
        "deleted-test": createClient({
          isTest: true,
          deleted: true,
        }),
      },
    },
  });

  const result = await metrics(mock, "developer");

  assert.equal(result.appointmentsToday, 0);
  assert.equal(result.occupancy.occupiedMinutes, 0);
});

test("Developer excluye pacientes inexistentes", async () => {

  const mock = setup({

    appointment: createAppointment({
      clientId: "missing-test",
      dateISO: "2026-12-07",
    }),

  }, {
    collections: {
      clients: {},
    },
  });

  const result = await metrics(mock, "developer");

  assert.equal(result.appointmentsToday, 0);
  assert.equal(result.occupancy.occupiedMinutes, 0);
});

test("Developer excluye citas canceladas y eliminadas", async () => {

  const mock = setup({

    cancelled: createAppointment({
      clientId: "test",
      dateISO: "2026-12-07",
      status: "cancelled",
    }),

    deleted: createAppointment({
      clientId: "test",
      dateISO: "2026-12-07",
      deleted: true,
    }),

  }, {
    collections: {
      clients: {
        test: createClient({ isTest: true }),
      },
    },
  });

  const result = await metrics(mock, "developer");

  assert.equal(result.appointmentsToday, 0);
  assert.equal(result.occupancy.occupiedMinutes, 0);
});

test("Developer contabiliza citas de prueba finalizadas", async () => {

  const mock = setup({

    appointment: createAppointment({
      clientId: "test",
      dateISO: "2026-12-07",
      startTime: "10:00",
      endTime: "11:00",
      status: "completed",
    }),

  }, {
    collections: {
      clients: {
        test: createClient({ isTest: true }),
      },
    },
  });

  const result = await metrics(mock, "developer");

  assert.equal(result.appointmentsToday, 1);
  assert.equal(result.pendingToday, 0);
  assert.equal(result.completedToday, 1);
  assert.equal(result.occupancy.occupiedMinutes, 60);
});

test("Owner conserva indicadores generales con pacientes reales y de prueba", async () => {

  const mock = setup({

    realAppointment: createAppointment({
      clientId: "real",
      dateISO: "2026-12-07",
      startTime: "10:00",
      endTime: "11:00",
    }),

    testAppointment: createAppointment({
      clientId: "test",
      dateISO: "2026-12-07",
      startTime: "11:00",
      endTime: "12:00",
    }),

  }, {
    collections: {
      clients: {
        real: createClient({ isTest: false }),
        test: createClient({ isTest: true }),
      },
    },
  });

  const result = await metrics(mock, "owner");

  assert.equal(result.appointmentsToday, 2);
  assert.equal(result.occupancy.occupiedMinutes, 120);
  assert.equal(result.occupancy.percentage, 25);
});


// ==================================================
// TESTS DE INICIO UNIFICADO V2
// ==================================================

const {
  readAdminHomeSummaryV2,
} = require("../lib/adminHome/adminHomeRepository.js");

const {
  readCenterAppointments,
} = require("../lib/appointments/appointmentDetailsRepository.js");

const {
  Timestamp,
} = require("firebase-admin/firestore");

const HOME_V2_CREATED_AT = Timestamp.fromDate(
  new Date("2026-12-01T09:00:00Z")
);

const HOME_V2_UPDATED_AT = Timestamp.fromDate(
  new Date("2026-12-01T10:00:00Z")
);

function createHomeV2Appointment(overrides = {}) {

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
    sessionPackageUsage: null,

    deleted: false,
    deletedAt: null,
    deletedBy: null,

    cancelledAt: null,
    cancelledBy: null,

    createdAt: HOME_V2_CREATED_AT,
    createdBy: "owner-001",

    updatedAt: HOME_V2_UPDATED_AT,
    updatedBy: "owner-001",

    ...overrides,
  };
}

function createHomeV2Fixtures() {

  return {

    appointments: {

      "today-001": createHomeV2Appointment({
        patientName: "Paciente de prueba",
      }),

      "today-002": createHomeV2Appointment({
        clientId: "patient-real",
        patientName: "Paciente real privado",
        notes: "Nota privada paciente real",
        startTime: "10:00",
        endTime: "11:00",
      }),

      "today-cancelled": createHomeV2Appointment({
        startTime: "11:00",
        endTime: "12:00",
        status: "cancelled",
        cancelledAt: HOME_V2_UPDATED_AT,
        cancelledBy: "owner-001",
      }),

      "today-deleted": createHomeV2Appointment({
        startTime: "12:00",
        endTime: "13:00",
        deleted: true,
        deletedAt: HOME_V2_UPDATED_AT,
        deletedBy: "owner-001",
      }),

      "upcoming-001": createHomeV2Appointment({
        dateISO: "2026-12-08",
      }),

      "upcoming-002": createHomeV2Appointment({
        dateISO: "2026-12-09",
        clientId: "patient-real",
        patientName: "Paciente real privado",
      }),
    },

    options: {

      collections: {

        clients: {

          "patient-001": createClient({
            isTest: true,
          }),

          "patient-real": createClient({
            isTest: false,
          }),
        },
      },
    },
  };
}

function setupHomeV2() {

  const fixtures = createHomeV2Fixtures();

  return setup(
    fixtures.appointments,
    fixtures.options
  );
}

function summaryV2(mock, role = "owner", now = NOW) {

  return readAdminHomeSummaryV2(
    mock.transaction,
    mock.centerRef,
    mock.centerSnapshot,
    role,
    now
  );
}

test("Inicio V2 devuelve el resumen y las citas de hoy", async () => {

  const mock = setupHomeV2();

  const result = await summaryV2(mock);

  assert.equal(result.success, true);
  assert.equal(result.timezone, "Europe/Madrid");
  assert.equal(result.dateISO, "2026-12-07");

  assert.equal(result.center.name, "MA Fisioterapia");

  assert.deepEqual(
    result.todayAppointments.map((item) => item.id),
    ["today-001", "today-002"]
  );

  assert.deepEqual(mock.writes, []);
});

test("Inicio V2 excluye citas canceladas y eliminadas", async () => {

  const mock = setupHomeV2();

  const result = await summaryV2(mock);

  assert.ok(
    result.todayAppointments.every(
      (item) =>
        item.deleted === false &&
        item.status !== "cancelled"
    )
  );

  assert.equal(
    result.todayAppointments.some(
      (item) => item.id === "today-cancelled"
    ),
    false
  );

  assert.equal(
    result.todayAppointments.some(
      (item) => item.id === "today-deleted"
    ),
    false
  );
});

test("Inicio V2 developer solo recibe citas de prueba", async () => {

  const mock = setupHomeV2();

  const result = await summaryV2(
    mock,
    "developer"
  );

  assert.deepEqual(
    result.todayAppointments.map((item) => item.id),
    ["today-001"]
  );

  assert.deepEqual(
    ids(result.upcoming),
    ["upcoming-001"]
  );

  const serialized = JSON.stringify(result);

  assert.equal(
    serialized.includes("Paciente real privado"),
    false
  );

  assert.equal(
    serialized.includes("Nota privada paciente real"),
    false
  );
});

test("Inicio V2 conserva citas completas autorizadas", async () => {

  const mock = setupHomeV2();

  const result = await summaryV2(mock);

  const appointment = result.todayAppointments[0];

  assert.equal(appointment.visibility, "full");
  assert.equal(appointment.clientId, "patient-001");
  assert.equal(appointment.serviceId, "service-001");
  assert.equal(appointment.durationMinutes, 60);
  assert.equal(appointment.currency, "EUR");

  assert.equal(typeof appointment.version, "string");

  assert.ok(appointment.version.length > 0);
});

for (const role of ["owner", "developer"]) {

  test(`Inicio V2 conserva el resumen original: ${role}`, async () => {

    const legacyMock = setupHomeV2();
    const unifiedMock = setupHomeV2();

    const legacy = await summary(
      legacyMock,
      role
    );

    const unified = await summaryV2(
      unifiedMock,
      role
    );

    const {
      todayAppointments,
      ...unifiedSummary
    } = unified;

    assert.deepEqual(
      unifiedSummary,
      legacy
    );

    assert.ok(Array.isArray(todayAppointments));

    assert.deepEqual(unifiedMock.writes, []);
  });

  test(`Inicio V2 conserva las citas autorizadas: ${role}`, async () => {

    const legacyMock = setupHomeV2();
    const unifiedMock = setupHomeV2();

    const legacyAppointments =
      await readCenterAppointments(
        legacyMock.transaction,
        legacyMock.centerRef,
        role,
        {
          fromDateISO: "2026-12-07",
          toDateISO: "2026-12-07",
        }
      );

    const expected = legacyAppointments
      .filter(
        (item) =>
          item.visibility === "full" &&
          item.deleted === false &&
          item.status !== "cancelled"
      );

    const unified = await summaryV2(
      unifiedMock,
      role
    );

    assert.deepEqual(
      unified.todayAppointments,
      expected
    );
  });

  test(`Inicio V2 consulta las citas una vez por intervalo: ${role}`, async () => {

    const mock = setupHomeV2();

    await summaryV2(mock, role);

    const appointmentReads = mock.reads.filter(
      (read) =>
        read.type === "query" &&
        read.collection === "appointments"
    );

    // Una consulta de hoy y una de proximas citas.
    assert.equal(appointmentReads.length, 2);

    const specialReads = mock.reads.filter(
      (read) =>
        read.type === "query" &&
        read.collection === "specialSchedules"
    );

    const vacationReads = mock.reads.filter(
      (read) =>
        read.type === "query" &&
        read.collection === "vacations"
    );

    assert.equal(specialReads.length, 1);
    assert.equal(vacationReads.length, 1);
  });

  test(`Inicio V2 reutiliza pacientes entre hoy y proximas citas: ${role}`, async () => {

    const mock = setupHomeV2();

    await summaryV2(mock, role);

    const patientReads = mock.clientBatches.flat();

    assert.equal(
      patientReads.filter(
        (id) => id === "patient-001"
      ).length,
      1
    );

    assert.equal(
      patientReads.filter(
        (id) => id === "patient-real"
      ).length,
      1
    );

    assert.equal(patientReads.length, 2);
  });
}

test("Inicio V2 vacio no recupera pacientes", async () => {

  const mock = setup();

  const result = await summaryV2(mock);

  assert.deepEqual(result.todayAppointments, []);
  assert.deepEqual(result.upcoming.appointments, []);
  assert.deepEqual(mock.clientBatches, []);
  assert.deepEqual(mock.writes, []);
});

test("Inicio V2 rechaza roles no autorizados", async () => {

  const mock = setupHomeV2();

  await assert.rejects(
    () => summaryV2(mock, "patient"),
    DENIED
  );

  assert.deepEqual(mock.reads, []);
});

test("Inicio V2 rechaza una referencia temporal invalida", async () => {

  const mock = setupHomeV2();

  await assert.rejects(
    () => summaryV2(
      mock,
      "owner",
      new Date("invalid")
    ),
    PRECONDITION
  );

  assert.deepEqual(mock.reads, []);
});

test("Inicio V2 no reutiliza permisos entre peticiones", async () => {

  const firstMock = setupHomeV2();

  const first = await summaryV2(
    firstMock,
    "developer"
  );

  assert.equal(first.todayAppointments.length, 1);

  const fixtures = createHomeV2Fixtures();

  fixtures.options.collections.clients[
    "patient-001"
  ].isTest = false;

  const secondMock = setup(
    fixtures.appointments,
    fixtures.options
  );

  const second = await summaryV2(
    secondMock,
    "developer"
  );

  assert.deepEqual(second.todayAppointments, []);
  assert.deepEqual(second.upcoming.appointments, []);

  assert.ok(
    secondMock.clientBatches.flat().includes(
      "patient-001"
    )
  );
});
