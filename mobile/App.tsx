import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Platform, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Api, JobStatus } from './src/api';
import { WikiWebViewHost } from './src/WikiWebView';
import { ProgressScreen } from './src/screens/ProgressScreen';
import { TocScreen } from './src/screens/TocScreen';
import { Stepper, StepKey } from './src/Stepper';
import { ResultScreen } from './src/screens/ResultScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { BookScreen } from './src/screens/BookScreen';
import { DEFAULTS, loadSettings, saveSettings, Settings } from './src/storage';
import { C } from './src/ui';
import { AppHeader } from './src/AppHeader';
import { useJobNotifier } from './src/useJobNotifier';

type Screen = 'loading' | StepKey;

export default function App() {
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [screen, setScreen] = useState<Screen>('loading');
  const [result, setResult] = useState<JobStatus | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const api = useMemo(() => new Api(settings.serverUrl, settings.apiKey), [settings.serverUrl, settings.apiKey]);

  // 진행 상황을 폰 상단 알림으로 (어느 탭에 있든, 앱이 가려져도)
  useJobNotifier(api, Platform.OS === 'web' ? '' : settings.lastJobId);

  const update = useCallback((p: Partial<Settings>) => {
    const next = { ...settingsRef.current, ...p };
    settingsRef.current = next;
    setSettings(next);
    saveSettings(next);
  }, []);

  // 앱을 켤 때: 저장된 설정을 읽고, 전에 시작한 작업이 있으면 이어서 보여줌
  useEffect(() => {
    (async () => {
      const s = await loadSettings();
      settingsRef.current = s;
      setSettings(s);
      if (s.lastJobId && s.serverUrl && s.apiKey) {
        try {
          const j = await new Api(s.serverUrl, s.apiKey).getJob(s.lastJobId);
          if (j.status === 'done') {
            setResult(j);
            setScreen('result');
          } else if (j.status === 'queued' || j.status === 'running') {
            setScreen('progress');
          } else {
            setScreen('book');
          }
          return;
        } catch {
          /* 서버가 잊었거나 연결 안 됨 → 책 변환 화면으로 */
        }
      }
      // 서버 설정이 아직 없으면 설정 탭부터, 있으면 책 변환 탭
      setScreen(s.serverUrl && s.apiKey ? 'book' : 'settings');
    })();
  }, []);

  // 안드로이드 뒤로가기: 다른 탭에서는 책 변환 화면으로 (작업은 서버에서 계속됨)
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen === 'toc' || screen === 'progress' || screen === 'result' || screen === 'settings') {
        setScreen('book');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [screen]);

  const openActive = useCallback(async () => {
    try {
      const j = await api.getJob(settingsRef.current.lastJobId);
      if (j.status === 'done') {
        setResult(j);
        setScreen('result');
      } else {
        setScreen('progress');
      }
    } catch {
      update({ lastJobId: '' });
    }
  }, [api, update]);

  const handleDone = useCallback((j: JobStatus) => {
    setResult(j);
    setScreen('result');
  }, []);

  // 목차 화면에서 작업이 끝나면 화면은 그대로 두고 결과만 저장(4 결과 탭이 열림)
  const saveResult = useCallback((j: JobStatus) => {
    if (j.status === 'done') setResult((cur) => cur ?? j);
  }, []);

  const resetAll = useCallback(() => {
    update({ lastJobId: '' });
    setResult(null);
    setScreen('book');
  }, [update]);

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      {/* 위키독스 페이지를 받아 오는 보이지 않는 웹뷰(앱에서만 사용) */}
      {Platform.OS !== 'web' ? <WikiWebViewHost /> : null}
      {/* 웹: 넓은 화면에서는 가운데 폰 폭으로 보여 줌 */}
      <View style={{ flex: 1, width: '100%', maxWidth: 560, alignSelf: 'center', backgroundColor: C.bg }}>
      <AppHeader />
      <View style={{ flex: 1 }}>
      {screen === 'loading' ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg }}>
          <ActivityIndicator size="large" color={C.primary} />
        </View>
      ) : null}
      {screen === 'settings' ? <SettingsScreen settings={settings} update={update} /> : null}
      {screen === 'book' ? (
        <BookScreen
          settings={settings}
          update={update}
          api={api}
          onGoSettings={() => setScreen('settings')}
          activeJobId={settings.lastJobId}
          onStarted={(id) => {
            update({ lastJobId: id });
            setResult(null);
            setScreen('progress');
          }}
          onOpenActive={openActive}
        />
      ) : null}
      {screen === 'toc' ? (
        <TocScreen api={api} jobId={settings.lastJobId} onJob={saveResult} onGoProgress={() => setScreen('progress')} />
      ) : null}
      {screen === 'progress' ? (
        <ProgressScreen
          api={api}
          jobId={settings.lastJobId}
          onDone={handleDone}
          onLeave={() => setScreen('book')}
          onReset={resetAll}
          onOpenToc={() => setScreen('toc')}
          onShowResult={(j) => {
            setResult(j);
            setScreen('result');
          }}
        />
      ) : null}
      {screen === 'result' && result ? (
        <ResultScreen
          api={api}
          initial={result}
          settings={settings}
          onNew={resetAll}
          onSettings={() => setScreen('settings')}
        />
      ) : null}
      </View>
      {screen !== 'loading' ? (
        <Stepper
          current={screen}
          enabled={{ book: true, settings: true, toc: !!settings.lastJobId, progress: !!settings.lastJobId, result: !!result }}
          onGo={setScreen}
        />
      ) : null}
      </View>
    </SafeAreaProvider>
  );
}
