import React from 'react';

import {
  createNativeStackNavigator,
} from '@react-navigation/native-stack';

import AdminMoreScreen from '../screens/admin/AdminMoreScreen';
import AdminAccountScreen from '../screens/admin/AdminAccountScreen';
import type { UserProfile } from '../services/users';
import CenterSettingsScreen from '../screens/admin/CenterSettingsScreen';
import CenterGeneralScreen from '../screens/admin/CenterGeneralScreen';
import CenterContactScreen from '../screens/admin/CenterContactScreen';
import CenterAddressScreen from '../screens/admin/CenterAddressScreen';
import CenterSocialScreen from '../screens/admin/CenterSocialScreen';
import CenterAdvancedScreen from '../screens/admin/CenterAdvancedScreen';
import CenterSessionPackagesScreen from '../screens/admin/CenterSessionPackagesScreen';

import CenterWeeklyScheduleScreen from '../screens/admin/CenterWeeklyScheduleScreen';
import CenterSpecialSchedulesScreen from '../screens/admin/CenterSpecialSchedulesScreen';
import CenterSpecialScheduleFormScreen from '../screens/admin/CenterSpecialScheduleFormScreen';
import CenterVacationsScreen from '../screens/admin/CenterVacationsScreen';
import CenterVacationFormScreen, {
  type CenterVacationFormParams,
} from '../screens/admin/CenterVacationFormScreen';

import type { CenterSettings } from '../services/centers';

export type AdminMoreStackParamList = {
  MoreHome: undefined;

  Account: undefined;

  CenterSettings: undefined;

  CenterWeeklySchedule: undefined;

  CenterSpecialSchedules: undefined;

  CenterVacations: undefined;

  CenterVacationForm: CenterVacationFormParams | undefined;

  CenterSpecialScheduleForm:
    | {
        mode: 'create';
        dateISO?: string;
      }
    | {
        mode: 'edit';
        dateISO: string;
      };

  CenterGeneral: {
    center: CenterSettings;
  };

  CenterContact: {
    center: CenterSettings;
  };

  CenterAddress: {
    center: CenterSettings;
  };

  CenterSocial: {
    center: CenterSettings;
  };

  CenterAdvanced: {
    center: CenterSettings;
  };

  CenterSessionPackages: {
    center: CenterSettings;
  };
};

const Stack =
  createNativeStackNavigator<AdminMoreStackParamList>();

export default function AdminMoreNavigator({
  profile,
}: {
  profile: UserProfile;
}) {
  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
      }}
    >
      <Stack.Screen name="MoreHome">
        {({ navigation }) => (
          <AdminMoreScreen
            onOpenAccount={() =>
              navigation.navigate('Account')
            }
            onOpenCenterSettings={() =>
              navigation.navigate('CenterSettings')
            }
            onOpenWeeklySchedule={() =>
              navigation.navigate('CenterWeeklySchedule')
            }
            onOpenSpecialSchedules={() =>
              navigation.navigate('CenterSpecialSchedules')
            }
            onOpenVacations={() =>
              navigation.navigate('CenterVacations')
            }
          />
        )}
      </Stack.Screen>

      <Stack.Screen name="Account">
        {({ navigation }) => (
          <AdminAccountScreen
            profile={profile}
            onBack={() => navigation.goBack()}
          />
        )}
      </Stack.Screen>

      <Stack.Screen
        name="CenterSettings"
        component={CenterSettingsScreen}
      />

      <Stack.Screen
        name="CenterWeeklySchedule"
        component={CenterWeeklyScheduleScreen}
      />

      <Stack.Screen
        name="CenterSpecialSchedules"
        component={CenterSpecialSchedulesScreen}
      />

      <Stack.Screen
        name="CenterSpecialScheduleForm"
        component={CenterSpecialScheduleFormScreen}
      />

      <Stack.Screen
        name="CenterVacations"
        component={CenterVacationsScreen}
      />

      <Stack.Screen
        name="CenterVacationForm"
        component={CenterVacationFormScreen}
      />

      <Stack.Screen
        name="CenterGeneral"
        component={CenterGeneralScreen}
      />

      <Stack.Screen
        name="CenterContact"
        component={CenterContactScreen}
      />

      <Stack.Screen
        name="CenterAddress"
        component={CenterAddressScreen}
      />

      <Stack.Screen
        name="CenterSocial"
        component={CenterSocialScreen}
      />

      <Stack.Screen
        name="CenterAdvanced"
        component={CenterAdvancedScreen}
      />

      <Stack.Screen
        name="CenterSessionPackages"
        component={CenterSessionPackagesScreen}
      />
    </Stack.Navigator>
  );
}
