const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const sourcePath = path.resolve(
  __dirname,
  '../src/services/clinicalSessions.ts'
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

function setup(handler) {

  const calls = [];

  const firebaseFunctions = {};

  const moduleInstance = {
    exports: {},
  };

  function mockRequire(name) {

    if (name === 'firebase/functions') {

      return {

        httpsCallable(instance, functionName) {

          assert.equal(instance, firebaseFunctions);

          return async (input) => {

            calls.push({
              functionName,
              input: structuredClone(input),
            });

            return handler(functionName, input);

          };

        },

      };

    }

    if (name === '../lib/firebase') {

      return {
        functions: firebaseFunctions,
      };

    }

    throw new Error(
      `Dependencia no simulada: ${name}`
    );

  }

  vm.runInThisContext(
    `(function(module, exports, require) {
      ${compiled.outputText}
    })`,
    { filename: sourcePath }
  )(
    moduleInstance,
    moduleInstance.exports,
    mockRequire
  );

  return {
    service: moduleInstance.exports,
    calls,
  };

}

const BASE_INPUT = Object.freeze({
  clientId: 'patient-test',
  episodeId: 'episode-test',
  appointmentId: 'appointment-test',
  requestId: 'clinical-request-test',
  sessionDate: '2026-12-07',
  painLevel: 4,
  symptoms: 'Sintomas ficticios',
  treatment: 'Tratamiento ficticio',
  exercises: '',
  evolution: '',
});

const BASE_RESPONSE = Object.freeze({
  success: true,
  clientId: 'patient-test',
  episodeId: 'episode-test',
  sessionId: 'session-test',
  alreadyCreated: false,
});

function response(overrides = {}) {

  return {
    data: {
      ...BASE_RESPONSE,
      ...overrides,
    },
  };

}

test('Servicio clinico: utiliza callable correcto', async () => {

  const { service, calls } =
    setup(async () => response());

  await service.createPatientClinicalSession(BASE_INPUT);

  assert.equal(calls.length, 1);

  assert.equal(
    calls[0].functionName,
    'createPatientClinicalSession'
  );

  assert.deepEqual(
    calls[0].input,
    BASE_INPUT
  );

});

test('Servicio clinico: conserva requestId', async () => {

  const { service, calls } =
    setup(async () => response());

  await service.createPatientClinicalSession(BASE_INPUT);

  assert.equal(
    calls[0].input.requestId,
    BASE_INPUT.requestId
  );

});

test('Servicio clinico: conserva cita vinculada', async () => {

  const { service, calls } =
    setup(async () => response());

  await service.createPatientClinicalSession(BASE_INPUT);

  assert.equal(
    calls[0].input.appointmentId,
    BASE_INPUT.appointmentId
  );

});

test('Servicio clinico: creacion nueva valida', async () => {

  const { service } =
    setup(async () => response());

  const result =
    await service.createPatientClinicalSession(BASE_INPUT);

  assert.deepEqual(result, BASE_RESPONSE);

  assert.equal(result.alreadyCreated, false);

});

test('Servicio clinico: recuperacion idempotente valida', async () => {

  const { service } = setup(
    async () => response({ alreadyCreated: true })
  );

  const result =
    await service.createPatientClinicalSession(BASE_INPUT);

  assert.equal(result.alreadyCreated, true);

  assert.equal(result.sessionId, 'session-test');

});

test('Servicio clinico: reintento conserva peticion original', async () => {

  let attempts = 0;

  const networkError = Object.assign(
    new Error('Network error'),
    { code: 'functions/unavailable' }
  );

  const { service, calls } = setup(async () => {

    attempts++;

    if (attempts === 1) {
      throw networkError;
    }

    return response({ alreadyCreated: true });

  });

  await assert.rejects(
    service.createPatientClinicalSession(BASE_INPUT),
    error => error === networkError
  );

  const result =
    await service.createPatientClinicalSession(BASE_INPUT);

  assert.equal(result.alreadyCreated, true);

  assert.equal(calls.length, 2);

  assert.deepEqual(
    calls[0].input,
    calls[1].input
  );

});

const invalidResponses = [
  ['success false', { success: false }],
  ['success incorrecto', { success: 'true' }],
  ['success ausente', { success: undefined }],
  ['otro paciente', { clientId: 'another-patient' }],
  ['otro episodio', { episodeId: 'another-episode' }],
  ['paciente ausente', { clientId: undefined }],
  ['episodio ausente', { episodeId: undefined }],
  ['sesion ausente', { sessionId: undefined }],
  ['sesion nula', { sessionId: null }],
  ['sesion numerica', { sessionId: 123 }],
  ['sesion vacia', { sessionId: '' }],
  ['sesion con espacios', { sessionId: ' ' }],
  ['sesion con ruta', { sessionId: 'sessions/test' }],
  ['sesion relativa', { sessionId: '../test' }],
  ['sesion reservada', { sessionId: '__reserved__' }],
  ['sesion demasiado larga', { sessionId: 'a'.repeat(129) }],
  ['recuperacion nula', { alreadyCreated: null }],
  ['recuperacion numerica', { alreadyCreated: 1 }],
  ['recuperacion texto', { alreadyCreated: 'true' }],
  ['recuperacion ausente', { alreadyCreated: undefined }],
];

for (const [label, overrides] of invalidResponses) {

  test(`Servicio clinico: rechaza ${label}`, async () => {

    const { service } = setup(
      async () => response(overrides)
    );

    await assert.rejects(
      service.createPatientClinicalSession(BASE_INPUT)
    );

  });

}

test('Servicio clinico: compatibilidad sin requestId', async () => {

  const {
    requestId,
    ...legacyInput
  } = BASE_INPUT;

  const { service, calls } = setup(async () => {

    const {
      alreadyCreated,
      ...legacyResponse
    } = BASE_RESPONSE;

    return {
      data: legacyResponse,
    };

  });

  const result =
    await service.createPatientClinicalSession(legacyInput);

  assert.equal(result.success, true);

  assert.equal(
    Object.hasOwn(calls[0].input, 'requestId'),
    false
  );

});

test('Servicio clinico: sesion independiente', async () => {

  const {
    appointmentId,
    ...standaloneInput
  } = BASE_INPUT;

  const { service, calls } =
    setup(async () => response());

  await service.createPatientClinicalSession(
    standaloneInput
  );

  assert.equal(
    Object.hasOwn(calls[0].input, 'appointmentId'),
    false
  );

});

for (const code of [
  'functions/unavailable',
  'functions/permission-denied',
  'functions/failed-precondition',
  'functions/deadline-exceeded',
]) {

  test(`Servicio clinico: propaga ${code}`, async () => {

    const originalError = Object.assign(
      new Error('Error de prueba'),
      { code }
    );

    const { service } = setup(async () => {
      throw originalError;
    });

    await assert.rejects(
      service.createPatientClinicalSession(BASE_INPUT),
      error => error === originalError
    );

  });

}

test('Servicio clinico: no modifica datos originales', async () => {

  const original = structuredClone(BASE_INPUT);

  const { service } =
    setup(async () => response());

  await service.createPatientClinicalSession(BASE_INPUT);

  assert.deepEqual(BASE_INPUT, original);

});


// ==================================================
// CONSULTA DIRECTA DE SESIONES VINCULADAS
// ==================================================

const DIRECT_INPUT = Object.freeze({
  clientId: 'patient-test',
  appointmentId: 'appointment-test',
  episodeId: 'episode-test',
  sessionId: 'session-test',
});

const DIRECT_RESPONSE = Object.freeze({
  success: true,
  ...DIRECT_INPUT,

  episode: Object.freeze({
    clientId: DIRECT_INPUT.clientId,
    episodeId: DIRECT_INPUT.episodeId,
    title: 'Tratamiento de prueba',
    status: 'open',
  }),

  session: Object.freeze({
    ...DIRECT_INPUT,
    sessionDate: '2026-12-07',
    painLevel: 4,
    symptoms: 'Sintomas ficticios',
    treatment: 'Tratamiento ficticio',
    exercises: 'Ejercicios ficticios',
    evolution: 'Evolucion ficticia',
    professionalId: 'professional-test',
    createdBy: 'professional-test',
    updatedBy: 'professional-test',
    createdAt: '2026-12-07T09:00:00.000Z',
    updatedAt: '2026-12-07T10:00:00.000Z',
  }),
});

function directResponse(overrides = {}) {
  return {
    data: {
      ...structuredClone(DIRECT_RESPONSE),
      ...overrides,
    },
  };
}

function directEpisodeResponse(overrides = {}) {
  return directResponse({
    episode: {
      ...DIRECT_RESPONSE.episode,
      ...overrides,
    },
  });
}

function directSessionResponse(overrides = {}) {
  return directResponse({
    session: {
      ...DIRECT_RESPONSE.session,
      ...overrides,
    },
  });
}

const DIRECT_INVALID_INPUT =
  /Los identificadores de la consulta clínica no son válidos/;

const DIRECT_INVALID_RESPONSE =
  /La respuesta de la consulta clínica no es válida/;

// ==================================================
// CONSULTAS VALIDAS
// ==================================================

test('Consulta directa frontend: callable correcto', async () => {
  const { service, calls } =
    setup(async () => directResponse());

  await service.getPatientAppointmentClinicalSession(
    DIRECT_INPUT
  );

  assert.equal(calls.length, 1);

  assert.equal(
    calls[0].functionName,
    'getPatientAppointmentClinicalSession'
  );

  assert.deepEqual(
    calls[0].input,
    DIRECT_INPUT
  );
});

test('Consulta directa frontend: respuesta completa', async () => {
  const { service } =
    setup(async () => directResponse());

  const result =
    await service.getPatientAppointmentClinicalSession(
      DIRECT_INPUT
    );

  assert.deepEqual(result, DIRECT_RESPONSE);
});

for (const status of ['open', 'closed']) {

  test(`Consulta directa frontend: episodio ${status}`, async () => {

    const { service } = setup(
      async () => directEpisodeResponse({ status })
    );

    const result =
      await service.getPatientAppointmentClinicalSession(
        DIRECT_INPUT
      );

    assert.equal(result.episode.status, status);
  });
}

for (const painLevel of [0, 4, 10]) {

  test(`Consulta directa frontend: EVA valido ${painLevel}`, async () => {

    const { service } = setup(
      async () => directSessionResponse({ painLevel })
    );

    const result =
      await service.getPatientAppointmentClinicalSession(
        DIRECT_INPUT
      );

    assert.equal(result.session.painLevel, painLevel);
  });
}

test('Consulta directa frontend: admite auditoria antigua nula', async () => {

  const { service } = setup(
    async () => directSessionResponse({
      createdAt: null,
      updatedAt: null,
    })
  );

  const result =
    await service.getPatientAppointmentClinicalSession(
      DIRECT_INPUT
    );

  assert.equal(result.session.createdAt, null);
  assert.equal(result.session.updatedAt, null);
});

test('Consulta directa frontend: admite textos vacios', async () => {

  const { service } = setup(
    async () => directSessionResponse({
      symptoms: '',
      treatment: '',
      exercises: '',
      evolution: '',
    })
  );

  const result =
    await service.getPatientAppointmentClinicalSession(
      DIRECT_INPUT
    );

  assert.equal(result.session.symptoms, '');
  assert.equal(result.session.treatment, '');
  assert.equal(result.session.exercises, '');
  assert.equal(result.session.evolution, '');
});

// ==================================================
// VALIDACION DE IDENTIFICADORES
// ==================================================

const invalidDirectIds = [
  ['vacio', ''],
  ['espacios', '   '],
  ['ruta', '../patient'],
  ['barra', 'patient/test'],
  ['reservado', '__reserved__'],
  ['numero', 123],
  ['nulo', null],
  ['objeto', {}],
  ['array', []],
  ['demasiado largo', 'a'.repeat(129)],
  ['ausente', undefined],
];

for (const field of Object.keys(DIRECT_INPUT)) {

  for (const [label, value] of invalidDirectIds) {

    test(
      `Consulta directa frontend: rechaza ${field} ${label}`,
      async () => {

        const { service, calls } =
          setup(async () => directResponse());

        await assert.rejects(
          service.getPatientAppointmentClinicalSession({
            ...DIRECT_INPUT,
            [field]: value,
          }),
          DIRECT_INVALID_INPUT
        );

        assert.equal(calls.length, 0);
      }
    );
  }
}

for (const [label, value] of [
  ['nulo', null],
  ['array', []],
  ['texto', 'incorrecto'],
  ['numero', 123],
  ['objeto vacio', {}],
  ['ausente', undefined],
]) {

  test(`Consulta directa frontend: payload ${label}`, async () => {

    const { service, calls } =
      setup(async () => directResponse());

    await assert.rejects(
      service.getPatientAppointmentClinicalSession(value),
      DIRECT_INVALID_INPUT
    );

    assert.equal(calls.length, 0);
  });
}

// ==================================================
// INTEGRIDAD DE RESPUESTA
// ==================================================

for (const field of Object.keys(DIRECT_INPUT)) {

  for (const [label, value] of [
    ['diferente', 'another-id'],
    ['ausente', undefined],
    ['nulo', null],
  ]) {

    test(
      `Consulta directa frontend: respuesta ${field} ${label}`,
      async () => {

        const { service } = setup(
          async () => directResponse({
            [field]: value,
          })
        );

        await assert.rejects(
          service.getPatientAppointmentClinicalSession(
            DIRECT_INPUT
          ),
          DIRECT_INVALID_RESPONSE
        );
      }
    );
  }
}

for (const value of [false, null, 1, 'true', undefined]) {

  test(
    `Consulta directa frontend: success incorrecto ${String(value)}`,
    async () => {

      const { service } = setup(
        async () => directResponse({ success: value })
      );

      await assert.rejects(
        service.getPatientAppointmentClinicalSession(
          DIRECT_INPUT
        ),
        DIRECT_INVALID_RESPONSE
      );
    }
  );
}

for (const [label, value] of [
  ['nula', null],
  ['ausente', undefined],
  ['array', []],
  ['texto', 'incorrecta'],
  ['vacia', {}],
]) {

  test(`Consulta directa frontend: respuesta ${label}`, async () => {

    const { service } = setup(
      async () => ({ data: value })
    );

    await assert.rejects(
      service.getPatientAppointmentClinicalSession(
        DIRECT_INPUT
      ),
      DIRECT_INVALID_RESPONSE
    );
  });
}

// ==================================================
// INTEGRIDAD DEL EPISODIO
// ==================================================

for (const [field, value] of [
  ['clientId', 'another-patient'],
  ['episodeId', 'another-episode'],
  ['title', null],
  ['title', 123],
  ['title', undefined],
  ['status', 'deleted'],
  ['status', 'pending'],
  ['status', null],
  ['status', undefined],
]) {

  test(
    `Consulta directa frontend: episodio ${field} ${String(value)}`,
    async () => {

      const { service } = setup(
        async () => directEpisodeResponse({
          [field]: value,
        })
      );

      await assert.rejects(
        service.getPatientAppointmentClinicalSession(
          DIRECT_INPUT
        ),
        DIRECT_INVALID_RESPONSE
      );
    }
  );
}

// ==================================================
// INTEGRIDAD DE LA SESION
// ==================================================

for (const field of Object.keys(DIRECT_INPUT)) {

  for (const [label, value] of [
    ['diferente', 'another-id'],
    ['nulo', null],
    ['ausente', undefined],
  ]) {

    test(
      `Consulta directa frontend: sesion ${field} ${label}`,
      async () => {

        const { service } = setup(
          async () => directSessionResponse({
            [field]: value,
          })
        );

        await assert.rejects(
          service.getPatientAppointmentClinicalSession(
            DIRECT_INPUT
          ),
          DIRECT_INVALID_RESPONSE
        );
      }
    );
  }
}

for (const field of [
  'episode',
  'session',
]) {

  for (const [label, value] of [
    ['nulo', null],
    ['ausente', undefined],
    ['array', []],
    ['texto', 'incorrecto'],
    ['vacio', {}],
  ]) {

    test(
      `Consulta directa frontend: objeto ${field} ${label}`,
      async () => {

        const { service } = setup(
          async () => directResponse({
            [field]: value,
          })
        );

        await assert.rejects(
          service.getPatientAppointmentClinicalSession(
            DIRECT_INPUT
          ),
          DIRECT_INVALID_RESPONSE
        );
      }
    );
  }
}

// ==================================================
// FECHAS CLINICAS
// ==================================================

for (const sessionDate of [
  '2026-12-07',
  '2024-02-29',
  '2000-02-29',
  '2026-01-01',
  '2026-12-31',
]) {

  test(
    `Consulta directa frontend: fecha valida ${sessionDate}`,
    async () => {

      const { service } = setup(
        async () => directSessionResponse({
          sessionDate,
        })
      );

      const result =
        await service.getPatientAppointmentClinicalSession(
          DIRECT_INPUT
        );

      assert.equal(
        result.session.sessionDate,
        sessionDate
      );
    }
  );
}

for (const sessionDate of [
  '2026-02-29',
  '2026-02-30',
  '2026-04-31',
  '2026-13-01',
  '2026-00-01',
  '2026-01-00',
  '1900-02-29',
  '0000-01-01',
  '07/12/2026',
  '2026-1-01',
  '2026-01-1',
  ' 2026-12-07',
  '2026-12-07 ',
  '',
  null,
  123,
  undefined,
]) {

  test(
    `Consulta directa frontend: fecha invalida ${String(sessionDate)}`,
    async () => {

      const { service } = setup(
        async () => directSessionResponse({
          sessionDate,
        })
      );

      await assert.rejects(
        service.getPatientAppointmentClinicalSession(
          DIRECT_INPUT
        ),
        DIRECT_INVALID_RESPONSE
      );
    }
  );
}

// ==================================================
// ESCALA EVA
// ==================================================

for (const painLevel of [
  -1,
  11,
  4.5,
  NaN,
  Infinity,
  '4',
  null,
  undefined,
  {},
]) {

  test(
    `Consulta directa frontend: EVA invalido ${String(painLevel)}`,
    async () => {

      const { service } = setup(
        async () => directSessionResponse({
          painLevel,
        })
      );

      await assert.rejects(
        service.getPatientAppointmentClinicalSession(
          DIRECT_INPUT
        ),
        DIRECT_INVALID_RESPONSE
      );
    }
  );
}

// ==================================================
// CAMPOS CLINICOS Y AUDITORIA
// ==================================================

for (const field of [
  'symptoms',
  'treatment',
  'exercises',
  'evolution',
  'professionalId',
  'createdBy',
  'updatedBy',
]) {

  for (const value of [null, 123, undefined, {}]) {

    test(
      `Consulta directa frontend: campo ${field} invalido ${String(value)}`,
      async () => {

        const { service } = setup(
          async () => directSessionResponse({
            [field]: value,
          })
        );

        await assert.rejects(
          service.getPatientAppointmentClinicalSession(
            DIRECT_INPUT
          ),
          DIRECT_INVALID_RESPONSE
        );
      }
    );
  }
}

for (const field of ['createdAt', 'updatedAt']) {

  for (const value of [
    'fecha incorrecta',
    '2026-02-30T09:00:00.000Z',
    '2026-12-07',
    '2026-12-07T09:00:00Z',
    '',
    123,
    {},
    undefined,
  ]) {

    test(
      `Consulta directa frontend: auditoria ${field} invalida ${String(value)}`,
      async () => {

        const { service } = setup(
          async () => directSessionResponse({
            [field]: value,
          })
        );

        await assert.rejects(
          service.getPatientAppointmentClinicalSession(
            DIRECT_INPUT
          ),
          DIRECT_INVALID_RESPONSE
        );
      }
    );
  }
}

// ==================================================
// PRIVACIDAD Y NORMALIZACION
// ==================================================

test('Consulta directa frontend: excluye campos internos', async () => {

  const { service } = setup(async () => directResponse({
    internalData: 'dato ficticio',
    episode: {
      ...DIRECT_RESPONSE.episode,
      privateField: 'dato ficticio',
    },
    session: {
      ...DIRECT_RESPONSE.session,
      deleted: false,
      internalAudit: 'dato ficticio',
    },
  }));

  const result =
    await service.getPatientAppointmentClinicalSession(
      DIRECT_INPUT
    );

  assert.deepEqual(result, DIRECT_RESPONSE);
});

test('Consulta directa frontend: envia solo cuatro identificadores', async () => {

  const { service, calls } =
    setup(async () => directResponse());

  await service.getPatientAppointmentClinicalSession({
    ...DIRECT_INPUT,
    extraField: 'dato ficticio',
  });

  assert.deepEqual(
    calls[0].input,
    DIRECT_INPUT
  );
});

test('Consulta directa frontend: no modifica entrada ni respuesta', async () => {

  const input = structuredClone(DIRECT_INPUT);
  const original = structuredClone(DIRECT_RESPONSE);

  const { service } = setup(
    async () => ({ data: original })
  );

  const result =
    await service.getPatientAppointmentClinicalSession(input);

  assert.deepEqual(input, DIRECT_INPUT);
  assert.deepEqual(original, DIRECT_RESPONSE);

  assert.notEqual(result, original);
  assert.notEqual(result.episode, original.episode);
  assert.notEqual(result.session, original.session);
});

// ==================================================
// ERRORES DE FIREBASE
// ==================================================

for (const code of [
  'functions/unauthenticated',
  'functions/permission-denied',
  'functions/not-found',
  'functions/failed-precondition',
  'functions/unavailable',
  'functions/deadline-exceeded',
  'functions/internal',
]) {

  test(
    `Consulta directa frontend: propaga ${code}`,
    async () => {

      const error = Object.assign(
        new Error('Error ficticio de Firebase'),
        { code }
      );

      const { service } = setup(async () => {
        throw error;
      });

      await assert.rejects(
        service.getPatientAppointmentClinicalSession(
          DIRECT_INPUT
        ),
        (received) => received === error
      );
    }
  );
}
