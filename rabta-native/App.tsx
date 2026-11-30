import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView, type WebViewNavigation } from 'react-native-webview';

const configuredRole = process.env.EXPO_PUBLIC_APP_ROLE;
const role = configuredRole === 'vendor' || configuredRole === 'admin' ? configuredRole : 'rider';
const portalOrigin = (process.env.EXPO_PUBLIC_RABTA_PORTAL_URL || 'https://rabta-test-v2.derawill27.workers.dev').replace(/\/$/, '');
const portalPath = role === 'admin' ? '/admin' : role === 'vendor' ? '/vendor' : '/rider/app';
const portalUrl = portalOrigin + portalPath;

export default function App() {
  const web = useRef<WebView<{}>>(null);
  const canGoBack = useRef(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const onNavigationStateChange = useCallback((state: WebViewNavigation) => {
    canGoBack.current = state.canGoBack;
    setFailed(false);
  }, []);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (canGoBack.current) {
        web.current?.goBack();
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, []);

  const allowNavigation = useCallback((request: { url: string }) => {
    const url = request.url;
    if (url.startsWith(portalOrigin) || url.startsWith('about:blank') || url.startsWith('blob:') || url.startsWith('data:')) return true;
    if (url.startsWith('mailto:') || url.startsWith('tel:') || url.startsWith('sms:') || url.startsWith('geo:')) {
      void Linking.openURL(url).catch(() => undefined);
      return false;
    }
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void Linking.openURL(url).catch(() => undefined);
      return false;
    }
    return false;
  }, []);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <StatusBar style="light" />
      <WebView<{}>
        ref={web}
        source={{ uri: portalUrl }}
        style={styles.web}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        sharedCookiesEnabled
        thirdPartyCookiesEnabled
        geolocationEnabled
        allowsBackForwardNavigationGestures
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        javaScriptCanOpenWindowsAutomatically
        setSupportMultipleWindows={false}
        mixedContentMode="never"
        startInLoadingState
        onLoadStart={() => setLoading(true)}
        onLoadEnd={() => setLoading(false)}
        onError={() => { setLoading(false); setFailed(true); }}
        onHttpError={(event) => {
          if (event.nativeEvent.statusCode >= 500) setFailed(true);
        }}
        onNavigationStateChange={onNavigationStateChange}
        onShouldStartLoadWithRequest={allowNavigation}
        renderLoading={() => (
          <View style={styles.state}>
            <Text style={styles.logo}>RABTA</Text>
            <ActivityIndicator size="large" color="#173F35" />
            <Text style={styles.message}>Opening your {role} portal…</Text>
          </View>
        )}
        renderError={() => (
          <View style={styles.state}>
            <Text style={styles.logo}>RABTA</Text>
            <Text style={styles.errorTitle}>Unable to load the portal</Text>
            <Text style={styles.message}>Check your internet connection and reopen the app.</Text>
          </View>
        )}
      />
      {failed && !loading ? (
        <View style={styles.failureOverlay}>
          <Text style={styles.failureText}>Connection interrupted.</Text>
          <Pressable onPress={() => { setFailed(false); setLoading(true); web.current?.reload(); }} style={styles.retryButton}><Text style={styles.retryText}>Try again</Text></Pressable>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#173F35' },
  web: { flex: 1, backgroundColor: '#F7F8F6' },
  state: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, backgroundColor: '#F7F8F6' },
  logo: { color: '#173F35', fontSize: 30, fontWeight: '900', letterSpacing: 4, marginBottom: 28 },
  message: { color: '#66716A', fontSize: 14, textAlign: 'center', marginTop: 14 },
  errorTitle: { color: '#26342C', fontSize: 19, fontWeight: '800', marginTop: 12 },
  failureOverlay: { position: 'absolute', left: 12, right: 12, bottom: 12, backgroundColor: '#FFF1D6', borderRadius: 12, padding: 12 },
  failureText: { color: '#805600', textAlign: 'center', fontSize: 12, fontWeight: '600' },
  retryButton: { alignSelf: 'center', marginTop: 8, backgroundColor: '#173F35', paddingHorizontal: 18, paddingVertical: 9, borderRadius: 9 },
  retryText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
});
