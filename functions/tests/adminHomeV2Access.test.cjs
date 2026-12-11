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
    return require(entry).getAdminHomeV2;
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
// SIMULADOR FIRESTORE DE SOLO LECTURA
// ==================================================

function setup(options = {}) {

  const uid = options.uid ?? OWNER_UID;

  const authReads = [];
  const documentReads = [];
  const queryReads = [];
  const transactions = [];
  const writes = [];

  const userData =
    options.userMissing === true
      ? undefined
      : createUser(uid, options.user);

  const centerData =
    options.centerMissing === true
      ? undefined
      : createCenter(options.center);

  function createQuery(path) {
    return {
      path,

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

      startAfter() {
        return this;
      },
    };
  }

  function createReference(path) {
    return {
      path,

      id: path.split("/").at(-1),

      collection(name) {
        return createQuery(
          `${path}/${name}`
        );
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

      const allowedQueries = [
        `${CENTER_PATH}/appointments`,
        `${CENTER_PATH}/specialSchedules`,
        `${CENTER_PATH}/vacations`,
      ];

      assert.ok(
        allowedQueries.includes(path),
        `Consulta inesperada: ${path}`
      );

      queryReads.push(path);

      if (options.queryError) {
        throw options.queryError;
      }

      return {
        empty: true,
        size: 0,
        docs: [],
      };
    },

    async getAll() {
      assert.fail(
        "No deben consultarse pacientes sin citas"
      );
    },

    set() {
      rejectWrite("set");
    },

    update() {
      rejectWrite("update");
    },

    delete() {
      rejectWrite("delete");
    },

    create() {
      rejectWrite("create");
    },
  };

  const firestore = {

    collection(name) {

      assert.ok(
        ["users", "centers"].includes(name),
        `Coleccion inesperada: ${name}`
      );

      return {
        doc(id) {
          return createReference(
            `${name}/${id}`
          );
        },
      };
    },

    async runTransaction(operation, config) {

      transactions.push(config);

      assert.deepEqual(config, {
        readOnly: true,
      });

      return operation(transaction);
    },
  };

  const context = {
    options,
    uid,
    firestore,
    authReads,
    documentReads,
    queryReads,
    transactions,
    writes,
  };

  const callable = loadCallable(context);

  assert.equal(typeof callable, "function");

  context.call = async function (
    data,
    authenticated = true
  ) {

    return callable({
      data,

      auth: authenticated
        ? {
            uid,

            token: options.token ?? {},
          }
        : undefined,
    });
  };

  return context;
}

// ==================================================
// COMPROBACIONES AUXILIARES
// ==================================================

function assertNoWrites(context) {
  assert.deepEqual(context.writes, []);
}

function assertNoFirestoreReads(context) {

  assert.deepEqual(
    context.documentReads,
    []
  );

  assert.deepEqual(
    context.queryReads,
    []
  );

  assert.deepEqual(
    context.transactions,
    []
  );

  assertNoWrites(context);
}

function assertNoPrivateQueries(context) {

  assert.deepEqual(
    context.queryReads,
    []
  );

  assertNoWrites(context);
}

function assertTestMetrics(metrics) {

  assert.deepEqual(metrics, {

    appointmentsToday: 0,

    pendingToday: 0,

    completedToday: 0,

    occupancy: {
      percentage: 0,
      bookableMinutes: 480,
      occupiedMinutes: 0,
      status: "open",
    },
  });
}

// ==================================================
// AUTENTICACION
// ==================================================

test("Rechaza usuario no autenticado", async () => {

  const context = setup();

  await assert.rejects(
    () => context.call({}, false),
    { code: "unauthenticated" }
  );

  assert.deepEqual(context.authReads, []);

  assertNoFirestoreReads(context);
});

test("Rechaza cuenta deshabilitada", async () => {

  const context = setup({
    disabled: true,
  });

  await assert.rejects(
    () => context.call({}),
    DENIED
  );

  assert.deepEqual(
    context.authReads,
    [OWNER_UID]
  );

  assertNoFirestoreReads(context);
});

test("Normaliza cuenta inexistente como permission-denied", async () => {

  const authError = Object.assign(
    new Error("Cuenta inexistente"),
    {
      code: "auth/user-not-found",
    }
  );

  const context = setup({
    authError,
  });

  await assert.rejects(
    () => context.call({}),
    {
      code: "permission-denied",
      message: "La cuenta ya no está disponible.",
    }
  );

  assert.deepEqual(
    context.authReads,
    [OWNER_UID]
  );

  assertNoFirestoreReads(context);
  assertNoWrites(context);

  assert.deepEqual(
    context.transactions,
    []
  );
});

// ==================================================
// ERRORES DE INFRAESTRUCTURA AUTH
// ==================================================

for (const code of [
  "auth/internal-error",
  "auth/insufficient-permission",
  "auth/invalid-credential",
  "auth/too-many-requests",
  "auth/invalid-uid",
]) {
  test(`Conserva error original de Authentication: ${code}`, async () => {

    const authError = Object.assign(
      new Error("Error simulado de Authentication"),
      { code }
    );

    const context = setup({
      authError,
    });

    await assert.rejects(
      () => context.call({}),
      (error) => error === authError
    );

    assert.deepEqual(
      context.authReads,
      [OWNER_UID]
    );

    assertNoFirestoreReads(context);
    assertNoWrites(context);

    assert.deepEqual(
      context.transactions,
      []
    );
  });
}

test("Conserva error de Authentication sin codigo", async () => {

  const authError = new Error(
    "Error de conexion simulado"
  );

  const context = setup({
    authError,
  });

  await assert.rejects(
    () => context.call({}),
    (error) => error === authError
  );

  assert.deepEqual(
    context.authReads,
    [OWNER_UID]
  );

  assertNoFirestoreReads(context);
  assertNoWrites(context);

  assert.deepEqual(
    context.transactions,
    []
  );
});

// ==================================================
// VALIDACION DE PARAMETROS
// ==================================================

const invalidInputs = [
  ["undefined", undefined],
  ["null", null],
  ["array", []],
  ["string", ""],
  ["number", 1],
  ["boolean", true],
  ["uid", { uid: OWNER_UID }],
  ["role", { role: "owner" }],
  ["roles", { roles: ["owner"] }],
  ["centerId", { centerId: CENTER_ID }],
  ["dateISO", { dateISO: "2026-12-07" }],
  ["limit", { limit: 100 }],
  ["isTest", { isTest: true }],
  ["permissions", { permissions: {} }],
  ["unknown", { unknown: null }],
];

for (const [label, input] of invalidInputs) {

  test(`Rechaza parametro ${label}`, async () => {

    const context = setup();

    await assert.rejects(
      () => context.call(input),
      INVALID
    );

    assert.deepEqual(
      context.authReads,
      []
    );

    assertNoFirestoreReads(context);
  });
}

// ==================================================
// PERMISOS EFECTIVOS
// ==================================================

const deniedCases = [

  [
    "paciente",
    {
      user: {
        roles: ["patient"],
      },
    },
  ],

  [
    "cliente",
    {
      user: {
        roles: ["client"],
      },
    },
  ],

  [
    "admin no reconocido",
    {
      user: {
        roles: ["admin"],
      },
    },
  ],

  [
    "usuario sin roles",
    {
      user: {
        roles: [],
      },
    },
  ],

  [
    "roles invalidos",
    {
      user: {
        roles: "owner",
      },
    },
  ],

  [
    "owner de otro centro",
    {
      user: {
        centerId: "other-center",
      },
    },
  ],

  [
    "developer de otro centro",
    {
      uid: DEVELOPER_UID,

      user: {
        centerId: "other-center",
      },
    },
  ],

  [
    "owner sin activar",
    {
      center: {
        ownerActivated: false,
      },
    },
  ],

  [
    "owner con activacion invalida",
    {
      center: {
        ownerActivated: "true",
      },
    },
  ],

  [
    "owner con UID incorrecto",
    {
      center: {
        ownerUid: "another-owner",
      },
    },
  ],

  [
    "owner sin UID vinculado",
    {
      center: {
        ownerUid: null,
      },
    },
  ],

  [
    "paciente con token manipulado",
    {
      user: {
        roles: ["patient"],
      },

      token: {
        role: "owner",
        roles: ["owner"],
        centerId: CENTER_ID,
      },
    },
  ],
];

for (const [label, options] of deniedCases) {

  test(`Deniega acceso a ${label}`, async () => {

    const context = setup(options);

    await assert.rejects(
      () => context.call({}),
      DENIED
    );

    assert.equal(
      context.documentReads.length,
      2
    );

    assertNoPrivateQueries(context);
  });
}

// ==================================================
// DOCUMENTOS INEXISTENTES
// ==================================================

test("Rechaza usuario inexistente", async () => {

  const context = setup({
    userMissing: true,
  });

  await assert.rejects(
    () => context.call({}),
    PRECONDITION
  );

  assertNoPrivateQueries(context);
});

test("Rechaza centro inexistente", async () => {

  const context = setup({
    centerMissing: true,
  });

  await assert.rejects(
    () => context.call({}),
    PRECONDITION
  );

  assertNoPrivateQueries(context);
});

test("Rechaza centro con nombre invalido", async () => {

  const context = setup({
    center: {
      name: "",
    },
  });

  await assert.rejects(
    () => context.call({}),
    PRECONDITION
  );

  assertNoPrivateQueries(context);
});

// ==================================================
// OWNER AUTORIZADO
// ==================================================

test("Owner recibe resumen completo", async () => {

  const context = setup();

  const result = await context.call({});

  assert.equal(result.success, true);

  assert.equal(
    result.timezone,
    "Europe/Madrid"
  );

  assert.deepEqual(result.center, {
    name: "MA Fisioterapia",
  });

  assert.deepEqual(result.permissions, {
    canViewCenterMetrics: true,
    canViewTestAppointments: true,
    canViewTestMetrics: true,
  });

  assert.deepEqual(result.metrics, {

    appointmentsToday: 0,

    pendingToday: 0,

    completedToday: 0,

    occupancy: {
      percentage: 0,
      bookableMinutes: 480,
      occupiedMinutes: 0,
      status: "open",
    },
  });

  assert.deepEqual(
    result.upcoming.appointments,
    []
  );

  assert.equal(
    result.upcoming.fromDateISO,
    new Date(
      Date.parse(result.dateISO + "T12:00:00Z") +
      86400000
    ).toISOString().slice(0, 10)
  );

  assert.equal(
    context.queryReads.length,
    4
  );

  assertNoWrites(context);
});

test("Owner utiliza una transaccion de solo lectura", async () => {

  const context = setup();

  await context.call({});

  assert.deepEqual(
    context.transactions,
    [
      {
        readOnly: true,
      },
    ]
  );

  assert.deepEqual(
    context.authReads,
    [OWNER_UID]
  );

  assert.deepEqual(
    [...context.documentReads].sort(),
    [
      CENTER_PATH,
      `users/${OWNER_UID}`,
    ].sort()
  );

  assertNoWrites(context);
});

// ==================================================
// DEVELOPER AUTORIZADO
// ==================================================

test("Developer recibe resumen con indicadores de prueba", async () => {

  const context = setup({
    uid: DEVELOPER_UID,
  });

  const result = await context.call({});

  assert.equal(result.success, true);

  assert.deepEqual(result.permissions, {
    canViewCenterMetrics: false,
    canViewTestAppointments: true,
    canViewTestMetrics: true,
  });

  assertTestMetrics(result.metrics);

  assert.deepEqual(
    result.upcoming.appointments,
    []
  );

  assert.deepEqual(
    [...context.queryReads].sort(),
    [
      `${CENTER_PATH}/appointments`,
      `${CENTER_PATH}/appointments`,
      `${CENTER_PATH}/specialSchedules`,
      `${CENTER_PATH}/vacations`,
    ].sort()
  );

  assertNoWrites(context);
});

test("Developer puede acceder antes de activar owner", async () => {

  const context = setup({

    uid: DEVELOPER_UID,

    center: {
      ownerActivated: false,
      ownerUid: null,
    },
  });

  const result = await context.call({});

  assert.equal(result.success, true);

  assertTestMetrics(result.metrics);

  assertNoWrites(context);
});

test("Developer no obtiene permisos mediante el token", async () => {

  const context = setup({

    uid: DEVELOPER_UID,

    token: {
      role: "owner",
      roles: ["owner"],
      canViewCenterMetrics: true,
    },
  });

  const result = await context.call({});

  assert.equal(
    result.permissions.canViewCenterMetrics,
    false
  );

  assertTestMetrics(result.metrics);

  assertNoWrites(context);
});

test("Owner valido tiene prioridad sobre developer", async () => {

  const context = setup({

    user: {
      roles: ["owner", "developer"],
    },
  });

  const result = await context.call({});

  assert.equal(
    result.permissions.canViewCenterMetrics,
    true
  );

  assertNoWrites(context);
});

test("Owner no activado conserva solo permisos developer", async () => {

  const context = setup({

    user: {
      roles: ["owner", "developer"],
    },

    center: {
      ownerActivated: false,
    },
  });

  const result = await context.call({});

  assertTestMetrics(result.metrics);

  assertNoWrites(context);
});

// ==================================================
// PRIVACIDAD DE LA RESPUESTA
// ==================================================

for (const uid of [OWNER_UID, DEVELOPER_UID]) {

  test(`Respuesta publica limitada para ${uid}`, async () => {

    const context = setup({

      uid,

      center: {
        email: "private@example.com",
        phone: "600000000",
        ownerUid: OWNER_UID,
        privateNotes: "Informacion privada",
      },
    });

    const result = await context.call({});

    assert.deepEqual(
      Object.keys(result).sort(),
      [
        "success",
        "timezone",
        "calculatedAt",
        "dateISO",
        "center",
        "permissions",
        "metrics",
        "upcoming",
        "todayAppointments",
      ].sort()
    );

    assert.deepEqual(
      Object.keys(result.center),
      ["name"]
    );

    assert.deepEqual(
      Object.keys(result.upcoming).sort(),
      [
        "fromDateISO",
        "toDateISO",
        "appointments",
      ].sort()
    );

    const serialized = JSON.stringify(result);

    assert.equal(
      serialized.includes("private@example.com"),
      false
    );

    assert.equal(
      serialized.includes("600000000"),
      false
    );

    assert.equal(
      serialized.includes("Informacion privada"),
      false
    );

    assert.equal(
      serialized.includes(OWNER_UID),
      false
    );

    assertNoWrites(context);
  });
}

// ==================================================
// ERRORES DE FIRESTORE
// ==================================================

test("Propaga errores de lectura sin devolver datos parciales", async () => {

  const queryError = new Error(
    "Error simulado de Firestore"
  );

  const context = setup({
    queryError,
  });

  await assert.rejects(
    () => context.call({}),
    (error) => error === queryError
  );

  assertNoWrites(context);
});


 // ==================================================
 // CONTRATO ESPECIFICO DE INICIO V2
 // ==================================================

for (const uid of [OWNER_UID, DEVELOPER_UID]) {

  test(`Inicio V2 devuelve citas de hoy para ${uid}`, async () => {

    const context = setup({ uid });

    const result = await context.call({});

    assert.equal(result.success, true);

    assert.deepEqual(
      result.todayAppointments,
      []
    );

    assert.deepEqual(
      result.upcoming.appointments,
      []
    );

    assertNoWrites(context);
  });

  test(`Inicio V2 conserva una sola transaccion para ${uid}`, async () => {

    const context = setup({ uid });

    await context.call({});

    assert.deepEqual(
      context.authReads,
      [uid]
    );

    assert.deepEqual(
      context.transactions,
      [{ readOnly: true }]
    );

    assert.deepEqual(
      [...context.documentReads].sort(),
      [
        CENTER_PATH,
        `users/${uid}`,
      ].sort()
    );

    assertNoWrites(context);
  });

  test(`Inicio V2 consulta cada intervalo una vez para ${uid}`, async () => {

    const context = setup({ uid });

    await context.call({});

    assert.equal(
      context.queryReads.filter(
        path => path === `${CENTER_PATH}/appointments`
      ).length,
      2
    );

    assert.equal(
      context.queryReads.filter(
        path => path === `${CENTER_PATH}/specialSchedules`
      ).length,
      1
    );

    assert.equal(
      context.queryReads.filter(
        path => path === `${CENTER_PATH}/vacations`
      ).length,
      1
    );

    assertNoWrites(context);
  });
}
