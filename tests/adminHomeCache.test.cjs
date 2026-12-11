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
  readAdminHomeCache,
  writeAdminHomeCache,
  clearAdminHomeCache,
} = require(
  path.join(
    buildDir,
    "utils/adminHomeCache.js"
  )
);

function response(overrides = {}) {
  return {
    ...ownerResponse(),
    todayAppointments: [],
    ...overrides,
  };
}

test.beforeEach(() => {
  clearAdminHomeCache();
});

test("Cache: inicialmente vacia", () => {
  assert.equal(
    readAdminHomeCache("owner", "2026-12-07"),
    null
  );
});

test("Cache: recupera datos del mismo usuario", () => {
  const data = response();

  writeAdminHomeCache("owner", data);

  assert.deepEqual(
    readAdminHomeCache("owner", data.dateISO),
    data
  );
});

test("Cache: no comparte datos entre usuarios", () => {
  const data = response();

  writeAdminHomeCache("owner", data);

  assert.equal(
    readAdminHomeCache("developer", data.dateISO),
    null
  );
});

test("Cache: rechaza datos del dia anterior", () => {
  const data = response();

  writeAdminHomeCache("owner", data);

  assert.equal(
    readAdminHomeCache("owner", "2026-12-08"),
    null
  );
});

test("Cache: rechaza fechas anteriores", () => {
  const data = response();

  writeAdminHomeCache("owner", data);

  assert.equal(
    readAdminHomeCache("owner", "2026-12-06"),
    null
  );
});

test("Cache: actualiza los indicadores", () => {
  const first = response();
  const second = response();

  second.metrics.appointmentsToday = 5;

  writeAdminHomeCache("owner", first);
  writeAdminHomeCache("owner", second);

  assert.equal(
    readAdminHomeCache(
      "owner",
      second.dateISO
    ).metrics.appointmentsToday,
    5
  );
});

test("Cache: sustituye usuario anterior", () => {
  const owner = response();

  const developer = {
    ...developerResponse(),
    todayAppointments: [],
  };

  writeAdminHomeCache("owner", owner);
  writeAdminHomeCache("developer", developer);

  assert.equal(
    readAdminHomeCache("owner", owner.dateISO),
    null
  );

  assert.deepEqual(
    readAdminHomeCache(
      "developer",
      developer.dateISO
    ),
    developer
  );
});

test("Cache: conserva permisos del backend", () => {
  const data = {
    ...developerResponse(),
    todayAppointments: [],
  };

  writeAdminHomeCache("developer", data);

  const cached = readAdminHomeCache(
    "developer",
    data.dateISO
  );

  assert.equal(
    cached.permissions.canViewCenterMetrics,
    false
  );
});

test("Cache: permite eliminar todos los datos", () => {
  const data = response();

  writeAdminHomeCache("owner", data);
  clearAdminHomeCache();

  assert.equal(
    readAdminHomeCache("owner", data.dateISO),
    null
  );
});

test("Cache: limpieza repetida sin errores", () => {
  clearAdminHomeCache();
  clearAdminHomeCache();

  assert.equal(
    readAdminHomeCache("owner", "2026-12-07"),
    null
  );
});
