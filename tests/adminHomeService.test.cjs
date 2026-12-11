const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const {
  ownerResponse,
  developerResponse,
} = require("./helpers/adminHomeFixtures.cjs");

const buildDir = process.env.ADMIN_HOME_TEST_BUILD_DIR;

assert.ok(
  buildDir,
  "Ejecutar mediante npm run test:frontend"
);

const validation = require(
  path.join(
    buildDir,
    "utils/adminHomeValidation.js"
  )
);

const sourcePath = path.resolve(
  __dirname,
  "../src/services/adminHome.ts"
);

const compiled = ts.transpileModule(
  fs.readFileSync(sourcePath, "utf8"),
  {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  }
).outputText;

const firebaseInstance = {};

function setup(data, error = null) {
  const calls = [];
  const registrations = [];
  const validations = [];

  const module = { exports: {} };

  function mockRequire(name) {

    if (name === "../utils/performanceMonitor") {

      const monitorSource = fs.readFileSync(
        path.resolve(
          __dirname,
          "../src/utils/performanceMonitor.ts"
        ),
        "utf8"
      );

      const monitorCompiled = ts.transpileModule(
        monitorSource,
        {
          compilerOptions: {
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.CommonJS,
          },
        }
      ).outputText;

      const monitorModule = {
        exports: {},
      };

      const monitorFactory = vm.runInThisContext(
        "(function(module, exports) {" +
          monitorCompiled +
          "\n})"
      );

      monitorFactory(
        monitorModule,
        monitorModule.exports
      );

      return monitorModule.exports;
    }

    switch (name) {

      case "firebase/functions":
        return {
          httpsCallable(instance, callableName) {
            registrations.push({
              instance,
              callableName,
            });

            return async (input) => {
              calls.push({
                name: callableName,
                input,
              });

              if (error) {
                throw error;
              }

              return { data };
            };
          },
        };

      case "./centerAppointments":
        return {
          async getCenterAppointments(input) {
            return {
              success: true,
              timezone: "Europe/Madrid",
              ...input,
              appointments: [],
            };
          },
        };

      case "../lib/firebase":
        return {
          functions: firebaseInstance,
        };

      case "../utils/adminHomeValidation":
        return {
          validateAdminHomeResponse(value) {
            validations.push(value);

            return validation
              .validateAdminHomeResponse(value);
          },
        };

      default:
        throw new Error(
          `Dependencia no simulada: ${name}`
        );
    }
  }

  const execute = vm.runInThisContext(
    `(function(require, module, exports) {
      ${compiled}
    })`,
    { filename: sourcePath }
  );

  execute(
    mockRequire,
    module,
    module.exports
  );

  return {
    calls,
    registrations,
    validations,
    query: module.exports.getAdminHome,
  };
}

test("Registra Cloud Function correcta", () => {
  const mock = setup(ownerResponse());

  assert.equal(mock.registrations.length, 2);

  assert.equal(
    mock.registrations[1].callableName,
    "getAdminHomeV2"
  );

  assert.equal(
    mock.registrations[0].callableName,
    "getAdminHome"
  );

  assert.equal(
    mock.registrations[0].instance,
    firebaseInstance
  );
});

test("No consulta Firebase al importar servicio", () => {
  const mock = setup(ownerResponse());

  assert.deepEqual(mock.calls, []);
  assert.deepEqual(mock.validations, []);
});

test("Envia exclusivamente objeto vacio", async () => {
  const mock = setup(ownerResponse());

  await mock.query();

  assert.deepEqual(mock.calls, [
    {
      name: "getAdminHome",
      input: {},
    },
  ]);
});

test("Valida respuesta owner", async () => {
  const data = ownerResponse();
  const mock = setup(data);

  assert.deepEqual(await mock.query(), data);
  assert.equal(mock.validations.length, 1);
  assert.equal(mock.validations[0], data);
});

test("Valida respuesta developer", async () => {
  const data = developerResponse();
  const mock = setup(data);

  assert.deepEqual(await mock.query(), data);
});

test("Acepta agenda vacia", async () => {
  const data = ownerResponse();

  data.upcoming.appointments = [];

  const mock = setup(data);

  assert.deepEqual(
    (await mock.query()).upcoming.appointments,
    []
  );
});

test("Rechaza respuesta incorrecta", async () => {
  const mock = setup({ success: false });

  await assert.rejects(
    () => mock.query(),
    /La respuesta de Inicio no es válida/
  );
});

test("Rechaza campos inesperados en citas", async () => {
  const data = ownerResponse();

  data.upcoming.appointments[0].notes = "test";

  const mock = setup(data);

  await assert.rejects(
    () => mock.query(),
    /La respuesta de Inicio no es válida/
  );
});

for (const code of [
  "functions/permission-denied",
  "functions/unauthenticated",
  "functions/unavailable",
  "functions/internal",
  "functions/resource-exhausted",
]) {
  test(`Propaga error original: ${code}`, async () => {
    const error = Object.assign(
      new Error("Error simulado"),
      { code }
    );

    const mock = setup(undefined, error);

    await assert.rejects(
      () => mock.query(),
      received => received === error
    );

    assert.equal(mock.validations.length, 0);
  });
}

test("No modifica respuesta original", async () => {
  const data = ownerResponse();
  const original = structuredClone(data);

  const mock = setup(data);
  const result = await mock.query();

  assert.deepEqual(data, original);
  assert.notEqual(result, data);
  assert.notEqual(result.metrics, data.metrics);
});

test("No conserva resultados entre llamadas", async () => {
  const mock = setup(ownerResponse());

  await mock.query();
  await mock.query();

  assert.equal(mock.calls.length, 2);
  assert.equal(mock.validations.length, 2);
});
