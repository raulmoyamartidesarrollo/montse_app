const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const sourcePath = path.resolve(
  __dirname,
  '../src/utils/clinicalCreationRetry.ts'
);

const compiled = ts.transpileModule(
  fs.readFileSync(sourcePath, 'utf8'),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      strict: true,
    },
  }
);

const moduleInstance = { exports: {} };

vm.runInThisContext(
  `(function(module, exports) {
    ${compiled.outputText}
  })`,
  { filename: sourcePath }
)(
  moduleInstance,
  moduleInstance.exports
);

const {
  getClinicalCreationErrorCode,
  canResetClinicalCreation,
  getClinicalCreationRejectionMessage,
} = moduleInstance.exports;

const definitiveCodes = [
  'functions/invalid-argument',
  'functions/permission-denied',
  'functions/unauthenticated',
  'functions/not-found',
  'functions/failed-precondition',
  'functions/aborted',
];

const uncertainCodes = [
  'functions/unavailable',
  'functions/deadline-exceeded',
  'functions/internal',
  'functions/unknown',
  'functions/cancelled',
  'functions/resource-exhausted',
  'functions/data-loss',
  'functions/already-exists',
];

for (const code of definitiveCodes) {

  test(`Reintento clinico: rechazo inicial ${code}`, () => {

    assert.equal(
      canResetClinicalCreation({ code }, false),
      true
    );

  });

  test(`Reintento clinico: conserva operacion incierta ${code}`, () => {

    assert.equal(
      canResetClinicalCreation({ code }, true),
      false
    );

  });

  test(`Reintento clinico: mensaje especifico ${code}`, () => {

    const message =
      getClinicalCreationRejectionMessage({ code });

    assert.equal(typeof message, 'string');

    assert.ok(message.length > 10);

    assert.notEqual(
      message,
      'No se ha podido confirmar el guardado.'
    );

  });

}

for (const code of uncertainCodes) {

  test(`Reintento clinico: resultado incierto ${code}`, () => {

    assert.equal(
      canResetClinicalCreation({ code }, false),
      false
    );

  });

  test(`Reintento clinico: mantiene incertidumbre ${code}`, () => {

    assert.equal(
      canResetClinicalCreation({ code }, true),
      false
    );

  });

}

for (const error of [
  null,
  undefined,
  '',
  'Network error',
  123,
  true,
  {},
  [],
  { code: null },
  { code: 123 },
  new Error('Network error'),
]) {

  test(
    `Reintento clinico: error sin codigo ${String(error)}`,
    () => {

      assert.equal(
        getClinicalCreationErrorCode(error),
        ''
      );

      assert.equal(
        canResetClinicalCreation(error, false),
        false
      );

      assert.equal(
        canResetClinicalCreation(error, true),
        false
      );

    }
  );

}

test('Reintento clinico: extrae codigo Firebase', () => {

  assert.equal(
    getClinicalCreationErrorCode({
      code: 'functions/unavailable',
    }),
    'functions/unavailable'
  );

});

test('Reintento clinico: mensaje generico seguro', () => {

  assert.equal(
    getClinicalCreationRejectionMessage({
      code: 'functions/internal',
      message: 'Contenido clinico privado',
    }),
    'No se ha podido confirmar el guardado.'
  );

});

test('Reintento clinico: no modifica el error original', () => {

  const error = Object.freeze({
    code: 'functions/permission-denied',
    message: 'Mensaje original',
  });

  canResetClinicalCreation(error, false);

  getClinicalCreationRejectionMessage(error);

  assert.deepEqual(error, {
    code: 'functions/permission-denied',
    message: 'Mensaje original',
  });

});
