import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import type { AppRole } from '../lib/authorization';

const copy: Record<AppRole, { label: string; line: string; symbol: string }> = {
  rider: { label: 'RABTA RIDER', line: 'Every delivery, connected.', symbol: '➜' },
  vendor: { label: 'RABTA BUSINESS', line: 'Your orders, moving forward.', symbol: '▣' },
  admin: { label: 'RABTA MANAGEMENT', line: 'One view. Connected operations.', symbol: '⌘' },
};

export default function LaunchAnimation({ role, onFinish }: { role: AppRole; onFinish: () => void }) {
  const opacity = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.82)).current;
  const drift = useRef(new Animated.Value(18)).current;
  const pulse = useRef(new Animated.Value(0.65)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 350, useNativeDriver: true }),
        Animated.delay(650),
        Animated.timing(opacity, { toValue: 0, duration: 350, useNativeDriver: true }),
      ]),
      Animated.spring(scale, { toValue: 1, speed: 11, bounciness: 7, useNativeDriver: true }),
      Animated.timing(drift, { toValue: 0, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 450, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.78, duration: 450, useNativeDriver: true }),
      ]),
    ]).start(() => onFinish());
  }, [drift, onFinish, opacity, pulse, scale]);

  const item = copy[role];
  return (
    <View style={styles.screen}>
      <Animated.View style={[styles.brandMark, { opacity, transform: [{ scale }] }]}>
        <View style={styles.markCore}><Text style={styles.markLetter}>R</Text></View>
        <Animated.View style={[styles.orbit, { opacity: pulse, transform: [{ rotate: '35deg' }] }]} />
        <Animated.View style={[styles.orbitSmall, { opacity: pulse }]} />
      </Animated.View>
      <Animated.View style={{ opacity, transform: [{ translateY: drift }] }}>
        <Text style={styles.brand}>RABTA</Text>
        <Text style={styles.role}>{item.label}</Text>
        <Text style={styles.line}>{item.line}</Text>
        <View style={styles.sequence}>
          {[0, 1, 2].map((n) => <View key={n} style={[styles.node, n === 1 && styles.nodeActive]} />)}
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#102F29', alignItems: 'center', justifyContent: 'center' },
  brandMark: { width: 104, height: 104, alignItems: 'center', justifyContent: 'center', marginBottom: 25 },
  markCore: { width: 68, height: 68, borderRadius: 23, backgroundColor: '#F5F8F5', alignItems: 'center', justifyContent: 'center' },
  markLetter: { color: '#173F35', fontSize: 43, fontWeight: '900', letterSpacing: -3 },
  orbit: { position: 'absolute', width: 100, height: 48, borderWidth: 2, borderColor: '#9BD3B5', borderRadius: 40 },
  orbitSmall: { position: 'absolute', width: 12, height: 12, borderRadius: 6, backgroundColor: '#9BD3B5', top: 7, right: 10 },
  brand: { color: '#FFFFFF', fontSize: 32, fontWeight: '900', letterSpacing: 5, textAlign: 'center' },
  role: { color: '#B9DDC9', fontSize: 12, fontWeight: '800', letterSpacing: 2, textAlign: 'center', marginTop: 12 },
  line: { color: '#E0EBE4', fontSize: 14, textAlign: 'center', marginTop: 12 },
  sequence: { flexDirection: 'row', justifyContent: 'center', gap: 9, marginTop: 30 },
  node: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#668A78' },
  nodeActive: { width: 22, backgroundColor: '#B9DDC9' },
});
