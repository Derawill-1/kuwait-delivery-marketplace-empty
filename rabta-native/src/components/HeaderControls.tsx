import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRabtaPreferences } from '../lib/preferences';

type Props = {
  /** Unread notification count; pass undefined to hide the bell. */
  unread?: number;
  onBell?: () => void;
};

/** Compact header group: language, appearance and notifications, shared by Rider and Vendor. */
export default function HeaderControls({ unread, onBell }: Props) {
  const { theme, language, setTheme, setLanguage, isRTL } = useRabtaPreferences();
  const showBell = unread !== undefined && !!onBell;
  const badge = unread && unread > 0 ? (unread > 99 ? '99+' : String(unread)) : '';
  return (
    <View style={[styles.group, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={language === 'en' ? 'Switch language to Arabic' : 'التبديل إلى الإنجليزية'}
        onPress={() => setLanguage(language === 'en' ? 'ar' : 'en')} style={styles.btn} hitSlop={4}>
        <Text style={styles.lang}>{language === 'en' ? 'ع' : 'EN'}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={theme === 'dark' ? (language === 'ar' ? 'الوضع الفاتح' : 'Switch to light mode') : (language === 'ar' ? 'الوضع الداكن' : 'Switch to dark mode')}
        onPress={() => setTheme(theme === 'dark' ? 'light' : 'dark')} style={styles.btn} hitSlop={4}>
        <Text style={styles.glyph}>{theme === 'dark' ? '☀' : '☾'}</Text>
      </Pressable>
      {showBell ? (
        <Pressable accessibilityRole="button" accessibilityLabel={(language === 'ar' ? 'الإشعارات' : 'Notifications') + (badge ? `, ${badge}` : '')}
          onPress={onBell} style={styles.btn} hitSlop={4}>
          <Text style={styles.glyph}>🔔</Text>
          {badge ? <View style={styles.badge}><Text style={styles.badgeText}>{badge}</Text></View> : null}
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { alignItems: 'center', gap: 6, padding: 3, borderRadius: 16, borderWidth: 1, borderColor: '#78978C', backgroundColor: 'rgba(255,255,255,0.08)' },
  btn: { minWidth: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  glyph: { color: '#FFFFFF', fontSize: 20, fontWeight: '800' },
  lang: { color: '#FFFFFF', fontSize: 16, fontWeight: '900' },
  badge: { position: 'absolute', top: 1, right: 1, minWidth: 17, height: 17, paddingHorizontal: 4, borderRadius: 9, backgroundColor: '#E5484D', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#0F3D2B' },
  badgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '900', writingDirection: 'ltr' },
});
