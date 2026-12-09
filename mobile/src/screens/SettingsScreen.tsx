// 설정 탭(맨 끝): 서버 연결 + 구글 드라이브. 고친 값은 '저장' 버튼을 눌러야 반영됩니다.
import * as WebBrowser from 'expo-web-browser';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Api } from '../api';
import { Settings } from '../storage';
import { Btn, Card, C, Field, Label, Note, StepBadge } from '../ui';
import { FolderPicker } from './FolderPicker';

type Msg = { tone: 'ok' | 'warn' | 'err'; text: string } | null;

const KEYS = ['serverUrl', 'apiKey', 'googleSession', 'googleEmail', 'driveFolderId', 'driveFolderName'] as const;
type Draft = Pick<Settings, (typeof KEYS)[number]>;
const pick = (s: Settings): Draft => ({
  serverUrl: s.serverUrl, apiKey: s.apiKey, googleSession: s.googleSession,
  googleEmail: s.googleEmail, driveFolderId: s.driveFolderId, driveFolderName: s.driveFolderName,
});

export function SettingsScreen({ settings, update }: { settings: Settings; update: (p: Partial<Settings>) => void }) {
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState<Draft>(() => pick(settings));
  const set = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));
  // 입력 중인 값(저장 전)으로 서버에 연결해 보기 위한 연결 도구
  const api = React.useMemo(() => new Api(draft.serverUrl, draft.apiKey), [draft.serverUrl, draft.apiKey]);
  const dirty = KEYS.some((k) => draft[k] !== settings[k]);
  const [saved, setSaved] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [serverMsg, setServerMsg] = useState<Msg>(null);
  const [loggingIn, setLoggingIn] = useState(false);
  const [driveMsg, setDriveMsg] = useState<Msg>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  const save = () => {
    update({ ...draft, serverUrl: draft.serverUrl.trim(), apiKey: draft.apiKey.trim() });
    setSaved(true);
  };

  const signedIn = !!draft.googleSession && !!draft.googleEmail;

  const testServer = async () => {
    setTesting(true);
    setServerMsg({ tone: 'warn', text: '서버에 연결하는 중… (잠든 서버는 1분쯤 걸려요)' });
    try {
      await api.health();
      const p = await api.ping();
      setServerMsg({
        tone: 'ok',
        text: p.google_configured
          ? '연결 성공 · API 키 확인됨 · 구글 로그인 준비됨'
          : '연결 성공 · API 키 확인됨 · (서버에 구글 로그인 설정이 아직 없어요)',
      });
    } catch (e: any) {
      setServerMsg({ tone: 'err', text: e?.message ?? '연결에 실패했습니다.' });
    } finally {
      setTesting(false);
    }
  };

  const googleLogin = async () => {
    setLoggingIn(true);
    setDriveMsg(null);
    try {
      const isWeb = Platform.OS === 'web';
      // 웹: 팝업 차단을 피하려고 눌린 즉시 빈 창을 먼저 열고, 주소는 나중에 채움
      const popup: any = isWeb ? window.open('', '_blank') : null;
      const { session_id, url } = await api.googleStart();
      if (isWeb) {
        if (popup) popup.location.href = url;
        else window.open(url, '_blank');
      } else {
        await WebBrowser.openAuthSessionAsync(url, 'wikidocs2pdf://auth');
      }
      // 브라우저 창을 닫은 뒤(웹은 로그인이 끝날 때까지), 서버가 로그인을 확인했는지 기다리며 확인
      for (let i = 0; i < (isWeb ? 120 : 8); i++) {
        const info = await api.googleSession(session_id);
        if (info.signed_in) {
          try { popup?.close(); } catch {}
          set({ googleSession: session_id, googleEmail: info.email || '로그인됨', driveFolderId: '', driveFolderName: '' });
          setDriveMsg({ tone: 'ok', text: '구글 로그인이 완료되었습니다. 저장할 폴더를 고른 뒤 맨 아래 "저장"을 눌러 주세요.' });
          return;
        }
        await new Promise((r) => setTimeout(r, 1000));
      }
      setDriveMsg({ tone: 'warn', text: '로그인이 끝나지 않았습니다. 구글 화면에서 끝까지 진행한 뒤 다시 눌러 주세요.' });
    } catch (e: any) {
      setDriveMsg({ tone: 'err', text: e?.message ?? '구글 로그인에 실패했습니다.' });
    } finally {
      setLoggingIn(false);
    }
  };

  const googleLogout = async () => {
    try {
      if (draft.googleSession) await api.googleLogout(draft.googleSession);
    } catch {
      /* 서버가 이미 잊었어도 상관없음 */
    }
    set({ googleSession: '', googleEmail: '', driveFolderId: '', driveFolderName: '' });
    setDriveMsg(null);
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        style={{ flex: 1, backgroundColor: C.bg }}
        contentContainerStyle={{ padding: 16, paddingTop: 12, paddingBottom: insets.bottom + 40 }}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={{ fontSize: 24, fontWeight: '800', color: C.ink }}>설정</Text>
        <Text style={{ color: C.sub, marginTop: 4, marginBottom: 16 }}>
          한 번만 해 두는 설정입니다. 고친 뒤 맨 아래 "저장"을 눌러야 반영돼요.
        </Text>

        <Card>
          <StepBadge n="설정" title="서버 연결" />
          <Field
            label="서버 주소"
            hint="Render 에 올린 서버 주소 (예: https://wikidocs-book-to-pdf.onrender.com)"
            value={draft.serverUrl}
            onChangeText={(v) => { set({ serverUrl: v }); setSaved(false); }}
            keyboardType="url"
            placeholder="https://...onrender.com"
          />
          <Field
            label="API 키"
            hint="Render 환경변수 API_KEY 값을 그대로 붙여넣으세요"
            value={draft.apiKey}
            onChangeText={(v) => { set({ apiKey: v }); setSaved(false); }}
            secureTextEntry={!showKey}
            placeholder="붙여넣기"
          />
          <Btn title={showKey ? 'API 키 숨기기' : 'API 키 보기'} kind="ghost" onPress={() => setShowKey(!showKey)} />
          <Btn title="연결 테스트" kind="secondary" onPress={testServer} loading={testing} />
          {serverMsg ? <View style={{ marginTop: 10 }}><Note text={serverMsg.text} tone={serverMsg.tone} /></View> : null}
        </Card>

        <Card>
          <StepBadge n="설정" title="구글 드라이브에 저장 (선택)" />
          {signedIn ? (
            <>
              <Label text="로그인한 계정" />
              <Text style={{ color: C.ink, fontSize: 16 }}>{draft.googleEmail}</Text>
              <Label text="저장할 폴더" />
              <Text style={{ color: draft.driveFolderId ? C.ink : C.sub, fontSize: 16 }}>
                {draft.driveFolderId ? draft.driveFolderName : '아직 고르지 않았어요'}
              </Text>
              <Btn title={draft.driveFolderId ? '폴더 다시 고르기' : '저장할 폴더 고르기'} onPress={() => setPickerOpen(true)} />
              <Btn title="구글 로그아웃" kind="ghost" onPress={googleLogout} />
            </>
          ) : (
            <>
              <Note text="로그인하면 완성된 PDF 를 내 드라이브 폴더에 바로 저장할 수 있어요. 건너뛰어도 폰으로 받을 수 있습니다." />
              <Btn title="구글 계정으로 로그인" kind="secondary" onPress={googleLogin} loading={loggingIn} />
            </>
          )}
          {driveMsg ? <View style={{ marginTop: 10 }}><Note text={driveMsg.text} tone={driveMsg.tone} /></View> : null}
        </Card>

        {dirty ? <Note tone="warn" text="저장하지 않은 변경이 있어요. 아래 저장 버튼을 눌러야 반영됩니다." /> : saved ? <Note tone="ok" text="저장했습니다." /> : null}
        <Btn title="저장" onPress={save} disabled={!dirty} />
      </ScrollView>

      <FolderPicker
        visible={pickerOpen}
        api={api}
        session={draft.googleSession}
        onClose={() => setPickerOpen(false)}
        onPick={(f) => {
          set({ driveFolderId: f.id, driveFolderName: f.name });
          setPickerOpen(false);
        }}
      />
    </KeyboardAvoidingView>
  );
}
