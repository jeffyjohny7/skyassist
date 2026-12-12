import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import QRCode from 'react-native-qrcode-svg';
import { maskPnr, navigate, useLiveEvent, useLiveStatus, useQuery } from '@skyassist/core';
import {
  Button, Card, Chip, EmptyState, ErrorNote, FlightStatusChip, LiveDot, Loading, RouteLine, Screen, SectionHeader, Txt,
  colors, formatDay, formatDuration, formatMoney, formatTime, radius, space, toast,
} from '@skyassist/ui';

// One request for the whole screen: the BFF joins Postgres (booking, vouchers) and MongoDB (bags).
const TRIP = `query FlightStatus {
  myTrip {
    pnr seatNo passenger { firstName }
    flight { id flightNo origin destination scheduledDep estimatedDep delayMinutes status gate seatsOpen }
    vouchers { id code type amount currency status reason expiresAt }
    bags { tag currentStage }
    unreadNotifications
  }
}`;

const STAGE = { CHECK_IN: 'Checked in', SECURITY: 'Security screened', LOADED: 'Loaded on aircraft', ARRIVED: 'At the belt' };
const DISRUPTION_MINUTES = 120;

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export default function FlightStatus() {
  const { data, error, loading, refetch, setData } = useQuery(TRIP);
  const live = useLiveStatus();
  const [changed, setChanged] = useState([]);

  // Live: the flight row changed in Postgres -> Debezium -> Kafka -> BFF -> here, about a second later.
  useLiveEvent('flight.updated', (f) => {
    setData((d) => {
      if (!d || String(d.myTrip.flight.id) !== String(f.flightId)) return d;
      const flight = { ...d.myTrip.flight, status: f.status, gate: f.gate, estimatedDep: f.estimatedDep, delayMinutes: f.delayMinutes };
      return { ...d, myTrip: { ...d.myTrip, flight } };
    });
    setChanged(f.changed ?? []);
  });
  useLiveEvent('trip.changed', () => refetch({ silent: true }));
  useLiveEvent('resync', () => refetch({ silent: true })); // back from background / reconnected
  useLiveEvent('notification', (n) => { if (n.kind === 'VOUCHER' || n.kind === 'REBOOKING') refetch({ silent: true }); });

  useEffect(() => {
    if (!changed.length) return undefined;
    const t = setTimeout(() => setChanged([]), 4000);
    return () => clearTimeout(t);
  }, [changed]);

  if (loading && !data) return <Loading label="Finding your trip" />;
  if (error && !data) return <Screen><ErrorNote message={error.message} onRetry={refetch} /></Screen>;
  const trip = data.myTrip;
  const f = trip.flight;
  const delayed = f.delayMinutes > 0 && f.status !== 'CANCELLED';
  const disrupted = f.status === 'CANCELLED' || f.delayMinutes >= DISRUPTION_MINUTES;
  const boarding = new Date(new Date(f.estimatedDep).getTime() - 40 * 60_000).toISOString();
  const flash = (field) => changed.includes(field);

  return (
    <Screen>
      <View>
        <Txt variant="title">{greeting()}, {trip.passenger.firstName}</Txt>
        <Txt color={colors.inkSoft}>Booking {maskPnr(trip.pnr)} · {formatDay(f.scheduledDep)}</Txt>
      </View>

      <Card padded={false}>
        <View style={styles.heroTop}>
          <View>
            <Txt variant="heading">{f.flightNo}</Txt>
            <Txt variant="caption" color={colors.inkSoft}>Economy · Seat {trip.seatNo}</Txt>
          </View>
          <FlightStatusChip status={f.status} delayMinutes={f.delayMinutes} />
        </View>
        <View style={{ padding: space(4), paddingTop: space(3) }}>
          <RouteLine
            origin={f.origin}
            destination={f.destination}
            time={formatTime(f.estimatedDep)}
            strikeTime={delayed ? formatTime(f.scheduledDep) : null}
            timeLabel={f.status === 'CANCELLED' ? 'Was due' : 'Departs'}
          />
          <View style={styles.stats}>
            <Stat label="Gate" value={f.gate ?? '–'} highlight={flash('gate')} />
            <Stat label="Boarding" value={f.status === 'CANCELLED' ? '–' : formatTime(boarding)} highlight={flash('estimatedDep')} />
            <Stat label="Seat" value={trip.seatNo} />
          </View>
          <View style={styles.liveRow}>
            <LiveDot status={live} />
            <Txt variant="micro" color={colors.inkSoft}>
              {changed.length ? `Just updated: ${changed.map(labelOf).join(', ')}` : live === 'online' ? 'Live. Changes appear here instantly' : 'Reconnecting for live updates'}
            </Txt>
          </View>
        </View>
      </Card>

      {disrupted ? (
        <Card style={{ backgroundColor: colors.accentSoft, borderColor: '#FFD8C8' }}>
          <View style={{ flexDirection: 'row', gap: space(3) }}>
            <View style={styles.alertIcon}><Ionicons name="time-outline" size={18} color={colors.onInk} /></View>
            <View style={{ flex: 1 }}>
              <Txt variant="heading" color={colors.accentInk}>
                {f.status === 'CANCELLED' ? 'Your flight is cancelled' : `Delayed by ${formatDuration(f.delayMinutes)}`}
              </Txt>
              <Txt color={colors.accentInk} style={{ marginTop: 2 }}>
                Pick a later flight in a few taps. We hold your seat for 3 minutes while you decide.
                {trip.vouchers.length ? ' Your meal voucher is ready below.' : ''}
              </Txt>
            </View>
          </View>
          <Button label="See other flights" icon="swap-horizontal" onPress={() => navigate('seat-rebooking')} style={{ marginTop: space(4) }} />
        </Card>
      ) : null}

      <SectionHeader title="Your vouchers" />
      {trip.vouchers.length ? trip.vouchers.map((v) => <Voucher key={v.id} v={v} />) : (
        <Card><EmptyState icon="ticket-outline" title="No vouchers needed" body="If your flight is delayed over 2 hours, meal and hotel vouchers appear here automatically." /></Card>
      )}

      <SectionHeader title="Your bags" action={trip.bags.length ? 'Track' : null} onAction={() => navigate('baggage-tracker')} />
      <Pressable onPress={() => navigate('baggage-tracker')} accessibilityRole="button">
        <Card style={styles.bagRow}>
          <View style={styles.bagIcon}><Ionicons name="briefcase-outline" size={18} color={colors.ink} /></View>
          <View style={{ flex: 1 }}>
            <Txt variant="bodyStrong">{trip.bags.length} checked bag{trip.bags.length === 1 ? '' : 's'}</Txt>
            <Txt variant="caption" color={colors.inkSoft}>
              {trip.bags.map((b) => `${b.tag}: ${STAGE[b.currentStage] ?? 'Not scanned yet'}`).join('  ·  ') || 'No bags on this booking'}
            </Txt>
          </View>
          {trip.unreadNotifications ? <Chip tone="accent" label={`${trip.unreadNotifications} new`} /> : <Ionicons name="chevron-forward" size={18} color={colors.inkFaint} />}
        </Card>
      </Pressable>
    </Screen>
  );
}

const labelOf = (field) => ({ gate: 'gate', status: 'status', estimatedDep: 'departure time' }[field] ?? field);

function Stat({ label, value, highlight }) {
  return (
    <View style={[styles.stat, highlight && { backgroundColor: colors.accentSoft }]}>
      <Txt variant="micro" color={highlight ? colors.accentInk : colors.inkSoft}>{label}</Txt>
      <Txt variant="title" color={highlight ? colors.accentInk : colors.ink} tabular>{value}</Txt>
    </View>
  );
}

const VOUCHER = { MEAL: { label: 'Meal voucher', icon: 'restaurant-outline' }, HOTEL: { label: 'Hotel night', icon: 'bed-outline' } };

function Voucher({ v }) {
  const meta = VOUCHER[v.type] ?? VOUCHER.MEAL;
  const usable = v.status === 'ISSUED';
  const copy = () => toast({ title: 'Show this QR code at the counter', body: v.code, icon: 'qr-code-outline' });
  return (
    <Card style={[styles.voucher, !usable && { opacity: 0.6 }]}>
      <Pressable onPress={copy} style={styles.qr} accessibilityLabel={`QR code for ${meta.label}`}>
        <QRCode value={v.code} size={88} color={colors.ink} backgroundColor="#FFFFFF" />
      </Pressable>
      <View style={{ flex: 1, gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name={meta.icon} size={15} color={colors.inkSoft} />
          <Txt variant="caption" color={colors.inkSoft}>{meta.label}</Txt>
        </View>
        <Txt variant="title" tabular>{formatMoney(v.amount, v.currency)}</Txt>
        <Chip tone={usable ? 'success' : 'muted'} label={usable ? `Valid until ${formatTime(v.expiresAt)}` : v.status === 'REDEEMED' ? 'Used' : 'Expired'} />
        <Txt variant="micro" color={colors.inkFaint} numberOfLines={1}>{v.code}</Txt>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  heroTop: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: space(4), paddingVertical: space(3),
    backgroundColor: colors.skySoft, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg,
  },
  stats: { flexDirection: 'row', gap: space(2), marginTop: space(4) },
  stat: { flex: 1, backgroundColor: colors.muted, borderRadius: radius.md, paddingVertical: space(2.5), paddingHorizontal: space(3) },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: space(2), marginTop: space(3) },
  alertIcon: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  voucher: { flexDirection: 'row', gap: space(4), alignItems: 'center' },
  qr: { padding: 8, backgroundColor: '#FFFFFF', borderRadius: radius.md, borderWidth: 1, borderColor: colors.line },
  bagRow: { flexDirection: 'row', alignItems: 'center', gap: space(3) },
  bagIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.muted, alignItems: 'center', justifyContent: 'center' },
});
