const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const {
  parseAvailabilityRevision,
  createAvailabilityRevisionTracker,
} = require(
  path.join(
    process.env.ADMIN_HOME_TEST_BUILD_DIR,
    'utils',
    'availabilityRevision.js'
  )
);

test('Sync: acepta revision inicial almacenada', () => {

  assert.equal(
    parseAvailabilityRevision({ revision: 1 }),
    1
  );
});

test('Sync: acepta revision existente', () => {

  assert.equal(
    parseAvailabilityRevision({ revision: 150 }),
    150
  );
});

for (const value of [
  null,
  undefined,
  [],
  {},
  { revision: 0 },
  { revision: -1 },
  { revision: '1' },
  { revision: 1.5 },
  { revision: NaN },
  { revision: Infinity },
  { revision: Number.MAX_SAFE_INTEGER + 1 },
]) {

  test(
    `Sync: rechaza documento invalido ${JSON.stringify(value)}`,
    () => {

      assert.equal(
        parseAvailabilityRevision(value),
        null
      );
    }
  );
}

test('Sync: comienza sin revision conocida', () => {

  const tracker =
    createAvailabilityRevisionTracker();

  assert.equal(tracker.current(), null);
});

test('Sync: admite documento inicialmente inexistente', () => {

  const tracker =
    createAvailabilityRevisionTracker();

  assert.equal(tracker.accept(0), true);
  assert.equal(tracker.current(), 0);
});

test('Sync: detecta creacion del documento', () => {

  const tracker =
    createAvailabilityRevisionTracker();

  tracker.accept(0);

  assert.equal(tracker.accept(1), true);
});

test('Sync: descarta revisiones duplicadas', () => {

  const tracker =
    createAvailabilityRevisionTracker();

  tracker.accept(10);

  assert.equal(tracker.accept(10), false);
});

test('Sync: descarta revisiones anteriores', () => {

  const tracker =
    createAvailabilityRevisionTracker();

  tracker.accept(10);

  assert.equal(tracker.accept(9), false);
  assert.equal(tracker.current(), 10);
});

test('Sync: detecta cambios consecutivos', () => {

  const tracker =
    createAvailabilityRevisionTracker();

  assert.equal(tracker.accept(1), true);
  assert.equal(tracker.accept(2), true);
  assert.equal(tracker.accept(3), true);
});

test('Sync: detecta cambios acumulados durante desconexion', () => {

  const tracker =
    createAvailabilityRevisionTracker();

  tracker.accept(10);

  assert.equal(tracker.accept(25), true);
  assert.equal(tracker.current(), 25);
});

test('Sync: reinicia revision al cambiar de sesion', () => {

  const tracker =
    createAvailabilityRevisionTracker();

  tracker.accept(100);
  tracker.reset();

  assert.equal(tracker.current(), null);
  assert.equal(tracker.accept(1), true);
});

test('Sync: trackers independientes', () => {

  const first =
    createAvailabilityRevisionTracker();

  const second =
    createAvailabilityRevisionTracker();

  first.accept(10);

  assert.equal(second.current(), null);
  assert.equal(second.accept(1), true);
});

test('Sync: rechaza revision negativa', () => {

  const tracker =
    createAvailabilityRevisionTracker();

  assert.equal(tracker.accept(-1), false);
  assert.equal(tracker.current(), null);
});

test('Sync: rechaza revision decimal', () => {

  const tracker =
    createAvailabilityRevisionTracker();

  assert.equal(tracker.accept(1.5), false);
});

test('Sync: rechaza revision fuera del rango seguro', () => {

  const tracker =
    createAvailabilityRevisionTracker();

  assert.equal(
    tracker.accept(Number.MAX_SAFE_INTEGER + 1),
    false
  );
});
