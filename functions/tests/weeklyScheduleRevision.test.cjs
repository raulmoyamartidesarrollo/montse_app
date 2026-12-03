const test = require("node:test");
const assert = require("node:assert/strict");

const {
  INITIAL_WEEKLY_SCHEDULE_REVISION,
  isValidWeeklyScheduleRevision,
  readWeeklyScheduleRevision,
  validateExpectedWeeklyScheduleRevision,
  assertWeeklyScheduleRevision,
} = require("../lib/schedules/weeklyScheduleRevision.js");

// ==================================================
// REVISIÓN INICIAL
// ==================================================

test("La revisión inicial es cero", () => {
  assert.equal(
    INITIAL_WEEKLY_SCHEDULE_REVISION,
    0
  );
});

test("Un horario antiguo sin revisión comienza en cero", () => {
  assert.equal(
    readWeeklyScheduleRevision(undefined),
    0
  );
});

// ==================================================
// REVISIONES VÁLIDAS
// ==================================================

const validRevisions = [
  0,
  1,
  2,
  10,
  100,
  1000000,
  Number.MAX_SAFE_INTEGER - 1,
  Number.MAX_SAFE_INTEGER,
];

for (const revision of validRevisions) {
  test(`Revisión válida: ${revision}`, () => {
    assert.equal(
      isValidWeeklyScheduleRevision(revision),
      true
    );

    assert.equal(
      readWeeklyScheduleRevision(revision),
      revision
    );

    assert.equal(
      validateExpectedWeeklyScheduleRevision(revision),
      revision
    );
  });
}

// ==================================================
// REVISIONES INVÁLIDAS
// ==================================================

const invalidRevisions = [
  ["undefined", undefined],
  ["null", null],
  ["true", true],
  ["false", false],
  ["texto vacío", ""],
  ["texto numérico cero", "0"],
  ["texto numérico uno", "1"],
  ["negativo", -1],
  ["decimal positivo", 1.5],
  ["decimal negativo", -0.5],
  ["NaN", NaN],
  ["Infinity", Infinity],
  ["-Infinity", -Infinity],
  ["entero inseguro", Number.MAX_SAFE_INTEGER + 1],
  ["objeto vacío", {}],
  ["objeto con revisión", { revision: 1 }],
  ["array vacío", []],
  ["array numérico", [1]],
  ["BigInt", 1n],
];

for (const [label, revision] of invalidRevisions) {
  test(`Detecta revisión inválida: ${label}`, () => {
    assert.equal(
      isValidWeeklyScheduleRevision(revision),
      false
    );
  });

  test(`Rechaza revisión de cliente inválida: ${label}`, () => {
    assert.throws(
      () => validateExpectedWeeklyScheduleRevision(revision),
      { code: "invalid-argument" }
    );
  });

  if (revision !== undefined) {
    test(`Rechaza revisión almacenada inválida: ${label}`, () => {
      assert.throws(
        () => readWeeklyScheduleRevision(revision),
        { code: "failed-precondition" }
      );
    });
  }
}

// ==================================================
// INCREMENTAR REVISIONES
// ==================================================

test("Primera modificación de un horario antiguo", () => {
  assert.equal(
    assertWeeklyScheduleRevision(undefined, 0),
    1
  );
});

for (const revision of [
  0,
  1,
  2,
  5,
  100,
  Number.MAX_SAFE_INTEGER - 1,
]) {
  test(`Incrementa revisión coincidente: ${revision}`, () => {
    assert.equal(
      assertWeeklyScheduleRevision(revision, revision),
      revision + 1
    );
  });
}

// ==================================================
// CONFLICTOS DE CONCURRENCIA
// ==================================================

const conflicts = [
  [1, 0],
  [2, 1],
  [10, 5],
  [100, 0],
  [0, 1],
  [5, 10],
  [undefined, 1],
];

for (const [stored, expected] of conflicts) {
  test(
    `Rechaza conflicto: almacenada=${stored}, esperada=${expected}`,
    () => {
      assert.throws(
        () => assertWeeklyScheduleRevision(stored, expected),
        { code: "aborted" }
      );
    }
  );
}

test("Dos dispositivos no pueden guardar la misma revisión sucesivamente", () => {
  const deviceARevision = 5;
  const deviceBRevision = 5;

  const storedRevision =
    assertWeeklyScheduleRevision(5, deviceARevision);

  assert.equal(storedRevision, 6);

  assert.throws(
    () => assertWeeklyScheduleRevision(
      storedRevision,
      deviceBRevision
    ),
    { code: "aborted" }
  );
});

test("Permite guardar después de recuperar la revisión actualizada", () => {
  assert.equal(
    assertWeeklyScheduleRevision(6, 6),
    7
  );
});

// ==================================================
// PROTECCIONES ADICIONALES
// ==================================================

test("Rechaza una petición sin revisión esperada", () => {
  assert.throws(
    () => assertWeeklyScheduleRevision(0, undefined),
    { code: "invalid-argument" }
  );
});

test("Rechaza una revisión almacenada corrupta", () => {
  assert.throws(
    () => assertWeeklyScheduleRevision("5", 5),
    { code: "failed-precondition" }
  );
});

test("Impide incrementar por encima del máximo entero seguro", () => {
  assert.throws(
    () => assertWeeklyScheduleRevision(
      Number.MAX_SAFE_INTEGER,
      Number.MAX_SAFE_INTEGER
    ),
    { code: "failed-precondition" }
  );
});
