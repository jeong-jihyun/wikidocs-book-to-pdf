// 진행 화면 안의 목차: 줄마다 상태가 실시간으로 바뀌고, 지금 처리 중인 줄을 따라 자동으로 스크롤합니다.
// (손으로 목록을 움직이면 6초 동안은 따라가기를 멈춥니다)
import React, { useEffect, useRef, useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { Api, TocItem } from './api';
import { C } from './ui';

export const ROW = 40;
export const MARK: Record<string, { ch: string; color: string; bg: string; label: string }> = {
  p: { ch: '○', color: '#9aa5b1', bg: 'transparent', label: '대기' },
  w: { ch: '●', color: C.primary, bg: '#e8effa', label: '폰이 받는 중' },
  o: { ch: '↓', color: C.primary, bg: 'transparent', label: '서버 도착' },
  v: { ch: '⚙', color: C.warn, bg: C.warnBg, label: 'PDF 변환 중' },
  c: { ch: '✓', color: C.ok, bg: 'transparent', label: 'PDF 완성' },
  f: { ch: '✕', color: C.err, bg: C.errBg, label: '실패' },
  s: { ch: '–', color: '#9aa5b1', bg: 'transparent', label: '제외' },
};

// 따라갈 줄: 폰이 받는 줄 → 변환 중인 줄 → 마지막으로 끝난 줄
export function activeIndex(codes: string): number {
  for (const c of ['w', 'v']) {
    const i = codes.indexOf(c);
    if (i >= 0) return i;
  }
  const done = Math.max(codes.lastIndexOf('c'), codes.lastIndexOf('o'), codes.lastIndexOf('f'));
  return done;
}

export function codeCounts(codes: string) {
  const n = (c: string) => codes.split(c).length - 1;
  return { p: n('p'), w: n('w'), o: n('o'), v: n('v'), c: n('c'), f: n('f'), s: n('s') };
}

export function TocLive({ api, jobId, codes, height = 360 }: { api: Api; jobId: string; codes: string; height?: number }) {
  const [items, setItems] = useState<TocItem[]>([]);
  const list = useRef<FlatList<TocItem>>(null);
  const touched = useRef(0);

  // 목차 제목은 한 번만 받음 (상태 글자 수와 맞을 때까지 다시 시도)
  const need = codes.length;
  useEffect(() => {
    if (!need || items.length === need) return;
    let alive = true;
    api.getToc(jobId).then((t) => alive && setItems(t.items)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [api, jobId, need, items.length]);

  const idx = activeIndex(codes);
  useEffect(() => {
    if (idx < 0 || !items.length || Date.now() - touched.current < 6000) return;
    try {
      list.current?.scrollToOffset({ offset: Math.max(0, idx * ROW - height / 2 + ROW), animated: true });
    } catch {
      /* 무시 */
    }
  }, [idx, items.length, height]);

  if (!need) return null;
  const k = codeCounts(codes);
  return (
    <View style={{ backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.line, marginBottom: 12, overflow: 'hidden' }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', padding: 10, borderBottomWidth: 1, borderBottomColor: C.line }}>
        {(['w', 'o', 'v', 'c', 'f', 'p'] as const).map((c) => (
          <Text key={c} style={{ color: MARK[c].color, fontSize: 13, marginRight: 12 }}>
            {MARK[c].ch} {MARK[c].label} {k[c]}
          </Text>
        ))}
      </View>
      {items.length ? (
        <FlatList
          ref={list}
          style={{ height }}
          nestedScrollEnabled
          data={items}
          keyExtractor={(it) => it.id}
          extraData={codes}
          onScrollBeginDrag={() => (touched.current = Date.now())}
          getItemLayout={(_, i) => ({ length: ROW, offset: i * ROW, index: i })}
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
                <Text style={{ width: 22, color: m.color, fontWeight: '800', fontSize: 15 }}>{m.ch}</Text>
                <Text style={{ flex: 1, color: C.ink, fontSize: 14 }} numberOfLines={1}>
                  {index + 1}. {item.title}
                </Text>
                <Text style={{ color: m.color, fontSize: 12, marginLeft: 6 }}>{m.label}</Text>
              </View>
            );
          }}
        />
      ) : (
        <Text style={{ color: C.sub, padding: 12 }}>목차를 불러오는 중…</Text>
      )}
    </View>
  );
}
