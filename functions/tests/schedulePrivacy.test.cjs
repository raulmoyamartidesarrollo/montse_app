const test = require("node:test");
const assert = require("node:assert/strict");

const {
  resolveSchedulePermissions,
  assertScheduleWriteAccess,
  serializeScheduleReason,
  PUBLIC_SPECIAL_SCHEDULE_REASON,
  PUBLIC_VACATION_REASON,
  PUBLIC_UNCONFIGURED_REASON,
} = require("../lib/schedules/schedulePrivacy.js");

// ==================================================
// CONSTANTES
// ==================================================

const CENTER_ID = "montse-main";
const OWNER_UID = "owner-001";
const DEVELOPER_UID = "developer-001";

const PRIVATE_REASON =
  "Información privada del propietario";

// ==================================================
// DATOS DE PRUEBA
// ==================================================

function createCenter(overrides = {}) {
  return {
    ownerActivated: true,
    ownerUid: OWNER_UID,
    ...overrides,
  };
}

function createUser(role, overrides = {}) {
  return {
    centerId: CENTER_ID,
    roles: [role],
    ...overrides,
  };
}

function ownerPermissions() {
  return resolveSchedulePermissions(
    OWNER_UID,
    CENTER_ID,
    createUser("owner"),
    createCenter()
  );
}

function developerPermissions(ownerActivated) {
  return resolveSchedulePermissions(
    DEVELOPER_UID,
    CENTER_ID,
    createUser("developer"),
    createCenter({ ownerActivated })
  );
}

// ==================================================
// CONSTANTES PÚBLICAS
// ==================================================

test("Etiqueta pública de horario especial", () => {
  assert.equal(
    PUBLIC_SPECIAL_SCHEDULE_REASON,
    "Horario especial"
  );
});

test("Etiqueta pública de vacaciones", () => {
  assert.equal(
    PUBLIC_VACATION_REASON,
    "Vacaciones"
  );
});

test("Etiqueta pública de horario no configurado", () => {
  assert.equal(
    PUBLIC_UNCONFIGURED_REASON,
    "Horario semanal no configurado."
  );
});

// ==================================================
// PERMISOS DEL OWNER
// ==================================================

test("Owner activado dispone de permisos completos", () => {
  assert.deepEqual(ownerPermissions(), {
    role: "owner",
    ownerActivated: true,
    canWriteSchedules: true,
    canReadPrivateReasons: true,
  });
});

test("Owner sin activar no puede gestionar horarios", () => {
  assert.throws(
    () =>
      resolveSchedulePermissions(
        OWNER_UID,
        CENTER_ID,
        createUser("owner"),
        createCenter({
          ownerActivated: false,
        })
      ),
    { code: "permission-denied" }
  );
});

test("Owner con UID diferente no tiene acceso", () => {
  assert.throws(
    () =>
      resolveSchedulePermissions(
        "other-owner",
        CENTER_ID,
        createUser("owner"),
        createCenter()
      ),
    { code: "permission-denied" }
  );
});

test("Owner de otro centro no tiene acceso", () => {
  assert.throws(
    () =>
      resolveSchedulePermissions(
        OWNER_UID,
        CENTER_ID,
        createUser("owner", {
          centerId: "other-center",
        }),
        createCenter()
      ),
    { code: "permission-denied" }
  );
});

// ==================================================
// PERMISOS DEL DEVELOPER
// ==================================================

test("Developer antes de activación tiene permisos completos", () => {
  assert.deepEqual(
    developerPermissions(false),
    {
      role: "developer",
      ownerActivated: false,
      canWriteSchedules: true,
      canReadPrivateReasons: true,
    }
  );
});

test("Developer después de activación solo puede consultar", () => {
  assert.deepEqual(
    developerPermissions(true),
    {
      role: "developer",
      ownerActivated: true,
      canWriteSchedules: false,
      canReadPrivateReasons: false,
    }
  );
});

test("Developer pierde permisos al activar el propietario", () => {
  const center = createCenter({
    ownerActivated: false,
  });

  const user = createUser("developer");

  const before = resolveSchedulePermissions(
    DEVELOPER_UID,
    CENTER_ID,
    user,
    center
  );

  assert.equal(before.canWriteSchedules, true);
  assert.equal(before.canReadPrivateReasons, true);

  center.ownerActivated = true;

  const after = resolveSchedulePermissions(
    DEVELOPER_UID,
    CENTER_ID,
    user,
    center
  );

  assert.equal(after.canWriteSchedules, false);
  assert.equal(after.canReadPrivateReasons, false);
});

test("Developer de otro centro no tiene acceso", () => {
  assert.throws(
    () =>
      resolveSchedulePermissions(
        DEVELOPER_UID,
        CENTER_ID,
        createUser("developer", {
          centerId: "other-center",
        }),
        createCenter()
      ),
    { code: "permission-denied" }
  );
});

// ==================================================
// USUARIOS CON VARIOS ROLES
// ==================================================

for (const roles of [
  ["owner", "developer"],
  ["developer", "owner"],
]) {
  test(`Owner válido tiene prioridad: ${roles.join(",")}`, () => {
    const permissions = resolveSchedulePermissions(
      OWNER_UID,
      CENTER_ID,
      createUser("owner", { roles }),
      createCenter()
    );

    assert.equal(permissions.role, "owner");
    assert.equal(permissions.canWriteSchedules, true);
    assert.equal(permissions.canReadPrivateReasons, true);
  });

  test(`Owner no vinculado conserva restricciones developer: ${roles.join(",")}`, () => {
    const permissions = resolveSchedulePermissions(
      DEVELOPER_UID,
      CENTER_ID,
      createUser("developer", { roles }),
      createCenter()
    );

    assert.equal(permissions.role, "developer");
    assert.equal(permissions.canWriteSchedules, false);
    assert.equal(permissions.canReadPrivateReasons, false);
  });

  test(`Centro sin activar utiliza rol developer: ${roles.join(",")}`, () => {
    const permissions = resolveSchedulePermissions(
      OWNER_UID,
      CENTER_ID,
      createUser("owner", { roles }),
      createCenter({
        ownerActivated: false,
      })
    );

    assert.equal(permissions.role, "developer");
    assert.equal(permissions.canWriteSchedules, true);
  });
}

// ==================================================
// ESTADOS DE ACTIVACIÓN INVÁLIDOS
// ==================================================

const invalidActivationValues = [
  undefined,
  null,
  0,
  1,
  "true",
  "false",
  "",
  {},
  [],
];

invalidActivationValues.forEach((value, index) => {
  test(`Activación inválida ${index + 1} deniega acceso`, () => {
    assert.throws(
      () =>
        resolveSchedulePermissions(
          DEVELOPER_UID,
          CENTER_ID,
          createUser("developer"),
          createCenter({
            ownerActivated: value,
          })
        ),
      { code: "failed-precondition" }
    );
  });
});

test("Campo ownerActivated ausente deniega acceso", () => {
  assert.throws(
    () =>
      resolveSchedulePermissions(
        DEVELOPER_UID,
        CENTER_ID,
        createUser("developer"),
        {
          ownerUid: OWNER_UID,
        }
      ),
    { code: "failed-precondition" }
  );
});

// ==================================================
// ROLES NO AUTORIZADOS
// ==================================================

const invalidRoles = [
  "patient",
  "client",
  "worker",
  "admin",
  "business",
  "professional",
  "OWNER",
  "DEVELOPER",
  "",
  null,
  undefined,
];

invalidRoles.forEach((role, index) => {
  test(`Rol no autorizado ${index + 1}`, () => {
    assert.throws(
      () =>
        resolveSchedulePermissions(
          DEVELOPER_UID,
          CENTER_ID,
          createUser(role),
          createCenter()
        ),
      { code: "permission-denied" }
    );
  });
});

// ==================================================
// DOCUMENTOS INEXISTENTES
// ==================================================

for (const value of [
  undefined,
  null,
  [],
  "invalid",
  123,
]) {
  test(`Documento de usuario inválido: ${JSON.stringify(value)}`, () => {
    assert.throws(
      () =>
        resolveSchedulePermissions(
          DEVELOPER_UID,
          CENTER_ID,
          value,
          createCenter()
        ),
      { code: "failed-precondition" }
    );
  });

  test(`Documento de centro inválido: ${JSON.stringify(value)}`, () => {
    assert.throws(
      () =>
        resolveSchedulePermissions(
          DEVELOPER_UID,
          CENTER_ID,
          createUser("developer"),
          value
        ),
      { code: "failed-precondition" }
    );
  });
}

// ==================================================
// PERMISOS DE ESCRITURA
// ==================================================

test("Owner puede modificar horarios", () => {
  assert.doesNotThrow(
    () => assertScheduleWriteAccess(
      ownerPermissions()
    )
  );
});

test("Developer antes de activación puede modificar horarios", () => {
  assert.doesNotThrow(
    () => assertScheduleWriteAccess(
      developerPermissions(false)
    )
  );
});

test("Developer después de activación no puede modificar horarios", () => {
  assert.throws(
    () => assertScheduleWriteAccess(
      developerPermissions(true)
    ),
    { code: "permission-denied" }
  );
});

const scheduleOperations = [
  "updateCenterWeeklySchedule",
  "createCenterSpecialSchedule",
  "updateCenterSpecialSchedule",
  "deleteCenterSpecialSchedule",
  "createCenterVacation",
  "updateCenterVacation",
  "deleteCenterVacation",
];

for (const operation of scheduleOperations) {
  test(`Política de escritura para ${operation}`, () => {
    assert.doesNotThrow(
      () => assertScheduleWriteAccess(
        ownerPermissions()
      )
    );

    assert.doesNotThrow(
      () => assertScheduleWriteAccess(
        developerPermissions(false)
      )
    );

    assert.throws(
      () => assertScheduleWriteAccess(
        developerPermissions(true)
      ),
      { code: "permission-denied" }
    );
  });
}

// ==================================================
// PERMISOS INCONSISTENTES
// ==================================================

const invalidWritePermissions = [
  undefined,
  null,
  {},
  [],
  {
    role: "developer",
    ownerActivated: true,
    canWriteSchedules: true,
  },
  {
    role: "owner",
    ownerActivated: false,
    canWriteSchedules: true,
  },
  {
    role: "admin",
    ownerActivated: true,
    canWriteSchedules: true,
  },
  {
    role: "developer",
    ownerActivated: "false",
    canWriteSchedules: true,
  },
  {
    role: "owner",
    ownerActivated: true,
    canWriteSchedules: "true",
  },
  {
    role: "owner",
    ownerActivated: true,
    canWriteSchedules: false,
  },
];

invalidWritePermissions.forEach((permissions, index) => {
  test(`Permiso de escritura inconsistente ${index + 1}`, () => {
    assert.throws(
      () => assertScheduleWriteAccess(permissions),
      { code: "permission-denied" }
    );
  });
});

// ==================================================
// PRIVACIDAD DE MOTIVOS
// ==================================================

const permissionScenarios = [
  {
    label: "Owner",
    permissions: ownerPermissions(),
    privateAccess: true,
  },
  {
    label: "Developer antes de activación",
    permissions: developerPermissions(false),
    privateAccess: true,
  },
  {
    label: "Developer después de activación",
    permissions: developerPermissions(true),
    privateAccess: false,
  },
];

for (const scenario of permissionScenarios) {
  test(`${scenario.label}: motivo de horario especial`, () => {
    assert.equal(
      serializeScheduleReason(
        "special",
        PRIVATE_REASON,
        scenario.permissions
      ),
      scenario.privateAccess
        ? PRIVATE_REASON
        : PUBLIC_SPECIAL_SCHEDULE_REASON
    );
  });

  test(`${scenario.label}: motivo de vacaciones`, () => {
    assert.equal(
      serializeScheduleReason(
        "vacation",
        PRIVATE_REASON,
        scenario.permissions
      ),
      scenario.privateAccess
        ? PRIVATE_REASON
        : PUBLIC_VACATION_REASON
    );
  });

  test(`${scenario.label}: horario semanal sin motivo`, () => {
    assert.equal(
      serializeScheduleReason(
        "weekly",
        PRIVATE_REASON,
        scenario.permissions
      ),
      ""
    );
  });

  test(`${scenario.label}: horario no configurado`, () => {
    assert.equal(
      serializeScheduleReason(
        "unconfigured",
        PRIVATE_REASON,
        scenario.permissions
      ),
      PUBLIC_UNCONFIGURED_REASON
    );
  });
}

// ==================================================
// MOTIVOS VACÍOS Y TEXTO LIBRE
// ==================================================

const reasons = [
  "",
  " ",
  "Festivo nacional",
  "Consulta médica personal",
  "Vacaciones familiares",
  "Información confidencial",
  "Motivo con tildes: revisión médica",
  "Primera línea\nSegunda línea",
  "🔒 Información privada",
];

for (const reason of reasons) {
  for (const source of ["special", "vacation"]) {
    test(`Owner conserva motivo ${source}: ${JSON.stringify(reason)}`, () => {
      assert.equal(
        serializeScheduleReason(
          source,
          reason,
          ownerPermissions()
        ),
        reason
      );
    });

    test(`Developer previo conserva motivo ${source}: ${JSON.stringify(reason)}`, () => {
      assert.equal(
        serializeScheduleReason(
          source,
          reason,
          developerPermissions(false)
        ),
        reason
      );
    });

    test(`Developer restringido recibe etiqueta ${source}: ${JSON.stringify(reason)}`, () => {
      assert.equal(
        serializeScheduleReason(
          source,
          reason,
          developerPermissions(true)
        ),
        source === "special"
          ? PUBLIC_SPECIAL_SCHEDULE_REASON
          : PUBLIC_VACATION_REASON
      );
    });
  }
}

// ==================================================
// PRIVACIDAD ANTE PERMISOS INCONSISTENTES
// ==================================================

const invalidReadPermissions = [
  undefined,
  null,
  {},
  [],
  {
    role: "developer",
    ownerActivated: true,
    canReadPrivateReasons: true,
  },
  {
    role: "owner",
    ownerActivated: false,
    canReadPrivateReasons: true,
  },
  {
    role: "admin",
    ownerActivated: true,
    canReadPrivateReasons: true,
  },
  {
    role: "developer",
    ownerActivated: "false",
    canReadPrivateReasons: true,
  },
  {
    role: "owner",
    ownerActivated: true,
    canReadPrivateReasons: "true",
  },
  {
    role: "owner",
    ownerActivated: true,
    canReadPrivateReasons: false,
  },
];

invalidReadPermissions.forEach((permissions, index) => {
  for (const source of ["special", "vacation"]) {
    test(`Privacidad ${source} con permiso inconsistente ${index + 1}`, () => {
      assert.equal(
        serializeScheduleReason(
          source,
          PRIVATE_REASON,
          permissions
        ),
        source === "special"
          ? PUBLIC_SPECIAL_SCHEDULE_REASON
          : PUBLIC_VACATION_REASON
      );
    });
  }
});

// ==================================================
// ORÍGENES INVÁLIDOS
// ==================================================

const invalidSources = [
  undefined,
  null,
  "",
  "holiday",
  "closed",
  "SPECIAL",
  "unknown",
  123,
  {},
  [],
];

invalidSources.forEach((source, index) => {
  test(`Origen inválido ${index + 1}`, () => {
    assert.throws(
      () => serializeScheduleReason(
        source,
        PRIVATE_REASON,
        ownerPermissions()
      ),
      { code: "failed-precondition" }
    );
  });
});

// ==================================================
// MOTIVOS INVÁLIDOS
// ==================================================

const invalidReasons = [
  undefined,
  null,
  123,
  true,
  false,
  {},
  [],
];

invalidReasons.forEach((reason, index) => {
  for (const source of [
    "weekly",
    "special",
    "vacation",
    "unconfigured",
  ]) {
    test(`Motivo inválido ${index + 1}: ${source}`, () => {
      assert.throws(
        () => serializeScheduleReason(
          source,
          reason,
          ownerPermissions()
        ),
        { code: "failed-precondition" }
      );
    });
  }
});

// ==================================================
// INMUTABILIDAD Y REEVALUACIÓN
// ==================================================

test("Serializar no modifica los permisos originales", () => {
  const permissions = Object.freeze(
    developerPermissions(true)
  );

  const before = { ...permissions };

  serializeScheduleReason(
    "special",
    PRIVATE_REASON,
    permissions
  );

  serializeScheduleReason(
    "vacation",
    PRIVATE_REASON,
    permissions
  );

  assert.deepEqual(permissions, before);
});

test("Resolver permisos no modifica usuario ni centro", () => {
  const user = Object.freeze(
    createUser("developer", {
      roles: Object.freeze(["developer"]),
    })
  );

  const center = Object.freeze(
    createCenter()
  );

  const beforeUser = JSON.stringify(user);
  const beforeCenter = JSON.stringify(center);

  resolveSchedulePermissions(
    DEVELOPER_UID,
    CENTER_ID,
    user,
    center
  );

  assert.equal(JSON.stringify(user), beforeUser);
  assert.equal(JSON.stringify(center), beforeCenter);
});

test("La activación protege los motivos en consultas posteriores", () => {
  const center = createCenter({
    ownerActivated: false,
  });

  const user = createUser("developer");

  const before = resolveSchedulePermissions(
    DEVELOPER_UID,
    CENTER_ID,
    user,
    center
  );

  assert.equal(
    serializeScheduleReason(
      "vacation",
      PRIVATE_REASON,
      before
    ),
    PRIVATE_REASON
  );

  center.ownerActivated = true;

  const after = resolveSchedulePermissions(
    DEVELOPER_UID,
    CENTER_ID,
    user,
    center
  );

  assert.equal(
    serializeScheduleReason(
      "vacation",
      PRIVATE_REASON,
      after
    ),
    PUBLIC_VACATION_REASON
  );

  assert.throws(
    () => assertScheduleWriteAccess(after),
    { code: "permission-denied" }
  );
});
