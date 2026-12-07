import React from 'react';

import {
  createNativeStackNavigator,
} from '@react-navigation/native-stack';

import AdminPatientsScreen from '../screens/admin/AdminPatientsScreen';
import PatientClinicalHistoryScreen from '../screens/admin/PatientClinicalHistoryScreen';

// ==================================================
// ACCESO AL HISTORIAL CLINICO
// ==================================================

export type ClinicalAppointmentNavigation =
  | {
      type: 'create';
      appointmentId: string;
      dateISO: string;
    }
  | {
      type: 'view';
      appointmentId: string;
      episodeId: string;
      sessionId: string;
    };

export type PatientClinicalHistoryParams = {
  clientId: string;
  patientName: string;
  appointmentContext?: ClinicalAppointmentNavigation;
  initialEpisodeId?: string;
  returnTo?: 'agenda';
};

export type AdminPatientsStackParamList = {
  PatientsList: undefined;

  PatientClinicalHistory: PatientClinicalHistoryParams;
};

const Stack =
  createNativeStackNavigator<AdminPatientsStackParamList>();

export default function AdminPatientsNavigator() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
      }}
    >
      <Stack.Screen
        name="PatientsList"
        component={AdminPatientsScreen}
      />

      <Stack.Screen
        name="PatientClinicalHistory"
        component={PatientClinicalHistoryScreen}
      />
    </Stack.Navigator>
  );
}