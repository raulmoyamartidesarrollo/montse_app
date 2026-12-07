const test = require("node:test");
const assert = require("node:assert/strict");

const {
  calculateAdminHomeMetrics,
  resolveAdminHomePermissions,
} = require("../lib/adminHome/adminHomeMetrics.js");

const {
  calculateDayAvailability,
} = require("../lib/appointments/appointmentAvailability.js");

const {
  createEmptyWeeklySchedule,
} = require("../lib/schedules/weeklySchedule.js");

// ==================================================
// CONSTANTES
// ==================================================

const DATE = "2026-12-07";

const NOW = new Date(
  "2026-12-07T07:00:00.000Z"
);

// ==================================================
// DATOS DE PRUEBA
// ==================================================

function appointment(overrides = {}) {
  return {
    id: "appointment-001",
    dateISO: DATE,
    startTime: "09:00",
    endTime: "10:00",
    status: "confirmed",
    deleted: false,
    ...overrides,
  };
}

function availability(appointments = [], overrides = {}) {

  const weekly = createEmptyWeeklySchedule();

  weekly.monday = {
    closed: false,
    periods: [
      {
        start: "09:00",
        end: "13:00",
      },
    ],
  };

  return calculateDayAvailability(
    {
      dateISO: DATE,
      weeklyConfigured: true,
      weekly,
      specialSchedules: [],
      vacations: [],
      appointments,
      ...overrides,
    },
    NOW
  );
}

function metrics(
  appointments = [],
  overrides = {},
  availabilityOverrides = {}
) {
  return calculateAdminHomeMetrics({
    role: "owner",
    dateISO: DATE,
    availability: availability(
      appointments,
      availabilityOverrides
    ),
    appointments,
    ...overrides,
  });
}

function assertOccupancy(
  result,
  percentage,
  bookableMinutes,
  occupiedMinutes,
  status = "open"
) {
  assert.deepEqual(result.occupancy, {
    percentage,
    bookableMinutes,
    occupiedMinutes,
    status,
  });
}

// ==================================================
// PERMISOS
// ==================================================

test("Owner puede consultar indicadores generales", () => {
  assert.equal(
    resolveAdminHomePermissions("owner")
      .canViewCenterMetrics,
    true
  );
});

test("Developer no puede consultar indicadores generales", () => {
  assert.deepEqual(
    resolveAdminHomePermissions("developer"),
    {
      canViewCenterMetrics: false,
      canViewTestAppointments: true,
      canViewTestMetrics: true,
    }
  );
});

for (const role of [
  "patient",
  "client",
  "admin",
  "",
  null,
  undefined,
]) {
  test(`Rechaza rol no autorizado: ${String(role)}`, () => {
    assert.throws(
      () => resolveAdminHomePermissions(role),
      {
        code: "permission-denied",
      }
    );
  });
}

test("Developer sin citas previamente autorizadas recibe indicadores restringidos", () => {

  const result = metrics(
    [appointment()],
    {
      role: "developer",
    }
  );

  assert.deepEqual(result, {
    appointmentsToday: null,
    pendingToday: null,
    completedToday: null,
    occupancy: {
      percentage: null,
      bookableMinutes: null,
      occupiedMinutes: null,
      status: "restricted",
    },
  });
});

// ==================================================
// INDICADORES DIARIOS
// ==================================================

test("Jornada sin citas devuelve indicadores a cero", () => {

  const result = metrics();

  assert.equal(result.appointmentsToday, 0);
  assert.equal(result.pendingToday, 0);
  assert.equal(result.completedToday, 0);

  assertOccupancy(result, 0, 240, 0);
});

for (const status of [
  "pending",
  "confirmed",
  "in_progress",
  "completed",
  "no_show",
]) {
  test(`Contabiliza cita con estado ${status}`, () => {

    const result = metrics([
      appointment({ status }),
    ]);

    assert.equal(result.appointmentsToday, 1);

    assert.equal(
      result.pendingToday,
      status === "pending" ? 1 : 0
    );

    assert.equal(
      result.completedToday,
      status === "completed" ? 1 : 0
    );

    assertOccupancy(result, 25, 240, 60);
  });
}

test("No contabiliza citas canceladas", () => {

  const result = metrics([
    appointment({
      status: "cancelled",
    }),
  ]);

  assert.equal(result.appointmentsToday, 0);
  assert.equal(result.pendingToday, 0);
  assert.equal(result.completedToday, 0);

  assertOccupancy(result, 0, 240, 0);
});

test("No contabiliza citas eliminadas", () => {

  const result = metrics([
    appointment({
      deleted: true,
    }),
  ]);

  assert.equal(result.appointmentsToday, 0);

  assertOccupancy(result, 0, 240, 0);
});

test("No contabiliza citas de ayer", () => {

  const result = metrics([
    appointment({
      dateISO: "2026-12-06",
    }),
  ]);

  assert.equal(result.appointmentsToday, 0);

  assertOccupancy(result, 0, 240, 0);
});

test("No contabiliza citas de manana", () => {

  const result = metrics([
    appointment({
      dateISO: "2026-12-08",
    }),
  ]);

  assert.equal(result.appointmentsToday, 0);

  assertOccupancy(result, 0, 240, 0);
});

test("Calcula correctamente los indicadores combinados", () => {

  const result = metrics([
    appointment({
      id: "pending",
      status: "pending",
    }),
    appointment({
      id: "completed",
      startTime: "10:00",
      endTime: "11:00",
      status: "completed",
    }),
    appointment({
      id: "cancelled",
      startTime: "11:00",
      endTime: "12:00",
      status: "cancelled",
    }),
    appointment({
      id: "deleted",
      startTime: "12:00",
      endTime: "13:00",
      deleted: true,
    }),
  ]);

  assert.equal(result.appointmentsToday, 2);
  assert.equal(result.pendingToday, 1);
  assert.equal(result.completedToday, 1);

  assertOccupancy(result, 50, 240, 120);
});

// ==================================================
// OCUPACION
// ==================================================

test("Calcula ocupacion del 100 por cien", () => {

  const result = metrics(
    [9, 10, 11, 12].map(hour =>
      appointment({
        id: `appointment-${hour}`,
        startTime:
          `${String(hour).padStart(2, "0")}:00`,
        endTime:
          `${String(hour + 1).padStart(2, "0")}:00`,
      })
    )
  );

  assert.equal(result.appointmentsToday, 4);

  assertOccupancy(result, 100, 240, 240);
});

test("No duplica minutos de citas coincidentes", () => {

  const result = metrics([
    appointment({ id: "first" }),
    appointment({ id: "second" }),
  ]);

  assert.equal(result.appointmentsToday, 2);

  assertOccupancy(result, 25, 240, 60);
});

test("No duplica minutos de solapamiento parcial", () => {

  const result = metrics([
    appointment({
      id: "first",
    }),
    appointment({
      id: "second",
      startTime: "09:30",
      endTime: "10:30",
    }),
  ]);

  assert.equal(result.appointmentsToday, 2);

  assertOccupancy(result, 38, 240, 90);
});

test("Cita completamente fuera del horario no ocupa minutos", () => {

  const result = metrics([
    appointment({
      startTime: "16:00",
      endTime: "17:00",
    }),
  ]);

  assert.equal(result.appointmentsToday, 1);

  assertOccupancy(result, 0, 240, 0);
});

test("Cita parcialmente fuera del horario ocupa solo la interseccion", () => {

  const result = metrics([
    appointment({
      startTime: "08:30",
      endTime: "09:30",
    }),
  ]);

  assert.equal(result.appointmentsToday, 1);

  assertOccupancy(result, 13, 240, 30);
});

test("Cita que supera el cierre ocupa solo minutos reservables", () => {

  const result = metrics([
    appointment({
      startTime: "12:30",
      endTime: "13:30",
    }),
  ]);

  assertOccupancy(result, 13, 240, 30);
});

// ==================================================
// HORARIOS ESPECIALES
// ==================================================

function specialSchedule(periods, closed = false) {
  return {
    dateISO: DATE,
    closed,
    periods,
    reason: "",
  };
}

test("Respeta horario especial en lugar del semanal", () => {

  const result = metrics(
    [appointment()],
    {},
    {
      specialSchedules: [
        specialSchedule([
          {
            start: "09:00",
            end: "11:00",
          },
        ]),
      ],
    }
  );

  assertOccupancy(result, 50, 120, 60);
});

test("Excluye descanso en horario partido", () => {

  const result = metrics(
    [
      appointment({
        startTime: "13:00",
        endTime: "14:00",
      }),
    ],
    {},
    {
      specialSchedules: [
        specialSchedule([
          {
            start: "09:00",
            end: "13:00",
          },
          {
            start: "16:00",
            end: "20:00",
          },
        ]),
      ],
    }
  );

  assert.equal(result.appointmentsToday, 1);

  assertOccupancy(result, 0, 480, 0);
});

test("Descarta minutos sobrantes no reservables", () => {

  const result = metrics(
    [],
    {},
    {
      specialSchedules: [
        specialSchedule([
          {
            start: "09:00",
            end: "11:30",
          },
        ]),
      ],
    }
  );

  assertOccupancy(result, 0, 120, 0);
});

test("Redondea correctamente un tercio de ocupacion", () => {

  const result = metrics(
    [appointment()],
    {},
    {
      specialSchedules: [
        specialSchedule([
          {
            start: "09:00",
            end: "12:00",
          },
        ]),
      ],
    }
  );

  assertOccupancy(result, 33, 180, 60);
});

// ==================================================
// CENTRO CERRADO Y VACACIONES
// ==================================================

test("Centro cerrado mantiene recuento de citas existentes", () => {

  const result = metrics(
    [appointment()],
    {},
    {
      specialSchedules: [
        specialSchedule([], true),
      ],
    }
  );

  assert.equal(result.appointmentsToday, 1);
  assert.equal(result.occupancy.status, "closed");
  assert.equal(result.occupancy.percentage, null);
});

test("Vacaciones mantienen recuento de citas existentes", () => {

  const result = metrics(
    [
      appointment({
        status: "pending",
      }),
    ],
    {},
    {
      vacations: [
        {
          startDateISO: DATE,
          endDateISO: DATE,
          reason: "Vacaciones",
        },
      ],
    }
  );

  assert.equal(result.appointmentsToday, 1);
  assert.equal(result.pendingToday, 1);
  assert.equal(result.occupancy.status, "vacation");
  assert.equal(result.occupancy.percentage, null);
});

test("Vacaciones tienen prioridad sobre horario especial", () => {

  const result = metrics(
    [],
    {},
    {
      vacations: [
        {
          startDateISO: DATE,
          endDateISO: DATE,
          reason: "Vacaciones",
        },
      ],
      specialSchedules: [
        specialSchedule([
          {
            start: "09:00",
            end: "13:00",
          },
        ]),
      ],
    }
  );

  assert.equal(result.occupancy.status, "vacation");
  assert.equal(result.occupancy.percentage, null);
});

test("Horario no configurado devuelve ocupacion no aplicable", () => {

  const result = metrics(
    [],
    {},
    {
      weeklyConfigured: false,
      weekly: createEmptyWeeklySchedule(),
    }
  );

  assert.equal(result.appointmentsToday, 0);
  assert.equal(result.occupancy.status, "unconfigured");
  assert.equal(result.occupancy.percentage, null);
});

test("Jornada sin huecos completos no tiene ocupacion aplicable", () => {

  const result = metrics(
    [],
    {},
    {
      specialSchedules: [
        specialSchedule([
          {
            start: "09:00",
            end: "09:30",
          },
        ]),
      ],
    }
  );

  assert.equal(result.occupancy.status, "no_slots");
  assert.equal(result.occupancy.percentage, null);
});

// ==================================================
// VALIDACION DE FECHAS
// ==================================================

test("Rechaza fecha de indicadores no valida", () => {

  assert.throws(
    () => metrics([], {
      dateISO: "invalid",
    }),
    {
      code: "failed-precondition",
    }
  );
});

test("Rechaza disponibilidad de una fecha diferente", () => {

  assert.throws(
    () => metrics([], {
      dateISO: "2026-12-08",
    }),
    {
      code: "failed-precondition",
    }
  );
});

test("Los huecos pasados siguen formando parte de la jornada", () => {

  const appointments = [
    appointment({
      status: "completed",
    }),
  ];

  const weekly = createEmptyWeeklySchedule();

  weekly.monday = {
    closed: false,
    periods: [
      {
        start: "09:00",
        end: "13:00",
      },
    ],
  };

  const day = calculateDayAvailability(
    {
      dateISO: DATE,
      weeklyConfigured: true,
      weekly,
      specialSchedules: [],
      vacations: [],
      appointments,
    },
    new Date("2026-12-07T20:00:00.000Z")
  );

  const result = calculateAdminHomeMetrics({
    role: "owner",
    dateISO: DATE,
    availability: day,
    appointments,
  });

  assert.equal(result.completedToday, 1);

  assertOccupancy(result, 25, 240, 60);
});
