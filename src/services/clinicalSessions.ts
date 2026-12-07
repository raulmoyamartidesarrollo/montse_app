import { httpsCallable } from 'firebase/functions';

import { functions } from '../lib/firebase';

/**
 * Representa una sesión de fisioterapia
 * asociada a un episodio clínico.
 */
export interface ClinicalSession {
  sessionId: string;
  episodeId: string;
  clientId: string;

  // Cita asociada. Null para sesiones independientes.
  appointmentId: string | null;

  // Fecha en formato YYYY-MM-DD.
  sessionDate: string;

  // Escala visual analógica del dolor (0-10).
  painLevel: number | null;

  // Información clínica.
  symptoms: string;
  treatment: string;
  exercises: string;
  evolution: string;

  // Profesional responsable.
  professionalId: string;

  // Auditoría.
  createdBy: string;
  updatedBy: string;

  createdAt: string | null;
  updatedAt: string | null;
}

/**
 * Datos necesarios para registrar
 * una nueva sesión de fisioterapia.
 */
export interface CreateClinicalSessionInput {
  clientId: string;
  episodeId: string;

  requestId?: string;

  appointmentId?: string;

  sessionDate: string;
  painLevel: number;

  symptoms: string;
  treatment: string;
  exercises: string;
  evolution: string;
}

/**
 * Respuesta al crear una sesión.
 */
export interface CreateClinicalSessionResponse {
  success: boolean;
  clientId: string;
  episodeId: string;
  sessionId: string;
  alreadyCreated?: boolean;
}

/**
 * Respuesta al consultar sesiones.
 */
interface GetClinicalSessionsResponse {
  success: boolean;
  clientId: string;
  episodeId: string;
  sessions: ClinicalSession[];
}

/**
 * Registra una sesión de fisioterapia
 * dentro de un episodio clínico abierto.
 *
 * La validación de permisos y datos
 * se realiza en Cloud Functions.
 */
export async function createPatientClinicalSession(
  input: CreateClinicalSessionInput
): Promise<CreateClinicalSessionResponse> {
  const callable = httpsCallable<
    CreateClinicalSessionInput,
    CreateClinicalSessionResponse
  >(functions, 'createPatientClinicalSession');

  const response = await callable(input);

  if (!response.data.success) {
    throw new Error(
      'No se ha podido registrar la sesión clínica.'
    );
  }

  const result = response.data;

  if (
    result.success !== true ||
    result.clientId !== input.clientId ||
    result.episodeId !== input.episodeId ||
    typeof result.sessionId !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(result.sessionId) ||
    /^__.*__$/.test(result.sessionId) ||
    (
      result.alreadyCreated !== undefined &&
      typeof result.alreadyCreated !== 'boolean'
    ) ||
    (
      input.requestId !== undefined &&
      typeof result.alreadyCreated !== 'boolean'
    )
  ) {
    throw new Error(
      'La respuesta de creación clínica no es válida.'
    );
  }

  return result;
}

/**
 * Obtiene las sesiones de un episodio clínico.
 *
 * Las sesiones se devuelven ordenadas
 * por fecha, de más reciente a más antigua.
 *
 * Se pueden consultar episodios abiertos
 * y cerrados.
 */
export async function getPatientClinicalSessions(
  clientId: string,
  episodeId: string
): Promise<ClinicalSession[]> {
  const callable = httpsCallable<
    {
      clientId: string;
      episodeId: string;
    },
    GetClinicalSessionsResponse
  >(functions, 'getPatientClinicalSessions');

  const response = await callable({
    clientId,
    episodeId,
  });

  if (!response.data.success) {
    throw new Error(
      'No se han podido obtener las sesiones clínicas.'
    );
  }

  return response.data.sessions.map((session) => {

    const appointmentId = session.appointmentId ?? null;

    if (
      appointmentId !== null &&
      (
        typeof appointmentId !== 'string' ||
        !/^[a-zA-Z0-9_-]{1,128}$/.test(appointmentId) ||
        /^__.*__$/.test(appointmentId)
      )
    ) {
      throw new Error(
        'La vinculación de la sesión clínica no es válida.'
      );
    }

    return {
      ...session,
      appointmentId,
    };
  });
}
/**
 * Datos necesarios para modificar una sesión clínica.
 * La sesión debe pertenecer a un episodio abierto.
 */
export interface UpdateClinicalSessionInput
  extends Omit<
    CreateClinicalSessionInput,
    'appointmentId' | 'requestId'
  > {
  sessionId: string;
}

/**
 * Identifica la sesión que se desea eliminar.
 */
export interface DeleteClinicalSessionInput {
  clientId: string;
  episodeId: string;
  sessionId: string;
}

/**
 * Respuesta de las operaciones de modificación y eliminación.
 */
export interface ClinicalSessionMutationResponse {
  success: boolean;
  clientId: string;
  episodeId: string;
  sessionId: string;
}

/**
 * Modifica una sesión clínica existente.
 *
 * La validación de permisos, estado del episodio
 * y auditoría se realiza en Cloud Functions.
 */
export async function updatePatientClinicalSession(
  input: UpdateClinicalSessionInput
): Promise<ClinicalSessionMutationResponse> {
  const callable = httpsCallable<
    UpdateClinicalSessionInput,
    ClinicalSessionMutationResponse
  >(functions, 'updatePatientClinicalSession');

  const response = await callable(input);

  if (!response.data.success) {
    throw new Error(
      'No se ha podido actualizar la sesión clínica.'
    );
  }

  return response.data;
}

/**
 * Elimina lógicamente una sesión clínica.
 *
 * El documento permanece en Firestore para conservar
 * el historial y los registros de auditoría.
 */
export async function deletePatientClinicalSession(
  input: DeleteClinicalSessionInput
): Promise<ClinicalSessionMutationResponse> {
  const callable = httpsCallable<
    DeleteClinicalSessionInput,
    ClinicalSessionMutationResponse
  >(functions, 'deletePatientClinicalSession');

  const response = await callable(input);

  if (!response.data.success) {
    throw new Error(
      'No se ha podido eliminar la sesión clínica.'
    );
  }

  return response.data;
}
// ==================================================
// CONSULTA DIRECTA DE SESION CLINICA VINCULADA
// ==================================================

export interface GetAppointmentClinicalSessionInput {
  clientId: string;
  appointmentId: string;
  episodeId: string;
  sessionId: string;
}

export interface AppointmentClinicalEpisodeSummary {
  episodeId: string;
  clientId: string;
  title: string;
  status: 'open' | 'closed';
}

export interface AppointmentLinkedClinicalSession
  extends ClinicalSession {
  appointmentId: string;
  painLevel: number;
}

export interface GetAppointmentClinicalSessionResponse {
  success: true;
  clientId: string;
  appointmentId: string;
  episodeId: string;
  sessionId: string;

  episode: AppointmentClinicalEpisodeSummary;
  session: AppointmentLinkedClinicalSession;
}

function isClinicalLinkRecord(
  value: unknown
): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isClinicalLinkId(
  value: unknown
): value is string {
  return (
    typeof value === 'string' &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(value) &&
    !/^__.*__$/.test(value)
  );
}

function isClinicalLinkDate(
  value: unknown
): value is string {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    value.startsWith('0000-')
  ) {
    return false;
  }

  const parsedDate =
    new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(parsedDate.getTime()) &&
    parsedDate.toISOString().slice(0, 10) === value
  );
}

function isClinicalLinkTimestamp(
  value: unknown
): value is string | null {
  if (value === null) {
    return true;
  }

  if (typeof value !== 'string') {
    return false;
  }

  const parsedDate = new Date(value);

  return (
    !Number.isNaN(parsedDate.getTime()) &&
    parsedDate.toISOString() === value
  );
}

/**
 * Consulta una sesion clinica vinculada a una cita.
 *
 * No depende del listado de las ultimas cien sesiones.
 * Permite consultar episodios abiertos y cerrados.
 *
 * Los permisos y la integridad de la vinculacion
 * se comprueban en Cloud Functions.
 */
export async function getPatientAppointmentClinicalSession(
  input: GetAppointmentClinicalSessionInput
): Promise<GetAppointmentClinicalSessionResponse> {

  if (
    !isClinicalLinkRecord(input) ||
    !isClinicalLinkId(input.clientId) ||
    !isClinicalLinkId(input.appointmentId) ||
    !isClinicalLinkId(input.episodeId) ||
    !isClinicalLinkId(input.sessionId)
  ) {
    throw new Error(
      'Los identificadores de la consulta clínica no son válidos.'
    );
  }

  const payload: GetAppointmentClinicalSessionInput = {
    clientId: input.clientId,
    appointmentId: input.appointmentId,
    episodeId: input.episodeId,
    sessionId: input.sessionId,
  };

  const callable = httpsCallable<
    GetAppointmentClinicalSessionInput,
    unknown
  >(
    functions,
    'getPatientAppointmentClinicalSession'
  );

  const response = await callable(payload);

  const result = response.data;

  const invalidResponse = () =>
    new Error(
      'La respuesta de la consulta clínica no es válida.'
    );

  if (
    !isClinicalLinkRecord(result) ||
    result.success !== true ||
    result.clientId !== payload.clientId ||
    result.appointmentId !== payload.appointmentId ||
    result.episodeId !== payload.episodeId ||
    result.sessionId !== payload.sessionId ||
    !isClinicalLinkRecord(result.episode) ||
    !isClinicalLinkRecord(result.session)
  ) {
    throw invalidResponse();
  }

  const episode = result.episode;
  const session = result.session;

  if (
    episode.clientId !== payload.clientId ||
    episode.episodeId !== payload.episodeId ||
    typeof episode.title !== 'string' ||
    (
      episode.status !== 'open' &&
      episode.status !== 'closed'
    )
  ) {
    throw invalidResponse();
  }

  if (
    session.clientId !== payload.clientId ||
    session.appointmentId !== payload.appointmentId ||
    session.episodeId !== payload.episodeId ||
    session.sessionId !== payload.sessionId ||
    !isClinicalLinkDate(session.sessionDate) ||
    typeof session.painLevel !== 'number' ||
    !Number.isInteger(session.painLevel) ||
    session.painLevel < 0 ||
    session.painLevel > 10 ||
    typeof session.symptoms !== 'string' ||
    typeof session.treatment !== 'string' ||
    typeof session.exercises !== 'string' ||
    typeof session.evolution !== 'string' ||
    typeof session.professionalId !== 'string' ||
    typeof session.createdBy !== 'string' ||
    typeof session.updatedBy !== 'string' ||
    !isClinicalLinkTimestamp(session.createdAt) ||
    !isClinicalLinkTimestamp(session.updatedAt)
  ) {
    throw invalidResponse();
  }

  // Devolver exclusivamente los campos del contrato.
  // No propagar propiedades internas inesperadas.

  return {
    success: true,

    clientId: payload.clientId,
    appointmentId: payload.appointmentId,
    episodeId: payload.episodeId,
    sessionId: payload.sessionId,

    episode: {
      clientId: payload.clientId,
      episodeId: payload.episodeId,
      title: episode.title,
      status: episode.status,
    },

    session: {
      clientId: payload.clientId,
      appointmentId: payload.appointmentId,
      episodeId: payload.episodeId,
      sessionId: payload.sessionId,

      sessionDate: session.sessionDate,
      painLevel: session.painLevel,

      symptoms: session.symptoms,
      treatment: session.treatment,
      exercises: session.exercises,
      evolution: session.evolution,

      professionalId: session.professionalId,
      createdBy: session.createdBy,
      updatedBy: session.updatedBy,

      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
    },
  };
}
