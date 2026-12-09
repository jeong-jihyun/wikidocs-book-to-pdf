'use client';
// 설정 탭(맨 끝): 서버 연결 + 구글 드라이브. 고친 값은 '저장' 버튼을 눌러야 반영됩니다.
import React, { useMemo, useState } from 'react';
import { Api } from '@/lib/api';
import { Settings } from '@/lib/storage';
import { FolderPicker } from './FolderPicker';
import { Btn, Card, Field, Label, Note, StepBadge, Tone } from './ui';

type Msg = { tone: Tone; text: string } | null;

const KEYS = ['serverUrl', 'apiKey', 'googleSession', 'googleEmail', 'driveFolderId', 'driveFolderName'] as const;
type Draft = Pick<Settings, (typeof KEYS)[number]>;
const pick = (s: Settings): Draft => ({
  serverUrl: s.serverUrl, apiKey: s.apiKey, googleSession: s.googleSession,
  googleEmail: s.googleEmail, driveFolderId: s.driveFolderId, driveFolderName: s.driveFolderName,
});

export function SettingsScreen({ settings, update }: { settings: Settings; update: (p: Partial<Settings>) => void }) {
  const [draft, setDraft] = useState<Draft>(() => pick(settings));
  const set = (p: Partial<Draft>) => { setDraft((d) => ({ ...d, ...p })); setSaved(false); };
  // 입력 중인 값(저장 전)으로 서버에 연결해 보기 위한 연결 도구
  const api = useMemo(() => new Api(draft.serverUrl, draft.apiKey), [draft.serverUrl, draft.apiKey]);
  const dirty = KEYS.some((k) => draft[k] !== settings[k]);
  const [saved, setSaved] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [serverMsg, setServerMsg] = useState<Msg>(null);
  const [loggingIn, setLoggingIn] = useState(false);
  const [driveMsg, setDriveMsg] = useState<Msg>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const signedIn = !!draft.googleSession && !!draft.googleEmail;
  const save = () => { update({ ...draft, serverUrl: draft.serverUrl.trim(), apiKey: draft.apiKey.trim() }); setSaved(true); };

  const testServer = async () => {
    setTesting(true);
    setServerMsg({ tone: 'warn', text: '서버에 연결하는 중… (잠든 서버는 1분쯤 걸려요)' });
    try {
      await api.health();
      const p = await api.ping();
      setServerMsg({ tone: 'ok', text: p.google_configured ? '연결 성공 · API 키 확인됨 · 구글 로그인 준비됨' : '연결 성공 · API 키 확인됨 · (서버에 구글 로그인 설정이 아직 없어요)' });
    } catch (e: any) {
      setServerMsg({ tone: 'err', text: e?.message ?? '연결에 실패했습니다.' });
    } finally {
      setTesting(false);
    }
  };

  const googleLogin = async () => {
    setLoggingIn(true); setDriveMsg(null);
    // 팝업 차단을 피하려고 버튼을 누른 즉시 빈 창을 먼저 열고, 주소는 나중에 채움
    const popup = window.open('', '_blank');
    try {
      const { session_id, url } = await api.googleStart();
      if (popup) popup.location.href = url; else window.open(url, '_blank');
      // 구글 화면에서 끝까지 진행할 때까지(최대 2분) 서버에 로그인됐는지 확인
      for (let i = 0; i < 120; i++) {
        const info = await api.googleSession(session_id);
        if (info.signed_in) {
          try { popup?.close(); } catch { /* 이미 닫힘 */ }
          set({ googleSession: session_id, googleEmail: info.email || '로그인됨', driveFolderId: '', driveFolderName: '' });
          setDriveMsg({ tone: 'ok', text: '구글 로그인이 완료되었습니다. 저장할 폴더를 고른 뒤 맨 아래 "저장"을 눌러 주세요.' });
          return;
        }
        await new Promise((r) => setTimeout(r, 1000));
      }
      setDriveMsg({ tone: 'warn', text: '로그인이 끝나지 않았습니다. 구글 화면에서 끝까지 진행한 뒤 다시 눌러 주세요.' });
    } catch (e: any) {
      try { popup?.close(); } catch { /* 무시 */ }
      setDriveMsg({ tone: 'err', text: e?.message ?? '구글 로그인에 실패했습니다.' });
    } finally {
      setLoggingIn(false);
    }
  };

  const googleLogout = async () => {
    try { if (draft.googleSession) await api.googleLogout(draft.googleSession); } catch { /* 서버가 이미 잊었어도 상관없음 */ }
    set({ googleSession: '', googleEmail: '', driveFolderId: '', driveFolderName: '' });
    setDriveMsg(null);
  };

  return (
    <>
      <h1>설정</h1>
      <p className="sub">한 번만 해 두는 설정입니다. 고친 뒤 맨 아래 "저장"을 눌러야 반영돼요.</p>

      <Card>
        <StepBadge n="설정" title="서버 연결" />
        <Field label="서버 주소" hint="Render 에 올린 서버 주소 (예: https://wikidocs-book-to-pdf.onrender.com)"
          type="url" value={draft.serverUrl} onChange={(e) => set({ serverUrl: e.target.value })} placeholder="https://...onrender.com" />
        <Field label="API 키" hint="Render 환경변수 API_KEY 값을 그대로 붙여넣으세요 (이 브라우저에만 저장됩니다)"
          type={showKey ? 'text' : 'password'} value={draft.apiKey} onChange={(e) => set({ apiKey: e.target.value })} placeholder="붙여넣기" autoComplete="off" />
        <Btn title={showKey ? 'API 키 숨기기' : 'API 키 보기'} kind="ghost" onClick={() => setShowKey(!showKey)} />
        <Btn title="연결 테스트" kind="secondary" onClick={testServer} loading={testing} />
        {serverMsg ? <div style={{ marginTop: 10 }}><Note text={serverMsg.text} tone={serverMsg.tone} /></div> : null}
      </Card>

      <Card>
        <StepBadge n="설정" title="구글 드라이브에 저장 (선택)" />
        {signedIn ? (
          <>
            <Label text="로그인한 계정" />
            <div style={{ fontSize: 16 }}>{draft.googleEmail}</div>
            <Label text="저장할 폴더" />
            <div style={{ fontSize: 16, color: draft.driveFolderId ? 'var(--ink)' : 'var(--sub)' }}>
              {draft.driveFolderId ? draft.driveFolderName : '아직 고르지 않았어요'}
            </div>
            <Btn title={draft.driveFolderId ? '폴더 다시 고르기' : '저장할 폴더 고르기'} onClick={() => setPickerOpen(true)} />
            <Btn title="구글 로그아웃" kind="ghost" onClick={googleLogout} />
          </>
        ) : (
          <>
            <Note text="로그인하면 완성된 PDF 를 내 드라이브 폴더에 바로 저장할 수 있어요. 건너뛰어도 PDF 를 내려받을 수 있습니다." />
            <Btn title="구글 계정으로 로그인" kind="secondary" onClick={googleLogin} loading={loggingIn} />
          </>
        )}
        {driveMsg ? <div style={{ marginTop: 10 }}><Note text={driveMsg.text} tone={driveMsg.tone} /></div> : null}
      </Card>

      {dirty ? <Note tone="warn" text="저장하지 않은 변경이 있어요. 아래 저장 버튼을 눌러야 반영됩니다." /> : saved ? <Note tone="ok" text="저장했습니다." /> : null}
      <Btn title="저장" onClick={save} disabled={!dirty} />

      {pickerOpen ? (
        <FolderPicker api={api} session={draft.googleSession} onClose={() => setPickerOpen(false)}
          onPick={(f) => { set({ driveFolderId: f.id, driveFolderName: f.name }); setPickerOpen(false); }} />
      ) : null}
    </>
  );
}
