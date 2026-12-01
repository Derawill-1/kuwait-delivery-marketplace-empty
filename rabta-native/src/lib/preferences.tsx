import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

type ThemeMode = 'light' | 'dark';
type Language = 'en' | 'ar';
type Preferences = {
  theme: ThemeMode;
  language: Language;
  isDark: boolean;
  isRTL: boolean;
  setTheme: (value: ThemeMode) => void;
  setLanguage: (value: Language) => void;
  t: (english: string, arabic?: string) => string;
};
const STORAGE_KEY = 'rabta.native.preferences.v1';
const Context = createContext<Preferences | null>(null);

export function PreferencesProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>('light');
  const [language, setLanguageState] = useState<Language>('en');
  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(STORAGE_KEY).then(raw => {
      if (!mounted || !raw) return;
      try {
        const saved = JSON.parse(raw) as { theme?: ThemeMode; language?: Language };
        if (saved.theme === 'light' || saved.theme === 'dark') setThemeState(saved.theme);
        if (saved.language === 'en' || saved.language === 'ar') setLanguageState(saved.language);
      } catch { /* Ignore invalid local preferences and keep safe defaults. */ }
    }).catch(() => undefined);
    return () => { mounted = false; };
  }, []);
  const setTheme = (value: ThemeMode) => {
    setThemeState(value);
    void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ theme: value, language })).catch(() => undefined);
  };
  const setLanguage = (value: Language) => {
    setLanguageState(value);
    void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ theme, language: value })).catch(() => undefined);
  };
  const value = useMemo<Preferences>(() => ({
    theme, language, isDark: theme === 'dark', isRTL: language === 'ar',
    setTheme, setLanguage,
    t: (english, arabic) => language === 'ar' && arabic ? arabic : english,
  }), [theme, language]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useRabtaPreferences() {
  const value = useContext(Context);
  if (!value) throw new Error('RABTA preferences must be used inside PreferencesProvider.');
  return value;
}

export function AccountPreferences() {
  const { theme, language, isDark, setTheme, setLanguage, t } = useRabtaPreferences();
  return (
    <View style={[styles.panel, isDark && styles.panelDark]}>
      <Text style={[styles.heading, isDark && styles.textDark]}>{t('Preferences', 'التفضيلات')}</Text>
      <Text style={[styles.label, isDark && styles.mutedDark]}>{t('Appearance', 'المظهر')}</Text>
      <View style={styles.options}>
        <Pressable accessibilityRole="button" accessibilityState={{ selected: theme === 'light' }} onPress={() => setTheme('light')} style={[styles.option, isDark && styles.optionDark, theme === 'light' && styles.selected]}><Text style={[styles.optionText, isDark && styles.optionTextDark, theme === 'light' && styles.selectedText]}>{t('Light', 'فاتح')}</Text></Pressable>
        <Pressable accessibilityRole="button" accessibilityState={{ selected: theme === 'dark' }} onPress={() => setTheme('dark')} style={[styles.option, isDark && styles.optionDark, theme === 'dark' && styles.selected]}><Text style={[styles.optionText, isDark && styles.optionTextDark, theme === 'dark' && styles.selectedText]}>{t('Dark', 'داكن')}</Text></Pressable>
      </View>
      <Text style={[styles.label, isDark && styles.mutedDark]}>{t('Language', 'اللغة')}</Text>
      <View style={styles.options}>
        <Pressable accessibilityRole="button" accessibilityState={{ selected: language === 'en' }} onPress={() => setLanguage('en')} style={[styles.option, language === 'en' && styles.selected]}><Text style={[styles.optionText, language === 'en' && styles.selectedText]}>English</Text></Pressable>
        <Pressable accessibilityRole="button" accessibilityState={{ selected: language === 'ar' }} onPress={() => setLanguage('ar')} style={[styles.option, language === 'ar' && styles.selected]}><Text style={[styles.optionText, language === 'ar' && styles.selectedText]}>العربية</Text></Pressable>
      </View>
      <Text style={[styles.hint, isDark && styles.mutedDark]}>{t('Your preference is saved on this device.', 'يتم حفظ تفضيلاتك على هذا الجهاز.')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { backgroundColor: '#FFFFFF', borderColor: '#E1E7E1', borderWidth: 1, borderRadius: 14, padding: 15, marginTop: 14 },
  panelDark: { backgroundColor: '#1B2822', borderColor: '#34483D' },
  heading: { color: '#202824', fontSize: 16, fontWeight: '900' },
  textDark: { color: '#F0F5F1' },
  label: { color: '#56615A', fontSize: 12, fontWeight: '800', marginTop: 14, marginBottom: 7 },
  mutedDark: { color: '#B7C5BC' },
  options: { flexDirection: 'row', gap: 8 },
  option: { flex: 1, borderRadius: 9, borderWidth: 1, borderColor: '#D5DED7', paddingVertical: 11, alignItems: 'center', backgroundColor: '#F7F9F7' },
  optionDark: { backgroundColor: '#263B30', borderColor: '#40564A' },
  optionTextDark: { color: '#D6E2DA' },
  selected: { backgroundColor: '#173F35', borderColor: '#173F35' },
  optionText: { color: '#34423A', fontSize: 13, fontWeight: '800' },
  selectedText: { color: '#FFFFFF' },
  hint: { color: '#7A867E', fontSize: 11, marginTop: 12 },
});
