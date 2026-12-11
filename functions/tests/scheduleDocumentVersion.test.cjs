const test = require("node:test");
const assert = require("node:assert/strict");

const {
  Timestamp,
} = require("firebase-admin/firestore");

const {
  serializeScheduleDocumentVersion,
  validateExpectedScheduleVersion,
  assertScheduleDocumentVersion,
} = require("../lib/schedules/scheduleDocumentVersion.js");

test("Version: conserva segundos y nanosegundos", () => {
  assert.equal(
    serializeScheduleDocumentVersion(
      new Timestamp(1797321600, 123456789)
    ),
    "1797321600:123456789"
  );
});

test("Version: completa nanosegundos con ceros", () => {
  assert.equal(
    serializeScheduleDocumentVersion(
      new Timestamp(1797321600, 1)
    ),
    "1797321600:000000001"
  );
});

test("Version: admite timestamp cero", () => {
  assert.equal(
    serializeScheduleDocumentVersion(
      new Timestamp(0, 0)
    ),
    "0:000000000"
  );
});

test("Version: admite segundos negativos", () => {
  assert.equal(
    validateExpectedScheduleVersion(
      "-1:999999999"
    ),
    "-1:999999999"
  );
});

test("Version: acepta coincidencia exacta", () => {
  assert.doesNotThrow(() =>
    assertScheduleDocumentVersion(
      new Timestamp(100, 123456789),
      "100:123456789"
    )
  );
});

test("Version: detecta diferencia de un nanosegundo", () => {
  assert.throws(
    () => assertScheduleDocumentVersion(
      new Timestamp(100, 123456789),
      "100:123456788"
    ),
    { code: "aborted" }
  );
});

test("Version: detecta diferencia de segundos", () => {
  assert.throws(
    () => assertScheduleDocumentVersion(
      new Timestamp(101, 0),
      "100:000000000"
    ),
    { code: "aborted" }
  );
});

for (const value of [
  undefined,
  null,
  "",
  123,
  {},
  [],
  "100",
  "100:1",
  "100:1234567890",
  "100:-12345678",
  "0100:123456789",
  "-0:000000000",
  "100:abcdefghi",
  "100:123456789 ",
  "999999999999:000000000",
  "-999999999999:000000000",
]) {
  test(
    `Version: rechaza ${String(value)}`,
    () => {
      assert.throws(
        () => validateExpectedScheduleVersion(value),
        { code: "invalid-argument" }
      );
    }
  );
}

for (const value of [
  undefined,
  null,
  {},
  "2026-12-15T10:00:00.000Z",
  new Date(),
]) {
  test(
    `Version almacenada invalida: ${String(value)}`,
    () => {
      assert.throws(
        () => serializeScheduleDocumentVersion(value),
        { code: "failed-precondition" }
      );
    }
  );
}
