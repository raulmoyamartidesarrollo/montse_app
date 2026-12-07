const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const {
  appointment,
  ownerResponse,
  developerResponse,
  unavailableOccupancy,
} = require("./helpers/adminHomeFixtures.cjs");

const buildDir = process.env.ADMIN_HOME_TEST_BUILD_DIR;

assert.ok(
  buildDir,
  "Ejecutar mediante npm run test:frontend"
);

const {
  validateAdminHomeResponse: validate,
} = require(
  path.join(
    buildDir,
    "utils/adminHomeValidation.js"
  )
);

const INVALID = /La respuesta de Inicio no es válida/;

// ==================================================
// RESPUESTAS VALIDAS
// ==================================================

test("Acepta respuesta owner", () => {
  const data = ownerResponse();
  assert.deepEqual(validate(data), data);
});

test("Acepta respuesta developer", () => {
  const data = developerResponse();
  assert.deepEqual(validate(data), data);
});

test("Acepta ausencia de proximas citas", () => {
  const data = ownerResponse();
  data.upcoming.appointments = [];
  assert.deepEqual(validate(data), data);
});

test("Acepta indicadores a cero", () => {
  const data = ownerResponse();

  data.upcoming.appointments = [];

  data.metrics.appointmentsToday = 0;
  data.metrics.pendingToday = 0;
  data.metrics.completedToday = 0;
  data.metrics.occupancy.percentage = 0;
  data.metrics.occupancy.occupiedMinutes = 0;

  assert.deepEqual(validate(data), data);
});

test("Acepta ocupacion completa", () => {
  const data = ownerResponse();

  data.metrics.occupancy.percentage = 100;
  data.metrics.occupancy.occupiedMinutes = 480;

  assert.deepEqual(validate(data), data);
});

for (const status of [
  "closed",
  "vacation",
  "unconfigured",
  "no_slots",
]) {
  test(`Acepta ocupacion no disponible: ${status}`, () => {
    const data = ownerResponse();

    data.metrics.occupancy =
      unavailableOccupancy(status);

    assert.deepEqual(validate(data), data);
  });
}

// ==================================================
// PRECISION NUMERICA
// ==================================================

test("Acepta redondeo real del backend para 276/480", () => {
  const data = ownerResponse();

  data.metrics.occupancy = {
    percentage: 57,
    bookableMinutes: 480,
    occupiedMinutes: 276,
    status: "open",
  };

  assert.deepEqual(validate(data), data);
});

test("Rechaza porcentaje incompatible con backend", () => {
  const data = ownerResponse();

  data.metrics.occupancy = {
    percentage: 58,
    bookableMinutes: 480,
    occupiedMinutes: 276,
    status: "open",
  };

  assert.throws(() => validate(data), INVALID);
});

test("Acepta todas las discrepancias de redondeo detectadas", () => {
  const data = ownerResponse();

  let checked = 0;

  for (let total = 1; total <= 1440; total++) {
    for (let occupied = 0; occupied <= total; occupied++) {

      const backend = Math.round(
        (occupied / total) * 100
      );

      const previous = Math.round(
        occupied * 100 / total
      );

      if (backend === previous) {
        continue;
      }

      data.metrics.occupancy = {
        percentage: backend,
        bookableMinutes: total,
        occupiedMinutes: occupied,
        status: "open",
      };

      assert.equal(
        validate(data).metrics.occupancy.percentage,
        backend
      );

      checked++;
    }
  }

  assert.equal(checked, 57);
});

// ==================================================
// CONTRATO Y CAMPOS INCORRECTOS
// ==================================================

const invalidCases = [
  ["success incorrecto", d => d.success = false],

  ["timezone incorrecta", d => d.timezone = "UTC"],

  ["fecha de calculo incorrecta",
    d => d.calculatedAt = "incorrecta"],

  ["fecha imposible",
    d => d.dateISO = "2026-02-30"],

  ["fecha incoherente",
    d => d.dateISO = "2026-12-08"],

  ["nombre vacio", d => d.center.name = ""],

  ["nombre con espacios sobrantes",
    d => d.center.name = " Centro "],

  ["nombre demasiado largo",
    d => d.center.name = "a".repeat(301)],

  ["permiso no booleano",
    d => d.permissions.canViewCenterMetrics = 1],

  ["permiso de citas incorrecto",
    d => d.permissions.canViewTestAppointments = false],

  ["permiso de indicadores de prueba no booleano",
    d => d.permissions.canViewTestMetrics = 1],

  ["permiso de indicadores de prueba ausente",
    d => delete d.permissions.canViewTestMetrics],

  ["metricas visibles sin permisos",
    d => {
      d.permissions.canViewCenterMetrics = false;
      d.permissions.canViewTestMetrics = false;
    }],

  ["citas negativas",
    d => d.metrics.appointmentsToday = -1],

  ["citas decimales",
    d => d.metrics.appointmentsToday = 1.5],

  ["citas como texto",
    d => d.metrics.appointmentsToday = "2"],

  ["citas no finitas",
    d => d.metrics.appointmentsToday = Infinity],

  ["pendientes superiores al total",
    d => d.metrics.pendingToday = 3],

  ["recuentos incompatibles",
    d => d.metrics.completedToday = 2],

  ["porcentaje negativo",
    d => d.metrics.occupancy.percentage = -1],

  ["porcentaje superior a cien",
    d => d.metrics.occupancy.percentage = 101],

  ["porcentaje incoherente",
    d => d.metrics.occupancy.percentage = 50],

  ["minutos reservables a cero",
    d => d.metrics.occupancy.bookableMinutes = 0],

  ["jornada superior a 24 horas",
    d => d.metrics.occupancy.bookableMinutes = 1441],

  ["minutos ocupados superiores a reservables",
    d => d.metrics.occupancy.occupiedMinutes = 481],

  ["estado de ocupacion desconocido",
    d => d.metrics.occupancy.status = "unknown"],

  ["ocupacion restringida para owner",
    d => d.metrics.occupancy =
      unavailableOccupancy("restricted")],

  ["centro cerrado con porcentaje",
    d => d.metrics.occupancy.status = "closed"],

  ["inicio de intervalo incorrecto",
    d => d.upcoming.fromDateISO = "2026-12-07"],

  ["fin de intervalo incorrecto",
    d => d.upcoming.toDateISO = "2027-01-07"],

  ["lista de citas incorrecta",
    d => d.upcoming.appointments = null],

  ["identificador vacio",
    d => d.upcoming.appointments[0].appointmentId = ""],

  ["identificador con barra",
    d => d.upcoming.appointments[0].appointmentId = "a/b"],

  ["identificador reservado",
    d => d.upcoming.appointments[0].appointmentId = "__test__"],

  ["identificador demasiado largo",
    d => d.upcoming.appointments[0].appointmentId =
      "a".repeat(129)],

  ["paciente sin nombre",
    d => d.upcoming.appointments[0].patientName = ""],

  ["servicio sin nombre",
    d => d.upcoming.appointments[0].serviceName = ""],

  ["cita fuera del intervalo",
    d => d.upcoming.appointments[0].dateISO = "2027-01-07"],

  ["cita de fecha anterior",
    d => d.upcoming.appointments[0].dateISO = "2026-12-06"],

  ["hora incorrecta",
    d => d.upcoming.appointments[0].startTime = "25:00"],

  ["duracion incorrecta",
    d => d.upcoming.appointments[0].durationMinutes = 30],

  ["intervalo horario incorrecto",
    d => d.upcoming.appointments[0].endTime = "10:30"],

  ["estado cancelado",
    d => d.upcoming.appointments[0].status = "cancelled"],

  ["estado finalizado",
    d => d.upcoming.appointments[0].status = "completed"],

  ["campo obligatorio ausente",
    d => delete d.center.name],

  ["campo adicional en respuesta",
    d => d.internalData = {}],

  ["campo adicional en centro",
    d => d.center.address = "Direccion de prueba"],

  ["campo adicional en permisos",
    d => d.permissions.role = "owner"],

  ["campo adicional en metricas",
    d => d.metrics.revenue = 100],

  ["campo adicional en ocupacion",
    d => d.metrics.occupancy.internalData = {}],

  ["campo adicional en proximas citas",
    d => d.upcoming.total = 1],
];

for (const [label, change] of invalidCases) {
  test(`Rechaza ${label}`, () => {
    const data = ownerResponse();

    change(data);

    assert.throws(
      () => validate(data),
      INVALID
    );
  });
}

for (const value of [
  null,
  undefined,
  [],
  true,
  123,
  "respuesta",
  {},
]) {
  test(`Rechaza respuesta incompleta: ${String(value)}`, () => {
    assert.throws(
      () => validate(value),
      INVALID
    );
  });
}

for (const field of [
  "notes",
  "phone",
  "email",
  "clientId",
  "clinicalEpisodeId",
  "clinicalSessionId",
  "sessionPackageUsage",
  "priceCents",
]) {
  test(`Rechaza campo no previsto en cita: ${field}`, () => {
    const data = ownerResponse();

    data.upcoming.appointments[0][field] = "test";

    assert.throws(
      () => validate(data),
      INVALID
    );
  });
}

// ==================================================
// DEVELOPER
// ==================================================

for (const field of [
  "appointmentsToday",
  "pendingToday",
  "completedToday",
]) {
  test(`Rechaza indicador developer nulo: ${field}`, () => {
    const data = developerResponse();

    data.metrics[field] = null;

    assert.throws(
      () => validate(data),
      INVALID
    );
  });
}

test("Acepta ocupacion abierta para developer autorizado", () => {
  const data = developerResponse();

  data.metrics.appointmentsToday = 2;
  data.metrics.pendingToday = 1;

  data.metrics.occupancy =
    ownerResponse().metrics.occupancy;

  assert.deepEqual(validate(data), data);
});

// ==================================================
// FECHAS Y PROXIMAS CITAS
// ==================================================

test("Acepta cita pendiente", () => {
  const data = ownerResponse();

  data.upcoming.appointments[0].status = "pending";

  assert.deepEqual(validate(data), data);
});

test("Rechaza cita de hoy en el minuto actual", () => {
  const data = ownerResponse();

  data.upcoming.appointments = [
    appointment({
      dateISO: "2026-12-07",
      startTime: "09:00",
      endTime: "10:00",
    }),
  ];

  assert.throws(() => validate(data), INVALID);
});

test("Acepta cita de manana anterior a la hora actual", () => {
  const data = ownerResponse();

  data.upcoming.appointments = [
    appointment({
      dateISO: "2026-12-08",
      startTime: "08:00",
      endTime: "09:00",
    }),
  ];

  assert.deepEqual(validate(data), data);
});

test("Acepta cita del ultimo dia del intervalo", () => {
  const data = ownerResponse();

  data.upcoming.appointments[0].dateISO = "2027-01-06";

  assert.deepEqual(validate(data), data);
});

test("Acepta exactamente cinco citas", () => {
  const data = ownerResponse();

  data.upcoming.appointments = Array.from(
    { length: 5 },
    (_, index) => appointment({
      appointmentId: `appointment-${index}`,
      dateISO: `2026-12-${String(8 + index).padStart(2, "0")}`,
    })
  );

  assert.deepEqual(validate(data), data);
});

test("Rechaza seis citas", () => {
  const data = ownerResponse();

  data.upcoming.appointments = Array.from(
    { length: 6 },
    (_, index) => appointment({
      appointmentId: `appointment-${index}`,
      dateISO: `2026-12-${String(8 + index).padStart(2, "0")}`,
    })
  );

  assert.throws(() => validate(data), INVALID);
});

test("Rechaza identificadores duplicados", () => {
  const data = ownerResponse();

  data.upcoming.appointments.push(
    appointment({
      dateISO: "2026-12-08",
    })
  );

  assert.throws(() => validate(data), INVALID);
});

test("Rechaza fechas desordenadas", () => {
  const data = ownerResponse();

  data.upcoming.appointments.unshift(
    appointment({
      appointmentId: "appointment-002",
      dateISO: "2026-12-09",
    })
  );

  assert.throws(() => validate(data), INVALID);
});

test("Rechaza horas desordenadas", () => {
  const data = ownerResponse();

  data.upcoming.appointments.unshift(
    appointment({
      appointmentId: "appointment-002",
      startTime: "12:00",
      endTime: "13:00",
    })
  );

  assert.throws(() => validate(data), INVALID);
});

test("Acepta empate horario ordenado por identificador", () => {
  const data = ownerResponse();

  data.upcoming.appointments.push(
    appointment({
      appointmentId: "appointment-002",
    })
  );

  assert.deepEqual(validate(data), data);
});

test("Rechaza empate horario desordenado", () => {
  const data = ownerResponse();

  data.upcoming.appointments.unshift(
    appointment({
      appointmentId: "appointment-002",
    })
  );

  assert.throws(() => validate(data), INVALID);
});

test("Utiliza fecha de Madrid en cambio de ano", () => {
  const data = ownerResponse();

  data.calculatedAt = "2026-12-31T23:30:00.000Z";
  data.dateISO = "2027-01-01";

  data.upcoming = {
    fromDateISO: "2027-01-02",
    toDateISO: "2027-01-31",
    appointments: [],
  };

  assert.deepEqual(validate(data), data);
});

test("Utiliza horario de verano de Madrid", () => {
  const data = ownerResponse();

  data.calculatedAt = "2026-07-01T22:30:00.000Z";
  data.dateISO = "2026-07-02";

  data.upcoming = {
    fromDateISO: "2026-07-03",
    toDateISO: "2026-08-01",

    appointments: [
      appointment({
        dateISO: "2026-07-03",
        startTime: "00:31",
        endTime: "01:31",
      }),
    ],
  };

  assert.deepEqual(validate(data), data);
});

test("No modifica ni reutiliza objetos originales", () => {
  const data = ownerResponse();
  const original = structuredClone(data);

  const result = validate(data);

  assert.deepEqual(data, original);
  assert.notEqual(result, data);
  assert.notEqual(result.center, data.center);
  assert.notEqual(result.permissions, data.permissions);
  assert.notEqual(result.metrics, data.metrics);

  assert.notEqual(
    result.metrics.occupancy,
    data.metrics.occupancy
  );

  assert.notEqual(
    result.upcoming.appointments,
    data.upcoming.appointments
  );

  assert.notEqual(
    result.upcoming.appointments[0],
    data.upcoming.appointments[0]
  );
});


// ==================================================
// INICIO: PROXIMAS CITAS DESDE MANANA
// ==================================================

test("Rechaza cita de hoy aunque sea posterior", () => {
  const data = ownerResponse();

  data.upcoming.appointments = [
    appointment({
      dateISO: "2026-12-07",
      startTime: "22:00",
      endTime: "23:00",
    }),
  ];

  assert.throws(() => validate(data), INVALID);
});

test("Acepta manana a medianoche", () => {
  const data = ownerResponse();

  data.upcoming.appointments = [
    appointment({
      dateISO: "2026-12-08",
      startTime: "00:00",
      endTime: "01:00",
    }),
  ];

  assert.deepEqual(validate(data), data);
});

test("Rechaza intervalo antiguo que empieza hoy", () => {
  const data = ownerResponse();

  data.upcoming.fromDateISO = "2026-12-07";
  data.upcoming.toDateISO = "2027-01-05";

  assert.throws(() => validate(data), INVALID);
});

test("Rechaza cita posterior a los treinta dias", () => {
  const data = ownerResponse();

  data.upcoming.appointments[0].dateISO = "2027-01-07";

  assert.throws(() => validate(data), INVALID);
});


// ==================================================
// INDICADORES DE PRUEBA
// ==================================================

test("Developer acepta indicadores de prueba positivos", () => {

  const data = developerResponse();

  data.metrics.appointmentsToday = 3;
  data.metrics.pendingToday = 1;
  data.metrics.completedToday = 1;

  data.metrics.occupancy = {
    percentage: 38,
    bookableMinutes: 480,
    occupiedMinutes: 180,
    status: "open",
  };

  assert.deepEqual(validate(data), data);
});

test("Developer rechaza indicadores sin permiso especifico", () => {

  const data = developerResponse();

  data.permissions.canViewTestMetrics = false;

  assert.throws(() => validate(data), INVALID);
});

test("Developer rechaza ocupacion restringida con permiso de prueba", () => {

  const data = developerResponse();

  data.metrics.occupancy =
    unavailableOccupancy("restricted");

  assert.throws(() => validate(data), INVALID);
});

test("Developer acepta centro cerrado", () => {

  const data = developerResponse();

  data.metrics.occupancy =
    unavailableOccupancy("closed");

  assert.deepEqual(validate(data), data);
});

test("Developer acepta vacaciones", () => {

  const data = developerResponse();

  data.metrics.occupancy =
    unavailableOccupancy("vacation");

  assert.deepEqual(validate(data), data);
});

test("Developer rechaza ocupacion superior al cien por cien", () => {

  const data = developerResponse();

  data.metrics.occupancy.percentage = 101;

  assert.throws(() => validate(data), INVALID);
});
