import { Anton_400Regular } from '@expo-google-fonts/anton';
import { Archivo_400Regular, Archivo_600SemiBold, Archivo_700Bold } from '@expo-google-fonts/archivo';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { CreateRaceScreen } from './src/screens/create-race-screen';
import { HomeScreen } from './src/screens/home-screen';
import { RaceDetailScreen } from './src/screens/race-detail-screen';
import { LoginScreen } from './src/screens/login-screen';
import { RegisterScreen } from './src/screens/register-screen';
import { RunScreen } from './src/screens/run-screen';
import { ShareScreen } from './src/screens/share-screen';
import { clearAuth, readAuth, runStore } from './src/storage';
import { colors } from './src/theme';

type Screen =
  | { name: 'boot' }
  | { name: 'login' }
  | { name: 'register' }
  | { name: 'home'; displayName: string }
  | { name: 'run'; displayName: string }
  | { name: 'newRace'; displayName: string }
  | { name: 'race'; raceId: string; displayName: string }
  /** `back` is where "Quay lại" returns to: the share screen opens from both home and the run screen. */
  | { name: 'share'; back: 'home' | 'run'; displayName: string };

export default function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'boot' });
  // Fonts are bundled with the app (no network); if loading fails the system font is used instead.
  const [fontsLoaded, fontError] = useFonts({ Anton_400Regular, Archivo_400Regular, Archivo_600SemiBold, Archivo_700Bold });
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
      {screen.name === 'boot' || !fontsReady ? <ActivityIndicator style={{ flex: 1 }} color={colors.accent} /> : null}
      {fontsReady && screen.name === 'login' ? <LoginScreen onDone={toHomeScreen} onRegister={() => setScreen({ name: 'register' })} /> : null}
      {fontsReady && screen.name === 'register' ? <RegisterScreen onDone={toHomeScreen} onBack={() => setScreen({ name: 'login' })} /> : null}
      {fontsReady && screen.name === 'home' ? (
        <HomeScreen
          displayName={screen.displayName}
          onStarted={() => setScreen({ name: 'run', displayName: screen.displayName })}
          onCreateRace={() => setScreen({ name: 'newRace', displayName: screen.displayName })}
          onOpenRace={(raceId) => setScreen({ name: 'race', raceId, displayName: screen.displayName })}
          onShare={() => setScreen({ name: 'share', back: 'home', displayName: screen.displayName })}
          onSignedOut={signOut}
        />
      ) : null}
      {fontsReady && screen.name === 'race' ? <RaceDetailScreen raceId={screen.raceId} onBack={() => toHomeScreen(screen.displayName)} onSignedOut={signOut} /> : null}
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
        <ShareScreen onBack={() => setScreen(screen.back === 'home' ? { name: 'home', displayName: screen.displayName } : { name: 'run', displayName: screen.displayName })} onSignedOut={signOut} />
      ) : null}
    </View>
  );
}
