const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const {
  ownerResponse,
  developerResponse,
} = require("./helpers/adminHomeFixtures.cjs");

const buildDir = process.env.ADMIN_HOME_TEST_BUILD_DIR;

assert.ok(buildDir);

const {
  validateAdminHomeV2Response: validate,
} = require(
  path.join(
    buildDir,
    "utils/adminHomeValidation.js"
  )
);

function fullAppointment(overrides = {}) {
  return {
    id: "appointment-today-001",
    visibility: "full",

    clientId: "client-test",
    patientName: "Paciente Prueba",

    serviceId: "service-test",
    serviceName: "Fisioterapia",

    priceCents: 4000,
    currency: "EUR",

    dateISO: "2026-12-07",
    startTime: "10:00",
    endTime: "11:00",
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

    createdAt: "2026-12-01T08:00:00.000Z",
    createdBy: "owner-test",

    updatedAt: "2026-12-01T08:00:00.000Z",
    updatedBy: "owner-test",

    version: "1796112000:000000000",

    ...overrides,
  };
}

function response(appointments = [fullAppointment()]) {
  return {
    ...ownerResponse(),
    todayAppointments: appointments,
  };
}

test("Inicio V2: acepta respuesta owner", () => {
  const data = response();

  assert.deepEqual(validate(data), data);
});

test("Inicio V2: acepta respuesta developer", () => {
  const data = {
    ...developerResponse(),
    todayAppointments: [],
  };

  assert.deepEqual(validate(data), data);
});

test("Inicio V2: acepta dia sin citas", () => {
  const data = response([]);

  assert.deepEqual(validate(data), data);
});

test("Inicio V2: conserva proximas citas", () => {
  const data = response();

  assert.deepEqual(
    validate(data).upcoming,
    data.upcoming
  );
});

test("Inicio V2: conserva version de concurrencia", () => {
  const data = response();

  assert.equal(
    validate(data).todayAppointments[0].version,
    data.todayAppointments[0].version
  );
});

test("Inicio V2: conserva precio original", () => {
  assert.equal(
    validate(response()).todayAppointments[0].priceCents,
    4000
  );
});

test("Inicio V2: no modifica respuesta original", () => {
  const data = response();
  const original = structuredClone(data);

  validate(data);

  assert.deepEqual(data, original);
});

test("Inicio V2: rechaza respuesta antigua", () => {
  assert.throws(() => validate(ownerResponse()));
});

test("Inicio V2: rechaza lista incorrecta", () => {
  assert.throws(() => validate(response(null)));
});

const invalidCases = [
  ["cita restringida", { visibility: "restricted" }],
  ["cita eliminada", { deleted: true }],
  ["cita cancelada", { status: "cancelled" }],
  ["fecha diferente", { dateISO: "2026-12-08" }],
  ["version incorrecta", { version: "incorrecta" }],
  ["identificador vacio", { id: "" }],
];

for (const [label, overrides] of invalidCases) {
  test(`Inicio V2: rechaza ${label}`, () => {
    assert.throws(
      () => validate(
        response([fullAppointment(overrides)])
      )
    );
  });
}

test("Inicio V2: rechaza identificadores duplicados", () => {
  assert.throws(
    () => validate(
      response([
        fullAppointment(),
        fullAppointment(),
      ])
    )
  );
});

test("Inicio V2: acepta citas ordenadas", () => {
  const data = response([
    fullAppointment(),
    fullAppointment({
      id: "appointment-today-002",
      startTime: "11:00",
      endTime: "12:00",
    }),
  ]);

  assert.deepEqual(validate(data), data);
});

test("Inicio V2: rechaza citas desordenadas", () => {
  assert.throws(
    () => validate(
      response([
        fullAppointment({
          id: "appointment-today-002",
          startTime: "11:00",
          endTime: "12:00",
        }),
        fullAppointment(),
      ])
    )
  );
});
