const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const {
  createSharedRequests,
} = require(
  path.join(
    process.env.ADMIN_HOME_TEST_BUILD_DIR,
    "utils/sharedRequests.js"
  )
);

test("Shared requests: comparte peticiones identicas", async () => {

  const requests = createSharedRequests();

  let calls = 0;

  const operation = async () => {
    calls += 1;
    return "resultado";
  };

  const first = requests.run("same", operation);
  const second = requests.run("same", operation);

  assert.equal(first, second);

  assert.deepEqual(
    await Promise.all([first, second]),
    ["resultado", "resultado"]
  );

  assert.equal(calls, 1);
});

test("Shared requests: intervalos independientes", async () => {

  const requests = createSharedRequests();

  let calls = 0;

  const operation = async () => {
    calls += 1;
    return true;
  };

  await Promise.all([
    requests.run("day-1", operation),
    requests.run("day-2", operation),
  ]);

  assert.equal(calls, 2);
});

test("Shared requests: usuarios independientes", async () => {

  const requests = createSharedRequests();

  let calls = 0;

  const operation = async () => {
    calls += 1;
    return true;
  };

  await Promise.all([
    requests.run("owner:day", operation),
    requests.run("developer:day", operation),
  ]);

  assert.equal(calls, 2);
});

test("Shared requests: generaciones independientes", async () => {

  const requests = createSharedRequests();

  let calls = 0;

  const operation = async () => {
    calls += 1;
    return true;
  };

  await Promise.all([
    requests.run("day:generation-1", operation),
    requests.run("day:generation-2", operation),
  ]);

  assert.equal(calls, 2);
});

test("Shared requests: elimina peticiones completadas", async () => {

  const requests = createSharedRequests();

  await requests.run("day", async () => true);

  assert.equal(requests.size(), 0);
});

test("Shared requests: permite consultar nuevamente", async () => {

  const requests = createSharedRequests();

  let calls = 0;

  const operation = async () => {
    calls += 1;
    return calls;
  };

  assert.equal(
    await requests.run("day", operation),
    1
  );

  assert.equal(
    await requests.run("day", operation),
    2
  );
});

test("Shared requests: propaga errores", async () => {

  const requests = createSharedRequests();

  const error = new Error("Firebase error");

  const operation = async () => {
    throw error;
  };

  const first = requests.run("day", operation);
  const second = requests.run("day", operation);

  const results = await Promise.allSettled([
    first,
    second,
  ]);

  assert.equal(results[0].reason, error);
  assert.equal(results[1].reason, error);
  assert.equal(requests.size(), 0);
});

test("Shared requests: permite reintentar tras error", async () => {

  const requests = createSharedRequests();

  await assert.rejects(
    requests.run("day", async () => {
      throw new Error("error");
    })
  );

  assert.equal(
    await requests.run("day", async () => "ok"),
    "ok"
  );
});

test("Shared requests: controla errores sincronicos", async () => {

  const requests = createSharedRequests();

  await assert.rejects(
    requests.run("day", () => {
      throw new Error("sync error");
    })
  );

  assert.equal(requests.size(), 0);
});

test("Shared requests: permite limpiar peticiones", async () => {

  const requests = createSharedRequests();

  const request = requests.run(
    "day",
    async () => true
  );

  assert.equal(requests.size(), 1);

  requests.clear();

  assert.equal(requests.size(), 0);

  await request;
});

test("Shared requests: respuesta antigua no elimina nueva", async () => {

  const requests = createSharedRequests();

  let resolveFirst;
  let resolveSecond;

  const first = requests.run(
    "day",
    () => new Promise((resolve) => {
      resolveFirst = resolve;
    })
  );

  await Promise.resolve();

  requests.clear();

  const second = requests.run(
    "day",
    () => new Promise((resolve) => {
      resolveSecond = resolve;
    })
  );

  await Promise.resolve();

  resolveFirst("old");

  await first;

  assert.equal(requests.size(), 1);

  resolveSecond("new");

  assert.equal(await second, "new");
  assert.equal(requests.size(), 0);
});
