import { useState } from 'react';
import { Linking, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { gql, useDebounced, useLiveEvent, useQuery } from '@skyassist/core';
import {
  Button, Card, Chip, ErrorNote, Field, FlightStatusChip, Loading, Screen, SectionHeader, Txt,
  colors, formatTime, radius, space, toast,
} from '@skyassist/ui';

const BOARD = `query Board {
  flights { cache { source latencyMs } items { id flightNo origin destination scheduledDep estimatedDep delayMinutes status gate seatsOpen } }
}`;
const ALERTS = `query Alerts { opsAlerts { key alertname severity summary description startsAt } }`;

/** Grafana sits next to the app: same Codespace, port 3000 (or same host, port 3000 locally). */
function grafanaUrl() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const { protocol, hostname } = window.location;
  const codespace = /^(.+)-\d+\.app\.github\.dev$/.exec(hostname);
  return codespace ? `https://${codespace[1]}-3000.app.github.dev/d/skyassist-ops` : `${protocol}//${hostname}:3000/d/skyassist-ops`;
}

const UPDATE = `mutation Update($f: String!, $status: FlightStatus, $delay: Int, $gate: String) {
  updateFlight(flightNo: $f, status: $status, delayMinutes: $delay, gate: $gate) { flightNo status delayMinutes gate }
}`;
const SCAN = `mutation Scan($tag: String!, $stage: BagStage!, $airport: String!) { recordBagScan(tag: $tag, stage: $stage, airport: $airport) { tag currentStage } }`;
const REDEEM = `mutation Redeem($code: String!) { redeemVoucher(code: $code) { code type amount currency status } }`;

const ACTIONS = [
  { label: 'Delay 30 min', vars: { status: 'DELAYED', delay: 30 } },
  { label: 'Delay 2 h 30', vars: { status: 'DELAYED', delay: 150 } },
  { label: 'Delay 4 h 30', vars: { status: 'DELAYED', delay: 270 } }, // hotel tier
  { label: 'Boarding', vars: { status: 'BOARDING' } },
  { label: 'On time', vars: { status: 'ON_TIME', delay: 0 } },
  { label: 'Cancel', vars: { status: 'CANCELLED' } },
];
const STAGES = [['CHECK_IN', 'Check-in'], ['SECURITY', 'Security'], ['LOADED', 'Loaded'], ['ARRIVED', 'Arrived']];

export default function OpsConsole() {
  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const board = useQuery(BOARD);
  const alerts = useQuery(ALERTS);
  const [feed, setFeed] = useState([]);

  // Prometheus -> Alertmanager -> BFF -> here. Firing alerts show as red banners until resolved.
  useLiveEvent('ops.alert', (a) => {
    alerts.setData((d) => {
      const rest = (d?.opsAlerts ?? []).filter((x) => x.key !== a.key);
      return { opsAlerts: a.status === 'firing' ? [a, ...rest] : rest };
    });
    if (a.status === 'resolved') toast({ title: `Resolved: ${a.summary}`, tone: 'success', icon: 'checkmark-circle-outline' });
  });

  // Every message this staff socket receives goes into the feed: proof the CDC pipeline is flowing.
  const refreshBoard = useDebounced(() => board.refetch({ silent: true }), 700);
  useLiveEvent('*', (data, msg) => {
    if (msg.type === 'ready' || msg.type === 'pong' || msg.type === 'resync') return;
    setFeed((xs) => [{ id: `${msg.at}-${Math.random()}`, at: msg.at, type: msg.type, text: describe(msg.type, data) }, ...xs].slice(0, 12));
    if (msg.type === 'flight.updated' || msg.type === 'seats.changed') refreshBoard();
  });

  useLiveEvent('resync', () => { board.refetch({ silent: true }); alerts.refetch({ silent: true }); });

  if (board.loading && !board.data) return <Loading label="Loading departures" />;
  if (board.error && !board.data) return <Screen><ErrorNote message={board.error.message} onRetry={board.refetch} /></Screen>;
  const flights = board.data.flights.items;
  const count = (fn) => flights.filter(fn).length;

  return (
    <Screen maxWidth={1120}>
      <View style={styles.head}>
        <View>
          <Txt variant="title">Departures</Txt>
          <Txt color={colors.inkSoft}>Changes here reach passengers' phones in about a second.</Txt>
        </View>
      </View>

      {(alerts.data?.opsAlerts ?? []).map((a) => (
        <Card key={a.key} style={styles.alert}>
          <View style={styles.alertIcon}><Ionicons name="warning-outline" size={18} color={colors.onInk} /></View>
          <View style={{ flex: 1 }}>
            <Txt variant="heading" color={colors.dangerInk}>{a.summary}</Txt>
            <Txt variant="caption" color={colors.dangerInk}>{a.description}{a.startsAt ? ` · since ${formatTime(a.startsAt)}` : ''}</Txt>
          </View>
          <Chip tone="ink" label={a.severity} />
          {grafanaUrl() ? <Button small variant="secondary" icon="analytics-outline" label="Grafana" onPress={() => Linking.openURL(grafanaUrl())} /> : null}
        </Card>
      ))}

      <View style={styles.metrics}>
        <Metric label="Flights today" value={flights.length} />
        <Metric label="Delayed" value={count((f) => f.status === 'DELAYED')} tone={colors.accentInk} />
        <Metric label="Cancelled" value={count((f) => f.status === 'CANCELLED')} tone={colors.dangerInk} />
        <Metric label="Seats open" value={flights.reduce((s, f) => s + f.seatsOpen, 0)} />
        <Metric label="Alerts firing" value={alerts.data?.opsAlerts.length ?? 0} tone={alerts.data?.opsAlerts.length ? colors.dangerInk : colors.ink} />
      </View>

      <View style={[styles.columns, wide && { flexDirection: 'row', alignItems: 'flex-start' }]}>
        <View style={{ flex: wide ? 1.7 : undefined, gap: space(3) }}>
          {flights.map((f) => <FlightRow key={f.flightNo} f={f} onChanged={() => board.refetch({ silent: true })} />)}
        </View>
        <View style={{ flex: wide ? 1 : undefined, gap: space(3) }}>
          <BagScanner />
          <VoucherRedeemer />
          <Card>
            <SectionHeader title="Live events" />
            {feed.length === 0 ? <Txt variant="caption" color={colors.inkSoft} style={{ marginTop: space(2) }}>Make a change and watch it arrive here through Debezium and Kafka.</Txt> : feed.map((e) => (
              <View key={e.id} style={styles.feedRow}>
                <Txt variant="micro" color={colors.inkFaint} tabular style={{ width: 58 }}>{new Date(e.at).toLocaleTimeString('en-GB')}</Txt>
                <Chip tone={e.type === 'ops.alert' ? 'danger' : e.type === 'flight.updated' ? 'accent' : 'sky'} label={e.type} />
                <Txt variant="caption" style={{ flex: 1 }} numberOfLines={1}>{e.text}</Txt>
              </View>
            ))}
          </Card>
        </View>
      </View>
    </Screen>
  );
}

function describe(type, d) {
  if (type === 'flight.updated') return `${d.flightNo}: ${d.changed.join(', ')} → ${d.status}, gate ${d.gate ?? '–'}`;
  if (type === 'ops.alert') return `${d.status}: ${d.summary}`;
  if (type === 'seats.changed') return `flight ${d.flightId}: ${d.seats.map((s) => `${s.seatNo} ${s.status.toLowerCase()}`).slice(0, 3).join(', ')}${d.seats.length > 3 ? '…' : ''}`;
  return JSON.stringify(d).slice(0, 80);
}

function Metric({ label, value, tone = colors.ink }) {
  return (
    <View style={styles.metric}>
      <Txt variant="micro" color={colors.inkSoft}>{label}</Txt>
      <Txt variant="title" color={tone} tabular>{value}</Txt>
    </View>
  );
}

function FlightRow({ f, onChanged }) {
  const [busy, setBusy] = useState(null);
  const [gate, setGate] = useState('');
  const run = async (key, vars) => {
    setBusy(key);
    try {
      await gql(UPDATE, { f: f.flightNo, ...vars });
      onChanged();
    } catch (e) {
      toast({ title: `Couldn't update ${f.flightNo}`, body: e.message, tone: 'danger', icon: 'alert-circle-outline' });
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card>
      <View style={styles.rowHead}>
        <View style={{ flex: 1 }}>
          <Txt variant="heading">{f.flightNo} · {f.origin} → {f.destination}</Txt>
          <Txt variant="caption" color={colors.inkSoft} tabular>
            {f.delayMinutes ? `${formatTime(f.scheduledDep)} → ${formatTime(f.estimatedDep)}` : formatTime(f.scheduledDep)} · gate {f.gate ?? '–'} · {f.seatsOpen} seats open
          </Txt>
        </View>
        <FlightStatusChip status={f.status} delayMinutes={f.delayMinutes} />
      </View>
      <View style={styles.actions}>
        {ACTIONS.map((a) => (
          <Button key={a.label} small variant={a.vars.status === 'CANCELLED' ? 'ghost' : 'secondary'} label={a.label} loading={busy === a.label} onPress={() => run(a.label, a.vars)} />
        ))}
        <View style={styles.gateInline}>
          <Field small placeholder="Gate" value={gate} onChangeText={(t) => setGate(t.toUpperCase())} maxLength={3} autoCapitalize="characters" style={{ width: 76 }} />
          <Button small label="Set" loading={busy === 'gate'} disabled={!/^[A-Z]\d{1,2}$/.test(gate)} onPress={() => run('gate', { gate }).then(() => setGate(''))} />
        </View>
      </View>
    </Card>
  );
}

function BagScanner() {
  const [tag, setTag] = useState('SA101-0001');
  const [airport, setAirport] = useState('COK');
  const [busy, setBusy] = useState(null);
  const scan = async (stage) => {
    setBusy(stage);
    try {
      const { recordBagScan: bag } = await gql(SCAN, { tag, stage, airport });
      toast({ title: `Scanned ${bag.tag}`, body: `Now at ${bag.currentStage.replace('_', ' ').toLowerCase()}`, tone: 'success', icon: 'barcode-outline' });
    } catch (e) {
      toast({ title: 'Scan rejected', body: e.message, tone: 'danger', icon: 'alert-circle-outline' });
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card>
      <SectionHeader title="Bag scanner" />
      <View style={[styles.gateRow, { marginTop: space(3) }]}>
        <Field label="Bag tag" value={tag} onChangeText={(t) => setTag(t.toUpperCase())} style={{ flex: 2 }} />
        <Field label="Airport" value={airport} onChangeText={(t) => setAirport(t.toUpperCase())} maxLength={3} style={{ flex: 1 }} />
      </View>
      <View style={[styles.actions, { marginTop: space(3) }]}>
        {STAGES.map(([stage, label]) => <Button key={stage} small variant="secondary" icon="barcode-outline" label={label} loading={busy === stage} onPress={() => scan(stage)} />)}
      </View>
    </Card>
  );
}

function VoucherRedeemer() {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const redeem = async () => {
    setBusy(true);
    try {
      const { redeemVoucher: v } = await gql(REDEEM, { code: code.trim() });
      toast({ title: 'Voucher accepted', body: `${v.type === 'HOTEL' ? 'Hotel' : 'Meal'} · ${v.amount} ${v.currency}`, tone: 'success', icon: 'checkmark-circle-outline' });
      setCode('');
    } catch (e) {
      const words = { ALREADY_REDEEMED: 'This voucher was already used.', INVALID_CODE: 'This code is not a genuine voucher.' };
      toast({ title: 'Voucher refused', body: words[e.code] ?? e.message, tone: 'danger', icon: 'close-circle-outline' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <SectionHeader title="Redeem voucher" />
      <View style={[styles.gateRow, { marginTop: space(3) }]}>
        <Field placeholder="Scan or type code" value={code} onChangeText={setCode} autoCapitalize="characters" style={{ flex: 1 }} />
        <Button small label="Redeem" loading={busy} disabled={code.trim().length < 5} onPress={redeem} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space(3) },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: space(3) },
  metric: { flexGrow: 1, flexBasis: 140, backgroundColor: colors.card, borderRadius: radius.md, padding: space(3.5), borderWidth: 1, borderColor: colors.cardEdge },
  columns: { gap: space(4) },
  rowHead: { flexDirection: 'row', alignItems: 'flex-start', gap: space(3) },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space(2), marginTop: space(3) },
  gateRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space(2), marginTop: space(3) },
  gateInline: { flexDirection: 'row', alignItems: 'center', gap: space(1.5) },
  alert: { flexDirection: 'row', alignItems: 'center', gap: space(3), backgroundColor: colors.dangerSoft, borderColor: '#F6C9CB' },
  alertIcon: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center' },
  feedRow: { flexDirection: 'row', alignItems: 'center', gap: space(2), marginTop: space(2.5) },
});
