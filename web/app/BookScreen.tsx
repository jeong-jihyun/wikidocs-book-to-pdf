'use client';
// 1단계: 책 주소와 변환 옵션을 정하고 "변환 시작"을 누르는 화면
// (서버 연결·구글 드라이브 같은 한 번만 해 두는 설정은 맨 끝 '설정' 탭에 있습니다)
import React, { useMemo, useState } from 'react';
import { Api, JobConfig } from '@/lib/api';
import { Settings } from '@/lib/storage';
import { Btn, Card, Field, Note, StepBadge, SwitchRow, Tone } from './ui';

type Msg = { tone: Tone; text: string } | null;
const BOOK_RE = /^https?:\/\/(www\.)?wikidocs\.net\/book\/\d+\/?$/i;

export function BookScreen({ settings, update, api, activeJobId, onStarted, onOpenActive, onGoSettings }: {
  settings: Settings; update: (p: Partial<Settings>) => void; api: Api; activeJobId: string;
  onStarted: (id: string) => void; onOpenActive: () => void; onGoSettings: () => void;
}) {
  const [starting, setStarting] = useState(false);
  const [startMsg, setStartMsg] = useState<Msg>(null);
  const needServer = !settings.serverUrl.trim() || !settings.apiKey.trim();

  const cfg = useMemo(() => ({
    maxPages: parseInt(settings.maxPages || '0', 10),
    delay: parseFloat((settings.delaySec || '1').replace(',', '.')),
  }), [settings.maxPages, settings.delaySec]);

  const start = async () => {
    setStartMsg(null);
    if (needServer) return setStartMsg({ tone: 'err', text: '먼저 맨 끝 "설정" 탭에서 서버 주소와 API 키를 입력하고 저장해 주세요.' });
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
      <p className="sub">책 주소만 넣으면 모든 페이지를 모아 PDF 한 권으로 만들어 줍니다.</p>

      {needServer ? (
        <Card tone="warn">
          <div style={{ color: 'var(--warn)', fontWeight: 700 }}>서버 연결 설정이 필요해요</div>
          <Btn title="⚙ 설정 탭으로 이동" kind="secondary" onClick={onGoSettings} />
        </Card>
      ) : null}

      {activeJobId ? (
        <Card tone="warn">
          <div style={{ color: 'var(--warn)', fontWeight: 700 }}>이전에 시작한 작업이 있어요</div>
          <Btn title="진행 상황 / 결과 보기" kind="secondary" onClick={onOpenActive} />
        </Card>
      ) : null}

      <Card>
        <StepBadge n="1" title="책과 변환 옵션" />
        <Field label="책 주소" type="url" value={settings.bookUrl} onChange={(e) => update({ bookUrl: e.target.value })} placeholder="https://wikidocs.net/book/17550" />
        <Field label="PDF 파일 이름" type="text" value={settings.outputName} onChange={(e) => update({ outputName: e.target.value })} />
        <Field label="변환할 페이지 수" hint="0 = 전체 (기본). 시험해 볼 때만 5 같은 작은 수를 넣으세요 (앞에서부터 그 개수만)"
          type="text" inputMode="numeric" value={settings.maxPages} onChange={(e) => update({ maxPages: e.target.value.replace(/[^0-9]/g, '') })} />
        <Field label="요청 간격(초)" hint="위키독스 서버에 부담을 주지 않도록 페이지 사이에 쉬는 시간. 기본 1"
          type="text" inputMode="decimal" value={settings.delaySec} onChange={(e) => update({ delaySec: e.target.value.replace(/[^0-9.,]/g, '') })} />
        <SwitchRow label="PDF 앞에 목차 넣기" value={settings.includeToc} onChange={(v) => update({ includeToc: v })} />
        <SwitchRow label="그림 포함하기" hint="끄면 더 빠르고 파일이 작아집니다" value={settings.includeImages} onChange={(v) => update({ includeImages: v })} />
      </Card>

      {startMsg ? <Card tone={startMsg.tone}><Note text={startMsg.text} tone={startMsg.tone} /></Card> : null}
      <Btn title="변환 시작" onClick={start} loading={starting} />
      <p className="small">본인이 열람할 수 있는 공개 책을 개인 소장용으로 변환하는 용도로만 사용하세요. 저작권은 원저자에게 있습니다.</p>
    </>
  );
}
