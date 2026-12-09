'use client';
// 2단계 설정값 입력 + 6단계 구글 로그인
import React, { useMemo, useState } from 'react';
import { Api, JobConfig } from '@/lib/api';
import { Settings } from '@/lib/storage';
import { FolderPicker } from './FolderPicker';
import { Btn, Card, Field, Label, Note, StepBadge, SwitchRow, Tone } from './ui';

type Msg = { tone: Tone; text: string } | null;
const BOOK_RE = /^https?:\/\/(www\.)?wikidocs\.net\/book\/\d+\/?$/i;

export function SettingsScreen({ settings, update, api, activeJobId, onStarted, onOpenActive }: {
  settings: Settings; update: (p: Partial<Settings>) => void; api: Api; activeJobId: string;
  onStarted: (id: string) => void; onOpenActive: () => void;
}) {
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [serverMsg, setServerMsg] = useState<Msg>(null);
  const [loggingIn, setLoggingIn] = useState(false);
  const [driveMsg, setDriveMsg] = useState<Msg>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startMsg, setStartMsg] = useState<Msg>(null);
  const signedIn = !!settings.googleSession && !!settings.googleEmail;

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
          update({ googleSession: session_id, googleEmail: info.email || '로그인됨', driveFolderId: '', driveFolderName: '' });
          setDriveMsg({ tone: 'ok', text: '구글 로그인이 완료되었습니다. 이제 저장할 폴더를 골라 주세요.' });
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
    try { if (settings.googleSession) await api.googleLogout(settings.googleSession); } catch { /* 서버가 이미 잊었어도 상관없음 */ }
    update({ googleSession: '', googleEmail: '', driveFolderId: '', driveFolderName: '' });
    setDriveMsg(null);
  };

  const cfg = useMemo(() => ({
    maxPages: parseInt(settings.maxPages || '0', 10),
    delay: parseFloat((settings.delaySec || '1').replace(',', '.')),
  }), [settings.maxPages, settings.delaySec]);

  const start = async () => {
    setStartMsg(null);
    if (!settings.serverUrl.trim()) return setStartMsg({ tone: 'err', text: '서버 주소를 입력해 주세요.' });
    if (!settings.apiKey.trim()) return setStartMsg({ tone: 'err', text: 'API 키를 입력해 주세요.' });
    if (!BOOK_RE.test(settings.bookUrl.trim())) return setStartMsg({ tone: 'err', text: '책 주소는 https://wikidocs.net/book/숫자 형식이어야 합니다.' });
    if (Number.isNaN(cfg.maxPages) || cfg.maxPages < 0) return setStartMsg({ tone: 'err', text: '변환할 페이지 수는 0 이상의 숫자로 입력해 주세요. (0 = 전체)' });
    if (Number.isNaN(cfg.delay) || cfg.delay < 0 || cfg.delay > 30) return setStartMsg({ tone: 'err', text: '요청 간격은 0~30 사이 숫자(초)로 입력해 주세요.' });
    const body: JobConfig = {
      book_url: settings.bookUrl.trim(),
      output_name: settings.outputName.trim() || 'wikidocs_book.pdf',
      max_pages: cfg.maxPages, delay_sec: cfg.delay,
      include_toc: settings.includeToc, include_images: settings.includeImages,
      relay: true, // 위키독스가 서버 주소를 막아서, 내 브라우저(북마크릿)가 받아 서버로 보냅니다
    };
    setStarting(true);
    try {
      const { id } = await api.createJob(body);
      onStarted(id);
    } catch (e: any) {
      setStartMsg({ tone: 'err', text: e?.message ?? '시작하지 못했습니다.' });
    } finally {
      setStarting(false);
    }
  };

  return (
    <>
      <h1>위키독스 → PDF</h1>
      <p className="sub">책 주소만 넣으면 서버가 모든 페이지를 모아 PDF 한 권으로 만들어 줍니다.</p>

      {activeJobId ? (
        <Card tone="warn">
          <div style={{ color: 'var(--warn)', fontWeight: 700 }}>이전에 시작한 작업이 있어요</div>
          <Btn title="진행 상황 / 결과 보기" kind="secondary" onClick={onOpenActive} />
        </Card>
      ) : null}

      <Card>
        <StepBadge n="1" title="서버 연결" />
        <Field label="서버 주소" hint="Render 에 올린 서버 주소 (예: https://wikidocs-book-to-pdf.onrender.com)"
          type="url" value={settings.serverUrl} onChange={(e) => update({ serverUrl: e.target.value })} placeholder="https://...onrender.com" />
        <Field label="API 키" hint="Render 환경변수 API_KEY 값을 그대로 붙여넣으세요 (이 브라우저에만 저장됩니다)"
          type={showKey ? 'text' : 'password'} value={settings.apiKey} onChange={(e) => update({ apiKey: e.target.value })} placeholder="붙여넣기" autoComplete="off" />
        <Btn title={showKey ? 'API 키 숨기기' : 'API 키 보기'} kind="ghost" onClick={() => setShowKey(!showKey)} />
        <Btn title="연결 테스트" kind="secondary" onClick={testServer} loading={testing} />
        {serverMsg ? <div style={{ marginTop: 10 }}><Note text={serverMsg.text} tone={serverMsg.tone} /></div> : null}
      </Card>

      <Card>
        <StepBadge n="1" title="책과 변환 옵션" />
        <Field label="책 주소" type="url" value={settings.bookUrl} onChange={(e) => update({ bookUrl: e.target.value })} placeholder="https://wikidocs.net/book/17550" />
        <Field label="PDF 파일 이름" type="text" value={settings.outputName} onChange={(e) => update({ outputName: e.target.value })} />
        <Field label="변환할 페이지 수" hint="0 = 전체. 처음엔 5 정도로 시험해 보세요 (앞에서부터 그 개수만)"
          type="text" inputMode="numeric" value={settings.maxPages} onChange={(e) => update({ maxPages: e.target.value.replace(/[^0-9]/g, '') })} />
        <Field label="요청 간격(초)" hint="위키독스 서버에 부담을 주지 않도록 페이지 사이에 쉬는 시간. 기본 1"
          type="text" inputMode="decimal" value={settings.delaySec} onChange={(e) => update({ delaySec: e.target.value.replace(/[^0-9.,]/g, '') })} />
        <SwitchRow label="PDF 앞에 목차 넣기" value={settings.includeToc} onChange={(v) => update({ includeToc: v })} />
        <SwitchRow label="그림 포함하기" hint="끄면 더 빠르고 파일이 작아집니다" value={settings.includeImages} onChange={(v) => update({ includeImages: v })} />
      </Card>

      <Card>
        <StepBadge n="1" title="구글 드라이브에 저장 (선택)" />
        {signedIn ? (
          <>
            <Label text="로그인한 계정" />
            <div style={{ fontSize: 16 }}>{settings.googleEmail}</div>
            <Label text="저장할 폴더" />
            <div style={{ fontSize: 16, color: settings.driveFolderId ? 'var(--ink)' : 'var(--sub)' }}>
              {settings.driveFolderId ? settings.driveFolderName : '아직 고르지 않았어요'}
            </div>
            <Btn title={settings.driveFolderId ? '폴더 다시 고르기' : '저장할 폴더 고르기'} onClick={() => setPickerOpen(true)} />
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

      {startMsg ? <Card tone={startMsg.tone}><Note text={startMsg.text} tone={startMsg.tone} /></Card> : null}
      <Btn title="변환 시작" onClick={start} loading={starting} />
      <p className="small">본인이 열람할 수 있는 공개 책을 개인 소장용으로 변환하는 용도로만 사용하세요. 저작권은 원저자에게 있습니다.</p>

      {pickerOpen ? (
        <FolderPicker api={api} session={settings.googleSession} onClose={() => setPickerOpen(false)}
          onPick={(f) => { update({ driveFolderId: f.id, driveFolderName: f.name }); setPickerOpen(false); }} />
      ) : null}
    </>
  );
}
