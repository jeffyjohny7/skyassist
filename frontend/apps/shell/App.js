import { Component, useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { useFonts, Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold } from '@expo-google-fonts/inter';
import { Ionicons } from '@expo/vector-icons';
import {
  LiveProvider, clearSession, gql, onNavigate, setSession, useLiveEvent, useLiveStatus, useSession,
} from '@skyassist/core';
import {
  Button, Canvas, Card, Field, LiveDot, Loading, ToastHost, Txt, colors, formatDuration, radius, shadow, space, toast,
} from '@skyassist/ui';

// Each micro-frontend is its own package with its own owner. The shell only composes them,
// using the contract { name, title, icon, roles, Component }. It never imports their internals.
import flightStatus from '@skyassist/mfe-flight-status';
import seatRebooking from '@skyassist/mfe-seat-rebooking';
import baggageTracker from '@skyassist/mfe-baggage-tracker';
import ops from '@skyassist/mfe-ops';

const REGISTRY = [flightStatus, seatRebooking, baggageTracker, ops];

export default function App() {
  const [fontsLoaded] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold });
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <Canvas>
        {fontsLoaded ? <Root /> : <Loading label="SkyAssist" />}
      </Canvas>
    </SafeAreaProvider>
  );
}

function Root() {
  const session = useSession();
  if (!session?.token) return <SignIn ended={session?.endedReason} />;
  return (
    <LiveProvider>
      <Home session={session} />
    </LiveProvider>
  );
}

/** Fault isolation: one micro-frontend crashing never takes down the shell or the others. */
class MfeBoundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error) { console.warn(`[shell] "${this.props.name}" crashed`, error); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <View style={{ padding: space(4) }}>
        <Card>
          <Txt variant="heading">{this.props.name} is unavailable right now</Txt>
          <Txt color={colors.inkSoft} style={{ marginTop: 4 }}>The rest of the app still works.</Txt>
          <Button small variant="secondary" label="Try again" onPress={() => this.setState({ error: null })} style={{ alignSelf: 'flex-start', marginTop: space(3) }} />
        </Card>
      </View>
    );
  }
}

function Home({ session }) {
  const mfes = REGISTRY.filter((m) => m.roles.includes(session.role));
  const [active, setActive] = useState(mfes[0].name);
  const live = useLiveStatus();
  const current = mfes.find((m) => m.name === active) ?? mfes[0];

  useEffect(() => onNavigate((to) => { if (mfes.some((m) => m.name === to)) setActive(to); }), [mfes]);

  // Live alerts for passengers, wherever they are in the app.
  useLiveEvent('notification', (n) => {
    if (session.role === 'PASSENGER') toast({ title: n.title, body: n.body, tone: n.kind === 'DELAY' ? 'accent' : 'ink', icon: 'notifications-outline' });
  });
  useLiveEvent('flight.updated', (f) => {
    if (session.role !== 'PASSENGER') return;
    if (f.changed.includes('gate')) toast({ title: `Gate changed to ${f.gate}`, body: `${f.flightNo} now boards from gate ${f.gate}.`, tone: 'accent', icon: 'navigate-outline' });
    else if (f.status === 'CANCELLED') toast({ title: `${f.flightNo} is cancelled`, body: 'Open Rebook to pick another flight.', tone: 'danger', icon: 'close-circle-outline' });
    else if (f.changed.includes('estimatedDep') && f.delayMinutes) toast({ title: `${f.flightNo} delayed ${formatDuration(f.delayMinutes)}`, body: 'Your trip has been updated.', tone: 'accent', icon: 'time-outline' });
  });

  const initials = session.role === 'OPS' ? 'OP' : (session.name ?? '?').slice(0, 1).toUpperCase();

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <View style={styles.brand}>
          <View style={styles.logo}><Ionicons name="airplane" size={14} color={colors.onInk} /></View>
          <Txt variant="heading">SkyAssist</Txt>
          {session.role === 'OPS' ? <Txt variant="caption" color={colors.inkSoft}>· Ops</Txt> : null}
        </View>
        <View style={styles.headerRight}>
          <View style={styles.livePill}><LiveDot status={live} /><Txt variant="micro" color={colors.inkSoft}>{live === 'online' ? 'Live' : live === 'connecting' ? 'Connecting' : 'Offline'}</Txt></View>
          <Pressable onPress={() => clearSession()} style={styles.avatar} accessibilityLabel="Sign out" accessibilityRole="button">
            <Txt variant="caption" color={colors.onInk}>{initials}</Txt>
          </Pressable>
        </View>
      </View>

      <View style={{ flex: 1 }}>
        <MfeBoundary key={current.name} name={current.title}>
          <current.Component />
        </MfeBoundary>
      </View>

      {mfes.length > 1 ? (
        <View style={styles.tabWrap} pointerEvents="box-none">
          <View style={styles.tabs}>
            {mfes.map((m) => {
              const on = m.name === current.name;
              return (
                <Pressable key={m.name} onPress={() => setActive(m.name)} style={[styles.tab, on && styles.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
                  <Ionicons name={on ? m.icon.replace('-outline', '') : m.icon} size={18} color={on ? colors.onInk : colors.inkSoft} />
                  {on ? <Txt variant="caption" color={colors.onInk}>{m.title}</Txt> : null}
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}
      <ToastHost top={64} />
    </SafeAreaView>
  );
}

const SIGN_IN = `mutation SignIn($pnr: String!, $lastName: String!) {
  signIn(pnr: $pnr, lastName: $lastName) { token expiresAt role passenger { firstName } }
}`;
const OPS_SIGN_IN = `mutation OpsSignIn($password: String!) { opsSignIn(password: $password) { token expiresAt role } }`;

function SignIn({ ended }) {
  const [staff, setStaff] = useState(false);
  const [pnr, setPnr] = useState('');
  const [lastName, setLastName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(ended === 'expired' ? 'Your session ended. Sign in again to continue.' : null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (staff) {
        const { opsSignIn: s } = await gql(OPS_SIGN_IN, { password });
        setSession({ token: s.token, expiresAt: s.expiresAt, role: s.role, name: 'Ops' });
      } else {
        const { signIn: s } = await gql(SIGN_IN, { pnr: pnr.trim(), lastName: lastName.trim() });
        setSession({ token: s.token, expiresAt: s.expiresAt, role: s.role, name: s.passenger.firstName });
      }
    } catch (e) {
      setError(e.code === 'RATE_LIMITED' ? 'Too many attempts. Wait a few minutes and try again.' : e.message);
    } finally {
      setBusy(false);
    }
  };
  const ready = staff ? password.length > 0 : /^[A-Za-z0-9]{6}$/.test(pnr.trim()) && lastName.trim().length > 1;

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.signInWrap}>
        <View style={{ width: '100%', maxWidth: 420, gap: space(6) }}>
          <View style={{ gap: space(3) }}>
            <View style={[styles.logo, { width: 44, height: 44, borderRadius: 22 }]}><Ionicons name="airplane" size={20} color={colors.onInk} /></View>
            <Txt variant="display">{staff ? 'Airport staff' : 'Delayed? We\'ll sort the next step.'}</Txt>
            <Txt color={colors.inkSoft}>
              {staff ? 'Sign in to manage departures, bag scans and vouchers.' : 'Rebook in a few taps, get meal and hotel vouchers automatically, and watch your bags live.'}
            </Txt>
          </View>
          <Card style={{ gap: space(4) }}>
            {staff ? (
              <Field label="Staff password" value={password} onChangeText={setPassword} secureTextEntry onSubmitEditing={submit} />
            ) : (
              <>
                <Field label="Booking reference (PNR)" placeholder="K7Q2ZP" value={pnr} onChangeText={(t) => setPnr(t.toUpperCase())} autoCapitalize="characters" maxLength={6} />
                <Field label="Last name" placeholder="Menon" value={lastName} onChangeText={setLastName} autoCapitalize="words" onSubmitEditing={submit} />
              </>
            )}
            {error ? <Txt variant="caption" color={colors.dangerInk}>{error}</Txt> : null}
            <Button label={staff ? 'Sign in' : 'Find my trip'} onPress={submit} loading={busy} disabled={!ready} />
          </Card>
          <Pressable onPress={() => { setStaff((s) => !s); setError(null); }} style={{ alignSelf: 'center' }}>
            <Txt variant="caption" color={colors.inkSoft}>{staff ? 'I\'m a passenger' : 'Airport staff? Sign in here'}</Txt>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space(4), paddingVertical: space(3) },
  brand: { flexDirection: 'row', alignItems: 'center', gap: space(2) },
  logo: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: space(2) },
  livePill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.card, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.cardEdge },
  avatar: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  tabWrap: { position: 'absolute', left: 0, right: 0, bottom: space(5), alignItems: 'center' },
  tabs: {
    flexDirection: 'row', gap: space(1), padding: space(1.5), borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.92)', borderWidth: 1, borderColor: colors.cardEdge, ...shadow.float,
  },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 42, paddingHorizontal: space(4), borderRadius: radius.pill },
  tabOn: { backgroundColor: colors.ink },
  signInWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space(5) },
});
