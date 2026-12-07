const test = require("node:test");
const assert = require("node:assert/strict");

const {
  validatePatientAppointmentQuery,
  DEFAULT_PATIENT_APPOINTMENT_PAGE_SIZE,
  MAX_PATIENT_APPOINTMENT_PAGE_SIZE,
} = require("../lib/appointments/appointmentPatientQuery.js");

const VALID_QUERY = {
  clientId: "patient-001",
  view: "upcoming",
};

function assertInvalid(input) {
  assert.throws(
    () => validatePatientAppointmentQuery(input),
    (error) => error.code === "invalid-argument"
  );
}

test("accepts upcoming appointments query", () => {
  assert.deepEqual(
    validatePatientAppointmentQuery(VALID_QUERY),
    {
      clientId: "patient-001",
      view: "upcoming",
      pageSize: DEFAULT_PATIENT_APPOINTMENT_PAGE_SIZE,
    }
  );
});

test("accepts appointment history query", () => {
  assert.deepEqual(
    validatePatientAppointmentQuery({
      ...VALID_QUERY,
      view: "history",
    }),
    {
      clientId: "patient-001",
      view: "history",
      pageSize: 20,
    }
  );
});

for (const pageSize of [1, 10, 20, 50]) {
  test(`accepts page size ${pageSize}`, () => {
    assert.equal(
      validatePatientAppointmentQuery({
        ...VALID_QUERY,
        pageSize,
      }).pageSize,
      pageSize
    );
  });
}

for (const pageSize of [
  0,
  -1,
  51,
  100,
  1.5,
  NaN,
  Infinity,
  "20",
  null,
  true,
  [],
  {},
]) {
  test(`rejects invalid page size ${String(pageSize)}`, () => {
    assertInvalid({
      ...VALID_QUERY,
      pageSize,
    });
  });
}

for (const clientId of [
  "",
  " ",
  " patient-001",
  "patient-001 ",
  "patients/patient-001",
  "../patient-001",
  "__reserved__",
  "patient.001",
  "patient 001",
  "a".repeat(129),
  null,
  undefined,
  123,
  [],
  {},
]) {
  test(`rejects invalid client ID ${String(clientId)}`, () => {
    assertInvalid({
      ...VALID_QUERY,
      clientId,
    });
  });
}

for (const clientId of [
  "a",
  "patient-001",
  "patient_001",
  "AbC123",
  "a".repeat(128),
]) {
  test(`accepts valid client ID ${clientId}`, () => {
    assert.equal(
      validatePatientAppointmentQuery({
        ...VALID_QUERY,
        clientId,
      }).clientId,
      clientId
    );
  });
}

for (const view of [
  "",
  "all",
  "past",
  "future",
  "UPCOMING",
  null,
  undefined,
  1,
  [],
  {},
]) {
  test(`rejects invalid view ${String(view)}`, () => {
    assertInvalid({
      ...VALID_QUERY,
      view,
    });
  });
}

for (const payload of [
  null,
  undefined,
  [],
  "",
  123,
  true,
  {},
]) {
  test(`rejects invalid payload ${String(payload)}`, () => {
    assertInvalid(payload);
  });
}

for (const key of [
  "centerId",
  "userId",
  "role",
  "isTest",
  "includeDeleted",
  "status",
  "fromDateISO",
  "toDateISO",
  "cursor",
]) {
  test(`rejects unsupported parameter ${key}`, () => {
    assertInvalid({
      ...VALID_QUERY,
      [key]: "unexpected",
    });
  });
}

test("does not mutate the input", () => {
  const input = Object.freeze({
    ...VALID_QUERY,
  });

  validatePatientAppointmentQuery(input);

  assert.deepEqual(input, VALID_QUERY);
});

test("pagination constants are correct", () => {
  assert.equal(
    DEFAULT_PATIENT_APPOINTMENT_PAGE_SIZE,
    20
  );

  assert.equal(
    MAX_PATIENT_APPOINTMENT_PAGE_SIZE,
    50
  );
});
