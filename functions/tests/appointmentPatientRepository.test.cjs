const test = require("node:test");
const assert = require("node:assert/strict");

const {
  getPatientAppointments,
  PATIENT_APPOINTMENT_SCAN_BATCH_SIZE,
  MAX_PATIENT_APPOINTMENT_SCAN_DOCUMENTS,
} = require(
  "../lib/appointments/appointmentPatientRepository.js"
);

const {
  createFirestoreMock,
  createFullAppointment,
  BASE_INPUT,
  CENTER_PATH,
  OWNER_UID,
  DEVELOPER_UID,
} = require(
  "./helpers/appointmentFirestoreMock.cjs"
);

// ==================================================
// CONFIGURACION
// ==================================================

const NOW = new Date("2026-12-07T11:00:00Z");

const CLIENT_ID = BASE_INPUT.clientId;

const DENIED = {
  code: "permission-denied",
};

const INVALID = {
  code: "invalid-argument",
};

function appointment(overrides = {}) {
  return createFullAppointment({
    dateISO: "2026-12-08",
    startTime: "09:00",
    endTime: "10:00",
    status: "confirmed",
    ...overrides,
  });
}

function setup(appointments = {}, options = {}) {
  return createFirestoreMock({
    ...options,
    collections: {
      ...options.collections,
      appointments,
    },
  });
}

async function query(mock, overrides = {}) {

  return mock.runOperation(
    (
      transaction,
      centerRef,
      userRef,
      uid,
      centerId,
      input
    ) =>
      getPatientAppointments(
        transaction,
        centerRef,
        userRef,
        uid,
        centerId,
        input,
        NOW
      ),
    {
      clientId: CLIENT_ID,
      view: "upcoming",
      ...overrides,
    }
  );
}

function ids(result) {
  return result.appointments.map(
    (item) => item.id
  );
}

// ==================================================
// CONSTANTES Y RESPUESTA
// ==================================================

test("Utiliza bloques de 50 documentos", () => {
  assert.equal(
    PATIENT_APPOINTMENT_SCAN_BATCH_SIZE,
    50
  );
});

test("Limita el escaneo a 250 documentos", () => {
  assert.equal(
    MAX_PATIENT_APPOINTMENT_SCAN_DOCUMENTS,
    250
  );
});

for (const view of ["upcoming", "history"]) {

  test(`Devuelve una lista vacia para ${view}`, async () => {

    const result = await query(
      setup(),
      { view }
    );

    assert.deepEqual(result, {
      success: true,
      clientId: CLIENT_ID,
      view,
      timezone: "Europe/Madrid",
      appointments: [],
      hasMore: false,
      nextCursor: null,
    });
  });
}

// ==================================================
// CLASIFICACION DE CITAS
// ==================================================

test("Separa correctamente proximas citas e historial", async () => {

  const mock = setup({

    future: appointment(),

    pending: appointment({
      status: "pending",
    }),

    past: appointment({
      dateISO: "2026-12-06",
    }),

    completed: appointment({
      status: "completed",
    }),

    cancelled: appointment({
      status: "cancelled",
    }),

    noShow: appointment({
      status: "no_show",
    }),

    inProgress: appointment({
      status: "in_progress",
      dateISO: "2026-12-06",
    }),

    deleted: appointment({
      deleted: true,
    }),
  });

  const upcoming = await query(mock);

  const history = await query(mock, {
    view: "history",
  });

  assert.deepEqual(
    ids(upcoming).sort(),
    ["future", "inProgress", "pending"]
  );

  assert.deepEqual(
    ids(history).sort(),
    ["cancelled", "completed", "noShow", "past"]
  );
});

test("Clasifica las citas del dia segun la hora de Madrid", async () => {

  const mock = setup({

    ended: appointment({
      dateISO: "2026-12-07",
      startTime: "11:00",
      endTime: "12:00",
    }),

    next: appointment({
      dateISO: "2026-12-07",
      startTime: "12:00",
      endTime: "13:00",
    }),
  });

  assert.deepEqual(
    ids(await query(mock)),
    ["next"]
  );

  assert.deepEqual(
    ids(await query(mock, {
      view: "history",
    })),
    ["ended"]
  );
});

test("Excluye citas de otros pacientes", async () => {

  const mock = setup({

    own: appointment(),

    other: appointment({
      clientId: "another-patient",
    }),
  });

  assert.deepEqual(
    ids(await query(mock)),
    ["own"]
  );
});

test("Excluye citas eliminadas", async () => {

  const mock = setup({

    visible: appointment(),

    deleted: appointment({
      deleted: true,
    }),
  });

  assert.deepEqual(
    ids(await query(mock)),
    ["visible"]
  );
});

// ==================================================
// PERMISOS
// ==================================================

for (const isTest of [true, false]) {

  for (const status of ["active", "inactive"]) {

    test(
      `Owner accede a paciente ${status}, isTest=${isTest}`,
      async () => {

        const mock = setup(
          { own: appointment() },
          {
            uid: OWNER_UID,
            client: {
              isTest,
              status,
            },
          }
        );

        assert.deepEqual(
          ids(await query(mock)),
          ["own"]
        );
      }
    );
  }
}

test("Developer accede a paciente de prueba", async () => {

  const mock = setup(
    { own: appointment() },
    {
      uid: DEVELOPER_UID,
      client: {
        isTest: true,
      },
    }
  );

  assert.deepEqual(
    ids(await query(mock)),
    ["own"]
  );
});

test("Developer no accede a paciente real", async () => {

  const mock = setup(
    { own: appointment() },
    {
      uid: DEVELOPER_UID,
      client: {
        isTest: false,
      },
    }
  );

  await assert.rejects(
    () => query(mock),
    DENIED
  );
});

test("Developer pierde acceso al convertir paciente en real", async () => {

  const mock = setup(
    { own: appointment() },
    {
      uid: DEVELOPER_UID,
      client: {
        isTest: true,
      },
    }
  );

  assert.equal(
    (await query(mock)).appointments.length,
    1
  );

  const path =
    `${CENTER_PATH}/clients/${CLIENT_ID}`;

  mock.put(path, {
    ...mock.get(path),
    isTest: false,
  });

  await assert.rejects(
    () => query(mock),
    DENIED
  );
});

test("Deniega acceso a paciente eliminado", async () => {

  const mock = setup(
    { own: appointment() },
    {
      client: {
        deleted: true,
      },
    }
  );

  await assert.rejects(
    () => query(mock),
    DENIED
  );
});

test("Deniega acceso a paciente inexistente", async () => {

  const mock = setup(
    { own: appointment() },
    {
      clientMissing: true,
    }
  );

  await assert.rejects(
    () => query(mock),
    DENIED
  );
});

test("Deniega acceso a usuario de otro centro", async () => {

  const mock = setup(
    { own: appointment() },
    {
      user: {
        centerId: "another-center",
      },
    }
  );

  await assert.rejects(
    () => query(mock),
    DENIED
  );
});

test("Deniega acceso a usuario sin rol autorizado", async () => {

  const mock = setup(
    { own: appointment() },
    {
      user: {
        roles: ["patient"],
      },
    }
  );

  await assert.rejects(
    () => query(mock),
    DENIED
  );
});

test("Deniega acceso a owner sin activar", async () => {

  const mock = setup(
    { own: appointment() },
    {
      center: {
        ownerActivated: false,
      },
    }
  );

  await assert.rejects(
    () => query(mock),
    DENIED
  );
});

// ==================================================
// ORDENACION
// ==================================================

test("Ordena proximas citas por fecha, hora e ID", async () => {

  const mock = setup({

    c: appointment(),

    b: appointment(),

    a: appointment(),

    early: appointment({
      startTime: "08:00",
      endTime: "09:00",
    }),

    later: appointment({
      dateISO: "2026-12-09",
    }),
  });

  assert.deepEqual(
    ids(await query(mock)),
    ["early", "a", "b", "c", "later"]
  );
});

test("Ordena historial en sentido descendente", async () => {

  const mock = setup({

    a: appointment({
      status: "completed",
    }),

    b: appointment({
      status: "completed",
    }),

    older: appointment({
      dateISO: "2026-12-06",
      status: "completed",
    }),

    late: appointment({
      startTime: "15:00",
      endTime: "16:00",
      status: "completed",
    }),
  });

  assert.deepEqual(
    ids(await query(mock, {
      view: "history",
    })),
    ["late", "b", "a", "older"]
  );
});

// ==================================================
// PAGINACION
// ==================================================

function generateAppointments(
  count,
  overrides = {}
) {

  const documents = {};

  for (let i = 0; i < count; i++) {

    const id =
      `appointment-${String(i).padStart(4, "0")}`;

    documents[id] =
      appointment(overrides);
  }

  return documents;
}

test("Devuelve 20 citas por defecto", async () => {

  const mock = setup(
    generateAppointments(25)
  );

  const result = await query(mock);

  assert.equal(
    result.appointments.length,
    20
  );

  assert.equal(result.hasMore, true);

  assert.ok(result.nextCursor);
});

test("Permite un maximo de 50 citas", async () => {

  const mock = setup(
    generateAppointments(70)
  );

  const result = await query(mock, {
    pageSize: 50,
  });

  assert.equal(
    result.appointments.length,
    50
  );

  assert.equal(result.hasMore, true);
});

test("No anuncia otra pagina si el limite es exacto", async () => {

  const mock = setup(
    generateAppointments(20)
  );

  const result = await query(mock);

  assert.equal(
    result.appointments.length,
    20
  );

  assert.equal(result.hasMore, false);

  assert.equal(result.nextCursor, null);
});

for (const view of ["upcoming", "history"]) {

  test(
    `Pagina 125 citas sin duplicados: ${view}`,
    async () => {

      const documents = generateAppointments(
        125,
        {
          status:
            view === "history"
              ? "completed"
              : "confirmed",
        }
      );

      const mock = setup(documents);

      const recovered = [];

      let cursor;

      let finished = false;

      for (let i = 0; i < 20; i++) {

        const result = await query(mock, {
          view,
          pageSize: 20,
          ...(cursor ? { cursor } : {}),
        });

        recovered.push(
          ...ids(result)
        );

        if (!result.hasMore) {

          assert.equal(
            result.nextCursor,
            null
          );

          finished = true;

          break;
        }

        assert.ok(result.nextCursor);

        assert.notDeepEqual(
          result.nextCursor,
          cursor
        );

        cursor = result.nextCursor;
      }

      assert.equal(finished, true);

      assert.equal(recovered.length, 125);

      assert.equal(
        new Set(recovered).size,
        125
      );

      const expected =
        Object.keys(documents).sort();

      if (view === "history") {
        expected.reverse();
      }

      assert.deepEqual(
        recovered,
        expected
      );
    }
  );
}

test("Continua buscando tras documentos excluidos", async () => {

  const mock = setup({

    ...generateAppointments(100, {
      status: "completed",
    }),

    upcoming: appointment({
      dateISO: "2026-12-09",
    }),
  });

  const result = await query(mock);

  assert.deepEqual(
    ids(result),
    ["upcoming"]
  );

  assert.equal(result.hasMore, false);
});

test("Permite continuar tras alcanzar el limite de escaneo", async () => {

  const mock = setup({

    ...generateAppointments(260, {
      status: "completed",
    }),

    upcoming: appointment({
      dateISO: "2026-12-09",
    }),
  });

  const first = await query(mock);

  assert.deepEqual(
    first.appointments,
    []
  );

  assert.equal(first.hasMore, true);

  assert.equal(
    first.nextCursor.appointmentId,
    "appointment-0249"
  );

  const second = await query(mock, {
    cursor: first.nextCursor,
  });

  assert.deepEqual(
    ids(second),
    ["upcoming"]
  );

  assert.equal(second.hasMore, false);
});

// ==================================================
// SEGURIDAD DEL CURSOR
// ==================================================

const VALID_CURSOR = {
  appointmentId: "own",
  dateISO: "2026-12-08",
  startTime: "09:00",
};

test("Rechaza cursor inexistente", async () => {

  await assert.rejects(
    () => query(setup(), {
      cursor: VALID_CURSOR,
    }),
    INVALID
  );
});

test("Rechaza cursor de otro paciente", async () => {

  const mock = setup({

    own: appointment({
      clientId: "another-patient",
    }),
  });

  await assert.rejects(
    () => query(mock, {
      cursor: VALID_CURSOR,
    }),
    INVALID
  );
});

test("Rechaza fecha manipulada en cursor", async () => {

  const mock = setup({
    own: appointment(),
  });

  await assert.rejects(
    () => query(mock, {
      cursor: {
        ...VALID_CURSOR,
        dateISO: "2026-12-09",
      },
    }),
    INVALID
  );
});

test("Rechaza hora manipulada en cursor", async () => {

  const mock = setup({
    own: appointment(),
  });

  await assert.rejects(
    () => query(mock, {
      cursor: {
        ...VALID_CURSOR,
        startTime: "10:00",
      },
    }),
    INVALID
  );
});

test("Rechaza cursor cuando la cita cambia de fecha", async () => {

  const mock = setup({
    own: appointment(),
  });

  const path =
    `${CENTER_PATH}/appointments/own`;

  mock.put(path, {
    ...mock.get(path),
    dateISO: "2026-12-10",
  });

  await assert.rejects(
    () => query(mock, {
      cursor: VALID_CURSOR,
    }),
    INVALID
  );
});

// ==================================================
// INTEGRIDAD Y SOLO LECTURA
// ==================================================

test("Conserva las referencias clinicas existentes", async () => {

  const mock = setup({

    own: appointment({
      status: "completed",
      clinicalEpisodeId: "episode-001",
      clinicalSessionId: "session-001",
    }),
  });

  const result = await query(mock, {
    view: "history",
  });

  assert.equal(
    result.appointments[0].clinicalEpisodeId,
    "episode-001"
  );

  assert.equal(
    result.appointments[0].clinicalSessionId,
    "session-001"
  );
});

test("No devuelve campos privados desconocidos", async () => {

  const mock = setup({

    own: appointment({
      privateInternalField: "private",
    }),
  });

  const result = await query(mock);

  assert.equal(
    Object.hasOwn(
      result.appointments[0],
      "privateInternalField"
    ),
    false
  );
});

test("La consulta no modifica las citas", async () => {

  const mock = setup({
    own: appointment(),
  });

  const before = mock.list("appointments");

  await query(mock);

  assert.deepEqual(
    mock.list("appointments"),
    before
  );

  for (const transaction of mock.transactions) {

    assert.equal(
      transaction.writes.length,
      0
    );
  }
});
