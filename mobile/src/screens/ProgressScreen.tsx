// 3·4단계: 서버가 수집·변환하는 동안 진행 상황을 보여주는 화면
import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { startKeepAlive, stopKeepAlive } from '../keepAlive';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Api, ApiError, JobStatus } from '../api';
import { isRelayActive, stopRelay } from '../relay';
import { Bar, Btn, C, Card, Note, StepBadge } from '../ui';
import { codeCounts, TocLive } from '../TocLive';

// 단계별로 전체 막대에서 차지하는 구간 (수집이 오래 걸리므로 가장 넓게)
const RANGE: Record<string, [number, number]> = {
  queued: [0, 0],
  toc: [0, 0.03],
  crawl: [0.03, 0.55],
  render: [0.55, 0.9],
  merge: [0.9, 1],
  done: [1, 1],
};

export function overall(j: JobStatus): number {
  const [a, b] = RANGE[j.phase] ?? [0, 0];
  const frac = j.total > 0 ? Math.min(1, j.done / j.total) : 0;
  return a + (b - a) * frac;
}

export function ProgressScreen({
  api,
  jobId,
  onDone,
  onLeave,
  onReset,
  onOpenToc,
  onShowResult,
}: {
  api: Api;
  jobId: string;
  onDone: (j: JobStatus) => void;
  onLeave: () => void;
  onReset: () => void;
  onOpenToc?: () => void;
  onShowResult?: (j: JobStatus) => void;
}) {
  const insets = useSafeAreaInsets();
  const [job, setJob] = useState<JobStatus | null>(null);
  const [warn, setWarn] = useState('');
  const [lost, setLost] = useState(false);
  const fails = useRef(0);
  // 이 화면을 보는 동안 작업이 끝났을 때만 결과로 넘어감 (이미 끝난 작업을 열면 진행 기록을 그대로 보여 줌)
  const sawRunning = useRef(false);

  useEffect(() => {
    let alive = true;
    let busy = false;
    const tick = async () => {
      if (busy) return; // 앞선 요청이 안 끝났으면 겹쳐 보내지 않음
      busy = true;
      try {
        const j = await api.getJob(jobId);
        if (!alive) return;
        fails.current = 0;
        setWarn('');
        setJob(j);
        if (j.status !== 'done') sawRunning.current = true;
        else if (sawRunning.current) onDone(j);
      } catch (e: any) {
        if (!alive) return;
        if (e instanceof ApiError && e.status === 404) {
          setLost(true);
        } else if (++fails.current >= 3) {
          setWarn('서버 응답을 기다리는 중입니다. 서버는 계속 작업 중이니 잠시만 기다려 주세요.');
        }
      } finally {
        busy = false;
      }
    };
    tick();
    const t = setInterval(tick, 1000); // 1초마다 새 상태
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [api, jobId, onDone]);

  // 폰이 위키독스에서 받는 동안에는 화면이 꺼지지 않게 합니다. (화면이 꺼지면 안드로이드가 받기를 늦추거나 멈춥니다)
  const receiving = job?.status === 'collecting';
  useEffect(() => {
    if (!receiving) return;
    void activateKeepAwakeAsync('relay').catch(() => {});
    void startKeepAlive('위키독스 PDF', '책을 받는 중입니다. 끝날 때까지 이 알림을 지우지 마세요.');
    return () => {
      void deactivateKeepAwake('relay').catch(() => {});
      void stopKeepAlive();
    };
  }, [receiving]);

  const finished = job && (job.status === 'error' || job.status === 'cancelled');
  const pct = job ? overall(job) : 0;
  const collecting = job?.status === 'collecting';
  // 폰이 받아 보내던 중 앱이 꺼졌다 켜지면 받기가 멈춘 상태 → 다시 시작해야 함
  const stalled = collecting && !isRelayActive(jobId);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: C.bg }}
      contentContainerStyle={{ padding: 16, paddingTop: 12, paddingBottom: insets.bottom + 40 }}
    >
      <Card>
        <StepBadge n="3" title="수집·변환 진행" />
        {lost ? (
          <>
            <Note
              tone="err"
              text="서버가 이 작업을 기억하지 못합니다. (무료 서버가 다시 시작되면 작업이 사라져요.) 처음부터 다시 시작해 주세요."
            />
            <Btn title="설정으로 돌아가기" onPress={onReset} />
          </>
        ) : !job ? (
          <Note text="서버에 연결하는 중… (잠든 서버는 깨우는 데 1분쯤 걸려요)" />
        ) : (
          <>
            {job.book_title ? <Text style={{ color: C.ink, fontWeight: '700', fontSize: 16, marginBottom: 8 }}>{job.book_title}</Text> : null}
            <Text style={{ color: C.primary, fontWeight: '800', fontSize: 18, marginBottom: 8 }}>
              {finished ? (job.status === 'error' ? '오류로 멈췄습니다' : '취소되었습니다') : job.phase_label}
            </Text>
            <Bar value={finished ? pct : pct} />
            <Text style={{ color: C.ink, marginTop: 8, fontSize: 15 }}>
              {Math.round(pct * 100)}%{job.total ? `  ·  ${job.done} / ${job.total}` : ''}
            </Text>
            {job.item_codes ? (() => {
              const k = codeCounts(job.item_codes);
              return (
                <Text style={{ color: C.ink, marginTop: 6, fontSize: 14 }}>
                  목차 {job.item_codes.length - k.s}개 중{' '}
                  <Text style={{ color: C.primary }}>받음 {k.o + k.v + k.c}</Text>
                  {' · '}
                  <Text style={{ color: C.ok }}>PDF 완성 {k.c}</Text>
                  {' · '}
                  <Text style={{ color: C.err }}>실패 {k.f}</Text>
                </Text>
              );
            })() : null}
            {job.status !== 'error' && job.status !== 'cancelled' ? (
              <Text style={{ color: C.sub, marginTop: 4 }} numberOfLines={2}>
                {job.message}
              </Text>
            ) : null}
          </>
        )}
      </Card>

      {job && job.status === 'done' && onShowResult ? (
        <Btn title="4 결과 보기" onPress={() => onShowResult(job)} />
      ) : null}
      {job && job.item_codes && !finished ? <TocLive api={api} jobId={jobId} codes={job.item_codes} /> : null}

      {warn ? <Card tone="warn"><Note text={warn} tone="warn" /></Card> : null}

      {job && job.failed_count > 0 && !finished ? (
        <Card tone="warn">
          <Note tone="warn" text={`불러오지 못한 페이지 ${job.failed_count}개 (PDF 에는 안내 문구로 들어갑니다)`} />
        </Card>
      ) : null}

      {job && finished ? (
        <Card tone="err">
          <Text style={{ color: C.err, fontWeight: '700', marginBottom: 6 }}>이유</Text>
          <Note tone="err" text={job.message} />
          <Btn title="설정으로 돌아가기" onPress={onReset} />
        </Card>
      ) : null}

      {collecting && !stalled ? (
        <Card>
          <Note text="폰이 위키독스에서 페이지를 받아 서버로 보내는 중입니다. 이 앱을 닫지 말고 켜 두세요. (다 받으면 서버가 PDF로 만듭니다)" />
        </Card>
      ) : null}
      {stalled ? (
        <Card tone="err">
          <Note tone="err" text="페이지를 받던 중 앱이 멈춰서 이어 갈 수 없습니다. 처음부터 다시 시작해 주세요." />
          <Btn title="설정으로 돌아가기" onPress={onReset} />
        </Card>
      ) : null}

      {job && job.logs.length ? (
        <Card>
          <Text style={{ color: C.sub, fontWeight: '700', marginBottom: 6 }}>최근 기록</Text>
          {job.logs.slice(-6).map((l, i) => (
            <Text key={i} style={{ color: C.ink, fontSize: 12, lineHeight: 18 }}>
              {l}
            </Text>
          ))}
        </Card>
      ) : null}

      {job && !finished && !lost ? (
        <View>
          <Btn
            title="취소"
            kind="danger"
            onPress={async () => {
              try {
                stopRelay(jobId);
                await api.cancelJob(jobId);
              } catch {
                /* 다음 조회에서 상태가 바뀜 */
              }
            }}
          />
          <Btn title={collecting ? '나중에 보기 (앱을 닫으면 받기가 멈춥니다)' : '나중에 보기 (서버는 계속 작업합니다)'} kind="ghost" onPress={onLeave} />
        </View>
      ) : null}
    </ScrollView>
  );
}
