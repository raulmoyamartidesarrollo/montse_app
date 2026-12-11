const test = require('node:test');
const assert = require('node:assert/strict');

const {
  getCenterAvailabilityLockRef,
  getCenterAvailabilitySyncRef,
  validateAvailabilityLockRevision,
  readCenterAvailabilityLock,
  updateCenterAvailabilityLock,
} = require('../lib/schedules/availabilityLock.js');

// ==================================================
// REFERENCIAS SIMULADAS
// ==================================================

function createCenterRef() {
  return {
    collection(collectionName) {
      return {
        doc(documentName) {
          return {
            path:
              'centers/montse-main/' +
              collectionName +
              '/' +
              documentName,
          };
        },
      };
    },
  };
}

function createTransaction(snapshot) {
  const reads = [];
  const writes = [];

  return {
    reads,
    writes,

    async get(ref) {
      reads.push(ref);
      return snapshot;
    },

    set(ref, data, options) {
      writes.push({
        ref,
        data,
        options,
      });
    },
  };
}

// ==================================================
// REFERENCIA FIRESTORE
// ==================================================

test('Genera la ruta correcta del bloqueo', () => {
  const ref = getCenterAvailabilityLockRef(
    createCenterRef()
  );

  assert.equal(
    ref.path,
    'centers/montse-main/scheduleLocks/availability'
  );
});

// ==================================================
// VALIDACIÓN DE REVISIONES
// ==================================================

test('Un bloqueo inexistente comienza en revisión 0', () => {
  assert.equal(
    validateAvailabilityLockRevision(false, undefined),
    0
  );
});

test('Acepta la revisión inicial almacenada', () => {
  assert.equal(
    validateAvailabilityLockRevision(true, {
      revision: 1,
    }),
    1
  );
});

test('Acepta una revisión existente', () => {
  assert.equal(
    validateAvailabilityLockRevision(true, {
      revision: 150,
    }),
    150
  );
});

const invalidRevisions = [
  undefined,
  null,
  '1',
  0,
  -1,
  1.5,
  NaN,
  Infinity,
  Number.MAX_SAFE_INTEGER,
  Number.MAX_SAFE_INTEGER + 1,
];

for (const revision of invalidRevisions) {
  test(`Rechaza la revisión inválida: ${String(revision)}`, () => {
    assert.throws(
      () => validateAvailabilityLockRevision(
        true,
        { revision }
      ),
      { code: 'failed-precondition' }
    );
  });
}

test('Rechaza un documento sin revisión', () => {
  assert.throws(
    () => validateAvailabilityLockRevision(true, {}),
    { code: 'failed-precondition' }
  );
});

test('Rechaza un documento nulo', () => {
  assert.throws(
    () => validateAvailabilityLockRevision(true, null),
    { code: 'failed-precondition' }
  );
});

test('Rechaza un documento que sea un array', () => {
  assert.throws(
    () => validateAvailabilityLockRevision(true, []),
    { code: 'failed-precondition' }
  );
});

// ==================================================
// LECTURA DEL BLOQUEO
// ==================================================

test('Lee un bloqueo que todavía no existe', async () => {
  const transaction = createTransaction({
    exists: false,
    data: () => undefined,
  });

  const lock = await readCenterAvailabilityLock(
    transaction,
    createCenterRef()
  );

  assert.equal(lock.revision, 0);
  assert.equal(transaction.reads.length, 1);
  assert.equal(transaction.writes.length, 0);
});

test('Lee la revisión actual del bloqueo', async () => {
  const transaction = createTransaction({
    exists: true,
    data: () => ({
      revision: 25,
    }),
  });

  const lock = await readCenterAvailabilityLock(
    transaction,
    createCenterRef()
  );

  assert.equal(lock.revision, 25);
  assert.equal(transaction.reads.length, 1);
  assert.equal(transaction.writes.length, 0);
});

test('Rechaza un bloqueo almacenado incorrectamente', async () => {
  const transaction = createTransaction({
    exists: true,
    data: () => ({
      revision: -10,
    }),
  });

  await assert.rejects(
    () => readCenterAvailabilityLock(
      transaction,
      createCenterRef()
    ),
    { code: 'failed-precondition' }
  );

  assert.equal(transaction.writes.length, 0);
});

// ==================================================
// ACTUALIZACIÓN DEL BLOQUEO
// ==================================================

test('Crea la primera revisión del bloqueo', () => {
  const transaction = createTransaction();

  const ref = getCenterAvailabilityLockRef(
    createCenterRef()
  );

  updateCenterAvailabilityLock(
    transaction,
    {
      ref,
      synchronizationRef:
        getCenterAvailabilitySyncRef(
          createCenterRef()
        ),
      revision: 0,
    },
    'owner-test'
  );

  assert.equal(transaction.writes.length, 2);

  const write = transaction.writes[0];

  assert.equal(write.ref.path, ref.path);
  assert.equal(write.data.revision, 1);
  assert.equal(write.data.updatedBy, 'owner-test');
  assert.ok(write.data.updatedAt);
  assert.deepEqual(write.options, { merge: true });
});

test('Incrementa una revisión existente', () => {
  const transaction = createTransaction();

  const ref = getCenterAvailabilityLockRef(
    createCenterRef()
  );

  updateCenterAvailabilityLock(
    transaction,
    {
      ref,
      synchronizationRef:
        getCenterAvailabilitySyncRef(
          createCenterRef()
        ),
      revision: 25,
    },
    'owner-test'
  );

  assert.equal(
    transaction.writes[0].data.revision,
    26
  );
});

for (const revision of [
  -1,
  1.5,
  NaN,
  Infinity,
  Number.MAX_SAFE_INTEGER,
]) {
  test(`Impide actualizar una revisión inválida: ${revision}`, () => {
    const transaction = createTransaction();

    assert.throws(
      () => updateCenterAvailabilityLock(
        transaction,
        {
          ref: getCenterAvailabilityLockRef(
            createCenterRef()
          ),
          synchronizationRef:
            getCenterAvailabilitySyncRef(
              createCenterRef()
            ),
          revision,
        },
        'owner-test'
      ),
      { code: 'failed-precondition' }
    );

    assert.equal(transaction.writes.length, 0);
  });
}

for (const uid of ['', '   ', null, undefined, 123]) {
  test(`Rechaza un usuario inválido: ${String(uid)}`, () => {
    const transaction = createTransaction();

    assert.throws(
      () => updateCenterAvailabilityLock(
        transaction,
        {
          ref: getCenterAvailabilityLockRef(
            createCenterRef()
          ),
          synchronizationRef:
            getCenterAvailabilitySyncRef(
              createCenterRef()
            ),
          revision: 1,
        },
        uid
      ),
      { code: 'invalid-argument' }
    );

    assert.equal(transaction.writes.length, 0);
  });
}

// ==================================================
// CICLO COMPLETO
// ==================================================

test('Lee e incrementa el bloqueo en la misma transacción', async () => {
  const transaction = createTransaction({
    exists: true,
    data: () => ({
      revision: 100,
    }),
  });

  const lock = await readCenterAvailabilityLock(
    transaction,
    createCenterRef()
  );

  updateCenterAvailabilityLock(
    transaction,
    lock,
    'owner-test'
  );

  assert.equal(transaction.reads.length, 1);
  assert.equal(transaction.writes.length, 2);

  assert.equal(
    transaction.writes[0].data.revision,
    101
  );

  assert.equal(
    transaction.reads[0].path,
    transaction.writes[0].ref.path
  );
});
