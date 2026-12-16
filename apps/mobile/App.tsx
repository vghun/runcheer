// One import per weight, so only these font files are bundled with the app.
import { BeVietnamPro_400Regular } from '@expo-google-fonts/be-vietnam-pro/400Regular';
import { BeVietnamPro_500Medium } from '@expo-google-fonts/be-vietnam-pro/500Medium';
import { BeVietnamPro_600SemiBold } from '@expo-google-fonts/be-vietnam-pro/600SemiBold';
import { BeVietnamPro_700Bold } from '@expo-google-fonts/be-vietnam-pro/700Bold';
import { BricolageGrotesque_700Bold } from '@expo-google-fonts/bricolage-grotesque/700Bold';
import { Manrope_600SemiBold } from '@expo-google-fonts/manrope/600SemiBold';
import { Manrope_700Bold } from '@expo-google-fonts/manrope/700Bold';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import { useEffect, useState } from 'react';
import { ActivityIndicator, AppState, View } from 'react-native';
import { CreateRaceScreen } from './src/screens/create-race-screen';
import { HomeScreen } from './src/screens/home-screen';
import { RaceDetailScreen } from './src/screens/race-detail-screen';
import { ForgotPasswordScreen } from './src/screens/forgot-password-screen';
import { HistoryScreen } from './src/screens/history-screen';
import { PeopleScreen, PersonScreen } from './src/screens/people-screen';
import { CoachGroupScreen, CoachListScreen } from './src/screens/coach-screen';
import { TrainingTodayScreen } from './src/screens/training-today-screen';
import { TrainingScreen } from './src/screens/training-screen';
import type { TrainingTab } from './src/plan-ui';
import { LoginScreen } from './src/screens/login-screen';
import { ProfileScreen } from './src/screens/profile-screen';
import { RegisterScreen } from './src/screens/register-screen';
import { RunScreen } from './src/screens/run-screen';
import { ShareScreen } from './src/screens/share-screen';
import { clearAuth, readAuth, runStore } from './src/storage';
import { CelebrationHost } from './src/celebrate';
import { checkCoachFeedback, registerCoachFeedbackTask } from './src/coach-feedback';
import { MapThumbMaker } from './src/route-map-thumbs';
import { colors } from './src/theme';

type Screen =
  | { name: 'boot' }
  | { name: 'login'; notice?: string }
  | { name: 'register'; verifyEmail?: string; serverUrl?: string }
  | { name: 'forgot'; serverUrl: string }
  | { name: 'profile'; displayName: string }
  | { name: 'history'; displayName: string; openId?: string }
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

/** While the app is open, the coach's phone asks for new replies this often. Proposed value. */
const FEEDBACK_POLL_MS = 60_000;

export default function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'boot' });
  // Fonts are bundled with the app (no network); if loading fails the system font is used instead.
  const [fontsLoaded, fontError] = useFonts({
    BricolageGrotesque_700Bold,
    BeVietnamPro_400Regular,
    BeVietnamPro_500Medium,
    BeVietnamPro_600SemiBold,
    BeVietnamPro_700Bold,
    Manrope_600SemiBold,
    Manrope_700Bold,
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
  // Tapping a notification: a morning workout reminder opens Today, a member's reply opens the coach's group
  // (not during a run, nor before signing in).
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((r) => {
      const data = r.notification.request.content.data as { open?: unknown; groupId?: unknown } | undefined;
      const to = (displayName: string): Screen | undefined =>
        data?.open === 'today' ? { name: 'today', displayName }
        : data?.open === 'coachGroup' && typeof data.groupId === 'string' ? { name: 'coachGroup', groupId: data.groupId, displayName }
        : data?.open === 'coach' ? { name: 'coach', displayName }
        : undefined;
      setScreen((s) => ('displayName' in s && s.name !== 'run' ? to(s.displayName) ?? s : s));
    });
    return () => sub.remove();
  }, []);

  // Members' replies for a coach: when the app opens or comes back, every minute while open, and in the background.
  const signedIn = 'displayName' in screen && screen.name !== 'run';
  useEffect(() => {
    if (!signedIn) return;
    void checkCoachFeedback();
    void registerCoachFeedbackTask();
    const timer = setInterval(() => { if (AppState.currentState === 'active') void checkCoachFeedback(); }, FEEDBACK_POLL_MS);
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') void checkCoachFeedback(); });
    return () => { clearInterval(timer); sub.remove(); };
  }, [signedIn]);

  const toHomeScreen = (displayName: string) => setScreen({ name: 'home', displayName });
  /** Tập luyện is one screen with three tabs (redesign 15/12/2026); each tab keeps its own route. */
  const toTrainingTab = (tab: TrainingTab, displayName: string) =>
    setScreen(tab === 'today' ? { name: 'today', displayName } : tab === 'plan' ? { name: 'training', displayName } : { name: 'coach', displayName });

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
      {fontsReady && screen.name === 'history' ? <HistoryScreen onBack={() => toHomeScreen(screen.displayName)} onSignedOut={signOut} {...(screen.openId ? { openId: screen.openId } : {})} /> : null}
      {fontsReady && screen.name === 'people' ? (
        <PeopleScreen onBack={() => toHomeScreen(screen.displayName)} onOpenPerson={(personId) => setScreen({ name: 'person', personId, displayName: screen.displayName })} onSignedOut={signOut} />
      ) : null}
      {fontsReady && screen.name === 'person' ? <PersonScreen personId={screen.personId} onBack={() => setScreen({ name: 'people', displayName: screen.displayName })} onSignedOut={signOut} /> : null}
      {fontsReady && screen.name === 'today' ? <TrainingTodayScreen onBack={() => toHomeScreen(screen.displayName)} onTab={(tab) => toTrainingTab(tab, screen.displayName)} onSignedOut={signOut} /> : null}
      {fontsReady && screen.name === 'training' ? <TrainingScreen onBack={() => toHomeScreen(screen.displayName)} onTab={(tab) => toTrainingTab(tab, screen.displayName)} onSignedOut={signOut} /> : null}
      {fontsReady && screen.name === 'coach' ? (
        <CoachListScreen onBack={() => toHomeScreen(screen.displayName)} onTab={(tab) => toTrainingTab(tab, screen.displayName)} onOpen={(groupId) => setScreen({ name: 'coachGroup', groupId, displayName: screen.displayName })} onSignedOut={signOut} />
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
        <RunScreen onClosed={(ended) => (ended ? setScreen({ name: 'history', displayName: screen.displayName, openId: ended }) : void toHome())} onShare={() => setScreen({ name: 'share', back: 'run', displayName: screen.displayName })} onSignedOut={signOut} />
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
      {fontsReady ? <MapThumbMaker /> : null}
      {fontsReady ? <CelebrationHost /> : null}
    </View>
  );
}
