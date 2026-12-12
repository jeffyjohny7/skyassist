import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { gql, navigate, useDebounced, useLiveEvent, useQuery } from '@skyassist/core';
import {
  Button, Card, Chip, EmptyState, ErrorNote, Loading, Screen, SeatLegend, SeatMap, Txt,
  colors, formatDuration, formatTime, radius, seatPosition, space, toast,
} from '@skyassist/ui';

const ALTERNATIVES = `query Alternatives {
  myTrip { seatNo flight { id flightNo origin destination estimatedDep } }
  alternatives {
    cache { source latencyMs }
    items { id flightNo origin destination scheduledDep estimatedDep delayMinutes status gate seatsOpen soldOut }
  }
}`;
const SEATS = `query Seats($flightNo: String!) {
  seatMap(flightNo: $flightNo) { flightNo cache { source latencyMs } seats { seatNo row cabin status } }
}`;
const HOLD = `mutation Hold($f: String!, $s: String!) { holdSeat(flightNo: $f, seatNo: $s) { flightNo seatNo heldUntil } }`;
const CONFIRM = `mutation Confirm($f: String!, $s: String!) { confirmRebooking(flightNo: $f, seatNo: $s) { seatNo flight { flightNo estimatedDep gate } } }`;

const MESSAGES = {
  SEAT_TAKEN: 'Someone just took that seat. Pick another one.',
  HOLD_EXPIRED: 'Your 3-minute hold ran out. Pick the seat again.',
  NOT_AN_ALTERNATIVE: 'That flight isn\'t a rebooking option for your trip.',
};

export default function SeatRebooking() {
  const alts = useQuery(ALTERNATIVES);
  const [flightNo, setFlightNo] = useState(null);
  const [seat, setSeat] = useState(null);
  const [hold, setHold] = useState(null); // { flightNo, seatNo, heldUntil }
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const [left, setLeft] = useState(0);

  const options = alts.data?.alternatives.items ?? [];
  const current = options.find((o) => o.flightNo === flightNo);
  const seats = useQuery(SEATS, { flightNo }, { skip: !flightNo });

  // Default to the first flight that still has seats.
  useEffect(() => {
    if (!flightNo && options.length) setFlightNo((options.find((o) => !o.soldOut) ?? options[0]).flightNo);
  }, [options, flightNo]);

  // Hold countdown (the server releases the seat when it reaches zero).
  useEffect(() => {
    if (!hold) return undefined;
    const tick = () => {
      const s = Math.max(0, Math.round((new Date(hold.heldUntil) - Date.now()) / 1000));
      setLeft(s);
      if (s === 0) { setHold(null); toast({ title: 'Hold expired', body: `Seat ${hold.seatNo} is open to others again.`, icon: 'time-outline' }); }
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [hold]);

  // Live seat changes from other passengers (CDC on the seats table, batched by the BFF).
  const refreshCounts = useDebounced(() => alts.refetch({ silent: true }), 800);
  useLiveEvent('seats.changed', ({ flightId, seats: changes }) => {
    refreshCounts();
    if (!current || String(current.id) !== String(flightId)) return;
    const next = new Map(changes.map((c) => [c.seatNo, c.status]));
    seats.setData((d) => d && ({ ...d, seatMap: { ...d.seatMap, seats: d.seatMap.seats.map((s) => (next.has(s.seatNo) ? { ...s, status: next.get(s.seatNo) } : s)) } }));
    const mineHeld = hold && hold.seatNo === seat;
    if (seat && !mineHeld && next.has(seat) && next.get(seat) !== 'AVAILABLE') {
      setSeat(null);
      toast({ title: `Seat ${seat} was just taken`, body: 'Another passenger got there first. Pick another seat.', tone: 'accent', icon: 'person-outline' });
    }
  });

  useLiveEvent('resync', () => {
    alts.refetch({ silent: true });
    if (flightNo) seats.refetch({ silent: true });
  });

  const pickFlight = (o) => {
    if (o.soldOut || o.flightNo === flightNo) return;
    setFlightNo(o.flightNo);
    setSeat(null);
    setHold(null);
  };

  const holdSeat = async () => {
    setBusy(true);
    try {
      const { holdSeat: h } = await gql(HOLD, { f: flightNo, s: seat });
      setHold(h);
    } catch (e) {
      toast({ title: 'Couldn\'t hold that seat', body: MESSAGES[e.code] ?? e.message, tone: 'accent', icon: 'alert-circle-outline' });
      if (e.code === 'SEAT_TAKEN') { setSeat(null); seats.refetch({ silent: true }); }
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    setBusy(true);
    try {
      const { confirmRebooking: trip } = await gql(CONFIRM, { f: hold.flightNo, s: hold.seatNo });
      setDone(trip);
      setHold(null);
    } catch (e) {
      toast({ title: 'Couldn\'t confirm', body: MESSAGES[e.code] ?? e.message, tone: 'accent', icon: 'alert-circle-outline' });
      if (e.code === 'HOLD_EXPIRED') setHold(null);
    } finally {
      setBusy(false);
    }
  };

  const delayVsMine = useMemo(() => {
    const mine = alts.data?.myTrip.flight.estimatedDep;
    return (o) => (mine ? Math.round((new Date(o.estimatedDep) - new Date(mine)) / 60000) : 0);
  }, [alts.data]);

  if (done) return <Done trip={done} />;
  if (alts.loading && !alts.data) return <Loading label="Finding later flights" />;
  if (alts.error && !alts.data) return <Screen><ErrorNote message={alts.error.message} onRetry={alts.refetch} /></Screen>;
  const mine = alts.data.myTrip;

  return (
    <Screen>
      <View>
        <Txt variant="title">Pick a new flight</Txt>
        <Txt color={colors.inkSoft}>{mine.flight.origin} → {mine.flight.destination} · now on {mine.flight.flightNo}, seat {mine.seatNo}</Txt>
      </View>

      {options.length === 0 ? (
        <Card><EmptyState icon="airplane-outline" title="No other flights on your route today" body="We'll alert you here as soon as one opens up." /></Card>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(3), paddingVertical: space(2), paddingHorizontal: 2 }} style={{ marginVertical: -space(2), overflow: 'visible' }}>
          {options.map((o) => {
            const active = o.flightNo === flightNo;
            const diff = delayVsMine(o);
            return (
              <Pressable key={o.flightNo} onPress={() => pickFlight(o)} disabled={o.soldOut} accessibilityRole="button" accessibilityState={{ selected: active, disabled: o.soldOut }}>
                <Card style={[styles.flight, active && styles.flightActive, o.soldOut && { opacity: 0.5 }]}>
                  <Txt variant="caption" color={colors.inkSoft}>{o.flightNo}</Txt>
                  <Txt variant="title" tabular>{formatTime(o.estimatedDep)}</Txt>
                  <Txt variant="micro" color={colors.inkSoft}>{diff === 0 ? 'Same time as yours' : `${formatDuration(Math.abs(diff))} ${diff > 0 ? 'after' : 'before'} yours`}</Txt>
                  <Chip
                    style={{ marginTop: space(2) }}
                    tone={o.soldOut ? 'muted' : o.seatsOpen <= 5 ? 'accent' : 'success'}
                    label={o.soldOut ? 'Sold out' : `${o.seatsOpen} seat${o.seatsOpen === 1 ? '' : 's'} left`}
                  />
                </Card>
              </Pressable>
            );
          })}
        </ScrollView>
      )}

      {current ? (
        <Card>
          <View style={styles.mapHead}>
            <View>
              <Txt variant="heading">{current.flightNo} · {formatTime(current.estimatedDep)}</Txt>
              <Txt variant="caption" color={colors.inkSoft}>Gate {current.gate ?? '–'} · tap an open seat</Txt>
            </View>
            {seats.data ? <Chip tone="sky" icon="flash-outline" label={`live · ${Math.round(seats.data.seatMap.cache.latencyMs)} ms`} /> : null}
          </View>
          {seats.data ? (
            <SeatMap seats={seats.data.seatMap.seats} selected={hold?.seatNo ?? seat} mine={null} onSelect={hold ? null : (id) => setSeat((s) => (s === id ? null : id))} />
          ) : <Loading label="Loading seats" />}
          <View style={{ marginTop: space(3) }}><SeatLegend /></View>
        </Card>
      ) : null}

      {current ? (
        <Card style={styles.action}>
          <View style={{ flex: 1 }}>
            <Txt variant="caption" color={colors.inkSoft}>{hold ? 'Held for you' : seat ? 'Selected' : 'No seat yet'}</Txt>
            <Txt variant="heading">{seat || hold ? `Seat ${hold?.seatNo ?? seat}` : 'Pick a seat'}</Txt>
            {seat || hold ? <Txt variant="micro" color={colors.inkSoft}>{seatPosition(hold?.seatNo ?? seat)} · Economy</Txt> : null}
          </View>
          {hold ? (
            <Button label={`Confirm · ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`} icon="checkmark" onPress={confirm} loading={busy} />
          ) : (
            <Button label="Hold seat" icon="lock-closed-outline" onPress={holdSeat} disabled={!seat} loading={busy} />
          )}
        </Card>
      ) : null}
      {hold ? (
        <View style={styles.holdNote}>
          <Ionicons name="lock-closed" size={12} color={colors.inkSoft} />
          <Txt variant="micro" color={colors.inkSoft}>Nobody else can take {hold.seatNo} until the timer ends.</Txt>
        </View>
      ) : null}
    </Screen>
  );
}

function Done({ trip }) {
  return (
    <Screen>
      <Card style={{ alignItems: 'center', paddingVertical: space(8) }}>
        <View style={styles.doneIcon}><Ionicons name="checkmark" size={28} color={colors.onInk} /></View>
        <Txt variant="title" style={{ marginTop: space(4) }}>You're on {trip.flight.flightNo}</Txt>
        <Txt color={colors.inkSoft} style={{ textAlign: 'center', marginTop: space(1) }}>
          Seat {trip.seatNo} · departs {formatTime(trip.flight.estimatedDep)} · gate {trip.flight.gate ?? 'soon'}
        </Txt>
        <Txt variant="caption" color={colors.inkSoft} style={{ textAlign: 'center', marginTop: space(3) }}>
          Your checked bags move to the new flight with you.
        </Txt>
        <Button label="View my trip" onPress={() => navigate('flight-status')} style={{ marginTop: space(6), alignSelf: 'stretch' }} />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flight: { width: 150, padding: space(3.5), borderWidth: 2, borderColor: 'transparent' },
  flightActive: { borderColor: colors.ink },
  mapHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: space(2) },
  action: { flexDirection: 'row', alignItems: 'center', gap: space(3) },
  holdNote: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: -space(2), paddingHorizontal: space(2) },
  doneIcon: { width: 60, height: 60, borderRadius: radius.pill, backgroundColor: colors.success, alignItems: 'center', justifyContent: 'center' },
});
