import { Timestamp } from "firebase-admin/firestore";

// ==================================================
// TIPOS PUBLICOS
// ==================================================

export type SerializedClientStatus =
  | "active"
  | "inactive";

export type SerializedClientLinkingStatus =
  | "linked"
  | "pending"
  | "none";

export interface SerializedCenterClient {

  id: string;

  name: string;

  surname: string;

  phone: string;

  email: string;

  status: SerializedClientStatus;

  isTest: boolean;

  deleted: boolean;

  linkingStatus: SerializedClientLinkingStatus;

  linkedAt: string | null;
}

// ==================================================
// UTILIDADES
// ==================================================

function isRecord(
  value: unknown
): value is Record<string, unknown> {

  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function readString(
  value: unknown
): string {

  return typeof value === "string"
    ? value
    : "";
}

// ==================================================
// ESTADO DE VINCULACION
// ==================================================

function resolveLinkingStatus(
  data: Record<string, unknown>
): SerializedClientLinkingStatus {

  const isLinked =
    typeof data.userId === "string" &&
    data.userId.length > 0;

  if (isLinked) {

    return "linked";
  }

  const linking = data.linking;

  if (
    isRecord(linking) &&
    linking.status === "pending" &&
    typeof linking.codeHash === "string"
  ) {

    return "pending";
  }

  return "none";
}

// ==================================================
// FECHA DE VINCULACION
// ==================================================

function resolveLinkedAt(
  data: Record<string, unknown>,
  linkingStatus: SerializedClientLinkingStatus
): string | null {

  if (linkingStatus !== "linked") {

    return null;
  }

  const linking = data.linking;

  if (
    !isRecord(linking) ||
    !(linking.usedAt instanceof Timestamp)
  ) {

    return null;
  }

  return linking.usedAt
    .toDate()
    .toISOString();
}

// ==================================================
// SERIALIZADOR PUBLICO
// ==================================================

/**
 * Transforma un documento de paciente en el objeto
 * publico utilizado por la aplicacion.
 *
 * No devuelve:
 *
 * - Datos clinicos.
 * - Identificadores de Firebase Authentication.
 * - Codigos de vinculacion.
 * - Hashes de vinculacion.
 * - Indices internos de busqueda.
 * - Informacion de auditoria.
 *
 * Los permisos deben comprobarse antes de utilizar
 * este serializador.
 */

export function serializeCenterClient(
  id: string,
  value: unknown
): SerializedCenterClient {

  const data = isRecord(value)
    ? value
    : {};

  const linkingStatus =
    resolveLinkingStatus(data);

  return {

    id,

    name: readString(data.name),

    surname: readString(data.surname),

    phone: readString(data.phone),

    email: readString(data.email),

    status:
      data.status === "inactive"
        ? "inactive"
        : "active",

    isTest: data.isTest === true,

    deleted: data.deleted === true,

    linkingStatus,

    linkedAt: resolveLinkedAt(
      data,
      linkingStatus
    ),
  };
}
