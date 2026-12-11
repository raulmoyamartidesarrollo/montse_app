const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const {
  getAdminAgendaCache,
  setAdminAgendaCache,
  clearAdminAgendaCache,
  invalidateAdminAgendaCache,
  getAdminAgendaCacheGeneration,
} = require(
  path.join(
    process.env.ADMIN_HOME_TEST_BUILD_DIR,
    "utils/adminAgendaCache.js"
  )
);

const UID = "owner-test";
const TODAY = "2026-12-07";
const NOW = 100000;

const WEEK = {
  fromDateISO: "2026-12-07",
  toDateISO: "2026-12-13",
};

const DAY = {
  fromDateISO: "2026-12-09",
  toDateISO: "2026-12-09",
};

function response(range = WEEK) {

  const days = [];

  let date = new Date(
    range.fromDateISO + "T12:00:00Z"
  );

  while (
    date.toISOString().slice(0, 10) <=
      range.toDateISO
  ) {

    days.push({
      dateISO: date.toISOString().slice(0, 10),
      closed: false,
      reason: "",
      source: "weekly",
      periods: [],
      slots: [],
    });

    date.setUTCDate(date.getUTCDate() + 1);
  }

  return {
    success: true,

    appointments: {
      success: true,
      timezone: "Europe/Madrid",
      ...range,
      appointments: [],
    },

    availability: {
      success: true,
      timezone: "Europe/Madrid",
      ...range,
      calculatedAt: "2026-12-07T08:00:00.000Z",

      permissions: {
        canWriteSchedules: true,
        canReadPrivateReasons: true,
      },

      days,
    },
  };
}

function save(data = response(), uid = UID) {

  return setAdminAgendaCache(
    uid,
    TODAY,
    data,
    getAdminAgendaCacheGeneration(),
    NOW
  );
}

function read(range = WEEK, uid = UID, now = NOW) {

  return getAdminAgendaCache(
    uid,
    TODAY,
    range,
    now
  );
}

test.beforeEach(() => {
  clearAdminAgendaCache();
});

test("Agenda cache: inicialmente vacia", () => {
  assert.equal(read(), null);
});

test("Agenda cache: recupera semana completa", () => {

  assert.equal(save(), true);

  const result = read();

  assert.equal(result.stale, false);

  assert.equal(
    result.response.availability.days.length,
    7
  );
});

test("Agenda cache: recupera dia desde semana", () => {

  save();

  const result = read(DAY);

  assert.equal(
    result.response.availability.days.length,
    1
  );

  assert.equal(
    result.response.availability.days[0].dateISO,
    DAY.fromDateISO
  );
});

test("Agenda cache: filtra citas por fecha", () => {

  const data = response();

  data.appointments.appointments = [
    {
      id: "appointment-1",
      dateISO: "2026-12-07",
    },
    {
      id: "appointment-2",
      dateISO: "2026-12-09",
    },
  ];

  save(data);

  const result = read(DAY);

  assert.deepEqual(
    result.response.appointments.appointments,
    [
      {
        id: "appointment-2",
        dateISO: "2026-12-09",
      },
    ]
  );
});

test("Agenda cache: no devuelve periodos incompletos", () => {

  save();

  assert.equal(
    read({
      fromDateISO: "2026-12-07",
      toDateISO: "2026-12-14",
    }),
    null
  );
});

test("Agenda cache: no comparte usuarios", () => {

  save();

  assert.equal(
    read(WEEK, "another-user"),
    null
  );
});

test("Agenda cache: sustituye usuario anterior", () => {

  save();

  save(response(), "another-user");

  assert.equal(read(), null);

  assert.ok(
    read(WEEK, "another-user")
  );
});

test("Agenda cache: no recupera datos de ayer", () => {

  save();

  assert.equal(
    getAdminAgendaCache(
      UID,
      "2026-12-08",
      WEEK,
      NOW
    ),
    null
  );
});

test("Agenda cache: detecta datos antiguos", () => {

  save();

  assert.equal(
    read(WEEK, UID, NOW + 60000).stale,
    true
  );
});

test("Agenda cache: invalida intervalos solapados", () => {

  save();

  invalidateAdminAgendaCache(DAY);

  assert.equal(read(), null);
});

test("Agenda cache: conserva intervalos independientes", () => {

  save();

  invalidateAdminAgendaCache({
    fromDateISO: "2026-12-20",
    toDateISO: "2026-12-20",
  });

  assert.ok(read());
});

test("Agenda cache: descarta respuestas anteriores", () => {

  const oldGeneration =
    getAdminAgendaCacheGeneration();

  invalidateAdminAgendaCache();

  assert.equal(
    setAdminAgendaCache(
      UID,
      TODAY,
      response(),
      oldGeneration,
      NOW
    ),
    false
  );

  assert.equal(read(), null);
});

test("Agenda cache: rechaza dias ausentes", () => {

  const data = response();

  data.availability.days.splice(2, 1);

  save(data);

  assert.equal(read(), null);
});

test("Agenda cache: rechaza intervalos incompatibles", () => {

  const data = response();

  data.appointments.toDateISO =
    "2026-12-14";

  assert.equal(save(data), false);
});

test("Agenda cache: conserva permisos", () => {

  const data = response();

  data.availability.permissions = {
    canWriteSchedules: false,
    canReadPrivateReasons: false,
  };

  save(data);

  assert.deepEqual(
    read(DAY).response.availability.permissions,
    data.availability.permissions
  );
});

test("Agenda cache: reemplaza intervalos solapados", () => {

  save();

  save(response(DAY));

  assert.equal(read(), null);

  assert.ok(read(DAY));
});

test("Agenda cache: permite limpiar todos los datos", () => {

  save();

  clearAdminAgendaCache();

  assert.equal(read(), null);
});
