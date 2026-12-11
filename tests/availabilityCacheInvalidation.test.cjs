const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const build = process.env.ADMIN_HOME_TEST_BUILD_DIR;

const {
  getAdminHomeCacheGeneration,
  readAdminHomeCache,
  writeAdminHomeCache,
  clearAdminHomeCache,
} = require(
  path.join(build, 'utils', 'adminHomeCache.js')
);

const {
  getAdminAgendaCacheGeneration,
} = require(
  path.join(build, 'utils', 'adminAgendaCache.js')
);

const {
  invalidateAvailabilityCaches,
  clearAvailabilityCaches,
} = require(
  path.join(
    build,
    'utils',
    'availabilityCacheInvalidation.js'
  )
);

const UID = 'owner-test';

const DATA = {
  dateISO: '2026-12-11',
};

test('Cache Inicio: acepta generacion vigente', () => {

  clearAdminHomeCache();

  assert.equal(
    writeAdminHomeCache(
      UID,
      DATA,
      getAdminHomeCacheGeneration()
    ),
    true
  );

  assert.equal(
    readAdminHomeCache(UID, DATA.dateISO),
    DATA
  );
});

test('Cache Inicio: rechaza respuesta antigua', () => {

  clearAdminHomeCache();

  const generation =
    getAdminHomeCacheGeneration();

  clearAdminHomeCache();

  assert.equal(
    writeAdminHomeCache(
      UID,
      DATA,
      generation
    ),
    false
  );

  assert.equal(
    readAdminHomeCache(UID, DATA.dateISO),
    null
  );
});

test('Cache Inicio: respuesta antigua no sustituye datos nuevos', () => {

  clearAdminHomeCache();

  const oldGeneration =
    getAdminHomeCacheGeneration();

  clearAdminHomeCache();

  const latest = {
    ...DATA,
    revision: 2,
  };

  writeAdminHomeCache(
    UID,
    latest,
    getAdminHomeCacheGeneration()
  );

  assert.equal(
    writeAdminHomeCache(
      UID,
      DATA,
      oldGeneration
    ),
    false
  );

  assert.equal(
    readAdminHomeCache(UID, DATA.dateISO),
    latest
  );
});

test('Sync: invalida generacion de Inicio', () => {

  const previous =
    getAdminHomeCacheGeneration();

  invalidateAvailabilityCaches();

  assert.equal(
    getAdminHomeCacheGeneration(),
    previous + 1
  );
});

test('Sync: invalida generacion de Agenda', () => {

  const previous =
    getAdminAgendaCacheGeneration();

  invalidateAvailabilityCaches();

  assert.equal(
    getAdminAgendaCacheGeneration(),
    previous + 1
  );
});

test('Sync: elimina resumen almacenado', () => {

  writeAdminHomeCache(UID, DATA);

  invalidateAvailabilityCaches();

  assert.equal(
    readAdminHomeCache(UID, DATA.dateISO),
    null
  );
});

test('Sync: cambio de sesion invalida ambas generaciones', () => {

  const home =
    getAdminHomeCacheGeneration();

  const agenda =
    getAdminAgendaCacheGeneration();

  clearAvailabilityCaches();

  assert.equal(
    getAdminHomeCacheGeneration(),
    home + 1
  );

  assert.equal(
    getAdminAgendaCacheGeneration(),
    agenda + 1
  );
});

test('Sync: invalidaciones consecutivas independientes', () => {

  const home =
    getAdminHomeCacheGeneration();

  const agenda =
    getAdminAgendaCacheGeneration();

  invalidateAvailabilityCaches();
  invalidateAvailabilityCaches();

  assert.equal(
    getAdminHomeCacheGeneration(),
    home + 2
  );

  assert.equal(
    getAdminAgendaCacheGeneration(),
    agenda + 2
  );
});
