// One import per weight, so only these six font files are bundled with the app.
import { BeVietnamPro_400Regular } from '@expo-google-fonts/be-vietnam-pro/400Regular';
import { BeVietnamPro_500Medium } from '@expo-google-fonts/be-vietnam-pro/500Medium';
import { BeVietnamPro_600SemiBold } from '@expo-google-fonts/be-vietnam-pro/600SemiBold';
import { BeVietnamPro_700Bold } from '@expo-google-fonts/be-vietnam-pro/700Bold';
import { BricolageGrotesque_600SemiBold } from '@expo-google-fonts/bricolage-grotesque/600SemiBold';
import { BricolageGrotesque_700Bold } from '@expo-google-fonts/bricolage-grotesque/700Bold';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { CreateRaceScreen } from './src/screens/create-race-screen';
import { HomeScreen } from './src/screens/home-screen';
import { RaceDetailScreen } from './src/screens/race-detail-screen';
import { ForgotPasswordScreen } from './src/screens/forgot-password-screen';
import { HistoryScreen } from './src/screens/history-screen';
import { PeopleScreen, PersonScreen } from './src/screens/people-screen';
import { CoachGroupScreen, CoachListScreen } from './src/screens/coach-screen';
import { TrainingTodayScreen } from './src/screens/training-today-screen';
import { TrainingScreen } from './src/screens/training-screen';
import { LoginScreen } from './src/screens/login-screen';
import { ProfileScreen } from './src/screens/profile-screen';
import { RegisterScreen } from './src/screens/register-screen';
import { RunScreen } from './src/screens/run-screen';
import { ShareScreen } from './src/screens/share-screen';
import { clearAuth, readAuth, runStore } from './src/storage';
import { colors } from './src/theme';

type Screen =
  | { name: 'boot' }
  | { name: 'login'; notice?: string }
  | { name: 'register'; verifyEmail?: string; serverUrl?: string }
  | { name: 'forgot'; serverUrl: string }
  | { name: 'profile'; displayName: string }
  | { name: 'history'; displayName: string }
  | { name: 'people'; displayName: string }
  | { name: 'person'; personId: string; displayName: string }
  | { name: 'today'; displayName: string }
  | { name: 'training'; displayName: string }
  | { name: 'coach'; displayName: string }
  | { name: 'coachGroup'; groupId: string; displayName: string }
  | { name: 'home'; displayName: string }
  | { name: 'run'; displayName: string }
  | { name: 'newRace'; displayName: string }
  | { name: 'race'; raceId: string; displayName: string }
  /** `back` is where "Quay lại" returns to: the share screen opens from home, the run screen and a race. */
  | { name: 'share'; back: 'home' | 'run' | { raceId: string }; displayName: string };

export default function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'boot' });
  // Fonts are bundled with the app (no network); if loading fails the system font is used instead.
  const [fontsLoaded, fontError] = useFonts({
    BricolageGrotesque_600SemiBold,
    BricolageGrotesque_700Bold,
    BeVietnamPro_400Regular,
    BeVietnamPro_500Medium,
    BeVietnamPro_600SemiBold,
    BeVietnamPro_700Bold,
  });
  const fontsReady = fontsLoaded || fontError !== null;

  useEffect(() => {
    void (async () => {
      const auth = await readAuth();
      const unfinished = (await runStore.loadInfo()) !== undefined;
      // An unfinished run comes first, even if the sign-in expired: its data is on the phone and must reach the server.
      if (unfinished) return setScreen({ name: 'run', displayName: auth?.displayName ?? '' });
      setScreen(auth ? { name: 'home', displayName: auth.displayName } : { name: 'login' });
    })();
  }, []);

  const signOut = () => void clearAuth().then(() => setScreen({ name: 'login' }));
  const toHome = async () => {
    const auth = await readAuth();
    setScreen(auth ? { name: 'home', displayName: auth.displayName } : { name: 'login' });
  };
  const toHomeScreen = (displayName: string) => setScreen({ name: 'home', displayName });

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <StatusBar style="dark" />
      {screen.name === 'boot' || !fontsReady ? <ActivityIndicator style={{ flex: 1 }} color={colors.ink} /> : null}
      {fontsReady && screen.name === 'login' ? (
        <LoginScreen
          onDone={toHomeScreen}
          onRegister={() => setScreen({ name: 'register' })}
          onForgot={(serverUrl) => setScreen({ name: 'forgot', serverUrl })}
          onVerify={(verifyEmail, serverUrl) => setScreen({ name: 'register', verifyEmail, serverUrl })}
          {...(screen.notice ? { notice: screen.notice } : {})}
        />
      ) : null}
      {fontsReady && screen.name === 'register' ? (
        <RegisterScreen
          onDone={toHomeScreen}
          onBack={() => setScreen({ name: 'login' })}
          {...(screen.verifyEmail ? { verifyEmail: screen.verifyEmail } : {})}
          {...(screen.serverUrl ? { serverUrl: screen.serverUrl } : {})}
        />
      ) : null}
      {fontsReady && screen.name === 'forgot' ? (
        <ForgotPasswordScreen
          serverUrl={screen.serverUrl}
          onBack={() => setScreen({ name: 'login' })}
          onDone={() => setScreen({ name: 'login', notice: 'Đã đổi mật khẩu. Hãy đăng nhập bằng mật khẩu mới.' })}
        />
      ) : null}
      {fontsReady && screen.name === 'history' ? <HistoryScreen onBack={() => toHomeScreen(screen.displayName)} onSignedOut={signOut} /> : null}
      {fontsReady && screen.name === 'people' ? (
        <PeopleScreen onBack={() => toHomeScreen(screen.displayName)} onOpenPerson={(personId) => setScreen({ name: 'person', personId, displayName: screen.displayName })} onSignedOut={signOut} />
      ) : null}
      {fontsReady && screen.name === 'person' ? <PersonScreen personId={screen.personId} onBack={() => setScreen({ name: 'people', displayName: screen.displayName })} onSignedOut={signOut} /> : null}
      {fontsReady && screen.name === 'today' ? (
        <TrainingTodayScreen
          onBack={() => toHomeScreen(screen.displayName)}
          onCalendar={() => setScreen({ name: 'training', displayName: screen.displayName })}
          onCoach={() => setScreen({ name: 'coach', displayName: screen.displayName })}
          onSignedOut={signOut}
        />
      ) : null}
      {fontsReady && screen.name === 'training' ? <TrainingScreen onBack={() => setScreen({ name: 'today', displayName: screen.displayName })} onSignedOut={signOut} /> : null}
      {fontsReady && screen.name === 'coach' ? (
        <CoachListScreen onBack={() => setScreen({ name: 'today', displayName: screen.displayName })} onOpen={(groupId) => setScreen({ name: 'coachGroup', groupId, displayName: screen.displayName })} onSignedOut={signOut} />
      ) : null}
      {fontsReady && screen.name === 'coachGroup' ? (
        <CoachGroupScreen groupId={screen.groupId} onBack={() => setScreen({ name: 'coach', displayName: screen.displayName })} onSignedOut={signOut} />
      ) : null}
      {fontsReady && screen.name === 'profile' ? (
        <ProfileScreen
          onBack={() => toHomeScreen(screen.displayName)}
          onRenamed={(displayName) => setScreen({ name: 'profile', displayName })}
          onSignedOut={signOut}
        />
      ) : null}
      {fontsReady && screen.name === 'home' ? (
        <HomeScreen
          displayName={screen.displayName}
          onStarted={() => setScreen({ name: 'run', displayName: screen.displayName })}
          onCreateRace={() => setScreen({ name: 'newRace', displayName: screen.displayName })}
          onOpenRace={(raceId) => setScreen({ name: 'race', raceId, displayName: screen.displayName })}
          onShare={() => setScreen({ name: 'share', back: 'home', displayName: screen.displayName })}
          onProfile={() => setScreen({ name: 'profile', displayName: screen.displayName })}
          onHistory={() => setScreen({ name: 'history', displayName: screen.displayName })}
          onTraining={() => setScreen({ name: 'today', displayName: screen.displayName })}
          onPeople={() => setScreen({ name: 'people', displayName: screen.displayName })}
          onSignedOut={signOut}
        />
      ) : null}
      {fontsReady && screen.name === 'race' ? <RaceDetailScreen raceId={screen.raceId} onBack={() => toHomeScreen(screen.displayName)} onShare={() => setScreen({ name: 'share', back: { raceId: screen.raceId }, displayName: screen.displayName })} onSignedOut={signOut} /> : null}
      {fontsReady && screen.name === 'newRace' ? (
        <CreateRaceScreen
          onBack={() => toHomeScreen(screen.displayName)}
          onCreated={() => toHomeScreen(screen.displayName)}
          onSignedOut={signOut}
        />
      ) : null}
      {fontsReady && screen.name === 'run' ? (
        <RunScreen onClosed={() => void toHome()} onShare={() => setScreen({ name: 'share', back: 'run', displayName: screen.displayName })} onSignedOut={signOut} />
      ) : null}
      {fontsReady && screen.name === 'share' ? (
        <ShareScreen
          {...(typeof screen.back === 'object' ? { raceId: screen.back.raceId } : {})}
          onBack={() =>
            setScreen(
              typeof screen.back === 'object'
                ? { name: 'race', raceId: screen.back.raceId, displayName: screen.displayName }
                : screen.back === 'home'
                  ? { name: 'home', displayName: screen.displayName }
                  : { name: 'run', displayName: screen.displayName },
            )
          }
          onSignedOut={signOut}
        />
      ) : null}
    </View>
  );
}
