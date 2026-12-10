// 화면 맨 아래 탭바: 1 책 변환 · 2 목차 · 3 수집·변환 · 4 결과 · ⚙ 설정(맨 끝)
// 이미 지나온 단계는 눌러서 돌아갈 수 있고, 아직 못 간 단계는 흐리게 보입니다.
import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C } from './ui';

export type StepKey = 'book' | 'toc' | 'progress' | 'result' | 'settings';
const STEPS: { key: StepKey; n: string; label: string }[] = [
  { key: 'book', n: '1', label: '책 변환' },
  { key: 'toc', n: '2', label: '목차' },
  { key: 'progress', n: '3', label: '수집·변환' },
  { key: 'result', n: '4', label: '결과' },
  { key: 'settings', n: '⚙', label: '설정' },
];

export function Stepper({
  current,
  enabled,
  onGo,
}: {
  current: StepKey;
  enabled: Record<StepKey, boolean>;
  onGo: (k: StepKey) => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        paddingTop: 6,
        paddingHorizontal: 6,
        paddingBottom: insets.bottom + 6,
        backgroundColor: C.card,
        borderTopWidth: 1,
        borderTopColor: C.line,
      }}
    >
      <View style={{ flexDirection: 'row', gap: 4 }}>
        {STEPS.map((st) => {
          const on = st.key === current;
          const ok = enabled[st.key];
          return (
            <Pressable
              key={st.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: on, disabled: !ok }}
              disabled={!ok || on}
              onPress={() => onGo(st.key)}
              style={{
                flex: 1,
                minHeight: 50,
                borderRadius: 10,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: on ? C.primary : 'transparent',
                opacity: ok ? 1 : 0.45,
              }}
            >
              <Text style={{ color: on ? '#fff' : C.primary, fontWeight: '800', fontSize: 15 }}>{st.n}</Text>
              <Text style={{ color: on ? '#fff' : C.primary, fontWeight: '700', fontSize: 12 }} numberOfLines={1}>
                {st.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
