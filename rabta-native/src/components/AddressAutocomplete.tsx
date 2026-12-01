import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRabtaPreferences } from '../lib/preferences';

export type KuwaitAddressResult = {
  label: string;
  area: string;
  street: string;
  building: string;
  lat: number;
  lng: number;
};

type Suggestion = {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
  address?: Record<string, string>;
};

type Props = {
  label: string;
  value: string;
  placeholder?: string;
  onChange: (value: string) => void;
  onSelect: (result: KuwaitAddressResult) => void;
  language?: 'en' | 'ar';
};

export default function AddressAutocomplete({ label, value, placeholder, onChange, onSelect, language }: Props) {
  const preferences = useRabtaPreferences();
  const activeLanguage = language ?? preferences.language;
  const isRTL = activeLanguage === 'ar';
  const [query, setQuery] = useState(value ?? '');
  const [results, setResults] = useState<Suggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState('');

  useEffect(() => { setQuery(value ?? ''); }, [value]);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 3) { setResults([]); setSearchError(''); setLoading(false); return; }
    let active = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      setSearchError('');
      try {
        const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=kw&limit=6&accept-language=' + activeLanguage + '&q=' + encodeURIComponent(term);
        const response = await fetch(url, { headers: { Accept: 'application/json', 'Accept-Language': activeLanguage, 'User-Agent': 'RABTA-Mobile/1.0' } });
        if (!response.ok) throw new Error('Address search is temporarily unavailable.');
        const data = await response.json() as Suggestion[];
        if (active) setResults(Array.isArray(data) ? data : []);
      } catch {
        if (active) { setResults([]); setSearchError('Could not load suggestions. Check your internet connection or enter the address manually.'); }
      } finally {
        if (active) setLoading(false);
      }
    }, 1100);
    return () => { active = false; clearTimeout(timer); };
  }, [query, activeLanguage]);

  const select = (item: Suggestion) => {
    const a = item.address ?? {};
    const area = a.suburb || a.neighbourhood || a.city_district || a.town || a.city || a.village || a.county || '';
    const street = a.road || a.pedestrian || a.residential || '';
    const building = a.house_number || a.building || '';
    const lat = Number(item.lat), lng = Number(item.lon);
    const labelText = item.display_name || [area, street, building].filter(Boolean).join(', ');
    setQuery(labelText);
    setResults([]);
    onChange(labelText);
    onSelect({ label: labelText, area, street, building, lat, lng });
  };

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      <TextInput value={query} onChangeText={v => { setQuery(v); onChange(v); }} placeholder={placeholder ?? label} placeholderTextColor="#89938C" style={[styles.input, isRTL ? styles.rtlInput : styles.ltrInput]} writingDirection={isRTL ? 'rtl' : 'ltr'} textAlign={isRTL ? 'right' : 'left'} autoCorrect={false}/>
      {loading ? <View style={styles.status}><ActivityIndicator size="small" color="#173F35"/><Text style={styles.hint}>Searching Kuwait addresses…</Text></View> : null}
      {searchError ? <Text style={styles.error}>{searchError}</Text> : null}
      {results.length ? <View style={styles.results}>{results.map(item => <Pressable key={String(item.place_id)} onPress={() => select(item)} style={styles.result}><Text style={[styles.resultText, isRTL ? styles.rtlText : styles.ltrText]}>{item.display_name}</Text></Pressable>)}</View> : null}
      {!loading && query.trim().length >= 3 && !results.length && !searchError ? <Text style={styles.hint}>No matching address found. You can still enter the address manually and pin it on the map.</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 12 },
  label: { fontSize: 12, fontWeight: '700', color: '#4E5B53', marginBottom: 6 },
  input: { borderWidth: 1, borderColor: '#D8E0D9', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, color: '#202824', backgroundColor: '#FCFDFC', fontSize: 14 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 9 },
  hint: { color: '#66716B', fontSize: 11, marginTop: 6 },
  error: { color: '#A83228', fontSize: 11, marginTop: 6 },
  results: { borderWidth: 1, borderColor: '#D8E0D9', borderRadius: 10, marginTop: 5, backgroundColor: '#FFFFFF', overflow: 'hidden' },
  result: { padding: 11, borderBottomWidth: 1, borderBottomColor: '#EEF1ED' },
  resultText: { color: '#202824', fontSize: 12, lineHeight: 18 },
  ltrInput: { writingDirection: 'ltr', textAlign: 'left' },
  rtlInput: { writingDirection: 'rtl', textAlign: 'right' },
  ltrText: { writingDirection: 'ltr', textAlign: 'left' },
  rtlText: { writingDirection: 'rtl', textAlign: 'right' },
});
