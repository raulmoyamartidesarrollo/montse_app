const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

// ==================================================
// CARGAR UTILIDAD TYPESCRIPT
// ==================================================

const sourcePath = path.resolve(
  __dirname,
  '../src/utils/appointmentClinicalAction.ts'
);

const source = fs.readFileSync(
  sourcePath,
  'utf8'
);

const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    strict: true,
  },
});

const moduleInstance = {
  exports: {},
};

vm.runInThisContext(
  `(function(module, exports) {
    ${compiled.outputText}
  })`,
  {
    filename: sourcePath,
  }
)(
  moduleInstance,
  moduleInstance.exports
);

const {
  resolveAppointmentClinicalAction,
} = moduleInstance.exports;

// ==================================================
// DATOS DE PRUEBA
// ==================================================

function appointment(overrides = {}) {

  return {
    id: 'appointment-test',
    clientId: 'patient-test',
    dateISO: '2026-12-07',
    visibility: 'full',
    status: 'completed',
    deleted: false,
    clinicalEpisodeId: null,
    clinicalSessionId: null,
    ...overrides,
  };
}

// ==================================================
// ESTADOS PERMITIDOS
// ==================================================

for (const status of [
  'in_progress',
  'completed',
]) {

  test(
    `Accion clinica: crear desde cita ${status}`,
    () => {

      const result =
        resolveAppointmentClinicalAction(
          appointment({ status })
        );

      assert.deepEqual(result, {
        type: 'create',
        clientId: 'patient-test',
        appointmentId: 'appointment-test',
        dateISO: '2026-12-07',
      });
    }
  );
}

// ==================================================
// ESTADOS NO PERMITIDOS
// ==================================================

for (const status of [
  'pending',
  'confirmed',
  'cancelled',
  'no_show',
]) {

  test(
    `Accion clinica: bloquear cita ${status}`,
    () => {

      assert.deepEqual(
        resolveAppointmentClinicalAction(
          appointment({ status })
        ),
        {
          type: 'unavailable',
        }
      );
    }
  );
}

// ==================================================
// VINCULACIONES EXISTENTES
// ==================================================

test('Accion clinica: consultar sesion vinculada', () => {

  assert.deepEqual(
    resolveAppointmentClinicalAction(
      appointment({
        clinicalEpisodeId: 'episode-test',
        clinicalSessionId: 'session-test',
      })
    ),
    {
      type: 'view',
      clientId: 'patient-test',
      appointmentId: 'appointment-test',
      episodeId: 'episode-test',
      sessionId: 'session-test',
    }
  );
});

test('Accion clinica: vinculacion tiene prioridad', () => {

  const result =
    resolveAppointmentClinicalAction(
      appointment({
        status: 'in_progress',
        clinicalEpisodeId: 'episode-test',
        clinicalSessionId: 'session-test',
      })
    );

  assert.equal(result.type, 'view');
});

test('Accion clinica: bloquea episodio sin sesion', () => {

  const result =
    resolveAppointmentClinicalAction(
      appointment({
        clinicalEpisodeId: 'episode-test',
      })
    );

  assert.equal(result.type, 'unavailable');
});

test('Accion clinica: bloquea sesion sin episodio', () => {

  const result =
    resolveAppointmentClinicalAction(
      appointment({
        clinicalSessionId: 'session-test',
      })
    );

  assert.equal(result.type, 'unavailable');
});

// ==================================================
// SEGURIDAD DE PRESENTACION
// ==================================================

test('Accion clinica: bloquea cita eliminada', () => {

  const result =
    resolveAppointmentClinicalAction(
      appointment({
        deleted: true,
      })
    );

  assert.equal(result.type, 'unavailable');
});

test('Accion clinica: bloquea cita restringida', () => {

  const result =
    resolveAppointmentClinicalAction(
      appointment({
        visibility: 'restricted',
      })
    );

  assert.equal(result.type, 'unavailable');
});

test('Accion clinica: no muestra vinculacion restringida', () => {

  const result =
    resolveAppointmentClinicalAction(
      appointment({
        visibility: 'restricted',
        clinicalEpisodeId: 'episode-test',
        clinicalSessionId: 'session-test',
      })
    );

  assert.deepEqual(result, {
    type: 'unavailable',
  });
});

test('Accion clinica: no muestra vinculacion eliminada', () => {

  const result =
    resolveAppointmentClinicalAction(
      appointment({
        deleted: true,
        clinicalEpisodeId: 'episode-test',
        clinicalSessionId: 'session-test',
      })
    );

  assert.deepEqual(result, {
    type: 'unavailable',
  });
});

test('Accion clinica: no modifica la cita original', () => {

  const original = Object.freeze(
    appointment()
  );

  const before = {
    ...original,
  };

  resolveAppointmentClinicalAction(original);

  assert.deepEqual(original, before);
});
