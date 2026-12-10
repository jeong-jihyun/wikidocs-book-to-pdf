'use client';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Api, JobStatus } from '@/lib/api';
import { DEFAULTS, loadSettings, saveSettings, Settings } from '@/lib/storage';
import { ProgressScreen } from './ProgressScreen';
import { TocScreen } from './TocScreen';
import { Stepper, StepKey } from './Stepper';
import { ResultScreen } from './ResultScreen';
import { SettingsScreen } from './SettingsScreen';
import { BookScreen } from './BookScreen';
import { AppHeader } from './AppHeader';

type Screen = 'loading' | StepKey;

export default function Home() {
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [screen, setScreen] = useState<Screen>('loading');
  const [result, setResult] = useState<JobStatus | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const api = useMemo(() => new Api(settings.serverUrl, settings.apiKey), [settings.serverUrl, settings.apiKey]);

  const update = useCallback((p: Partial<Settings>) => {
    const next = { ...settingsRef.current, ...p };
    settingsRef.current = next;
    setSettings(next);
    saveSettings(next);
  }, []);

  // 처음 열 때: 저장된 설정을 읽고, 전에 시작한 작업이 있으면 이어서 보여줌
  useEffect(() => {
    (async () => {
      const s = loadSettings();
      settingsRef.current = s;
      setSettings(s);
      if (s.lastJobId && s.serverUrl && s.apiKey) {
        try {
          const j = await new Api(s.serverUrl, s.apiKey).getJob(s.lastJobId);
          if (j.status === 'done') { setResult(j); setScreen('result'); return; }
          if (j.status === 'queued' || j.status === 'running') { setScreen('progress'); return; }
        } catch { /* 서버가 잊었거나 연결 안 됨 → 설정 화면으로 */ }
      }
      setScreen(s.serverUrl && s.apiKey ? 'book' : 'settings'); // 서버 설정이 없으면 설정 탭부터
    })();
  }, []);

  const openActive = useCallback(async () => {
    try {
      const j = await api.getJob(settingsRef.current.lastJobId);
      if (j.status === 'done') { setResult(j); setScreen('result'); } else setScreen('progress');
    } catch {
      update({ lastJobId: '' });
    }
  }, [api, update]);

  const handleDone = useCallback((j: JobStatus) => { setResult(j); setScreen('result'); }, []);
  // 목차 화면에서 작업이 끝나면 화면은 그대로 두고 결과만 저장(4 결과 탭이 열림)
  const saveResult = useCallback((j: JobStatus) => { if (j.status === 'done') setResult((cur) => cur ?? j); }, []);
  const resetAll = useCallback(() => { update({ lastJobId: '' }); setResult(null); setScreen('book'); }, [update]);

  return (
    <main className="wrap">
      <AppHeader />
      {screen === 'loading' ? <div style={{ textAlign: 'center', marginTop: 120 }}><span className="spin" style={{ color: 'var(--primary)' }} /></div> : null}
      {screen === 'settings' ? <SettingsScreen settings={settings} update={update} /> : null}
      {screen === 'book' ? (
        <BookScreen settings={settings} update={update} api={api} activeJobId={settings.lastJobId} onGoSettings={() => setScreen('settings')}
          onStarted={(id) => { update({ lastJobId: id }); setResult(null); setScreen('progress'); }} onOpenActive={openActive} />
      ) : null}
      {screen === 'toc' ? <TocScreen api={api} jobId={settings.lastJobId} onJob={saveResult} onGoProgress={() => setScreen('progress')} /> : null}
      {screen === 'progress' ? (
        <ProgressScreen api={api} jobId={settings.lastJobId} onDone={handleDone} onLeave={() => setScreen('book')} onReset={resetAll} onOpenToc={() => setScreen('toc')}
          onShowResult={(j) => { setResult(j); setScreen('result'); }} />
      ) : null}
      {screen === 'result' && result ? (
        <ResultScreen api={api} initial={result} settings={settings} onNew={resetAll} onSettings={() => setScreen('settings')} />
      ) : null}
      {screen !== 'loading' ? (
        <Stepper current={screen} enabled={{ book: true, settings: true, toc: !!settings.lastJobId, progress: !!settings.lastJobId, result: !!result }} onGo={setScreen} />
      ) : null}
    </main>
  );
}
