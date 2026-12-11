const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ts = require("typescript");

// ==================================================
// CARGAR SERVICIO SIN CONECTAR CON FIREBASE
// ==================================================

const sourcePath = path.resolve(
  __dirname,
  "../src/services/centerAppointments.ts"
);

const source = fs.readFileSync(
  sourcePath,
  "utf8"
);

const compiled = ts.transpileModule(
  source,
  {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  }
).outputText;

const buildDir =
  process.env.APPOINTMENT_CALENDAR_TEST_BUILD_DIR;

assert.ok(
  buildDir,
  "Ejecutar mediante npm run test:frontend"
);

const appointmentTypes = require(
  path.join(
    buildDir,
    "types/centerAppointments.js"
  )
);

const scheduleDates = require(
  path.join(
    buildDir,
    "utils/centerScheduleDates.js"
  )
);

// ==================================================
// DATOS DE PRUEBA
// ==================================================

const CLIENT_ID = "patient-test";

const BASE_INPUT = {
  clientId: CLIENT_ID,
  view: "upcoming",
};

function appointment(overrides = {}) {
  return {
    id: "appointment-001",

    visibility: "full",

    clientId: CLIENT_ID,
    patientName: "Paciente Prueba",

    serviceId: "service-test",
    serviceName: "Fisioterapia",

    priceCents: 5000,
    currency: "EUR",

    dateISO: "2026-12-08",
    startTime: "09:00",
    endTime: "10:00",

    durationMinutes: 60,
    timezone: "Europe/Madrid",

    status: "confirmed",
    source: "admin",

    notes: "",

    recurrenceId: null,
    clinicalEpisodeId: null,
    clinicalSessionId: null,

    sessionPackageUsage: null,

    deleted: false,
    deletedAt: null,
    deletedBy: null,

    cancelledAt: null,
    cancelledBy: null,

    createdAt: "2026-12-01T10:00:00.000Z",
    createdBy: "owner-test",

    updatedAt: "2026-12-01T10:00:00.000Z",
    updatedBy: "owner-test",

    version: "1796119200:000000000",

    ...overrides,
  };
}

function cursor(item) {
  return {
    appointmentId: item.id,
    dateISO: item.dateISO,
    startTime: item.startTime,
  };
}

function response(overrides = {}) {
  return {
    success: true,
    clientId: CLIENT_ID,
    view: "upcoming",
    timezone: "Europe/Madrid",
    appointments: [],
    hasMore: false,
    nextCursor: null,

    ...overrides,
  };
}

function setup(data, error = null) {
  const calls = [];

  const module = {
    exports: {},
  };

  function mockRequire(name) {

    if (name === "../utils/performanceMonitor") {

      const monitorSource = fs.readFileSync(
        path.resolve(
          __dirname,
          "../src/utils/performanceMonitor.ts"
        ),
        "utf8"
      );

      const monitorCompiled = ts.transpileModule(
        monitorSource,
        {
          compilerOptions: {
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.CommonJS,
          },
        }
      ).outputText;

      const monitorModule = {
        exports: {},
      };

      const monitorFactory = vm.runInThisContext(
        "(function(module, exports) {" +
          monitorCompiled +
          "\n})"
      );

      monitorFactory(
        monitorModule,
        monitorModule.exports
      );

      return monitorModule.exports;
    }

    switch (name) {

      case "../utils/centerAppointmentsValidation": {
        const validationPath = path.resolve(
          __dirname,
          "../src/utils/centerAppointmentsValidation.ts"
        );

        const validationCompiled = ts.transpileModule(
          fs.readFileSync(validationPath, "utf8"),
          {
            compilerOptions: {
              target: ts.ScriptTarget.ES2022,
              module: ts.ModuleKind.CommonJS,
              esModuleInterop: true,
            },
          }
        ).outputText;

        const validationModule = { exports: {} };

        const validationFactory = vm.runInThisContext(
          "(function(require, module, exports) {" +
            validationCompiled +
            "\n})"
        );

        validationFactory(
          mockRequire,
          validationModule,
          validationModule.exports
        );

        return validationModule.exports;
      }

      case "../utils/centerAvailabilityValidation": {
        const validationPath = path.resolve(
          __dirname,
          "../src/utils/centerAvailabilityValidation.ts"
        );

        const validationCompiled = ts.transpileModule(
          fs.readFileSync(validationPath, "utf8"),
          {
            compilerOptions: {
              target: ts.ScriptTarget.ES2022,
              module: ts.ModuleKind.CommonJS,
              esModuleInterop: true,
            },
          }
        ).outputText;

        const validationModule = { exports: {} };

        const validationFactory = vm.runInThisContext(
          "(function(require, module, exports) {" +
            validationCompiled +
            "\n})"
        );

        validationFactory(
          (name) => {
            if (name === '../types/centerSchedulePermissions') {
              return {
                isCenterSchedulePermissions(value) {
                  return (
                    value !== null &&
                    typeof value === 'object' &&
                    typeof value.canWriteSchedules === 'boolean' &&
                    typeof value.canReadPrivateReasons === 'boolean'
                  );
                },
              };
            }

            return mockRequire(name);
          },
          validationModule,
          validationModule.exports
        );

        return validationModule.exports;
      }

      case "firebase/functions":
        return {
          httpsCallable: (_functions, callableName) =>
            async (input) => {

              calls.push({
                name: callableName,
                input,
              });

              if (error) {
                throw error;
              }

              return { data };
            },
        };

      case "../lib/firebase":
        return {
          functions: {},
        };

      case "../types/centerAppointments":
        return appointmentTypes;

      case "../utils/centerScheduleDates":
        return scheduleDates;

      case "../types/centerSchedulePermissions":
        return {
          isCenterSchedulePermissions: () => true,
        };

      default:
        throw new Error(
          `Dependencia no simulada: ${name}`
        );
    }
  }

  const execute = vm.runInThisContext(
    `(function(require, module, exports) {
      ${compiled}
    })`,
    {
      filename: sourcePath,
    }
  );

  execute(
    mockRequire,
    module,
    module.exports
  );

  return {
    calls,
    query: module.exports.getPatientAppointments,
  };
}

// ==================================================
// PETICIONES VALIDAS
// ==================================================

test("Utiliza la Cloud Function correcta", async () => {
  const mock = setup(response());

  await mock.query(BASE_INPUT);

  assert.equal(mock.calls.length, 1);

  assert.equal(
    mock.calls[0].name,
    "getPatientAppointments"
  );
});

test("Utiliza 20 citas por defecto", async () => {
  const mock = setup(response());

  await mock.query(BASE_INPUT);

  assert.equal(
    mock.calls[0].input.pageSize,
    20
  );
});

test("Permite solicitar 50 citas", async () => {
  const mock = setup(response());

  await mock.query({
    ...BASE_INPUT,
    pageSize: 50,
  });

  assert.equal(
    mock.calls[0].input.pageSize,
    50
  );
});

test("Omite el cursor cuando no existe", async () => {
  const mock = setup(response());

  await mock.query(BASE_INPUT);

  assert.equal(
    "cursor" in mock.calls[0].input,
    false
  );
});

test("Devuelve una pagina vacia valida", async () => {
  const mock = setup(response());

  const result = await mock.query(BASE_INPUT);

  assert.deepEqual(result.appointments, []);

  assert.equal(result.hasMore, false);
  assert.equal(result.nextCursor, null);
});

test("Devuelve una cita completa", async () => {
  const item = appointment();

  const mock = setup(
    response({
      appointments: [item],
    })
  );

  const result = await mock.query(BASE_INPUT);

  assert.deepEqual(
    result.appointments,
    [item]
  );
});

// ==================================================
// PETICIONES INCORRECTAS
// ==================================================

for (const pageSize of [
  0, -1, 51, 100, 1.5, NaN, Infinity, "20", null
]) {
  test(
    `Rechaza pageSize invalido: ${pageSize}`,
    async () => {

      const mock = setup(response());

      await assert.rejects(
        mock.query({
          ...BASE_INPUT,
          pageSize,
        })
      );

      assert.equal(mock.calls.length, 0);
    }
  );
}

for (const clientId of [
  "",
  " ",
  "../patient",
  "patients/test",
  "__reserved__",
  null,
  123,
]) {
  test(
    `Rechaza paciente invalido: ${clientId}`,
    async () => {

      const mock = setup(response());

      await assert.rejects(
        mock.query({
          ...BASE_INPUT,
          clientId,
        })
      );

      assert.equal(mock.calls.length, 0);
    }
  );
}

for (const view of [
  "all", "past", "", null, "UPCOMING"
]) {
  test(
    `Rechaza vista invalida: ${view}`,
    async () => {

      const mock = setup(response());

      await assert.rejects(
        mock.query({
          ...BASE_INPUT,
          view,
        })
      );

      assert.equal(mock.calls.length, 0);
    }
  );
}

for (const invalidCursor of [
  null,
  {},
  [],
  {
    appointmentId: "appointment-001",
    dateISO: "2026-02-30",
    startTime: "09:00",
  },
  {
    appointmentId: "appointment-001",
    dateISO: "2026-12-08",
    startTime: "25:00",
  },
]) {
  test(
    `Rechaza cursor incorrecto: ${JSON.stringify(invalidCursor)}`,
    async () => {

      const mock = setup(response());

      await assert.rejects(
        mock.query({
          ...BASE_INPUT,
          cursor: invalidCursor,
        })
      );

      assert.equal(mock.calls.length, 0);
    }
  );
}

// ==================================================
// CONTRATO DE RESPUESTA
// ==================================================

for (const [label, overrides] of [
  ["success incorrecto", { success: false }],
  ["otro paciente", { clientId: "another-patient" }],
  ["otra vista", { view: "history" }],
  ["otra zona horaria", { timezone: "UTC" }],
  ["citas nulas", { appointments: null }],
  ["hasMore incorrecto", { hasMore: "true" }],
  ["cursor ausente", { hasMore: true }],
  [
    "cursor sin continuacion",
    { nextCursor: cursor(appointment()) },
  ],
]) {
  test(
    `Rechaza respuesta: ${label}`,
    async () => {

      const mock = setup(
        response(overrides)
      );

      await assert.rejects(
        mock.query(BASE_INPUT)
      );
    }
  );
}

test("Rechaza mas citas que el limite solicitado", async () => {
  const mock = setup(
    response({
      appointments: [
        appointment(),
        appointment({
          id: "appointment-002",
        }),
      ],
    })
  );

  await assert.rejects(
    mock.query({
      ...BASE_INPUT,
      pageSize: 1,
    })
  );
});

// ==================================================
// INTEGRIDAD DE CITAS
// ==================================================

for (const [label, overrides] of [
  ["otro paciente", { clientId: "another-patient" }],
  ["cita restringida", { visibility: "restricted" }],
  ["cita eliminada", { deleted: true }],
  ["ID incorrecto", { id: "../appointment" }],
  ["fecha incorrecta", { dateISO: "2026-02-30" }],
  ["hora incorrecta", { startTime: "25:00" }],
  ["fin anterior al inicio", { endTime: "08:00" }],
  ["duracion incorrecta", { durationMinutes: 30 }],
  ["zona horaria incorrecta", { timezone: "UTC" }],
  ["estado incorrecto", { status: "unknown" }],
  ["precio negativo", { priceCents: -1 }],
  ["moneda incorrecta", { currency: "USD" }],
  ["origen incorrecto", { source: "unknown" }],
  ["nombre vacio", { patientName: "" }],
  ["servicio vacio", { serviceName: "" }],
  ["notas incorrectas", { notes: null }],
  ["version corta", { version: "123:0" }],
  ["version larga", { version: "123:0000000000" }],
  ["version incorrecta", { version: "invalid" }],
  ["serie incorrecta", { recurrenceId: "../series" }],
  ["episodio incorrecto", { clinicalEpisodeId: "../episode" }],
  [
    "sesion sin episodio",
    {
      clinicalEpisodeId: null,
      clinicalSessionId: "session-001",
    },
  ],
]) {
  test(
    `Rechaza cita: ${label}`,
    async () => {

      const mock = setup(
        response({
          appointments: [
            appointment(overrides),
          ],
        })
      );

      await assert.rejects(
        mock.query(BASE_INPUT)
      );
    }
  );
}

test("Conserva las referencias clinicas", async () => {
  const item = appointment({
    clinicalEpisodeId: "episode-001",
    clinicalSessionId: "session-001",
  });

  const mock = setup(
    response({
      appointments: [item],
    })
  );

  const result = await mock.query(BASE_INPUT);

  assert.equal(
    result.appointments[0].clinicalEpisodeId,
    "episode-001"
  );

  assert.equal(
    result.appointments[0].clinicalSessionId,
    "session-001"
  );
});

// ==================================================
// ORDEN Y DUPLICADOS
// ==================================================

const first = appointment();

const second = appointment({
  id: "appointment-002",
  dateISO: "2026-12-09",
});

test("Acepta proximas citas ascendentes", async () => {
  const mock = setup(
    response({
      appointments: [first, second],
    })
  );

  const result = await mock.query(BASE_INPUT);

  assert.equal(
    result.appointments.length,
    2
  );
});

test("Rechaza proximas citas desordenadas", async () => {
  const mock = setup(
    response({
      appointments: [second, first],
    })
  );

  await assert.rejects(
    mock.query(BASE_INPUT)
  );
});

test("Acepta historial descendente", async () => {
  const mock = setup(
    response({
      view: "history",
      appointments: [
        { ...second, status: "completed" },
        { ...first, status: "completed" },
      ],
    })
  );

  const result = await mock.query({
    ...BASE_INPUT,
    view: "history",
  });

  assert.equal(
    result.appointments.length,
    2
  );
});

test("Rechaza historial ascendente", async () => {
  const mock = setup(
    response({
      view: "history",
      appointments: [
        { ...first, status: "completed" },
        { ...second, status: "completed" },
      ],
    })
  );

  await assert.rejects(
    mock.query({
      ...BASE_INPUT,
      view: "history",
    })
  );
});

test("Rechaza citas duplicadas", async () => {
  const mock = setup(
    response({
      appointments: [first, first],
    })
  );

  await assert.rejects(
    mock.query(BASE_INPUT)
  );
});

// ==================================================
// PAGINACION
// ==================================================

test("Acepta pagina vacia con continuacion", async () => {
  const nextCursor = cursor(second);

  const mock = setup(
    response({
      hasMore: true,
      nextCursor,
    })
  );

  const result = await mock.query(BASE_INPUT);

  assert.equal(result.appointments.length, 0);
  assert.equal(result.hasMore, true);

  assert.deepEqual(
    result.nextCursor,
    nextCursor
  );
});

test("Acepta cursor de la ultima cita", async () => {
  const mock = setup(
    response({
      appointments: [first],
      hasMore: true,
      nextCursor: cursor(first),
    })
  );

  const result = await mock.query(BASE_INPUT);

  assert.deepEqual(
    result.nextCursor,
    cursor(first)
  );
});

test("Acepta cursor posterior a la ultima cita", async () => {
  const mock = setup(
    response({
      appointments: [first],
      hasMore: true,
      nextCursor: cursor(second),
    })
  );

  await mock.query(BASE_INPUT);
});

test("Rechaza cursor anterior a la ultima cita", async () => {
  const mock = setup(
    response({
      appointments: [second],
      hasMore: true,
      nextCursor: cursor(first),
    })
  );

  await assert.rejects(
    mock.query(BASE_INPUT)
  );
});

test("Rechaza cursor sin avance", async () => {
  const nextCursor = cursor(first);

  const mock = setup(
    response({
      hasMore: true,
      nextCursor,
    })
  );

  await assert.rejects(
    mock.query({
      ...BASE_INPUT,
      cursor: nextCursor,
    })
  );
});

test("Rechaza citas anteriores al cursor", async () => {
  const mock = setup(
    response({
      appointments: [first],
    })
  );

  await assert.rejects(
    mock.query({
      ...BASE_INPUT,
      cursor: cursor(second),
    })
  );
});

test("Envia correctamente el cursor solicitado", async () => {
  const mock = setup(
    response({
      appointments: [second],
    })
  );

  await mock.query({
    ...BASE_INPUT,
    cursor: cursor(first),
  });

  assert.deepEqual(
    mock.calls[0].input.cursor,
    cursor(first)
  );
});

// ==================================================
// BONOS
// ==================================================

const usage = {
  packageId: "package-001",
  movementId: "movement-001",
  consumedAt: "2026-12-08T10:00:00.000Z",
  consumedBy: "owner-test",
  refund: null,
};

test("Conserva el consumo de bono", async () => {
  const mock = setup(
    response({
      view: "history",
      appointments: [
        appointment({
          status: "completed",
          sessionPackageUsage: usage,
        }),
      ],
    })
  );

  const result = await mock.query({
    ...BASE_INPUT,
    view: "history",
  });

  assert.deepEqual(
    result.appointments[0].sessionPackageUsage,
    usage
  );
});

test("Rechaza consumo de bono en cita confirmada", async () => {
  const mock = setup(
    response({
      appointments: [
        appointment({
          sessionPackageUsage: usage,
        }),
      ],
    })
  );

  await assert.rejects(
    mock.query(BASE_INPUT)
  );
});

test("Normaliza bono ausente a null", async () => {
  const item = appointment();

  delete item.sessionPackageUsage;

  const mock = setup(
    response({
      appointments: [item],
    })
  );

  const result = await mock.query(BASE_INPUT);

  assert.equal(
    result.appointments[0].sessionPackageUsage,
    null
  );
});

test("Conserva la devolucion de bono", async () => {
  const refundedUsage = {
    ...usage,

    refund: {
      movementId: "movement-002",
      refundedAt: "2026-12-09T10:00:00.000Z",
      refundedBy: "owner-test",
      reason: "Correccion administrativa",
    },
  };

  const mock = setup(
    response({
      view: "history",
      appointments: [
        appointment({
          status: "completed",
          sessionPackageUsage: refundedUsage,
        }),
      ],
    })
  );

  const result = await mock.query({
    ...BASE_INPUT,
    view: "history",
  });

  assert.deepEqual(
    result.appointments[0].sessionPackageUsage,
    refundedUsage
  );
});

// ==================================================
// ERRORES FIREBASE
// ==================================================

test("Propaga errores de permisos de Firebase", async () => {
  const error = Object.assign(
    new Error("Permission denied"),
    {
      code: "functions/permission-denied",
    }
  );

  const mock = setup(null, error);

  await assert.rejects(
    mock.query(BASE_INPUT),
    {
      code: "functions/permission-denied",
    }
  );
});

test("Propaga errores de conexion", async () => {
  const error = Object.assign(
    new Error("Unavailable"),
    {
      code: "functions/unavailable",
    }
  );

  const mock = setup(null, error);

  await assert.rejects(
    mock.query(BASE_INPUT),
    {
      code: "functions/unavailable",
    }
  );
});

test("No modifica la peticion original", async () => {
  const input = Object.freeze({
    ...BASE_INPUT,
    pageSize: 20,
  });

  const mock = setup(response());

  await mock.query(input);

  assert.deepEqual(input, {
    ...BASE_INPUT,
    pageSize: 20,
  });
});
