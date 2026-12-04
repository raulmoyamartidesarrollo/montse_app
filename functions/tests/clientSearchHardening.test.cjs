const test = require("node:test");
const assert = require("node:assert/strict");

const {
  getClientPhoneVariants,
  buildClientPhonePrefixes,
} = require("../lib/clients/clientSearchPrefixes.js");

const {
  validateEnvironment,
  PROJECT_ID,
} = require("../scripts/migrateClientSearch.cjs");

// ==================================================
// TELEFONOS
// ==================================================

test("Conserva telefono nacional", () => {
  assert.deepEqual(
    getClientPhoneVariants("666123456"),
    [
      "666123456",
      "34666123456",
      "0034666123456",
    ]
  );
});

test("Conserva telefono nacional con espacios", () => {
  assert.deepEqual(
    getClientPhoneVariants("666 123 456"),
    getClientPhoneVariants("666123456")
  );
});

test("Conserva telefono español con +34", () => {
  assert.ok(
    getClientPhoneVariants("+34 666123456")
      .includes("666123456")
  );
});

test("Conserva telefono español con 0034", () => {
  assert.ok(
    getClientPhoneVariants("0034666123456")
      .includes("666123456")
  );
});

test("No interpreta un prefijo extranjero explicito como español", () => {
  assert.deepEqual(
    getClientPhoneVariants("+678123456"),
    ["678123456"]
  );
});

test("Respeta espacios exteriores en telefonos extranjeros", () => {
  assert.deepEqual(
    getClientPhoneVariants("  +678123456  "),
    ["678123456"]
  );
});

test("No genera prefijos españoles incorrectos", () => {
  const prefixes =
    buildClientPhonePrefixes("+678123456");

  assert.equal(
    prefixes.includes("34678"),
    false
  );
});

test("Admite pacientes sin telefono", () => {
  assert.deepEqual(
    buildClientPhonePrefixes(""),
    []
  );
});

// ==================================================
// SEGURIDAD DE MIGRACION
// ==================================================

for (const value of [
  "null",
  "[]",
  "123",
  "true",
  '"texto"',
  '{"projectId":null}',
  '{"projectId":123}',
  '{"projectId":""}',
  '{"projectId":"   "}',
]) {
  test(`Rechaza configuracion incorrecta: ${value}`, () => {
    assert.throws(
      () => validateEnvironment({
        FIREBASE_CONFIG: value,
      }),
      {
        message: "INVALID_FIREBASE_CONFIG",
      }
    );
  });
}

test("Admite configuracion del proyecto correcto", () => {
  assert.doesNotThrow(
    () => validateEnvironment({
      FIREBASE_CONFIG: JSON.stringify({
        projectId: PROJECT_ID,
      }),
    })
  );
});

test("Rechaza configuracion de otro proyecto", () => {
  assert.throws(
    () => validateEnvironment({
      FIREBASE_CONFIG: JSON.stringify({
        projectId: "another-project",
      }),
    }),
    {
      message: "PROJECT_MISMATCH",
    }
  );
});

test("Admite configuracion sin proyecto explicito", () => {
  assert.doesNotThrow(
    () => validateEnvironment({
      FIREBASE_CONFIG: "{}",
    })
  );
});
