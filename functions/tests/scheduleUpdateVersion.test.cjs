const test = require("node:test");
const assert = require("node:assert/strict");

const {
  validateSpecialScheduleInput,
  validateSpecialScheduleUpdateInput,
} = require("../lib/schedules/specialSchedule.js");

const {
  validateVacationInput,
  validateVacationUpdateInput,
} = require("../lib/schedules/vacationSchedule.js");

const VERSION = "1760000000:123456789";

const SPECIAL = {
  dateISO: "2027-01-15",
  closed: false,
  periods: [
    {
      start: "09:00",
      end: "14:00",
    },
  ],
  reason: "Horario especial",
};

const VACATION = {
  startDateISO: "2027-01-15",
  endDateISO: "2027-01-20",
  reason: "Vacaciones",
};

const VACATION_UPDATE = {
  ...VACATION,
  vacationId: "abcdefghijklmnopqrst",
};

function assertInvalid(operation) {
  assert.throws(
    operation,
    (error) => error.code === "invalid-argument"
  );
}

test("Horario especial: actualización con versión válida", () => {
  const result = validateSpecialScheduleUpdateInput({
    ...SPECIAL,
    expectedVersion: VERSION,
  });

  assert.equal(result.expectedVersion, VERSION);
  assert.equal(result.dateISO, SPECIAL.dateISO);
});

test("Horario especial: actualización sin versión", () => {
  assertInvalid(() =>
    validateSpecialScheduleUpdateInput(SPECIAL)
  );
});

test("Horario especial: creación sin versión", () => {
  assert.deepEqual(
    validateSpecialScheduleInput(SPECIAL),
    SPECIAL
  );
});

test("Horario especial: creación rechaza versión adicional", () => {
  assertInvalid(() =>
    validateSpecialScheduleInput({
      ...SPECIAL,
      expectedVersion: VERSION,
    })
  );
});

test("Vacaciones: actualización con versión válida", () => {
  const result = validateVacationUpdateInput({
    ...VACATION_UPDATE,
    expectedVersion: VERSION,
  });

  assert.equal(result.expectedVersion, VERSION);
  assert.equal(
    result.vacationId,
    VACATION_UPDATE.vacationId
  );
});

test("Vacaciones: actualización sin versión", () => {
  assertInvalid(() =>
    validateVacationUpdateInput(VACATION_UPDATE)
  );
});

test("Vacaciones: creación sin versión", () => {
  assert.deepEqual(
    validateVacationInput(VACATION),
    VACATION
  );
});

test("Vacaciones: creación rechaza versión adicional", () => {
  assertInvalid(() =>
    validateVacationInput({
      ...VACATION,
      expectedVersion: VERSION,
    })
  );
});

for (const version of [
  null,
  "",
  123,
  {},
  "1760000000",
  "1760000000:1",
  "1760000000:1234567890",
  "2027-01-15T10:00:00.000Z",
]) {
  test(
    `Horario especial: versión incorrecta ${JSON.stringify(version)}`,
    () => {
      assertInvalid(() =>
        validateSpecialScheduleUpdateInput({
          ...SPECIAL,
          expectedVersion: version,
        })
      );
    }
  );

  test(
    `Vacaciones: versión incorrecta ${JSON.stringify(version)}`,
    () => {
      assertInvalid(() =>
        validateVacationUpdateInput({
          ...VACATION_UPDATE,
          expectedVersion: version,
        })
      );
    }
  );
}
