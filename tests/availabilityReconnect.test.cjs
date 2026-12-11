const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const {
  isRecoverableSynchronizationError,
  getSynchronizationRetryDelay,
} = require(
  path.join(
    process.env.VACATION_TEST_BUILD_DIR,
    'utils/availabilityReconnect.js'
  )
);

for (const code of [
  'unavailable',
  'deadline-exceeded',
  'aborted',
  'internal',
  'unknown',
  'resource-exhausted',
  'cancelled',
  'firestore/unavailable',
]) {

  test(`Reconexión: recuperable ${code}`, () => {

    assert.equal(
      isRecoverableSynchronizationError(code),
      true
    );
  });
}

for (const code of [
  'permission-denied',
  'unauthenticated',
  'invalid-argument',
  'failed-precondition',
  'not-found',
  'unimplemented',
  'firestore/permission-denied',
  '',
  null,
  undefined,
]) {

  test(`Reconexión: no recuperable ${code}`, () => {

    assert.equal(
      isRecoverableSynchronizationError(code),
      false
    );
  });
}

const delays = [
  1000,
  2000,
  4000,
  8000,
  16000,
  30000,
];

delays.forEach((delay, attempt) => {

  test(`Reconexión: intento ${attempt + 1}`, () => {

    assert.equal(
      getSynchronizationRetryDelay(attempt),
      delay
    );
  });
});

for (const attempt of [
  -1,
  6,
  7,
  100,
  NaN,
  Infinity,
  1.5,
]) {

  test(`Reconexión: intento inválido ${attempt}`, () => {

    assert.equal(
      getSynchronizationRetryDelay(attempt),
      null
    );
  });
}
