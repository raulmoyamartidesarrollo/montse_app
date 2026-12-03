const test = require('node:test');
const assert = require('node:assert/strict');

const { createHash } = require('node:crypto');
const { Timestamp } = require('firebase-admin/firestore');

const {
  createPatient,
  prepareClientCreation,
} = require('../lib/clients/clientCreation.js');

const {
  generatePatientLinkCode,
  PATIENT_LINK_CODE_EXPIRY_MS,
} = require('../lib/clients/clientLinkingCode.js');

const {
  createFirestoreMock,
  OWNER_UID,
  DEVELOPER_UID,
  NOW,
} = require('./helpers/appointmentFirestoreMock.cjs');

const BASE_CLIENT = {
  name: 'María',
  surname: 'García',
  phone: '600123456',
  email: 'maria@example.com',
};

function freezeClock(t) {
  t.mock.timers.enable({
    apis: ['Date'],
    now: NOW,
  });
}

function createManual(mock, input = BASE_CLIENT) {
  return mock.runOperation(createPatient, input);
}

// ==================================================
// GENERACIÓN DE CÓDIGOS
// ==================================================

test('Genera un código con el formato esperado', () => {
  const result = generatePatientLinkCode();

  assert.match(
    result.code,
    /^[ABCDEFGHJKLMNPQRSTUVWXYZ]{3}[0-9]{4}$/
  );

  assert.match(result.codeHash, /^[a-f0-9]{64}$/);

  assert.equal(
    result.codeHash,
    createHash('sha256')
      .update(result.code)
      .digest('hex')
  );
});

test('El código caduca a los siete días', () => {
  assert.equal(
    PATIENT_LINK_CODE_EXPIRY_MS,
    7 * 24 * 60 * 60 * 1000
  );
});

// ==================================================
// CREACIÓN CONVENCIONAL
// ==================================================

test('El propietario puede crear un paciente real', async (t) => {
  freezeClock(t);

  const mock = createFirestoreMock({
    clientMissing: true,
  });

  const result = await createManual(mock);

  assert.equal(result.success, true);
  assert.ok(result.clientId);
  assert.ok(result.linkingCode);

  const clients = mock.list('clients');

  assert.equal(clients.length, 1);

  const client = clients[0].data;

  assert.equal(client.name, BASE_CLIENT.name);
  assert.equal(client.surname, BASE_CLIENT.surname);
  assert.equal(client.phone, BASE_CLIENT.phone);
  assert.equal(client.email, BASE_CLIENT.email);

  assert.equal(client.status, 'active');
  assert.equal(client.source, 'manual');
  assert.equal(client.isTest, false);
  assert.equal(client.userId, null);
  assert.equal(client.createdBy, OWNER_UID);

  assert.equal(client.linking.status, 'pending');
  assert.equal(client.linking.usedAt, null);
  assert.equal(client.linking.usedBy, null);
});

test('El desarrollador crea únicamente pacientes de prueba', async (t) => {
  freezeClock(t);

  const mock = createFirestoreMock({
    uid: DEVELOPER_UID,
    clientMissing: true,
  });

  await createManual(mock);

  const client = mock.list('clients')[0].data;

  assert.equal(client.isTest, true);
  assert.equal(client.createdBy, DEVELOPER_UID);
});

test('Normaliza los datos administrativos', async (t) => {
  freezeClock(t);

  const mock = createFirestoreMock({
    clientMissing: true,
  });

  await createManual(mock, {
    name: '  María  ',
    surname: '  García  ',
    phone: ' 600123456 ',
    email: ' MARIA@EXAMPLE.COM ',
  });

  const client = mock.list('clients')[0].data;

  assert.equal(client.name, 'María');
  assert.equal(client.surname, 'García');
  assert.equal(client.phone, '600123456');
  assert.equal(client.email, 'maria@example.com');
});

test('Permite un correo electrónico vacío', async (t) => {
  freezeClock(t);

  const mock = createFirestoreMock({
    clientMissing: true,
  });

  await createManual(mock, {
    ...BASE_CLIENT,
    email: '',
  });

  assert.equal(
    mock.list('clients')[0].data.email,
    ''
  );
});

// ==================================================
// VINCULACIÓN
// ==================================================

test('Almacena únicamente el hash del código', async (t) => {
  freezeClock(t);

  const mock = createFirestoreMock({
    clientMissing: true,
  });

  const result = await createManual(mock);

  const client = mock.list('clients')[0].data;
  const codes = mock.list('patientLinkCodes');

  assert.equal(codes.length, 1);

  const expectedHash = createHash('sha256')
    .update(result.linkingCode)
    .digest('hex');

  assert.equal(client.linking.codeHash, expectedHash);
  assert.equal(codes[0].id, expectedHash);

  assert.equal(
    codes[0].data.clientId,
    result.clientId
  );

  assert.equal(codes[0].data.status, 'pending');

  assert.equal(
    JSON.stringify(client).includes(result.linkingCode),
    false
  );

  assert.equal(
    JSON.stringify(codes[0]).includes(result.linkingCode),
    false
  );
});

test('Registra correctamente la caducidad', async (t) => {
  freezeClock(t);

  const mock = createFirestoreMock({
    clientMissing: true,
  });

  await createManual(mock);

  const client = mock.list('clients')[0].data;
  const code = mock.list('patientLinkCodes')[0].data;

  assert.ok(client.linking.expiresAt instanceof Timestamp);

  assert.equal(
    client.linking.expiresAt.toMillis(),
    NOW.getTime() + PATIENT_LINK_CODE_EXPIRY_MS
  );

  assert.equal(
    code.expiresAt.toMillis(),
    client.linking.expiresAt.toMillis()
  );
});

test('Crea paciente y código en una única transacción', async (t) => {
  freezeClock(t);

  const mock = createFirestoreMock({
    clientMissing: true,
  });

  await createManual(mock);

  assert.equal(mock.transactions.length, 1);

  const writes = mock.transactions[0].writes;

  assert.equal(writes.length, 2);

  assert.equal(writes[0].type, 'create');
  assert.equal(writes[1].type, 'create');

  assert.match(writes[0].ref.path, /\/clients\//);
  assert.match(writes[1].ref.path, /\/patientLinkCodes\//);
});

// ==================================================
// VALIDACIÓN
// ==================================================

for (const overrides of [
  { name: '' },
  { name: '   ' },
  { name: null },
  { name: 'a'.repeat(101) },
  { surname: '' },
  { phone: '' },
  { phone: 'abc' },
  { email: 'correo-invalido' },
  { isTest: false },
  { userId: 'other-user' },
  { status: 'active' },
]) {
  test(
    `Rechaza datos inválidos: ${JSON.stringify(overrides)}`,
    async (t) => {
      freezeClock(t);

      const mock = createFirestoreMock({
        clientMissing: true,
      });

      await assert.rejects(
        () => createManual(mock, {
          ...BASE_CLIENT,
          ...overrides,
        }),
        { code: 'invalid-argument' }
      );

      assert.equal(mock.list('clients').length, 0);
      assert.equal(mock.list('patientLinkCodes').length, 0);
      assert.equal(mock.transactions[0].writes.length, 0);
    }
  );
}

// ==================================================
// PERMISOS
// ==================================================

for (const options of [
  { user: { roles: ['patient'] } },
  { user: { centerId: 'other-center' } },
  { center: { ownerActivated: false } },
  { center: { ownerUid: 'other-owner' } },
]) {
  test(
    `Rechaza permisos inválidos: ${JSON.stringify(options)}`,
    async (t) => {
      freezeClock(t);

      const mock = createFirestoreMock({
        clientMissing: true,
        ...options,
      });

      await assert.rejects(
        () => createManual(mock),
        { code: 'permission-denied' }
      );

      assert.equal(mock.list('clients').length, 0);
      assert.equal(mock.list('patientLinkCodes').length, 0);
      assert.equal(mock.transactions[0].writes.length, 0);
    }
  );
}

// ==================================================
// PREPARACIÓN SIN ESCRITURAS
// ==================================================

test('Preparar un paciente no crea documentos', async (t) => {
  freezeClock(t);

  const mock = createFirestoreMock({
    clientMissing: true,
  });

  const prepared = await mock.runOperation(
    async (
      transaction,
      centerRef,
      userRef,
      uid,
      centerId,
      input
    ) => {
      const [user, center] = await Promise.all([
        transaction.get(userRef),
        transaction.get(centerRef),
      ]);

      return prepareClientCreation(
        transaction,
        centerRef,
        uid,
        centerId,
        user.data(),
        center.data(),
        input,
        'manual'
      );
    },
    BASE_CLIENT
  );

  assert.ok(prepared.clientRef.id);
  assert.ok(prepared.linking.code);

  assert.equal(mock.list('clients').length, 0);
  assert.equal(mock.list('patientLinkCodes').length, 0);
  assert.equal(mock.transactions[0].writes.length, 0);
});

test('Permite pacientes diferentes con el mismo nombre', async (t) => {
  freezeClock(t);

  const mock = createFirestoreMock({
    clientMissing: true,
  });

  const first = await createManual(mock);
  const second = await createManual(mock);

  assert.notEqual(first.clientId, second.clientId);

  assert.equal(mock.list('clients').length, 2);
  assert.equal(mock.list('patientLinkCodes').length, 2);
});
