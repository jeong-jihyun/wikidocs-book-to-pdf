// 2단계: 책 목차와 목차별 수집 상태 (대기 ○ · 받는 중 ● · 받음 ✓ · 실패 ✕)
import React, { useEffect, useRef, useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Api, JobStatus, TocItem } from '../api';
import { Bar, Btn, C, Card, Note, StepBadge } from '../ui';

const ROW = 44;
const MARK: Record<string, { ch: string; color: string; bg: string }> = {
  o: { ch: '✓', color: C.ok, bg: 'transparent' },
  f: { ch: '✕', color: C.err, bg: C.errBg },
  w: { ch: '●', color: C.primary, bg: '#e8effa' },
  p: { ch: '○', color: '#9aa5b1', bg: 'transparent' },
  s: { ch: '–', color: '#9aa5b1', bg: 'transparent' },
};

export function TocScreen({
  api,
  jobId,
  onJob,
  onGoProgress,
}: {
  api: Api;
  jobId: string;
  onJob: (j: JobStatus) => void;
  onGoProgress: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [job, setJob] = useState<JobStatus | null>(null);
  const [items, setItems] = useState<TocItem[]>([]);
  const [title, setTitle] = useState('');
  const [lost, setLost] = useState(false);
  const listRef = useRef<FlatList<TocItem>>(null);
  const headH = useRef(0);
  const onJobRef = useRef(onJob);
  onJobRef.current = onJob;

  useEffect(() => {
    let alive = true;
    let busy = false;
    const tick = async () => {
      if (busy) return;
      busy = true;
      try {
        const j = await api.getJob(jobId);
        if (!alive) return;
        setJob(j);
        onJobRef.current(j);
      } catch (e: any) {
        if (alive && e?.status === 404) setLost(true);
      } finally {
        busy = false;
      }
    };
    tick();
    const t = setInterval(tick, 1500);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [api, jobId]);

  // 목차(제목 목록)는 한 번만 받아 옴: 상태 글자 수와 맞을 때까지 다시 시도
  const need = job?.item_codes?.length ?? 0;
  useEffect(() => {
    if (!need || items.length === need) return;
    let alive = true;
    api
      .getToc(jobId)
      .then((t) => {
        if (alive) {
          setItems(t.items);
          setTitle(t.title);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [api, jobId, need, items.length]);

  const codes = job?.item_codes ?? '';
  const count = (c: string) => codes.split(c).length - 1;
  const ok = count('o'), bad = count('f'), working = count('w'), wait = count('p'), skip = count('s');
  const total = codes.length - skip;
  const pct = total ? (ok + bad) / total : 0;
  const workIdx = codes.indexOf('w');
  const ended = job && (job.status === 'error' || job.status === 'cancelled');

  const goWorking = () => {
    if (workIdx < 0) return;
    try {
      listRef.current?.scrollToOffset({ offset: Math.max(0, headH.current + workIdx * ROW - 120), animated: true });
    } catch {
      /* 무시 */
    }
  };

  const header = (
    <View onLayout={(e) => (headH.current = e.nativeEvent.layout.height)}>
      <Card>
        <StepBadge n="2" title="목차별 수집 상태" />
        {lost ? (
          <Note tone="err" text="서버가 이 작업을 기억하지 못합니다. 설정 탭에서 다시 시작해 주세요." />
        ) : !job ? (
          <Note text="서버에 연결하는 중…" />
        ) : !total ? (
          <Note text={ended ? job.message : '책 목차를 받는 중입니다. 잠시만 기다려 주세요.'} tone={ended ? 'err' : undefined} />
        ) : (
          <>
            <Text style={{ color: C.ink, fontWeight: '700', fontSize: 16, marginBottom: 8 }}>{title || job.book_title}</Text>
            <Bar value={pct} />
            <Text style={{ color: C.ink, marginTop: 8, fontSize: 15 }}>
              {ok + bad} / {total} 처리  ·  <Text style={{ color: C.ok }}>받음 {ok}</Text>  ·  <Text style={{ color: C.err }}>실패 {bad}</Text>  ·  대기 {wait + working}
            </Text>
            {ended ? <Note tone="err" text={job.message} /> : <Text style={{ color: C.sub, marginTop: 4 }}>{job.phase_label}</Text>}
            <Btn title="3 수집·변환 진행 보기" kind="secondary" onPress={onGoProgress} />
            {workIdx >= 0 ? <Btn title="지금 받는 항목으로 이동" kind="ghost" onPress={goWorking} /> : null}
          </>
        )}
      </Card>
    </View>
  );

  return (
    <FlatList
      ref={listRef}
      style={{ flex: 1, backgroundColor: C.bg }}
      contentContainerStyle={{ padding: 16, paddingTop: 12, paddingBottom: insets.bottom + 40 }}
      data={items}
      keyExtractor={(it) => it.id}
      ListHeaderComponent={header}
      extraData={codes}
      getItemLayout={(_, i) => ({ length: ROW, offset: headH.current + i * ROW, index: i })}
      renderItem={({ item, index }) => {
        const m = MARK[codes[index] ?? 'p'] ?? MARK.p;
        return (
          <View
            style={{
              height: ROW,
              flexDirection: 'row',
              alignItems: 'center',
              paddingLeft: 8 + Math.min(item.depth, 3) * 12,
              paddingRight: 8,
              backgroundColor: m.bg,
              borderBottomWidth: 1,
              borderBottomColor: C.line,
            }}
          >
            <Text style={{ width: 24, color: m.color, fontWeight: '800', fontSize: 16 }}>{m.ch}</Text>
            <Text style={{ flex: 1, color: (codes[index] === 'p' || codes[index] === 's') ? C.sub : C.ink, fontSize: 14 }} numberOfLines={1}>
              {item.title}
            </Text>
            {codes[index] === 'w' ? <Text style={{ color: C.primary, fontSize: 12, fontWeight: '700' }}>받는 중</Text> : null}
            {codes[index] === 's' ? <Text style={{ color: C.sub, fontSize: 12, fontWeight: '700' }}>자동 제외</Text> : null}
            {codes[index] === 's' ? <Text style={{ color: C.sub, fontSize: 12, fontWeight: '700' }}>자동 제외</Text> : null}
            {codes[index] === 'f' ? <Text style={{ color: C.err, fontSize: 12, fontWeight: '700' }}>실패</Text> : null}
          </View>
        );
      }}
    />
  );
}
