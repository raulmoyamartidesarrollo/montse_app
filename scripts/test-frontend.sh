#!/usr/bin/env bash

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

cd "$ROOT_DIR"

BUILD_DIR="$(mktemp -d "${TMPDIR:-/tmp}/montse-frontend-tests.XXXXXX")"

trap 'rm -rf -- "$BUILD_DIR"' EXIT

echo ""
echo "===== COMPILAR UTILIDADES FRONTEND ====="

./node_modules/.bin/tsc \
  --ignoreConfig \
  --target ES2022 \
  --module Node16 \
  --moduleResolution Node16 \
  --jsx react-jsx \
  --esModuleInterop \
  --skipLibCheck \
  --strict \
  --rootDir src \
  --outDir "$BUILD_DIR" \
  src/types/centerSchedules.ts \
  src/types/centerVacations.ts \
  src/utils/centerScheduleDates.ts \
  src/utils/appointmentSlotClock.ts \
  src/utils/centerClock.ts \
  src/utils/centerVacationDates.ts \
  src/utils/centerVacationValidation.ts \
  src/utils/appointmentCalendarAvailability.ts \
  src/types/centerAppointments.ts \
  src/types/adminHome.ts \
  src/utils/adminHomeCache.ts \
  src/utils/availabilityCacheInvalidation.ts \
  src/utils/availabilityRevision.ts \
  src/utils/availabilityReconnect.ts \
  src/utils/sharedRequests.ts \
  src/utils/adminAgendaCache.ts \
  src/utils/adminAgendaValidation.ts \
  src/utils/adminHomeValidation.ts

export VACATION_TEST_BUILD_DIR="$BUILD_DIR"

export APPOINTMENT_CALENDAR_TEST_BUILD_DIR="$BUILD_DIR"
export ADMIN_HOME_TEST_BUILD_DIR="$BUILD_DIR"

echo ""
echo "===== EJECUTAR TESTS FRONTEND ====="

node --test tests/*.test.cjs

echo ""
echo "===== VALIDAR TYPESCRIPT FRONTEND ====="

./node_modules/.bin/tsc --noEmit

echo ""
echo "OK: Validacion frontend completada."
