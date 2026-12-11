const test = require('node:test');
const assert = require('node:assert/strict');

const {
  FieldValue,
} = require('firebase-admin/firestore');

const {
  getCenterAvailabilitySyncRef,
  readCenterAvailabilityLock,
  updateCenterAvailabilityLock,
} = require('../lib/schedules/availabilityLock.js');

const CENTER_PATH = 'centers/montse-main';

function createCenterRef() {
  return {
    collection(collectionName) {
      return {
        doc(documentName) {
          return {
            path:
              `${CENTER_PATH}/${collectionName}/${documentName}`,
          };
        },
      };
    },
  };
}

function createTransaction(revision) {

  const reads = [];
  const writes = [];

  return {

    reads,
    writes,

    async get(ref) {

      reads.push(ref);

      return {
        exists: revision !== undefined,

        data: () =>
          revision === undefined
            ? undefined
            : { revision },
      };
    },

    set(ref, data, options) {

      assert.ok(ref);
      assert.equal(typeof ref.path, 'string');

      writes.push({
        ref,
        data,
        options,
      });

      return this;
    },
  };
}

async function execute(revision, uid = 'owner-test') {

  const transaction =
    createTransaction(revision);

  const lock =
    await readCenterAvailabilityLock(
      transaction,
      createCenterRef()
    );

  updateCenterAvailabilityLock(
    transaction,
    lock,
    uid
  );

  return transaction;
}

test('Sync: ruta correcta del documento', () => {

  const ref = getCenterAvailabilitySyncRef(
    createCenterRef()
  );

  assert.equal(
    ref.path,
    `${CENTER_PATH}/synchronization/availability`
  );
});

test('Sync: crea revision inicial', async () => {

  const transaction = await execute(undefined);

  assert.equal(transaction.writes.length, 2);

  for (const write of transaction.writes) {
    assert.equal(write.data.revision, 1);
  }
});

test('Sync: incrementa revision existente', async () => {

  const transaction = await execute(25);

  for (const write of transaction.writes) {
    assert.equal(write.data.revision, 26);
  }
});

test('Sync: ambos documentos tienen la misma revision', async () => {

  const transaction = await execute(150);

  const [lock, sync] = transaction.writes;

  assert.equal(
    lock.data.revision,
    sync.data.revision
  );
});

test('Sync: ambos documentos usan timestamp del servidor', async () => {

  const transaction = await execute(10);

  for (const write of transaction.writes) {

    assert.ok(
      write.data.updatedAt.isEqual(
        FieldValue.serverTimestamp()
      )
    );
  }
});

test('Sync: no expone identificador del responsable', async () => {

  const transaction = await execute(10);

  const [lock, sync] = transaction.writes;

  assert.equal(
    lock.data.updatedBy,
    'owner-test'
  );

  assert.equal(
    Object.hasOwn(sync.data, 'updatedBy'),
    false
  );
});

test('Sync: contiene exclusivamente los campos permitidos', async () => {

  const transaction = await execute(10);

  const sync = transaction.writes[1];

  assert.deepEqual(
    Object.keys(sync.data).sort(),
    ['revision', 'updatedAt']
  );
});

test('Sync: conserva escritura merge del bloqueo interno', async () => {

  const transaction = await execute(10);

  assert.deepEqual(
    transaction.writes[0].options,
    { merge: true }
  );
});

test('Sync: reemplaza completamente el documento publico', async () => {

  const transaction = await execute(10);

  assert.equal(
    transaction.writes[1].options,
    undefined
  );
});

test('Sync: no realiza lecturas adicionales', async () => {

  const transaction = await execute(10);

  assert.equal(transaction.reads.length, 1);

  assert.equal(
    transaction.reads[0].path,
    `${CENTER_PATH}/scheduleLocks/availability`
  );
});

test('Sync: escribe ambos documentos en la misma transaccion', async () => {

  const transaction = await execute(10);

  assert.deepEqual(
    transaction.writes.map(write => write.ref.path),
    [
      `${CENTER_PATH}/scheduleLocks/availability`,
      `${CENTER_PATH}/synchronization/availability`,
    ]
  );
});

test('Sync: usuario invalido no genera escrituras', async () => {

  const transaction = createTransaction(10);

  const lock = await readCenterAvailabilityLock(
    transaction,
    createCenterRef()
  );

  assert.throws(
    () => updateCenterAvailabilityLock(
      transaction,
      lock,
      ''
    ),
    { code: 'invalid-argument' }
  );

  assert.equal(transaction.writes.length, 0);
});

test('Sync: revision almacenada invalida no genera escrituras', async () => {

  const transaction = createTransaction(-1);

  await assert.rejects(
    () => readCenterAvailabilityLock(
      transaction,
      createCenterRef()
    ),
    { code: 'failed-precondition' }
  );

  assert.equal(transaction.writes.length, 0);
});
