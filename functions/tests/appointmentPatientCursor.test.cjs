const test = require("node:test");
const assert = require("node:assert/strict");

const {
  validatePatientAppointmentCursor,
  validatePatientAppointmentQuery,
} = require(
  "../lib/appointments/appointmentPatientQuery.js"
);

const VALID_CURSOR = {
  appointmentId: "appointment-001",
  dateISO: "2026-12-07",
  startTime: "09:00",
};

const INVALID = {
  code: "invalid-argument",
};

// ==================================================
// CURSORES VALIDOS
// ==================================================

test("accepts a valid cursor", () => {
  assert.deepEqual(
    validatePatientAppointmentCursor(VALID_CURSOR),
    VALID_CURSOR
  );
});

for (const startTime of [
  "00:00",
  "08:00",
  "09:00",
  "12:30",
  "19:59",
  "20:00",
  "23:59",
]) {
  test(`accepts cursor time ${startTime}`, () => {
    const cursor = {
      ...VALID_CURSOR,
      startTime,
    };

    assert.deepEqual(
      validatePatientAppointmentCursor(cursor),
      cursor
    );
  });
}

// ==================================================
// HORAS INVALIDAS
// ==================================================

for (const startTime of [
  "",
  "9:00",
  "09:0",
  "24:00",
  "25:00",
  "12:60",
  "12:99",
  "09:00:00",
  " 09:00",
  "09:00 ",
  null,
  undefined,
  900,
]) {
  test(`rejects cursor time ${String(startTime)}`, () => {
    assert.throws(
      () =>
        validatePatientAppointmentCursor({
          ...VALID_CURSOR,
          startTime,
        }),
      INVALID
    );
  });
}

// ==================================================
// FECHAS INVALIDAS
// ==================================================

for (const dateISO of [
  "",
  "2026-02-30",
  "2026-02-29",
  "2026-13-01",
  "2026-00-01",
  "2026-12-32",
  "07/12/2026",
  "2026-1-01",
  null,
  undefined,
]) {
  test(`rejects cursor date ${String(dateISO)}`, () => {
    assert.throws(
      () =>
        validatePatientAppointmentCursor({
          ...VALID_CURSOR,
          dateISO,
        }),
      INVALID
    );
  });
}

// ==================================================
// IDENTIFICADORES INVALIDOS
// ==================================================

for (const appointmentId of [
  "",
  " ",
  "../appointment",
  "appointments/appointment-001",
  "__reserved__",
  "appointment.001",
  " appointment-001",
  "a".repeat(129),
  null,
  undefined,
  123,
]) {
  test(
    `rejects cursor ID ${String(appointmentId)}`,
    () => {
      assert.throws(
        () =>
          validatePatientAppointmentCursor({
            ...VALID_CURSOR,
            appointmentId,
          }),
        INVALID
      );
    }
  );
}

// ==================================================
// ESTRUCTURA DEL CURSOR
// ==================================================

for (const cursor of [
  null,
  undefined,
  [],
  {},
  true,
  123,
  "cursor",
  {
    appointmentId: "appointment-001",
    dateISO: "2026-12-07",
  },
  {
    ...VALID_CURSOR,
    clientId: "another-patient",
  },
  {
    ...VALID_CURSOR,
    role: "owner",
  },
  {
    ...VALID_CURSOR,
    centerId: "another-center",
  },
]) {
  test(
    `rejects malformed cursor ${JSON.stringify(cursor)}`,
    () => {
      assert.throws(
        () => validatePatientAppointmentCursor(cursor),
        INVALID
      );
    }
  );
}

// ==================================================
// INTEGRACION CON LA CONSULTA
// ==================================================

for (const view of ["upcoming", "history"]) {
  test(`accepts ${view} query with cursor`, () => {
    const input = {
      clientId: "patient-001",
      view,
      pageSize: 20,
      cursor: VALID_CURSOR,
    };

    assert.deepEqual(
      validatePatientAppointmentQuery(input),
      input
    );
  });
}

test("accepts query without cursor", () => {
  assert.deepEqual(
    validatePatientAppointmentQuery({
      clientId: "patient-001",
      view: "history",
    }),
    {
      clientId: "patient-001",
      view: "history",
      pageSize: 20,
    }
  );
});

test("rejects null query cursor", () => {
  assert.throws(
    () =>
      validatePatientAppointmentQuery({
        clientId: "patient-001",
        view: "history",
        cursor: null,
      }),
    INVALID
  );
});

test("rejects malformed query cursor", () => {
  assert.throws(
    () =>
      validatePatientAppointmentQuery({
        clientId: "patient-001",
        view: "history",
        cursor: {},
      }),
    INVALID
  );
});

test("does not mutate cursor", () => {
  const cursor = Object.freeze({
    ...VALID_CURSOR,
  });

  const result =
    validatePatientAppointmentCursor(cursor);

  assert.deepEqual(result, cursor);
  assert.notEqual(result, cursor);
});
