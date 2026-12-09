// 1단계: 책 주소와 변환 옵션을 정하고 "변환 시작"을 누르는 화면
// (서버 연결·구글 드라이브 같은 한 번만 해 두는 설정은 맨 끝 '설정' 탭에 있습니다)
import { runRelay } from '../relay';
import React, { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Api, JobConfig } from '../api';
import { Settings } from '../storage';
import { Btn, Card, C, Field, Note, StepBadge, SwitchRow } from '../ui';

const BOOK_RE = /^https:\/\/wikidocs\.net\/book\/\d+\/?$/;

type Msg = { tone: 'ok' | 'warn' | 'err'; text: string } | null;

export function BookScreen({
  settings,
  update,
  api,
  activeJobId,
  onStarted,
  onOpenActive,
  onGoSettings,
}: {
  settings: Settings;
  update: (p: Partial<Settings>) => void;
  api: Api;
  activeJobId: string;
  onStarted: (jobId: string) => void;
  onOpenActive: () => void;
  onGoSettings: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [starting, setStarting] = useState(false);
  const [startMsg, setStartMsg] = useState<Msg>(null);
  const needServer = !settings.serverUrl.trim() || !settings.apiKey.trim();

  const cfg = useMemo(() => {
    const maxPages = parseInt(settings.maxPages || '0', 10);
    const delay = parseFloat((settings.delaySec || '1').replace(',', '.'));
    return { maxPages, delay };
  }, [settings.maxPages, settings.delaySec]);

  const start = async () => {
    setStartMsg(null);
    if (needServer) return setStartMsg({ tone: 'err', text: '먼저 맨 끝 "설정" 탭에서 서버 주소와 API 키를 입력하고 저장해 주세요.' });
    if (!BOOK_RE.test(settings.bookUrl.trim()))
      return setStartMsg({ tone: 'err', text: '책 주소는 https://wikidocs.net/book/숫자 형식이어야 합니다.' });
    if (Number.isNaN(cfg.maxPages) || cfg.maxPages < 0)
      return setStartMsg({ tone: 'err', text: '변환할 페이지 수는 0 이상의 숫자로 입력해 주세요. (0 = 전체)' });
    if (Number.isNaN(cfg.delay) || cfg.delay < 0 || cfg.delay > 30)
      return setStartMsg({ tone: 'err', text: '요청 간격은 0~30 사이 숫자(초)로 입력해 주세요.' });

    const body: JobConfig = {
      book_url: settings.bookUrl.trim(),
      output_name: settings.outputName.trim() || 'wikidocs_book.pdf',
      max_pages: cfg.maxPages,
      delay_sec: cfg.delay,
      include_toc: settings.includeToc,
      include_images: settings.includeImages,
      // 앱(폰)은 위키독스를 폰의 인터넷으로 직접 받아 서버로 보냅니다. (서버 주소는 위키독스가 막음)
      relay: Platform.OS !== 'web',
    };
    setStarting(true);
    try {
      const { id } = await api.createJob(body);
      if (body.relay) void runRelay(api, id, body.book_url, cfg.delay);
      onStarted(id);
    } catch (e: any) {
      setStartMsg({ tone: 'err', text: e?.message ?? '시작하지 못했습니다.' });
    } finally {
      setStarting(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        style={{ flex: 1, backgroundColor: C.bg }}
        contentContainerStyle={{ padding: 16, paddingTop: 12, paddingBottom: insets.bottom + 40 }}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={{ fontSize: 24, fontWeight: '800', color: C.ink }}>위키독스 → PDF</Text>
        <Text style={{ color: C.sub, marginTop: 4, marginBottom: 16 }}>
          책 주소만 넣으면 모든 페이지를 모아 PDF 한 권으로 만들어 줍니다.
        </Text>

        {needServer ? (
          <Card tone="warn">
            <Text style={{ color: C.warn, fontWeight: '700' }}>서버 연결 설정이 필요해요</Text>
            <Btn title="⚙ 설정 탭으로 이동" kind="secondary" onPress={onGoSettings} />
          </Card>
        ) : null}

        {activeJobId ? (
          <Card tone="warn">
            <Text style={{ color: C.warn, fontWeight: '700' }}>이전에 시작한 작업이 있어요</Text>
            <Btn title="진행 상황 / 결과 보기" kind="secondary" onPress={onOpenActive} />
          </Card>
        ) : null}

        <Card>
          <StepBadge n="1" title="책과 변환 옵션" />
          <Field
            label="책 주소"
            value={settings.bookUrl}
            onChangeText={(v) => update({ bookUrl: v })}
            keyboardType="url"
            placeholder="https://wikidocs.net/book/17550"
          />
          <Field label="PDF 파일 이름" value={settings.outputName} onChangeText={(v) => update({ outputName: v })} />
          <Field
            label="변환할 페이지 수"
            hint="0 = 전체 (기본). 시험해 볼 때만 5 같은 작은 수를 넣으세요 (앞에서부터 그 개수만)"
            value={settings.maxPages}
            onChangeText={(v) => update({ maxPages: v.replace(/[^0-9]/g, '') })}
            keyboardType="number-pad"
          />
          <Field
            label="요청 간격(초)"
            hint="위키독스 서버에 부담을 주지 않도록 페이지 사이에 쉬는 시간. 기본 1"
            value={settings.delaySec}
            onChangeText={(v) => update({ delaySec: v.replace(/[^0-9.,]/g, '') })}
            keyboardType="decimal-pad"
          />
          <SwitchRow label="PDF 앞에 목차 넣기" value={settings.includeToc} onChange={(v) => update({ includeToc: v })} />
          <SwitchRow
            label="그림 포함하기"
            hint="끄면 더 빠르고 파일이 작아집니다"
            value={settings.includeImages}
            onChange={(v) => update({ includeImages: v })}
          />
        </Card>

        {startMsg ? (
          <Card tone={startMsg.tone}>
            <Note text={startMsg.text} tone={startMsg.tone} />
          </Card>
        ) : null}
        <Btn title="변환 시작" onPress={start} loading={starting} />
        <Text style={{ color: C.sub, fontSize: 12, marginTop: 14, lineHeight: 18 }}>
          본인이 열람할 수 있는 공개 책을 개인 소장용으로 변환하는 용도로만 사용하세요. 저작권은 원저자에게 있습니다.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
