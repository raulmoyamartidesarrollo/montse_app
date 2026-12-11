const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");

const {
  createEmptyWeeklySchedule,
} = require("../lib/schedules/weeklySchedule.js");

// ==================================================
// CONSTANTES
// ==================================================

const CENTER_ID = "montse-main";
const CENTER_PATH = `centers/${CENTER_ID}`;

const OWNER_UID = "owner-test";
const DEVELOPER_UID = "developer-test";

const DENIED = {
  code: "permission-denied",
};

const INVALID = {
  code: "invalid-argument",
};

const PRECONDITION = {
  code: "failed-precondition",
};

// ==================================================
// CARGAR CALLABLE REAL CON FIREBASE SIMULADO
// ==================================================

function loadCallable(context) {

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

          return context.firestore;
        },
      };
    }

    if (request === "firebase-admin/auth") {
      return {
        getAuth() {
          return {
            async getUser(uid) {

              context.authReads.push(uid);

              if (context.options.authError) {
                throw context.options.authError;
              }

              return {
                uid,
                disabled:
                  context.options.disabled === true,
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
              assert.fail(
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
    return require(entry).getAdminAgenda;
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

function createWeeklySchedule() {

  const weekly = createEmptyWeeklySchedule();

  for (const day of Object.keys(weekly)) {
    weekly[day] = {
      closed: false,
      periods: [
        {
          start: "09:00",
          end: "17:00",
        },
      ],
    };
  }

  return weekly;
}

function createCenter(overrides = {}) {
  return {
    name: "MA Fisioterapia",

    ownerActivated: true,
    ownerUid: OWNER_UID,

    schedule: {
      weeklyConfigured: true,
      weekly: createWeeklySchedule(),
    },

    ...overrides,
  };
}

function createUser(uid, overrides = {}) {
  return {
    centerId: CENTER_ID,

    roles:
      uid === DEVELOPER_UID
        ? ["developer"]
        : ["owner"],

    ...overrides,
  };
}

function snapshot(path, data) {
  return {
    id: path.split("/").at(-1),

    exists: data !== undefined,

    ref: {
      path,
    },

    data() {
      return data;
    },
  };
}


// ==================================================
// SIMULADOR FIRESTORE
// ==================================================

const QUERY = {
  fromDateISO: "2026-12-07",
  toDateISO: "2026-12-13",
};

function setup(options = {}) {

  const uid = options.uid ?? OWNER_UID;

  const authReads = [];
  const documentReads = [];
  const queryReads = [];
  const transactions = [];
  const writes = [];

  const userData =
    options.userMissing
      ? undefined
      : createUser(uid, options.user);

  const centerData =
    options.centerMissing
      ? undefined
      : createCenter(options.center);

  function createReference(path) {

    return {
      path,

      id: path.split("/").at(-1),

      collection(name) {
        return createReference(`${path}/${name}`);
      },

      doc(id) {
        return createReference(`${path}/${id}`);
      },

      where() {
        return this;
      },

      orderBy() {
        return this;
      },

      select() {
        return this;
      },

      limit() {
        return this;
      },
    };
  }

  function rejectWrite(operation) {

    writes.push(operation);

    assert.fail(
      `Escritura inesperada: ${operation}`
    );
  }

  const transaction = {

    async get(reference) {

      const path = reference.path;

      if (path === `users/${uid}`) {

        documentReads.push(path);

        return snapshot(path, userData);
      }

      if (path === CENTER_PATH) {

        documentReads.push(path);

        return snapshot(path, centerData);
      }

      queryReads.push(path);

      const collection = path.split("/").at(-1);

      assert.ok([
        "appointments",
        "specialSchedules",
        "vacations",
      ].includes(collection));

      const docs =
        collection === "specialSchedules"
          ? options.specialSchedules ?? []
          : collection === "vacations"
            ? options.vacations ?? []
            : [];

      return {
        docs,
        size: docs.length,
        empty: docs.length === 0,
      };
    },

    async getAll() {

      assert.fail(
        "Una agenda vacia no debe consultar pacientes"
      );
    },

    set() {
      rejectWrite("set");
    },

    create() {
      rejectWrite("create");
    },

    update() {
      rejectWrite("update");
    },

    delete() {
      rejectWrite("delete");
    },
  };

  const firestore = {

    collection(name) {
      return createReference(name);
    },

    async runTransaction(operation, transactionOptions) {

      transactions.push(transactionOptions);

      return operation(transaction);
    },
  };

  const context = {
    options,
    firestore,
    authReads,
    documentReads,
    queryReads,
    transactions,
    writes,
  };

  const callable = loadCallable(context);

  return {
    ...context,

    invoke(data = QUERY, authenticated = true) {

      return callable({
        auth: authenticated ? { uid } : undefined,
        data,
      });
    },
  };
}

// ==================================================
// AUTENTICACION Y PERMISOS
// ==================================================

test("Agenda exige autenticacion", async () => {

  const mock = setup();

  await assert.rejects(
    () => mock.invoke(QUERY, false),
    { code: "unauthenticated" }
  );

  assert.equal(mock.authReads.length, 0);
  assert.equal(mock.transactions.length, 0);
});

test("Agenda rechaza cuentas deshabilitadas", async () => {

  const mock = setup({
    disabled: true,
  });

  await assert.rejects(
    () => mock.invoke(),
    DENIED
  );

  assert.equal(mock.authReads.length, 1);
  assert.equal(mock.transactions.length, 0);
});

test("Agenda rechaza intervalos invalidos", async () => {

  const mock = setup();

  await assert.rejects(
    () => mock.invoke({
      fromDateISO: "2026-12-01",
      toDateISO: "2027-02-01",
    }),
    INVALID
  );

  assert.equal(mock.authReads.length, 0);
  assert.equal(mock.transactions.length, 0);
});

test("Agenda rechaza usuarios sin perfil", async () => {

  const mock = setup({
    userMissing: true,
  });

  await assert.rejects(
    () => mock.invoke(),
    PRECONDITION
  );

  assert.equal(mock.queryReads.length, 0);
});

test("Agenda rechaza usuarios de otro centro", async () => {

  const mock = setup({
    user: {
      centerId: "otro-centro",
    },
  });

  await assert.rejects(
    () => mock.invoke(),
    DENIED
  );

  assert.equal(mock.queryReads.length, 0);
});

test("Agenda rechaza usuarios sin rol administrativo", async () => {

  const mock = setup({
    user: {
      roles: ["patient"],
    },
  });

  await assert.rejects(
    () => mock.invoke(),
    DENIED
  );

  assert.equal(mock.queryReads.length, 0);
});

test("Agenda rechaza propietarios no activados", async () => {

  const mock = setup({
    center: {
      ownerActivated: false,
    },
  });

  await assert.rejects(
    () => mock.invoke(),
    DENIED
  );

  assert.equal(mock.queryReads.length, 0);
});

test("Agenda rechaza propietarios con UID incorrecto", async () => {

  const mock = setup({
    center: {
      ownerUid: "otro-propietario",
    },
  });

  await assert.rejects(
    () => mock.invoke(),
    DENIED
  );

  assert.equal(mock.queryReads.length, 0);
});

// ==================================================
// RESPUESTA Y NUMERO DE CONSULTAS
// ==================================================

for (const uid of [OWNER_UID, DEVELOPER_UID]) {

  test(`Agenda devuelve ambos contratos: ${uid}`, async () => {

    const mock = setup({ uid });

    const result = await mock.invoke();

    assert.equal(result.success, true);

    assert.equal(result.appointments.success, true);
    assert.equal(result.availability.success, true);

    assert.equal(
      result.appointments.timezone,
      "Europe/Madrid"
    );

    assert.equal(
      result.availability.timezone,
      "Europe/Madrid"
    );

    assert.equal(
      result.appointments.fromDateISO,
      QUERY.fromDateISO
    );

    assert.equal(
      result.appointments.toDateISO,
      QUERY.toDateISO
    );

    assert.equal(
      result.availability.fromDateISO,
      QUERY.fromDateISO
    );

    assert.equal(
      result.availability.toDateISO,
      QUERY.toDateISO
    );

    assert.deepEqual(
      result.appointments.appointments,
      []
    );

    assert.equal(
      result.availability.days.length,
      7
    );

    assert.equal(
      Number.isFinite(
        Date.parse(result.availability.calculatedAt)
      ),
      true
    );

    assert.deepEqual(
      mock.authReads,
      [uid]
    );

    assert.deepEqual(
      mock.documentReads.sort(),
      [
        `users/${uid}`,
        CENTER_PATH,
      ].sort()
    );

    assert.deepEqual(
      mock.queryReads.sort(),
      [
        `${CENTER_PATH}/appointments`,
        `${CENTER_PATH}/specialSchedules`,
        `${CENTER_PATH}/vacations`,
      ].sort()
    );

    assert.deepEqual(
      mock.transactions,
      [{ readOnly: true }]
    );

    assert.equal(mock.writes.length, 0);
  });
}

test("Agenda owner conserva permisos de horarios", async () => {

  const mock = setup();

  const result = await mock.invoke();

  assert.equal(
    result.availability.permissions.canWriteSchedules,
    true
  );

  assert.equal(
    result.availability.permissions.canReadPrivateReasons,
    true
  );
});

test("Agenda propaga errores de Firebase Auth", async () => {

  const authError = new Error(
    "Error simulado de Firebase Auth"
  );

  const mock = setup({ authError });

  await assert.rejects(
    () => mock.invoke(),
    (error) => error === authError
  );

  assert.equal(mock.transactions.length, 0);
});


// ==================================================
// VALIDACION FINAL DE HORARIOS Y VACACIONES
// ==================================================

function createPrivateScheduleFixtures() {

  return {

    specialSchedules: [
      snapshot(
        `${CENTER_PATH}/specialSchedules/2026-12-08`,
        {
          dateISO: "2026-12-08",
          closed: true,
          periods: [],
          reason: "Motivo especial privado",
        }
      ),
    ],

    vacations: [
      snapshot(
        `${CENTER_PATH}/vacations/ABCDEFGHIJKLMNOPQRST`,
        {
          startDateISO: "2026-12-10",
          endDateISO: "2026-12-11",
          reason: "Motivo vacaciones privado",
        }
      ),
    ],
  };
}

test("Agenda owner conserva los motivos originales", async () => {

  const mock = setup(
    createPrivateScheduleFixtures()
  );

  const result = await mock.invoke();

  const special = result.availability.days.find(
    (day) => day.dateISO === "2026-12-08"
  );

  const vacation = result.availability.days.find(
    (day) => day.dateISO === "2026-12-10"
  );

  assert.equal(
    special.reason,
    "Motivo especial privado"
  );

  assert.equal(
    vacation.reason,
    "Motivo vacaciones privado"
  );
});

test("Agenda developer activado recibe motivos genericos", async () => {

  const mock = setup({
    uid: DEVELOPER_UID,
    ...createPrivateScheduleFixtures(),
  });

  const result = await mock.invoke();

  assert.deepEqual(
    result.availability.permissions,
    {
      canWriteSchedules: false,
      canReadPrivateReasons: false,
    }
  );

  const special = result.availability.days.find(
    (day) => day.dateISO === "2026-12-08"
  );

  const vacation = result.availability.days.find(
    (day) => day.dateISO === "2026-12-10"
  );

  assert.equal(
    special.reason,
    "Horario especial"
  );

  assert.equal(
    vacation.reason,
    "Vacaciones"
  );

  const serialized = JSON.stringify(result);

  assert.equal(
    serialized.includes("Motivo especial privado"),
    false
  );

  assert.equal(
    serialized.includes("Motivo vacaciones privado"),
    false
  );
});

test("Agenda developer antes de activacion conserva permisos", async () => {

  const mock = setup({

    uid: DEVELOPER_UID,

    center: {
      ownerActivated: false,
    },

    ...createPrivateScheduleFixtures(),
  });

  const result = await mock.invoke();

  assert.deepEqual(
    result.availability.permissions,
    {
      canWriteSchedules: true,
      canReadPrivateReasons: true,
    }
  );

  const special = result.availability.days.find(
    (day) => day.dateISO === "2026-12-08"
  );

  const vacation = result.availability.days.find(
    (day) => day.dateISO === "2026-12-10"
  );

  assert.equal(
    special.reason,
    "Motivo especial privado"
  );

  assert.equal(
    vacation.reason,
    "Motivo vacaciones privado"
  );
});
