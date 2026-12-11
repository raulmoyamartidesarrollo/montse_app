const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");

const {
  createFirestoreMock,
  createFullAppointment,
  CENTER_PATH,
  OWNER_UID,
  DEVELOPER_UID,
  BASE_INPUT,
} = require("./helpers/appointmentFirestoreMock.cjs");

const CLIENT_ID = BASE_INPUT.clientId;
const EPISODE_ID = "episode-test";
const APPOINTMENT_ID = "appointment-test";
const SESSION_DATE = "2026-12-07";

const CLIENT_PATH =
  `${CENTER_PATH}/clients/${CLIENT_ID}`;

const EPISODE_PATH =
  `${CLIENT_PATH}/clinicalEpisodes/${EPISODE_ID}`;

const APPOINTMENT_PATH =
  `${CENTER_PATH}/appointments/${APPOINTMENT_ID}`;

const PRECONDITION = {
  code: "failed-precondition",
};

const DENIED = {
  code: "permission-denied",
};

const INVALID = {
  code: "invalid-argument",
};

const NOT_FOUND = {
  code: "not-found",
};

// ==================================================
// CARGAR CALLABLES REALES CON FIREBASE SIMULADO
// ==================================================

function loadCallables(mock, options = {}) {

  const entry = require.resolve("../lib/index.js");

  const originalLoad = Module._load;

  const originalCache = require.cache[entry];

  const firestoreModule =
    require("firebase-admin/firestore");

  const httpsModule =
    require("firebase-functions/v2/https");

  const paramsModule =
    require("firebase-functions/params");

  delete require.cache[entry];

  Module._load = function (
    request,
    parent,
    isMain
  ) {

    if (request === "firebase-admin/app") {
      return {
        initializeApp() {},
      };
    }

    if (request === "firebase-admin/firestore") {
      return {
        ...firestoreModule,
        getFirestore(databaseId) {

          assert.equal(databaseId, "default");

          return mock.firestore;
        },
      };
    }

    if (request === "firebase-admin/auth") {
      return {
        getAuth() {
          return {
            async getUser(uid) {
              return {
                uid,
                disabled: options.disabled === true,
              };
            },
          };
        },
      };
    }

    if (request === "firebase-functions/v2/https") {
      return {
        ...httpsModule,

        onCall(...args) {
          return args.at(-1);
        },
      };
    }

    if (request === "firebase-functions/params") {
      return {
        ...paramsModule,

        defineSecret() {
          return {
            value() {
              throw new Error(
                "No se permite consultar secretos"
              );
            },
          };
        },
      };
    }

    return originalLoad.call(
      this,
      request,
      parent,
      isMain
    );
  };

  try {
    return require(entry);
  } finally {

    Module._load = originalLoad;

    delete require.cache[entry];

    if (originalCache) {
      require.cache[entry] = originalCache;
    }
  }
}

// ==================================================
// DATOS DE PRUEBA
// ==================================================

function setup(options = {}) {

  const mock = createFirestoreMock({

    uid: options.uid ?? OWNER_UID,

    client: options.client,

    user: options.user,

    center: options.center,
  });

  mock.put(EPISODE_PATH, {
    status: "open",
    ...options.episode,
  });

  if (!options.appointmentMissing) {

    mock.put(
      APPOINTMENT_PATH,

      createFullAppointment({
        clientId: CLIENT_ID,
        dateISO: SESSION_DATE,
        status: "completed",
        deleted: false,
        clinicalEpisodeId: null,
        clinicalSessionId: null,
        ...options.appointment,
      })
    );
  }

  const callables = loadCallables(
    mock,
    options
  );

  async function call(name, data, authenticated = true) {

    assert.equal(
      typeof callables[name],
      "function"
    );

    return callables[name]({
      auth: authenticated
        ? { uid: mock.uid }
        : undefined,
      data,
    });
  }

  return {
    mock,
    call,
  };
}

function sessionInput(overrides = {}) {

  return {
    clientId: CLIENT_ID,
    episodeId: EPISODE_ID,
    appointmentId: APPOINTMENT_ID,
    sessionDate: SESSION_DATE,
    painLevel: 4,
    symptoms: "Sintomas de prueba",
    treatment: "Tratamiento de prueba",
    exercises: "Ejercicios de prueba",
    evolution: "Evolucion de prueba",
    ...overrides,
  };
}

async function createSession(context, overrides = {}) {

  return context.call(
    "createPatientClinicalSession",
    sessionInput(overrides)
  );
}

function sessionPath(sessionId) {

  return `${EPISODE_PATH}/sessions/${sessionId}`;
}

function updateInput(sessionId, overrides = {}) {

  const {
    appointmentId,
    ...input
  } = sessionInput();

  return {
    ...input,
    sessionId,
    ...overrides,
  };
}

function deleteInput(sessionId) {

  return {
    clientId: CLIENT_ID,
    episodeId: EPISODE_ID,
    sessionId,
  };
}

function assertNoWrites(context) {

  for (const transaction of
    context.mock.transactions) {

    assert.equal(
      transaction.writes.length,
      0
    );
  }
}

// ==================================================
// CREACION Y VINCULACION
// ==================================================

for (const status of [
  "in_progress",
  "completed",
]) {

  test(`Vincula una cita ${status}`, async () => {

    const context = setup({
      appointment: { status },
    });

    const result = await createSession(context);

    assert.equal(result.success, true);

    assert.ok(result.sessionId);

    const appointment =
      context.mock.get(APPOINTMENT_PATH);

    const session =
      context.mock.get(
        sessionPath(result.sessionId)
      );

    assert.equal(
      appointment.clinicalEpisodeId,
      EPISODE_ID
    );

    assert.equal(
      appointment.clinicalSessionId,
      result.sessionId
    );

    assert.equal(
      session.appointmentId,
      APPOINTMENT_ID
    );

    assert.equal(
      session.sessionDate,
      SESSION_DATE
    );

    assert.equal(
      session.professionalId,
      OWNER_UID
    );

    assert.equal(appointment.status, status);

    assert.ok(appointment.updatedAt);
    assert.ok(session.createdAt);

    assert.equal(
      context.mock.transactions.length,
      1
    );

    assert.equal(
      context.mock.transactions[0].writes.length,
      6
    );

    const audit =
      context.mock.transactions[0].writes
        .filter((write) =>
          write.ref.path.includes("/events/")
        );

    assert.equal(audit.length, 2);

    for (const event of audit) {

      assert.equal(
        event.data.appointmentId,
        APPOINTMENT_ID
      );
    }
  });
}

test("Impide vincular dos sesiones a una cita", async () => {

  const context = setup();

  const first = await createSession(context);

  await assert.rejects(
    () => createSession(context),
    PRECONDITION
  );

  assert.equal(
    context.mock.get(APPOINTMENT_PATH)
      .clinicalSessionId,
    first.sessionId
  );

  assert.equal(
    context.mock.transactions.at(-1)
      .writes.length,
    0
  );
});

for (const status of [
  "pending",
  "confirmed",
  "cancelled",
  "no_show",
]) {

  test(`Rechaza cita ${status}`, async () => {

    const context = setup({
      appointment: { status },
    });

    await assert.rejects(
      () => createSession(context),
      PRECONDITION
    );

    assertNoWrites(context);
  });
}

test("Rechaza una cita eliminada", async () => {

  const context = setup({
    appointment: { deleted: true },
  });

  await assert.rejects(
    () => createSession(context),
    PRECONDITION
  );

  assertNoWrites(context);
});

test("Rechaza una cita inexistente", async () => {

  const context = setup({
    appointmentMissing: true,
  });

  await assert.rejects(
    () => createSession(context),
    NOT_FOUND
  );

  assertNoWrites(context);
});

test("Rechaza una cita de otro paciente", async () => {

  const context = setup({
    appointment: {
      clientId: "another-patient",
    },
  });

  await assert.rejects(
    () => createSession(context),
    DENIED
  );

  assertNoWrites(context);
});

test("Rechaza una fecha diferente a la cita", async () => {

  const context = setup();

  await assert.rejects(
    () => createSession(context, {
      sessionDate: "2026-12-08",
    }),
    PRECONDITION
  );

  assertNoWrites(context);
});

test("Rechaza un episodio cerrado", async () => {

  const context = setup({
    episode: { status: "closed" },
  });

  await assert.rejects(
    () => createSession(context),
    PRECONDITION
  );

  assertNoWrites(context);
});

for (const appointmentId of [
  "",
  " ",
  "../appointment",
  "appointments/test",
  "__reserved__",
  123,
  {},
  "a".repeat(129),
]) {

  test(
    `Rechaza identificador invalido: ${
      JSON.stringify(appointmentId)
    }`,

    async () => {

      const context = setup();

      await assert.rejects(
        () => createSession(context, {
          appointmentId,
        }),
        INVALID
      );

      assertNoWrites(context);
    }
  );
}

// ==================================================
// EDICION
// ==================================================

test("Permite editar contenido clinico vinculado", async () => {

  const context = setup();

  const created = await createSession(context);

  const result = await context.call(
    "updatePatientClinicalSession",

    updateInput(created.sessionId, {
      painLevel: 2,
      evolution: "Mejoria del paciente",
    })
  );

  assert.equal(result.success, true);

  const session = context.mock.get(
    sessionPath(created.sessionId)
  );

  assert.equal(session.painLevel, 2);

  assert.equal(
    session.evolution,
    "Mejoria del paciente"
  );

  assert.equal(
    session.appointmentId,
    APPOINTMENT_ID
  );

  const audit =
    context.mock.transactions.at(-1)
      .writes.filter((write) =>
        write.ref.path.includes("/events/")
      );

  assert.equal(audit.length, 2);

  for (const event of audit) {

    assert.equal(
      event.data.appointmentId,
      APPOINTMENT_ID
    );
  }
});

test("Impide cambiar la fecha vinculada", async () => {

  const context = setup();

  const created = await createSession(context);

  await assert.rejects(
    () => context.call(
      "updatePatientClinicalSession",

      updateInput(created.sessionId, {
        sessionDate: "2026-12-08",
      })
    ),
    PRECONDITION
  );

  assert.equal(
    context.mock.get(
      sessionPath(created.sessionId)
    ).sessionDate,
    SESSION_DATE
  );

  assert.equal(
    context.mock.transactions.at(-1)
      .writes.length,
    0
  );
});

test("Impide modificar appointmentId desde una edicion", async () => {

  const context = setup();

  const created = await createSession(context);

  await assert.rejects(
    () => context.call(
      "updatePatientClinicalSession",

      updateInput(created.sessionId, {
        appointmentId: "another-appointment",
      })
    ),
    INVALID
  );
});

// ==================================================
// ELIMINACION Y DESVINCULACION
// ==================================================

test("Eliminar sesion desvincula la cita atomicamente", async () => {

  const context = setup();

  const created = await createSession(context);

  const result = await context.call(
    "deletePatientClinicalSession",
    deleteInput(created.sessionId)
  );

  assert.equal(result.success, true);

  const appointment =
    context.mock.get(APPOINTMENT_PATH);

  const session =
    context.mock.get(
      sessionPath(created.sessionId)
    );

  assert.equal(
    appointment.clinicalEpisodeId,
    null
  );

  assert.equal(
    appointment.clinicalSessionId,
    null
  );

  assert.equal(
    appointment.status,
    "completed"
  );

  assert.equal(session.deleted, true);

  assert.equal(
    session.appointmentId,
    APPOINTMENT_ID
  );

  assert.equal(
    session.treatment,
    "Tratamiento de prueba"
  );

  assert.equal(
    session.deletedBy,
    OWNER_UID
  );

  const transaction =
    context.mock.transactions.at(-1);

  assert.equal(transaction.writes.length, 6);

  const audit =
    transaction.writes.filter((write) =>
      write.ref.path.includes("/events/")
    );

  assert.equal(audit.length, 2);

  for (const event of audit) {

    assert.equal(
      event.data.appointmentId,
      APPOINTMENT_ID
    );
  }
});

test("Permite registrar una nueva sesion tras desvincular", async () => {

  const context = setup();

  const first = await createSession(context);

  await context.call(
    "deletePatientClinicalSession",
    deleteInput(first.sessionId)
  );

  const second = await createSession(context);

  assert.notEqual(
    first.sessionId,
    second.sessionId
  );

  assert.equal(
    context.mock.get(APPOINTMENT_PATH)
      .clinicalSessionId,
    second.sessionId
  );

  assert.equal(
    context.mock.get(
      sessionPath(first.sessionId)
    ).deleted,
    true
  );
});

for (const operation of [
  "updatePatientClinicalSession",
  "deletePatientClinicalSession",
]) {

  test(
    `Bloquea vinculacion inconsistente: ${operation}`,

    async () => {

      const context = setup();

      const created = await createSession(context);

      context.mock.put(
        APPOINTMENT_PATH,
        {
          ...context.mock.get(APPOINTMENT_PATH),
          clinicalSessionId: "another-session",
        }
      );

      const payload =
        operation === "updatePatientClinicalSession"
          ? updateInput(created.sessionId)
          : deleteInput(created.sessionId);

      await assert.rejects(
        () => context.call(operation, payload),
        PRECONDITION
      );

      assert.equal(
        context.mock.transactions.at(-1)
          .writes.length,
        0
      );

      assert.notEqual(
        context.mock.get(
          sessionPath(created.sessionId)
        ).deleted,
        true
      );
    }
  );
}

// ==================================================
// COMPATIBILIDAD
// ==================================================

test("Permite crear sesiones independientes", async () => {

  const context = setup();

  const {
    appointmentId,
    ...input
  } = sessionInput();

  const result = await context.call(
    "createPatientClinicalSession",
    input
  );

  assert.equal(result.success, true);

  assert.equal(
    context.mock.get(
      sessionPath(result.sessionId)
    ).appointmentId,
    null
  );

  assert.equal(
    context.mock.get(APPOINTMENT_PATH)
      .clinicalSessionId,
    null
  );
});

test("Permite editar y eliminar sesiones antiguas", async () => {

  const context = setup();

  const {
    appointmentId,
    ...input
  } = sessionInput();

  const created = await context.call(
    "createPatientClinicalSession",
    input
  );

  const path = sessionPath(created.sessionId);

  const {
    appointmentId: storedAppointmentId,
    ...legacy
  } = context.mock.get(path);

  context.mock.put(path, legacy);

  const updated = await context.call(
    "updatePatientClinicalSession",

    updateInput(created.sessionId, {
      sessionDate: "2026-12-08",
    })
  );

  assert.equal(updated.success, true);

  assert.equal(
    context.mock.get(path).sessionDate,
    "2026-12-08"
  );

  const deleted = await context.call(
    "deletePatientClinicalSession",
    deleteInput(created.sessionId)
  );

  assert.equal(deleted.success, true);

  assert.equal(
    context.mock.get(path).deleted,
    true
  );
});

// ==================================================
// SEGURIDAD
// ==================================================

test("Rechaza peticiones sin autenticacion", async () => {

  const context = setup();

  await assert.rejects(
    () => context.call(
      "createPatientClinicalSession",
      sessionInput(),
      false
    ),
    { code: "unauthenticated" }
  );

  assertNoWrites(context);
});

test("Rechaza cuentas deshabilitadas", async () => {

  const context = setup({
    disabled: true,
  });

  await assert.rejects(
    () => createSession(context),
    DENIED
  );

  assertNoWrites(context);
});

test("Developer puede vincular pacientes de prueba", async () => {

  const context = setup({
    uid: DEVELOPER_UID,
    client: { isTest: true },
  });

  const result = await createSession(context);

  assert.equal(result.success, true);

  assert.equal(
    context.mock.get(
      sessionPath(result.sessionId)
    ).professionalId,
    DEVELOPER_UID
  );
});

test("Developer no puede vincular pacientes reales", async () => {

  const context = setup({
    uid: DEVELOPER_UID,
    client: { isTest: false },
  });

  await assert.rejects(
    () => createSession(context),
    DENIED
  );

  assertNoWrites(context);
});

test("Rechaza usuarios con rol paciente", async () => {

  const context = setup({
    user: {
      roles: ["patient"],
    },
  });

  await assert.rejects(
    () => createSession(context),
    DENIED
  );

  assertNoWrites(context);
});

test("Rechaza usuarios de otro centro", async () => {

  const context = setup({
    user: {
      centerId: "another-center",
    },
  });

  await assert.rejects(
    () => createSession(context),
    DENIED
  );

  assertNoWrites(context);
});

test("Rechaza pacientes en la papelera", async () => {

  const context = setup({
    client: { deleted: true },
  });

  await assert.rejects(
    () => createSession(context),
    PRECONDITION
  );

  assertNoWrites(context);
});

// ==================================================
// CONSULTAS DE SESIONES CLINICAS VINCULADAS
// ==================================================

function queryClinicalSessions(context, overrides = {}, authenticated = true) {

  return context.call(
    "getPatientClinicalSessions",
    {
      clientId: CLIENT_ID,
      episodeId: EPISODE_ID,
      ...overrides,
    },
    authenticated
  );
}

function seedClinicalSession(context, id, overrides = {}) {

  context.mock.put(
    sessionPath(id),
    {
      sessionDate: SESSION_DATE,
      painLevel: 4,
      symptoms: "Sintomas ficticios",
      treatment: "Tratamiento ficticio",
      exercises: "Ejercicios ficticios",
      evolution: "Evolucion ficticia",
      professionalId: OWNER_UID,
      createdBy: OWNER_UID,
      updatedBy: OWNER_UID,
      appointmentId: null,
      deleted: false,
      ...overrides,
    }
  );
}

test("Consulta devuelve la cita vinculada", async () => {

  const context = setup();

  const created = await createSession(context);

  const result = await queryClinicalSessions(context);

  assert.equal(result.success, true);
  assert.equal(result.clientId, CLIENT_ID);
  assert.equal(result.episodeId, EPISODE_ID);
  assert.equal(result.sessions.length, 1);

  const session = result.sessions[0];

  assert.equal(session.sessionId, created.sessionId);
  assert.equal(session.appointmentId, APPOINTMENT_ID);
  assert.equal(session.sessionDate, SESSION_DATE);
  assert.equal(session.clientId, CLIENT_ID);
  assert.equal(session.episodeId, EPISODE_ID);
});

test("Consulta devuelve null en sesiones independientes", async () => {

  const context = setup();

  const created = await createSession(context, {
    appointmentId: null,
  });

  const result = await queryClinicalSessions(context);

  assert.equal(result.sessions.length, 1);
  assert.equal(result.sessions[0].sessionId, created.sessionId);
  assert.equal(result.sessions[0].appointmentId, null);
});

test("Consulta mantiene compatibilidad con sesiones antiguas", async () => {

  const context = setup();

  seedClinicalSession(context, "legacy-session");

  const path = sessionPath("legacy-session");

  const {
    appointmentId,
    deleted,
    ...legacy
  } = context.mock.get(path);

  context.mock.put(path, legacy);

  const result = await queryClinicalSessions(context);

  assert.equal(result.sessions.length, 1);
  assert.equal(result.sessions[0].appointmentId, null);
});

test("Consulta oculta sesiones eliminadas", async () => {

  const context = setup();

  const created = await createSession(context);

  await context.call(
    "deletePatientClinicalSession",
    deleteInput(created.sessionId)
  );

  const result = await queryClinicalSessions(context);

  assert.equal(result.sessions.length, 0);

  assert.equal(
    context.mock.get(sessionPath(created.sessionId)).deleted,
    true
  );

  assert.equal(
    context.mock.get(APPOINTMENT_PATH).clinicalSessionId,
    null
  );
});

for (const invalidId of [
  "",
  " ",
  "../appointment",
  "appointments/test",
  "__reserved__",
  123,
  {},
  "a".repeat(129),
]) {

  test(
    `Consulta rechaza vinculacion corrupta: ${JSON.stringify(invalidId)}`,
    async () => {

      const context = setup();

      seedClinicalSession(context, "invalid-session", {
        appointmentId: invalidId,
      });

      await assert.rejects(
        () => queryClinicalSessions(context),
        PRECONDITION
      );

      assertNoWrites(context);
    }
  );
}

test("Consulta permite acceder a episodios cerrados", async () => {

  const context = setup({
    episode: { status: "closed" },
  });

  seedClinicalSession(context, "closed-episode-session");

  const result = await queryClinicalSessions(context);

  assert.equal(result.success, true);
  assert.equal(result.sessions.length, 1);
});

test("Consulta rechaza episodios inexistentes", async () => {

  const context = setup();

  await assert.rejects(
    () => queryClinicalSessions(context, {
      episodeId: "missing-episode",
    }),
    NOT_FOUND
  );

  assertNoWrites(context);
});

test("Consulta rechaza usuarios sin autenticacion", async () => {

  const context = setup();

  await assert.rejects(
    () => queryClinicalSessions(context, {}, false),
    { code: "unauthenticated" }
  );

  assertNoWrites(context);
});

test("Consulta rechaza cuentas deshabilitadas", async () => {

  const context = setup({
    disabled: true,
  });

  await assert.rejects(
    () => queryClinicalSessions(context),
    DENIED
  );

  assertNoWrites(context);
});

test("Consulta permite developer con paciente de prueba", async () => {

  const context = setup({
    uid: DEVELOPER_UID,
    client: { isTest: true },
  });

  seedClinicalSession(context, "test-session");

  const result = await queryClinicalSessions(context);

  assert.equal(result.success, true);
  assert.equal(result.sessions.length, 1);
});

test("Consulta bloquea developer con paciente real", async () => {

  const context = setup({
    uid: DEVELOPER_UID,
    client: { isTest: false },
  });

  await assert.rejects(
    () => queryClinicalSessions(context),
    DENIED
  );

  assertNoWrites(context);
});

test("Consulta bloquea pacientes en papelera", async () => {

  const context = setup({
    client: { deleted: true },
  });

  await assert.rejects(
    () => queryClinicalSessions(context),
    PRECONDITION
  );

  assertNoWrites(context);
});

test("Consulta bloquea usuarios de otro centro", async () => {

  const context = setup({
    user: {
      centerId: "another-center",
    },
  });

  await assert.rejects(
    () => queryClinicalSessions(context),
    DENIED
  );

  assertNoWrites(context);
});

test("Consulta bloquea usuarios con rol paciente", async () => {

  const context = setup({
    user: {
      roles: ["patient"],
    },
  });

  await assert.rejects(
    () => queryClinicalSessions(context),
    DENIED
  );

  assertNoWrites(context);
});

test("Consulta rechaza parametros adicionales", async () => {

  const context = setup();

  await assert.rejects(
    () => queryClinicalSessions(context, {
      appointmentId: APPOINTMENT_ID,
    }),
    INVALID
  );

  assertNoWrites(context);
});

test("Consulta devuelve una lista vacia sin sesiones", async () => {

  const context = setup();

  const result = await queryClinicalSessions(context);

  assert.equal(result.success, true);
  assert.deepEqual(result.sessions, []);

  assertNoWrites(context);
});

test("Consulta ordena sesiones por fecha descendente", async () => {

  const context = setup();

  seedClinicalSession(context, "session-a", {
    sessionDate: "2026-12-01",
  });

  seedClinicalSession(context, "session-b", {
    sessionDate: "2026-12-03",
  });

  seedClinicalSession(context, "session-c", {
    sessionDate: "2026-12-02",
  });

  const result = await queryClinicalSessions(context);

  assert.deepEqual(
    result.sessions.map((session) => session.sessionId),
    ["session-b", "session-c", "session-a"]
  );
});

test("Consulta limita el resultado a 100 sesiones activas", async () => {

  const context = setup();

  for (let index = 0; index < 130; index += 1) {

    const id = `session-${String(index).padStart(4, "0")}`;

    seedClinicalSession(context, id);
  }

  const result = await queryClinicalSessions(context);

  assert.equal(result.sessions.length, 100);

  const ids = result.sessions.map(
    (session) => session.sessionId
  );

  assert.equal(new Set(ids).size, 100);

  assert.equal(ids[0], "session-0129");
  assert.equal(ids.at(-1), "session-0030");
});

test("Consulta recupera sesiones activas tras bloques eliminados", async () => {

  const context = setup();

  for (let index = 0; index < 230; index += 1) {

    const id = `session-${String(index).padStart(4, "0")}`;

    seedClinicalSession(context, id, {
      deleted: index >= 100,
    });
  }

  const result = await queryClinicalSessions(context);

  assert.equal(result.sessions.length, 100);

  const ids = result.sessions.map(
    (session) => session.sessionId
  );

  assert.equal(new Set(ids).size, 100);

  assert.equal(ids[0], "session-0099");
  assert.equal(ids.at(-1), "session-0000");

  for (const id of ids) {
    assert.equal(
      context.mock.get(sessionPath(id)).deleted,
      false
    );
  }
});

test("Consulta pagina fechas identicas sin omitir sesiones", async () => {

  const context = setup();

  const expected = [];

  for (let index = 0; index < 180; index += 1) {

    const id = `session-${String(index).padStart(4, "0")}`;

    const deleted = index % 2 === 0;

    seedClinicalSession(context, id, {
      deleted,
      sessionDate: SESSION_DATE,
    });

    if (!deleted) {
      expected.push(id);
    }
  }

  const result = await queryClinicalSessions(context);

  const ids = result.sessions.map(
    (session) => session.sessionId
  );

  assert.equal(ids.length, 90);
  assert.equal(new Set(ids).size, 90);

  assert.deepEqual(
    ids,
    expected.sort().reverse()
  );
});

test("Consulta no devuelve campos privados desconocidos", async () => {

  const context = setup();

  seedClinicalSession(context, "private-session", {
    internalSecret: "dato-interno-ficticio",
    deletedBy: "internal-user",
  });

  const result = await queryClinicalSessions(context);

  const session = result.sessions[0];

  assert.equal(
    Object.hasOwn(session, "internalSecret"),
    false
  );

  assert.equal(
    Object.hasOwn(session, "deletedBy"),
    false
  );
});

test("Consulta clinica no realiza escrituras", async () => {

  const context = setup();

  seedClinicalSession(context, "read-only-session");

  const before = {
    ...context.mock.get(
      sessionPath("read-only-session")
    ),
  };

  const result = await queryClinicalSessions(context);

  assert.equal(result.success, true);

  assert.deepEqual(
    context.mock.get(sessionPath("read-only-session")),
    before
  );

  assertNoWrites(context);
});


// ==================================================
// IDEMPOTENCIA DE CREACION CLINICA
// ==================================================

const CLINICAL_REQUEST_ID =
  "clinical-request-test-001";

function idempotentInput(overrides = {}) {
  return {
    requestId: CLINICAL_REQUEST_ID,
    ...overrides,
  };
}

function getClinicalOperationPath(uid = OWNER_UID) {

  const { createHash } = require("node:crypto");

  const operationId = createHash("sha256")
    .update(
      JSON.stringify([
        uid,
        CLINICAL_REQUEST_ID,
      ])
    )
    .digest("hex");

  return `${CENTER_PATH}/clinicalSessionOperations/${operationId}`;
}

function assertLastTransactionReadOnly(context) {

  assert.equal(
    context.mock.transactions.at(-1).writes.length,
    0
  );
}

// ==================================================
// CREACION INICIAL
// ==================================================

test("Idempotencia: registra operacion atomica", async () => {

  const context = setup();

  const result = await createSession(
    context,
    idempotentInput()
  );

  assert.equal(result.success, true);
  assert.equal(result.alreadyCreated, false);

  const operation = context.mock.get(
    getClinicalOperationPath()
  );

  assert.ok(operation);

  assert.equal(
    operation.type,
    "clinical_session_create"
  );

  assert.equal(
    operation.requestId,
    CLINICAL_REQUEST_ID
  );

  assert.equal(operation.clientId, CLIENT_ID);
  assert.equal(operation.episodeId, EPISODE_ID);
  assert.equal(operation.appointmentId, APPOINTMENT_ID);
  assert.equal(operation.sessionId, result.sessionId);
  assert.equal(operation.createdBy, OWNER_UID);

  assert.match(
    operation.fingerprint,
    /^[a-f0-9]{64}$/
  );

  assert.ok(operation.createdAt);

  assert.equal(
    context.mock.transactions[0].writes.length,
    7
  );

  for (const field of [
    "symptoms",
    "treatment",
    "exercises",
    "evolution",
    "painLevel",
  ]) {
    assert.equal(
      Object.hasOwn(operation, field),
      false
    );
  }
});

// ==================================================
// RECUPERACION SIN DUPLICADOS
// ==================================================

test("Idempotencia: recupera sesion original", async () => {

  const context = setup();

  const first = await createSession(
    context,
    idempotentInput()
  );

  const second = await createSession(
    context,
    idempotentInput()
  );

  assert.equal(second.success, true);
  assert.equal(second.alreadyCreated, true);

  assert.equal(
    second.sessionId,
    first.sessionId
  );

  assertLastTransactionReadOnly(context);
});

test("Idempotencia: multiples reintentos sin escrituras", async () => {

  const context = setup();

  const first = await createSession(
    context,
    idempotentInput()
  );

  for (let index = 0; index < 5; index++) {

    const result = await createSession(
      context,
      idempotentInput()
    );

    assert.equal(result.alreadyCreated, true);

    assert.equal(
      result.sessionId,
      first.sessionId
    );

    assertLastTransactionReadOnly(context);
  }

  const totalWrites =
    context.mock.transactions.reduce(
      (total, transaction) =>
        total + transaction.writes.length,
      0
    );

  assert.equal(totalWrites, 7);

  const lock = context.mock.get(
    'centers/montse-main/scheduleLocks/availability'
  );

  const synchronization = context.mock.get(
    'centers/montse-main/synchronization/availability'
  );

  assert.ok(lock);
  assert.ok(synchronization);

  assert.equal(lock.revision, 1);

  assert.equal(
    synchronization.revision,
    lock.revision
  );

  assert.deepEqual(
    Object.keys(synchronization).sort(),
    ['revision', 'updatedAt']
  );
});

test("Idempotencia: conserva cita y sesion originales", async () => {

  const context = setup();

  const first = await createSession(
    context,
    idempotentInput()
  );

  const appointmentBefore =
    context.mock.get(APPOINTMENT_PATH);

  const sessionBefore =
    context.mock.get(sessionPath(first.sessionId));

  await createSession(
    context,
    idempotentInput()
  );

  assert.deepEqual(
    context.mock.get(APPOINTMENT_PATH),
    appointmentBefore
  );

  assert.deepEqual(
    context.mock.get(sessionPath(first.sessionId)),
    sessionBefore
  );

  assertLastTransactionReadOnly(context);
});

// ==================================================
// REUTILIZACION INCORRECTA
// ==================================================

for (const overrides of [
  { painLevel: 7 },
  { symptoms: "Otros sintomas" },
  { treatment: "Otro tratamiento" },
  { exercises: "Otros ejercicios" },
  { evolution: "Otra evolucion" },
  { sessionDate: "2026-12-08" },
  { appointmentId: null },
]) {

  test(
    `Idempotencia: rechaza peticion modificada ${JSON.stringify(overrides)}`,
    async () => {

      const context = setup();

      await createSession(
        context,
        idempotentInput()
      );

      await assert.rejects(
        () => createSession(
          context,
          idempotentInput(overrides)
        ),
        PRECONDITION
      );

      assertLastTransactionReadOnly(context);
    }
  );
}

test("Idempotencia: otro requestId no duplica cita", async () => {

  const context = setup();

  const first = await createSession(
    context,
    idempotentInput()
  );

  await assert.rejects(
    () => createSession(context, {
      requestId: "another-clinical-request",
    }),
    PRECONDITION
  );

  assert.equal(
    context.mock.get(APPOINTMENT_PATH)
      .clinicalSessionId,
    first.sessionId
  );

  assertLastTransactionReadOnly(context);
});

// ==================================================
// IDENTIFICADORES INVALIDOS
// ==================================================

for (const requestId of [
  null,
  "",
  " ",
  "../request",
  "operations/request",
  "__reserved__",
  123,
  {},
  [],
  "a".repeat(129),
]) {

  test(
    `Idempotencia: requestId invalido ${JSON.stringify(requestId)}`,
    async () => {

      const context = setup();

      await assert.rejects(
        () => createSession(context, {
          requestId,
        }),
        INVALID
      );

      assertNoWrites(context);
    }
  );
}

// ==================================================
// ESTADO DEL EPISODIO
// ==================================================

test("Idempotencia: recupera operacion tras cerrar episodio", async () => {

  const context = setup();

  const first = await createSession(
    context,
    idempotentInput()
  );

  context.mock.put(EPISODE_PATH, {
    ...context.mock.get(EPISODE_PATH),
    status: "closed",
  });

  const result = await createSession(
    context,
    idempotentInput()
  );

  assert.equal(result.alreadyCreated, true);

  assert.equal(
    result.sessionId,
    first.sessionId
  );

  assertLastTransactionReadOnly(context);
});

test("Idempotencia: no crea sesiones en episodio cerrado", async () => {

  const context = setup({
    episode: { status: "closed" },
  });

  await assert.rejects(
    () => createSession(
      context,
      idempotentInput()
    ),
    PRECONDITION
  );

  assertNoWrites(context);
});

// ==================================================
// SESIONES ELIMINADAS
// ==================================================

test("Idempotencia: no recupera sesion eliminada", async () => {

  const context = setup();

  const first = await createSession(
    context,
    idempotentInput()
  );

  await context.call(
    "deletePatientClinicalSession",
    deleteInput(first.sessionId)
  );

  await assert.rejects(
    () => createSession(
      context,
      idempotentInput()
    ),
    PRECONDITION
  );

  assertLastTransactionReadOnly(context);
});

test("Idempotencia: permite nueva operacion tras eliminar sesion", async () => {

  const context = setup();

  const first = await createSession(
    context,
    idempotentInput()
  );

  await context.call(
    "deletePatientClinicalSession",
    deleteInput(first.sessionId)
  );

  const second = await createSession(context, {
    requestId: "new-clinical-operation",
  });

  assert.equal(second.alreadyCreated, false);

  assert.notEqual(
    second.sessionId,
    first.sessionId
  );
});

test("Idempotencia: rechaza sesion original inexistente", async () => {

  const context = setup();

  const first = await createSession(
    context,
    idempotentInput()
  );

  context.mock.remove(
    sessionPath(first.sessionId)
  );

  await assert.rejects(
    () => createSession(
      context,
      idempotentInput()
    ),
    PRECONDITION
  );

  assertLastTransactionReadOnly(context);
});

// ==================================================
// INTEGRIDAD DE VINCULACIONES
// ==================================================

for (const overrides of [
  { clinicalEpisodeId: null },
  { clinicalSessionId: null },
  { clinicalSessionId: "another-session" },
  { clientId: "another-patient" },
  { deleted: true },
  { status: "cancelled" },
  { dateISO: "2026-12-08" },
]) {

  test(
    `Idempotencia: rechaza cita inconsistente ${JSON.stringify(overrides)}`,
    async () => {

      const context = setup();

      await createSession(
        context,
        idempotentInput()
      );

      context.mock.put(APPOINTMENT_PATH, {
        ...context.mock.get(APPOINTMENT_PATH),
        ...overrides,
      });

      await assert.rejects(
        () => createSession(
          context,
          idempotentInput()
        ),
        PRECONDITION
      );

      assertLastTransactionReadOnly(context);
    }
  );
}

// ==================================================
// INTEGRIDAD DE OPERACIONES
// ==================================================

for (const overrides of [
  { type: "another-operation" },
  { createdBy: "another-user" },
  { requestId: "another-request" },
  { clientId: "another-patient" },
  { episodeId: "another-episode" },
  { appointmentId: "another-appointment" },
  { fingerprint: "invalid-fingerprint" },
  { sessionId: "../session" },
  { sessionId: null },
]) {

  test(
    `Idempotencia: rechaza operacion corrupta ${JSON.stringify(overrides)}`,
    async () => {

      const context = setup();

      await createSession(
        context,
        idempotentInput()
      );

      const operationPath =
        getClinicalOperationPath();

      context.mock.put(operationPath, {
        ...context.mock.get(operationPath),
        ...overrides,
      });

      await assert.rejects(
        () => createSession(
          context,
          idempotentInput()
        ),
        PRECONDITION
      );

      assertLastTransactionReadOnly(context);
    }
  );
}

// ==================================================
// PERMISOS ACTUALES
// ==================================================

test("Idempotencia: no recupera paciente eliminado", async () => {

  const context = setup();

  await createSession(
    context,
    idempotentInput()
  );

  context.mock.put(CLIENT_PATH, {
    ...context.mock.get(CLIENT_PATH),
    deleted: true,
  });

  await assert.rejects(
    () => createSession(
      context,
      idempotentInput()
    ),
    PRECONDITION
  );
});

test("Idempotencia: developer no recupera paciente convertido en real", async () => {

  const context = setup({
    uid: DEVELOPER_UID,
  });

  await createSession(
    context,
    idempotentInput()
  );

  context.mock.put(CLIENT_PATH, {
    ...context.mock.get(CLIENT_PATH),
    isTest: false,
  });

  await assert.rejects(
    () => createSession(
      context,
      idempotentInput()
    ),
    DENIED
  );
});

test("Idempotencia: requiere autenticacion", async () => {

  const context = setup();

  await createSession(
    context,
    idempotentInput()
  );

  await assert.rejects(
    () => context.call(
      "createPatientClinicalSession",
      sessionInput(idempotentInput()),
      false
    ),
    { code: "unauthenticated" }
  );
});

// ==================================================
// SESIONES INDEPENDIENTES
// ==================================================

test("Idempotencia: recupera sesion independiente", async () => {

  const context = setup();

  const input = idempotentInput({
    appointmentId: null,
  });

  const first = await createSession(
    context,
    input
  );

  const second = await createSession(
    context,
    input
  );

  assert.equal(first.alreadyCreated, false);
  assert.equal(second.alreadyCreated, true);

  assert.equal(
    second.sessionId,
    first.sessionId
  );

  assert.equal(
    context.mock.get(sessionPath(first.sessionId))
      .appointmentId,
    null
  );

  assert.equal(
    context.mock.transactions[0].writes.length,
    4
  );

  assertLastTransactionReadOnly(context);
});

test("Idempotencia: conserva compatibilidad sin requestId", async () => {

  const context = setup();

  const first = await createSession(context, {
    appointmentId: null,
  });

  const second = await createSession(context, {
    appointmentId: null,
  });

  assert.notEqual(
    first.sessionId,
    second.sessionId
  );

  assert.equal(first.alreadyCreated, false);
  assert.equal(second.alreadyCreated, false);

  assert.equal(
    context.mock.transactions[0].writes.length,
    3
  );

  assert.equal(
    context.mock.transactions[1].writes.length,
    3
  );
});



// ==================================================
// CONSULTA DIRECTA DE SESION CLINICA VINCULADA
// ==================================================

function directClinicalSessionInput(sessionId, overrides = {}) {
  return {
    clientId: CLIENT_ID,
    appointmentId: APPOINTMENT_ID,
    episodeId: EPISODE_ID,
    sessionId,
    ...overrides,
  };
}

async function setupDirectClinicalSession(options = {}) {

  const context = setup(options);

  const created = await createSession(context);

  const sessionId = created.sessionId;

  assert.equal(typeof sessionId, "string");

  return {
    ...context,
    sessionId,
    directSessionPath:
      `${EPISODE_PATH}/sessions/${sessionId}`,
  };
}

async function readDirectClinicalSession(
  context,
  overrides = {},
  authenticated = true
) {
  return context.call(
    "getPatientAppointmentClinicalSession",
    directClinicalSessionInput(
      context.sessionId,
      overrides
    ),
    authenticated
  );
}

function assertDirectClinicalReadOnly(context) {

  const transaction =
    context.mock.transactions.at(-1);

  assert.ok(transaction);

  assert.equal(transaction.writes.length, 0);
}

test("Consulta directa: devuelve la sesion vinculada", async () => {

  const context = await setupDirectClinicalSession();

  const result = await readDirectClinicalSession(context);

  assert.equal(result.success, true);
  assert.equal(result.clientId, CLIENT_ID);
  assert.equal(result.appointmentId, APPOINTMENT_ID);
  assert.equal(result.episodeId, EPISODE_ID);
  assert.equal(result.sessionId, context.sessionId);

  assert.equal(result.session.sessionId, context.sessionId);
  assert.equal(result.session.clientId, CLIENT_ID);
  assert.equal(result.session.episodeId, EPISODE_ID);
  assert.equal(result.session.appointmentId, APPOINTMENT_ID);

  assert.equal(result.session.sessionDate, SESSION_DATE);
  assert.equal(result.session.painLevel, 4);

  assert.equal(
    result.session.treatment,
    "Tratamiento de prueba"
  );

  assertDirectClinicalReadOnly(context);
});

test("Consulta directa: episodio abierto", async () => {

  const context = await setupDirectClinicalSession();

  const result = await readDirectClinicalSession(context);

  assert.equal(result.episode.status, "open");

  assertDirectClinicalReadOnly(context);
});

test("Consulta directa: episodio cerrado", async () => {

  const context = await setupDirectClinicalSession();

  context.mock.put(EPISODE_PATH, {
    ...context.mock.get(EPISODE_PATH),
    status: "closed",
  });

  const result = await readDirectClinicalSession(context);

  assert.equal(result.episode.status, "closed");

  assertDirectClinicalReadOnly(context);
});

test("Consulta directa: cita en curso", async () => {

  const context = await setupDirectClinicalSession({
    appointment: {
      status: "in_progress",
    },
  });

  const result = await readDirectClinicalSession(context);

  assert.equal(result.success, true);

  assertDirectClinicalReadOnly(context);
});

test("Consulta directa: cita finalizada", async () => {

  const context = await setupDirectClinicalSession();

  const result = await readDirectClinicalSession(context);

  assert.equal(result.success, true);

  assertDirectClinicalReadOnly(context);
});

test("Consulta directa: no modifica los documentos", async () => {

  const context = await setupDirectClinicalSession();

  const appointmentBefore = structuredClone(
    context.mock.get(APPOINTMENT_PATH)
  );

  const sessionBefore = structuredClone(
    context.mock.get(context.directSessionPath)
  );

  const episodeBefore = structuredClone(
    context.mock.get(EPISODE_PATH)
  );

  await readDirectClinicalSession(context);

  assert.deepEqual(
    structuredClone(context.mock.get(APPOINTMENT_PATH)),
    appointmentBefore
  );

  assert.deepEqual(
    structuredClone(context.mock.get(context.directSessionPath)),
    sessionBefore
  );

  assert.deepEqual(
    structuredClone(context.mock.get(EPISODE_PATH)),
    episodeBefore
  );

  assertDirectClinicalReadOnly(context);
});

test("Consulta directa: rechaza usuario no autenticado", async () => {

  const context = await setupDirectClinicalSession();

  await assert.rejects(
    () => readDirectClinicalSession(context, {}, false),
    { code: "unauthenticated" }
  );
});

test("Consulta directa: rechaza cuenta deshabilitada", async () => {

  const context = await setupDirectClinicalSession();

  const callables = loadCallables(context.mock, {
    disabled: true,
  });

  await assert.rejects(
    () => callables.getPatientAppointmentClinicalSession({
      auth: { uid: context.mock.uid },
      data: directClinicalSessionInput(context.sessionId),
    }),
    DENIED
  );
});

test("Consulta directa: desarrollador con paciente de prueba", async () => {

  const context = await setupDirectClinicalSession({
    uid: DEVELOPER_UID,
    client: { isTest: true },
  });

  const result = await readDirectClinicalSession(context);

  assert.equal(result.success, true);

  assertDirectClinicalReadOnly(context);
});

test("Consulta directa: desarrollador no accede a paciente real", async () => {

  const context = await setupDirectClinicalSession({
    uid: DEVELOPER_UID,
    client: { isTest: true },
  });

  context.mock.put(CLIENT_PATH, {
    ...context.mock.get(CLIENT_PATH),
    isTest: false,
  });

  await assert.rejects(
    () => readDirectClinicalSession(context),
    DENIED
  );
});

test("Consulta directa: rechaza paciente eliminado", async () => {

  const context = await setupDirectClinicalSession();

  context.mock.put(CLIENT_PATH, {
    ...context.mock.get(CLIENT_PATH),
    deleted: true,
  });

  await assert.rejects(
    () => readDirectClinicalSession(context),
    PRECONDITION
  );
});

test("Consulta directa: rechaza paciente inexistente", async () => {

  const context = await setupDirectClinicalSession();

  context.mock.remove(CLIENT_PATH);

  await assert.rejects(
    () => readDirectClinicalSession(context),
    NOT_FOUND
  );
});

test("Consulta directa: rechaza cita inexistente", async () => {

  const context = await setupDirectClinicalSession();

  context.mock.remove(APPOINTMENT_PATH);

  await assert.rejects(
    () => readDirectClinicalSession(context),
    NOT_FOUND
  );
});

test("Consulta directa: rechaza cita de otro paciente", async () => {

  const context = await setupDirectClinicalSession();

  context.mock.put(APPOINTMENT_PATH, {
    ...context.mock.get(APPOINTMENT_PATH),
    clientId: "another-patient",
  });

  await assert.rejects(
    () => readDirectClinicalSession(context),
    DENIED
  );
});

const directInvalidAppointmentCases = [
  ["cita eliminada", { deleted: true }],
  ["eliminacion incorrecta", { deleted: null }],
  ["cita pendiente", { status: "pending" }],
  ["cita confirmada", { status: "confirmed" }],
  ["cita cancelada", { status: "cancelled" }],
  ["paciente no presentado", { status: "no_show" }],
  ["estado incorrecto", { status: "invalid" }],
  ["episodio diferente", { clinicalEpisodeId: "other-episode" }],
  ["sesion diferente", { clinicalSessionId: "other-session" }],
  ["episodio ausente", { clinicalEpisodeId: null }],
  ["sesion ausente", { clinicalSessionId: null }],
];

for (const [label, changes] of directInvalidAppointmentCases) {

  test(`Consulta directa: rechaza ${label}`, async () => {

    const context = await setupDirectClinicalSession();

    context.mock.put(APPOINTMENT_PATH, {
      ...context.mock.get(APPOINTMENT_PATH),
      ...changes,
    });

    await assert.rejects(
      () => readDirectClinicalSession(context),
      PRECONDITION
    );
  });
}

test("Consulta directa: rechaza episodio inexistente", async () => {

  const context = await setupDirectClinicalSession();

  context.mock.remove(EPISODE_PATH);

  await assert.rejects(
    () => readDirectClinicalSession(context),
    NOT_FOUND
  );
});

test("Consulta directa: rechaza estado de episodio incorrecto", async () => {

  const context = await setupDirectClinicalSession();

  context.mock.put(EPISODE_PATH, {
    ...context.mock.get(EPISODE_PATH),
    status: "invalid",
  });

  await assert.rejects(
    () => readDirectClinicalSession(context),
    PRECONDITION
  );
});

test("Consulta directa: rechaza sesion inexistente", async () => {

  const context = await setupDirectClinicalSession();

  context.mock.remove(context.directSessionPath);

  await assert.rejects(
    () => readDirectClinicalSession(context),
    NOT_FOUND
  );
});

const directInvalidSessionCases = [
  ["sesion eliminada", { deleted: true }],
  ["eliminacion de sesion incorrecta", { deleted: null }],
  ["sesion sin cita", { appointmentId: null }],
  ["sesion vinculada a otra cita", { appointmentId: "other-appointment" }],
  ["fecha diferente", { sessionDate: "2026-12-08" }],
  ["EVA negativo", { painLevel: -1 }],
  ["EVA superior a diez", { painLevel: 11 }],
  ["EVA decimal", { painLevel: 4.5 }],
  ["EVA texto", { painLevel: "4" }],
  ["EVA nulo", { painLevel: null }],
];

for (const [label, changes] of directInvalidSessionCases) {

  test(`Consulta directa: rechaza ${label}`, async () => {

    const context = await setupDirectClinicalSession();

    context.mock.put(context.directSessionPath, {
      ...context.mock.get(context.directSessionPath),
      ...changes,
    });

    await assert.rejects(
      () => readDirectClinicalSession(context),
      PRECONDITION
    );
  });
}

for (const date of [
  "2026-02-30",
  "2026-13-01",
  "0000-01-01",
  "07/12/2026",
  "",
]) {

  test(`Consulta directa: rechaza fecha invalida ${date}`, async () => {

    const context = await setupDirectClinicalSession();

    context.mock.put(APPOINTMENT_PATH, {
      ...context.mock.get(APPOINTMENT_PATH),
      dateISO: date,
    });

    context.mock.put(context.directSessionPath, {
      ...context.mock.get(context.directSessionPath),
      sessionDate: date,
    });

    await assert.rejects(
      () => readDirectClinicalSession(context),
      PRECONDITION
    );
  });
}

for (const painLevel of [0, 10]) {

  test(`Consulta directa: permite EVA ${painLevel}`, async () => {

    const context = await setupDirectClinicalSession();

    context.mock.put(context.directSessionPath, {
      ...context.mock.get(context.directSessionPath),
      painLevel,
    });

    const result = await readDirectClinicalSession(context);

    assert.equal(result.session.painLevel, painLevel);

    assertDirectClinicalReadOnly(context);
  });
}

for (const field of [
  "clientId",
  "appointmentId",
  "episodeId",
  "sessionId",
]) {

  for (const [label, value] of [
    ["vacio", ""],
    ["espacios", " "],
    ["ruta", "../document"],
    ["barra", "a/b"],
    ["reservado", "__reserved__"],
    ["numero", 123],
    ["nulo", null],
    ["objeto", {}],
    ["demasiado largo", "a".repeat(129)],
  ]) {

    test(`Consulta directa: rechaza ${field} ${label}`, async () => {

      const context = setup();

      await context.call(
        "getPatientAppointmentClinicalSession",
        directClinicalSessionInput("session-test", {
          [field]: value,
        })
      ).then(
        () => assert.fail("La consulta deberia rechazarse"),
        (error) => assert.equal(error.code, INVALID.code)
      );
    });
  }

  test(`Consulta directa: rechaza ${field} ausente`, async () => {

    const context = setup();

    const input = directClinicalSessionInput("session-test");

    delete input[field];

    await assert.rejects(
      () => context.call(
        "getPatientAppointmentClinicalSession",
        input
      ),
      INVALID
    );
  });
}

test("Consulta directa: rechaza campos adicionales", async () => {

  const context = setup();

  await assert.rejects(
    () => context.call(
      "getPatientAppointmentClinicalSession",
      directClinicalSessionInput("session-test", {
        unexpectedField: true,
      })
    ),
    INVALID
  );
});

for (const [label, input] of [
  ["nulo", null],
  ["array", []],
  ["texto", "invalid"],
  ["objeto vacio", {}],
]) {

  test(`Consulta directa: rechaza payload ${label}`, async () => {

    const context = setup();

    await assert.rejects(
      () => context.call(
        "getPatientAppointmentClinicalSession",
        input
      ),
      INVALID
    );
  });
}

test("Consulta directa: admite sesion antigua sin deleted", async () => {

  const context = await setupDirectClinicalSession();

  const data = {
    ...context.mock.get(context.directSessionPath),
  };

  delete data.deleted;

  context.mock.put(context.directSessionPath, data);

  const result = await readDirectClinicalSession(context);

  assert.equal(result.success, true);

  assertDirectClinicalReadOnly(context);
});

test("Consulta directa: no expone campos internos", async () => {

  const context = await setupDirectClinicalSession();

  context.mock.put(context.directSessionPath, {
    ...context.mock.get(context.directSessionPath),
    privateInternalField: "not-for-response",
  });

  context.mock.put(EPISODE_PATH, {
    ...context.mock.get(EPISODE_PATH),
    privateInternalField: "not-for-response",
  });

  const result = await readDirectClinicalSession(context);

  assert.equal(
    Object.hasOwn(result.session, "privateInternalField"),
    false
  );

  assert.equal(
    Object.hasOwn(result.episode, "privateInternalField"),
    false
  );

  assert.equal(
    Object.hasOwn(result.session, "deleted"),
    false
  );

  assertDirectClinicalReadOnly(context);
});

test("Consulta directa: recupera sesion fuera de las ultimas cien", async () => {

  const context = await setupDirectClinicalSession();

  for (let index = 0; index < 150; index++) {

    context.mock.put(
      `${EPISODE_PATH}/sessions/newer-session-${index}`,
      {
        sessionDate: "2026-12-08",
        painLevel: 5,
        appointmentId: null,
        deleted: false,
      }
    );
  }

  const result = await readDirectClinicalSession(context);

  assert.equal(result.sessionId, context.sessionId);
  assert.equal(result.session.sessionDate, SESSION_DATE);

  assertDirectClinicalReadOnly(context);
});
