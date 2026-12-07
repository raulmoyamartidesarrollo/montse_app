const test = require("node:test");
const assert = require("node:assert/strict");

const {
  getPatientAppointmentReferenceTime,
  classifyPatientAppointment,
} = require("../lib/appointments/appointmentPatientClassification.js");

const REFERENCE = {
  dateISO: "2026-12-07",
  time: "12:00",
};

const APPOINTMENT = {
  dateISO: "2026-12-07",
  endTime: "13:00",
  status: "confirmed",
  deleted: false,
};

// ==================================================
// CITAS PENDIENTES Y CONFIRMADAS
// ==================================================

for (const status of ["pending", "confirmed"]) {

  const cases = [
    ["future date", "2026-12-08", "09:00", "upcoming"],
    ["today not ended", "2026-12-07", "13:00", "upcoming"],
    ["one minute remaining", "2026-12-07", "12:01", "upcoming"],
    ["exact end time", "2026-12-07", "12:00", "history"],
    ["already ended", "2026-12-07", "11:59", "history"],
    ["past date", "2026-12-06", "23:00", "history"],
  ];

  for (const [label, dateISO, endTime, expected] of cases) {

    test(`${status}: ${label}`, () => {

      assert.equal(
        classifyPatientAppointment(
          {
            ...APPOINTMENT,
            status,
            dateISO,
            endTime,
          },
          REFERENCE
        ),
        expected
      );

    });

  }
}

// ==================================================
// ESTADOS DEFINITIVOS
// ==================================================

for (const status of [
  "completed",
  "cancelled",
  "no_show",
]) {

  for (const dateISO of [
    "2026-12-06",
    "2026-12-07",
    "2026-12-08",
  ]) {

    test(`${status} on ${dateISO} belongs to history`, () => {

      assert.equal(
        classifyPatientAppointment(
          {
            ...APPOINTMENT,
            status,
            dateISO,
          },
          REFERENCE
        ),
        "history"
      );

    });

  }
}

// ==================================================
// CITAS EN CURSO
// ==================================================

for (const dateISO of [
  "2026-12-06",
  "2026-12-07",
  "2026-12-08",
]) {

  test(`in progress on ${dateISO} remains upcoming`, () => {

    assert.equal(
      classifyPatientAppointment(
        {
          ...APPOINTMENT,
          dateISO,
          status: "in_progress",
        },
        REFERENCE
      ),
      "upcoming"
    );

  });

}

// ==================================================
// CITAS ELIMINADAS
// ==================================================

for (const status of [
  "pending",
  "confirmed",
  "in_progress",
  "completed",
  "cancelled",
  "no_show",
]) {

  test(`deleted ${status} is excluded`, () => {

    assert.equal(
      classifyPatientAppointment(
        {
          ...APPOINTMENT,
          status,
          deleted: true,
        },
        REFERENCE
      ),
      null
    );

  });

}

// ==================================================
// ZONA HORARIA
// ==================================================

const timezoneCases = [
  [
    "winter time",
    "2026-12-07T10:00:00Z",
    "2026-12-07",
    "11:00",
  ],
  [
    "summer time",
    "2026-07-07T10:00:00Z",
    "2026-07-07",
    "12:00",
  ],
  [
    "winter midnight",
    "2026-12-07T23:00:00Z",
    "2026-12-08",
    "00:00",
  ],
  [
    "summer midnight",
    "2026-07-07T22:00:00Z",
    "2026-07-08",
    "00:00",
  ],
  [
    "before spring clock change",
    "2026-03-29T00:59:00Z",
    "2026-03-29",
    "01:59",
  ],
  [
    "after spring clock change",
    "2026-03-29T01:00:00Z",
    "2026-03-29",
    "03:00",
  ],
  [
    "before autumn clock change",
    "2026-10-25T00:59:00Z",
    "2026-10-25",
    "02:59",
  ],
  [
    "after autumn clock change",
    "2026-10-25T01:00:00Z",
    "2026-10-25",
    "02:00",
  ],
  [
    "year transition",
    "2026-12-31T23:30:00Z",
    "2027-01-01",
    "00:30",
  ],
];

for (const [label, utc, dateISO, time] of timezoneCases) {

  test(`Madrid timezone: ${label}`, () => {

    assert.deepEqual(
      getPatientAppointmentReferenceTime(new Date(utc)),
      {
        dateISO,
        time,
      }
    );

  });

}

// ==================================================
// DATOS INVALIDOS
// ==================================================

const invalidAppointments = [
  null,
  {},
  { ...APPOINTMENT, dateISO: "2026-02-30" },
  { ...APPOINTMENT, dateISO: "" },
  { ...APPOINTMENT, endTime: "25:00" },
  { ...APPOINTMENT, endTime: "12:60" },
  { ...APPOINTMENT, endTime: "9:00" },
  { ...APPOINTMENT, status: "unknown" },
  { ...APPOINTMENT, status: null },
  { ...APPOINTMENT, deleted: "false" },
  { ...APPOINTMENT, deleted: undefined },
];

for (const [index, appointment] of invalidAppointments.entries()) {

  test(`rejects invalid appointment ${index + 1}`, () => {

    assert.throws(
      () => classifyPatientAppointment(
        appointment,
        REFERENCE
      ),
      (error) => error.code === "failed-precondition"
    );

  });

}

for (const reference of [
  null,
  {},
  { dateISO: "2026-02-30", time: "12:00" },
  { dateISO: "2026-12-07", time: "24:00" },
  { dateISO: "2026-12-07", time: "12:60" },
]) {

  test(`rejects invalid reference ${JSON.stringify(reference)}`, () => {

    assert.throws(
      () => classifyPatientAppointment(
        APPOINTMENT,
        reference
      ),
      (error) => error.code === "invalid-argument"
    );

  });

}

test("rejects invalid Date", () => {

  assert.throws(
    () => getPatientAppointmentReferenceTime(
      new Date("invalid")
    ),
    (error) => error.code === "invalid-argument"
  );

});

test("does not mutate appointment or reference", () => {

  const appointment = Object.freeze({
    ...APPOINTMENT,
  });

  const reference = Object.freeze({
    ...REFERENCE,
  });

  classifyPatientAppointment(
    appointment,
    reference
  );

  assert.deepEqual(appointment, APPOINTMENT);
  assert.deepEqual(reference, REFERENCE);

});
